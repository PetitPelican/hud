// Le CTO, le premier agent : son dossier, sa consigne, et ce qui dit que ses gardes sont là.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { DOSSIER_GUIDE } from "./aide-lecture.ts";
import { inspectAgentHarnais } from "./harnais.ts";
import { versionPrise } from "./version-chargee.ts";

export const NOM_CTO = "CTO";
/** Le réglage qui retient le CTO créé par HUD : il reste après sa suppression, pour qu'il ne revienne pas seul. */
export const CLE_CTO = "cto";
/**
 * `preuve` : un de ses agents a annoncé avoir chargé le paquet, depuis que celui-ci est posé. `pose` : la pose par
 * HUD, en route ou ratée. `attente` : ses commandes ont réussi, la preuve est attendue.
 */
export type CtoGarde = { dossier: string; preuve?: true; pose?: { etat: "en_cours" } | { etat: "echec"; raison: string }; attente?: true };

/** Le mode Manuel, sous le nom que lui donnent les agents. */
export const MANUEL = "default";
export const CTO_EN_MANUEL = "le CTO reste en mode Manual tant que les gardes du harnais ne sont pas posées dans son dossier";

/** Les gardes sont là quand son dossier déclare le paquet ET que le paquet y est inscrit. */
export function gardesPosees(dossier: string, dossierClaude?: string): boolean {
  return inspectAgentHarnais(dossier, NOM_CTO, null).harnaisDeclared && versionPrise(dossier, dossierClaude) !== null;
}

/** Des réglages de Claude laissent-ils déjà partir une commande sans demander ? Illisibles : on le suppose. */
export function commandesPermises(fichiers: string[]): boolean {
  return fichiers.some((f) => {
    if (!existsSync(f)) return false;
    try {
      const allow = (JSON.parse(readFileSync(f, "utf8")) as { permissions?: { allow?: unknown } }).permissions?.allow;
      return Array.isArray(allow) && allow.some((r) => typeof r === "string" && /^(Bash|PowerShell|\*)/.test(r));
    } catch {
      return true;
    }
  });
}

/**
 * Sa consigne, avant comme après la pose : ce qui suit la ligne « --- » du fichier embarqué, puis les deux lignes
 * que HUD relit à chaque départ. « carte » : chaque commande montre une demande d'autorisation.
 */
export function consigneCto(etat: { harnais: boolean; carte: boolean }, dossier: string = DOSSIER_GUIDE): string {
  const brut = readFileSync(join(dossier, "aide", "cto-demarrage.md"), "utf8").replace(/\r\n/g, "\n");
  const coupe = brut.indexOf("\n---\n");
  if (coupe < 0) throw new Error("la consigne du CTO n'a pas sa ligne « --- »");
  return `${brut.slice(coupe + 5).trim()}\n\nHARNAIS : ${etat.harnais ? "en place" : "absent"}\nACCORD : ${etat.carte ? "carte" : "écrit"}`;
}
