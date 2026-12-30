// Un dossier a plusieurs écritures : un lien, une jonction, un nom court de Windows (`RUNNER~1`), une autre casse,
// `/var` qui mène à `/private/var` sur Mac. Comparer deux dossiers passe toujours par ici.
import { realpathSync } from "node:fs";
import { resolve } from "node:path";

/** Le vrai chemin, tel que le système l'écrit ; un dossier disparu garde le chemin qu'on lui connaît. */
export function cheminReel(p: string): string {
  try {
    return realpathSync.native(p); // la version sans « native » laisse les noms courts de Windows
  } catch {
    return resolve(p);
  }
}

/** Clé stable d'un dossier : la même pour toutes ses écritures. */
export function cleDossier(p: string): string {
  const abs = cheminReel(p).replace(/\\/g, "/").replace(/\/+$/, "");
  return process.platform === "win32" ? abs.toLowerCase() : abs;
}

/** Clé pour comparer à un chemin écrit par un autre programme, dont la casse n'est pas sûre, sur aucun système. */
export const cleSansCasse = (p: string): string => cleDossier(p).toLowerCase();

export const memeDossier = (a: string, b: string): boolean => a === b || cleDossier(a) === cleDossier(b);
