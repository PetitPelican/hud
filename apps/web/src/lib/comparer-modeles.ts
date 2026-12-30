// La page Modèles (forme de Designer du 30/12) : les gammes, les filtres communs aux trois vues, les
// équivalents et la référence de départ. Logique pure, testée telle quelle.
import type { Choice } from "../../../../packages/protocol/src/index.ts";
import { comparerVersions, lireVersion } from "../../../../packages/protocol/src/familles.ts";
import { cleEffort, note, parEffort, parModele } from "./carte-modeles.ts";
import type { BenchmarkEntry } from "./store.ts";

// ── Les gammes : le tarif du million de tokens en sortie ──────────────────────

export type Gamme = "haut" | "milieu" | "leger";
export const GAMMES: readonly { id: Gamme; nom: string; dit: string }[] = [
  { id: "haut", nom: "Haut de gamme", dit: "15 $ et plus" },
  { id: "milieu", nom: "Intermédiaire", dit: "de 3 à 15 $" },
  { id: "leger", nom: "Léger", dit: "moins de 3 $" },
];
/** `null` : sans tarif connu, le modèle n'est dans aucune gamme. */
export const gamme = (e: BenchmarkEntry): Gamme | null => (e.priceOutPerM === null ? null : e.priceOutPerM >= 15 ? "haut" : e.priceOutPerM >= 3 ? "milieu" : "leger");

// ── Les filtres ───────────────────────────────────────────────────────────────

export type Filtres = { fournisseurs: string[]; gammes: Gamme[]; modeles: string[] };
export const AUCUN_FILTRE: Filtres = { fournisseurs: [], gammes: [], modeles: [] };
export const filtre = (f: Filtres): boolean => f.fournisseurs.length + f.gammes.length + f.modeles.length > 0;
export const basculer = <T>(l: T[], v: T): T[] => (l.includes(v) ? l.filter((x) => x !== v) : [...l, v]);

export function passe(e: BenchmarkEntry, f: Filtres): boolean {
  const g = gamme(e);
  return (!f.fournisseurs.length || f.fournisseurs.includes(e.creator)) && (!f.gammes.length || (g !== null && f.gammes.includes(g))) && (!f.modeles.length || f.modeles.includes(e.model));
}

/** Les créateurs de modèles et leur nombre de modèles, les plus fournis d'abord. */
export function fournisseurs(entries: BenchmarkEntry[]): { nom: string; n: number }[] {
  const par = new Map<string, Set<string>>();
  for (const e of entries) par.set(e.creator, (par.get(e.creator) ?? new Set()).add(e.model));
  return [...par].map(([nom, m]) => ({ nom, n: m.size })).sort((a, b) => b.n - a.n || a.nom.localeCompare(b.nom));
}

// ── Les équivalents ───────────────────────────────────────────────────────────

/** Deux notes à ce nombre de points près se valent. */
export const PRES = 2;
export const vautAutant = (q: number, ref: number): boolean => Math.abs(q - ref) <= PRES + 1e-9;

export type LigneEquivalent = {
  modele: string;
  efforts: BenchmarkEntry[];
  /** L'effort le moins cher du modèle dans la bande (la référence elle-même pour son modèle) ; `null` : aucun. */
  retenu: BenchmarkEntry | null;
  /** Pourquoi il n'y en a pas. */
  raison: string | null;
};

const prix = (e: BenchmarkEntry): number => e.costPerTaskUsd ?? Number.POSITIVE_INFINITY;
/** L'ordre des prix de tâche, les prix non mesurés à la fin. */
export const parPrix = (a: BenchmarkEntry, b: BenchmarkEntry): number => (prix(a) === prix(b) ? 0 : prix(a) - prix(b));

/** Une ligne par modèle montré, la référence en tête et toujours là ; puis les équivalents par prix, puis les autres. */
export function equivalents(entries: BenchmarkEntry[], ref: BenchmarkEntry, f: Filtres): LigneEquivalent[] {
  const q = ref.aaIndex!;
  const lignes = parModele(entries)
    .filter(([m, l]) => m === ref.model || l.some((e) => passe(e, f)))
    .map(([modele, efforts]): LigneEquivalent => {
      const retenu = modele === ref.model ? ref : (efforts.filter((e) => vautAutant(e.aaIndex!, q)).sort((a, b) => parPrix(a, b) || parEffort(a, b))[0] ?? null);
      const notes = efforts.map((e) => e.aaIndex!);
      const [bas, haut] = [Math.min(...notes), Math.max(...notes)];
      const raison = retenu ? null : haut < q - PRES ? `au mieux ${note(haut)}` : bas > q + PRES ? `déjà ${note(bas)} au plus bas` : "aucun effort à ce niveau";
      return { modele, efforts, retenu, raison };
    });
  // Le tri est stable : les lignes sans équivalent gardent l'ordre de leur meilleure note.
  return lignes.sort((a, b) => Number(b.modele === ref.model) - Number(a.modele === ref.model) || Number(!a.retenu) - Number(!b.retenu) || (a.retenu && b.retenu ? parPrix(a.retenu, b.retenu) : 0));
}

const fois = (k: number): string => (k < 10 ? k.toFixed(1).replace(".", ",").replace(",0", "") : String(Math.round(k)));
/** L'écart de prix avec la référence ; `null` quand un des deux ne permet pas de le dire. */
export function ecartPrix(a: number | null, ref: number | null): string | null {
  if (a === null || ref === null) return null;
  if (a === ref) return "même prix";
  if (a <= 0 || ref <= 0) return null;
  const k = a / ref;
  return k > 1.15 ? `${fois(k)} fois le prix` : k < 0.87 ? `${fois(1 / k)} fois moins cher` : "même prix";
}

// ── La référence de départ : le modèle et l'effort par défaut ────────────────

/** « claude-opus-5-5 », « Opus 5.5 » et « Claude Opus 5.5 » se lisent pareil. */
const nomCommun = (s: string): string =>
  s
    .toLowerCase()
    .replace(/\[.*?\]|\(.*?\)/g, "")
    .trim()
    .replace(/^(claude|gemini)[\s-]+/, "")
    .replace(/-\d{8}$/, "")
    .replace(/[^a-z0-9]/g, "");

/** « Claude Opus 5.5 » et « opencode-go/kimi-k3 » sans la marque ni le chemin, casse gardée. */
const sansMarque = (s: string): string => s.replace(/\[.*?\]|\(.*?\)/g, "").replace(/^.*\//, "").trim().replace(/^(claude|gemini)[\s-]+/i, "").replace(/-\d{8}$/, "");

export type Defaut = { service: BenchmarkEntry["provider"]; modele: Choice; effort: string | null };
export type Depart = { entree: BenchmarkEntry; dit: string };

/**
 * L'entrée notée du modèle et de l'effort par défaut. Aucun rapprochement deviné : sans note pour eux, la
 * référence est prise ailleurs et `dit` le dit. `defaut` à `null` : HUD ne les a pas encore vus.
 */
export function depart(entries: BenchmarkEntry[], defaut: Defaut | null): Depart | null {
  const modeles = parModele(entries);
  if (!modeles.length) return null;
  const doue = () => modeles[0]![1].reduce((a, b) => (b.aaIndex! >= a.aaIndex! ? b : a));
  if (!defaut) return { entree: doue(), dit: "Modèle par défaut pas encore vu : la référence est le plus doué." };
  const m = defaut.modele;
  const noms = [m.id, m.name, m.description?.split("·")[0]].filter((x): x is string => Boolean(x) && x !== "default").map(nomCommun);
  const trouve = modeles.find(([, l]) => l.some((e) => e.goId === m.id)) ?? modeles.find(([nom, l]) => l[0]!.provider === defaut.service && noms.includes(nomCommun(nom)));
  if (!trouve) {
    // Une ancienne version : la page ne montre que la dernière de chaque famille.
    for (const nom of [m.name, m.description?.split("·")[0], m.id]) {
      if (!nom) continue;
      const vieux = lireVersion(sansMarque(nom));
      if (!vieux.version.length) continue;
      const neuve = modeles.find(([n, l]) => l[0]!.provider === defaut.service && lireVersion(sansMarque(n)).famille === vieux.famille && comparerVersions(vieux.version, lireVersion(n).version) < 0);
      if (!neuve) continue;
      const pareil = defaut.effort === null ? undefined : neuve[1].find((e) => cleEffort(e.effort) === cleEffort(defaut.effort));
      return { entree: pareil ?? neuve[1].at(-1)!, dit: `Le modèle par défaut (${sansMarque(nom)}) a une version plus récente : la référence est ${sansMarque(neuve[0])}.` };
    }
  }
  if (!trouve) return { entree: doue(), dit: `Le modèle par défaut (${m.name}) n'a pas de note : la référence est le plus doué.` };
  const efforts = trouve[1];
  const exact = defaut.effort === null ? undefined : efforts.find((e) => cleEffort(e.effort) === cleEffort(defaut.effort));
  if (exact) return { entree: exact, dit: "Au départ : le modèle et l'effort par défaut." };
  if (efforts.length === 1) return { entree: efforts[0]!, dit: "Au départ : le modèle par défaut." };
  const pourquoi = defaut.effort === null ? "Effort par défaut pas encore vu" : "Effort par défaut sans note";
  return { entree: efforts.at(-1)!, dit: `${pourquoi} : la référence est le plus fort du modèle par défaut.` };
}
