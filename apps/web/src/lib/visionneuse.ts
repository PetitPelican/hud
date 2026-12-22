// La visionneuse de fichiers : les chemins à copier, le sommaire d'un texte, les
// blancs à montrer, et les réglages de lecture. Rien ici ne touche à l'écran : tout s'essaie.

/**
 * Le chemin complet d'un fichier, au séparateur du poste (celui du dossier de la session).
 * `rel` est le chemin que rend le service : relatif au dossier, ou complet (à barres obliques)
 * pour un fichier écrit hors du dossier.
 */
export function cheminAbsolu(cwd: string, rel: string): string {
  const windows = /^[A-Za-z]:[\\/]/.test(cwd) || cwd.includes("\\");
  const sep = windows ? "\\" : "/";
  const natif = (p: string) => (windows ? p.replace(/\//g, "\\") : p);
  if (/^[A-Za-z]:[\\/]/.test(rel) || rel.startsWith("/") || rel.startsWith("\\\\")) return natif(rel);
  return cwd.replace(/[\\/]+$/, "") + sep + natif(rel);
}

/** Les dossiers à déplier, du plus haut au plus bas, pour voir ce fichier dans l'arborescence. */
export function ancetres(rel: string): string[] {
  const parts = rel.split("/");
  return parts.slice(0, -1).map((_, i) => parts.slice(0, i + 1).join("/"));
}

export type Titre = { niveau: number; titre: string; ligne: number };

/** Un titre sans sa mise en forme : gras, italique, code, liens. */
const nu = (s: string) =>
  s
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/[*_`~]+/g, "")
    .trim();

/** Les titres d'un texte Markdown, avec leur ligne (comptée à partir de 1), hors blocs de code. */
export function sommaire(texte: string): Titre[] {
  const out: Titre[] = [];
  let bloc: { c: string; n: number } | null = null;
  texte.split("\n").forEach((brut, i) => {
    const l = brut.replace(/\r$/, "");
    const cloture = /^ {0,3}(`{3,}|~{3,})/.exec(l);
    if (bloc) {
      if (cloture && cloture[1]![0] === bloc.c && cloture[1]!.length >= bloc.n && !l.slice(cloture[0].length).trim()) bloc = null;
      return;
    }
    if (cloture) {
      bloc = { c: cloture[1]![0]!, n: cloture[1]!.length };
      return;
    }
    const m = /^ {0,3}(#{1,6})(?:[ \t]+(.*?))?(?:[ \t]+#+)?[ \t]*$/.exec(l);
    if (!m) return;
    const titre = nu(m[2] ?? "");
    if (titre) out.push({ niveau: m[1]!.length, titre, ligne: i + 1 });
  });
  return out;
}

/** Où finit le retrait d'une ligne, et sa largeur en colonnes (une tabulation avance au prochain arrêt). */
export function indentation(ligne: string, tab: number): { fin: number; colonnes: number } {
  let colonnes = 0;
  let fin = 0;
  for (; fin < ligne.length; fin++) {
    const c = ligne[fin];
    if (c === " ") colonnes++;
    else if (c === "\t") colonnes += tab - (colonnes % tab);
    else break;
  }
  return { fin, colonnes };
}

/** Une ligne coupée en texte et en blancs (espaces, tabulations), pour montrer ces derniers. */
export function morceaux(ligne: string): { blanc: boolean; s: string }[] {
  return (ligne.match(/[ \t]+|[^ \t]+/g) ?? []).map((s) => ({ blanc: /^[ \t]/.test(s), s }));
}

/** Les réglages de lecture, gardés d'une visite à l'autre. */
export type Reglages = {
  /** Retour à la ligne automatique. */
  retour: boolean;
  /** Repères d'indentation. */
  reperes: boolean;
  /** Montrer les espaces et les tabulations. */
  espaces: boolean;
  /** Largeur d'une tabulation à l'affichage. */
  tabulation: 2 | 4 | 8;
  /** Défiler au-delà de la fin. */
  auDela: boolean;
  /** Une page HTML s'ouvre en aperçu (sinon en source). */
  htmlApercu: boolean;
};

export const REGLAGES: Reglages = { retour: true, reperes: true, espaces: false, tabulation: 4, auDela: false, htmlApercu: true };

/** Les réglages lus depuis leur forme gardée ; ce qui manque ou est abîmé reprend sa valeur par défaut. */
export function lireReglages(brut: string | null): Reglages {
  let v: Record<string, unknown> = {};
  try {
    const p: unknown = brut ? JSON.parse(brut) : {};
    if (p && typeof p === "object") v = p as Record<string, unknown>;
  } catch {
    /* forme abîmée : les valeurs par défaut */
  }
  const b = (k: keyof Reglages) => (typeof v[k] === "boolean" ? (v[k] as boolean) : (REGLAGES[k] as boolean));
  const t = v.tabulation;
  return {
    retour: b("retour"),
    reperes: b("reperes"),
    espaces: b("espaces"),
    tabulation: t === 2 || t === 4 || t === 8 ? t : REGLAGES.tabulation,
    auDela: b("auDela"),
    htmlApercu: b("htmlApercu"),
  };
}
