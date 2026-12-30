// Le CTO, le premier agent : sa création, sa consigne et ses deux lignes, le Manuel forcé tant que le harnais manque,
// et la relecture du poste. Faux agent, faux harnais, faux réglages de Claude : rien du poste n'est lu ni posé.
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, test } from "node:test";
import { buildServer } from "../src/server.ts";
import { relayToken } from "../src/relay.ts";
import { ALWAYS, SessionManager } from "../src/sessions.ts";
import { Store } from "../src/store.ts";
import type { Sondes } from "../src/prerequis.ts";
import type { NormalizedEvent } from "../../../packages/protocol/src/index.ts";

const FAKE = join(import.meta.dirname, "fake-agent.mjs");
const TOKEN = "jeton-d-essai-0123456789abcdef";
let dir: string;
let racine: string;
let config: string;
let appels: string;
let store: Store;
let mgr: SessionManager;
let events: NormalizedEvent[];
let env: Record<string, string>;
let pose: boolean;
let absent: boolean;

function manager(): SessionManager {
  const m = new SessionManager(store, {
    roots: [racine],
    claudeProjectsDir: null,
    antigravityBrainDir: null,
    antigravitySummaries: null,
    initTimeoutMs: 10000,
    gardesPosees: () => pose,
    command: () => (absent ? { ok: false, reason: "pas installé (essai)" } : { ok: true, cmd: { command: process.execPath, args: [FAKE], env: { ...process.env, CLAUDE_CONFIG_DIR: config, FAKE_APPELS: appels, FAKE_LOAD_ANY: "1", ...env } } }),
  });
  m.on("event", (e: NormalizedEvent) => events.push(e));
  return m;
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "cto-"));
  racine = join(dir, "agents-du-poste");
  config = join(dir, "claude");
  appels = join(dir, "appels.jsonl");
  mkdirSync(racine);
  mkdirSync(config);
  env = {};
  events = [];
  pose = false;
  absent = false;
  store = new Store(":memory:");
  mgr = manager();
});
afterEach(async () => {
  await mgr.shutdown();
  store.close();
  rmSync(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
});

type Appel = { method: string; params: any };
const recus = (methode: RegExp): Appel[] => (existsSync(appels) ? readFileSync(appels, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l) as Appel).filter((a) => methode.test(a.method)) : []);
const ouvertures = () => recus(/session\/(new|load|resume)/);
const consigneSysteme = (): string => ouvertures().at(-1)!.params._meta?.systemPrompt?.append ?? "";
const dernierMessage = (): string => recus(/session\/prompt/).at(-1)!.params.prompt.map((p: any) => p.text ?? "").join("\n");
const lignes = (t: string) => t.match(/^(HARNAIS|ACCORD) : .+$/gm);

async function attendre(pred: (e: NormalizedEvent) => boolean, depuis = 0): Promise<NormalizedEvent> {
  for (let i = 0; i < 800; i++) {
    const e = events.slice(depuis).find(pred);
    if (e) return e;
    await new Promise((r) => setTimeout(r, 10));
  }
  throw new Error("événement jamais venu ; reçus : " + events.map((e) => e.type).join(", "));
}
const tour = async (id: string, texte: string) => {
  const n = events.length;
  await mgr.prompt(id, texte);
  await attendre((e) => e.type === "turn_complete", n);
};

test("créé une fois, dossier vide, épinglé, en Manuel ; supprimé, il ne revient pas", async () => {
  assert.equal(mgr.etatCto().creable, true);
  const [a, b] = await Promise.all([mgr.creerCto("claude"), mgr.creerCto("claude")]);
  assert.equal(a.id, b.id);
  assert.equal(mgr.list().length, 1);
  assert.deepEqual(readdirSync(join(racine, "CTO")), []);
  assert.deepEqual({ titre: a.title, cto: a.cto, gardes: a.gardesManquantes, epingle: a.pinned, mode: a.mode, modes: a.modes.map((m) => m.id) }, { titre: "CTO", cto: true, gardes: true, epingle: true, mode: "default", modes: ["default"] });
  assert.deepEqual(mgr.etatCto(), { sessionId: a.id, creable: false, raison: "le CTO a déjà été créé : il ne se recrée pas", agentExiste: false, gardesManquantes: true, harnais: "absent", pose: { etat: "repos", raison: null } });
  mgr.pin(a.id, false);
  assert.equal(mgr.get(a.id)!.pinned, false);
  await mgr.remove(a.id);
  await rm(join(racine, "CTO"), { recursive: true, maxRetries: 20, retryDelay: 100 }); // son agent finit de s'éteindre
  await assert.rejects(() => mgr.creerCto("claude"), /ne se recrée pas/);
  assert.equal(existsSync(join(racine, "CTO")), false);
});

test("refusé quand un agent existe, quand un dossier CTO est là, ou sans moteur : rien n'est créé", async () => {
  mkdirSync(join(racine, "cto"));
  writeFileSync(join(racine, "cto", "a-moi.txt"), "x");
  await assert.rejects(() => mgr.creerCto("claude"), /dossier CTO existe déjà/);
  assert.deepEqual(readdirSync(join(racine, "cto")), ["a-moi.txt"]);
  rmSync(join(racine, "cto"), { recursive: true });
  absent = true;
  await assert.rejects(() => mgr.creerCto("claude"), /pas installé/);
  assert.deepEqual(readdirSync(racine), []);
  assert.equal(mgr.etatCto().creable, true);
  absent = false;
  await mgr.create({ provider: "claude", cwd: racine });
  assert.equal(mgr.etatCto().agentExiste, true);
  await assert.rejects(() => mgr.creerCto("claude"), /un agent existe/);
  assert.deepEqual(readdirSync(racine), []);
});

test("Claude reçoit la consigne sans fichier, « absent » et « carte » ; une commande déjà permise donne « écrit »", async () => {
  await mgr.creerCto("claude");
  assert.match(consigneSysteme(), /^Tu es le CTO,/);
  assert.deepEqual(lignes(consigneSysteme()), ["HARNAIS : absent", "ACCORD : carte"]);
  assert.deepEqual(readdirSync(join(racine, "CTO")), []);
  const [id] = mgr.list().map((s) => s.id);
  writeFileSync(join(config, "settings.json"), JSON.stringify({ permissions: { allow: ["Bash(winget *)"] } }));
  await tour(id!, "bonjour");
  assert.deepEqual(lignes(consigneSysteme()), ["HARNAIS : absent", "ACCORD : écrit"]);
});

test("Antigravity : la consigne avec le premier message, « écrit », pas redite au suivant", async () => {
  env = { FAKE_GEMINI: "1", FAKE_MODE: "auto" };
  const s = await mgr.creerCto("antigravity");
  assert.equal(s.mode, "default");
  assert.equal(recus(/set_mode/).at(-1)!.params.modeId, "default");
  await tour(s.id, "bonjour");
  assert.deepEqual(lignes(dernierMessage()), ["HARNAIS : absent", "ACCORD : écrit"]);
  await tour(s.id, "encore");
  assert.equal(lignes(dernierMessage()), null);
});

test("changer de moteur change la ligne", async () => {
  const s = await mgr.creerCto("claude");
  env = { FAKE_GEMINI: "1" };
  await mgr.switchProvider(s.id, "antigravity");
  assert.equal(mgr.get(s.id)!.mode, "default");
  await tour(s.id, "bonjour");
  assert.deepEqual(lignes(dernierMessage()), ["HARNAIS : absent", "ACCORD : écrit"]);
});

test("« carte » : la demande arrive avant toute exécution, et un refus n'exécute rien", async () => {
  const s = await mgr.creerCto("claude");
  assert.match(consigneSysteme(), /ACCORD : carte$/);
  await mgr.prompt(s.id, "écris preuve.txt");
  const demande = await attendre((e) => e.type === "permission_request");
  assert.equal(existsSync(join(racine, "CTO", "preuve.txt")), false);
  mgr.resolvePermission(s.id, (demande.payload as any).requestId, "deny");
  await attendre((e) => e.type === "turn_complete");
  assert.equal(existsSync(join(racine, "CTO", "preuve.txt")), false);
});

test("sans le harnais, aucun « toujours », proposé ou demandé, et aucun autre mode", async () => {
  env = { FAKE_ALWAYS: "1" };
  const s = await mgr.creerCto("claude");
  await assert.rejects(() => mgr.setMode(s.id, "plan"), /reste en mode Manual/);
  await mgr.prompt(s.id, "permission");
  const demande = (await attendre((e) => e.type === "permission_request")).payload as any;
  assert.deepEqual(demande.options.map((o: any) => o.optionId), ["allow", "deny"]);
  assert.throws(() => mgr.resolvePermission(s.id, demande.requestId, ALWAYS), /n'est pas proposé/);
  assert.throws(() => mgr.resolvePermission(s.id, demande.requestId, "always"), /réponse inconnue/);
  mgr.resolvePermission(s.id, demande.requestId, "allow");
  await attendre((e) => e.type === "turn_complete");
});

test("un plan approuvé ne sort pas du Manuel, et un mode pris de lui-même y revient", async () => {
  env = { FAKE_PLANS_DIR: join(dir, "plans") };
  const s = await mgr.creerCto("claude");
  await mgr.prompt(s.id, "planifie");
  const demande = (await attendre((e) => e.type === "permission_request")).payload as any;
  assert.deepEqual(demande.options.map((o: any) => o.optionId), ["exit-plan-default", "reject"]);
  mgr.resolvePermission(s.id, demande.requestId, "reject");
  await attendre((e) => e.type === "turn_complete");
  const avant = recus(/set_mode/).length;
  await tour(s.id, "bascule bypassPermissions");
  // L'agent annonce son mode et finit son tour d'un même souffle : l'ordre de HUD lui arrive juste après.
  for (let i = 0; i < 500 && recus(/set_mode/).length === avant; i++) await new Promise((r) => setTimeout(r, 10));
  assert.equal(recus(/set_mode/).length, avant + 1);
  assert.equal(recus(/set_mode/).at(-1)!.params.modeId, "default");
  assert.equal(mgr.get(s.id)!.mode, "default");
});

test("un agent qui refuse le Manuel ne part pas", async () => {
  env = { FAKE_GEMINI: "1", FAKE_MODE: "auto", FAKE_MODE_REFUS: "1" };
  const s = await mgr.creerCto("antigravity");
  await attendre((e) => e.type === "error" && /mode refusé/.test((e.payload as any).message));
  assert.equal(s.modes.length, 0);
});

test("harnais posé : il repart sur la même conversation, « en place », libre de son mode ; « en place » à l'écran après la preuve", async () => {
  mgr.setRelay("http://127.0.0.1:1", "secret-d-essai");
  env = { FAKE_PAQUET_CHARGE: "1.4.1" };
  const s = await mgr.creerCto("claude");
  assert.deepEqual(ouvertures()[0]!.params.mcpServers, []);
  pose = true;
  assert.equal(mgr.etatCto().harnais, "pose");
  assert.equal(mgr.get(s.id)!.gardesManquantes, true, "l'agent en marche est encore parti sans elles");
  await tour(s.id, "bonjour");
  const reprise = ouvertures().at(-1)!;
  assert.notEqual(reprise.method, "session/new");
  assert.equal(reprise.params.mcpServers.length, 1);
  assert.deepEqual(lignes(consigneSysteme()), ["HARNAIS : en place", "ACCORD : carte"]);
  assert.equal(mgr.get(s.id)!.gardesManquantes, undefined);
  assert.equal(mgr.etatCto().harnais, "en_place");
  // Un autre mode : au message suivant, la ligne dit « écrit ».
  await mgr.setMode(s.id, "plan");
  await tour(s.id, "et maintenant");
  assert.deepEqual(lignes(consigneSysteme()), ["HARNAIS : en place", "ACCORD : écrit"]);
});

test("les routes : jeton exigé, relais des agents refusé, aucun champ libre, carte d'agent lue", async () => {
  const sondes: Sondes = { python: () => null, git: () => null, version: async () => null };
  const app = await buildServer({ config: { dataDir: dir, host: "127.0.0.1", port: 0, token: TOKEN, roots: [racine], webDir: null }, manager: mgr, providers: () => [], sondes });
  try {
    const appel = (method: "GET" | "POST", url: string, payload?: object, jeton = TOKEN) => app.inject({ method, url, payload, headers: { authorization: `Bearer ${jeton}`, host: "127.0.0.1" } });
    assert.equal(mgr.list().length, 0, "rien ne se crée au démarrage");
    assert.equal((await appel("POST", "/api/cto", { provider: "claude" }, "faux")).statusCode, 401);
    assert.equal((await appel("POST", "/api/cto", { provider: "claude" }, relayToken(TOKEN, "s1"))).statusCode, 401);
    assert.equal((await appel("POST", "/api/cto", { provider: "claude", cwd: dir })).statusCode, 400);
    const cree = await appel("POST", "/api/cto", { provider: "claude" });
    assert.equal(cree.json().cto, true);
    assert.equal((await appel("POST", "/api/cto", { provider: "claude" })).statusCode, 409);
    assert.equal((await appel("GET", "/api/cto")).json().sessionId, cree.json().id);
    const bloc = '```proposition\n{"forme":"seul","nom":"Factures","profil":"dev","objectif":"Suivre.","premier_message":"Bonjour."}\n```';
    const lu = (await appel("POST", "/api/cto/reponse", { texte: "Voici.\n\n" + bloc })).json();
    assert.equal(lu.texte, "Voici.");
    assert.equal(lu.proposition.nom, "Factures");
  } finally {
    await app.close();
  }
});

test("à la fin de ses tours, le poste se relit tant qu'il manque un programme, puis plus", async () => {
  let git = false;
  let lectures = 0;
  const sondes: Sondes = { rafraichir: async () => void lectures++, python: () => "py", git: () => (git ? "git" : null), version: async () => "3.13" };
  const app = await buildServer({ config: { dataDir: dir, host: "127.0.0.1", port: 0, token: TOKEN, roots: [racine], webDir: null }, manager: mgr, providers: () => [], sondes });
  try {
    const s = await mgr.creerCto("claude");
    const apres = async (texte: string) => (await tour(s.id, texte), await new Promise((r) => setTimeout(r, 30)), lectures);
    assert.equal(await apres("un"), 1);
    assert.equal(await apres("deux"), 2);
    git = true;
    assert.equal(await apres("trois"), 3);
    assert.equal(await apres("quatre"), 3);
  } finally {
    await app.close();
  }
});
