import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { HarnaisMesure } from "../../../packages/protocol/src/index.ts";
import { ageLisible, dateMesure, lignesSante } from "../src/lib/sante.ts";

// La même mesure factice que les essais du service : trois agents, un sain, deux en alerte.
const mesure = HarnaisMesure.parse(
  JSON.parse(readFileSync(join(import.meta.dirname, "..", "..", "daemon", "test", "fixtures", "mesure-format1.json"), "utf8")),
);

test("les lignes en alerte passent d'abord, la saine en dernier", () => {
  const l = lignesSante(mesure);
  assert.deepEqual(l.map((x) => x.nom), ["Equipe / OPS", "Ancien", "Sain"]);
  assert.deepEqual(l[2]!.alertes, []);
});

test("un agent qui porte le nom du projet ne le répète pas", () => {
  const l = lignesSante(mesure);
  assert.equal(l.find((x) => x.dossier.endsWith("Sain"))!.nom, "Sain");
});

test("version servie : en alerte si elle n'est pas celle du paquet mesuré, ou si rien n'est servi", () => {
  const [ops, ancien, sain] = lignesSante(mesure);
  assert.equal(sain!.versionAlerte, false);
  assert.equal(ops!.versionAlerte, true);
  assert.ok(ops!.alertes.includes("version servie 0.19.11 ≠ 0.20.16"));
  assert.equal(ancien!.servie, null);
  assert.equal(ancien!.versionAlerte, true);
  assert.ok(ancien!.alertes.includes("aucune version servie"));
});

test("battement : l'âge est celui du crochet passé le plus récemment ; jamais = pas d'âge et alerte", () => {
  const [ops, ancien, sain] = lignesSante(mesure);
  assert.equal(sain!.dernierPassageH, 0.4);
  assert.equal(ops!.dernierPassageH, 1.2);
  assert.equal(ancien!.battement, "jamais");
  assert.equal(ancien!.dernierPassageH, null);
  assert.ok(ancien!.alertes.includes("aucun battement"));
});

test("renvois : le total, et le détail du plus fréquent au plus rare pour le survol", () => {
  const ops = lignesSante(mesure)[0]!;
  assert.equal(ops.renvoisTotal, 3);
  assert.equal(ops.renvoisDetail, "B1-code-sans-todo 2 · A3-preuve 1");
});

test("erreurs, fins lentes et leurre : chiffrés, l'échec nommé, la version jamais essayée dite", () => {
  const [ops, ancien, sain] = lignesSante(mesure);
  assert.equal(ops!.erreurs[0]!.crochet, "coffre");
  assert.equal(ops!.lents, 3);
  assert.deepEqual(ops!.leurre, { kind: "echec", ok: 1, echecs: ["contournement"], pasMesure: [] });
  assert.ok(ops!.alertes.includes("leurre : contournement"));
  assert.deepEqual(sain!.leurre, { kind: "ok", ok: 2, pasMesure: ["taches"] });
  assert.deepEqual(ancien!.leurre, { kind: "jamais" });
});

test("dates et âges lisibles", () => {
  assert.equal(dateMesure("2026-12-21T09:24:14"), "21/12/2026 09:24");
  assert.equal(dateMesure("inattendu"), "inattendu");
  assert.equal(ageLisible(0.4), "il y a 24 min");
  assert.equal(ageLisible(5.2), "il y a 5 h");
  assert.equal(ageLisible(72), "il y a 3 j");
});
