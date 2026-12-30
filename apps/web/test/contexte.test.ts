import test from "node:test";
import assert from "node:assert/strict";
import { couleurContexte, fenetre, lireReleve, partContexte, vueContexte } from "../src/lib/contexte.ts";
import type { ContextBreakdown, ContextCategory } from "../../../packages/protocol/src/index.ts";

const cat = (id: string, tokens: number, role: ContextCategory["role"] = "used"): ContextCategory => ({ id, label: id, tokens, percent: 0, role });
/** Le relevé de la capture du 29/12/2026 : 122,6 k sur 350 k. */
const releve: ContextBreakdown = {
  provider: "claude", detailed: true, model: "m", used: 122_600, size: 350_000, percent: 35, tokensBeforeCompact: 194_400,
  categories: [cat("messages", 71_300), cat("system_prompt", 20_400), cat("system_tools", 30_900), cat("autocompact_buffer", 33_000, "buffer"), cat("free_space", 194_400, "free"), cat("mcp_tools_deferred", 248_000, "deferred")],
  groups: [], canCompact: true, note: null, checkedAt: 0,
};

test("la fenêtre qui compte : le réglage de la machine, puis le plafond de HUD s'il est plus bas", () => {
  assert.equal(fenetre({ used: 1, size: 1_000_000, limit: 350_000 }, 400_000), 350_000);
  assert.equal(fenetre({ used: 1, size: 1_000_000, limit: 350_000 }, 250_000), 250_000);
  assert.equal(fenetre({ used: 1, size: 1_000_000 }, null), 1_000_000);
  assert.equal(partContexte({ used: 208_000, size: 1_000_000, limit: 350_000 }, 400_000), 59);
  assert.equal(partContexte(null, 400_000), null);
});

test("en plein tour, le panneau dit le même chiffre que l'anneau, et ses lignes tombent juste", () => {
  const direct = { used: 208_000, size: 1_000_000, limit: 350_000 };
  const v = vueContexte(releve, direct, 400_000);
  assert.equal(v.pct, partContexte(direct, 400_000));
  assert.equal(v.used, 208_000);
  assert.equal(v.categories.filter((c) => c.role === "used").reduce((n, c) => n + c.tokens, 0), 208_000);
  assert.equal(v.categories[0]!.tokens, 156_700);
  assert.equal(v.categories.filter((c) => c.role !== "deferred").reduce((n, c) => n + c.tokens, 0), 350_000);
  assert.equal(v.resumeA, 317_000);
  assert.equal(v.avantResume, 109_000);
});

test("conversation résumée depuis le relevé : le total reste juste, le détail se tait", () => {
  const v = vueContexte(releve, { used: 24_000, size: 1_000_000, limit: 350_000 }, null);
  assert.equal(v.pct, 7);
  assert.deepEqual(v.categories, []);
});

test("sans relevé détaillé, puis sans rien", () => {
  const v = vueContexte({ ...releve, detailed: false, categories: [] }, { used: 100_000, size: 200_000 }, null);
  assert.deepEqual([v.pct, v.avantResume, v.resumeA], [50, 100_000, null]);
  assert.equal(vueContexte(null, null, null).pct, null);
});

test("la couleur va du jaune à l'orange puis au rouge", () => {
  assert.equal(couleurContexte(10), "color-mix(in oklab, var(--ctx-orange) 0%, var(--ctx-jaune))");
  assert.equal(couleurContexte(50), "color-mix(in oklab, var(--ctx-orange) 50%, var(--ctx-jaune))");
  assert.equal(couleurContexte(65), "color-mix(in oklab, var(--ctx-rouge) 0%, var(--ctx-orange))");
  assert.equal(couleurContexte(95), "color-mix(in oklab, var(--ctx-rouge) 100%, var(--ctx-orange))");
});

test("un relevé mal formé se dit, sans nom de champ, au lieu d'arriver à l'écran", () => {
  assert.deepEqual(lireReleve(releve), releve);
  assert.throws(() => lireReleve({ ...releve, categories: undefined }), /^Error: Une partie du relevé n'a pas pu être lue\.$/);
  assert.throws(() => lireReleve({ error: "panne" }), /n'a pas pu être lue/);
});

test("sans volume en direct, le relevé détaillé donne le même chiffre à l'anneau, au Suivi et au panneau", () => {
  assert.equal(vueContexte(releve, null, null).pct, 35);
  assert.equal(vueContexte(null, null, null).pct, null);
});
