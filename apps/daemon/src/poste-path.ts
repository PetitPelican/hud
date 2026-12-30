// Le PATH du poste, relu à la demande : un programme installé après le démarrage de HUD n'est pas dans celui qu'il a
// reçu. Sous Windows il se lit au registre (machine puis utilisateur) ; macOS et Linux gardent le leur.
import { execFile } from "node:child_process";
import { join } from "node:path";

export type PathRegistre = { machine: string; utilisateur: string };

/** La commande est constante : rien venu d'un écran, d'un agent ou du réseau n'y entre. En UTF-8, pour les accents. */
const LIRE = [
  "$ErrorActionPreference='Stop'",
  "[Console]::OutputEncoding=[System.Text.Encoding]::UTF8",
  "$m=[Microsoft.Win32.Registry]::LocalMachine.OpenSubKey('SYSTEM\\CurrentControlSet\\Control\\Session Manager\\Environment')",
  "$u=[Microsoft.Win32.Registry]::CurrentUser.OpenSubKey('Environment')",
  "$o=[Microsoft.Win32.RegistryValueOptions]::DoNotExpandEnvironmentNames",
  "$pm=$m.GetValue('Path','',$o)",
  "$pu=if($u){$u.GetValue('Path','',$o)}else{''}",
  "ConvertTo-Json -Compress @{machine=[string]$pm;utilisateur=[string]$pu}",
].join(";");

/** Lecture seule du registre, par le PowerShell de Windows à son chemin complet. */
export function lireRegistre(env: NodeJS.ProcessEnv = process.env): Promise<PathRegistre> {
  const exe = join(env.SystemRoot ?? "C:\\Windows", "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
  return new Promise((ok, non) =>
    execFile(exe, ["-NoProfile", "-NonInteractive", "-Command", LIRE], { timeout: 15_000, windowsHide: true, env }, (erreur, sortie) => {
      if (erreur) return non(erreur);
      try {
        const lu = JSON.parse(sortie.trim()) as Partial<PathRegistre>;
        ok({ machine: String(lu.machine ?? ""), utilisateur: String(lu.utilisateur ?? "") });
      } catch (e) {
        non(e as Error);
      }
    }),
  );
}

/** Les `%VARIABLE%` développées, sans égard à la casse ; une variable inconnue reste écrite. */
export function developper(valeur: string, env: NodeJS.ProcessEnv): string {
  const connues = new Map(Object.entries(env).map(([k, v]) => [k.toLowerCase(), v]));
  return valeur.replace(/%([^%;]+)%/g, (tel, nom: string) => connues.get(nom.toLowerCase()) ?? tel);
}

const entrees = (path: string): string[] => path.split(";").map((e) => e.trim()).filter(Boolean);
const cle = (e: string): string => e.replace(/^"|"$/g, "").replace(/[\\/]+$/, "").toLowerCase();

/**
 * Le PATH d'une session Windows neuve (machine, puis utilisateur), précédé de ce que le service avait en plus : ce que
 * son lanceur a ajouté garde la priorité, et rien de ce qu'il voyait ne disparaît.
 */
export function fusionner(actuel: string, registre: PathRegistre, env: NodeJS.ProcessEnv): string {
  const lues = entrees(developper(`${registre.machine};${registre.utilisateur}`, env));
  const duRegistre = new Set(lues.map(cle));
  const vues = new Set<string>();
  return [...entrees(actuel).filter((e) => !duRegistre.has(cle(e))), ...lues]
    .filter((e) => !vues.has(cle(e)) && Boolean(vues.add(cle(e))))
    .join(";");
}

export type OptionsPath = { env?: NodeJS.ProcessEnv; platform?: NodeJS.Platform; lire?: () => Promise<PathRegistre> };

let enCours: Promise<void> | null = null;

/**
 * Remet à jour le PATH du service, donc celui de tout ce qu'il lance ensuite. Rien n'est gardé d'une fois sur l'autre.
 * Un registre illisible se dit au journal et laisse le PATH tel qu'il est.
 */
export function rafraichirPath({ env = process.env, platform = process.platform, lire = () => lireRegistre(env) }: OptionsPath = {}): Promise<void> {
  if (platform !== "win32") return Promise.resolve();
  enCours ??= lire()
    .then((registre) => {
      // « Path » ou « PATH » : une copie de l'environnement ne fait pas la différence que Windows ignore.
      const nom = Object.keys(env).find((k) => k.toUpperCase() === "PATH") ?? "PATH";
      env[nom] = fusionner(env[nom] ?? "", registre, env);
    })
    .catch((e: Error) => console.warn("PATH du poste non relu :", e.message))
    .finally(() => (enCours = null));
  return enCours;
}
