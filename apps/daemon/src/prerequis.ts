// Ce que le harnais demande au poste avant un premier agent : Python 3.9 ou plus, et Git.
import { execFile } from "node:child_process";
import type { Prerequis } from "../../../packages/protocol/src/aide.ts";
import { findPython } from "./harnais.ts";
import { chercherGit } from "./programmes.ts";

export type Sondes = {
  python: () => string | null;
  git: () => string | null;
  /** « 3.12 », ou null si le programme ne répond pas. */
  version: (python: string) => Promise<string | null>;
};

const POSTE: Sondes = {
  python: findPython,
  git: () => chercherGit(process.env.PATH ?? ""),
  version: (python) =>
    new Promise((fini) =>
      execFile(python, ["-I", "-S", "-c", "import sys;print('%d.%d' % sys.version_info[:2])"], { timeout: 8_000, windowsHide: true }, (erreur, sortie) =>
        fini(erreur ? null : (/^(\d+\.\d+)\s*$/.exec(sortie)?.[1] ?? null)),
      ),
    ),
};

export async function lirePrerequis(sondes: Sondes = POSTE): Promise<Prerequis> {
  const git = sondes.git() ? ("ok" as const) : ("absent" as const);
  const chemin = sondes.python();
  if (!chemin) return { python: { etat: "absent", version: null }, git };
  const version = await sondes.version(chemin);
  if (!version) return { python: { etat: "muet", version: null }, git };
  const [majeur = 0, mineur = 0] = version.split(".").map(Number);
  return { python: { etat: majeur > 3 || (majeur === 3 && mineur >= 9) ? "ok" : "ancien", version }, git };
}
