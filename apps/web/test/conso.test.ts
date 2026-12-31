import assert from "node:assert/strict";
import { test } from "node:test";
import { detailler, type Rang } from "../src/lib/conso-agents.ts";
import type { Usage } from "../../../packages/protocol/src/index.ts";
import { encoreVraies } from "../src/lib/alertes.ts";
import { avisModeleCher, LONGUE_CONVERSATION } from "../src/lib/avis-modele.ts";
import { bloqueDit, consoCourte, epuise } from "../src/lib/comptes.ts";
import { jaugesColonne, jetons } from "../src/lib/conso.ts";

const T = new Date(2026, 11, 30, 14).getTime();
const H = 3_600_000;
const releve = (used: number, extra: Partial<Usage> = {}): Usage => ({ available: true, reason: null, plan: "max", checkedAt: T, limits: [{ name: "Session en cours", window: "session", used, resetsAt: T + 2 * H }], ...extra });

test("un compte bloqué le dit avec son heure, même à 54 %, et plus une fois l'heure passée", () => {
  const u = releve(54, { bloque: { jusqua: T + H } });
  assert.equal(bloqueDit(u, T), "Bloqué jusqu'à 15:00");
  assert.equal(epuise(u, T), true);
  assert.equal(consoCourte(u, T), "Bloqué jusqu'à 15:00 · Session 54 %");
  assert.equal(bloqueDit(u, T + H), null);
  assert.equal(bloqueDit(releve(54, { bloque: { jusqua: null } }), T), "Bloqué");
  assert.equal(bloqueDit(releve(54), T), null);
});

test("les limites d'une colonne : session puis semaine, l'alerte de rythme sous la sienne", () => {
  const u = releve(43);
  u.limits.push({ name: "Fable", window: "week", used: 0, resetsAt: T + 96 * H }, { name: "Tous les modèles", window: "week", used: 90, resetsAt: T + 96 * H });
  const j = jaugesColonne(u, T);
  assert.deepEqual(j.map((x) => x.nom), ["Session", "Semaine", "Fable · Semaine"]);
  assert.deepEqual(j.map((x) => Boolean(x.alerte)), [false, true, false]);
  assert.match(j[1]!.alerte!, /^pleine .* à ce rythme, repart /);
  assert.deepEqual([jetons(840), jetons(12_400), jetons(4_240_000)], ["840", "12 k", "4,2 M"]);
});

test("un modèle plus cher sur une longue conversation : on prévient ; sans prix, rien", () => {
  const models = [{ id: "sonnet", name: "Sonnet 5.6" }, { id: "opus", name: "Opus", description: "Opus 5.6 · le plus capable" }, { id: "x", name: "Mystère" }];
  const tarifs = [
    { model: "Claude Sonnet 5.6", provider: "claude" as const, priceInPerM: 3, priceOutPerM: 15 },
    { model: "Claude Opus 5.6", provider: "claude" as const, priceInPerM: 5, priceOutPerM: 25 },
  ];
  const o = { jetons: 180_000, provider: "claude" as const, models, actuel: "sonnet", choisi: "opus", tarifs };
  assert.deepEqual(avisModeleCher(o), { jetons: 180_000, avant: "Sonnet 5.6", apres: "Opus" });
  assert.equal(avisModeleCher({ ...o, jetons: LONGUE_CONVERSATION - 1 }), null);
  assert.equal(avisModeleCher({ ...o, actuel: "opus", choisi: "sonnet" }), null);
  assert.equal(avisModeleCher({ ...o, choisi: "x" }), null);
  assert.equal(avisModeleCher({ ...o, tarifs: [] }), null);
});

test("une alerte s'en va à la remise à zéro de son compte, celle sans heure reste", () => {
  const a = (cle: string, resetsAt: number | null) => ({ cle, accountId: cle, compte: cle, seuil: 70 as const, utilise: 72, resetsAt, agents: [] });
  const l = [a("a", T + H), a("b", null)];
  assert.deepEqual(encoreVraies(l, T), l);
  assert.deepEqual(encoreVraies(l, T + H).map((x) => x.cle), ["b"]);
});

test("session et semaine au même chiffre et à la même remise à zéro : l'alerte reste sous la semaine", () => {
  const u = releve(99);
  u.limits.push({ name: "Tous les modèles", window: "week", used: 99, resetsAt: T + 2 * H });
  const j = jaugesColonne(u, T);
  assert.deepEqual(j.map((x) => [x.nom, Boolean(x.alerte)]), [["Session", false], ["Semaine", true]]);
});

test("à quoi vont les jetons : les agents réunis, le plus gros d'abord ; une nature inconnue va avec les autres", () => {
  const rang = (natures?: object) => ({ natures }) as unknown as Rang;
  assert.deepEqual(detailler([rang({ lire: 60, autres: 5 }), rang({ lire: 20, neuve: 15 }), rang()]), [
    { nature: "lire", neufs: 80, part: 80 },
    { nature: "autres", neufs: 20, part: 20 },
  ]);
  assert.equal(detailler([rang()]), null);
});
