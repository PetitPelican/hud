// Ouvrir un fichier dans un éditeur du poste : où le trouver, sans jamais passer par
// l'interpréteur de commandes (un nom de fichier n'y devient jamais une commande).
import { posix, win32 } from "node:path";

export type Lanceur = { cmd: string; args: string[] };

/**
 * Comment lancer VS Code sur ce poste ; `null` s'il n'y est pas. Sous Windows, l'exécutable
 * lui-même (la commande « code » est un script de l'interpréteur, qu'on n'appelle pas).
 */
export function trouverVsCode(platform: NodeJS.Platform, env: Record<string, string | undefined>, existe: (p: string) => boolean): Lanceur | null {
  if (platform === "win32") {
    const candidats: string[] = [];
    for (const dir of (env.PATH ?? env.Path ?? "").split(";").filter(Boolean)) {
      if (existe(win32.join(dir, "code.cmd"))) candidats.push(win32.join(dir, "..", "Code.exe"));
    }
    if (env.LOCALAPPDATA) candidats.push(win32.join(env.LOCALAPPDATA, "Programs", "Microsoft VS Code", "Code.exe"));
    if (env.ProgramFiles) candidats.push(win32.join(env.ProgramFiles, "Microsoft VS Code", "Code.exe"));
    const exe = candidats.find(existe);
    return exe ? { cmd: exe, args: [] } : null;
  }
  if (platform === "darwin") {
    const app = ["/Applications/Visual Studio Code.app", env.HOME ? posix.join(env.HOME, "Applications", "Visual Studio Code.app") : ""].find((p) => p && existe(p));
    return app ? { cmd: "open", args: ["-a", app] } : null;
  }
  const bin = (env.PATH ?? "")
    .split(":")
    .filter(Boolean)
    .map((d) => posix.join(d, "code"))
    .find(existe);
  return bin ? { cmd: bin, args: [] } : null;
}

/**
 * Comment montrer un fichier (sélectionné) ou un dossier dans le gestionnaire de fichiers du poste. Sous Windows, la
 * fenêtre ne doit pas être demandée cachée, et seul le chemin est entre guillemets : l'argument cité en entier ouvre
 * « Documents » dès que le chemin a un espace (28/12). Un nom Windows ne contient jamais de guillemet.
 */
export function montrerSurDisque(platform: NodeJS.Platform, cible: string, dossier: boolean): Lanceur & { options: { windowsVerbatimArguments?: true } } {
  if (platform === "win32") return { cmd: "explorer.exe", args: [dossier ? `"${cible}"` : `/select,"${cible}"`], options: { windowsVerbatimArguments: true } };
  if (platform === "darwin") return { cmd: "open", args: dossier ? [cible] : ["-R", cible], options: {} };
  return { cmd: "xdg-open", args: [dossier ? cible : posix.dirname(cible)], options: {} };
}
