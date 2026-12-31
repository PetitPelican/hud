// Revenir sur HUD (onglet caché, machine en veille) ne doit pas s'annoncer comme une panne ; une vraie panne, si.
import assert from "node:assert/strict";
import { test } from "node:test";
import { COUPURE_MS, GRACE_MS, lireCoupure, Presence } from "../src/lib/retour.ts";

test("un fil coupé pendant qu'on était ailleurs ne se dit pas en panne au retour", () => {
  const p = new Presence(0, true);
  p.battre(5000, false);
  const coupe = 10_000; // coupé derrière un autre onglet
  assert.equal(lireCoupure(coupe, p.retour, 3_600_000), null, "personne ne regarde");
  assert.equal(p.battre(3_600_000, true), true, "on revient");
  assert.equal(lireCoupure(coupe, p.retour, 3_600_000), null);
  assert.equal(lireCoupure(coupe, p.retour, 3_600_000 + COUPURE_MS), "reprise");
  assert.equal(lireCoupure(coupe, p.retour, 3_600_000 + GRACE_MS), "panne", "toujours rien : là, c'en est une");
});

test("une machine qui se réveille, page restée visible, est un retour aussi", () => {
  const p = new Presence(0, true);
  assert.equal(p.battre(5000, true), false);
  assert.equal(p.battre(600_000, true), true);
  assert.equal(lireCoupure(4000, p.retour, 600_100), null);
});

test("une vraie panne sous les yeux se dit aussi vite qu'avant", () => {
  const p = new Presence(0, true);
  for (let t = 5000; t <= 60_000; t += 5000) assert.equal(p.battre(t, true), false);
  assert.equal(lireCoupure(60_000, p.retour, 60_000 + COUPURE_MS - 1), null);
  assert.equal(lireCoupure(60_000, p.retour, 60_000 + COUPURE_MS), "panne");
  assert.equal(lireCoupure(null, p.retour, 70_000), null);
});
