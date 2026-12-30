import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { AaKeyStore, BenchmarkStore, dernieresVersions, lireCatalogueGo, parseAaModels, SCHEMA_VERSION, type BenchmarkEntry } from "../src/benchmarks.ts";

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

const sorti = (name: string, creator: string, date: string, index: number | null = 50) => ({ name, release_date: date, model_creator: { name: creator }, evaluations: { artificial_analysis_intelligence_index: index } });
const noms = (l: BenchmarkEntry[]) => [...new Set(l.map((x) => x.model))];

test("une famille ne garde que sa dernière version notée, avec tous ses efforts", () => {
  const e = parseAaModels([
    sorti("Claude Opus 5.5 (High)", "Anthropic", "2026-09-22"), sorti("Claude Opus 5.6 (High)", "Anthropic", "2026-12-21"), sorti("Claude Opus 5.6 (Low)", "Anthropic", "2026-12-21"),
    sorti("Claude Sonnet 5.6", "Anthropic", "2026-12-21"), sorti("Claude Sonnet 5.7", "Anthropic", "2026-12-29", null), // pas encore notée
    sorti("Gemini 4 Neon", "Google", "2026-11-18"), sorti("Gemini 4 Carbon", "Google", "2026-10-28"), sorti("Gemini Helium", "Google", "2026-12-18"), sorti("Gemini 4 Hydrogen", "Google", "2026-11-12"),
  ]);
  assert.deepEqual(noms(e), ["Claude Opus 5.6", "Claude Sonnet 5.6", "Gemini 4 Neon", "Gemini 4 Carbon", "Gemini Helium", "Gemini 4 Hydrogen"]);
  assert.equal(e.filter((x) => x.model === "Claude Opus 5.6").length, 2);
  // Le même jour, le numéro départage, et 5.10 passe après 5.9.
  assert.deepEqual(noms(parseAaModels([sorti("Claude Opus 5.10", "Anthropic", "2026-12-21"), sorti("Claude Opus 5.9", "Anthropic", "2026-12-21")])), ["Claude Opus 5.10"]);
});

test("OpenCode Go suit la même règle ; une version écartée n'est pas dite « sans notes »", async () => {
  const liste = [sorti("MiniMax-M3.5", "MiniMax", "2026-06-01"), sorti("MiniMax-M4", "MiniMax", "2026-12-03"), sorti("Kimi K3.1 Pro", "Moonshot AI", "2026-10-23"), sorti("Kimi K3.2 Flash", "Moonshot AI", "2026-12-21"), sorti("Qwen4 Max", "Alibaba", "2026-11-16"), sorti("Qwen3 Max", "Alibaba", "2026-02-01")];
  const ids = ["minimax-m3.5", "minimax-m4", "kimi-k3.1-pro", "kimi-k3.2-flash", "qwen4-max", "qwen3-max"].map((x) => "opencode-go/" + x);
  assert.deepEqual(noms(parseAaModels(liste, ids)), ["MiniMax-M4", "Kimi K3.1 Pro", "Kimi K3.2 Flash", "Qwen4 Max"]);
  const dir = mkdtempSync(join(tmpdir(), "hud-bench-familles-"));
  const avant = process.env.AA_API_KEY;
  process.env.AA_API_KEY = "valeur-d-essai";
  try {
    const fake = async () => ({ ok: true, status: 200, json: async () => ({ data: liste, pagination: { page_size: 200 } }) });
    assert.equal((await new BenchmarkStore(dir, new AaKeyStore(dir), fake, Date.now, async () => ids).refresh()).goSansChiffres, undefined);
    // Un relevé écrit avant cette règle : ses anciennes versions ne reviennent pas.
    const vieille = { id: "v", provider: "claude", creator: "Anthropic", model: "Claude Opus 5.5", effort: null, releaseDate: "2026-09-22", aaIndex: 60, costPerTaskUsd: 1, priceInPerM: 5, priceOutPerM: 25, speedTps: 1, ttftS: 1 } satisfies BenchmarkEntry;
    const neuve = { ...vieille, id: "n", model: "Claude Opus 5.6", releaseDate: "2026-12-21" };
    writeFileSync(join(dir, "benchmarks-cache.json"), JSON.stringify({ schemaVersion: SCHEMA_VERSION, updatedAt: Date.now(), source: "aa", entries: [vieille, neuve] }));
    assert.deepEqual(noms((await new BenchmarkStore(dir).read()).entries), ["Claude Opus 5.6"]);
    assert.deepEqual(noms(dernieresVersions([vieille])), ["Claude Opus 5.5"]);
  } finally {
    if (avant === undefined) delete process.env.AA_API_KEY;
    else process.env.AA_API_KEY = avant;
    rmSync(dir, { recursive: true, force: true });
  }
});
