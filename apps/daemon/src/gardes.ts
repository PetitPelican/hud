// Les gardes du harnais dans le dossier d'un agent : Claude les charge-t-il, sur le compte qu'il prend ?
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { versionPrise } from "./version-chargee.ts";

/** Ce qu'un fichier de réglages dit du paquet ; `undefined` : rien, ou il ne se lit pas. */
function dit(fichier: string): boolean | undefined {
  try {
    const lu = JSON.parse(readFileSync(fichier, "utf8").replace(/^\uFEFF/, "")) as { enabledPlugins?: Record<string, unknown> };
    const v = lu.enabledPlugins?.["harnais@atelier"];
    return typeof v === "boolean" ? v : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Le paquet est activé pour ce dossier (le réglage local l'emporte sur celui du dossier, qui l'emporte sur celui du
 * compte) ET inscrit au registre de ce compte. L'un sans l'autre : Claude ne charge rien, sans rien dire.
 * `compte` : le dossier du compte Claude ; vide : celui de la machine.
 */
export function gardesActives(cwd: string, compte: string): boolean {
  const active =
    dit(join(cwd, ".claude", "settings.local.json")) ??
    dit(join(cwd, ".claude", "settings.json")) ??
    dit(join(compte || join(homedir(), ".claude"), "settings.json"));
  return active === true && versionPrise(cwd, compte) !== null;
}
