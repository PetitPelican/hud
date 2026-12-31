// Le fichier de clé que l'humain a téléchargé de GitHub, quand il reprend une app déjà créée. Seul le processus de
// l'envoi le lit ; la fenêtre n'en donne que le chemin. Il est effacé une fois la clé chiffrée sur le poste.
// Aucune erreur ne sort d'ici : un message pourrait porter un morceau du fichier.
import { lstatSync, readFileSync, unlinkSync } from "node:fs";
import { isAbsolute } from "node:path";
import { lireCle } from "./github.ts";

/** Une clé de GitHub tient en deux mille caractères environ. */
const TAILLE_MAX = 10_000;
/** Une clé privée et rien d'autre : effacer le fichier ne doit rien emporter avec elle. */
const SEULE = /^-----BEGIN (RSA )?PRIVATE KEY-----\r?\n[A-Za-z0-9+/=\r\n]+-----END \1PRIVATE KEY-----\s*$/;

/** Le contenu, si c'est un vrai fichier (ni dossier, ni raccourci) de taille plausible. */
function contenu(chemin: string): string | null {
  try {
    const s = lstatSync(chemin);
    return isAbsolute(chemin) && s.isFile() && s.size <= TAILLE_MAX ? readFileSync(chemin, "utf8") : null;
  } catch {
    return null;
  }
}

/** La clé que porte ce fichier, ou `null`. */
export function lireFichierCle(chemin: string): string | null {
  const t = contenu(chemin);
  return t !== null && SEULE.test(t) ? lireCle(t) : null;
}

/** Efface le fichier seulement s'il porte encore exactement cette clé ; `false` : il est resté, à dire à l'humain. */
export function effacerFichierCle(chemin: string, cle: string): boolean {
  if (contenu(chemin) !== cle) return false;
  try {
    unlinkSync(chemin);
    return true;
  } catch {
    return false;
  }
}
