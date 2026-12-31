// Les gestes sur plusieurs dossiers d'agents à la fois : ce qui part au service, « Annuler », et un refus en chemin.
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import type { HarnaisAgentStatus } from "../../../packages/protocol/src/index.ts";
import { agentsPossibles, annuler, ecarterTous, rattacherTous, supprimerTous, useDossiers } from "../src/lib/dossiers.ts";

const agent = (name: string, dossiers?: string[]) => ({ name, cwd: `/projets/${name}`, estAgent: true, dossiers }) as HarnaisAgentStatus;
const [atlas, journal, veille] = [agent("Atlas", ["/projets/cartes"]), agent("Journal"), agent("Veille")];

let envois: Record<string, unknown>[] = [];
let relu = 0;
/** Le service : `refuse` dit pourquoi ce dossier ne passe pas. */
const service = (refuse: (corps: Record<string, unknown>) => string | null = () => null) => {
  globalThis.fetch = (async (url: string, init?: RequestInit) => {
    if (init?.method !== "POST") {
      if (String(url).includes("/api/harnais")) relu++;
      return Response.json({ agents: [], instructions: [] });
    }
    const corps = JSON.parse(String(init.body)) as Record<string, unknown>;
    const non = refuse(corps);
    if (non) return Response.json({ error: non }, { status: 409 });
    envois.push(corps);
    return Response.json({ ok: true });
  }) as typeof fetch;
};
beforeEach(() => {
  envois = [];
  relu = 0;
  useDossiers.setState({ fenetre: null, avis: null, erreur: null, occupe: false });
});

test("écarter plusieurs agents : un seul avis, et « Annuler » les remet tous", async () => {
  service();
  assert.equal(await ecarterTous([atlas, journal]), true);
  assert.deepEqual(envois, [{ geste: "ecarter", cwd: atlas.cwd }, { geste: "ecarter", cwd: journal.cwd }]);
  assert.equal(useDossiers.getState().avis?.texte, "2 dossiers ne sont plus dans tes agents.");
  envois = [];
  await annuler();
  assert.deepEqual(envois, [{ geste: "remettre", cwd: atlas.cwd }, { geste: "remettre", cwd: journal.cwd }]);
});

test("rattacher plusieurs dossiers : « Annuler » rend aussi à chacun les siens", async () => {
  service();
  await rattacherTous([atlas, journal], veille);
  assert.deepEqual(envois.map((e) => [e.geste, e.cwd, e.agent]), [["rattacher", atlas.cwd, veille.cwd], ["rattacher", journal.cwd, veille.cwd]]);
  envois = [];
  await annuler();
  assert.deepEqual(envois.map((e) => [e.geste, e.cwd, e.agent]), [["detacher", atlas.cwd, undefined], ["rattacher", "/projets/cartes", atlas.cwd], ["detacher", journal.cwd, undefined]]);
});

test("un geste refusé en chemin : l'erreur dit ce qui est déjà fait, et la liste se relit", async () => {
  service((c) => (c.cwd === journal.cwd ? "Ce dossier n'est pas connu." : null));
  assert.equal(await ecarterTous([atlas, journal]), false);
  assert.equal(useDossiers.getState().erreur, "1 sur 2 fait, puis arrêté : Ce dossier n'est pas connu.");
  assert.equal(relu, 1);
});

test("supprimer plusieurs dossiers : un refus reste avec sa raison, les autres partent", async () => {
  service((c) => (c.cwd === atlas.cwd ? "Atlas est au travail." : null));
  useDossiers.setState({ fenetre: { sorte: "supprimer-lot", cwds: [atlas.cwd, journal.cwd] } });
  const dit = [atlas, journal].map((a) => ({ cwd: a.cwd, nom: a.name, affiche: a.name }));
  assert.deepEqual(await supprimerTous(dit), [{ cwd: atlas.cwd, raison: "Atlas est au travail." }]);
  assert.deepEqual(envois, [{ cwd: journal.cwd, nom: "Journal" }]);
  assert.equal(useDossiers.getState().avis?.texte, "« Journal » est à la Corbeille.");
  assert.notEqual(useDossiers.getState().fenetre, null, "la fenêtre reste pour dire ce qui n'est pas parti");
  service();
  assert.deepEqual(await supprimerTous(dit), []);
  assert.equal(useDossiers.getState().fenetre, null);
});

test("on ne rattache pas un dossier à l'un de ceux qu'on a choisis", () => {
  assert.deepEqual(agentsPossibles([atlas, journal, veille], atlas.cwd, journal.cwd).map((a) => a.name), ["Veille"]);
});
