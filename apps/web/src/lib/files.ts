// Les fichiers d'une session vus de l'écran : leur fiche, leur genre d'après le
// nom (pour l'icône, avant toute lecture), leur taille dite simplement.

export type FileKind = "html" | "markdown" | "image" | "pdf" | "text" | "binary";

/** La fiche d'un fichier, telle que le service la rend. */
export type FileView = { path: string; name: string; size: number; kind: FileKind; text?: string; truncated?: boolean; raw: string };

const IMAGES = ["png", "jpg", "jpeg", "gif", "webp", "svg", "avif", "bmp", "ico"];

/** Ce qu'un nom de fichier laisse attendre : une page, une image, ou autre chose. */
export function looksLike(name: string): "page" | "image" | "file" {
  const ext = /\.([A-Za-z0-9]+)$/.exec(name)?.[1]?.toLowerCase() ?? "";
  if (ext === "html" || ext === "htm") return "page";
  return IMAGES.includes(ext) ? "image" : "file";
}

/** « 412 o », « 3,4 Ko », « 1,2 Mo » */
export function fileSize(bytes: number): string {
  if (!(bytes >= 0)) return "";
  if (bytes < 1024) return `${bytes} o`;
  const fr = (n: number) => (n >= 100 ? String(Math.round(n)) : n.toFixed(1).replace(".", ",").replace(/,0$/, ""));
  if (bytes < 1024 * 1024) return `${fr(bytes / 1024)} Ko`;
  return `${fr(bytes / (1024 * 1024))} Mo`;
}
