// Changer le profil d'un agent : le service de bout en bout, avec le faux agent et un faux paquet qui rend
// chaque réponse du contrat. Les agents sont jetables, dans un dossier temporaire.
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import type { FastifyInstance } from "fastify";
import { inspectAgentHarnais } from "../src/harnais.ts";
import { agentKey, detectProfileClass } from "../src/profiles.ts";
import { chargerReglages } from "../src/reglages-store.ts";
import { buildServer } from "../src/server.ts";
import { SessionManager } from "../src/sessions.ts";
import { Store } from "../src/store.ts";

const FAKE = join(import.meta.dirname, "fake-agent.mjs");
const TOKEN = "jeton-d-essai-0123456789abcdef";
const CONSIGNES = "CLAUDE.md";
const avant = { racine: process.env.HUD_HARNAIS_ROOT, fiches: process.env.HUD_PROFILS_DIR };
let dir: string;
let store: Store;
let mgr: SessionManager;
let app: FastifyInstance;
let base: string;

before(async () => {
  dir = mkdtempSync(join(tmpdir(), "hud-profil-"));
  const fiches = join(dir, "claude-profils");
  mkdirSync(fiches);
  for (const [id, classe] of [["dev", "exécutants"], ["qa", "conseillers"]]) writeFileSync(join(fiches, id + ".md"), `---\nprofil: ${id}\ntitre: ${id} — essai\nclasse: ${classe}\n---\n\nFiche.\n`);
  process.env.HUD_HARNAIS_ROOT = join(import.meta.dirname, "fixtures", "faux-paquet-profil");
  process.env.HUD_PROFILS_DIR = fiches;
  const marche = join(dir, "compte", "plugins", "marketplaces", "atelier", ".claude-plugin");
  mkdirSync(marche, { recursive: true });
  writeFileSync(join(marche, "plugin.json"), JSON.stringify({ version: "9.9.9" }));
  store = new Store(":memory:");
  mgr = new SessionManager(store, {
    roots: [dir],
    attachmentsDir: join(dir, "attachments"),
    command: () => ({ ok: true, cmd: { command: process.execPath, args: [FAKE], env: { ...process.env, FAKE_CONFIG: "1", CLAUDE_CONFIG_DIR: join(dir, "compte"), FAKE_POSE: join(dir, "pose.log"), FAKE_PANNE: join(dir, "panne") } } }),
  });
  app = await buildServer({ config: { dataDir: dir, host: "127.0.0.1", port: 0, token: TOKEN, roots: [dir], webDir: null, allowedHosts: [] }, manager: mgr, providers: () => [{ id: "claude", name: "Claude", available: true }] });
  await app.listen({ host: "127.0.0.1", port: 0 });
  base = `http://127.0.0.1:${(app.server.address() as { port: number }).port}`;
});

after(async () => {
  await app.close();
  await mgr.shutdown();
  store.close();
  for (const [nom, v] of [["HUD_HARNAIS_ROOT", avant.racine], ["HUD_PROFILS_DIR", avant.fiches]] as const) {
    if (v === undefined) delete process.env[nom];
    else process.env[nom] = v;
  }
  rmSync(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
});

const appel = async (chemin: string, corps?: unknown, methode = "POST") => {
  const headers = { authorization: "Bearer " + TOKEN, "content-type": "application/json" };
  const r = await fetch(base + chemin, { headers, ...(corps ? { method: methode, body: JSON.stringify(corps) } : {}) });
  return { statut: r.status, corps: (await r.json()) as any };
};

function agent(nom: string, regle: object = {}): string {
  const cwd = join(dir, nom);
  mkdirSync(join(cwd, ".claude"), { recursive: true });
  writeFileSync(join(cwd, CONSIGNES), "# Agent d'essai\n");
  regler(cwd, regle);
  return cwd;
}
const regler = (cwd: string, regle: object) => writeFileSync(join(cwd, ".faux-profil.json"), JSON.stringify(regle));
const appels = (cwd: string): string[][] => (existsSync(join(cwd, ".faux-profil.appels")) ? readFileSync(join(cwd, ".faux-profil.appels"), "utf8").trim().split("\n").map((l) => JSON.parse(l)) : []);
const gestes = (cwd: string) => appels(cwd).filter((a) => a.includes("--go"));
const repos = async (id: string) => {
  for (let i = 0; i < 800 && mgr.get(id)!.status !== "idle"; i++) await new Promise((r) => setTimeout(r, 10));
  assert.equal(mgr.get(id)!.status, "idle");
};
const effortDe = (id: string) => mgr.get(id)!.options.find((o) => o.id === "effort")?.value;
const apercu = async (cwd: string, vers = "qa") => (await appel("/api/harnais/profil/apercu", { cwd, vers })).corps;
const appliquer = async (cwd: string, vers = "qa") => {
  const vu = await apercu(cwd, vers);
  return (await appel("/api/harnais/profil/appliquer", { cwd, vers, empreinte: vu.rapport.empreinte, vues: vu.ecrase })).corps;
};
const annuler = async (cwd: string) => (await appel("/api/harnais/profil/appliquer", { cwd, annuler: true })).corps;
/** Ce que l'agent a de réglé à part dans les réglages de l'Atelier. */
const regleDe = (cwd: string) => chargerReglages(store).agents[agentKey(cwd)];
const aPart = async (cwd: string, cases: object) => assert.equal((await appel("/api/reglages/moteurs", { agents: { [cwd]: cases } }, "PUT")).statut, 200);
const DE_QA = { modeles: { claude: "grand" }, effort: "haut", plafond: 400_000 };

test("l'état : la commande absente se dit, un dossier inconnu et une demande sans connexion sont refusés", async () => {
  const cwd = agent("Etat");
  const q = "/api/harnais/profil?cwd=" + encodeURIComponent(cwd);
  const r = await appel(q);
  assert.equal(r.corps.disponible, true);
  assert.deepEqual(r.corps.fiches.map((f: any) => f.id), ["dev", "qa"]);
  regler(cwd, { absent: true });
  assert.deepEqual((await appel(q)).corps, { disponible: false, ancien: true });
  regler(cwd, { illisible: true });
  const casse = (await appel(q)).corps;
  assert.match(casse.erreur, /^Le profil ne se lit pas\. Mets à jour/);
  assert.match(casse.detail, /Code 1/);
  assert.equal((await appel("/api/harnais/profil?cwd=" + encodeURIComponent(tmpdir()))).statut, 403);
  assert.equal((await appel("/api/harnais/profil/appliquer", { cwd: tmpdir(), vers: "qa", empreinte: "x" })).statut, 403);
  assert.equal((await fetch(base + q)).status, 401);
});

test("la fiche demandée est l'une de celles montrées, jamais un chemin ni une option", async () => {
  const cwd = agent("Valide");
  for (const vers of ["../qa", "--annule", "inconnue"]) assert.equal((await appel("/api/harnais/profil/apercu", { cwd, vers })).statut, 400);
  assert.equal((await appel("/api/harnais/profil/appliquer", { cwd, vers: "inconnue", empreinte: "x" })).corps.code, "profil_inconnu");
  assert.deepEqual(gestes(cwd), []);
});

test("changer puis annuler : agent arrêté, modèle, effort et plafond de la fiche réglés à part, redémarré, puis rendus", async () => {
  const cwd = agent("Change");
  const s = await mgr.create({ provider: "claude", cwd });
  await repos(s.id);
  const [modele, effort] = [mgr.get(s.id)!.model, effortDe(s.id)];
  assert.equal(modele, "petit");
  const r = await appliquer(cwd);
  assert.deepEqual([r.ok, r.relance, r.manques, r.etat.avant, r.sessionId], [true, "fait", [], "qa", s.id]);
  assert.deepEqual([mgr.get(s.id)!.model, effortDe(s.id)], ["grand", "haut"]);
  assert.deepEqual(regleDe(cwd), DE_QA);
  assert.ok(gestes(cwd)[0]!.includes("--agent-arrete") && gestes(cwd)[0]!.includes("--fiches"));
  const neuve = await mgr.create({ provider: "claude", cwd });
  await repos(neuve.id);
  assert.equal(mgr.get(neuve.id)!.model, "grand");

  const retour = await annuler(cwd);
  assert.deepEqual([retour.ok, retour.manques, retour.etat.avant], [true, [], null]);
  assert.deepEqual([mgr.get(s.id)!.model, effortDe(s.id)], [modele, effort]);
  assert.equal(regleDe(cwd), undefined);
});

test("un réglage posé à part par l'humain est dit avant d'être remplacé, et « Annuler » le rend avec le choix d'une conversation", async () => {
  const cwd = agent("APart");
  await aPart(cwd, { plafond: 100_000, effort: "bas" });
  const s = await mgr.create({ provider: "claude", cwd });
  await repos(s.id);
  await mgr.setModel(s.id, "petit");
  const avant = regleDe(cwd);
  const vu = await apercu(cwd);
  assert.deepEqual(vu.ecrase, ["effort", "plafond"]);
  assert.equal((await appliquer(cwd)).ok, true);
  assert.deepEqual(regleDe(cwd), DE_QA);
  assert.deepEqual([mgr.get(s.id)!.model, effortDe(s.id)], ["grand", "haut"]);
  assert.equal((await annuler(cwd)).ok, true);
  assert.deepEqual(regleDe(cwd), avant);
  // Le modèle choisi à la main dans la conversation lui est rendu.
  assert.deepEqual([mgr.get(s.id)!.model, effortDe(s.id)], ["petit", "bas"]);
  assert.equal(store.choix(s.id).modelManuel, true);
});

test("une case que l'écran n'a pas dite remplacée reste à l'humain, et cela se dit", async () => {
  const cwd = agent("Pasvue");
  const vu = await apercu(cwd);
  // Posée depuis l'aperçu : personne n'a été prévenu.
  await aPart(cwd, { plafond: 100_000 });
  const r = (await appel("/api/harnais/profil/appliquer", { cwd, vers: "qa", empreinte: vu.rapport.empreinte })).corps;
  assert.equal(r.ok, true);
  assert.match(r.manques.join(" "), /Plafond de contexte déjà réglé à part/);
  assert.deepEqual(regleDe(cwd), { ...DE_QA, plafond: 100_000 });
  assert.equal((await annuler(cwd)).ok, true);
  assert.deepEqual(regleDe(cwd), { plafond: 100_000 });
});

test("une case changée après le profil reste à l'humain quand il annule, et cela se dit", async () => {
  const cwd = agent("Depuis");
  assert.equal((await appliquer(cwd)).ok, true);
  await aPart(cwd, { plafond: 200_000 });
  const r = await annuler(cwd);
  assert.equal(r.ok, true);
  assert.match(r.manques.join(" "), /Plafond de contexte changé depuis/);
  assert.deepEqual(regleDe(cwd), { plafond: 200_000 });
});

test("une fiche qui ne dit rien d'une case rend ce que la précédente avait remplacé ; l'annuler la remet", async () => {
  const cwd = agent("Chaine");
  await aPart(cwd, { plafond: 100_000 });
  assert.equal((await appliquer(cwd)).ok, true);
  assert.equal((await appliquer(cwd, "dev")).ok, true);
  assert.deepEqual(regleDe(cwd), { plafond: 100_000 });
  assert.equal((await annuler(cwd)).ok, true);
  assert.deepEqual(regleDe(cwd), DE_QA);
});

test("sans agent en marche, le paquet juge lui-même : pas de --agent-arrete", async () => {
  const cwd = agent("Eteint");
  const r = await appliquer(cwd);
  assert.deepEqual([r.ok, r.relance], [true, "plus_tard"]);
  assert.ok(!gestes(cwd)[0]!.includes("--agent-arrete"));
});

test("jamais sur un agent au travail : refusé par le service, rien n'est lancé", async () => {
  const cwd = agent("Travaille");
  const s = await mgr.create({ provider: "claude", cwd });
  await repos(s.id);
  await mgr.prompt(s.id, "lent");
  const r = (await appel("/api/harnais/profil/appliquer", { cwd, vers: "qa", empreinte: "x" })).corps;
  assert.deepEqual([r.ok, r.code], [false, "agent_au_travail"]);
  assert.match(r.message, /travaille/);
  assert.deepEqual(gestes(cwd), []);
  mgr.cancel(s.id);
  await repos(s.id);
});

// Un essai par code : chacun relance un processus d'agent et deux Python, lents sur un poste chargé.
let refuse: { cwd: string; session: string; empreinte: string };
async function agentRefus() {
  if (refuse) return refuse;
  const cwd = agent("Refus");
  const s = await mgr.create({ provider: "claude", cwd });
  await repos(s.id);
  return (refuse = { cwd, session: s.id, empreinte: (await apercu(cwd)).rapport.empreinte });
}
const poser = async (cwd: string, empreinte: string) => (await appel("/api/harnais/profil/appliquer", { cwd, vers: "qa", empreinte })).corps;

for (const code of ["profil_inconnu", "dossier_invalide", "agent_au_travail", "apercu_perime", "memoire_expert", "reglages_illisibles", "modifie_depuis", "rien_a_annuler", "echec_pose"]) {
  test(`refus ${code} : revient avec son code, l'agent remis en marche et l'état relu`, async () => {
    const { cwd, session, empreinte } = await agentRefus();
    regler(cwd, { refus: code, quand: "go" });
    const r = await poser(cwd, empreinte);
    assert.deepEqual([r.ok, r.code, r.relance, r.etat?.avant], [false, code, "fait", null]);
    assert.equal(mgr.get(session)!.model, "petit");
    assert.equal(regleDe(cwd), undefined);
  });
}

test("un aperçu périmé pour de bon, puis une réponse illisible : dits, et l'agent reste utilisable", async () => {
  const { cwd, session, empreinte } = await agentRefus();
  // L'agent a changé entre l'aperçu et le clic.
  regler(cwd, {});
  writeFileSync(join(cwd, CONSIGNES), "# Agent d'essai, retouché\n");
  assert.equal((await poser(cwd, empreinte)).code, "apercu_perime");
  regler(cwd, { illisible: true });
  const casse = await poser(cwd, "x");
  assert.deepEqual([casse.ok, casse.code, casse.etat], [false, "illisible", null]);
  assert.match(casse.manques.join(" "), /pas pu être relu/);
  assert.match(casse.detail, /Code 1/);
  regler(cwd, {});
  await mgr.prompt(session, "bonjour");
  await repos(session);
});

test("pendant l'arrêt, rien ne démarre : un message attend, puis part ; un échec du geste relance quand même", async () => {
  const cwd = agent("Fige");
  const s = await mgr.create({ provider: "claude", cwd });
  await repos(s.id);
  const lus = () => mgr.eventsSince(s.id, 0).filter((e) => e.type === "user_message").length;
  await assert.rejects(
    mgr.aLArret(cwd, async (arretes) => {
      assert.equal(arretes, true);
      await mgr.prompt(s.id, "pendant");
      assert.equal(lus(), 0);
      await assert.rejects(mgr.aLArret(cwd, async () => {}), /déjà en train/);
      throw new Error("raté au milieu");
    }),
    /raté au milieu/,
  );
  for (let i = 0; i < 800 && lus() === 0; i++) await new Promise((r) => setTimeout(r, 10));
  assert.equal(lus(), 1);
  await repos(s.id);
});

test("la fiche posée est la vérité du profil, avant les consignes", () => {
  const cwd = agent("Posee");
  writeFileSync(join(cwd, CONSIGNES), "@~/claude-profils/dev.md\n");
  assert.equal(detectProfileClass("x", cwd), "executant");
  const posee = join(cwd, ".claude", "rules");
  mkdirSync(posee);
  writeFileSync(join(posee, "profil.md"), "---\r\nprofil: qa\r\nclasse: conseillers  # jugement\r\n---\r\n<!-- harnais profil -->\r\n");
  assert.equal(detectProfileClass("x", cwd), "conseiller");
  assert.equal(inspectAgentHarnais(cwd, "x", null, new Map()).profileName, "qa");
});

test("à la création d'un agent, sa fiche est posée entière ; les outils cochés l'emportent", async () => {
  const corps = { name: "Neuf", parentDir: dir, profileSheet: "claude-profils/qa.md", enabledToolTypes: ["recherche web"], dryRun: false };
  const r = (await appel("/api/harnais/agents", corps)).corps;
  assert.deepEqual([r.ok, r.harnaisApplied, r.profilManque], [true, true, null]);
  const cwd = join(dir, "Neuf");
  assert.match(readFileSync(join(cwd, ".claude", "rules", "profil.md"), "utf8"), /profil: qa/);
  assert.deepEqual(regleDe(cwd), DE_QA);
  // Un dossier qui existait peut porter un agent au travail : rien n'est posé, et c'est dit.
  const encore = (await appel("/api/harnais/agents", corps)).corps;
  assert.match(encore.profilManque, /existait/);
  assert.equal(gestes(cwd).length, 1);
});

/** Mesuré le 31/12 sur un poste neuf : cité dans les réglages mais pas inscrit, le paquet n'est jamais chargé. */
test("un agent, une équipe créés par HUD : chacun est inscrit au harnais, sinon l'écran le dit", async () => {
  const inscrits = () => (JSON.parse(readFileSync(join(dir, "compte", "plugins", "installed_plugins.json"), "utf8")).plugins["harnais@atelier"] as { projectPath: string }[]).map((x) => realpathSync.native(x.projectPath));
  const creer = async (corps: object) => (await appel("/api/harnais/agents", { parentDir: dir, enabledToolTypes: [], dryRun: false, ...corps })).corps;
  const seul = await creer({ name: "Garde" });
  assert.deepEqual([seul.harnaisApplied, seul.gardesManquent], [true, null]);
  assert.ok(inscrits().includes(realpathSync.native(join(dir, "Garde"))));
  const equipe = await creer({ name: "Gardes", mode: "team_project" });
  assert.equal(equipe.gardesManquent, null);
  for (const nom of ["PO", "QA", "OPS"]) assert.ok(inscrits().includes(realpathSync.native(join(dir, "Gardes", "agents", nom))), nom);
  // À blanc, rien n'est inscrit ; un refus de Claude se dit, avec sa raison.
  await creer({ name: "Blanc", dryRun: true });
  assert.ok(!inscrits().some((d) => /Blanc/.test(d)));
  writeFileSync(join(dir, "panne"), "install");
  try {
    assert.match((await creer({ name: "Nue" })).gardesManquent, /pas actives pour Nue : .*inscription refusée/);
  } finally {
    rmSync(join(dir, "panne"));
  }
});
