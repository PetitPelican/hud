// Préparer une image à joindre, dans le navigateur : la lire, la réduire si elle
// est trop grande, et en garder une vignette pour la zone de saisie.
import { dataBody, fit, imageObstacle, MAX_BYTES, mustShrink } from "./compose.ts";

/** Une image prête à partir : son contenu, et une adresse locale pour la montrer. */
export type Draft = { key: string; mimeType: string; data: string; name?: string; url: string; size: number };

const read = (blob: Blob): Promise<string> =>
  new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(new Error("image illisible"));
    r.readAsDataURL(blob);
  });

const load = (url: string): Promise<HTMLImageElement> =>
  new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("Cette image ne s'ouvre pas."));
    img.src = url;
  });

const encode = (canvas: HTMLCanvasElement, quality: number): Promise<Blob | null> => new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));

/** Lève, en clair, si le fichier ne se joint pas. */
export async function prepareImage(file: File, already: number): Promise<Draft> {
  const obstacle = imageObstacle(file, already);
  if (obstacle) throw new Error(obstacle);
  const url = URL.createObjectURL(file);
  const key = Math.random().toString(36).slice(2);
  const name = file.name && file.name !== "image.png" ? file.name : undefined;
  try {
    const img = await load(url);
    if (!mustShrink({ type: file.type, size: file.size, width: img.naturalWidth, height: img.naturalHeight })) {
      return { key, mimeType: file.type, data: dataBody(await read(file)), ...(name ? { name } : {}), url, size: file.size };
    }
    // Trop grande : on la redessine plus petite, sur fond blanc (le JPEG n'a pas de transparence).
    let side = 2000;
    for (const quality of [0.88, 0.8, 0.7]) {
      const d = fit(img.naturalWidth, img.naturalHeight, side);
      const canvas = document.createElement("canvas");
      canvas.width = d.width;
      canvas.height = d.height;
      const ctx = canvas.getContext("2d");
      if (!ctx) break;
      ctx.fillStyle = "#fff";
      ctx.fillRect(0, 0, d.width, d.height);
      ctx.drawImage(img, 0, 0, d.width, d.height);
      const blob = await encode(canvas, quality);
      if (blob && blob.size <= MAX_BYTES) {
        URL.revokeObjectURL(url);
        return { key, mimeType: "image/jpeg", data: dataBody(await read(blob)), ...(name ? { name } : {}), url: URL.createObjectURL(blob), size: blob.size };
      }
      side = Math.round(side * 0.8);
    }
    throw new Error("Cette image est trop grosse, même réduite.");
  } catch (e) {
    URL.revokeObjectURL(url);
    throw e;
  }
}

/** Les images d'un collage ou d'un dépôt ; le reste (texte, autres fichiers) est laissé au navigateur. */
export function imageFiles(list: DataTransfer | null): File[] {
  const out: File[] = [];
  for (const item of Array.from(list?.items ?? [])) {
    if (item.kind !== "file" || !item.type.startsWith("image/")) continue;
    const f = item.getAsFile();
    if (f) out.push(f);
  }
  return out;
}
