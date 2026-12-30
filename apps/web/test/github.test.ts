// La carte GitHub de la sauvegarde : ce qu'elle dit à chaque étape, et l'alerte d'un accès peut-être resté ouvert.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { SauvegardeEtat } from "../../../packages/protocol/src/index.ts";
import { alerteAcces, carteGithub, copieGithub } from "../src/lib/github.ts";

const app = { slug: "hud-sauvegarde-abc", owner: "moi" };
const base: SauvegardeEtat = { depot: "D", choix: [], preparation: null, envoi: null, relie: null, geste: null, fenetre: "fermee" };
const sansDepot: SauvegardeEtat = { ...base, relie: { app, depot: null } };
const relie: SauvegardeEtat = { ...base, relie: { app, depot: { id: 900, full_name: "moi/memoires" } } };

test("pas encore lu, ou un poste qui ne sait pas envoyer : pas de bouton, et rien n'est prétendu", () => {
  assert.equal(carteGithub(null).bouton, null);
  assert.equal(carteGithub(null).mot, "");
  const t = carteGithub({ ...base, fenetre: "impossible" });
  assert.equal(t.bouton, null);
  assert.equal(t.mot, "");
  assert.match(t.detail, /pas encore possible depuis ce poste/);
});

test("chaque étape a son texte et son bouton : un vrai geste mène toujours à la connexion", () => {
  assert.equal(carteGithub(base).bouton, "Se connecter à GitHub");
  assert.equal(carteGithub(base).mot, "Non relié");
  const cours = carteGithub({ ...base, fenetre: "ouverte" });
  assert.equal(cours.bouton, "Montrer la fenêtre");
  assert.equal(cours.etat, "cours");
  assert.match(carteGithub(sansDepot).detail, /choisir le dépôt privé/);
  assert.deepEqual([carteGithub(sansDepot).mot, carteGithub(sansDepot).bouton], ["À finir", "Choisir le dépôt"], "sans dépôt, ce n'est pas relié");
  assert.equal(carteGithub(relie).mot, "Relié");
  assert.match(carteGithub(relie).detail, /seulement quand tu envoies/);
  assert.equal(carteGithub({ ...relie, fenetre: "ouverte" }).etat, "cours", "la fenêtre ouverte passe devant");
});

test("l'accès du dernier envoi : éteint, rien ; pas confirmé ou coupé en route, l'alerte", () => {
  const T = Date.parse("2026-12-29T10:00:00");
  const geste = (revoque: boolean | null, jeton = true): SauvegardeEtat => ({ ...relie, geste: { quand: "2026-12-29T10:00:00", etat: "ok", raison: null, depot: "moi/memoires", jeton, revoque } });
  assert.equal(alerteAcces(null), null);
  assert.equal(alerteAcces(relie), null);
  assert.equal(alerteAcces(geste(true)), null);
  assert.equal(alerteAcces(geste(null, false)), null, "aucun accès n'a été ouvert");
  assert.equal(alerteAcces({ ...geste(null), fenetre: "ouverte" }), null, "l'envoi est en cours");
  assert.match(alerteAcces(geste(null), T)!, /coupé/);
  assert.match(alerteAcces(geste(false), T)!, /pas confirmé/);
  assert.match(alerteAcces(geste(false), T + 59 * 60_000)!, /seul dans l'heure/);
  assert.equal(alerteAcces(geste(false), T + 61 * 60_000), null, "GitHub l'a éteint de lui-même");
});

test("« À faire » : relié, à relier, ou hors de portée de ce poste", () => {
  assert.equal(copieGithub(base), "a-relier");
  assert.equal(copieGithub(sansDepot), "a-relier");
  assert.equal(copieGithub(relie), "relie");
  assert.equal(copieGithub({ ...base, fenetre: "impossible" }), "ailleurs");
});
