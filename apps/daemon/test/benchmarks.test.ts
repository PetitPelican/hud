import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { AaKeyStore, BenchmarkStore, lireCatalogueGo, parseAaModels } from "../src/benchmarks.ts";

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

// Le catalogue d'OpenCode Go tel que `opencode models` le rend (lu le 28/12/2026 sur le poste) : un identifiant par ligne.
const GO = ["opencode-go/minimax-m4", "opencode-go/deepseek-v4.1-flash", "opencode-go/claude-haiku-5-5", "opencode-go/kimi-k3.1-pro", "opencode-go/kimi-k3.1-pro-fast"];

test("OpenCode Go : un modèle du catalogue Go est reconnu dans la réponse réelle, par son nom", () => {
  const e = parseAaModels(REEL, GO);
  const go = e.filter((x) => x.provider === "opencode");
  assert.deepEqual(go.map((x) => [x.model, x.effort, x.goId]), [["MiniMax-M4", "max", "opencode-go/minimax-m4"]]);
  // Claude et Gemini ne changent pas : un modèle d'Anthropic servi aussi par Go reste chez Claude.
  assert.deepEqual(e.filter((x) => x.provider !== "opencode").map((x) => x.model), ["Claude Fable 5.2", "Gemini Helium"]);
  // Sans catalogue Go (OpenCode absent du poste), rien ne change.
  assert.equal(parseAaModels(REEL).some((x) => x.provider === "opencode"), false);
});

test("OpenCode Go : les noms se comparent sans casse, ponctuation ni effort ; un nom voisin ne suffit pas", () => {
  const m = (name: string, creator: string) => ({ name, release_date: "2025-01-01", model_creator: { name: creator }, evaluations: { artificial_analysis_intelligence_index: 50 } });
  const e = parseAaModels([m("DeepSeek V4.1 Flash (Reasoning)", "DeepSeek"), m("Kimi K3.1 Pro", "Moonshot AI"), m("Kimi K3", "Moonshot AI"), m("Qwen4 Max", "Alibaba")], GO);
  assert.deepEqual(e.map((x) => [x.model, x.goId]), [
    ["DeepSeek V4.1 Flash", "opencode-go/deepseek-v4.1-flash"],
    ["Kimi K3.1 Pro", "opencode-go/kimi-k3.1-pro"],
  ]);
  // Le catalogue dit qu'ils sont servis aujourd'hui : un modèle Go n'est pas écarté pour son âge.
  assert.ok(e.every((x) => x.provider === "opencode"));
});

test("OpenCode Go : le relevé lit le catalogue ; un catalogue illisible se dit, sans cacher Claude et Gemini", async () => {
  const dir = mkdtempSync(join(tmpdir(), "hud-bench-go-"));
  const avant = process.env.AA_API_KEY;
  process.env.AA_API_KEY = "valeur-d-essai";
  try {
    const fake = async () => ({ ok: true, status: 200, json: async () => ({ data: REEL, pagination: { page_size: 200 } }) });
    const ok = await new BenchmarkStore(dir, new AaKeyStore(dir), fake, Date.now, async () => GO).refresh();
    assert.deepEqual(ok.entries.map((x) => x.provider), ["claude", "antigravity", "opencode"]);
    assert.equal(ok.note, null);
    // Ce que Go sert sans chiffres chez Artificial Analysis se dit, au lieu de disparaître.
    assert.deepEqual(ok.goSansChiffres, ["opencode-go/deepseek-v4.1-flash", "opencode-go/claude-haiku-5-5", "opencode-go/kimi-k3.1-pro", "opencode-go/kimi-k3.1-pro-fast"]);
    const ko = await new BenchmarkStore(dir, new AaKeyStore(dir), fake, Date.now, async () => {
      throw new Error("délai dépassé");
    }).refresh();
    assert.deepEqual(ko.entries.map((x) => x.provider), ["claude", "antigravity"]);
    assert.match(ko.note ?? "", /OpenCode Go.*délai dépassé/);
  } finally {
    if (avant === undefined) delete process.env.AA_API_KEY;
    else process.env.AA_API_KEY = avant;
    rmSync(dir, { recursive: true, force: true });
  }
});

test("le catalogue d'OpenCode Go se lit dans la sortie de `opencode models` : une ligne par modèle, Go seulement", () => {
  const sortie = "opencode/big-pickle\r\nopencode-go/minimax-m4\nopencode-go/glm-5.3\n\nautre/x\n";
  assert.deepEqual(lireCatalogueGo(sortie), ["opencode-go/minimax-m4", "opencode-go/glm-5.3"]);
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
