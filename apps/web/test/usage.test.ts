// La consommation à l'écran : le chiffre de la jauge, la remise à zéro en clair, l'alerte de rythme.
import { readdirSync, readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { test } from "node:test";
import { ageReleve, headline, headlineLimit, nomLimite, paceWarning, rangerReleve, resetText, runsOutAt, suivreActif, tonForfait, usageDe } from "../src/lib/usage.ts";
import type { Usage, UsageLimit } from "../../../packages/protocol/src/index.ts";

const H = 3_600_000;
const D = 24 * H;
const u = (limits: UsageLimit[], available = true): Usage => ({ available, reason: null, plan: "max", limits, checkedAt: 0 });
const lim = (name: string, window: UsageLimit["window"], used: number, resetsAt: number | null = null): UsageLimit => ({ name, window, used, resetsAt });

test("le chiffre de la jauge : la limite la plus entamée, quelle qu'elle soit (demande du 21/12)", () => {
  // Le cas de la capture : la session à 74 %, la semaine à 14 %, Fable à 7 % → 74.
  assert.equal(headline(u([lim("Session en cours", "session", 74), lim("Tous les modèles", "week", 14), lim("Fable", "week", 7)])), 74);
  assert.equal(headline(u([lim("Session en cours", "session", 11), lim("Tous les modèles", "week", 25.4), lim("Opus", "week", 60)])), 60);
  assert.equal(headlineLimit(u([lim("Session en cours", "session", 11), lim("Fable", "week", 80)]))?.name, "Fable");
  assert.equal(headlineLimit(null), null);
  assert.equal(headline(u([lim("Session en cours", "session", 11), lim("Opus", "week", 60.6)])), 61);
  assert.equal(headline(u([])), null);
  assert.equal(headline(u([lim("Tous les modèles", "week", 25)], false)), null);
  assert.equal(headline(null), null);
});

test("les jauges d'un agent sont celles du compte qu'il dépense, pas du compte actif", () => {
  const actif = u([lim("Session en cours", "session", 52)]);
  const perso = u([lim("Session en cours", "session", 9)]);
  const comptes = { active: { claude: "pro", antigravity: "g", opencode: "o" }, usages: { perso } };
  const r = { usage: actif, usages: { claude: actif }, accountProfiles: comptes };
  assert.deepEqual(usageDe({ provider: "claude", accountId: "perso" }, r), { usage: perso, autre: "perso" });
  assert.deepEqual(usageDe({ provider: "claude", accountId: "pro" }, r), { usage: actif, autre: null });
  assert.deepEqual(usageDe({ provider: "claude" }, r), { usage: actif, autre: null }, "un service d'avant ne dit pas le compte");
  // Pas encore relevé, ou comptes pas encore lus : rien, jamais le chiffre d'un autre.
  assert.deepEqual(usageDe({ provider: "claude", accountId: "tiers" }, r), { usage: null, autre: "tiers" });
  assert.deepEqual(usageDe({ provider: "claude", accountId: "perso" }, { ...r, accountProfiles: null }), { usage: null, autre: null });
});

test("la remise à zéro en clair : l'heure aujourd'hui, demain, le jour de la semaine, la date au-delà", () => {
  const now = new Date(2026, 11, 9, 16, 26).getTime(); // un mercredi
  assert.equal(resetText(new Date(2026, 11, 9, 21, 0).getTime(), now), "Remise à zéro à 21:00");
  assert.equal(resetText(new Date(2026, 11, 10, 9, 5).getTime(), now), "Remise à zéro demain à 09:05");
  assert.equal(resetText(new Date(2026, 11, 15, 11, 0).getTime(), now), "Remise à zéro mardi à 11:00");
  assert.equal(resetText(new Date(2026, 11, 20, 11, 0).getTime(), now), "Remise à zéro le 20 décembre");
  assert.equal(resetText(null, now), null);
});

test("l'alerte de rythme : seulement si la semaine s'épuise avant sa remise à zéro", () => {
  const reset = new Date(2026, 11, 15, 11, 0).getTime(); // mardi ; la semaine a commencé le mardi d'avant
  const start = reset - 7 * D;
  // Trois jours et demi écoulés, 60 % utilisés : à ce train, 100 % au bout de 5,83 jours (lundi vers 7 h), avant mardi.
  const now = start + 3.5 * D;
  const at = runsOutAt(lim("Tous les modèles", "week", 60, reset), now)!;
  assert.equal(Math.round((at - start) / H), Math.round((3.5 * 24 * 100) / 60));
  assert.match(paceWarning(u([lim("Session en cours", "session", 90, now + H), lim("Tous les modèles", "week", 60, reset)]), now)!, /^Attention : à ce rythme, la limite « Tous les modèles · Semaine » sera atteinte lundi matin, avant sa remise à zéro de mardi\.$/);
  // Lundi 8 h, 95 % : épuisée lundi vers 15 h 20 — « aujourd'hui après-midi ».
  assert.match(paceWarning(u([lim("Tous les modèles", "week", 95, reset)]), reset - 27 * H)!, /atteinte aujourd'hui après-midi,/);
  // Au même moment, 40 % : la semaine tient.
  assert.equal(runsOutAt(lim("Tous les modèles", "week", 40, reset), now), null);
  assert.equal(paceWarning(u([lim("Tous les modèles", "week", 40, reset)]), now), null);
  // Moins d'un jour écoulé : on ne juge pas. Pas de remise connue, ou rien d'utilisé : non plus.
  assert.equal(runsOutAt(lim("Tous les modèles", "week", 30, reset), start + 12 * H), null);
  assert.equal(runsOutAt(lim("Tous les modèles", "week", 60, null), now), null);
  assert.equal(runsOutAt(lim("Tous les modèles", "week", 0, reset), now), null);
  assert.equal(runsOutAt(lim("Session en cours", "session", 99, reset), now), null); // la session de cinq heures n'a pas d'alerte
  // Déjà au bout.
  assert.equal(paceWarning(u([lim("Opus", "week", 100, reset)]), now), "Limite « Opus · Semaine » atteinte.");
  assert.equal(paceWarning(null, now), null);
});

test("le nom d'une limite dit sa fenêtre : la semaine se lit, sans doubler un nom qui la dit déjà", () => {
  const l = (name: string, window: UsageLimit["window"]): UsageLimit => ({ name, window, used: 1, resetsAt: null });
  assert.equal(nomLimite(l("Tous les modèles", "week")), "Tous les modèles · Semaine");
  assert.equal(nomLimite(l("Fable", "week")), "Fable · Semaine");
  assert.equal(nomLimite(l("Gemini · Semaine", "week")), "Gemini · Semaine");
  assert.equal(nomLimite(l("Session en cours", "session")), "Session en cours");
});

test("l'âge d'un relevé se dit : un chiffre d'il y a une heure ne passe pas pour celui de maintenant", () => {
  const now = new Date(2026, 11, 29, 9, 19).getTime();
  assert.equal(ageReleve(now - 20_000, now), "Relevé à l'instant");
  assert.equal(ageReleve(now - 23 * 60_000, now), "Relevé il y a 23 min");
  assert.equal(ageReleve(new Date(2026, 11, 29, 7, 56).getTime(), now), "Relevé à 07:56");
  assert.equal(ageReleve(new Date(2026, 11, 28, 22, 5).getTime(), now), "Relevé le 28 décembre à 22:05");
});

test("l'anneau du forfait est bleu, et rouge dès 90 %", () => {
  assert.deepEqual([0, 25, 89, 90, 100].map(tonForfait), ["text-live", "text-live", "text-live", "text-bad", "text-bad"]);
});

test("deux comptes : un relevé ne touche les jauges que si son compte est l'actif", () => {
  const releve = (accountId: string, used: number) => ({ available: true, reason: null, plan: null, checkedAt: 1, accountId, limits: [{ name: "Session en cours", window: "session" as const, used, resetsAt: null }] });
  const a = releve("a", 12);
  const active = { claude: "a", antigravity: "antigravity-default", opencode: "opencode-default" };
  const avant = { usage: a, usages: { claude: a }, accountProfiles: { active, usages: { a } } };
  const b = releve("b", 80);
  // Le relevé d'un autre compte se range sous le sien, même quand les comptes ne sont pas encore lus.
  assert.deepEqual(rangerReleve("claude", b, avant), { accountProfiles: { active, usages: { a, b } } });
  assert.deepEqual(rangerReleve("claude", b, avant, "autre"), { accountProfiles: { active, usages: { a, b } } });
  assert.deepEqual(rangerReleve("claude", b, { ...avant, accountProfiles: null }, "autre"), {});
  // Celui de l'actif va aux jauges ; et l'actif choisi depuis un autre écran se suit.
  assert.deepEqual(rangerReleve("claude", releve("a", 13), avant).usage?.limits[0]!.used, 13);
  const suivi = rangerReleve("claude", b, avant, "actif");
  assert.deepEqual([suivi.usage, suivi.accountProfiles?.active.claude], [b, "b"]);
  // Changer de compte : ses chiffres, ou rien ; jamais ceux du précédent.
  const vers = (id: string, usages: Record<string, typeof a>) => suivreActif({ claude: a }, { active: { ...active, claude: id }, usages });
  assert.deepEqual(vers("b", { a, b }), { usage: b, usages: { claude: b } });
  assert.deepEqual(vers("b", { a }), { usage: null, usages: {} });
  assert.deepEqual(vers("a", { a }), {});
});

// Une limite se lit partout de la même façon, en consommé : l'anneau, sa fiche, les réglages (l'humain, 31/12).
test("aucun écran ne montre ce qui reste d'une limite", () => {
  const src = new URL("../src/", import.meta.url);
  for (const f of readdirSync(src, { recursive: true, encoding: "utf8" }).filter((x) => /\.tsx?$/.test(x))) assert.doesNotMatch(readFileSync(new URL(f.replaceAll("\\", "/"), src), "utf8"), /100 - \w+\.pct|% (restant|de reste)/, f);
});
