// La clé de l'app GitHub, chiffrée par Windows pour ce compte seul (DPAPI) : copiée ailleurs, ou lue par un autre
// compte, elle ne vaut rien. Décision de l'humain, 30/12/2026 : « clé sur le PC ». Un programme lancé par ce même
// compte peut la déchiffrer ; c'est pourquoi elle n'ouvre que le dépôt de la sauvegarde.
// La valeur passe par l'entrée et la sortie du script, jamais par un argument ni une variable d'environnement.
import { spawn } from "node:child_process";
import { join } from "node:path";

const SCRIPT = (geste: "Protect" | "Unprotect") =>
  `$ErrorActionPreference='Stop'; Add-Type -AssemblyName System.Security; $b=[Convert]::FromBase64String([Console]::In.ReadToEnd().Trim()); [Console]::Out.Write([Convert]::ToBase64String([Security.Cryptography.ProtectedData]::${geste}($b,$null,'CurrentUser')))`;

/** Windows n'a pas répondu : la clé est peut-être bonne, ce n'est pas une raison d'en refaire une. */
export class CoffreMuet extends Error {}

function dpapi(geste: "Protect" | "Unprotect", base64: string): Promise<string> {
  if (process.platform !== "win32") return Promise.reject(new Error("la clé ne se garde que sous Windows"));
  const ps = join(process.env.SystemRoot ?? "C:\\Windows", "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
  return new Promise((resolve, reject) => {
    const p = spawn(ps, ["-NoProfile", "-NoLogo", "-NonInteractive", "-Command", SCRIPT(geste)], { windowsHide: true, stdio: ["pipe", "pipe", "ignore"], timeout: 30_000 });
    let t = "";
    p.stdout.on("data", (d) => (t += d));
    p.stdin.on("error", () => {}); // le script s'est arrêté : `close` le dit
    p.on("error", () => reject(new CoffreMuet("Windows n'a pas répondu pour la clé de HUD. Recommence")));
    // Sans code de sortie, il a été arrêté au bout du délai.
    p.on("close", (code) => (code === null ? reject(new CoffreMuet("Windows a mis trop de temps à répondre pour la clé de HUD. Recommence")) : code === 0 && t ? resolve(t) : reject(new Error(`Windows n'a pas pu ${geste === "Protect" ? "protéger" : "relire"} la clé`))));
    p.stdin.end(base64);
  });
}

export const proteger = (cle: string): Promise<string> => dpapi("Protect", Buffer.from(cle, "utf8").toString("base64"));
export const reprendre = async (garde: string): Promise<string> => Buffer.from(await dpapi("Unprotect", garde), "base64").toString("utf8");
