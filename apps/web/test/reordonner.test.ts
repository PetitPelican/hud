import assert from "node:assert/strict";
import { test } from "node:test";
import { ecart, placeAuLacher } from "../src/lib/reordonner.ts";

// Quatre lignes de 40 px : milieux à 20, 60, 100, 140.
const M = [20, 60, 100, 140];

test("lâchée sur place, la ligne garde son rang", () => {
  assert.equal(placeAuLacher(M, 1, 60), 1);
  assert.equal(placeAuLacher(M, 1, 45), 1);
  assert.equal(placeAuLacher(M, 1, 75), 1);
});

test("glissée vers le bas, elle passe derrière chaque ligne dont elle a dépassé le milieu", () => {
  assert.equal(placeAuLacher(M, 0, 61), 1);
  assert.equal(placeAuLacher(M, 0, 139), 2);
  assert.equal(placeAuLacher(M, 0, 500), 3, "tout en bas");
});

test("glissée vers le haut, elle passe devant", () => {
  assert.equal(placeAuLacher(M, 3, 99), 2);
  assert.equal(placeAuLacher(M, 3, 19), 0);
  assert.equal(placeAuLacher(M, 3, -200), 0, "tout en haut");
});

test("pendant le geste, seules les lignes entre le départ et l'arrivée s'écartent", () => {
  // La première descend au rang 2 : les lignes 1 et 2 remontent d'un cran.
  assert.deepEqual([0, 1, 2, 3].map((i) => ecart(i, 0, 2)), [0, -1, -1, 0]);
  // La dernière monte au rang 1 : les lignes 1 et 2 descendent d'un cran.
  assert.deepEqual([0, 1, 2, 3].map((i) => ecart(i, 3, 1)), [0, 1, 1, 0]);
  // Sur place : rien ne bouge.
  assert.deepEqual([0, 1, 2, 3].map((i) => ecart(i, 2, 2)), [0, 0, 0, 0]);
});
