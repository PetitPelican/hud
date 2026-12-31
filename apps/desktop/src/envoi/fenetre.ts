// La fenêtre de l'envoi : une vraie fenêtre de Windows, dessinée par un script fixe. Ce qu'elle montre lui
// arrive par son entrée standard ; ses clics reviennent par sa sortie. Aucun secret n'y passe.
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { APP_ID, iconesBureau } from "../plan.ts";
import type { Ecran, Fenetre, Saisie } from "./parcours.ts";

/** Sans aucun geste pendant ce temps, la fenêtre se ferme : un envoi oublié ne reste pas ouvert. */
export const ATTENTE_MS = 15 * 60_000;

/**
 * Un nom de dépôt ou d'app (« moi/agents-memory ») passe entier à la ligne : un liant invisible suit chaque barre et
 * chaque tiret, où la fenêtre couperait. Un nom plus long que la ligne se coupe quand même.
 */
export const entier = (s: string): string => s.replace(/(?<=\S)([/-])(?=\S)/g, "$1\u2060");

/**
 * Une ligne de la fenêtre : « numéro d'écran » puis « bouton », et pour un choix de fichier le numéro écrit et le
 * chemin, en JSON base64. Rien d'autre n'en est repris ; une ligne d'une autre forme ne compte pas.
 */
export function lireClic(ligne: string): { n: number; id: string; saisie: Saisie | null } | null {
  const m = /^clic (\d+) ([a-z]+)(?: ([A-Za-z0-9+/]+={0,2}))?\s*$/.exec(ligne);
  if (!m) return null;
  const clic = { n: Number(m[1]), id: m[2]! };
  if (!m[3]) return { ...clic, saisie: null };
  try {
    const o = JSON.parse(Buffer.from(m[3], "base64").toString("utf8")) as { id?: unknown; chemin?: unknown } | null;
    if (typeof o?.id !== "string" || !/^[0-9]{0,12}$/.test(o.id) || typeof o.chemin !== "string") return null;
    return { ...clic, saisie: { id: o.id, chemin: o.chemin } };
  } catch {
    return null;
  }
}

export function ouvrirFenetre(): Fenetre & { devant: () => void; fermer: () => void } {
  const ps = join(process.env.SystemRoot ?? "C:\\Windows", "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
  if (process.platform !== "win32" || !existsSync(ps)) throw new Error("la fenêtre d'envoi n'existe pas encore sur ce système");
  const assets = join(import.meta.dirname, "..", "..", "assets");
  // Toujours l'inline, dans la barre de titre comme dans l'écran (demandé le 29/12) : un seul logo par fenêtre.
  const icones = iconesBureau(assets, "inline", "win32", "");
  const p = spawn(ps, ["-NoProfile", "-NoLogo", "-STA", "-ExecutionPolicy", "Bypass", "-File", join(import.meta.dirname, "fenetre.ps1"), "-Icone", icones.fenetre, "-Polices", join(assets, "polices"), "-Identite", APP_ID], { windowsHide: true, stdio: ["pipe", "pipe", "ignore"] });
  const ferme = new AbortController();
  let n = 0;
  let attente: ((id: string) => void) | null = null;
  let saisie: Saisie | null = null;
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
      // Un clic parti d'un écran déjà remplacé ne compte pas.
      const c = lireClic(l);
      if (!c || c.n !== n) continue;
      rearmer();
      saisie = c.saisie;
      attente?.(c.id);
    }
  });
  rearmer();
  return {
    signal: ferme.signal,
    montrer: (e: Ecran) => {
      n++;
      rearmer();
      const total = e.fichiers?.length ?? 0;
      dire({ n, ton: "neutre", etapes: [], fichiers: [], boutons: [], ...e, titre: entier(e.titre), texte: (e.texte ?? []).map(entier), faits: (e.faits ?? []).map(([l, v]) => [l, entier(v)]), ...(e.garde ? { garde: entier(e.garde) } : {}), voir: total > 1 ? `Voir les ${total} fichiers` : "Voir le fichier" });
    },
    saisie: () => saisie,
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
