// Les programmes du poste que HUD lance dans le dossier d'une session : à leur chemin complet, trouvé dans le PATH
// seul. Sous Windows, un nom court se cherche d'abord dans le dossier de travail : un dépôt cloné qui porte un
// `git.exe` le ferait lancer sans rien demander (audit d'Archi, 28/12, H1).
import { existsSync } from "node:fs";
import { delimiter, isAbsolute, join } from "node:path";

const VARIABLE = "NoDefaultCurrentDirectoryInExePath";
let posee = false;

/** Tout ce que le service lance ensuite ne cherche plus un programme dans son dossier de travail (Windows). */
export function enfantsSansDossierCourant(env: NodeJS.ProcessEnv = process.env): void {
  if (env[VARIABLE] !== undefined) return;
  env[VARIABLE] = "1";
  if (env === process.env) posee = true;
}

/** Le terminal est celui de l'humain : il garde le réglage de son poste, pas celui que le service s'est donné. */
export function sansNotreProtection(env: Record<string, string>): void {
  if (posee) delete env[VARIABLE];
}

/** Git dans un PATH donné : seulement aux entrées complètes, jamais « . », ni une entrée vide ou relative. */
export function chercherGit(path: string, existe: (p: string) => boolean = existsSync): string | null {
  const nom = process.platform === "win32" ? "git.exe" : "git";
  for (const brut of path.split(delimiter)) {
    const d = brut.replace(/^"|"$/g, "");
    if (isAbsolute(d) && existe(join(d, nom))) return join(d, nom);
  }
  return null;
}

let connu: string | null = null;

/** L'environnement de chaque appel à git : une lecture n'y prend jamais le verrou du dépôt, qui ferait échouer un geste
 * fait au même instant par un agent, un éditeur ou HUD lui-même. Les gestes qui écrivent prennent le leur quand même.
 * `git diff` n'écoute pas GIT_OPTIONAL_LOCKS : il lui faut son propre réglage, ajouté après ceux du poste. */
export function envGit(): NodeJS.ProcessEnv {
  const n = Number(process.env.GIT_CONFIG_COUNT) || 0;
  return { ...process.env, GIT_OPTIONAL_LOCKS: "0", GIT_CONFIG_COUNT: String(n + 1), [`GIT_CONFIG_KEY_${n}`]: "diff.autoRefreshIndex", [`GIT_CONFIG_VALUE_${n}`]: "false" };
}

/** Le git du poste, à son chemin complet. Trouvé une fois ; cherché de nouveau tant qu'il manque (installé depuis). */
export function gitDuPoste(): string {
  connu ??= chercherGit(process.env.PATH ?? "");
  // Un chemin complet qui n'existe pas : l'appel échoue comme sans git, sans jamais essayer un nom court.
  return connu ?? join(process.platform === "win32" ? "C:\\" : "/", "git-introuvable-dans-le-PATH");
}
