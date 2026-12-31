// Ce qu'on sait d'un dossier avant de le mettre à la Corbeille, et les cas où le service refuse. Lecture seule.
import { execFile } from "node:child_process";
import { existsSync, lstatSync } from "node:fs";
import { lstat, readdir } from "node:fs/promises";
import { join, resolve } from "node:path";
import type { LectureSuppression, Project } from "../../../packages/protocol/src/index.ts";
import { cheminReel, cleSansCasse, memeDossier } from "./dossier.ts";
import { aMemoire, estMembreDEquipe, type GardeDossiers, rattachesDe } from "./dossiers.ts";
import { isInsideRoots } from "./harnais.ts";
import { envGit, gitDuPoste } from "./programmes.ts";
import { dernierEnvoi, lisChoix } from "./sauvegarde.ts";

export type Contexte = {
  roots: string[];
  projets: Project[];
  maison: string;
  /** Le dossier des données de HUD et celui de son programme : ni eux ni ce qui les porte ne partent. */
  donnees: string;
  programme: string;
  garde: GardeDossiers;
};

const dedans = (p: string, parent: string) => cleSansCasse(p).startsWith(cleSansCasse(parent) + "/");
const porte = (dossier: string, autre: string) => memeDossier(dossier, autre) || dedans(autre, dossier);

/** La raison de refuser ce dossier d'après sa place ; `null` : rien ne s'y oppose. */
export function refusDePlace(cwd: string, c: Contexte): string | null {
  const abs = resolve(cwd);
  let lien: boolean;
  try {
    lien = lstatSync(abs).isSymbolicLink();
  } catch {
    return "Ce dossier n'existe plus.";
  }
  if (lien) return "Ce dossier est un lien vers un autre endroit : HUD ne le supprime pas.";
  if (c.roots.some((r) => porte(abs, r))) return "C'est un dossier de départ de HUD, qui porte tous les autres.";
  if (porte(abs, c.maison)) return "C'est ton dossier personnel, ou il le contient.";
  if (porte(abs, c.donnees) || porte(abs, c.programme) || dedans(abs, c.donnees) || dedans(abs, c.programme)) return "C'est le dossier de HUD lui-même.";
  if (!isInsideRoots(abs, c.roots) || !c.projets.some((p) => memeDossier(p.path, abs))) return "HUD ne montre pas ce dossier : il ne le supprime pas.";
  if (Object.keys(c.garde.rattaches).some((d) => memeDossier(d, abs))) return "Ce dossier est rattaché à un agent : détache-le d'abord.";
  if (c.projets.some((p) => dedans(p.path, abs))) return "Ce dossier contient d'autres agents ou d'autres projets : supprime-les d'abord.";
  return null;
}

const MAX_ENTREES = 300_000;
/** Au-delà, la Corbeille de Windows ne sait plus ranger un fichier. */
const MAX_CHEMIN = 259;

export type Mesure = { fichiers: number; octets: number; refus: string | null };

/** Compte les fichiers sans suivre les liens, et cherche un autre agent ou un autre projet rangé dedans. */
export async function mesurer(dossier: string, plateforme: NodeJS.Platform = process.platform): Promise<Mesure> {
  const m: Mesure = { fichiers: 0, octets: 0, refus: null };
  const aVoir: { chemin: string; a_part: boolean }[] = [{ chemin: dossier, a_part: false }];
  let vus = 0;
  while (aVoir.length) {
    const { chemin, a_part } = aVoir.pop()!;
    let entrees;
    try {
      entrees = await readdir(chemin, { withFileTypes: true });
    } catch {
      return { ...m, refus: "Une partie de ce dossier ne se lit pas : HUD ne supprime pas ce qu'il n'a pas pu voir." };
    }
    // Les paquets installés et les dossiers cachés ne sont ni des agents ni des projets à toi.
    if (!a_part && chemin !== dossier) {
      if (existsSync(join(chemin, ".git"))) return { ...m, refus: "Ce dossier contient d'autres projets : supprime-les d'abord." };
      if (existsSync(join(chemin, "CLAUDE.md")) && (aMemoire(chemin) || estMembreDEquipe(chemin))) return { ...m, refus: "Ce dossier contient d'autres agents : supprime-les d'abord." };
    }
    for (const e of entrees) {
      if (++vus > MAX_ENTREES) return { ...m, refus: "Ce dossier est trop gros pour être vérifié : supprime-le à la main." };
      const p = join(chemin, e.name);
      if (plateforme === "win32" && p.length > MAX_CHEMIN) return { ...m, refus: "Certains chemins sont trop longs pour la Corbeille." };
      if (e.isDirectory()) aVoir.push({ chemin: p, a_part: a_part || e.name === "node_modules" || e.name.startsWith(".") });
      else {
        m.fichiers++;
        if (!e.isSymbolicLink()) m.octets += (await lstat(p).catch(() => null))?.size ?? 0;
      }
    }
  }
  return m;
}

function git(cwd: string, args: string[]): Promise<string | null> {
  return new Promise((ok) => {
    // Sans surveillant de fichiers : un dépôt ne fait tourner aucun programme à lui pour cette lecture.
    execFile(gitDuPoste(), ["-c", "core.fsmonitor=false", ...args], { cwd, timeout: 15_000, maxBuffer: 8 * 1024 * 1024, windowsHide: true, env: envGit() }, (err, out) => ok(err ? null : String(out)));
  });
}

/** Ce qui ne se retrouverait nulle part ailleurs. `null` : aucun historique ici. */
export async function historique(dossier: string): Promise<LectureSuppression["git"]> {
  if ((await git(dossier, ["rev-parse", "--is-inside-work-tree"]))?.trim() !== "true") return null;
  const [etat, commits, distants] = await Promise.all([
    git(dossier, ["status", "--porcelain=v1", "-uall", "-z", "--", "."]),
    git(dossier, ["log", "--branches", "--not", "--remotes", "--format=%H", "--", "."]),
    git(dossier, ["remote", "-v"]),
  ]);
  const adresses = (distants ?? "").trim();
  return {
    nonEnregistres: (etat ?? "").split("\0").filter((l) => l.length > 3).length,
    nonEnvoyes: (commits ?? "").split("\n").filter(Boolean).length,
    ailleurs: !adresses ? "nulle-part" : /github\.com/i.test(adresses) ? "github" : "autre",
  };
}

/** Sa place dans la sauvegarde : la copie nomme un agent ou une équipe par son chemin depuis l'atelier. */
export function dansLaSauvegarde(dossier: string, roots: string[], donnees: string): LectureSuppression["sauvegarde"] {
  const racine = roots[0];
  if (!racine) return "non";
  const rel = cheminReel(dossier).slice(cheminReel(racine).length + 1).replace(/\\/g, "/");
  if (!lisChoix(donnees).some((k) => rel === k || rel.startsWith(k + "/"))) return "non";
  return dernierEnvoi(donnees) ? "envoyee" : "choisie";
}

export const rattachesGardes = (dossier: string, c: Contexte): number => rattachesDe(dossier, c.garde).length;
