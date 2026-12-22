// Réécrire un fichier de réglages d'un autre programme (le settings.json de Claude) : écrit à côté puis mis en
// place d'un seul renommage, pour qu'une coupure ne le laisse jamais à moitié, et l'ancien gardé sous
// `<nom>.hud-avant` (audit d'Archi, 22/12).
import { copyFileSync, existsSync, mkdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { dirname } from "node:path";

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
