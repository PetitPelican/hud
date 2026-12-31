import assert from "node:assert/strict";
import { test } from "node:test";
import { courbes, traverse, dollars, graduation, graduations, meilleurs, nomEffort, parModele, rangEffort } from "../src/lib/carte-modeles.ts";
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

test("les courbes : un point par effort, plus cher à droite, l'effort écrit tant qu'il y a peu de modèles", () => {
  const l = [e("A", "low", 40, 0.1), e("A", "high", 60, 1), e("B", "high", 70, 5)];
  const c = courbes(l, "cost", 918, l)!;
  assert.deepEqual(c.modeles.map((m) => [m.nom, m.points.length]), [["B", 1], ["A", 2]]);
  const point = (nom: string, i: number) => c.modeles.find((m) => m.nom === nom)!.points[i]!;
  assert.ok(point("A", 0).x < point("A", 1).x && point("A", 1).x < point("B", 0).x);
  assert.ok(point("A", 0).y > point("A", 1).y);
  assert.equal(point("A", 0).effort?.texte, "Faible");
  assert.equal(courbes(l, "speed", 918, l), null);
  for (const w of [340, 646, 918]) assert.equal(courbes(l, "cost", w, l)!.W, w, "dessinée à la largeur de sa place, ses textes ne rétrécissent pas");
  const quatre = ["A", "B", "C", "D"].map((m, i) => e(m, "high", 40 + i * 8, i + 1));
  assert.ok(courbes(quatre, "cost", 918, quatre)!.modeles.every((m) => m.points[0]!.effort));
  assert.ok(courbes(quatre, "cost", 340, quatre)!.modeles.every((m) => m.points[0]!.effort === null), "au téléphone, trois modèles au plus");
  assert.deepEqual(courbes([...l, e("SansPrix", "low", 50, null)], "cost", 918, l)!.sans, ["SansPrix"]);
});

test("la valeur monte vers la droite sur les trois axes", () => {
  const l = [e("A", null, 40, 0.1, { priceOutPerM: 1, speedTps: 20 }), e("B", null, 60, 5, { priceOutPerM: 40, speedTps: 300 })];
  for (const axe of ["cost", "speed", "price"] as const) {
    const c = courbes(l, axe, 918, l)!;
    const x = (nom: string) => c.modeles.find((m) => m.nom === nom)!.points[0]!.x;
    assert.ok(x("A") < x("B"), axe);
    assert.ok(c.reperes.length > 1 && c.reperes.every((r, i) => !i || (r.v > c.reperes[i - 1]!.v && r.x > c.reperes[i - 1]!.x)), axe);
  }
});

test("un nom n'est jamais séparé de son point par la courbe d'un autre", () => {
  assert.ok(traverse([0, 0, 10, 10], [4, 4, 2, 2]));
  assert.ok(!traverse([0, 0, 10, 10], [6, 0, 3, 3]));
  assert.ok(!traverse([0, 0, 0, 10], [1, 0, 3, 3]));
  // Un modèle d'un seul point pris entre deux colonnes serrées, puis le même au large.
  const colonne = (nom: string, prix: number) => [20, 40, 60].map((q, i) => e(nom, ["low", "medium", "high"][i]!, q, prix));
  const serre = [...colonne("Gauche voisin", 1), ...colonne("Droite voisin", 1.3), e("Le nom du milieu", "low", 41, 1.14), e("Pas cher", "low", 10, 0.01), e("Cher", "low", 70, 100)];
  const large = [...colonne("Gauche voisin", 0.01), ...colonne("Droite voisin", 100), e("Le nom du milieu", "low", 41, 1)];
  for (const w of [340, 646, 918]) {
    assert.ok(courbes(serre, "cost", w, serre)!.muets.includes("Le nom du milieu"), `serré, ${w} px : dit dessous`);
    assert.ok(!courbes(large, "cost", w, large)!.muets.includes("Le nom du milieu"), `au large, ${w} px`);
  }
  // Le nom posé n'est jamais plus près du point d'un autre que du sien.
  const proches = [e("Long nom à gauche", "low", 50, 1), e("Long nom à droite", "low", 50, 1.5), e("Pas cher", "low", 10, 0.01), e("Cher", "low", 70, 100)];
  for (const w of [340, 646, 918]) {
    const { modeles } = courbes(proches, "cost", w, proches)!;
    for (const m of modeles.filter((m) => m.etiquette)) {
      const [x, y, l] = [m.etiquette!.x, m.etiquette!.y - 11, m.nom.length * 6.7];
      const loin = (p: { x: number; y: number }) => Math.hypot(p.x - Math.max(x, Math.min(x + l, p.x)), p.y - Math.max(y, Math.min(y + 14, p.y)));
      const autres = modeles.filter((a) => a !== m).flatMap((a) => a.points);
      assert.ok(Math.min(...m.points.map(loin)) <= Math.min(...autres.map(loin)), `${m.nom}, ${w} px`);
    }
  }
  for (const w of [340, 646, 918])
    for (const m of courbes(serre, "cost", w, serre)!.modeles.filter((m) => m.etiquette)) {
      const b = [m.etiquette!.x, m.etiquette!.y - 11, m.nom.length * 6.7, 14] as const;
      for (const autre of courbes(serre, "cost", w, serre)!.modeles.filter((a) => a.nom !== m.nom))
        autre.points.slice(1).forEach((p, i) => assert.ok(!traverse([autre.points[i]!.x, autre.points[i]!.y, p.x, p.y], b), `${m.nom} sur ${autre.nom}, ${w} px`));
    }
});

test("un nom d'effort ne se pose sur aucun trait, ni d'un modèle ni des meilleurs", () => {
  // Sept modèles aux courbes serrées qui se croisent : de quoi mettre les places habituelles sur un trait.
  const l = Array.from({ length: 7 }, (_, m) =>
    ["low", "medium", "high", "max"].map((effort, i) => {
      const prix = (0.2 + m * 0.13) * (1 + i * (0.5 + (m % 3) * 0.6));
      return e(`M${m}`, effort, 22 + ((m * 11) % 23) + i * (4 + (m % 4) * 2), prix, { priceOutPerM: prix * 7, speedTps: 40 + m * 9 + i * (3 + (m % 2) * 20) });
    }),
  ).flat();
  for (const axe of ["cost", "speed", "price"] as const)
    for (const w of [646, 918]) {
      const c = courbes(l, axe, w, l)!;
      const segments = [...c.modeles.map((m) => m.points), c.front].flatMap((p) => p.slice(1).map((b, i) => [p[i]!.x, p[i]!.y, b.x, b.y] as const));
      const poses = c.modeles.flatMap((m) => m.points).filter((p) => p.effort);
      assert.ok(poses.length >= 14, `${axe}, ${w} px : la moitié au moins reste écrite, ${poses.length}`);
      for (const p of poses)
        assert.ok(!segments.some((s) => traverse(s, [p.effort!.x, p.effort!.y - 11, p.effort!.texte.length * 6.2, 14])), `${p.e.id} sur un trait, ${axe}, ${w} px`);
    }
});

test("les graduations : 1, 2, 5 en prix, les puissances de dix d'abord ; pas rond en vitesse", () => {
  const log = (v: number) => Math.log10(v) * 200;
  assert.deepEqual(graduations(0.08, 30, true, log, 48, 8), [0.1, 0.2, 0.5, 1, 2, 5, 10, 20]);
  // Serré, les 5 passent avant les 2 ; plus serré, il ne reste que les puissances de dix.
  assert.deepEqual(graduations(0.08, 30, true, (v) => log(v) / 2, 58, 8), [0.1, 1, 10]);
  assert.deepEqual(graduations(0.08, 30, true, (v) => log(v) * 0.4, 48, 8), [0.1, 1, 10]);
  // Une vue trop serrée pour deux d'entre eux se gradue au pas rond.
  assert.deepEqual(graduations(1.1, 1.7, true, (v) => log(v) * 5, 48, 4), [1.2, 1.4, 1.6]);
  assert.deepEqual(graduations(12, 290, false, (v) => v * 3, 58, 8), [50, 100, 150, 200, 250]);
  assert.deepEqual(graduations(95, 130, false, (v) => v * 20, 58, 8), [100, 110, 120, 130]);
  assert.deepEqual(graduations(0, 4000, false, (v) => v / 4, 58, 4), [0, 1000, 2000, 3000, 4000]);
  assert.deepEqual([10, 1, 0.5, 0.02, 0.002].map((v) => graduation(v, "cost")), ["10 $", "1 $", "0,50 $", "0,02 $", "0,002 $"]);
  assert.equal(graduation(150, "speed"), "150");
});

test("le meilleur coin : en haut, à gauche en prix, à droite en vitesse, et un filtre ne le déplace pas", () => {
  const l = [e("A", null, 20, 0.1, { speedTps: 20 }), e("B", null, 40, 1, { speedTps: 100 }), e("C", null, 60, 10, { speedTps: 300 })];
  const prix = courbes(l, "cost", 918, l)!;
  assert.deepEqual([prix.coin!.x, prix.coin!.y], [prix.gauche, prix.haut]);
  assert.ok(Math.abs(prix.coin!.x + prix.coin!.width - prix.modeles.find((m) => m.nom === "B")!.points[0]!.x) < 1e-6);
  assert.ok(Math.abs(prix.coin!.y + prix.coin!.height - prix.Y(40)) < 1e-6);
  const rapide = courbes(l, "speed", 918, l)!;
  assert.ok(Math.abs(rapide.coin!.x + rapide.coin!.width - rapide.droite) < 1e-6 && rapide.coin!.x > rapide.gauche);
  // Filtré : le milieu reste celui de tous les modèles, ici 40 de qualité et 1 $.
  const filtre = courbes(l.slice(0, 2), "cost", 918, l)!;
  assert.ok(Math.abs(filtre.coin!.y + filtre.coin!.height - filtre.Y(40)) < 1e-6);
  assert.ok(Math.abs(filtre.coin!.x + filtre.coin!.width - filtre.modeles.find((m) => m.nom === "B")!.points[0]!.x) < 1e-6);
  // Hors champ : rien que des modèles sous le milieu, pas de zone.
  assert.equal(courbes(l.slice(0, 1), "cost", 918, l)!.coin, null);
});

test("les meilleurs : aucun autre point montré n'est à la fois plus doué et moins cher, dès trois modèles", () => {
  const l = [
    e("A", "low", 40, 0.1, { speedTps: 300 }),
    e("A", "high", 45, 3, { speedTps: 20 }),
    e("B", null, 50, 1, { speedTps: 100 }),
    e("C", null, 70, 5, { speedTps: 50 }),
    e("D", null, 48, 2, { speedTps: 40 }),
  ];
  const noms = (axe: "cost" | "speed", montres = l) => courbes(montres, axe, 918, l)!.front.map((p) => p.e.id);
  assert.deepEqual(noms("cost"), ["A/low", "B/null", "C/null"]);
  assert.deepEqual(noms("speed"), ["A/low", "B/null", "C/null"]);
  assert.deepEqual(noms("cost", l.filter((x) => x.model !== "B")), ["A/low", "D/null", "C/null"]);
  assert.deepEqual(noms("cost", l.filter((x) => x.model === "A" || x.model === "B")), []);
});

test("les trois repères", () => {
  const l = [e("A", "low", 40, 0.1), e("A", "high", 60, 1), e("B", "high", 70, 5)];
  assert.equal(meilleurs(l).doue?.model, "B");
  assert.equal(meilleurs(l).rapide, null);
  assert.equal(meilleurs(l).econome?.effort, "low");
});

test("le modèle par défaut a une version plus récente : la référence est la dernière, au même effort si elle l'a", () => {
  const l = [e("Claude Opus 5.6", "medium", 59, 1), e("Claude Opus 5.6", "max", 65, 9), e("Autre", "max", 70, 1, { provider: "opencode", goId: "opencode-go/autre-2" })];
  const dit = "Le modèle par défaut (Opus 5.5) a une version plus récente : la référence est Opus 5.6.";
  const d = (modele: object, effort: string | null) => { const x = depart(l, { service: "claude", modele: modele as never, effort })!; return [x.entree.id, x.dit]; };
  assert.deepEqual(d({ id: "claude-opus-5-5", name: "Opus 5.5" }, "medium"), ["Claude Opus 5.6/medium", dit]);
  assert.deepEqual(d({ id: "default", name: "Default (recommended)", description: "Opus 5.5 · le plus capable" }, "low"), ["Claude Opus 5.6/max", dit]);
  // Une version plus neuve que celle notée : on ne la dit pas dépassée.
  assert.match(d({ id: "claude-opus-5-7", name: "Opus 5.7" }, "max")[1]!, /n'a pas de note/);
});
