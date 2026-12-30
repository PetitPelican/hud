// L'ouverture d'office d'un artefact, selon la forme de Designer (28/12).
import assert from "node:assert/strict";
import { test } from "node:test";
import { ouvertureArtefact, type Contexte } from "../src/lib/apercu.ts";

const calme: Contexte = { regarde: true, saisie: "", ouverts: [], dejaCeTour: false, fermeDepuis: false };

test("il regarde la session, panneau fermé, rien en cours : le panneau s'ouvre sur l'artefact", () => {
  assert.equal(ouvertureArtefact("m.html", calme), "ouvrir");
});

test("le panneau montre déjà un autre fichier : un onglet de plus, sans y basculer ; le même : rien", () => {
  assert.equal(ouvertureArtefact("m.html", { ...calme, ouverts: ["a.md"] }), "onglet");
  assert.equal(ouvertureArtefact("m.html", { ...calme, ouverts: ["a.md", "m.html"] }), null);
});

test("rien ne s'ouvre si cela le dérangerait : la carte du fil suffit", () => {
  assert.equal(ouvertureArtefact("m.html", { ...calme, regarde: false }), null, "session hors écran");
  assert.equal(ouvertureArtefact("m.html", { ...calme, saisie: "je tape" }), null, "message en cours de saisie");
  assert.equal(ouvertureArtefact("m.html", { ...calme, saisie: "   " }), "ouvrir", "des espaces ne sont pas une saisie");
  assert.equal(ouvertureArtefact("m.html", { ...calme, dejaCeTour: true }), null, "une seule ouverture d'office par tour");
  assert.equal(ouvertureArtefact("m.html", { ...calme, fermeDepuis: true }), null, "il a fermé le panneau depuis son dernier message");
});
