// Les gardes du harnais : un agent créé sur un compte Claude à part, et un agent d'avant qu'on branche d'un clic.
// Tout est jetable : le dossier personnel, le compte, le paquet et les agents vivent dans un dossier temporaire.
import assert from "node:assert/strict";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import type { FastifyInstance } from "fastify";
import { buildServer } from "../src/server.ts";
import { SessionManager } from "../src/sessions.ts";
import { Store } from "../src/store.ts";

const FAKE = join(import.meta.dirname, "fake-agent.mjs");
const TOKEN = "jeton-d-essai-0123456789abcdef";
const VARIABLES = ["HOME", "USERPROFILE", "HUD_HARNAIS_ROOT", "HUD_PROFILS_DIR", "CLAUDE_CONFIG_DIR"] as const;
const avant = VARIABLES.map((v) => [v, process.env[v]] as const);
let dir: string;
let atelier: string;
let compte: string;
let store: Store;
let mgr: SessionManager;
let app: FastifyInstance;
let base: string;

before(async () => {
  dir = mkdtempSync(join(tmpdir(), "hud-gardes-"));
  for (const v of VARIABLES) delete process.env[v];
  process.env.HOME = process.env.USERPROFILE = join(dir, "maison");
  mkdirSync(process.env.HOME);
  assert.equal(homedir(), join(dir, "maison"), "le vrai dossier personnel ne doit jamais servir ici");
  atelier = join(dir, "atelier");
  compte = join(dir, "compte");
  mkdirSync(atelier);
  // Le paquet n'est que dans le compte à part.
  const paquet = join(compte, "plugins", "marketplaces", "atelier");
  mkdirSync(join(paquet, ".claude-plugin"), { recursive: true });
  mkdirSync(join(paquet, "py"));
  writeFileSync(join(paquet, ".claude-plugin", "plugin.json"), JSON.stringify({ version: "9.9.9" }));
  writeFileSync(join(paquet, "py", "main.py"), "raise SystemExit(0)\n");
  cpSync(paquet, join(dir, "marche"), { recursive: true });
  store = new Store(":memory:");
  mgr = new SessionManager(store, {
    roots: [atelier],
    attachmentsDir: join(dir, "attachments"),
    compteActif: () => compte,
    command: () => ({ ok: true, cmd: { command: process.execPath, args: [FAKE], env: { ...process.env, CLAUDE_CONFIG_DIR: compte, FAKE_POSE: join(dir, "pose.log"), FAKE_PANNE: join(dir, "panne"), FAKE_MARCHE: join(dir, "marche") } } }),
  });
  app = await buildServer({ config: { dataDir: dir, host: "127.0.0.1", port: 0, token: TOKEN, roots: [atelier], webDir: null, allowedHosts: [] }, manager: mgr, providers: () => [{ id: "claude", name: "Claude", available: true }] });
  await app.listen({ host: "127.0.0.1", port: 0 });
  base = `http://127.0.0.1:${(app.server.address() as { port: number }).port}`;
});

after(async () => {
  await app.close();
  await mgr.shutdown();
  store.close();
  for (const [nom, v] of avant) {
    if (v === undefined) delete process.env[nom];
    else process.env[nom] = v;
  }
  rmSync(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
});

const appel = async (chemin: string, corps?: unknown) => {
  const headers = { authorization: "Bearer " + TOKEN, "content-type": "application/json" };
  const r = await fetch(base + chemin, { headers, ...(corps ? { method: "POST", body: JSON.stringify(corps) } : {}) });
  return { statut: r.status, corps: (await r.json()) as any };
};
/** Claude inscrit le vrai chemin du dossier : sur Mac, le dossier temporaire se lit aussi par un lien. */
const vrai = (d: string): string => (existsSync(d) ? realpathSync.native(d) : d);
const inscrits = (c = compte): string[] => {
  const f = join(c, "plugins", "installed_plugins.json");
  return existsSync(f) ? (JSON.parse(readFileSync(f, "utf8")).plugins["harnais@atelier"] as { projectPath: string }[]).map((x) => vrai(x.projectPath)) : [];
};
const commandes = (): number => (existsSync(join(dir, "pose.log")) ? readFileSync(join(dir, "pose.log"), "utf8").trim().split("\n").length : 0);
const lue = async (cwd: string) => (await appel(`/api/harnais/agent?cwd=${encodeURIComponent(cwd)}`)).corps;
const brancher = (cwd: string) => appel("/api/harnais/agent/gardes", { cwd });
/** Un agent d'avant : un dossier avec ses consignes, jamais inscrit. */
function ancien(nom: string, fichiers: Record<string, string> = {}): string {
  const cwd = join(atelier, nom);
  mkdirSync(join(cwd, ".claude"), { recursive: true });
  writeFileSync(join(cwd, "CLAUDE.md"), "# Mes consignes\r\nÀ REMPLIR\r\n");
  for (const [f, texte] of Object.entries(fichiers)) writeFileSync(join(cwd, ".claude", f), texte);
  return cwd;
}
const contenu = (cwd: string, f: string) => readFileSync(join(cwd, f), "utf8");

test("un agent créé sur un compte à part naît inscrit : le paquet se cherche dans ce compte", async () => {
  const r = (await appel("/api/harnais/agents", { name: "Neuf", parentDir: atelier, enabledToolTypes: [], dryRun: false })).corps;
  assert.deepEqual([r.ok, r.harnaisApplied, r.gardesManquent], [true, true, null]);
  assert.ok(inscrits().includes(vrai(join(atelier, "Neuf"))));
  assert.equal((await lue(join(atelier, "Neuf"))).gardesManquantes, false);
});

test("un agent d'avant : HUD dit que ses gardes manquent, et rien n'est écrit sans le clic", async () => {
  const cwd = ancien("Avant", { "settings.json": '{"permissions":{"deny":["Artifact"]}}' });
  const n = commandes();
  assert.equal((await lue(cwd)).gardesManquantes, true);
  const vue = (await appel("/api/harnais")).corps.agents.find((a: { cwd: string }) => a.cwd === cwd);
  assert.equal(vue.gardesManquantes, true);
  assert.deepEqual([commandes(), contenu(cwd, ".claude/settings.json")], [n, '{"permissions":{"deny":["Artifact"]}}']);

  const r = await brancher(cwd);
  assert.deepEqual([r.statut, r.corps.ok, r.corps.raison], [200, true, null]);
  assert.match(r.corps.message, /Gardes branchées pour Avant/);
  assert.ok(inscrits().includes(vrai(cwd)));
  assert.equal(contenu(cwd, "CLAUDE.md"), "# Mes consignes\r\nÀ REMPLIR\r\n");
  assert.deepEqual(JSON.parse(contenu(cwd, ".claude/settings.json")).permissions, { deny: ["Artifact"] });
  const apres = await lue(cwd);
  assert.deepEqual([apres.gardesManquantes, apres.harnaisVersion], [false, "9.9.9"]);
});

test("un fichier de réglages illisible : refus dit, aucune commande, fichier intact", async () => {
  for (const f of ["settings.json", "settings.local.json"]) {
    const cwd = ancien("Casse-" + f, { [f]: "{ pas du json" });
    const n = commandes();
    const r = await brancher(cwd);
    assert.equal(r.corps.ok, false);
    assert.ok(r.corps.raison.includes(f) && /ne se lit pas/.test(r.corps.raison), r.corps.raison);
    assert.deepEqual([commandes(), contenu(cwd, ".claude/" + f)], [n, "{ pas du json"]);
  }
});

test("un réglage local qui coupe le paquet : HUD ne le change pas et ne dit pas « branchées »", async () => {
  const local = '{"enabledPlugins":{"harnais@atelier":false}}';
  const cwd = ancien("Coupe", { "settings.local.json": local });
  const r = await brancher(cwd);
  assert.equal(r.corps.ok, false);
  assert.match(r.corps.raison, /restent inactives/);
  assert.equal(contenu(cwd, ".claude/settings.local.json"), local);
  assert.equal((await lue(cwd)).gardesManquantes, true);
});

test("un refus de Claude se dit ; un dossier que HUD ne montre pas est refusé", async () => {
  const cwd = ancien("Refus");
  writeFileSync(join(dir, "panne"), "install");
  try {
    const r = await brancher(cwd);
    assert.equal(r.corps.ok, false);
    assert.match(r.corps.raison, /inscription refusée/);
  } finally {
    rmSync(join(dir, "panne"));
  }
  const n = commandes();
  const dehors = join(dir, "dehors");
  mkdirSync(dehors);
  assert.equal((await brancher(dehors)).statut, 403);
  assert.deepEqual([commandes(), existsSync(join(dehors, ".claude"))], [n, false]);
});

test("un agent réglé sur un autre compte est inscrit sur ce compte aussi, paquet téléchargé s'il y manque", async () => {
  const cwd = ancien("Ailleurs");
  const autre = join(dir, "autre-compte");
  const s = await mgr.create({ provider: "claude", cwd });
  store.setSetting("claudeDirs", { [s.id]: autre });
  assert.equal((await brancher(cwd)).corps.ok, true);
  assert.ok(inscrits().includes(vrai(cwd)));
  assert.ok(inscrits(autre).includes(vrai(cwd)));
  assert.equal((await lue(cwd)).gardesManquantes, false);
});
