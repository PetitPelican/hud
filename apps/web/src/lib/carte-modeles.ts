// La géométrie de la carte des modèles et ses trois repères. Logique pure, testée telle quelle.
import type { BenchmarkEntry } from "./store.ts";

export type AxeCarte = "cost" | "speed" | "price";

const EFFORTS = ["none", "minimal", "low", "medium", "high", "xhigh", "max"];
export const rangEffort = (e: string | null): number => {
  const i = EFFORTS.indexOf(e ?? "none");
  return i < 0 ? EFFORTS.length : i;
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

type Point = { id: string; x: number; y: number; v: number; qualite: number; effort: string | null };
type Boite = readonly [number, number, number, number];
export type ModeleCarte = { nom: string; service: BenchmarkEntry["provider"]; pale: boolean; points: Point[]; etiquette: { x: number; y: number; ancre: "start" | "end" | "middle" } | null };

export function carteModeles(entries: BenchmarkEntry[], axe: AxeCarte, choisis: string[], taille: { largeur: number; hauteur: number }) {
  const { largeur: W, hauteur: H } = taille;
  const gauche = 36;
  const droite = W - (W < 500 ? 14 : 30);
  const haut = 16;
  const bas = H - 46;
  const valeur = VALEUR[axe];
  const mesurees = entries.filter((e) => e.aaIndex !== null && valeur(e) !== null && (!LOG[axe] || valeur(e)! > 0));
  if (!mesurees.length) return null;
  const f = (v: number) => (LOG[axe] ? Math.log(v) : v);
  const xs = mesurees.map((e) => f(valeur(e)!));
  const marge = (Math.max(...xs) - Math.min(...xs) || 1) * 0.09;
  const x0 = Math.min(...xs) - marge;
  const x1 = Math.max(...xs) + marge * 1.3;
  const ys = mesurees.map((e) => e.aaIndex!);
  const y0 = Math.floor((Math.min(...ys) - 3) / 10) * 10;
  const y1 = Math.ceil((Math.max(...ys) + 3) / 10) * 10;
  // Un prix bas est à droite, une grande vitesse aussi.
  const place = (t: number) => (axe === "speed" ? t : 1 - t);
  const X = (v: number) => gauche + place((f(v) - x0) / (x1 - x0)) * (droite - gauche);
  const Y = (v: number) => haut + (1 - (v - y0) / (y1 - y0)) * (bas - haut);

  const par = new Map<string, BenchmarkEntry[]>();
  for (const e of mesurees) par.set(e.model, [...(par.get(e.model) ?? []), e]);
  const modeles: ModeleCarte[] = [...par].map(([nom, l]) => {
    const tous = [...l].sort((a, b) => rangEffort(a.effort) - rangEffort(b.effort));
    const pris = choisis.includes(nom);
    return {
      nom,
      service: tous[0]!.provider,
      pale: choisis.length > 0 && !pris,
      points: (pris ? tous : tous.slice(-1)).map((e) => ({ id: e.id, x: X(valeur(e)!), y: Y(e.aaIndex!), v: valeur(e)!, qualite: e.aaIndex!, effort: e.effort })),
      etiquette: null,
    };
  });
  // Les noms se posent sans recouvrir ni un point ni un autre nom ; les modèles choisis en dernier, au-dessus.
  modeles.sort((a, b) => Number(choisis.includes(a.nom)) - Number(choisis.includes(b.nom)));
  const points: Boite[] = modeles.flatMap((m) => m.points.map((p): Boite => [p.x - 9, p.y - 9, 18, 18]));
  const posees: Boite[] = [];
  const chevauche = (a: Boite, b: Boite) => a[0] < b[0] + b[2] && b[0] < a[0] + a[2] && a[1] < b[1] + b[3] && b[1] < a[1] + a[3];
  for (const m of [...modeles].reverse()) {
    if (m.pale) continue;
    const { x, y } = m.points.at(-1)!;
    const w = m.nom.length * 6.7;
    const essais = [
      { b: [x + 14, y - 7, w, 14] as Boite, t: { x: x + 14, y: y + 4, ancre: "start" as const } },
      { b: [x - 14 - w, y - 7, w, 14] as Boite, t: { x: x - 14, y: y + 4, ancre: "end" as const } },
      { b: [x - w / 2, y - 27, w, 14] as Boite, t: { x, y: y - 15, ancre: "middle" as const } },
      { b: [x - w / 2, y + 13, w, 14] as Boite, t: { x, y: y + 25, ancre: "middle" as const } },
    ];
    const libre = essais.find((e) => e.b[0] >= gauche && e.b[0] + w <= W && ![...posees, ...points].some((o) => chevauche(e.b, o)));
    // Faute de place, le nom ne se pose pas : le point le dit au survol, et la légende en dessous.
    if (libre) {
      m.etiquette = libre.t;
      posees.push(libre.b);
    } else if (choisis.includes(m.nom)) m.etiquette = essais[2]!.t;
  }
  const lignes = Array.from({ length: (y1 - y0) / 10 + 1 }, (_, i) => y0 + i * 10).map((v) => ({ v, y: Y(v) }));
  const reperes = Array.from({ length: 4 }, (_, i) => {
    const t = x0 + ((x1 - x0) * (i + 0.5)) / 4;
    const v = LOG[axe] ? Math.exp(t) : t;
    return { v, x: X(v) };
  });
  const sans = [...new Set(entries.map((e) => e.model))].filter((m) => !par.has(m));
  return { gauche, droite, bas, modeles, lignes, reperes, sans };
}
