// Réécrire un fichier de réglages d'un autre programme (le settings.json de Claude) : écrit à côté puis mis en
// place d'un seul renommage, pour qu'une coupure ne le laisse jamais à moitié, et l'ancien gardé sous
// `<nom>.hud-avant` (audit d'Archi, 22/12).
import { chmodSync, copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { dirname } from "node:path";

/**
 * Lire un fichier de réglages qu'on va réécrire : vide s'il n'existe pas ; sa marque de début (BOM) ignorée ; et une
 * erreur s'il ne se lit pas. Le prendre pour vide effacerait tout ce qu'il porte (audit d'Archi, 28/12, H6).
 */
export function lireReglages(file: string): Record<string, unknown> {
  if (!existsSync(file)) return {};
  const texte = readFileSync(file, "utf8").replace(/^\uFEFF/, "");
  if (!texte.trim()) return {};
  let lu: unknown;
  try {
    lu = JSON.parse(texte);
  } catch (e) {
    throw new Error(`${file} ne se lit pas (${(e as Error).message}) : rien n'a été changé`);
  }
  if (!lu || typeof lu !== "object" || Array.isArray(lu)) throw new Error(`${file} n'a pas la forme attendue : rien n'a été changé`);
  return lu as Record<string, unknown>;
}

export function ecrireReglages(file: string, text: string): void {
  mkdirSync(dirname(file), { recursive: true });
  const tmp = `${file}.hud-${process.pid}-${randomBytes(4).toString("hex")}.tmp`;
  try {
    writeFileSync(tmp, text, "utf8");
    if (existsSync(file)) copyFileSync(file, file + ".hud-avant");
    renameSync(tmp, file);
  } catch (e) {
    rmSync(tmp, { force: true });
    throw e;
  }
}

/**
 * Écrire un fichier qui est à HUD et porte un secret : lisible de l'utilisateur seul, à côté puis renommé, et sans copie
 * de l'ancien (elle garderait un jeton retiré).
 */
export function ecrirePrive(file: string, text: string): void {
  mkdirSync(dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}-${randomBytes(4).toString("hex")}.tmp`;
  try {
    writeFileSync(tmp, text, { encoding: "utf8", mode: 0o600 });
    try {
      chmodSync(tmp, 0o600);
    } catch {
      /* Windows : les droits du dossier de l'utilisateur suffisent */
    }
    renameSync(tmp, file);
  } catch (e) {
    rmSync(tmp, { force: true });
    throw e;
  }
}
