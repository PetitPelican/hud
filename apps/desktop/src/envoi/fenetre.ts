// La fenêtre de l'envoi : une vraie fenêtre de Windows, dessinée par un script fixe. Ce qu'elle montre lui
// arrive par son entrée standard ; ses clics reviennent par sa sortie. Le code de GitHub n'existe donc ni dans
// une page, ni dans une adresse, ni dans un argument.
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { iconesBureau } from "../plan.ts";
import type { Ecran, Fenetre } from "./parcours.ts";

/** Sans aucun geste pendant ce temps, la fenêtre se ferme : un envoi oublié ne reste pas ouvert. */
export const ATTENTE_MS = 15 * 60_000;

/**
 * Un nom de dépôt ou d'app (« moi/agents-memory ») passe entier à la ligne : un liant invisible suit chaque barre et
 * chaque tiret, où la fenêtre couperait. Un nom plus long que la ligne se coupe quand même.
 */
export const entier = (s: string): string => s.replace(/(?<=\S)([/-])(?=\S)/g, "$1\u2060");

export function ouvrirFenetre(): Fenetre & { devant: () => void; fermer: () => void } {
  const ps = join(process.env.SystemRoot ?? "C:\\Windows", "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
  if (process.platform !== "win32" || !existsSync(ps)) throw new Error("la fenêtre d'envoi n'existe pas encore sur ce système");
  const assets = join(import.meta.dirname, "..", "..", "assets");
  // Toujours l'inline, dans la barre de titre comme dans l'écran (demandé le 29/12) : un seul logo par fenêtre.
  const icones = iconesBureau(assets, "inline", "win32", "");
  const p = spawn(ps, ["-NoProfile", "-NoLogo", "-STA", "-ExecutionPolicy", "Bypass", "-File", join(import.meta.dirname, "fenetre.ps1"), "-Icone", icones.fenetre, "-Polices", join(assets, "polices")], { windowsHide: true, stdio: ["pipe", "pipe", "ignore"] });
  const ferme = new AbortController();
  let n = 0;
  let saisie = "";
  let attente: ((id: string) => void) | null = null;
  let minuteur: NodeJS.Timeout | undefined;
  // Les guillemets ne se séparent pas de leur mot en fin de ligne.
  const dire = (o: unknown) => void (p.stdin.writable && p.stdin.write(JSON.stringify(o).replaceAll("« ", "«\u00a0").replaceAll(" »", "\u00a0»") + "\n"));
  const rearmer = () => {
    clearTimeout(minuteur);
    minuteur = setTimeout(() => p.stdin.end(), ATTENTE_MS);
    minuteur.unref();
  };
  p.stdin.on("error", () => {}); // la fenêtre vient de se fermer : `close` le dit
  p.on("error", () => ferme.abort());
  p.on("close", () => ferme.abort());
  let reste = "";
  p.stdout.on("data", (d: Buffer) => {
    reste += d.toString("utf8");
    const lignes = reste.split("\n");
    reste = lignes.pop()!;
    for (const l of lignes) {
      // Ce que porte le champ, envoyé juste avant le clic ; borné, et sans espace : c'est un identifiant.
      const v = /^champ (\d+) (\S{0,200})\s*$/.exec(l);
      if (v && Number(v[1]) === n) saisie = v[2]!;
      // « numéro d'écran » puis « bouton » : un clic parti d'un écran déjà remplacé ne compte pas.
      const m = /^clic (\d+) ([a-z]+)\s*$/.exec(l);
      if (!m || Number(m[1]) !== n) continue;
      rearmer();
      attente?.(m[2]!);
    }
  });
  rearmer();
  return {
    signal: ferme.signal,
    saisie: () => saisie,
    montrer: (e: Ecran) => {
      n++;
      saisie = "";
      rearmer();
      const total = e.fichiers?.length ?? 0;
      dire({ n, ton: "neutre", etapes: [], fichiers: [], boutons: [], ...e, titre: entier(e.titre), texte: (e.texte ?? []).map(entier), faits: (e.faits ?? []).map(([l, v]) => [l, entier(v)]), ...(e.garde ? { garde: entier(e.garde) } : {}), voir: total > 1 ? `Voir les ${total} fichiers` : "Voir le fichier" });
    },
    clic: (arret) =>
      new Promise((ok, ko) => {
        const signal = arret ? AbortSignal.any([ferme.signal, arret]) : ferme.signal;
        const stop = () => {
          attente = null;
          ko(new Error("fenêtre fermée"));
        };
        if (signal.aborted) return stop();
        signal.addEventListener("abort", stop, { once: true });
        attente = (id) => {
          attente = null;
          signal.removeEventListener("abort", stop);
          ok(id);
        };
      }),
    finir: () =>
      new Promise((ok) => {
        if (ferme.signal.aborted) return ok();
        ferme.signal.addEventListener("abort", () => ok(), { once: true });
        attente = () => p.stdin.end();
      }),
    devant: () => dire({ devant: true }),
    fermer: () => void p.stdin.end(),
  };
}
