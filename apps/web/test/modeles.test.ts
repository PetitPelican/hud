// Le menu des longues listes de modèles : quand il remplace l'autre, ses groupes, ses noms.
import assert from "node:assert/strict";
import { test } from "node:test";
import { couper, dernieres, groupes, listeLongue, serviceCourt } from "../src/lib/modeles.ts";

const m = (id: string, name = id) => ({ id, name });
const catalogue = [
  m("big", "OpenCode API / Big Pickle"),
  m("flint", "OpenCode API/Flint Free"),
  ...["ds-flash", "ds-pro", "glm", "kimi", "mini", "qwen", "beam"].map((id) => m(id, `OpenCode Go/${id === "ds-flash" ? "DeepSeek Flash" : id}`)),
];
const base = { models: catalogue, provider: "opencode", agent: "OpenCode", prefs: { favoris: [] as string[] }, usage: [] as { provider: string; model: string; n: number }[], courant: "kimi" as string | null, parDefaut: null as string | null, cherche: "" };
const vu = (o: Partial<typeof base> = {}) => groupes({ ...base, ...o }).map((g) => [g.titre, g.lignes.map((l) => l.id).join(","), g.ouvert] as const);

test("la liste est longue au-delà de 8 modèles, « par défaut » non compté", () => {
  const huit = catalogue.slice(0, 8);
  assert.equal(listeLongue(huit), false);
  assert.equal(listeLongue([m("default"), ...huit]), false);
  assert.equal(listeLongue(catalogue), true);
});

test("le nom reçu se coupe à la première barre ; le service perd le nom de l'agent", () => {
  assert.deepEqual(couper("OpenCode Go / DeepSeek V4/Pro"), { nom: "DeepSeek V4/Pro", service: "OpenCode Go" });
  assert.deepEqual(couper("Opus 5.6"), { nom: "Opus 5.6", service: null });
  assert.deepEqual(couper("/x"), { nom: "/x", service: null });
  assert.equal(serviceCourt("OpenCode Go", "OpenCode"), "Go");
  assert.equal(serviceCourt("Ailleurs", "OpenCode"), "Ailleurs");
});

test("favoris, puis les plus utilisés sans eux (5 au plus), puis un groupe par service", () => {
  const usage = ["ds-flash", "ds-pro", "glm", "kimi", "mini", "qwen", "beam"].map((model, i) => ({ provider: "opencode", model, n: 20 - i }));
  const g = vu({ prefs: { favoris: ["opencode:mini", "opencode:parti", "claude:glm"] }, usage: [...usage, { provider: "claude", model: "big", n: 99 }] });
  assert.deepEqual(g[0], ["Favoris", "mini", true]);
  assert.deepEqual(g[1], ["Les plus utilisés", "ds-flash,ds-pro,glm,kimi,qwen", true]);
  assert.deepEqual(g.slice(2).map((x) => [x[0], x[2]]), [["OpenCode Go", false], ["OpenCode API", false]]);
});

test("sans favori ni compte, pas de groupe vide, et le service du modèle en cours s'ouvre", () => {
  assert.deepEqual(vu().map((x) => [x[0], x[2]]), [["OpenCode API", false], ["OpenCode Go", true]]);
});

// La liste qu'annonce Claude (relevée le 30/12).
const CLAUDE = ["Opus 5.6", "Fable 5.2", "Sonnet 5.6", "Haiku 5.5", "Opus 5.5", "Sonnet 5.5", "Fable 5.1", "Haiku 4.5", "Sonnet 5", "Opus 5", "Fable 5", "Opus 4.8", "Opus 4.7", "Opus 4.6", "Sonnet 4.6"].map((n) => m(n));

test("une famille ne montre que sa dernière version, sans rien nommer ; un catalogue à services garde tout", () => {
  const noms = (l: { name: string }[]) => l.map((x) => x.name);
  assert.deepEqual(noms(dernieres(CLAUDE).recents), ["Opus 5.6", "Fable 5.2", "Sonnet 5.6", "Haiku 5.5"]);
  assert.equal(dernieres(CLAUDE).anciens.length, 11);
  const gemini = ["Gemini 4 Neon", "Gemini 4 Carbon", "Gemini 3.5 Neon", "Gemini 4 Neon (High)", "Neon"].map((n) => m(n));
  assert.deepEqual(noms(dernieres(gemini).anciens), ["Gemini 3.5 Neon"]);
  assert.deepEqual(dernieres([m("a", "OpenCode Go/GLM 5"), m("b", "OpenCode Go/GLM 5.1")]).anciens, []);
});

test("Claude : les dernières versions d'emblée, les autres repliées sous « Plus de modèles », jamais redites par usage", () => {
  const o = { models: CLAUDE, provider: "claude", agent: "Claude", courant: "Opus 5.6", usage: [{ provider: "claude", model: "Opus 5.5", n: 40 }] };
  const g = vu(o);
  assert.deepEqual(g.map((x) => [x[0], x[1].split(",").length, x[2]]), [["Claude", 4, true], ["Plus de modèles", 11, false]]);
  // Le modèle en service, même dépassé, se voit sans rien ouvrir.
  assert.match(vu({ ...o, courant: "Opus 4.8" })[0]![1], /Opus 4\.8$/);
  // Un favori ancien reste en tête ; la recherche trouve tout.
  assert.equal(vu({ ...o, prefs: { favoris: ["claude:Opus 4.6"] } })[0]![1], "Opus 4.6");
  assert.deepEqual(vu({ ...o, cherche: "opus 4.7" }), [["Résultats", "Opus 4.7", true]]);
});

test("les envois faits « par défaut » reviennent au modèle désigné, qui n'a pas de ligne en double", () => {
  const g = vu({ models: [m("default", "Default"), ...catalogue], parDefaut: "glm", usage: [{ provider: "opencode", model: "default", n: 3 }] });
  assert.deepEqual(g[0], ["Les plus utilisés", "glm", true]);
  assert.ok(g.every((x) => !x[1].includes("default")));
});

test("la recherche voit tout, plis compris, sur le nom et le service, sans les accents", () => {
  assert.deepEqual(vu({ cherche: "go deepséek" }), [["Résultats", "ds-flash", true]]);
  assert.deepEqual(vu({ cherche: "api" }), [["Résultats", "big,flint", true]]);
  assert.deepEqual(vu({ cherche: "zzz" }), [["Résultats", "", true]]);
});
