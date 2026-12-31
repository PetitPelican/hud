// Les gardes du harnais chez OpenCode : l'état lu, la pose et le retrait sur le clic, et la carte d'autorisation.
// Tout est jetable : dossier personnel, configuration d'OpenCode, compte et faux paquet. La vraie pose ne part jamais.
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, beforeEach, test } from "node:test";
import type { FastifyInstance } from "fastify";
import { buildServer } from "../src/server.ts";
import { SessionManager } from "../src/sessions.ts";
import { Store } from "../src/store.ts";
import type { NormalizedEvent } from "../../../packages/protocol/src/index.ts";

const FAKE = join(import.meta.dirname, "fake-agent.mjs");
const TOKEN = "jeton-d-essai-0123456789abcdef";
const VARIABLES = ["HOME", "USERPROFILE", "XDG_CONFIG_HOME", "HUD_HARNAIS_ROOT", "HUD_PROFILS_DIR", "CLAUDE_CONFIG_DIR"] as const;
const avant = VARIABLES.map((v) => [v, process.env[v]] as const);
let dir: string;
let atelier: string;
let compte: string;
let paquet: string;
let store: Store;
let mgr: SessionManager;
let app: FastifyInstance;
let base: string;
const events: NormalizedEvent[] = [];

// Le faux paquet fait ce que le vrai annonce (`opencode --go`, `--retire --go`), dans la configuration jetable.
const FAUX = `import os, shutil, sys
ici = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
d = os.path.join(os.environ["XDG_CONFIG_HOME"], "opencode")
with open(os.path.join(os.environ["HOME"], "commandes.log"), "a", encoding="utf-8") as f:
    f.write(" ".join(sys.argv[1:]) + "\\n")
panne = os.path.join(os.environ["HOME"], "panne")
if os.path.isfile(panne):
    mode = open(panne, encoding="utf-8").read()
    if mode == "echec":
        sys.stderr.write("disque plein\\n")
        sys.exit(1)
    sys.exit(0)
if "--retire" in sys.argv:
    os.remove(os.path.join(d, "plugins", "harnais.ts"))
    shutil.rmtree(os.path.join(d, "harnais"), ignore_errors=True)
else:
    os.makedirs(os.path.join(d, "plugins"), exist_ok=True)
    shutil.copytree(os.path.join(ici, ".claude-plugin"), os.path.join(d, "harnais", ".claude-plugin"), dirs_exist_ok=True)
    open(os.path.join(d, "plugins", "harnais.ts"), "w").write("// faux chargeur")
`;

before(async () => {
  dir = mkdtempSync(join(tmpdir(), "hud-gardes-oc-"));
  for (const v of VARIABLES) delete process.env[v];
  process.env.HOME = process.env.USERPROFILE = join(dir, "maison");
  process.env.XDG_CONFIG_HOME = join(dir, "config");
  mkdirSync(process.env.HOME);
  assert.equal(homedir(), join(dir, "maison"), "le vrai dossier personnel ne doit jamais servir ici");
  atelier = join(dir, "atelier");
  compte = join(dir, "compte");
  mkdirSync(atelier);
  paquet = join(compte, "plugins", "marketplaces", "atelier");
  mkdirSync(join(paquet, ".claude-plugin"), { recursive: true });
  mkdirSync(join(paquet, "py"));
  writeFileSync(join(paquet, ".claude-plugin", "plugin.json"), JSON.stringify({ version: "9.9.9" }));
  writeFileSync(join(paquet, "py", "main.py"), FAUX);
  store = new Store(":memory:");
  mgr = new SessionManager(store, {
    roots: [atelier],
    attachmentsDir: join(dir, "attachments"),
    compteActif: () => compte,
    opencodeEnv: process.env,
    command: () => ({ ok: true, cmd: { command: process.execPath, args: [FAKE], env: { ...process.env } } }),
  });
  mgr.on("event", (e: NormalizedEvent) => events.push(e));
  app = await buildServer({ config: { dataDir: dir, host: "127.0.0.1", port: 0, token: TOKEN, roots: [atelier], webDir: null, allowedHosts: [] }, manager: mgr, providers: () => [{ id: "opencode", name: "OpenCode", available: true }] });
  await app.listen({ host: "127.0.0.1", port: 0 });
  base = `http://127.0.0.1:${(app.server.address() as { port: number }).port}`;
});

after(async () => {
  for (const s of mgr.list()) {
    const conn = (mgr as any).live.get(s.id)?.conn;
    await mgr.remove(s.id);
    if (conn) await conn.done;
  }
  await app.close();
  await mgr.shutdown();
  store.close();
  for (const [nom, v] of avant) {
    if (v === undefined) delete process.env[nom];
    else process.env[nom] = v;
  }
  rmSync(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
});

beforeEach(() => {
  writeFileSync(join(paquet, "py", "opencode.py"), "# le traducteur\n");
  rmSync(join(dir, "maison", "panne"), { force: true });
});

const appel = async (chemin: string, corps?: unknown) => {
  const headers = { authorization: "Bearer " + TOKEN, "content-type": "application/json" };
  const r = await fetch(base + chemin, { headers, ...(corps ? { method: "POST", body: JSON.stringify(corps) } : {}) });
  return { statut: r.status, corps: (await r.json()) as any };
};
const geste = (g: string) => appel("/api/harnais/opencode", { geste: g });
const etat = async () => (await appel("/api/harnais")).corps.opencode;
const commandes = (): string[] => {
  const f = join(dir, "maison", "commandes.log");
  return existsSync(f) ? readFileSync(f, "utf8").trim().split(/\r?\n/) : [];
};
const temoin = (texte: string) => {
  mkdirSync(join(dir, "maison", ".claude", "opencode"), { recursive: true });
  writeFileSync(join(dir, "maison", ".claude", "opencode", "temoin.json"), texte);
};
// L'heure locale sans fuseau, à la seconde, comme le paquet l'écrit.
const local = (d: Date) => new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 19);
const charge = (version: string, quand = local(new Date())) => temoin(JSON.stringify({ quand, version, dossier: join(atelier, "A") }));
const jusqua = async (ok: () => boolean) => {
  for (let i = 0; i < 400 && !ok(); i++) await new Promise((r) => setTimeout(r, 25));
  assert.ok(ok(), "attendu jamais arrivé");
};

test("rien de posé : l'état le dit, et le lire ne lance aucune commande", async () => {
  assert.deepEqual(await etat(), { posee: null, temoin: null, temoinIllisible: false, chargee: false });
  assert.deepEqual(commandes(), []);
});

test("poser puis retirer, chacun sur le clic, par le paquet du compte actif", async () => {
  const r = await geste("poser");
  assert.deepEqual([r.statut, r.corps.ok, r.corps.raison], [200, true, null]);
  assert.match(r.corps.message, /tous les agents OpenCode/);
  assert.deepEqual(commandes(), ["opencode --go"]);
  assert.deepEqual(await etat(), { posee: "9.9.9", temoin: null, temoinIllisible: false, chargee: false });
  // Un témoin resté d'une pose précédente ne prouve rien sur celle-ci.
  charge("9.9.9", "2020-01-01T00:00:00");
  assert.equal((await etat()).chargee, false);
  const quand = local(new Date());
  charge("9.9.9", quand);
  const e = await etat();
  assert.deepEqual([e.chargee, e.temoin.version, e.temoin.quand], [true, "9.9.9", quand]);
  charge("9.9.8");
  assert.equal((await etat()).chargee, false);
  temoin("{ pas du json");
  assert.deepEqual([(await etat()).temoinIllisible, (await etat()).chargee], [true, false]);

  const retrait = await geste("retirer");
  assert.deepEqual([retrait.corps.ok, retrait.corps.raison], [true, null]);
  assert.deepEqual(commandes(), ["opencode --go", "opencode --retire --go"]);
  assert.equal((await etat()).posee, null);
});

test("un paquet d'avant : refus qui dit la version, aucune commande", async () => {
  rmSync(join(paquet, "py", "opencode.py"));
  const n = commandes().length;
  const r = await geste("poser");
  assert.equal(r.corps.ok, false);
  assert.match(r.corps.raison, /9\.9\.9.*1\.5\.0/);
  assert.equal(commandes().length, n);
});

test("une commande qui échoue, ou qui ne pose rien, ne se dit pas réussie", async () => {
  writeFileSync(join(dir, "maison", "panne"), "echec");
  const r = await geste("poser");
  assert.equal(r.corps.ok, false);
  assert.match(r.corps.raison, /disque plein/);
  writeFileSync(join(dir, "maison", "panne"), "muette");
  const muette = await geste("poser");
  assert.equal(muette.corps.ok, false);
  assert.match(muette.corps.raison, /ne sont pas posées/);
});

test("un geste inconnu est refusé", async () => {
  const n = commandes().length;
  assert.equal((await geste("reposer")).statut, 400);
  assert.equal(commandes().length, n);
});

test("une demande d'OpenCode sans « toujours » attend l'humain, et la carte dit que le motif n'arrive pas", async () => {
  const cwd = join(atelier, "B");
  mkdirSync(cwd);
  assert.equal((await geste("poser")).corps.ok, true);
  const s = await mgr.create({ provider: "opencode", cwd });
  const demandes = () => events.filter((e) => e.sessionId === s.id && e.type === "permission_request").map((e) => e.payload as any);
  // Même un « toujours » déjà retenu pour ce genre de geste ne répond pas à sa place.
  store.updateSession(s.id, { always: ["execute", "Lancer npm test", "shell"] });
  await mgr.prompt(s.id, "permission muette");
  await jusqua(() => demandes().length === 1);
  await new Promise((r) => setTimeout(r, 1200));
  assert.equal(events.filter((e) => e.sessionId === s.id && e.type === "permission_resolved").length, 0);
  assert.deepEqual(demandes()[0].options.map((o: any) => o.kind), ["allow_once", "reject_once"]);
  assert.equal(demandes()[0].sansMotif, true);
  mgr.resolvePermission(s.id, demandes()[0].requestId, "deny");
  await jusqua(() => mgr.list().find((x) => x.id === s.id)?.status === "idle");
  // Retirées, HUD ne prête plus de motif à la demande.
  assert.equal((await geste("retirer")).corps.ok, true);
  await mgr.prompt(s.id, "permission muette");
  await jusqua(() => demandes().length === 2);
  assert.equal(demandes()[1].sansMotif, undefined);
  mgr.resolvePermission(s.id, demandes()[1].requestId, "deny");
});

test("le CTO sur OpenCode n'est dit sans protections que tant que les gardes n'y sont pas vues chargées", async () => {
  rmSync(join(dir, "maison", ".claude", "opencode"), { recursive: true, force: true });
  // Le CTO ne se crée que sur un poste sans agent.
  for (const s of mgr.list()) await mgr.remove(s.id);
  const cree = await appel("/api/cto", { provider: "opencode" });
  assert.equal(cree.statut, 200, JSON.stringify(cree.corps));
  // La création regarde le poste en arrière-plan : l'essai l'attend avant de tout fermer.
  await mgr.poserHarnais(undefined, true);
  const lu = () => mgr.list().find((x) => x.id === cree.corps.id)!.gardesManquantes === true;
  assert.equal(lu(), true);
  await geste("poser");
  assert.equal(lu(), true);
  charge("9.9.9");
  assert.equal(lu(), false);
  await geste("retirer");
  assert.equal(lu(), true);
});
