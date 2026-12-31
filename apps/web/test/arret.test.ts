import assert from "node:assert/strict";
import { test } from "node:test";
import { ARRET_LENT_MS, etatArret, sansArret } from "../src/lib/arret.ts";

test("un arrêt demandé se voit tout de suite, puis propose de forcer si l'agent n'obéit pas", () => {
  assert.equal(etatArret(undefined, 1000), null);
  assert.equal(etatArret(1000, 1000), "demande");
  assert.equal(etatArret(1000, 1000 + ARRET_LENT_MS - 1), "demande");
  assert.equal(etatArret(1000, 1000 + ARRET_LENT_MS), "lent");
});

test("l'arrêt d'une session n'efface pas celui d'une autre", () => {
  const a = { un: 1, deux: 2 };
  assert.deepEqual(sansArret(a, "un"), { deux: 2 });
  assert.equal(sansArret(a, "trois"), a, "rien à retirer : le même objet, aucun écran ne se redessine");
});
