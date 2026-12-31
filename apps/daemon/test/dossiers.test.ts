// Ce qui est un agent, les dossiers rattachés, et la mise à la Corbeille. Aucun essai ne touche à la vraie
// Corbeille : celle du système est remplacée par un dossier temporaire, à côté des dossiers créés ici.
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { after, before, test } from "node:test";
import type { FastifyInstance } from "fastify";
import type { HarnaisAgentStatus, LectureSuppression } from "../../../packages/protocol/src/index.ts";
import { corbeilleDuSysteme, corbeilleFactice, SCRIPT_WINDOWS } from "../src/corbeille.ts";
import { relayToken } from "../src/relay.ts";
import { buildServer } from "../src/server.ts";
import { SessionManager } from "../src/sessions.ts";
import { Store } from "../src/store.ts";
import { refusDePlace } from "../src/suppression.ts";

const TOKEN = "jeton-d-essai-0123456789abcdef";
let base: string;
let racine: string;
let maison: string;
let jetes: string;
let appels: string;
let store: Store;
let mgr: SessionManager;
let app: FastifyInstance;
let refusSysteme: string | null = null;

const d = (...p: string[]) => join(racine, ...p);
const poser = (chemin: string[], fichiers: Record<string, string> = {}) => {
  mkdirSync(d(...chemin), { recursive: true });
  for (const [f, t] of Object.entries(fichiers)) {
    mkdirSync(join(d(...chemin), f, ".."), { recursive: true });
    writeFileSync(join(d(...chemin), f), t);
  }
  return d(...chemin);
};
const agent = (nom: string) => poser([nom], { "CLAUDE.md": `# ${nom}\n`, "brain/fact/base.md": "x\n" });
const attendre = async (ok: () => boolean) => {
  for (let i = 0; i < 800 && !ok(); i++) await new Promise((r) => setTimeout(r, 10));
  assert.ok(ok());
};

before(async () => {
  base = realpathSync.native(mkdtempSync(join(tmpdir(), "cockpit-dossiers-")));
  [racine, maison, jetes] = ["atelier", "maison", "jetes"].map((n) => join(base, n)) as [string, string, string];
  for (const x of [racine, maison, jetes]) mkdirSync(x);
  appels = join(base, "appels.jsonl");
  store = new Store(":memory:");
  mgr = new SessionManager(store, {
    roots: [racine],
    attachmentsDir: join(base, "attachments"),
    command: () => ({ ok: true, cmd: { command: process.execPath, args: [join(import.meta.dirname, "fake-agent.mjs")], env: { ...process.env, FAKE_APPELS: appels, FAKE_DOSSIERS: "1", FAKE_RESUME: "1", FAKE_LOAD_ANY: "1" } } }),
  });
  const factice = corbeilleFactice(jetes);
  app = await buildServer({
    config: { dataDir: join(base, "donnees"), host: "127.0.0.1", port: 0, token: TOKEN, roots: [racine], webDir: null, allowedHosts: [] },
    manager: mgr,
    providers: () => [],
    homeDir: maison,
    corbeille: { possible: async (c, o) => refusSysteme ?? factice.possible(c, o), jeter: factice.jeter },
  });
});

after(async () => {
  await app.close();
  await mgr.shutdown();
  store.close();
  rmSync(base, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
});

const H = { authorization: "Bearer " + TOKEN, host: "127.0.0.1" };
const agents = async () => {
  const r = await app.inject({ method: "GET", url: "/api/harnais", headers: H });
  assert.equal(r.statusCode, 200, r.body);
  return (r.json() as { agents: HarnaisAgentStatus[] }).agents;
};
const lu = async (cwd: string) => (await agents()).find((a) => a.cwd === cwd)!;
const geste = (corps: object, headers: Record<string, string> = H) => app.inject({ method: "POST", url: "/api/harnais/dossiers", headers, payload: corps });
const lire = async (cwd: string) => {
  const r = await app.inject({ method: "GET", url: "/api/corbeille/dossier?cwd=" + encodeURIComponent(cwd), headers: H });
  assert.equal(r.statusCode, 200, r.body);
  return r.json() as LectureSuppression;
};
const supprimer = (cwd: string, nom = basename(cwd), headers: Record<string, string> = H) => app.inject({ method: "POST", url: "/api/corbeille/dossier", headers, payload: { cwd, nom } });
const ouvrir = async (cwd: string) => (await mgr.create({ provider: "claude", cwd } as Parameters<SessionManager["create"]>[0])).id;
const ouvertures = () => readFileSync(appels, "utf8").trim().split("\n").map((l) => JSON.parse(l) as { method: string; params: { cwd?: string; additionalDirectories?: string[] } }).filter((a) => /^session\/(new|load|resume)$/.test(a.method));

test("un agent : des consignes, et une mémoire, une équipe ou une conversation ; la racine d'une équipe n'en est pas un", async () => {
  const nu = poser(["depot-nu"], { "CLAUDE.md": "# dépôt\n" });
  const avecBrain = agent("avec-memoire");
  const avecFact = poser(["avec-fact"], { "CLAUDE.md": "x", "fact/a.md": "x" });
  const avecMind = poser(["avec-mind"], { "CLAUDE.md": "x", "mind/a.md": "x" });
  const parle = poser(["avec-conversation"], { "CLAUDE.md": "x" });
  const sans = poser(["sans-consignes"], { "brain/fact/a.md": "x" });
  poser(["equipe"], { "CLAUDE.md": "x", "fact/a.md": "x" });
  const membre = poser(["equipe", "agents", "QA"], { "CLAUDE.md": "x" });
  await ouvrir(parle);
  const est = async (c: string) => (await lu(c)).estAgent;
  assert.equal(await est(nu), false, "des consignes seules : un dépôt");
  assert.equal(await est(avecBrain), true);
  assert.equal(await est(avecFact), true);
  assert.equal(await est(avecMind), true);
  assert.equal(await est(parle), true);
  assert.equal(await est(sans), false);
  assert.equal(await est(d("equipe")), false, "la racine d'une équipe");
  assert.equal(await est(membre), true);
  const seul = await app.inject({ method: "GET", url: "/api/harnais/agent?cwd=" + encodeURIComponent(nu), headers: H });
  assert.equal((seul.json() as HarnaisAgentStatus).estAgent, false);
});

test("écarter puis remettre : rien n'est écrit dans le dossier", async () => {
  const c = agent("ecarte");
  assert.equal((await geste({ geste: "ecarter", cwd: c })).statusCode, 200);
  let a = await lu(c);
  assert.deepEqual([a.estAgent, a.misDeCote], [false, true]);
  assert.equal((await geste({ geste: "remettre", cwd: c })).statusCode, 200);
  a = await lu(c);
  assert.deepEqual([a.estAgent, Boolean(a.misDeCote)], [true, false]);
  assert.equal((await geste({ geste: "ecarter", cwd: base })).statusCode, 400, "un dossier que HUD ne montre pas");
});

test("rattacher : le dossier quitte la liste, et Claude le reçoit à l'ouverture comme à la reprise ; détacher le rend", async () => {
  const chef = agent("chef");
  const site = agent("site");
  assert.equal((await geste({ geste: "rattacher", cwd: site, agent: chef })).statusCode, 200);
  assert.equal((await lu(site)).estAgent, false);
  assert.deepEqual((await lu(chef)).dossiers, [site]);
  assert.equal((await geste({ geste: "rattacher", cwd: chef, agent: chef })).statusCode, 400);
  assert.equal((await geste({ geste: "rattacher", cwd: chef, agent: site })).statusCode, 400, "à un dossier déjà rattaché");
  const id = await ouvrir(chef);
  assert.deepEqual(ouvertures().at(-1)!.params.additionalDirectories, [site]);
  mgr.archive(id, true);
  mgr.archive(id, false);
  await mgr.prompt(id, "salut");
  await attendre(() => ouvertures().at(-1)!.method !== "session/new" && mgr.get(id)!.status === "idle");
  assert.deepEqual(ouvertures().at(-1)!.params.additionalDirectories, [site], "à la reprise aussi");
  assert.equal((await geste({ geste: "detacher", cwd: site })).statusCode, 200);
  assert.equal((await lu(site)).estAgent, true);
  await ouvrir(chef);
  assert.equal(ouvertures().at(-1)!.params.additionalDirectories, undefined);
});

test("le jeton d'un agent ne peut ni mettre de côté, ni rattacher, ni supprimer", async () => {
  const c = agent("garde-humain");
  const id = await ouvrir(c);
  const h = { authorization: "Bearer " + relayToken(TOKEN, id), "x-cockpit-session": id, host: "127.0.0.1" };
  assert.equal((await geste({ geste: "ecarter", cwd: c }, h)).statusCode, 401);
  assert.equal((await supprimer(c, basename(c), h)).statusCode, 401);
  assert.equal((await app.inject({ method: "GET", url: "/api/corbeille/dossier?cwd=" + encodeURIComponent(c), headers: h })).statusCode, 401);
  assert.ok(existsSync(c));
});

test("la lecture avant de supprimer dit ce qui partira ; un autre nom ne supprime rien", async () => {
  const c = agent("photos");
  writeFileSync(join(c, "a.jpg"), "0123456789");
  const l = await lire(c);
  assert.equal(l.refus, null);
  assert.deepEqual([l.chemin, l.nom, l.fichiers, l.git, l.sauvegarde], [c, "photos", 3, null, "non"]);
  assert.ok(l.octets >= 10);
  assert.equal((await supprimer(c, "Photos")).statusCode, 400);
  assert.ok(existsSync(c));
});

test("refusé par le service : autres agents ou projets dedans, racine, lien, hors des racines, Corbeille impossible", async () => {
  const refuse = async (cwd: string, attendu: RegExp) => {
    const r = await supprimer(cwd);
    assert.equal(r.statusCode, 409, `${cwd} : ${r.body}`);
    assert.match((r.json() as { error: string }).error, attendu);
    assert.ok(existsSync(cwd));
  };
  poser(["grande"], { "CLAUDE.md": "x" });
  poser(["grande", "agents", "OPS"], { "CLAUDE.md": "x" });
  await refuse(d("grande"), /d'autres agents/);
  poser(["parent", "sous"], { ".git/HEAD": "ref: x\n" });
  await refuse(d("parent"), /d'autres projets/);
  poser(["parent2", "bas", "lui"], { "CLAUDE.md": "x", "brain/fact/a.md": "x" });
  await refuse(d("parent2"), /d'autres agents/);
  const hors = join(base, "ailleurs");
  mkdirSync(hors);
  await refuse(hors, /HUD ne montre pas/);
  await refuse(racine, /HUD ne montre pas|dossier de départ/);
  const lien = d("lien");
  symlinkSync(hors, lien, process.platform === "win32" ? "junction" : "dir");
  await refuse(lien, /lien/);
  const c = agent("trop-gros");
  refusSysteme = "La Corbeille ne peut pas le prendre : il est trop gros.";
  try {
    assert.match((await lire(c)).refus!, /trop gros/);
    await refuse(c, /trop gros/);
  } finally {
    refusSysteme = null;
  }
});

test("refusé : le dossier personnel, celui des données de HUD, celui de son programme, et ce qui les porte", () => {
  const c = agent("chez-moi");
  const sous = poser(["chez-moi", "dedans"]);
  const projets = [{ name: "chez-moi", path: c, git: false }, { name: "dedans", path: sous, git: false }];
  const ailleurs = join(base, "ailleurs-2");
  const ctx = { roots: [racine], projets, maison: ailleurs, donnees: ailleurs + "-d", programme: ailleurs + "-p", garde: { cotes: [], rattaches: {} } };
  assert.equal(refusDePlace(sous, ctx), null);
  assert.match(refusDePlace(c, { ...ctx, maison: c })!, /dossier personnel/);
  assert.match(refusDePlace(c, { ...ctx, maison: sous })!, /dossier personnel/);
  assert.match(refusDePlace(c, { ...ctx, donnees: sous })!, /HUD lui-même/);
  assert.match(refusDePlace(c, { ...ctx, programme: sous })!, /HUD lui-même/);
  assert.match(refusDePlace(sous, { ...ctx, programme: c })!, /HUD lui-même/);
  assert.match(refusDePlace(sous, { ...ctx, garde: { cotes: [], rattaches: { [sous]: c } } })!, /détache-le/);
  assert.match(refusDePlace(racine, ctx)!, /dossier de départ/);
});

test("la Corbeille du système : refusée là où HUD ne sait pas faire, et la factice ne prend que du temporaire", async () => {
  const linux = corbeilleDuSysteme("linux");
  assert.match((await linux.possible(racine, 0))!, /ne sait pas/);
  await assert.rejects(() => linux.jeter(racine, 0));
  const factice = corbeilleFactice(jetes);
  await assert.rejects(() => factice.jeter(import.meta.dirname, 0), /temporaires/);
  assert.ok(existsSync(import.meta.dirname));
  // Le chemin n'entre pas dans le script : il passe par l'environnement, et l'effacement définitif est arrêté.
  assert.match(SCRIPT_WINDOWS, /\$env:HUD_CORBEILLE_CHEMIN/);
  assert.match(SCRIPT_WINDOWS, /\(f & 0x80\) == 0/);
  assert.doesNotMatch(SCRIPT_WINDOWS, /Remove-Item|Directory\]::Delete|File\]::Delete/);
});

test("refusé tant que l'agent travaille ou attend ; accepté au repos : à la Corbeille, conversations archivées", async () => {
  const c = agent("a-supprimer");
  const id = await ouvrir(c);
  const tour = mgr.prompt(id, "permission");
  await attendre(() => mgr.get(id)!.status === "waiting_permission");
  const r = await supprimer(c);
  assert.equal(r.statusCode, 409, r.body);
  assert.ok(existsSync(c));
  await mgr.cancel(id);
  await tour.catch(() => {});
  await attendre(() => mgr.get(id)!.status === "idle");
  const ok = await supprimer(c);
  assert.equal(ok.statusCode, 200, ok.body);
  assert.ok(!existsSync(c));
  assert.ok(existsSync(join(jetes, "a-supprimer", "CLAUDE.md")), "déplacé, pas effacé");
  assert.equal(mgr.get(id)!.archived, true);
});

test("la Corbeille échoue : rien ne change, la conversation reste", async () => {
  const c = agent("tenu");
  const id = await ouvrir(c);
  // La place est prise : la Corbeille factice ne peut pas y déplacer le dossier.
  mkdirSync(join(jetes, "tenu", "plein"), { recursive: true });
  const r = await supprimer(c);
  assert.equal(r.statusCode, 409, r.body);
  assert.ok(existsSync(join(c, "CLAUDE.md")));
  assert.equal(mgr.get(id)!.archived, false);
  renameSync(join(jetes, "tenu"), join(jetes, "tenu-pris"));
});

test("la suppression ne se relaie pas vers un autre poste : refusée ici, sans rien lui demander", async () => {
  const r = await app.inject({ method: "POST", url: "/api/hosts", headers: H, payload: { name: "Portable", url: "http://127.0.0.1:9", token: "x".repeat(24) } });
  assert.equal(r.statusCode, 200, r.body);
  const { id } = (r.json() as { host: { id: string } }).host;
  for (const method of ["GET", "POST"] as const) {
    const v = await app.inject({ method, url: `/api/host/${id}/corbeille/dossier?cwd=x`, headers: H, ...(method === "POST" ? { payload: { cwd: "x", nom: "x" } } : {}) });
    assert.equal(v.statusCode, 403, v.body);
  }
});
