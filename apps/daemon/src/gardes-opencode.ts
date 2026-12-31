// Les gardes du harnais chez OpenCode : ce qui y est posé, le témoin de leur dernier chargement, et la commande du
// paquet qui les pose ou les enlève. Contrat du paquet 1.5.0 (`py/opencode.py`) : la pose vaut pour tous les agents
// OpenCode de la session du poste, et un module qui ne se charge pas laisse tout passer sans un mot.
import { readFileSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import type { HarnaisOpenCode } from "../../../packages/protocol/src/index.ts";

type Env = Record<string, string | undefined>;

/** La version que porte un dossier du paquet ; `null` : elle ne se lit pas. */
export function versionDe(racine: string): string | null {
  try {
    const v = (JSON.parse(readFileSync(join(racine, ".claude-plugin", "plugin.json"), "utf8")) as { version?: unknown }).version;
    return typeof v === "string" && v ? v : null;
  } catch {
    return null;
  }
}

const maison = (env: Env): string => env.USERPROFILE && process.platform === "win32" ? env.USERPROFILE : env.HOME || homedir();

/** Le dossier de configuration d'OpenCode, comme le paquet le calcule. */
const dossierOpencode = (env: Env): string => join(env.XDG_CONFIG_HOME || join(maison(env), ".config"), "opencode");

/** La copie du paquet posée chez OpenCode. */
export const copiePosee = (env: Env): string => join(dossierOpencode(env), "harnais");

export function etatOpencode(env: Env): HarnaisOpenCode {
  // Le chargeur s'écrit en dernier à la pose : sa date est celle de la pose.
  const chargeur = statSync(join(dossierOpencode(env), "plugins", "harnais.ts"), { throwIfNoEntry: false });
  const posee = chargeur ? (versionDe(copiePosee(env)) ?? "?") : null;
  let temoin: HarnaisOpenCode["temoin"] = null;
  let temoinIllisible = false;
  try {
    // Le paquet écrit son témoin sous HOME d'abord, sous Windows aussi.
    const lu = JSON.parse(readFileSync(join(env.HOME || maison(env), ".claude", "opencode", "temoin.json"), "utf8")) as Record<string, unknown>;
    const { quand, version, dossier } = lu;
    if (typeof quand === "string" && typeof version === "string" && typeof dossier === "string") temoin = { quand, version, dossier };
    else temoinIllisible = true;
  } catch (e) {
    temoinIllisible = (e as NodeJS.ErrnoException).code !== "ENOENT";
  }
  // Le témoin survit à un retrait : antérieur à la pose, il ne prouve rien. Il est daté à la seconde.
  const depuis = chargeur !== undefined && temoin !== null && Date.parse(temoin.quand) >= Math.floor(chargeur.mtimeMs / 1000) * 1000;
  return { posee, temoin, temoinIllisible, chargee: depuis && temoin?.version === posee };
}
