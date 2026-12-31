// Une mise à jour arrête le service exprès : l'écran le dit, au lieu de la panne « ne répond plus ».
import assert from "node:assert/strict";
import { mock, test } from "node:test";
import { ServerMessage } from "../../../packages/protocol/src/index.ts";
import { annoncerMaj, coupureDeMaj, DIT_MAJ, enMaj, MAJ_MS, revenuDeMaj, useMaj } from "../src/lib/maj.ts";
import { ICI, titrePanne } from "../src/lib/postes.ts";

const vu = (cle: string) => enMaj(useMaj.getState().maj, cle);

test("sans annonce, une coupure reste une panne ; annoncée, elle se dit mise à jour", () => {
  assert.equal(titrePanne("injoignable", "Local"), "Local ne répond plus");
  assert.equal(titrePanne("injoignable", "Local", "", true), DIT_MAJ);
  assert.equal(DIT_MAJ, "HUD se met à jour, il revient tout seul");
  // Relayé, un service arrêté se voit comme un poste muet ou non publié.
  for (const c of ["muet", "non-publie", "autre", "hors-ligne"] as const) assert.equal(titrePanne(c, "Mac", "", true), DIT_MAJ, c);
});

test("un jeton refusé ou un réseau éteint ne sont pas expliqués par une mise à jour", () => {
  for (const c of ["jeton", "acces", "reseau-eteint"] as const) {
    assert.equal(coupureDeMaj(c), false, c);
    assert.notEqual(titrePanne(c, "Mac", "", true), DIT_MAJ, c);
  }
});

test("celle du service d'ici couvre tous les postes ; celle d'un autre, lui seul ; le retour du fil l'efface", () => {
  annoncerMaj("mac");
  assert.deepEqual([vu("mac"), vu(ICI), vu("autre")], [true, false, false]);
  revenuDeMaj("mac");
  assert.equal(vu("mac"), false);
  annoncerMaj(ICI);
  assert.deepEqual([vu(ICI), vu("mac")], [true, true]);
  revenuDeMaj("mac");
  assert.deepEqual([vu(ICI), vu("mac")], [false, false], "joint par le service d'ici : il est donc revenu");
});

test("une mise à jour qui ne revient pas finit par se dire en panne", () => {
  mock.timers.enable({ apis: ["setTimeout"] });
  try {
    annoncerMaj(ICI);
    mock.timers.tick(MAJ_MS - 1);
    assert.equal(vu(ICI), true);
    mock.timers.tick(1);
    assert.equal(vu(ICI), false);
  } finally {
    mock.timers.reset();
  }
});

test("le fil porte l'annonce", () => {
  for (const m of [{ type: "arret", motif: "maj" }, { type: "arret", motif: "maj", relais: true }]) assert.deepEqual(ServerMessage.parse(m), m);
});
