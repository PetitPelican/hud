import assert from "node:assert/strict";
import { test } from "node:test";
import { avance, type Ecriture } from "../src/lib/stream.ts";

const IMAGE = 1000 / 60;
/** Joue des rafales `[à ms, caractères]` et rend la longueur montrée à chaque image. */
function joue(rafales: [number, number][], ms: number): number[] {
  const vu: number[] = [];
  let e: Ecriture = { len: 0, v: 0 };
  for (let t = 0; t < ms; t += IMAGE) {
    const cible = rafales.reduce((n, [a, c]) => (a <= t ? n + c : n), 0);
    e = avance(e, cible, IMAGE);
    vu.push(Math.floor(e.len));
    assert.ok(e.len <= cible, "jamais plus que ce que l'agent a dit");
  }
  return vu;
}

test("un silence d'un tiers de seconde entre deux rafales ne fige pas l'écriture, et une rafale ne fait pas de bond", () => {
  const rafales = Array.from({ length: 12 }, (_, i): [number, number] => [i * 350, 100]);
  const vu = joue(rafales, 4000).slice(30);
  let fige = 0;
  let pire = 0;
  let bond = 0;
  for (let i = 1; i < vu.length; i++) {
    const d = vu[i]! - vu[i - 1]!;
    bond = Math.max(bond, d);
    fige = d ? 0 : fige + 1;
    pire = Math.max(pire, fige);
  }
  assert.ok(pire * IMAGE < 60, `figé ${Math.round(pire * IMAGE)} ms`);
  assert.ok(bond <= 9, `bond de ${bond} caractères`);
});

test("la fin d'une réponse arrive vite, et un long retard se rattrape", () => {
  const vu = joue([[0, 60]], 3000);
  assert.ok(vu.findIndex((n) => n === 60) * IMAGE < 1300);
  const gros = joue([[0, 20_000]], 3000);
  assert.ok(gros[Math.round(1500 / IMAGE)]! > 19_000);
});

test("un texte qui raccourcit est montré tel quel", () => {
  assert.equal(avance({ len: 50, v: 1 }, 10, 16).len, 10);
});
