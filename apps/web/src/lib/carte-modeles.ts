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

/** `titre` sous l'axe ; `coin` et `chaque` finissent les mots de la légende. */
export const AXES: Record<AxeCarte, { label: string; titre: string; coin: string; chaque: string; fmt: (v: number) => string }> = {
  cost: { label: "Prix par tâche", titre: "Prix par tâche (échelle logarithmique)", coin: "doué et pas cher", chaque: "à chaque prix", fmt: (v) => dollars(v) },
  speed: { label: "Vitesse", titre: "Vitesse (tokens par seconde)", coin: "doué et rapide", chaque: "à chaque vitesse", fmt: (v) => `${Math.round(v)} tok/s` },
  price: { label: "Tarif", titre: "Tarif du million de tokens en sortie (échelle logarithmique)", coin: "doué et pas cher", chaque: "à chaque tarif", fmt: (v) => dollars(v, v < 1 ? 2 : 0) },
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

// ── Les graduations ──────────────────────────────────────────────────────────

/** Le plus petit pas rond (1 ; 2 ; 2,5 ; 5, à une puissance de dix près) au moins égal à `min`. */
function pasRond(min: number): number {
  const dix = 10 ** Math.floor(Math.log10(min));
  return [1, 2, 2.5, 5, 10].map((m) => m * dix).find((p) => p >= min * (1 - 1e-9))!;
}
/** Les multiples d'un pas rond entre `a` et `b` : `n` intervalles au plus, par dix au moins dès que la place est là. */
function auPas(a: number, b: number, n: number): number[] {
  const pas = pasRond(Math.max((b - a) / n, Math.min(10, (b - a) / 3)));
  const k0 = Math.ceil(a / pas);
  return Array.from({ length: Math.floor(b / pas) - k0 + 1 }, (_, i) => Number(((k0 + i) * pas).toPrecision(12)));
}
/** 1, 2, 5 par décade entre `a` et `b` : les puissances de dix d'abord, puis les 5, puis les 2. */
function parDecade(a: number, b: number): number[] {
  const k0 = Math.floor(Math.log10(a));
  const decades = Array.from({ length: Math.ceil(Math.log10(b)) - k0 + 1 }, (_, i) => k0 + i);
  return [1, 5, 2].flatMap((m) => decades.map((k) => Number(`${m}e${k}`))).filter((v) => v >= a && v <= b);
}

/**
 * Les valeurs rondes à écrire sous l'axe, entre `a` et `b`, à `ecart` pixels au moins l'une de l'autre.
 * Un prix se lit par décade ; dans une vue trop serrée pour en montrer deux, au pas rond comme la vitesse.
 */
export function graduations(a: number, b: number, log: boolean, x: (v: number) => number, ecart: number, n: number): number[] {
  const espacer = (l: number[]) => l.reduce<number[]>((o, v) => (o.every((w) => Math.abs(x(v) - x(w)) >= ecart) ? [...o, v] : o), []);
  const decades = log ? espacer(parDecade(a, b)) : [];
  return (decades.length > 1 ? decades : espacer(auPas(a, b, n))).sort((u, v) => u - v);
}

/** Une graduation s'écrit court : « 10 $ », « 0,50 $ », « 0,002 $ », et sans unité pour la vitesse. */
export function graduation(v: number, axe: AxeCarte): string {
  const court = String(v);
  if (axe === "speed") return court.replace(".", ",");
  const decimales = court.split(".")[1]?.length ?? 0;
  return `${(decimales ? v.toFixed(Math.max(2, decimales)) : court).replace(".", ",")} $`;
}

type Boite = readonly [number, number, number, number];
type Pose = { x: number; y: number };
export type PointCourbe = { e: BenchmarkEntry; x: number; y: number; effort: (Pose & { texte: string }) | null };
export type Courbe = { nom: string; service: BenchmarkEntry["provider"]; points: PointCourbe[]; etiquette: Pose | null };

type Segment = readonly [number, number, number, number];

/** Le trait [x1, y1, x2, y2] passe-t-il par ce rectangle ? */
export function traverse([x1, y1, x2, y2]: Segment, [x, y, w, h]: Boite): boolean {
  let debut = 0;
  let fin = 1;
  for (const [d, avant, apres] of [[x2 - x1, x - x1, x + w - x1], [y2 - y1, y - y1, y + h - y1]] as const) {
    if (d === 0) {
      if (avant > 0 || apres < 0) return false;
      continue;
    }
    debut = Math.max(debut, Math.min(avant / d, apres / d));
    fin = Math.min(fin, Math.max(avant / d, apres / d));
  }
  return debut <= fin;
}

/** Jusqu'à ce nombre de modèles, l'effort s'écrit à chaque point : en large, puis au téléphone. */
export const PEU = { large: 7, etroit: 3 } as const;

/** Les courbes d'effort des modèles montrés ; `null` quand aucun n'a la mesure. */
export function courbes(
  /** Les entrées montrées. */
  entries: BenchmarkEntry[],
  axe: AxeCarte,
  /** La place réelle, en pixels : dessinée à sa taille, la carte garde ses textes lisibles partout. */
  largeur: number,
  /** Toutes les entrées, filtres ou pas : le meilleur coin se mesure sur elles. */
  toutes: BenchmarkEntry[],
) {
  const etroit = largeur < 560;
  const W = Math.max(280, Math.round(largeur));
  const H = etroit ? 430 : 520;
  const gauche = 30;
  const droite = W - 14;
  const haut = 30;
  const bas = H - 46;
  const valeur = VALEUR[axe];
  const log = LOG[axe];
  const mesure = (e: BenchmarkEntry) => e.aaIndex !== null && (valeur(e) ?? 0) > 0;
  const mesurees = entries.filter(mesure);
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
  // La valeur monte vers la droite, prix compris.
  const X = (v: number) => gauche + ((f(v) - x0) / (x1 - x0)) * (droite - gauche);
  const Y = (v: number) => haut + (1 - (v - y0) / (y1 - y0)) * (bas - haut);

  const modeles: Courbe[] = parModele(mesurees).map(([nom, l]) => ({
    nom,
    service: l[0]!.provider,
    points: l.map((e) => ({ e, x: X(valeur(e)!), y: Y(e.aaIndex!), effort: null })),
    etiquette: null,
  }));
  // Les noms puis les efforts se posent sans recouvrir ni le titre de la qualité, ni un point, ni un autre texte.
  const prises: Boite[] = [[gauche - 22, 3, 48, 14], ...modeles.flatMap((m) => m.points.map((p): Boite => [p.x - 7, p.y - 7, 14, 14]))];
  const poser = (w: number, essais: (readonly [number, number])[], bon: (b: Boite) => boolean = () => true): Pose | null => {
    const libre = essais.find(([x, y]) => x >= gauche && x + w <= W && y > 0 && bon([x, y, w, 14]) && !prises.some((b) => x < b[0] + b[2] && b[0] < x + w && y < b[1] + b[3] && b[1] < y + 14));
    if (!libre) return null;
    prises.push([libre[0], libre[1], w, 14]);
    return { x: libre[0], y: libre[1] + 11 };
  };
  const muets: string[] = [];
  const traits = modeles.map((m) => m.points.slice(1).map((p, i): Segment => [m.points[i]!.x, m.points[i]!.y, p.x, p.y]));
  const entre = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
  for (const [i, m] of modeles.entries()) {
    const autres = traits.flatMap((t, j) => (j === i ? [] : t));
    // Un nom se lit avec le point le plus proche : il est du modèle, et la courbe d'un autre ne passe ni sur le nom, ni entre les deux.
    const etrangers = modeles.flatMap((x, j) => (j === i ? [] : x.points));
    const loin = (b: Boite) => (p: { x: number; y: number }) => Math.hypot(p.x - entre(p.x, b[0], b[0] + b[2]), p.y - entre(p.y, b[1], b[1] + b[3]));
    const sien = (b: Boite) => {
      if (autres.some((t) => traverse(t, b))) return false;
      const d = loin(b);
      const voisin = Math.min(...etrangers.map(d));
      return m.points.some((p) => {
        const x = entre(p.x, b[0], b[0] + b[2]);
        const y = entre(p.y, b[1], b[1] + b[3]);
        if (d(p) > 26 || d(p) > voisin) return false;
        const lien: Boite = [Math.min(p.x, x), Math.min(p.y, y), Math.abs(p.x - x), Math.abs(p.y - y)];
        return !autres.some((t) => traverse(t, lien));
      });
    };
    const h = m.points.reduce((a, b) => (b.e.aaIndex! >= a.e.aaIndex! ? b : a));
    const w = m.nom.length * 6.7;
    m.etiquette = poser(w, [
      [h.x - w / 2, h.y - 26], [h.x + 11, h.y - 7], [h.x - w - 11, h.y - 7], [h.x + 8, h.y - 22], [h.x - w - 6, h.y - 22], [h.x - w / 2, h.y + 11],
      ...m.points.flatMap((p): [number, number][] => [[p.x + 10, p.y - 16], [p.x + 11, p.y - 7], [p.x - w - 10, p.y + 4], [p.x - w - 11, p.y - 7], [p.x - w / 2, p.y - 24], [p.x - w / 2, p.y + 10]]),
    ], sien);
    if (!m.etiquette) muets.push(m.nom);
  }
  // Les meilleurs : du moins cher (ou du plus rapide) au plus doué, chaque point qui monte plus haut que les précédents.
  let sommet = -Infinity;
  const front =
    modeles.length < 3
      ? []
      : [...mesurees]
          .sort((a, b) => (log ? valeur(a)! - valeur(b)! : valeur(b)! - valeur(a)!) || b.aaIndex! - a.aaIndex!)
          .filter((e) => {
            if (e.aaIndex! <= sommet) return false;
            sommet = e.aaIndex!;
            return true;
          })
          .map((e) => ({ e, x: X(valeur(e)!), y: Y(e.aaIndex!) }));
  // Un seul point ne fait pas un pointillé.
  if (front.length === 1) front.length = 0;
  // Un nom d'effort ne se pose sur aucun trait (épaisseur comprise), pointillé des meilleurs inclus.
  const tous = [...traits.flat(), ...front.slice(1).map((p, i): Segment => [front[i]!.x, front[i]!.y, p.x, p.y])];
  const points = modeles.flatMap((m) => m.points);
  const ecart = (p: Pose, [x, y, w, h]: Boite) => Math.hypot(p.x - entre(p.x, x, x + w), p.y - entre(p.y, y, y + h));
  if (modeles.length <= (etroit ? PEU.etroit : PEU.large))
    for (const m of modeles)
      for (const p of m.points) {
        if (p.e.effort === null) continue;
        const texte = nomEffort(p.e.effort);
        const w = texte.length * 6.2;
        // Les courbes montent : au-dessus à gauche ou en dessous à droite d'abord, pour ne pas croiser le trait.
        const hors = ([x, y, l, h]: Boite) => !tous.some((t) => traverse(t, [x - 1, y - 1, l + 2, h + 2]));
        const pose =
          poser(w, [[p.x - w - 5, p.y - 20], [p.x + 6, p.y + 7], [p.x - w / 2, p.y + 11], [p.x - w / 2, p.y - 25], [p.x - w - 11, p.y - 7], [p.x + 11, p.y - 7]], hors) ??
          // Un cran plus loin, des deux mêmes côtés, tant que le nom reste plus près de son point que de tout autre.
          poser(w, [[p.x - w - 14, p.y - 26], [p.x + 14, p.y + 12], [p.x - w - 22, p.y - 18], [p.x + 22, p.y + 4]], (b) => hors(b) && points.every((q) => ecart(p, b) <= ecart(q, b)));
        p.effort = pose && { ...pose, texte };
      }
  const lignes = Array.from({ length: (y1 - y0) / 10 + 1 }, (_, i) => y0 + i * 10).map((v) => ({ v, y: Y(v) }));
  const borne = (t: number) => (log ? Math.exp(t) : t);
  const reperes = graduations(borne(x0), borne(x1), log, X, etroit ? 48 : 58, etroit ? 4 : 8).map((v) => ({ v, x: X(v) }));

  // Le meilleur coin : la moitié la plus douée, côté pas cher ou côté rapide. Hors champ, il n'y en a pas.
  const tout = toutes.filter(mesure);
  const milieu = (l: number[]) => (Math.min(...l) + Math.max(...l)) / 2;
  const cx = Math.max(gauche, Math.min(droite, gauche + ((milieu(tout.map((e) => f(valeur(e)!))) - x0) / (x1 - x0)) * (droite - gauche)));
  const cy = Math.max(haut, Math.min(bas, Y(milieu(tout.map((e) => e.aaIndex!)))));
  const zone = { x: log ? gauche : cx, y: haut, width: log ? cx - gauche : droite - cx, height: cy - haut };
  const coin = zone.width > 1 && zone.height > 1 ? zone : null;

  return { W, H, gauche, droite, haut, bas, Y, modeles, lignes, reperes, coin, front, sans, muets };
}
