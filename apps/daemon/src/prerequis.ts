// Ce que le harnais demande au poste avant un premier agent : Python 3.9 ou plus, et Git.
import { execFile } from "node:child_process";
import type { Prerequis } from "../../../packages/protocol/src/aide.ts";
import { candidatsPython } from "./harnais.ts";
import { rafraichirPath } from "./poste-path.ts";
import { chercherGit } from "./programmes.ts";

export type Sondes = {
  /** Avant de regarder : reprend le PATH du poste, pour voir ce qui vient d'être installé. */
  rafraichir?: () => Promise<void>;
  /** Un Python, ou plusieurs dans l'ordre de préférence. */
  python: () => string | string[] | null;
  git: () => string | null;
  /** « 3.12 », ou null si le programme ne répond pas. */
  version: (python: string) => Promise<string | null>;
};

export const POSTE: Sondes = {
  rafraichir: () => rafraichirPath(),
  python: () => candidatsPython(),
  git: () => chercherGit(process.env.PATH ?? ""),
  version: (python) =>
    new Promise((fini) =>
      execFile(python, ["-I", "-S", "-c", "import sys;print('%d.%d' % sys.version_info[:2])"], { timeout: 8_000, windowsHide: true }, (erreur, sortie) =>
        fini(erreur ? null : (/^(\d+\.\d+)\s*$/.exec(sortie)?.[1] ?? null)),
      ),
    ),
};

export async function lirePrerequis(sondes: Sondes = POSTE): Promise<Prerequis> {
  return (await chercherPoste(sondes)).prerequis;
}

/** Les prérequis, et le Python retenu pour lancer le paquet (`null` si aucun ne convient). */
export async function chercherPoste(sondes: Sondes = POSTE): Promise<{ prerequis: Prerequis; python: string | null }> {
  await sondes.rafraichir?.();
  const git = sondes.git() ? ("ok" as const) : ("absent" as const);
  const trouves = [sondes.python() ?? []].flat();
  if (!trouves.length) return { prerequis: { python: { etat: "absent", version: null }, git }, python: null };
  // Un Python trop vieux ou muet ne cache pas un bon, installé à côté depuis.
  let ancien: string | null = null;
  for (const chemin of trouves) {
    const version = await sondes.version(chemin);
    if (!version) continue;
    const [majeur = 0, mineur = 0] = version.split(".").map(Number);
    if (majeur > 3 || (majeur === 3 && mineur >= 9)) return { prerequis: { python: { etat: "ok", version }, git }, python: chemin };
    ancien ??= version;
  }
  return { prerequis: { python: ancien ? { etat: "ancien", version: ancien } : { etat: "muet", version: null }, git }, python: null };
}
