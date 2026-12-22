import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { parseAaModels } from "../src/benchmarks.ts";

// Des entrées copiées telles quelles de la réponse d'Artificial Analysis (liste gratuite, 20/12/2026) :
// le créateur n'y a pas de « slug », seulement un nom et une couleur.
const REEL: unknown[] = JSON.parse(readFileSync(new URL("./fixtures/aa-models-free.json", import.meta.url), "utf8"));

test("réponse réelle : Claude et Gemini reconnus par le nom du créateur, les autres écartés", () => {
  const e = parseAaModels(REEL);
  assert.deepEqual(
    e.map((x) => [x.provider, x.model, x.effort]),
    [
      ["claude", "Claude Fable 5.2", "medium"],
      ["antigravity", "Gemini Helium", "high"],
    ],
  );
});

test("réponse réelle : les chiffres sont lus (index, coût par tâche, prix, vitesse, premier jeton)", () => {
  const gemini = parseAaModels(REEL).find((x) => x.provider === "antigravity")!;
  assert.equal(gemini.aaIndex, 50);
  assert.equal(gemini.costPerTaskUsd, 2.28);
  assert.equal(gemini.priceInPerM, 1.5);
  assert.equal(gemini.speedTps, 253);
  assert.equal(gemini.ttftS, 13.89);
});

test("vitesse : la mesure médiane sert quand la moyenne manque", () => {
  const m = {
    name: "Claude X (High)",
    release_date: "2026-12-01",
    model_creator: { name: "Anthropic" },
    evaluations: { artificial_analysis_intelligence_index: 60 },
    performance: { median_output_tokens_per_second: 80, median_time_to_first_token_seconds: 1.5 },
    performance_v3: null,
  };
  const [e] = parseAaModels([m]);
  assert.equal(e!.speedTps, 80);
  assert.equal(e!.ttftS, 1.5);
});
