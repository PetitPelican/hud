// La vue « Tous » : ce qu'on garde d'un poste, ce qu'on en dit quand il se tait, et le lien de chacun.
import assert from "node:assert/strict";
import { test } from "node:test";
import { appliquer, demasquer, duree, estMasquee, figer, ICI, lienPoste, lienRefus, masquer, masqueesVues, MOT_LIEN, posteVide, titrePanne, urlPoste } from "../src/lib/postes.ts";
import { avancer } from "../src/lib/a-suivre.ts";
import type { SessionSummary } from "../../../packages/protocol/src/index.ts";

const s = (id: string, status: SessionSummary["status"], patch: Partial<SessionSummary> = {}): SessionSummary =>
  ({ id, provider: "claude", title: id, cwd: "C:\\Atelier\\" + id, model: null, mode: null, status, createdAt: 0, updatedAt: 0, lastSeq: 0, models: [], modes: [], sousAgents: 0, ...patch }) as SessionSummary;

test("le fil d'un poste tient sa liste et ses sections ; les fils de conversation ne la touchent pas", () => {
  let p = appliquer(posteVide(), { type: "sessions", sessions: [s("a", "idle"), s("b", "idle")] });
  assert.deepEqual(Object.keys(p.sessions), ["a", "b"]);
  p = appliquer(p, { type: "session", session: s("a", "running") });
  assert.equal(p.sessions.a!.status, "running");
  p = appliquer(p, { type: "sections", sections: [{ id: "x", name: "Produit", position: 0, collapsed: false }] });
  assert.equal(p.sections[0]!.name, "Produit");
  // Une liste entière remplace : une session supprimée là-bas s'en va d'ici.
  assert.deepEqual(Object.keys(appliquer(p, { type: "sessions", sessions: [s("b", "idle")] }).sessions), ["b"]);
  for (const m of [{ type: "pong" }, { type: "replay_done", sessionId: "a" }, { type: "events", sessionId: "a", events: [] }] as const) assert.equal(appliquer(p, m), p);
});

test("un poste muet : plus personne n'y travaille ni n'y attend", () => {
  const figees = figer([s("t", "running"), s("q", "waiting_question"), s("f", "idle", { sousAgents: 2, tasks: [] })]);
  assert.deepEqual(avancer(null, figees, {}, [], 0).suivi.etats, {});
});

test("depuis combien de temps il se tait", () => {
  assert.equal(duree(0, 30_000), "moins d'une minute");
  assert.equal(duree(0, 4 * 60_000 + 5000), "4 min");
  assert.equal(duree(0, 3 * 3_600_000), "3 h");
  assert.equal(duree(0, 72 * 3_600_000), "3 j");
  assert.equal(duree(60_000, 0), "moins d'une minute");
});

test("« ne répond plus » seulement quand c'est ça ; un refus se dit comme tel", () => {
  assert.equal(titrePanne("injoignable", "Portable"), "Portable ne répond plus");
  assert.equal(titrePanne("autre", "Portable"), "Portable ne répond plus");
  assert.match(titrePanne("jeton", "Portable"), /refuse le jeton/);
});

test("le lien d'un poste : son fil s'il est affiché, son bloc sous « Tous les postes », la dernière sonde sinon", () => {
  const affiche = { poste: null, reseau: null, connecte: true, coupe: false };
  assert.equal(lienPoste({ affiche }), "relie");
  assert.equal(lienPoste({ affiche: { ...affiche, connecte: false } }), "ouverture");
  assert.equal(lienPoste({ affiche: { ...affiche, connecte: false, coupe: true } }), "muet");
  assert.equal(lienPoste({ affiche: { ...affiche, poste: { etat: "connexion" } } }), "ouverture");
  assert.equal(lienPoste({ affiche, sonde: "muet" }), "relie", "son propre fil passe avant une vieille sonde");
  assert.equal(lienPoste({ affiche: null, bloc: posteVide() }), "ouverture");
  assert.equal(lienPoste({ affiche: null, bloc: { ...posteVide(), lues: true } }), "relie");
  assert.equal(lienPoste({ affiche: null, bloc: { ...posteVide(), lues: true, panne: { cause: "injoignable", detail: "", depuis: 1 } }, sonde: "relie" }), "muet");
  assert.equal(lienPoste({ affiche: null, sonde: "muet" }), "muet");
  assert.equal(MOT_LIEN[lienPoste({ affiche: null })], "", "pas encore demandé : on n'affirme rien");
});

test("un réseau privé éteint n'est pas un poste muet", () => {
  assert.equal(lienRefus("reseau-eteint"), "eteint");
  assert.equal(lienRefus("jeton"), "muet");
  assert.equal(lienRefus("injoignable"), "muet");
});

test("une demande vise le poste de la ligne, quel que soit le poste affiché", () => {
  assert.equal(urlPoste(ICI, "/api/sessions/1"), "/api/sessions/1");
  assert.equal(urlPoste("h 1", "/api/sessions/1?x=2"), "/api/host/h%201/sessions/1?x=2");
});

test("masquer une section vise un seul poste, et se défait", () => {
  let l = masquer([], { cle: ICI, id: "s:1", nom: "Produit" });
  l = masquer(l, { cle: ICI, id: "s:1", nom: "Produit" });
  assert.equal(l.length, 1, "deux clics n'en font pas deux");
  assert.equal(estMasquee(l, ICI, "s:1"), true);
  assert.equal(estMasquee(l, "h", "s:1"), false);
  assert.deepEqual(demasquer(l, "h", "s:1"), l);
  assert.deepEqual(demasquer(l, ICI, "s:1"), []);
});

test("« Masquées » : le nom du moment, sans section supprimée ni poste retiré ; un poste muet garde les siennes", () => {
  const l = [
    { cle: ICI, id: "s:1", nom: "Produit" },
    { cle: ICI, id: "s:2", nom: "Supprimée" },
    { cle: ICI, id: "g:Essais", nom: "Essais" },
    { cle: "h", id: "s:9", nom: "Maison" },
    { cle: "parti", id: "s:3", nom: "Ailleurs" },
  ];
  const postes = { [ICI]: { lues: true, sections: [{ id: "1", name: "Produits", position: 0, collapsed: false }] }, h: { lues: false, sections: [] } };
  assert.deepEqual(masqueesVues(l, [{ id: ICI, name: "Local" }, { id: "h", name: "Portable" }], postes).map((m) => [m.poste, m.nom]), [["Local", "Produits"], ["Local", "Essais"], ["Portable", "Maison"]]);
});
