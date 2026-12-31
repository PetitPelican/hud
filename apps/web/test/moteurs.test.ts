// Les réglages moteur par moteur et le changement de plusieurs agents : listes groupées, compte de ceux qui changent
// vraiment, texte du bouton, corps du lot, poste d'une version d'avant.
import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import type { SessionSummary } from "../../../packages/protocol/src/index.ts";
import type { AgentRegle, LigneRole, ReglagesEtat } from "../../../packages/protocol/src/reglages.ts";
import { apercuRole, ditAutorisation, ditAvance, listeRole, moteurAgent, nomAutorisation, ditAuTravail, passeMoteur, patchModeles, planChangement, suivi, valeursAgent, type Coche } from "../src/lib/moteurs.ts";
import { useChangement } from "../src/lib/changement.ts";
import { corpsLot, LOT_VIDE, moteurDesNouveaux } from "../src/lib/reglage-defaut.ts";
import { ANCIEN, useReglages } from "../src/lib/reglages-service.ts";
import { useStore } from "../src/lib/store.ts";

const vrai = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = vrai;
  useStore.setState({ activeHostId: null });
});

const vide = { modele: null, effort: null, sousModele: null, sousEffort: null, autorisations: null };
const role = (modeles: LigneRole["modeles"] = {}): LigneRole => ({ modeles, effort: "suit", plafond: "suit", autocompact: "suit", inactivite: "suit" });
const etat = {
  reglages: {
    nouveaux: null,
    moteurs: { claude: { ...vide, modele: "opus" }, antigravity: vide, opencode: vide },
    tous: { plafond: 300000, autocompact: true, inactivite: 50 },
    roles: { conseiller: role(), executant: role({ claude: "haiku" }), autre: role() },
    agents: { a: { modeles: { claude: "haiku" } } },
  },
  enService: { antigravity: { modele: { id: "g", name: "G" } } },
  catalogue: {
    claude: { modeles: [{ id: "opus", name: "Opus" }, { id: "haiku", name: "Haiku" }], efforts: {} },
    antigravity: { modeles: [{ id: "g", name: "G" }], efforts: {} },
  },
  agents: [],
} as unknown as ReglagesEtat;

const regle = (cle: string, plus: Partial<AgentRegle> = {}) => ({ cle, classe: "autre", service: "claude", modele: { valeur: null, origine: "moteur" }, effort: { valeur: null, origine: "moteur" }, ...plus }) as unknown as AgentRegle;
const session = (provider: string, plus: Partial<SessionSummary> = {}) => ({ id: provider, provider, status: "idle", accountId: "un", ...plus }) as unknown as SessionSummary;
const coche = (cle: string, s: SessionSummary | null): Coche => ({ cle, nom: cle, regle: regle(cle), session: s });

test("la liste d'un rôle a une coche par moteur connu, « Par défaut » en tête tant que rien n'est réglé", () => {
  const rien = listeRole(etat, role());
  assert.deepEqual(rien.coches, ["suit", "claude|suit", "antigravity|suit"]);
  assert.deepEqual(rien.options.map((o) => o.value), ["suit", "claude|suit", "claude|opus", "claude|haiku", "antigravity|suit", "antigravity|g"]);
  assert.deepEqual(listeRole(etat, role({ claude: "haiku" })).coches, ["claude|haiku", "antigravity|suit"]);
  // Un modèle réglé que le moteur n'annonce plus reste dans la liste.
  assert.ok(listeRole(etat, role({ opencode: "parti" })).options.some((o) => o.value === "opencode|parti"));
});

test("un choix dans la liste ne change que son moteur ; « Par défaut » en tête rend les trois", () => {
  assert.deepEqual(patchModeles("antigravity|g"), { antigravity: "g" });
  assert.deepEqual(patchModeles("claude|suit"), { claude: "suit" });
  assert.deepEqual(patchModeles("suit"), { claude: "suit", antigravity: "suit", opencode: "suit" });
});

test("la case d'un rôle dit « Par défaut », le modèle, ou combien", () => {
  assert.deepEqual(apercuRole(etat, role()), { marques: [], texte: "Par défaut" });
  assert.deepEqual(apercuRole(etat, role({ claude: "haiku" })), { marques: ["claude"], texte: "Haiku" });
  assert.deepEqual(apercuRole(etat, role({ claude: "haiku", antigravity: "g" })), { marques: ["claude", "antigravity"], texte: "2 modèles" });
});

test("un agent suit son rôle puis son moteur ; ce qui est réglé pour lui passe devant", () => {
  assert.equal(suivi(etat, "autre", "claude").modele, "opus");
  assert.equal(suivi(etat, "executant", "claude").modele, "haiku");
  assert.equal(suivi(etat, "autre", "antigravity").modele, "g");
  assert.equal(suivi(etat, "autre", "opencode").modele, null, "rien de connu : rien d'inventé");
  const v = valeursAgent(etat, regle("a"), "claude");
  assert.deepEqual([v.modele, v.modeleAPart], ["haiku", true]);
  assert.equal(valeursAgent(etat, regle("b", { effort: { valeur: "max", origine: "moteur", applique: "high" } }), "claude").effort, "high");
});

test("le moteur d'un agent : sa conversation, son réglage, puis les nouveaux agents, puis la saisie", () => {
  assert.equal(moteurAgent(etat, regle("a"), session("opencode"), "claude"), "opencode");
  assert.equal(moteurAgent(etat, regle("a", { service: "antigravity", modele: { valeur: null, origine: "role" } }), null, "claude"), "antigravity");
  assert.equal(moteurAgent(etat, regle("a"), null, "opencode"), "opencode");
  const nouveaux = { ...etat, reglages: { ...etat.reglages, nouveaux: "antigravity" as const } };
  assert.equal(moteurAgent(nouveaux, regle("a"), null, "claude"), "antigravity");
  assert.equal(moteurDesNouveaux(nouveaux, "claude"), "antigravity");
});

test("les autorisations portent les noms d'OpenCode, et « Celles de Claude » quand rien n'est posé", () => {
  assert.deepEqual([nomAutorisation("opencode", "default"), nomAutorisation("opencode", "bypassPermissions")], ["Ask", "Allow all"]);
  assert.equal(ditAutorisation(etat, "claude"), "Celles de Claude");
});

test("le bouton compte ceux qui changent vraiment de moteur, pas ceux qui y sont déjà ou n'ont pas de conversation", () => {
  const coches = [coche("a", session("claude")), coche("b", session("antigravity")), coche("c", null)];
  const plan = planChangement({ coches, cible: "antigravity", compte: null, choix: LOT_VIDE });
  assert.deepEqual(plan.passent.map((c) => c.cle), ["a"]);
  assert.equal(plan.sansSession, 1);
  assert.equal(plan.bouton, "Passer 1 agent sur Antigravity");
  assert.equal(plan.possible, true);
  const rien = planChangement({ coches: [coche("b", session("antigravity"))], cible: "antigravity", compte: null, choix: LOT_VIDE });
  assert.deepEqual([rien.bouton, rien.possible], ["Appliquer", false]);
  assert.equal(planChangement({ coches, cible: null, compte: null, choix: { ...LOT_VIDE, effort: "max" } }).possible, true);
});

test("le compte ne compte que les conversations Claude qui ne l'ont pas déjà", () => {
  const coches = [coche("a", session("claude")), coche("b", session("claude", { accountId: "deux" })), coche("c", session("antigravity"))];
  const plan = planChangement({ coches, cible: null, compte: "deux", choix: LOT_VIDE });
  assert.deepEqual(plan.changentCompte.map((c) => c.cle), ["a"]);
  assert.equal(plan.bouton, "Passer 1 agent sur ce compte");
});

test("le corps du lot dit le moteur visé, et « suit » passe tel quel", () => {
  assert.deepEqual(corpsLot(["a"], { ...LOT_VIDE, modele: "suit", effort: "suit" }, "antigravity"), { agents: ["a"], moteur: "antigravity", changements: { modele: "suit", effort: "suit" } });
  assert.equal("moteur" in corpsLot(["a"], { ...LOT_VIDE, effort: "max" }, null), false);
});

test("avancement et filtre par moteur ou compte", () => {
  assert.equal(ditAvance(1, 3), "1 agent sur 3 est passé");
  assert.equal(ditAvance(2, 3), "2 agents sur 3 sont passés");
  assert.equal(passeMoteur("", "claude", undefined), true);
  assert.equal(passeMoteur("moteur:opencode", "claude", undefined), false);
  assert.equal(passeMoteur("compte:deux", "claude", "deux"), true);
  assert.equal(passeMoteur("compte:deux", "antigravity", "deux"), false);
});

test("un poste distant d'avant le dit en clair ; une autre erreur reste telle quelle", async () => {
  useStore.setState({ activeHostId: "poste" });
  globalThis.fetch = async () => new Response(JSON.stringify({ error: "inconnu" }), { status: 404 });
  await useReglages.getState().lire();
  assert.equal(useReglages.getState().lectureErreur, ANCIEN);
  assert.equal(useReglages.getState().ancien, true);
  globalThis.fetch = async () => new Response(JSON.stringify({ error: "disque plein" }), { status: 500 });
  await useReglages.getState().lire();
  assert.equal(useReglages.getState().lectureErreur, "disque plein");
  assert.equal(useReglages.getState().ancien, false);
});

test("un agent au travail ne compte pas parmi ceux qui changent de moteur, et la barre ne promet aucun report", () => {
  const coches = [coche("a", session("claude")), coche("b", session("claude", { status: "running" })), coche("c", session("claude", { status: "waiting_permission" })), coche("d", session("claude", { sousAgents: 1 })), coche("e", session("claude", { status: "waiting_question", outside: true }))];
  const plan = planChangement({ coches, cible: "antigravity", compte: null, choix: LOT_VIDE });
  assert.deepEqual(plan.passent.map((c) => c.cle), ["a"]);
  assert.deepEqual(plan.occupes.map((c) => c.cle), ["b", "c", "d", "e"]);
  assert.equal(plan.bouton, "Passer 1 agent sur Antigravity");
  assert.equal(ditAuTravail([coche("QA", null)]), "QA est au travail : son moteur ne change pas, il reste coché. À refaire après la fin de son tour.");
  assert.equal(ditAuTravail([coche("QA", null), coche("OPS", null)]), "QA, OPS sont au travail : leur moteur ne change pas, ils restent cochés. À refaire après la fin de leur tour.");
  assert.equal(ditAuTravail([]), "");
  const tous = planChangement({ coches: [coches[1]!], cible: "antigravity", compte: null, choix: { ...LOT_VIDE, modele: "suit" } });
  assert.deepEqual([tous.bouton, tous.possible], ["Appliquer", false], "aucun réglage du moteur visé pour un agent qui n'y passe pas");
  assert.deepEqual(planChangement({ coches, cible: null, compte: null, choix: { ...LOT_VIDE, effort: "max" } }).occupes, [], "sans changement de moteur, rien n'est écarté");
  assert.deepEqual(planChangement({ coches: [coches[1]!], cible: "claude", compte: "deux", choix: LOT_VIDE }).changentCompte.map((c) => c.cle), ["b"], "le compte, lui, se change à la fin du tour");
});

test("appliquer laisse l'agent au travail tel quel : ni bascule ni réglages, et il reste coché", async () => {
  const appels: { url: string; corps: any }[] = [];
  globalThis.fetch = async (url, init) => {
    appels.push({ url: String(url), corps: init?.body ? JSON.parse(String(init.body)) : null });
    return new Response(JSON.stringify(String(url).includes("/provider") ? session("antigravity", { id: "libre" }) : { error: "hors essai" }), { status: String(url).includes("/provider") ? 200 : 500 });
  };
  const coches = [coche("a", session("claude", { id: "libre" })), coche("b", session("claude", { id: "pris", status: "running" }))];
  useChangement.setState({ choisis: new Set(["a", "b"]), ouvert: true, echecs: [], cours: null });
  await useChangement.getState().appliquer(planChangement({ coches, cible: "antigravity", compte: null, choix: { ...LOT_VIDE, modele: "suit" } }));
  assert.equal(appels.some((a) => a.url.includes("pris")), false);
  assert.deepEqual(appels.filter((a) => a.corps?.agents).map((a) => a.corps.agents), [["a"]]);
  assert.deepEqual([...useChangement.getState().choisis].includes("b"), true);
  assert.equal(useChangement.getState().echecs.find((e) => e.cle === "b")?.raison, "au travail, son moteur n'a pas changé");
  useChangement.getState().fermer();
});
