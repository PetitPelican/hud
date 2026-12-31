// Le panneau d'aperçu : ses places, sa largeur, et le nom d'un livrable ouvert. Fonctions pures.
import type { Item } from "./timeline.ts";
import type { FileKind } from "./files.ts";

/**
 * Au milieu, sur la conversation, la saisie restant dessous (le défaut, demandé par l'humain le 31/12) ; ou à droite,
 * à côté d'elle. Le plein écran n'est pas une place : il ne vaut que le temps d'une lecture.
 */
export type Place = "milieu" | "droite";
/** Une clé neuve : l'ancienne gardait un plein écran que personne n'avait choisi pour toujours. */
export const CLE_PLACE = "hud.apercuPlace";

export function lisPlace(gardee: string | null): Place {
  return gardee === "droite" ? "droite" : "milieu";
}

/** La largeur réglée à la main, à part de celle des autres panneaux : sans réglage, 46 % de la fenêtre. */
export const CLE_LARGEUR_APERCU = "hud.apercuW";
export const VAR_LARGEUR_APERCU = "--apercu-w";

/** Un chemin ramené au dossier de la session : l'agent le donne tantôt entier, tantôt relatif. */
export function relatif(path: string, cwd: string): string {
  const net = (p: string) => p.replace(/\\/g, "/").replace(/^\.\//, "").replace(/\/+$/, "");
  const p = net(path);
  const d = net(cwd);
  return d && p.toLowerCase().startsWith(d.toLowerCase() + "/") ? p.slice(d.length + 1) : p;
}

export type Livrable = { titre: string | null; planApprouve: boolean };

/** Ce que le fil dit d'un fichier : le titre donné par l'agent, ou que c'est un plan approuvé. Le plus récent l'emporte. */
export function livrable(path: string, cwd: string, items: readonly Item[]): Livrable {
  const vise = relatif(path, cwd);
  for (let i = items.length - 1; i >= 0; i--) {
    const it = items[i]!;
    if (it.kind === "plan" && it.plan.state === "approved" && it.plan.path && relatif(it.plan.path, cwd) === vise) {
      return { titre: it.plan.title.replace(/^plan\s*:\s*/i, ""), planApprouve: true };
    }
    if (it.kind === "artifact" && relatif(it.path, cwd) === vise && it.title) return { titre: it.title, planApprouve: false };
  }
  return { titre: null, planApprouve: false };
}

const ENTITES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };

/** Le titre qu'une page se donne (`<title>`) ; `null` si elle n'en a pas. */
export function titrePage(html: string): string | null {
  const brut = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1];
  if (!brut) return null;
  const titre = brut
    .replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (tout, e: string) => {
      if (e[0] !== "#") return ENTITES[e.toLowerCase()] ?? tout;
      const n = e[1]?.toLowerCase() === "x" ? Number.parseInt(e.slice(2), 16) : Number(e.slice(1));
      return Number.isInteger(n) && n <= 0x10ffff ? String.fromCodePoint(n) : tout;
    })
    .replace(/\s+/g, " ")
    .trim();
  return titre || null;
}

/** La sorte en clair. */
export function sorte(kind: FileKind, planApprouve: boolean): string {
  if (planApprouve) return "Plan approuvé";
  if (kind === "html") return "Page web";
  if (kind === "image") return "Image";
  if (kind === "pdf") return "PDF";
  return kind === "binary" ? "Fichier" : "Document";
}
