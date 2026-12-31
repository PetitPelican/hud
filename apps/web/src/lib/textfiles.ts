// Fichiers texte/code joints à un message (hors images) : filtrés contre les
// fichiers de secrets, bornés en taille, puis empaquetés proprement dans le message.

import { emballer } from "./collages.ts";

export const MAX_TEXT_FILES = 4;
export const MAX_TEXT_BYTES = 200_000;

export type TextDraft = { key: string; name: string; size: number; text: string; /** Un long collage : une brique qu'on ouvre et corrige, pas un fichier. */ colle?: true };

const SECRET_FILE = /(^|[\\/])(\.env(\..+)?|id_(rsa|ed25519|ecdsa|dsa)(\.pub)?|credentials\.json|secrets?\.[^\\/]+|[^\\/]+\.(pem|key|p12|pfx|jks))$/i;

/** Refuse les noms de fichiers typiques de secrets ou clés privées. */
export function isSecretFileName(name: string): boolean {
  const clean = name.trim();
  if (!clean) return false;
  if (/\.env\.example$/i.test(clean)) return false;
  return SECRET_FILE.test(clean);
}

/** Formate une taille en octets lisiblement (« 3,4 Ko »). */
export function formatBytes(n: number): string {
  if (n < 1024) return `${n} o`;
  return `${(n / 1024).toFixed(1).replace(".", ",")} Ko`;
}

/** Un long texte collé, rangé avec les pièces du message. */
export const collage = (text: string): TextDraft => ({ key: `colle-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, name: "Texte collé", size: text.length, text, colle: true });

/** Prépare un fichier texte/code choisi par l'humain. Lève en français s'il est refusé. */
export async function prepareTextFile(file: File, existing: number): Promise<TextDraft> {
  if (existing >= MAX_TEXT_FILES) throw new Error(`${MAX_TEXT_FILES} fichiers texte au plus par message.`);
  if (isSecretFileName(file.name)) throw new Error(`« ${file.name} » ressemble à un fichier de secrets et n'a pas été joint.`);
  if (file.size > MAX_TEXT_BYTES) throw new Error(`« ${file.name} » dépasse 200 Ko : cite-le plutôt avec @ dans le projet.`);
  const text = await file.text();
  if (text.includes("\u0000")) throw new Error(`« ${file.name} » est un fichier binaire : seules les images et les fichiers texte/code se joignent.`);
  return { key: `${file.name}-${file.size}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, name: file.name, size: file.size, text };
}

/** Empaquete les fichiers texte joints en tête du message envoyé à l'agent. */
export function packTextFiles(tous: Pick<TextDraft, "name" | "text" | "colle">[], prompt: string): string {
  const files = tous.filter((f) => !f.colle);
  const colles = tous.filter((f) => f.colle && f.text.trim()).map((f) => f.text);
  if (colles.length) prompt = emballer(colles, prompt);
  if (!files.length) return prompt;
  const blocks = files.map((f) => `<fichier-joint nom="${f.name.replace(/"/g, "'")}">\n${f.text}\n</fichier-joint>`).join("\n\n");
  return prompt ? `${blocks}\n\n${prompt}` : blocks;
}
