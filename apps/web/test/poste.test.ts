// Un poste distant qui ne s'ouvre pas : la cause, et ses mots.
import assert from "node:assert/strict";
import { test } from "node:test";
import { direPoste, direReseau, lireCause, pointPoste } from "../src/lib/poste.ts";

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

test("les quatre causes du réseau privé disent le geste qui les règle", () => {
  for (const c of ["reseau-eteint", "hors-ligne", "non-publie", "muet"] as const) assert.equal(lireCause(c), c);
  assert.match(direPoste("reseau-eteint", "Bureau").texte, /Bureau se joint par ce réseau/);
  assert.match(direPoste("hors-ligne", "Bureau").titre, /Bureau est hors ligne/);
  assert.match(direPoste("hors-ligne", "Bureau").texte, /Allume ce poste/);
  assert.match(direPoste("non-publie", "Bureau").texte, /tailscale serve --bg 4400/);
  assert.match(direPoste("muet", "Bureau").texte, /en veille.*pare-feu/);
  assert.doesNotMatch(direPoste("muet", "Bureau").texte, /tailscale serve/);
});

test("réseau privé : le titre dit l'état du moment, et chaque état son geste", () => {
  const dire = (phase: string, plus = {}) => direReseau({ plateforme: "windows", portHud: 4400, phase, ...plus } as Parameters<typeof direReseau>[0], "Bureau");
  assert.deepEqual([dire("eteint").titre, dire("eteint").geste], ["Bureau est sur ton réseau privé", "relier"]);
  assert.match(dire("telechargement", { progres: 0.839 }).texte, /83\u00a0%/);
  for (const p of ["telechargement", "verification", "demarrage", "lien", "approbation"]) assert.equal(dire(p).geste, "annuler", p);
  assert.deepEqual([dire("erreur", { message: "signature refusée" }).texte, dire("erreur").geste], ["Signature refusée.", "reessayer"]);
  assert.equal(dire("relie").titre, "Réseau privé relié");
});

test("le point du poste : gris éteint, ambre en connexion, rouge après un échec seulement", () => {
  const eteint = { etat: "refus", cause: "reseau-eteint", detail: "" } as const;
  assert.equal(pointPoste(eteint, null), "eteint");
  assert.equal(pointPoste(eteint, "eteint"), "eteint");
  assert.equal(pointPoste(eteint, "lien"), "connexion");
  assert.equal(pointPoste(eteint, "relie"), "echec");
  assert.equal(pointPoste(eteint, "erreur"), "echec");
  assert.equal(pointPoste({ etat: "refus", cause: "injoignable", detail: "" }, "relie"), "echec");
  assert.equal(pointPoste({ etat: "connexion" }, null), "ouverture");
});
