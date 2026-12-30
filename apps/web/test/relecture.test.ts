import test from "node:test";
import assert from "node:assert/strict";
import { relecteur } from "../src/lib/relecture.ts";

const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

test("un agent actif : une lecture plus longue que le temps entre deux gestes s'affiche quand même", async () => {
  const vus: number[] = [];
  let n = 0;
  let ensemble = 0;
  let max = 0;
  const r = relecteur(
    async () => {
      max = Math.max(max, ++ensemble);
      const v = ++n;
      await pause(80);
      ensemble--;
      return v;
    },
    (v) => vus.push(v),
    { calme: 10 },
  );
  for (let i = 0; i < 20; i++) {
    r.demander();
    await pause(20); // un geste toutes les 20 ms, une lecture de 80 ms
  }
  assert.ok(vus.length >= 2, `vues pendant le travail : ${vus.length}`);
  await pause(250);
  assert.equal(max, 1); // jamais deux lectures à la fois
  assert.equal(vus.at(-1), n); // la dernière demande a bien été relue
  r.fermer();
});

test("une rafale ne fait qu'une lecture, mais n'attend pas plus que le plafond", async () => {
  let n = 0;
  const r = relecteur(async () => ++n, () => {}, { calme: 40, auPlus: 150 });
  for (let i = 0; i < 5; i++) r.demander();
  await pause(120);
  assert.equal(n, 1);
  for (let i = 0; i < 25; i++) {
    r.demander();
    await pause(10); // le calme ne revient jamais
  }
  assert.ok(n >= 2);
  r.fermer();
});

test("fermée pendant une lecture, elle ne pose plus rien", async () => {
  const vus: number[] = [];
  const r = relecteur(async () => (await pause(30), 1), (v) => vus.push(v), { calme: 0 });
  r.demander();
  await pause(10);
  r.fermer();
  await pause(60);
  assert.deepEqual(vus, []);
});
