import assert from "node:assert/strict";
import { test } from "node:test";
import { courbes, dollars, meilleurs, nomEffort, parModele, rangEffort } from "../src/lib/carte-modeles.ts";
import { AUCUN_FILTRE, depart, ecartPrix, equivalents, fournisseurs, gamme, passe, type Filtres } from "../src/lib/comparer-modeles.ts";
import type { BenchmarkEntry } from "../src/lib/store.ts";

const e = (model: string, effort: string | null, aaIndex: number, costPerTaskUsd: number | null, plus: Partial<BenchmarkEntry> = {}): BenchmarkEntry => ({
  id: `${model}/${effort}`,
  provider: "claude",
  creator: "Essai",
  model,
  effort,
  releaseDate: null,
  aaIndex,
  costPerTaskUsd,
  priceInPerM: 1,
  priceOutPerM: 10,
  speedTps: null,
  ttftS: null,
  ...plus,
});
const filtres = (f: Partial<Filtres>): Filtres => ({ ...AUCUN_FILTRE, ...f });

test("les gammes : le tarif de sortie, les bornes comprises, rien sans tarif", () => {
  assert.deepEqual([40, 15, 14.99, 3, 2.99, 0].map((priceOutPerM) => gamme(e("A", null, 1, 1, { priceOutPerM }))), ["haut", "haut", "milieu", "milieu", "leger", "leger"]);
  const sans = e("A", null, 1, 1, { priceOutPerM: null });
  assert.equal(gamme(sans), null);
  assert.ok(passe(sans, AUCUN_FILTRE));
  assert.ok(!passe(sans, filtres({ gammes: ["haut", "milieu", "leger"] })));
});

test("les filtres : un choix parmi plusieurs suffit, les trois filtres se cumulent", () => {
  const a = e("A", null, 1, 1, { creator: "Un", priceOutPerM: 20 });
  const b = e("B", null, 1, 1, { creator: "Deux", priceOutPerM: 1 });
  assert.deepEqual([a, b].map((x) => passe(x, filtres({ fournisseurs: ["Un", "Deux"] }))), [true, true]);
  assert.deepEqual([a, b].map((x) => passe(x, filtres({ fournisseurs: ["Un", "Deux"], gammes: ["leger"] }))), [false, true]);
  assert.deepEqual([a, b].map((x) => passe(x, filtres({ modeles: ["A"], gammes: ["leger"] }))), [false, false]);
});

test("les fournisseurs comptent leurs modèles, pas leurs efforts", () => {
  const l = [e("A", "low", 1, 1, { creator: "Un" }), e("A", "high", 2, 1, { creator: "Un" }), e("B", null, 1, 1, { creator: "Deux" }), e("C", null, 1, 1, { creator: "Deux" })];
  assert.deepEqual(fournisseurs(l), [{ nom: "Deux", n: 2 }, { nom: "Un", n: 1 }]);
});

test("un équivalent est à 2 points près, à l'effort le moins cher de la bande", () => {
  const ref = e("Ref", "medium", 59, 1.6);
  const l = [
    ref,
    e("Ref", "max", 65, 11),
    e("Bas", "low", 57, 3), e("Bas", "high", 61, 2), e("Bas", "max", 62, 0.1),
    e("Moins", "high", 58, 0.5),
    e("Faible", "max", 44, 1),
    e("Fort", "low", 70, 1),
    e("Trou", "low", 50, 1), e("Trou", "max", 66, 2),
    e("SansPrix", "max", 60, null),
  ];
  const lignes = equivalents(l, ref, AUCUN_FILTRE);
  // La référence, puis les équivalents du moins cher au plus cher (prix inconnu à la fin), puis les autres par note.
  assert.deepEqual(lignes.map((x) => x.modele), ["Ref", "Moins", "Bas", "SansPrix", "Fort", "Trou", "Faible"]);
  assert.equal(lignes[0]!.retenu, ref);
  assert.equal(lignes[2]!.retenu!.effort, "high", "62 est hors de la bande, 61 coûte moins que 57");
  assert.deepEqual(lignes.slice(4).map((x) => x.raison), ["déjà 70 au plus bas", "aucun effort à ce niveau", "au mieux 44"]);
});

test("la référence reste montrée hors filtre", () => {
  const ref = e("Ref", null, 59, 1, { creator: "Un" });
  const l = [ref, e("Autre", null, 59, 2, { creator: "Deux" }), e("Ecarte", null, 59, 3, { creator: "Un" })];
  assert.deepEqual(equivalents(l, ref, filtres({ fournisseurs: ["Deux"] })).map((x) => x.modele), ["Ref", "Autre"]);
});

test("l'écart de prix se dit, ou se tait quand un prix manque", () => {
  assert.deepEqual(([[3, 1], [1, 4], [1.1, 1], [20, 1], [1, 1]] as const).map(([a, b]) => ecartPrix(a, b)), ["3 fois le prix", "4 fois moins cher", "même prix", "20 fois le prix", "même prix"]);
  assert.deepEqual([ecartPrix(null, 1), ecartPrix(1, null), ecartPrix(1, 0)], [null, null, null]);
});

test("la référence de départ : le modèle et l'effort par défaut, sinon le plus doué, et c'est dit", () => {
  const l = [e("Claude Opus 5.6", "medium", 59, 1), e("Claude Opus 5.6", "max", 65, 9), e("Autre", "max", 70, 1, { provider: "opencode", goId: "opencode-go/autre" })];
  const opus = { id: "opus", name: "Opus 5.6" };
  assert.equal(depart(l, { service: "claude", modele: opus, effort: "medium" })!.entree.id, "Claude Opus 5.6/medium");
  assert.equal(depart(l, { service: "claude", modele: { id: "claude-opus-5-6", name: "claude-opus-5-6" }, effort: "max" })!.entree.id, "Claude Opus 5.6/max");
  assert.equal(depart(l, { service: "claude", modele: { id: "default", name: "Default (recommended)", description: "Opus 5.6 · le plus capable" }, effort: "medium" })!.entree.id, "Claude Opus 5.6/medium");
  assert.equal(depart(l, { service: "opencode", modele: { id: "opencode-go/autre", name: "x" }, effort: null })!.entree.model, "Autre");
  const sansEffort = depart(l, { service: "claude", modele: opus, effort: "low" })!;
  assert.equal(sansEffort.entree.effort, "max");
  assert.match(sansEffort.dit, /Effort par défaut sans note/);
  // « opus » seul ne dit pas quelle version : rien n'est deviné.
  const inconnu = depart(l, { service: "claude", modele: { id: "opus", name: "Opus" }, effort: "max" })!;
  assert.equal(inconnu.entree.model, "Autre");
  assert.match(inconnu.dit, /n'a pas de note/);
  assert.match(depart(l, null)!.dit, /pas encore vu/);
  assert.equal(depart([], null), null);
});

test("les efforts se disent comme sous la saisie, « non-reasoning » tout en bas", () => {
  assert.equal(rangEffort("nonreasoning"), rangEffort(null));
  assert.ok(rangEffort("nonreasoning") < rangEffort("low"));
  assert.ok(rangEffort("inconnu") < rangEffort("low"));
  assert.deepEqual([null, "nonreasoning", "low", "medium", "high", "xhigh", "max"].map(nomEffort), ["Sans réglage", "Sans réflexion", "Faible", "Moyen", "Élevé", "Extra", "Max"]);
  const luna = parModele([e("Luna", "max", 24, 1), e("Luna", "nonreasoning", 9, 1)])[0]![1];
  assert.deepEqual(luna.map((x) => x.aaIndex), [9, 24]);
});

test("un prix sous le centime se dit, il ne s'écrit pas « 0,00 $ »", () => {
  assert.deepEqual([0, 0.001, 0.0099, 0.01, 0.25].map((v) => dollars(v)), ["0 $", "moins de 0,01 $", "moins de 0,01 $", "0,01 $", "0,25 $"]);
  assert.equal(dollars(12, 0), "12 $");
});

test("les courbes : un point par effort, moins cher à droite, l'effort écrit tant qu'il y a peu de modèles", () => {
  const l = [e("A", "low", 40, 0.1), e("A", "high", 60, 1), e("B", "high", 70, 5)];
  const c = courbes(l, "cost", false)!;
  assert.deepEqual(c.modeles.map((m) => [m.nom, m.points.length]), [["B", 1], ["A", 2]]);
  const point = (nom: string, i: number) => c.modeles.find((m) => m.nom === nom)!.points[i]!;
  assert.ok(point("A", 0).x > point("A", 1).x && point("A", 1).x > point("B", 0).x);
  assert.ok(point("A", 0).y > point("A", 1).y);
  assert.equal(point("A", 0).effort?.texte, "Faible");
  assert.equal(courbes(l, "speed", false), null);
  const quatre = ["A", "B", "C", "D"].map((m, i) => e(m, "high", 40 + i * 8, i + 1));
  assert.ok(courbes(quatre, "cost", false)!.modeles.every((m) => m.points[0]!.effort));
  assert.ok(courbes(quatre, "cost", true)!.modeles.every((m) => m.points[0]!.effort === null), "au téléphone, trois modèles au plus");
  assert.deepEqual(courbes([...l, e("SansPrix", "low", 50, null)], "cost", false)!.sans, ["SansPrix"]);
});

test("les trois repères", () => {
  const l = [e("A", "low", 40, 0.1), e("A", "high", 60, 1), e("B", "high", 70, 5)];
  assert.equal(meilleurs(l).doue?.model, "B");
  assert.equal(meilleurs(l).rapide, null);
  assert.equal(meilleurs(l).econome?.effort, "low");
});
