// « Redémarrer » depuis un menu : quand il est offert, ce qu'il arrête, ce qu'on en dit ; et les gardes par service.
import assert from "node:assert/strict";
import { test } from "node:test";
import { misesAJour, SANS_SUIVI, versionAgent } from "../src/lib/atelier.ts";
import { gardesDe } from "../src/lib/gardes.ts";
import { ceQuiSArrete, ditRedemarrage, raisonSansRedemarrage } from "../src/lib/redemarrer.ts";

const s = (p: Partial<Parameters<typeof raisonSansRedemarrage>[0][number]> = {}) => ({ status: "idle" as const, sousAgents: 0, ...p });

test("éteint pendant un tour, une question, des sous-agents ou un terminal, avec sa raison", () => {
  assert.equal(raisonSansRedemarrage([s()]), null);
  assert.match(raisonSansRedemarrage([s({ status: "running" })])!, /travaille/);
  assert.match(raisonSansRedemarrage([s({ status: "waiting_question" })])!, /attend ta réponse/);
  assert.match(raisonSansRedemarrage([s(), s({ status: "waiting_permission" })])!, /attend ta réponse/);
  assert.match(raisonSansRedemarrage([s({ sousAgents: 1 })])!, /sous-agents/);
  assert.match(raisonSansRedemarrage([s({ outside: true })])!, /terminal/);
});

test("ce qui s'arrête en arrière-plan se dit avant ; rien de connu, rien de dit", () => {
  assert.equal(ceQuiSArrete([s()]), null);
  const t = (title: string) => ({ id: title, kind: "shell" as const, title, since: 1 });
  assert.equal(ceQuiSArrete([s({ tasks: [t("serveur"), t("essais")] })]), "Arrête ce qui tourne en arrière-plan : serveur, essais.");
  assert.equal(ceQuiSArrete([s({ tasks: [t("a"), t("b"), t("c")] })]), "Arrête ce qui tourne en arrière-plan : a, b et 1 autre.");
});

test("le résultat se dit : repris, neuf, éteint, refusé", () => {
  assert.equal(ditRedemarrage("Nova", [{ reprise: true }]), "Nova a redémarré, sa conversation reprend.");
  assert.match(ditRedemarrage("Nova", [{ reprise: false }]), /n'a pas pu être rouverte/);
  assert.equal(ditRedemarrage("Nova", [{ reprise: true, eteint: true }]), "Nova est éteint : il prendra tout à son prochain message.");
  assert.equal(ditRedemarrage("Nova", [{ erreur: "il travaille" }]), "Redémarrage de Nova impossible : il travaille");
});

test("une inscription générale en retard : ni « à jour », ni bouton qui n'y changerait rien", () => {
  const a = { name: "Nova", cwd: "C:/x/Nova", upToDate: true, harnaisVersion: "1.4.0", harnaisDeclared: true, versionPrise: "1.3.2", priseEnRetard: true };
  const ligne = versionAgent(a, "1.4.0", {}, SANS_SUIVI);
  assert.match(ligne.phrase!, /prend la 1\.3\.2, pas la 1\.4\.0/);
  assert.equal(ligne.geste, null);
  const points = misesAJour({ version: "1.4.0", agents: [a] }, {}, SANS_SUIVI);
  assert.deepEqual(points.map((p) => [p.cle, p.geste]), [["maj:generale", null]]);
  const neuve = versionAgent({ ...a, upToDate: false, harnaisVersion: "1.3.0", versionPrise: "1.4.0", priseEnRetard: false }, "1.4.0", {}, SANS_SUIVI);
  assert.equal(neuve.phrase, "1.4.0, à jour (inscription générale du poste).");
});

test("les gardes annoncées à la création : selon le service, sans nombre", () => {
  assert.match(gardesDe("opencode", true).phrase, /Aucune garde/);
  assert.match(gardesDe("antigravity", true).phrase, /si son pont est installé/);
  assert.match(gardesDe("claude", false).phrase, /introuvable/);
  for (const p of ["claude", "antigravity", "opencode"] as const) assert.doesNotMatch(gardesDe(p, true).titre + gardesDe(p, true).phrase, /\d/);
});
