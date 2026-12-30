// Le pointeur pendant l'écriture : caché par une touche qui écrit, rendu par un vrai geste seulement.
import assert from "node:assert/strict";
import { test } from "node:test";
import { aBouge, toucheEcrit } from "../src/lib/pointeur.ts";

const t = (key: string, m: { ctrlKey?: boolean; altKey?: boolean; metaKey?: boolean; altGr?: boolean } = {}) =>
  toucheEcrit({ key, ctrlKey: false, altKey: false, metaKey: false, ...m, getModifierState: (n) => n === "AltGraph" && Boolean(m.altGr) });

test("écrire et effacer cachent le pointeur ; un raccourci ou une flèche, non", () => {
  for (const k of ["a", "é", " ", "😀", "Backspace", "Delete", "Enter", "Dead"]) assert.equal(t(k), true, k);
  assert.equal(t("@", { ctrlKey: true, altKey: true, altGr: true }), true, "AltGr écrit");
  for (const k of ["Shift", "Control", "ArrowUp", "Escape", "F5", "Tab"]) assert.equal(t(k), false, k);
  assert.equal(t("c", { ctrlKey: true }), false);
});

test("la page bouge sous une souris immobile : même place, pas un geste", () => {
  assert.equal(aBouge({ x: 5, y: 9 }, { x: 5, y: 9 }), false);
  assert.equal(aBouge({ x: 5, y: 9 }, { x: 6, y: 9 }), true);
});
