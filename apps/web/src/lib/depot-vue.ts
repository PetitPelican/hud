// Ce que l'écran tire du dépôt, sans rien demander au service : le cochage, le graphe de l'historique, les âges.
import type { DepotEcran, FichierDepot, LigneCommit } from "../../../../packages/protocol/src/depot.ts";

export type Choix = Record<string, boolean>;

/** Coché : ce que l'humain a dit, sinon les fichiers de l'agent, jamais un secret possible. Un fichier en conflit ne se prend pas. */
export const coche = (f: FichierDepot, choix: Choix | undefined): boolean => f.etat !== "conflit" && (choix?.[f.path] ?? (f.agent && !f.secret));

export const coches = (fichiers: FichierDepot[], choix: Choix | undefined): string[] => fichiers.filter((f) => coche(f, choix)).map((f) => f.path);

/**
 * Le dépôt juste après un commit, avant la lecture complète : ce que dit la lecture courte, les fichiers
 * d'avant moins ceux qui viennent de partir dans le commit ; l'historique et la copie attendent la suite.
 */
export function apresCommit(avant: DepotEcran, court: DepotEcran, commis: readonly string[]): DepotEcran {
  const partis = new Set(commis);
  return { ...court, fichiers: avant.fichiers.filter((f) => !partis.has(f.path)), historique: avant.historique, copie: avant.copie };
}

export const s = (n: number): string => (n > 1 ? "s" : "");

/** « 4 min », « 3 h », « 12 j ». */
export function age(quand: number, maintenant = Date.now()): string {
  const min = Math.max(0, Math.floor((maintenant - quand) / 60_000));
  return min < 60 ? `${min} min` : min < 1440 ? `${Math.floor(min / 60)} h` : `${Math.floor(min / 1440)} j`;
}

/** Un trait d'une rangée, de la colonne `de` à la colonne `a`, sur sa moitié haute ou basse. */
export type Trait = { de: number; a: number; haut: boolean; propre: boolean };
export type Rangee = { colonne: number; traits: Trait[] };

/** Le dessin de l'historique : une colonne par ligne de travail ouverte, les commits donnés du plus récent au plus ancien. */
export function graphe(commits: Pick<LigneCommit, "sha" | "parents" | "propre">[]): { rangees: Rangee[]; colonnes: number } {
  const attendu: ({ sha: string; propre: boolean } | null)[] = [];
  const libre = () => {
    const i = attendu.indexOf(null);
    return i < 0 ? attendu.length : i;
  };
  let colonnes = 1;
  const rangees = commits.map((c) => {
    const miennes = attendu.flatMap((a, i) => (a?.sha === c.sha ? [i] : []));
    const colonne = miennes[0] ?? libre();
    const traits: Trait[] = attendu.flatMap((a, i) => (a ? [{ de: i, a: a.sha === c.sha ? colonne : i, haut: true, propre: a.propre }] : []));
    for (const i of miennes) attendu[i] = null;
    const passent = attendu.flatMap((a, i) => (a ? [{ de: i, a: i, haut: false, propre: a.propre }] : []));
    c.parents.forEach((p, rang) => {
      const deja = attendu.findIndex((a) => a?.sha === p);
      const j = rang === 0 ? colonne : deja >= 0 ? deja : libre();
      attendu[j] = { sha: p, propre: rang === 0 && c.propre };
      traits.push({ de: colonne, a: j, haut: false, propre: c.propre });
    });
    colonnes = Math.max(colonnes, colonne + 1, attendu.length);
    while (attendu.length && attendu[attendu.length - 1] === null) attendu.pop();
    return { colonne, traits: [...passent, ...traits] };
  });
  return { rangees, colonnes };
}

/** La partie d'un diff qui concerne un fichier ; vide si le diff (coupé) ne la contient pas. */
export function diffDe(diff: string, path: string): string[] {
  const out: string[] = [];
  let dedans = false;
  for (const l of diff.split("\n")) {
    if (l.startsWith("diff --git ")) dedans = l.endsWith(" b/" + path);
    else if (dedans && !/^(index |--- |\+\+\+ |new file|deleted file|similarity|rename |old mode|new mode)/.test(l)) out.push(l);
  }
  return out;
}
