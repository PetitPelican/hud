// Le logo choisi dans les réglages, gardé par le service pour que tout ce qui
// n'est pas la page le suive : l'icône de la fenêtre et de la barre des tâches,
// les raccourcis, la zone de notification (demande de l'humain, 28/12 : « le
// faire changer de partout »). Un seul fichier, lu par le veilleur d'icône et
// par l'application de bureau ; la page l'écrit quand le réglage change.
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { dirname, join } from "node:path";

export type LogoChoisi = "large" | "inline";
export const LOGO_DU_SERVICE: LogoChoisi = "inline"; // le défaut depuis le 29/12
export const estLogo = (v: unknown): v is LogoChoisi => v === "large" || v === "inline";

export const fichierApparence = (dataDir: string): string => join(dataDir, "apparence.json");

/**
 * Le logo d'un texte de réglage ; `null` s'il n'y en a pas, ou s'il est illisible. Un contour sans `choisi` date
 * d'avant le 29/12, quand la page donnait au service son défaut comme un choix : il ne compte pas, et qui n'a
 * jamais choisi suit le défaut. Le veilleur d'icône applique la même règle.
 */
export function lireLogo(texte: string | null): LogoChoisi | null {
  if (!texte) return null;
  try {
    const r = JSON.parse(texte) as { logo?: unknown; choisi?: unknown };
    return r.logo === "inline" || (r.logo === "large" && r.choisi === true) ? r.logo : null;
  } catch {
    return null;
  }
}

/** Le logo gardé, `null` tant que personne ne l'a choisi. */
export function logoGarde(dataDir: string): LogoChoisi | null {
  const f = fichierApparence(dataDir);
  try {
    return existsSync(f) ? lireLogo(readFileSync(f, "utf8")) : null;
  } catch {
    return null;
  }
}

/** Garde le logo que l'humain a choisi : écrit à côté puis mis en place d'un seul renommage, jamais lu à moitié. */
export function garderLogo(dataDir: string, logo: LogoChoisi): void {
  const f = fichierApparence(dataDir);
  mkdirSync(dirname(f), { recursive: true });
  const tmp = `${f}.${process.pid}-${randomBytes(4).toString("hex")}.tmp`;
  try {
    writeFileSync(tmp, JSON.stringify({ logo, choisi: true }) + "\n", "utf8");
    renameSync(tmp, f);
  } catch (e) {
    rmSync(tmp, { force: true });
    throw e;
  }
}
