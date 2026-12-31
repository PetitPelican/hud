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

/** « à l'instant », « 4 min », « 3 h », « 12 j ». */
export function age(quand: number, maintenant = Date.now()): string {
  const min = Math.max(0, Math.floor((maintenant - quand) / 60_000));
  return min < 1 ? "à l'instant" : min < 60 ? `${min} min` : min < 1440 ? `${Math.floor(min / 60)} h` : `${Math.floor(min / 1440)} j`;
}

/** Un trait d'une rangée, de la colonne `de` à la colonne `a`, sur sa moitié haute ou basse. */
export type Trait = { de: number; a: number; haut: boolean; teinte: number };
/** `teinte` : 0 pour la ligne de la branche courante, puis une par ligne de travail ouverte. */
export type Rangee = { colonne: number; teinte: number; traits: Trait[] };

/** Le dessin de l'historique : une colonne par ligne de travail ouverte, les commits donnés du plus récent au plus ancien. */
export function graphe(commits: Pick<LigneCommit, "sha" | "parents">[], tete?: string | null): { rangees: Rangee[]; colonnes: number } {
  const attendu: ({ sha: string; teinte: number } | null)[] = [];
  let teintes = 0;
  // La ligne de la branche courante : son dernier commit, puis de premier parent en premier parent.
  const parents = new Map(commits.map((c) => [c.sha, c.parents[0]]));
  const courante = new Set<string>();
  for (let x = tete ?? commits[0]?.sha; x && !courante.has(x); x = parents.get(x)) courante.add(x);
  const libre = () => {
    const i = attendu.indexOf(null);
    return i < 0 ? attendu.length : i;
  };
  let colonnes = 1;
  const rangees = commits.map((c) => {
    const miennes = attendu.flatMap((a, i) => (a?.sha === c.sha ? [i] : []));
    const colonne = miennes[0] ?? libre();
    const teinte = courante.has(c.sha) ? 0 : (attendu[colonne]?.sha === c.sha ? attendu[colonne]!.teinte : 0) || ++teintes;
    const traits: Trait[] = attendu.flatMap((a, i) => (a ? [{ de: i, a: a.sha === c.sha ? colonne : i, haut: true, teinte: a.teinte }] : []));
    for (const i of miennes) attendu[i] = null;
    const passent = attendu.flatMap((a, i) => (a ? [{ de: i, a: i, haut: false, teinte: a.teinte }] : []));
    c.parents.forEach((p, rang) => {
      const deja = attendu.findIndex((a) => a?.sha === p);
      const j = rang === 0 ? colonne : deja >= 0 ? deja : libre();
      // Une fusion : le trait vers l'autre branche porte la couleur de cette branche.
      const t = rang === 0 ? teinte : deja >= 0 ? attendu[deja]!.teinte : courante.has(p) ? 0 : ++teintes;
      attendu[j] = { sha: p, teinte: t };
      traits.push({ de: colonne, a: j, haut: false, teinte: t });
    });
    colonnes = Math.max(colonnes, colonne + 1, attendu.length);
    while (attendu.length && attendu[attendu.length - 1] === null) attendu.pop();
    return { colonne, teinte, traits: [...passent, ...traits] };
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

/** La lettre d'un fichier, comme dans un éditeur de code, et ce qu'elle veut dire. */
export const LETTRES: Record<FichierDepot["etat"], [string, string]> = { modifié: ["M", "modifié"], neuf: ["U", "neuf, git ne le suit pas encore"], supprimé: ["D", "supprimé"], renommé: ["R", "renommé"], conflit: ["!", "en conflit"] };

export type Groupe = { cle: "conflit" | "agent" | "ailleurs"; titre: string; fichiers: FichierDepot[] };

export function groupes(fichiers: FichierDepot[]): Groupe[] {
  const g: Groupe[] = [
    { cle: "conflit", titre: "En conflit", fichiers: fichiers.filter((f) => f.etat === "conflit") },
    { cle: "agent", titre: "Écrits par cet agent", fichiers: fichiers.filter((f) => f.etat !== "conflit" && f.agent) },
    { cle: "ailleurs", titre: "Modifiés par ailleurs", fichiers: fichiers.filter((f) => f.etat !== "conflit" && !f.agent) },
  ];
  return g.filter((x) => x.fichiers.length);
}

export type LigneArbre = { dossier: string; nom: string; niveau: number } | { fichier: FichierDepot; niveau: number };

/** Les fichiers rangés par dossier ; une suite de dossiers qui n'en contiennent qu'un tient sur une ligne. */
export function arbre(fichiers: FichierDepot[], plies: ReadonlySet<string>): LigneArbre[] {
  type N = { dossiers: Map<string, N>; fichiers: FichierDepot[] };
  const neuf = (): N => ({ dossiers: new Map(), fichiers: [] });
  const racine = neuf();
  for (const f of fichiers) {
    let n = racine;
    for (const d of f.path.split("/").slice(0, -1)) n = n.dossiers.get(d) ?? n.dossiers.set(d, neuf()).get(d)!;
    n.fichiers.push(f);
  }
  const out: LigneArbre[] = [];
  const poser = (n: N, chemin: string, niveau: number) => {
    for (const [d, enfant] of [...n.dossiers].sort(([a], [b]) => a.localeCompare(b))) {
      let [nom, e] = [d, enfant];
      while (!e.fichiers.length && e.dossiers.size === 1) {
        const [[suite, seul]] = e.dossiers as unknown as [[string, N]];
        [nom, e] = [`${nom}/${suite}`, seul];
      }
      const dossier = chemin + nom;
      out.push({ dossier, nom, niveau });
      if (!plies.has(dossier)) poser(e, dossier + "/", niveau + 1);
    }
    for (const fichier of n.fichiers) out.push({ fichier, niveau });
  };
  poser(racine, "", 0);
  return out;
}
