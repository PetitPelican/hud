// Garder la machine éveillée tant qu'un agent travaille : une mise en veille au
// milieu d'un tour le coupe. On ne touche à aucun réglage : on lance, le temps
// du travail, la commande que le système prévoit pour ça, et on l'arrête après.
import { spawn, type ChildProcess } from "node:child_process";
import { lstatSync } from "node:fs";
import { join } from "node:path";

export type Keeper = { command: string; args: string[] };

const exists = (p: string): boolean => {
  try {
    lstatSync(p);
    return true;
  } catch {
    return false;
  }
};

/** PowerShell 7 compile Add-Type en mémoire (zéro csc.exe, zéro flash terminal). */
export function findPwsh(env: NodeJS.ProcessEnv = process.env, has: (p: string) => boolean = exists): string | null {
  const dirs = [env.ProgramFiles, env["ProgramW6432"]].filter((b): b is string => Boolean(b)).map((b) => join(b, "PowerShell", "7", "pwsh.exe"));
  const store = env.LOCALAPPDATA ? [join(env.LOCALAPPDATA, "Microsoft", "WindowsApps", "pwsh.exe")] : [];
  return [...dirs, ...store].find(has) ?? null;
}

/** La commande qui retient la veille sur ce système ; `null` : on ne sait pas faire ici. */
export function keeperFor(platform: NodeJS.Platform, env: NodeJS.ProcessEnv = process.env, has: (p: string) => boolean = exists): Keeper | null {
  // macOS : « caffeinate -i » retient la veille de la machine (pas celle de l'écran) tant qu'il tourne.
  if (platform === "darwin") return { command: "caffeinate", args: ["-i"] };
  if (platform === "linux") return { command: "systemd-inhibit", args: ["--what=idle:sleep", "--who=agent-cockpit", "--why=un agent travaille", "sleep", "infinity"] };
  if (platform === "win32") {
    // Windows : le programme dit au système qu'il a besoin de la machine, et le redit tant qu'il vit.
    // On préfère pwsh (PowerShell 7, compilation en mémoire sans csc.exe) ; en repli sur PowerShell 5.1,
    // on l'encapsule dans conhost --headless pour qu'aucun csc.exe ne fasse surgir de terminal.
    const script =
      "$t = Add-Type -PassThru -Name Veille -Namespace Cockpit -MemberDefinition '[DllImport(\"kernel32.dll\")] public static extern uint SetThreadExecutionState(uint f);'; " +
      "while ($true) { [void]$t::SetThreadExecutionState(2147483649); Start-Sleep -Seconds 30 }";
    const ps7 = findPwsh(env, has);
    if (ps7) {
      return { command: ps7, args: ["-NoProfile", "-NonInteractive", "-WindowStyle", "Hidden", "-Command", script] };
    }
    const conhost = join(env.WINDIR ?? "C:\\Windows", "System32", "conhost.exe");
    return { command: conhost, args: ["--headless", "powershell.exe", "-NoProfile", "-NonInteractive", "-WindowStyle", "Hidden", "-Command", script] };
  }
  return null;
}

type Start = (k: Keeper) => { kill: () => void; on: (event: "exit" | "error", cb: () => void) => void };

const launch: Start = (k) => spawn(k.command, k.args, { stdio: "ignore", windowsHide: true }) as ChildProcess;

/**
 * Tient la machine éveillée pendant qu'au moins une session travaille, et la
 * relâche un peu après la dernière (le temps qu'un message en attente parte).
 */
export class Awake {
  private busy = new Set<string>();
  private child: ReturnType<Start> | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private keeper: Keeper | null;
  private start: Start;
  private lingerMs: number;

  constructor(opts: { keeper?: Keeper | null; start?: Start; lingerMs?: number } = {}) {
    this.keeper = opts.keeper === undefined ? keeperFor(process.platform) : opts.keeper;
    this.start = opts.start ?? launch;
    this.lingerMs = opts.lingerMs ?? 20000;
  }

  /** La machine est-elle retenue en ce moment ? */
  get held(): boolean {
    return this.child !== null;
  }

  /** L'état d'une session vient de changer. Une session qui attend l'humain ne retient pas la machine. */
  note(sessionId: string, status: string): void {
    if (status === "running") this.busy.add(sessionId);
    else this.busy.delete(sessionId);
    if (this.busy.size > 0) {
      if (this.timer) clearTimeout(this.timer);
      this.timer = null;
      this.hold();
    } else if (this.child && !this.timer) {
      this.timer = setTimeout(() => this.release(), this.lingerMs);
    }
  }

  private hold(): void {
    if (this.child || !this.keeper) return;
    try {
      const c = this.start(this.keeper);
      this.child = c;
      // La commande manque ou s'arrête d'elle-même : on le note, sans insister ni faire tomber le service.
      const gone = () => {
        if (this.child === c) this.child = null;
      };
      c.on("error", gone);
      c.on("exit", gone);
    } catch {
      this.child = null;
    }
  }

  /** Relâche la machine tout de suite (fin du travail, ou arrêt du service). */
  release(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    const c = this.child;
    this.child = null;
    try {
      c?.kill();
    } catch {
      /* déjà arrêtée */
    }
  }
}
