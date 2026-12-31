// Ce que l'humain a commencé d'écrire ne se perd pas, et ne change jamais de destinataire :
// le message en cours et ses pièces jointes sont rangés par session, la réponse libre
// d'une question par question. Un écran qui se redessine, une carte qui passe devant,
// un changement de session : on retrouve son texte là où on l'a laissé.
import type { Draft } from "./questions.ts";

export type Stockage = Pick<Storage, "getItem" | "setItem" | "removeItem">;

const TEXTE = "cockpit:draft:";
const REPONSE = "cockpit:reponse:";

function local(): Stockage | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null; // stockage refusé (navigation privée)
  }
}

function lire(cle: string, s: Stockage | null): string | null {
  try {
    return s?.getItem(cle) ?? null;
  } catch {
    return null;
  }
}

function ecrire(cle: string, valeur: string | null, s: Stockage | null): void {
  try {
    if (valeur === null) s?.removeItem(cle);
    else s?.setItem(cle, valeur);
  } catch {
    /* stockage plein ou refusé : le texte reste à l'écran, il ne survivra pas à un rechargement */
  }
}

/** Le message en cours d'une session (`__new__` : la nouvelle session pas encore créée). */
export function lireTexte(session: string, s: Stockage | null = local()): string {
  return lire(TEXTE + session, s) ?? "";
}

export function ecrireTexte(session: string, texte: string, s: Stockage | null = local()): void {
  ecrire(TEXTE + session, texte ? texte : null, s);
}

/**
 * Joint un fichier comme contexte au message en cours d'une session : « @chemin » à la fin,
 * entre guillemets s'il contient un blanc. Rend le texte écrit.
 */
export function joindreFichier(session: string, chemin: string, s: Stockage | null = local()): string {
  const avant = lireTexte(session, s);
  const cite = "@" + (/\s/.test(chemin) ? `"${chemin}"` : chemin) + " ";
  const texte = avant + (avant && !/\s$/.test(avant) ? " " : "") + cite;
  ecrireTexte(session, texte, s);
  return texte;
}

/** Ce qui est coché ou écrit sur une question, tant qu'elle n'est pas envoyée ; vide si rien ou illisible. */
export function lireReponse(requestId: string, combien: number, s: Stockage | null = local()): Draft[] {
  const vide = () => Array.from({ length: combien }, () => ({ selected: [] as string[], other: "" }));
  const brut = lire(REPONSE + requestId, s);
  if (!brut) return vide();
  try {
    const v = JSON.parse(brut) as unknown;
    const lisible = (d: any): d is Draft => d && Array.isArray(d.selected) && d.selected.every((x: unknown) => typeof x === "string") && typeof d.other === "string";
    if (!Array.isArray(v) || v.length !== combien || !v.every(lisible)) return vide();
    return v.map((d) => ({ selected: [...d.selected], other: d.other }));
  } catch {
    return vide();
  }
}

export function ecrireReponse(requestId: string, brouillon: Draft[], s: Stockage | null = local()): void {
  const rien = brouillon.every((d) => !d.selected.length && !d.other);
  ecrire(REPONSE + requestId, rien ? null : JSON.stringify(brouillon), s);
}

export function oublierReponse(requestId: string, s: Stockage | null = local()): void {
  ecrire(REPONSE + requestId, null, s);
}

/**
 * Les pièces jointes d'un message en cours, par session. Gardées en mémoire de la page
 * seulement : trop lourdes pour le stockage du navigateur, elles ne survivent pas à un rechargement.
 * Sauf les longs collages : c'est du texte que l'humain a mis là, il se retrouve comme le reste de son message.
 */
const COLLAGES = "cockpit:collages:";
const estCollage = (t: unknown): boolean => {
  const c = t as { colle?: unknown; key?: unknown; text?: unknown } | null;
  return c?.colle === true && typeof c.key === "string" && typeof c.text === "string";
};
function lireCollages(session: string, s: Stockage | null): unknown[] {
  try {
    const v = JSON.parse(lire(COLLAGES + session, s) ?? "[]") as unknown;
    return Array.isArray(v) ? v.filter(estCollage) : [];
  } catch {
    return [];
  }
}

export type Pieces<I, T> = { images: I[]; textes: T[] };
const pieces = new Map<string, Pieces<unknown, unknown>>();

export function piecesDe<I, T>(session: string, s: Stockage | null = local()): Pieces<I, T> {
  const p = pieces.get(session) as Pieces<I, T> | undefined;
  return p ? { images: [...p.images], textes: [...p.textes] } : { images: [], textes: lireCollages(session, s) as T[] };
}

export function rangerPieces<I, T>(session: string, p: Pieces<I, T>, s: Stockage | null = local()): void {
  const colles = p.textes.filter(estCollage);
  ecrire(COLLAGES + session, colles.length ? JSON.stringify(colles) : null, s);
  if (!p.images.length && !p.textes.length) pieces.delete(session);
  else pieces.set(session, { images: [...p.images], textes: [...p.textes] });
}
