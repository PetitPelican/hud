// La géométrie des courbes d'effort, les trois repères, et les mots des efforts et des prix. Logique pure, testée telle quelle.
import { effortName } from "./reglages.ts";
import type { BenchmarkEntry } from "./store.ts";

export type AxeCarte = "cost" | "speed" | "price";

const EFFORTS = ["none", "minimal", "low", "medium", "high", "xhigh", "max"];
/** « Non-reasoning » chez la source, ou aucun effort dit : c'est le même, sans effort. */
export const cleEffort = (e: string | null): string => (e === null || e === "nonreasoning" ? "none" : e);
/** Un effort inconnu passe en dernier : il ne doit jamais se faire prendre pour le plus haut. */
export const rangEffort = (e: string | null): number => EFFORTS.indexOf(cleEffort(e));
/** Les mots de la saisie ; ce que la source ne règle pas se dit. */
export const nomEffort = (e: string | null): string =>
  e === "nonreasoning" ? "Sans réflexion" : e === null || e === "none" ? "Sans réglage" : effortName({ id: e, name: e });

/** Un prix en dollars ; sous un centime, il se dit au lieu de s'écrire « 0,00 $ ». */
export const dollars = (v: number, decimales = 2): string => (v === 0 ? "0 $" : v > 0 && v < 0.01 ? "moins de 0,01 $" : `${v.toFixed(decimales).replace(".", ",")} $`);
/** La note de qualité, à une décimale seulement quand elle en a. */
export const note = (v: number): string => v.toFixed(v % 1 ? 1 : 0).replace(".", ",");

export const AXES: Record<AxeCarte, { label: string; droite: string; fmt: (v: number) => string }> = {
  cost: { label: "Prix par tâche", droite: "Moins cher", fmt: (v) => dollars(v) },
  speed: { label: "Vitesse", droite: "Plus rapide", fmt: (v) => `${Math.round(v)} tok/s` },
  price: { label: "Tarif", droite: "Moins cher", fmt: (v) => dollars(v, v < 1 ? 2 : 0) },
};

const VALEUR: Record<AxeCarte, (e: BenchmarkEntry) => number | null> = { cost: (e) => e.costPerTaskUsd, speed: (e) => e.speedTps, price: (e) => e.priceOutPerM };
/** Les prix s'étalent sur plusieurs ordres de grandeur : échelle log. */
const LOG: Record<AxeCarte, boolean> = { cost: true, speed: false, price: true };

const extreme = (l: BenchmarkEntry[], v: (e: BenchmarkEntry) => number | null, sens: 1 | -1): BenchmarkEntry | null =>
  l.reduce<BenchmarkEntry | null>((m, e) => (v(e) !== null && (m === null || sens * (v(e)! - v(m)!) > 0) ? e : m), null);

/** Le plus doué, le plus rapide, le moins cher ; `null` quand personne n'a la mesure. */
export function meilleurs(entries: BenchmarkEntry[]) {
  return { doue: extreme(entries, (e) => e.aaIndex, 1), rapide: extreme(entries, (e) => e.speedTps, 1), econome: extreme(entries, (e) => e.costPerTaskUsd, -1) };
}

/** Les efforts d'un modèle, du plus faible au plus fort. */
export const parEffort = (a: BenchmarkEntry, b: BenchmarkEntry): number => rangEffort(a.effort) - rangEffort(b.effort) || (a.aaIndex ?? 0) - (b.aaIndex ?? 0);

/** Les modèles, du plus doué au moins doué (à son meilleur effort), chacun avec ses efforts. */
export function parModele(entries: BenchmarkEntry[]): [string, BenchmarkEntry[]][] {
  const par = new Map<string, BenchmarkEntry[]>();
  for (const e of entries) if (e.aaIndex !== null) par.set(e.model, [...(par.get(e.model) ?? []), e]);
  const haut = (l: BenchmarkEntry[]) => Math.max(...l.map((e) => e.aaIndex!));
  return [...par].map(([m, l]): [string, BenchmarkEntry[]] => [m, l.sort(parEffort)]).sort((a, b) => haut(b[1]) - haut(a[1]) || a[0].localeCompare(b[0]));
}

type Boite = readonly [number, number, number, number];
type Pose = { x: number; y: number };
export type PointCourbe = { e: BenchmarkEntry; x: number; y: number; effort: (Pose & { texte: string }) | null };
export type Courbe = { nom: string; service: BenchmarkEntry["provider"]; points: PointCourbe[]; etiquette: Pose | null };

/** Jusqu'à ce nombre de modèles, l'effort s'écrit à chaque point : en large, puis au téléphone. */
export const PEU = { large: 7, etroit: 3 } as const;

/** Les courbes d'effort des modèles montrés ; `null` quand aucun n'a la mesure. */
export function courbes(entries: BenchmarkEntry[], axe: AxeCarte, etroit: boolean) {
  const W = etroit ? 340 : 918;
  const H = etroit ? 430 : 520;
  const gauche = 30;
  const droite = W - 14;
  const haut = 14;
  const bas = H - 46;
  const valeur = VALEUR[axe];
  const log = LOG[axe];
  const mesurees = entries.filter((e) => e.aaIndex !== null && (valeur(e) ?? 0) > 0);
  const vus = new Set(mesurees.map((e) => e.model));
  const sans = [...new Set(entries.map((e) => e.model))].filter((m) => !vus.has(m));
  if (!mesurees.length) return null;
  const f = (v: number) => (log ? Math.log(v) : v);
  const xs = mesurees.map((e) => f(valeur(e)!));
  const marge = (Math.max(...xs) - Math.min(...xs) || 1) * 0.07;
  const x0 = Math.min(...xs) - marge;
  const x1 = Math.max(...xs) + marge * 1.6;
  const ys = mesurees.map((e) => e.aaIndex!);
  const y0 = Math.floor((Math.min(...ys) - 2) / 10) * 10;
  const y1 = Math.ceil((Math.max(...ys) + 2) / 10) * 10;
  // Un prix bas est à droite, une grande vitesse aussi.
  const X = (v: number) => {
    const t = (f(v) - x0) / (x1 - x0);
    return gauche + (log ? 1 - t : t) * (droite - gauche);
  };
  const Y = (v: number) => haut + (1 - (v - y0) / (y1 - y0)) * (bas - haut);

  const modeles: Courbe[] = parModele(mesurees).map(([nom, l]) => ({
    nom,
    service: l[0]!.provider,
    points: l.map((e) => ({ e, x: X(valeur(e)!), y: Y(e.aaIndex!), effort: null })),
    etiquette: null,
  }));
  // Les noms puis les efforts se posent sans recouvrir ni un point ni un autre texte.
  const prises: Boite[] = modeles.flatMap((m) => m.points.map((p): Boite => [p.x - 7, p.y - 7, 14, 14]));
  const poser = (w: number, essais: [number, number][]): Pose | null => {
    const libre = essais.find(([x, y]) => x >= gauche && x + w <= W && y > 0 && !prises.some((b) => x < b[0] + b[2] && b[0] < x + w && y < b[1] + b[3] && b[1] < y + 14));
    if (!libre) return null;
    prises.push([libre[0], libre[1], w, 14]);
    return { x: libre[0], y: libre[1] + 11 };
  };
  const muets: string[] = [];
  for (const m of modeles) {
    const h = m.points.reduce((a, b) => (b.e.aaIndex! >= a.e.aaIndex! ? b : a));
    const w = m.nom.length * 6.7;
    m.etiquette = poser(w, [
      [h.x - w / 2, h.y - 26], [h.x + 11, h.y - 7], [h.x - w - 11, h.y - 7], [h.x + 8, h.y - 22], [h.x - w - 6, h.y - 22], [h.x - w / 2, h.y + 11],
      ...m.points.flatMap((p): [number, number][] => [[p.x + 10, p.y - 16], [p.x + 11, p.y - 7], [p.x - w - 10, p.y + 4], [p.x - w - 11, p.y - 7], [p.x - w / 2, p.y - 24], [p.x - w / 2, p.y + 10]]),
    ]);
    if (!m.etiquette) muets.push(m.nom);
  }
  if (modeles.length <= (etroit ? PEU.etroit : PEU.large))
    for (const m of modeles)
      for (const p of m.points) {
        if (p.e.effort === null) continue;
        const texte = nomEffort(p.e.effort);
        const w = texte.length * 6.2;
        const pose = poser(w, [[p.x + 7, p.y - 18], [p.x - w - 7, p.y + 5], [p.x - w / 2, p.y + 10], [p.x - w / 2, p.y - 24], [p.x + 9, p.y + 3]]);
        p.effort = pose && { ...pose, texte };
      }
  const lignes = Array.from({ length: (y1 - y0) / 10 + 1 }, (_, i) => y0 + i * 10).map((v) => ({ v, y: Y(v) }));
  const n = log && etroit ? 3 : 4;
  // Une échelle de prix se lit en valeurs rondes : 10 $, 1 $, 0,10 $. Moins de deux dans la vue : à parts égales.
  const ronds = log ? Array.from({ length: 9 }, (_, i) => 10 ** (4 - i)).filter((v) => Math.log(v) >= x0 && Math.log(v) <= x1) : [];
  const valeurs = ronds.length > 1 ? ronds : Array.from({ length: n }, (_, i) => x0 + ((x1 - x0) * (i + 0.5)) / n).map((t) => (log ? Math.exp(t) : t));
  const reperes = valeurs.map((v) => ({ v, x: X(v) }));
  return { W, H, gauche, droite, bas, Y, modeles, lignes, reperes, sans, muets };
}
