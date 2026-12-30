// La pose du harnais chez le CTO : les trois commandes, leur ordre, les échecs, la preuve et la relance.
// Faux Claude, faux paquet, faux compte : rien n'est téléchargé ni posé sur le poste.
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, test } from "node:test";
import { findPython } from "../src/harnais.ts";
import type { Sondes } from "../src/prerequis.ts";
import { relayToken } from "../src/relay.ts";
import { buildServer } from "../src/server.ts";
import { SessionManager } from "../src/sessions.ts";
import { Store } from "../src/store.ts";
import type { NormalizedEvent } from "../../../packages/protocol/src/index.ts";

delete process.env.HUD_HARNAIS_ROOT;
const FAKE = join(import.meta.dirname, "fake-agent.mjs");
const TOKEN = "jeton-d-essai-0123456789abcdef";
const PYTHON = findPython()!;
const sondes: Sondes = { python: () => PYTHON, git: () => "git", version: async () => "3.13" };
const sansGit: Sondes = { ...sondes, git: () => null };

let dir: string;
let racine: string;
let compte: string;
let journal: string;
let panne: string;
let marche: string;
let env: Record<string, string>;
let store: Store;
let mgr: SessionManager;
let events: NormalizedEvent[];

// Le faux paquet : il note sa ligne de commande et rend la ligne JSON du montage.
const MONTAGE = `import json, os, sys
open(os.environ["FAKE_POSE"], "a", encoding="utf-8").write(json.dumps({"qui": "paquet", "args": " ".join(sys.argv[1:]), "cwd": os.getcwd()}) + "\\n")
panne = os.environ["FAKE_PANNE"]
rate = os.path.exists(panne) and open(panne, encoding="utf-8").read() == "montage"
echecs = [{"quoi": "/x/CTO/brain", "raison": "accès refusé"}] if rate else []
print(json.dumps({"format": 1, "ok": not rate, "go": True, "racine": "", "cto": "", "poses": [], "deja": [], "echecs": echecs}))
sys.exit(1 if rate else 0)
`;

function paquet(dossier: string, version: string): void {
  mkdirSync(join(dossier, "py"), { recursive: true });
  mkdirSync(join(dossier, ".claude-plugin"), { recursive: true });
  writeFileSync(join(dossier, "py", "main.py"), MONTAGE);
  writeFileSync(join(dossier, ".claude-plugin", "plugin.json"), JSON.stringify({ name: "harnais", version }));
}
const pose = () => join(compte, "plugins", "marketplaces", "atelier");

function manager(): SessionManager {
  const m = new SessionManager(store, {
    roots: [racine],
    claudeProjectsDir: null,
    antigravityBrainDir: null,
    antigravitySummaries: null,
    initTimeoutMs: 10000,
    command: () => ({ ok: true, cmd: { command: process.execPath, args: [FAKE], env: { ...process.env, CLAUDE_CONFIG_DIR: compte, FAKE_LOAD_ANY: "1", FAKE_POSE: journal, FAKE_PANNE: panne, FAKE_MARCHE: marche, ...env } } }),
  });
  m.on("event", (e: NormalizedEvent) => events.push(e));
  return m;
}

// Le faux paquet hérite de l'environnement du service, comme le vrai.
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "pose-"));
  racine = join(dir, "agents");
  compte = join(dir, "claude");
  journal = join(dir, "pose.jsonl");
  panne = join(dir, "panne");
  marche = join(dir, "marche");
  mkdirSync(racine);
  mkdirSync(compte);
  paquet(marche, "1.4.2");
  process.env.FAKE_POSE = journal;
  process.env.FAKE_PANNE = panne;
  env = {};
  events = [];
  store = new Store(":memory:");
  mgr = manager();
});
afterEach(async () => {
  await mgr.shutdown();
  store.close();
  rmSync(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
});

const lignes = (): { qui: string; args: string; cwd: string }[] => (existsSync(journal) ? readFileSync(journal, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)) : []);
const gestes = () => lignes().map((l) => (l.qui === "paquet" ? "montage" : l.args.split(" ").slice(1, l.args.includes("marketplace") ? 3 : 2).join(" ")));
const derniere = () => (events.filter((e) => (e.payload as any)?.harnaisCto).at(-1)!.payload as any).harnaisCto as { etat: string; raison?: string; detail?: string };
const cartes = () => events.filter((e) => e.type === "history" && (e.payload as any).harnaisCto).map((e) => (e.payload as any).harnaisCto.etat as string);
async function attendre(pred: () => boolean): Promise<void> {
  for (let i = 0; i < 1500; i++) {
    if (pred()) return;
    await new Promise((r) => setTimeout(r, 10));
  }
  throw new Error("jamais venu ; cartes : " + cartes().join(", ") + " ; " + JSON.stringify(mgr.etatCto().pose));
}
const fini = () => attendre(() => mgr.etatCto().pose.etat !== "en_cours");
const tour = async (id: string, texte: string) => {
  const n = events.length;
  await mgr.prompt(id, texte);
  await attendre(() => events.slice(n).some((e) => e.type === "turn_complete"));
};

test("les trois commandes dans l'ordre, puis le CTO repart ; « en place » seulement après la preuve", async () => {
  env = { FAKE_PAQUET_CHARGE: "1.4.2" };
  const s = await mgr.creerCto("claude");
  const [a, b] = await Promise.all([mgr.poserHarnais(sondes), mgr.poserHarnais(sondes)]);
  assert.deepEqual([a.pose.etat, b.pose.etat], ["en_cours", "en_cours"]);
  await attendre(() => cartes().length === 2);
  assert.deepEqual(gestes(), ["marketplace add", "montage", "install"]);
  const [add, montage, install] = lignes();
  assert.equal(add!.args, "plugin marketplace add https://github.com/PetitPelican/hud-harness.git --json");
  const dossier = store.getSetting<{ dossier: string }>("cto")!.dossier;
  assert.equal(montage!.args, `atelier-monte --racine ${join(dossier, "..")} --sans-poste --json --go`);
  assert.equal(install!.cwd, dossier);
  assert.deepEqual(mgr.etatCto().pose, { etat: "repos", raison: null });
  assert.equal(mgr.etatCto().harnais, "pose");
  assert.deepEqual(cartes(), ["en_cours", "pose"]);
  assert.match((events.filter((e) => (e.payload as any)?.harnaisCto).at(-1)!.payload as any).text, /^<harnais-cto>Harnais posé. Écris au CTO/);
  await assert.rejects(() => mgr.poserHarnais(sondes), /déjà posé/);
  await tour(s.id, "bonjour");
  assert.equal(mgr.etatCto().harnais, "en_place");
  assert.equal(mgr.etatCto().gardesManquantes, false);
  assert.equal(cartes().at(-1), "en_place");
  assert.equal(mgr.list().length, 1);
});

test("paquet trop ancien : mis à jour ; resté ancien, le montage n'est pas lancé", async () => {
  await mgr.creerCto("claude");
  paquet(pose(), "1.4.1");
  paquet(marche, "1.4.1");
  await mgr.poserHarnais(sondes);
  await fini();
  assert.deepEqual(gestes(), ["marketplace update"]);
  assert.match(mgr.etatCto().pose.raison!, /trop ancien$/);
  assert.match(derniere().detail!, /1\.4\.1.*1\.4\.2/);
  paquet(marche, "1.5.0");
  await mgr.poserHarnais(sondes);
  await attendre(() => gestes().includes("install"));
  await fini();
  assert.equal(mgr.etatCto().pose.etat, "repos");
});

for (const [quoi, attendu, detail, faits] of [
  ["add", /téléchargé$/, /réseau coupé/, ["marketplace add"]],
  ["montage", /montée$/, /brain : accès refusé/, ["marketplace add", "montage"]],
  ["install", /inscrit$/, /inscription refusée/, ["marketplace add", "montage", "install"]],
] as const) {
  test(`échec à « ${quoi} » : la raison, pas de reprise de lui-même, « Réessayer » réussit`, async () => {
    await mgr.creerCto("claude");
    writeFileSync(panne, quoi);
    await mgr.poserHarnais(sondes);
    await fini();
    assert.equal(mgr.etatCto().pose.etat, "echec");
    assert.match(mgr.etatCto().pose.raison!, attendu);
    assert.equal(derniere().raison, mgr.etatCto().pose.raison);
    assert.match(derniere().detail!, detail);
    assert.deepEqual(gestes(), faits);
    assert.deepEqual(cartes(), ["en_cours", "echec"]);
    await mgr.poserHarnais(sondes, true);
    assert.deepEqual(gestes(), faits, "jamais deux fois de lui-même");
    rmSync(panne);
    assert.equal((await mgr.poserHarnais(sondes)).pose.etat, "en_cours");
    await attendre(() => cartes().length === 4);
    assert.equal(gestes().at(-1), "install");
  });
}

test("Claude reparti sans le paquet : échec ; refusé sans CTO ou sans prérequis, et de lui-même il se tait", async () => {
  await assert.rejects(() => mgr.poserHarnais(sondes), /pas de CTO/);
  env = { FAKE_PAQUET_CHARGE: "0.0.0-absent" };
  const s = await mgr.creerCto("claude");
  await assert.rejects(() => mgr.poserHarnais(sansGit), /Python 3\.9 ou plus et Git/);
  await mgr.poserHarnais(sansGit, true);
  assert.deepEqual([lignes(), cartes()], [[], []]);
  env = { FAKE_PAQUET_CHARGE: "sans" };
  await mgr.poserHarnais(sondes);
  await attendre(() => cartes().length === 2);
  await tour(s.id, "bonjour");
  assert.equal(mgr.etatCto().harnais, "pose");
  assert.equal(mgr.etatCto().pose.etat, "echec");
  assert.match(mgr.etatCto().pose.raison!, /sans charger/);
});

test("pendant un tour, rien n'est lancé avant sa fin", async () => {
  const s = await mgr.creerCto("claude");
  await mgr.prompt(s.id, "lent");
  await mgr.poserHarnais(sondes);
  await new Promise((r) => setTimeout(r, 500));
  assert.equal(mgr.get(s.id)!.status, "running");
  assert.deepEqual(lignes(), []);
  mgr.cancel(s.id);
  await attendre(() => gestes().includes("install"));
  await fini();
});

test("HUD relancé pendant la pose : échec avec la raison, rien ne repart seul", async () => {
  const s = await mgr.creerCto("claude");
  await mgr.prompt(s.id, "lent");
  await mgr.poserHarnais(sondes);
  await mgr.shutdown();
  events = [];
  mgr = manager();
  assert.deepEqual(mgr.etatCto().pose, { etat: "echec", raison: "HUD a été relancé pendant la pose" });
  await mgr.poserHarnais(sondes, true);
  assert.deepEqual(lignes(), []);
  const carte = store.eventsSince(s.id, 0, "claude").filter((e) => (e.payload as any)?.harnaisCto).at(-1)!;
  assert.equal((carte.payload as any).harnaisCto.etat, "echec");
});

test("Antigravity : « en place » dès les trois commandes, sans promettre de gardes", async () => {
  env = { FAKE_GEMINI: "1" };
  await mgr.creerCto("antigravity");
  await mgr.poserHarnais(sondes);
  await attendre(() => cartes().includes("en_place"));
  assert.equal(mgr.etatCto().harnais, "en_place");
  assert.equal(mgr.etatCto().gardesManquantes, true);
  assert.equal(mgr.list()[0]!.gardesManquantes, true);
});

const serveur = (git: () => boolean = () => true) =>
  buildServer({ config: { dataDir: dir, host: "127.0.0.1", port: 0, token: TOKEN, roots: [racine], webDir: null }, manager: mgr, providers: () => [], sondes: { ...sondes, git: () => (git() ? "git" : null) } });
const appelant = (app: Awaited<ReturnType<typeof serveur>>) => {
  const demander = (method: "GET" | "POST") => (url: string, payload?: object, jeton = TOKEN) => app.inject({ method, url, payload, headers: { authorization: `Bearer ${jeton}`, host: "127.0.0.1" } });
  return { lire: async () => (await demander("GET")("/api/prerequis")).json().harnais, poster: demander("POST") };
};
const calme = () => new Promise((r) => setTimeout(r, 600));

test("sans le paquet, rien ne part tout seul : ni à la création du CTO, ni à la fin d'un tour ; le bouton lance les trois", async () => {
  const app = await serveur();
  try {
    const { lire, poster } = appelant(app);
    const cree = (await poster("/api/cto", { provider: "claude" })).json();
    await calme();
    await tour(cree.id, "bonjour");
    await calme();
    assert.deepEqual([lignes(), cartes()], [[], []]);
    assert.deepEqual(await lire(), { etat: "absent", version: null, raison: null, detail: null });
    assert.equal((await poster("/api/cto/harnais", undefined, relayToken(TOKEN, cree.id))).statusCode, 401);
    assert.equal((await poster("/api/cto/harnais")).statusCode, 200);
    await attendre(() => cartes().length === 2);
    assert.deepEqual(gestes(), ["marketplace add", "montage", "install"]);
    assert.equal((await lire()).etat, "installe");
  } finally {
    await app.close();
  }
});

test("le paquet seul, sans CTO : 409 sans Git, une seule commande pour deux clics, puis le CTO le reçoit sans autre bouton", async () => {
  let git = false;
  const app = await serveur(() => git);
  try {
    const { lire, poster } = appelant(app);
    assert.equal((await poster("/api/prerequis/harnais", undefined, relayToken(TOKEN, "s1"))).statusCode, 401);
    const non = await poster("/api/prerequis/harnais");
    assert.equal(non.statusCode, 409);
    assert.match(non.json().error, /Python 3\.9 ou plus et Git/);
    assert.deepEqual(lignes(), []);
    git = true;
    rmSync(racine, { recursive: true }); // un poste neuf : le dossier des agents n'existe pas encore
    const [a, b] = await Promise.all([poster("/api/prerequis/harnais"), poster("/api/prerequis/harnais")]);
    assert.deepEqual([a.json().harnais.etat, b.json().harnais.etat], ["en_cours", "en_cours"]);
    // Créé pendant le téléchargement : sa pose l'attend au lieu d'en lancer un second.
    await poster("/api/cto", { provider: "claude" });
    await attendre(() => cartes().length === 2);
    assert.deepEqual(gestes(), ["marketplace add", "montage", "install"]);
    assert.deepEqual(await lire(), { etat: "installe", version: "1.4.2", raison: null, detail: null });
    await poster("/api/prerequis/harnais");
    await calme();
    assert.equal(gestes().length, 3, "déjà là : rien ne repart");
  } finally {
    await app.close();
  }
});

test("le paquet seul qui échoue : la cause et son détail, puis « Réessayer » ; trop ancien, il se dit et se met à jour", async () => {
  const app = await serveur();
  try {
    const { lire, poster } = appelant(app);
    writeFileSync(panne, "add");
    await poster("/api/prerequis/harnais");
    await attendre(() => gestes().length === 1);
    let vu = await lire();
    for (let i = 0; i < 200 && vu.etat === "en_cours"; i++) (await new Promise((r) => setTimeout(r, 10)), (vu = await lire()));
    assert.equal(vu.etat, "echec");
    assert.match(vu.raison, /téléchargé$/);
    assert.match(vu.detail, /réseau coupé/);
    rmSync(panne);
    paquet(pose(), "1.4.1");
    mgr = await (async () => (await mgr.shutdown(), manager()))();
    assert.equal((await mgr.lirePoste(sondes)).harnais!.etat, "ancien");
    await mgr.installerPaquet(sondes);
    await attendre(() => gestes().includes("marketplace update"));
    for (let i = 0; i < 200 && (await mgr.lirePoste(sondes)).harnais!.etat === "en_cours"; i++) await new Promise((r) => setTimeout(r, 10));
    assert.deepEqual((await mgr.lirePoste(sondes)).harnais, { etat: "installe", version: "1.4.2", raison: null, detail: null });
  } finally {
    await app.close();
  }
});

test("la route : jeton de l'humain seulement, 409 sans Git ; le paquet déjà sur le poste, la pose part à la création", async () => {
  let git = false;
  paquet(pose(), "1.4.2");
  const app = await serveur(() => git);
  try {
    const appel = appelant(app).poster;
    assert.equal((await appel("/api/cto/harnais")).statusCode, 409);
    git = true;
    const cree = (await appel("/api/cto", { provider: "claude" })).json();
    await attendre(() => cartes().length === 2);
    assert.deepEqual(gestes(), ["montage", "install"]);
    assert.equal((await appel("/api/cto/harnais", undefined, relayToken(TOKEN, cree.id))).statusCode, 401);
    const deja = await appel("/api/cto/harnais");
    assert.equal(deja.statusCode, 409);
    assert.match(deja.json().error, /déjà posé/);
  } finally {
    await app.close();
  }
});
