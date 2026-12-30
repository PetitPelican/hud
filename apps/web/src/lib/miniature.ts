// La miniature d'une page : plus fermée que l'aperçu. Cadre isolé sans aucun script (`sandbox=""`), et une règle qui
// ne laisse rien partir hors des fichiers que l'aperçu sert déjà.

/** Au-delà, la page ne se dessine pas en petit. */
export const MINIATURE_MAX = 300_000;

/** `dossier` : l'adresse à jeton de la session, la seule d'où une feuille ou une image peut venir. */
export function regleMiniature(dossier: string): string {
  return ["default-src 'none'", `style-src 'unsafe-inline' ${dossier}`, `img-src data: ${dossier}`, `font-src data: ${dossier}`, "form-action 'none'"].join("; ");
}

/** `raw` : l'adresse complète du fichier ; `null` : sans scripts, la page ne montre rien. */
export function documentMiniature(html: string, raw: string): string | null {
  const dossier = /^(.*?\/(?:preview\/[\w-]+|host-preview\/[^/]+\/[\w-]+)\/)/.exec(raw)?.[1];
  if (!dossier) return null;
  const doc = new DOMParser().parseFromString(html, "text/html");
  // Ni script, ni renvoi, ni préconnexion (que la règle n'arrête pas), ni cadre dans le cadre.
  for (const el of doc.querySelectorAll("script, noscript, template, base, meta, iframe, frame, object, embed, link:not([rel~='stylesheet' i])")) el.remove();
  for (const el of doc.querySelectorAll("link[href], img[src]")) {
    const nom = el.tagName === "LINK" ? "href" : "src";
    const v = el.getAttribute(nom)!;
    if (/^data:/i.test(v)) continue;
    const u = new URL(v, raw).href;
    if (u.startsWith(dossier)) el.setAttribute(nom, u);
    else el.remove();
  }
  const corps = doc.body.cloneNode(true) as HTMLElement;
  for (const el of corps.querySelectorAll("style")) el.remove();
  if (!corps.textContent?.trim() && !corps.querySelector("img, svg, video, table, input, button, hr")) return null;
  return `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${regleMiniature(dossier)}">${doc.head.innerHTML}</head>${doc.body.outerHTML}</html>`;
}
