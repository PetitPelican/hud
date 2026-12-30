// Un seul ordre pour les quotas, quel que soit le moteur : session, semaine, mois, puis le reste.
import assert from "node:assert/strict";
import { test } from "node:test";
import { rangerLimites } from "../../../packages/protocol/src/limites.ts";
import type { Usage, UsageLimit } from "../../../packages/protocol/src/index.ts";
import { jaugesCompte } from "../src/lib/comptes.ts";
import { jaugesColonne } from "../src/lib/conso.ts";

const T = Date.parse("2026-12-30T12:00:00Z");
const l = (name: string, window: UsageLimit["window"], used = 10): UsageLimit => ({ name, window, used, resetsAt: null });
const releve = (limits: UsageLimit[]): Usage => ({ available: true, reason: null, plan: null, limits, checkedAt: T });
const noms = (x: { name: string }[]) => x.map((i) => i.name);

test("Claude : session, semaine entière, puis la limite d'un modèle, même si elle est annoncée d'abord", () => {
  assert.deepEqual(noms(rangerLimites([l("Fable", "week", 90), l("Tous les modèles", "week"), l("Session en cours", "session")])), ["Session en cours", "Tous les modèles", "Fable"]);
});

test("Antigravity annonce la semaine d'abord, OpenCode un mois : le même ordre", () => {
  assert.deepEqual(noms(rangerLimites([l("Gemini · Semaine", "week"), l("Gemini · Session 5 h", "session")])), ["Gemini · Session 5 h", "Gemini · Semaine"]);
  assert.deepEqual(noms(rangerLimites([l("Mois", "other"), l("Autre", "other"), l("Semaine", "week"), l("Session 5 h", "session")])), ["Session 5 h", "Semaine", "Mois", "Autre"]);
});

test("la fenêtre Consommation et les comptes suivent cet ordre, sans perdre de limite", () => {
  const u = releve([l("Fable", "week", 90), l("Mois", "other", 95), l("Tous les modèles", "week", 20), l("Session en cours", "session", 5)]);
  assert.deepEqual(jaugesColonne(u, T).map((j) => j.nom), ["Session", "Semaine", "Mois", "Fable · Semaine"]);
  // Sans session ni semaine : les deux plus entamées, dans l'ordre commun.
  assert.deepEqual(jaugesCompte(releve([l("Quota", "other", 80), l("Mois", "other", 30), l("Reste", "other", 1)]), T).principales.map((j) => j.nom), ["Mois", "Quota"]);
});
