// Un poste distant qui ne s'ouvre pas : la cause, et ses mots.
import assert from "node:assert/strict";
import { test } from "node:test";
import { direPoste, lireCause } from "../src/lib/poste.ts";

test("la cause vient du code du service ; un code inconnu n'est pas deviné", () => {
  assert.equal(lireCause("acces"), "acces");
  for (const v of [undefined, null, "", "panne", 401]) assert.equal(lireCause(v), "autre");
});

test("chaque cause nomme le poste et dit quoi faire", () => {
  assert.equal(direPoste("jeton", "Bureau").titre, "Bureau refuse le jeton enregistré");
  assert.match(direPoste("jeton", "Bureau").texte, /sur Bureau, dans le dossier de données/);
  assert.equal(direPoste("injoignable", "Bureau").titre, "Bureau ne répond pas");
  assert.equal(direPoste("acces", "Bureau").titre, "L'accès protégé de Bureau refuse HUD");
  assert.equal(direPoste("autre", "Bureau", "nom d'hôte refusé").texte, "nom d'hôte refusé");
  assert.ok(direPoste("autre", "Bureau").texte);
});

test("les trois causes du réseau privé disent le geste qui les règle", () => {
  for (const c of ["reseau-eteint", "hors-ligne", "non-publie"] as const) assert.equal(lireCause(c), c);
  assert.match(direPoste("reseau-eteint", "Bureau").texte, /allume-le dans Réglages, Accès distant/);
  assert.match(direPoste("hors-ligne", "Bureau").titre, /Bureau est hors ligne/);
  assert.match(direPoste("hors-ligne", "Bureau").texte, /Allume ce poste/);
  assert.match(direPoste("non-publie", "Bureau").texte, /tailscale serve --bg 4400/);
});
