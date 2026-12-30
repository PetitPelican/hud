// Le Benchmark ne reste plus sur « Chargement… » : un échec se dit, un service muet aussi (constat du 22/12).
import assert from "node:assert/strict";
import { test } from "node:test";
import { BENCHMARK_WAIT_MS, chargeBenchmark } from "../src/lib/benchmarks.ts";

test("un relevé reçu est rendu tel quel", async () => {
  const r = await chargeBenchmark(async () => ({ n: 46 }), 1_000);
  assert.deepEqual(r, { ok: true, data: { n: 46 } });
});

test("un échec du service devient une erreur lisible, jamais un chargement sans fin", async () => {
  const r = await chargeBenchmark(async () => {
    throw new Error("origine refusée");
  }, 1_000);
  assert.deepEqual(r, { ok: false, error: "Le benchmark n'a pas pu être lu : origine refusée." });
});

test("un service qui ne répond pas finit en erreur après le délai", async () => {
  const r = await chargeBenchmark(() => new Promise<never>(() => {}), 20);
  assert.equal(r.ok, false);
  assert.match((r as { error: string }).error, /ne répond pas/);
});

test("le délai couvre le pire relevé du service (5 pages de 15 s)", () => {
  assert.ok(BENCHMARK_WAIT_MS > 5 * 15_000);
});
