import assert from "node:assert/strict";
import { test } from "node:test";
import { AIR, departAuDessus, placeMenu, placeSousMenu } from "../src/lib/place-menu.ts";

const F = { w: 1440, h: 900 };
const b = (left: number, top: number, w: number, h: number) => ({ left, top, right: left + w, bottom: top + h });
const dedans = (p: { left: number; top: number }, t: { w: number; h: number }, f: { w: number; h: number }) => {
  assert.ok(p.left >= AIR && p.left + t.w <= f.w - AIR, `largeur : ${p.left}`);
  assert.ok(p.top >= AIR && p.top + t.h <= f.h - AIR, `hauteur : ${p.top}`);
};

test("un menu s'ouvre sous son bouton, au-dessus quand le bas manque, et ne sort jamais", () => {
  assert.deepEqual(placeMenu(b(600, 40, 24, 24), { w: 260, h: 300 }, F), { left: 364, top: 68 });
  assert.equal(placeMenu(b(600, 860, 24, 24), { w: 260, h: 300 }, F).top, 556);
  // Le « … » d'un agent rattaché, dans une barre étroite : le menu sortait à gauche.
  assert.equal(placeMenu(b(200, 400, 24, 24), { w: 280, h: 330 }, F).left, AIR);
  for (const x of [0, 190, 1430]) for (const y of [0, 450, 890]) dedans(placeMenu(b(x, y, 24, 24), { w: 280, h: 500 }, F), { w: 280, h: 500 }, F);
});

test("un sous-menu va à droite, sinon à gauche, sinon sous sa ligne", () => {
  const sous = { w: 200, h: 180 };
  assert.deepEqual(placeSousMenu(b(100, 100, 260, 300), b(104, 180, 252, 32), sous, F), { left: 360, top: 180 });
  assert.deepEqual(placeSousMenu(b(1150, 100, 260, 300), b(1154, 180, 252, 32), sous, F), { left: 950, top: 180 });
  const tel = { w: 390, h: 844 };
  assert.deepEqual(placeSousMenu(b(122, 100, 260, 300), b(126, 180, 252, 44), sous, tel), { left: 182, top: 224 });
  dedans(placeSousMenu(b(122, 500, 260, 330), b(126, 760, 252, 44), sous, tel), sous, tel);
});

test("un menu au-dessus de son bouton reste à 8 px des deux bords, même étroit", () => {
  assert.equal(departAuDessus(1000, 300, 1440), 700);
  assert.equal(departAuDessus(120, 320, 390), AIR);
  assert.equal(departAuDessus(400, 374, 390), AIR);
});
