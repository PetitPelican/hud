// La saisie riche : citer un fichier du projet par « @ », joindre des images,
// et ce que l'écran en dit. Rien ici ne touche au navigateur : tout s'essaie.

/** Les genres d'image que le service garde. */
export const IMAGE_TYPES = ["image/png", "image/jpeg", "image/gif", "image/webp"];
export const MAX_IMAGES = 6;
/** Au-delà, l'image est réduite avant de partir : le poids ou le plus grand côté. */
export const KEEP_BYTES = 3_500_000;
export const KEEP_SIDE = 2576;
export const SHRINK_SIDE = 2000;
/** Le poids qu'une image ne dépasse jamais en partant (la limite du service). */
export const MAX_BYTES = 5 * 1024 * 1024;

/**
 * Ce que l'humain cherche après un « @ » : le texte entre le « @ » et le
 * curseur, tant qu'il ne contient pas d'espace. Le « @ » doit ouvrir un mot —
 * une adresse de courriel n'ouvre pas la liste.
 */
export function mentionQuery(text: string, caret: number): { start: number; query: string } | null {
  const before = text.slice(0, caret);
  const at = before.lastIndexOf("@");
  if (at < 0) return null;
  if (at > 0 && !/\s/.test(before[at - 1]!)) return null;
  const query = before.slice(at + 1);
  if (/\s/.test(query) || query.length > 120) return null;
  return { start: at, query };
}

/** Choisir un fichier : son chemin remplace ce qui était tapé, suivi d'une espace, le curseur juste après. */
export function applyMention(text: string, caret: number, m: { start: number }, path: string): { text: string; caret: number } {
  const head = text.slice(0, m.start) + "@" + path + " ";
  // Une espace suivait déjà : on n'en met pas deux.
  const tail = text.slice(caret).replace(/^ /, "");
  return { text: head + tail, caret: head.length };
}

/** Les fichiers déjà proposés qui répondent encore à ce qui est tapé (le service, lui, les reclasse). */
export function stillMatching(paths: string[], query: string): string[] {
  const q = query.toLowerCase();
  return q ? paths.filter((p) => p.toLowerCase().includes(q)) : paths;
}

/** Le nom du fichier d'abord, son dossier ensuite : c'est le nom qu'on reconnaît. */
export function splitPath(path: string): { name: string; dir: string } {
  const i = path.lastIndexOf("/");
  return i < 0 ? { name: path, dir: "" } : { name: path.slice(i + 1), dir: path.slice(0, i) };
}

/** Faut-il réduire cette image avant de l'envoyer ? Un GIF ne se réduit pas : il perdrait son mouvement. */
export function mustShrink(img: { type: string; size: number; width: number; height: number }): boolean {
  if (img.type === "image/gif") return false;
  return img.size > KEEP_BYTES || Math.max(img.width, img.height) > KEEP_SIDE;
}

/** Les dimensions d'une image ramenée à un plus grand côté donné, sans la déformer ni l'agrandir. */
export function fit(width: number, height: number, side = SHRINK_SIDE): { width: number; height: number } {
  const k = Math.min(1, side / Math.max(width, height, 1));
  return { width: Math.max(1, Math.round(width * k)), height: Math.max(1, Math.round(height * k)) };
}

/** Pourquoi ce fichier ne se joint pas, en clair ; `null` s'il se joint. */
export function imageObstacle(file: { type: string; size: number }, already: number): string | null {
  if (!IMAGE_TYPES.includes(file.type)) return "Seules les images se joignent (PNG, JPEG, GIF, WebP).";
  if (already >= MAX_IMAGES) return `${MAX_IMAGES} images au plus par message.`;
  if (file.type === "image/gif" && file.size > MAX_BYTES) return "Ce GIF est trop gros (5 Mo au plus).";
  return null;
}

/** L'adresse d'une image jointe, pour l'écran connecté. */
/** Une image en route vers le service porte son contenu à la place de son numéro. */
export const attachmentUrl = (sessionId: string, id: string): string => id.startsWith("data:") ? id : `/api/sessions/${encodeURIComponent(sessionId)}/attachments/${encodeURIComponent(id)}`;

/** Le contenu d'une adresse « data: », sans son en-tête. */
export const dataBody = (dataUrl: string): string => dataUrl.slice(dataUrl.indexOf(",") + 1);
