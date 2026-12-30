// Écrire la todo pendant que l'agent y écrit peut-être : relire juste avant, et ne jamais remplacer un contenu qu'on
// n'a pas lu. Le fichier est d'abord écarté d'un renommage (ce qui vient d'y être posé part avec lui et se compare),
// puis le neuf est posé par un lien, qui refuse d'écraser ce qu'un autre aurait créé entre-temps.
import { randomBytes } from "node:crypto";
import { chmodSync, copyFileSync, constants, existsSync, linkSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

const ECARTE = ".hud-deplace";
const OCCUPE = new Set(["EPERM", "EBUSY", "EACCES"]);
const code = (e: unknown) => (e as NodeJS.ErrnoException).code ?? "";
const attendre = (ms: number) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

/** Windows refuse un instant de toucher un fichier qu'un autre programme tient : on repasse. */
function insister<T>(f: () => T): T {
  for (let i = 0; ; i++) {
    try {
      return f();
    } catch (e) {
      if (i >= 40 || !OCCUPE.has(code(e))) throw e;
      attendre(5);
    }
  }
}

/** Pose `source` à `cible` sans jamais écraser ; `false` si la cible existe. */
function poser(source: string, cible: string): boolean {
  try {
    insister(() => linkSync(source, cible));
  } catch (e) {
    if (code(e) === "EEXIST") return false;
    // Un disque sans liens durs : la copie refuse aussi d'écraser.
    if (!["ENOSYS", "ENOTSUP", "EXDEV", "EPERM"].includes(code(e))) throw e;
    try {
      copyFileSync(source, cible, constants.COPYFILE_EXCL);
    } catch (e2) {
      if (code(e2) === "EEXIST") return false;
      throw e2;
    }
  }
  return true;
}

/** Un arrêt au milieu d'une écriture laisse le fichier écarté : on le remet à sa place. */
function reprendre(chemin: string): void {
  if (!existsSync(chemin) && existsSync(chemin + ECARTE)) insister(() => renameSync(chemin + ECARTE, chemin));
}

export function lireTexte(chemin: string): string | null {
  reprendre(chemin);
  let octets: Buffer;
  try {
    octets = insister(() => readFileSync(chemin));
  } catch (e) {
    if (code(e) === "ENOENT") return null;
    throw e;
  }
  return decoder(octets);
}

function decoder(octets: Buffer): string {
  try {
    return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(octets);
  } catch {
    throw new Error("la liste n'est pas en UTF-8 : rien n'a été modifié");
  }
}

/**
 * Réécrit `chemin` par `changer`, rejoué sur la version neuve tant que le fichier bouge sous nos pieds. `changer` reçoit
 * `""` pour un fichier absent ; s'il lève, rien n'est écrit. Rend l'avant et l'après réellement posés.
 */
export function reecrire<T>(chemin: string, changer: (texte: string) => { texte: string; rendu: T }, essais = 50): { avant: string; apres: string; rendu: T } {
  const ecarte = chemin + ECARTE;
  for (let essai = 0; essai < essais; essai++) {
    reprendre(chemin);
    const avant = existsSync(chemin) ? insister(() => readFileSync(chemin)) : null;
    const texte = avant ? decoder(avant) : "";
    const { texte: apres, rendu } = changer(texte);
    if (apres === texte) return { avant: texte, apres, rendu };
    mkdirSync(dirname(chemin), { recursive: true });
    const tmp = `${chemin}.hud-${process.pid}-${randomBytes(4).toString("hex")}.tmp`;
    try {
      writeFileSync(tmp, apres, "utf8");
      if (!avant) {
        if (poser(tmp, chemin)) return { avant: texte, apres, rendu };
        continue;
      }
      chmodSync(tmp, statSync(chemin).mode);
      if (!insister(() => readFileSync(chemin)).equals(avant)) continue;
      insister(() => renameSync(chemin, ecarte));
      const pris = () => insister(() => readFileSync(ecarte));
      // Comparé avant de rien poser : publier un contenu déjà dépassé, même un instant, le ferait relire et recopier.
      if (!pris().equals(avant)) {
        rendre(ecarte, chemin);
        continue;
      }
      let pose: boolean;
      try {
        pose = poser(tmp, chemin);
      } catch (e) {
        rendre(ecarte, chemin);
        throw e;
      }
      if (!pose) {
        // Un autre a recréé le fichier : le sien reste. S'il n'a pas le début de la liste, il n'a fait qu'ajouter à un
        // fichier qu'il croyait neuf : ses lignes reviennent à la suite des anciennes.
        const sien = decoder(insister(() => readFileSync(chemin)));
        const premiere = texte.split("\n").find((l) => l.trim()) ?? "";
        if (!sien.includes(premiere.trim())) {
          writeFileSync(tmp, decoder(pris()) + sien, "utf8");
          insister(() => renameSync(tmp, chemin));
        }
        insister(() => rmSync(ecarte));
        continue;
      }
      if (!pris().equals(avant)) {
        // Écrit en place dans l'ancien pendant la pose : c'est lui le plus neuf, il reprend sa place et le geste s'y rejoue.
        if (decoder(insister(() => readFileSync(chemin))) === apres) insister(() => renameSync(ecarte, chemin));
        else insister(() => renameSync(ecarte, chemin + ".hud-avant"));
        continue;
      }
      insister(() => rmSync(ecarte));
      return { avant: texte, apres, rendu };
    } finally {
      rmSync(tmp, { force: true });
    }
  }
  throw new Error("la liste change sans arrêt : rien n'a été modifié, réessaie dans un instant");
}

/** Remet le fichier écarté ; si un autre l'a recréé sans tout reprendre, l'écarté est gardé à côté plutôt que perdu. */
function rendre(ecarte: string, chemin: string): void {
  if (poser(ecarte, chemin)) return insister(() => rmSync(ecarte));
  const sien = new Set(insister(() => readFileSync(chemin, "utf8")).split("\n"));
  if (insister(() => readFileSync(ecarte, "utf8")).split("\n").every((l) => sien.has(l))) insister(() => rmSync(ecarte));
  else insister(() => renameSync(ecarte, chemin + ".hud-avant"));
}
