import assert from "node:assert/strict";
import { test } from "node:test";
import { etatParcours } from "../src/lib/parcours.ts";

test("parcours en cours : l'étape en cours, sinon le titre", () => {
  assert.deepEqual(etatParcours({ title: "Chantier", current: "Étape 2", done: 1, total: 3 }), { fini: false, etiquette: "Étape 2 sur 3", texte: "Étape 2" });
  assert.deepEqual(etatParcours({ title: "Chantier", current: null, done: 1, total: 3 }), { fini: false, etiquette: "Étape 2 sur 3", texte: "Chantier" });
});

test("parcours fini : dit qu'il n'y a plus rien en cours, au lieu de le montrer comme actif", () => {
  const e = etatParcours({ title: "Chantier", current: null, done: 3, total: 3 });
  assert.equal(e.fini, true);
  assert.equal(e.etiquette, "Parcours fini 3/3");
  assert.equal(e.texte, "Chantier — plus rien en cours : à fermer, ou ouvrir le chantier suivant");
});

test("une étape marquée en cours garde le parcours actif, même si les autres sont faites", () => {
  assert.equal(etatParcours({ title: "C", current: "Pose", done: 3, total: 3 }).fini, false);
});
