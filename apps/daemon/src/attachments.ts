// Les images jointes à un message : gardées en fichiers dans le dossier de
// données du service (pas dans le journal, qui se rejoue à chaque ouverture),
// vérifiées avant d'être gardées, et servies à l'écran connecté seulement.
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export type ImageInput = { mimeType: string; data: string; name?: string };
export type Attachment = { id: string; mimeType: string; size: number; name?: string };

export const MAX_IMAGE = 5 * 1024 * 1024;
export const MAX_IMAGES = 6;

const EXT: Record<string, string> = { "image/png": "png", "image/jpeg": "jpg", "image/gif": "gif", "image/webp": "webp" };

/** Le genre d'une image d'après ses premiers octets : on ne croit pas l'étiquette donnée par l'écran. */
export function sniffImage(buf: Buffer): string | null {
  if (buf.length >= 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "image/png";
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return "image/jpeg";
  if (buf.length >= 6 && (buf.subarray(0, 6).toString("latin1") === "GIF87a" || buf.subarray(0, 6).toString("latin1") === "GIF89a")) return "image/gif";
  if (buf.length >= 12 && buf.subarray(0, 4).toString("latin1") === "RIFF" && buf.subarray(8, 12).toString("latin1") === "WEBP") return "image/webp";
  return null;
}

/** Le dossier des images d'une session ; `null` si l'identifiant n'en est pas un (rien ne sort du dossier des images). */
const dirOf = (root: string, sessionId: string): string | null => (/^[A-Za-z0-9_-]{1,80}$/.test(sessionId) ? join(root, sessionId) : null);

/** Garde une image jointe. Lève, en clair, si ce n'en est pas une, ou si elle est trop grosse. */
export function saveImage(root: string, sessionId: string, input: ImageInput): Attachment {
  if (typeof input?.data !== "string" || !/^[A-Za-z0-9+/]*={0,2}$/.test(input.data)) throw new Error("image illisible");
  const buf = Buffer.from(input.data, "base64");
  if (!buf.length) throw new Error("image vide");
  if (buf.length > MAX_IMAGE) throw new Error("image trop grosse (5 Mo au plus)");
  const mimeType = sniffImage(buf);
  if (!mimeType) throw new Error("ce fichier n'est pas une image reconnue (PNG, JPEG, GIF ou WebP)");
  const id = randomBytes(9).toString("base64url") + "." + EXT[mimeType];
  const dir = dirOf(root, sessionId);
  if (!dir) throw new Error("session inconnue");
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, id), buf);
  const name = typeof input.name === "string" ? input.name.replace(/[\\/\0]/g, "").trim().slice(0, 120) : "";
  return { id, mimeType, size: buf.length, ...(name ? { name } : {}) };
}

/** Le nom d'une image jointe, tel qu'on l'a tiré : rien d'autre ne se lit dans ce dossier. */
const VALID = /^[A-Za-z0-9_-]{12}\.(png|jpg|gif|webp)$/;

/** Le texte sans les chemins d'images jointes qu'il porte ; le dossier peut contenir des espaces (« Jean Dupont »). */
export function sansChemins(root: string, text: string): string {
  const dossier = root.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "\\s+");
  return text.replace(new RegExp(`${dossier}[\\\\/][A-Za-z0-9_-]{1,80}[\\\\/][A-Za-z0-9_-]{12}\\.(?:png|jpg|gif|webp)`, "g"), "");
}

export function imagePath(root: string, sessionId: string, id: string): string | null {
  const dir = dirOf(root, sessionId);
  if (!dir || !VALID.test(id)) return null;
  const p = join(dir, id);
  return existsSync(p) ? p : null;
}

/** L'image, prête à partir vers l'agent ; `null` si elle n'existe plus. */
export function loadImage(root: string, sessionId: string, a: Attachment): { type: "image"; mimeType: string; data: string } | null {
  const p = imagePath(root, sessionId, a.id);
  return p ? { type: "image", mimeType: a.mimeType, data: readFileSync(p).toString("base64") } : null;
}

export function removeImage(root: string, sessionId: string, id: string): void {
  const p = imagePath(root, sessionId, id);
  if (p) rmSync(p, { force: true });
}

/** La session est supprimée : ses images jointes aussi. */
export function removeImages(root: string, sessionId: string): void {
  const dir = dirOf(root, sessionId);
  if (dir && existsSync(dir)) rmSync(dir, { recursive: true, force: true });
}
