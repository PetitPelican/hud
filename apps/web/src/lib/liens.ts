// Ce qu'une réponse d'agent peut montrer ou ouvrir, d'après ses adresses.

/** Le fichier du dossier que désigne un lien ; `null` pour le web, le courrier et les ancres. */
export function localFileHref(href: string): string | null {
  if (!href || /^(https?:|mailto:|#|\/\/)/i.test(href)) return null;
  let p = href;
  if (/^file:\/\//i.test(p)) {
    try {
      p = decodeURIComponent(p.replace(/^file:\/{2,3}/i, ""));
    } catch {
      p = p.replace(/^file:\/{2,3}/i, "");
    }
  }
  p = p.replace(/#.*$/, "").trim();
  return p || null;
}

export type ImageDuFil = { genre: "distante"; href: string; hote: string } | { genre: "locale"; chemin: string };

/**
 * Une image écrite dans une réponse ne se charge jamais d'elle-même : l'adresse d'une image distante peut porter dehors
 * ce que l'agent sait (audit d'Archi, 28/12, H2). Elle devient un lien, qui dit où il mène.
 */
export function imageDuFil(src: string): ImageDuFil | null {
  const distante = /^\/\//.test(src) ? "https:" + src : src;
  if (/^https?:/i.test(distante)) {
    try {
      return { genre: "distante", href: distante, hote: new URL(distante).host };
    } catch {
      return null;
    }
  }
  const chemin = localFileHref(src);
  return chemin && !/^[a-z][a-z0-9+.-]+:/i.test(chemin) ? { genre: "locale", chemin } : null;
}

/** L'adresse d'un fichier ouvert dans sa propre fenêtre : dans un cadre de HUD, sauf un PDF, qui a besoin de la visionneuse du navigateur. */
export const adresseFenetre = (raw: string, kind: string): string => (kind === "pdf" ? raw : "/fenetre" + raw);
