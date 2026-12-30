// Les terminaux de l'humain : un vrai terminal (pseudo-terminal) dans le dossier
// d'une session, comme le panneau Terminal de l'app Claude. Ce n'est pas l'agent
// qui s'en sert : c'est l'humain, depuis l'écran, ou le bouton « Lancer » d'une
// commande proposée au fil.
import { EventEmitter } from "node:events";
import { accessSync, chmodSync, constants, existsSync } from "node:fs";
import { createRequire } from "node:module";
import { delimiter, dirname, join } from "node:path";
import { randomUUID } from "node:crypto";
import { agentEnv } from "./config.ts";
import { sansNotreProtection } from "./programmes.ts";

/** Ce que l'écran sait d'un terminal. */
export type TermInfo = { id: string; sessionId: string; cwd: string; title: string; alive: boolean; exitCode: number | null; shell: ShellFamily };

/** La famille du shell : l'écran ne lance d'un clic que les commandes écrites pour lui. */
export type ShellFamily = "powershell" | "cmd" | "posix";
export function shellFamily(file: string): ShellFamily {
  const name = (file.split(/[\\/]/).pop() ?? "").toLowerCase();
  if (name.startsWith("pwsh") || name.startsWith("powershell")) return "powershell";
  if (name === "cmd" || name === "cmd.exe") return "cmd";
  return "posix";
}

/** La part de node-pty dont on se sert : de quoi la remplacer dans un essai. */
export type Pty = {
  onData(cb: (d: string) => void): unknown;
  onExit(cb: (e: { exitCode: number }) => void): unknown;
  write(d: string): void;
  resize(cols: number, rows: number): void;
  kill(): void;
};
export type PtySpawn = (file: string, args: string[], opts: { cwd: string; cols: number; rows: number; env: Record<string, string>; name: string }) => Pty;

/** Ce qu'un terminal garde de sa sortie, pour la redire à un écran qui s'y rebranche. */
const KEEP = 256 * 1024;
/** Pas plus de terminaux que ça par session, ni en tout. */
const PER_SESSION = 8;
const TOTAL = 32;

/** Le shell de l'humain : PowerShell 7 s'il est là, sinon celui de Windows ; ailleurs, le sien. */
export function defaultShell(): { file: string; args: string[] } {
  if (process.platform === "win32") {
    const pwsh = (process.env.PATH ?? "").split(delimiter).map((dir) => join(dir, "pwsh.exe")).find((p) => exists(p));
    return { file: pwsh ?? "powershell.exe", args: ["-NoLogo"] };
  }
  return { file: process.env.SHELL || "/bin/zsh", args: ["-l"] };
}
const exists = (p: string): boolean => {
  try {
    return existsSync(p);
  } catch {
    return false;
  }
};

/**
 * Sur Mac, node-pty lance chaque terminal par un petit programme à lui, que npm installe sans le droit de s'exécuter
 * (« posix_spawnp failed »). L'app construite l'a déjà ; HUD lancé depuis son code le reçoit ici.
 */
export function rendExecutable(programme: string): void {
  if (!existsSync(programme)) return;
  try {
    accessSync(programme, constants.X_OK);
  } catch {
    chmodSync(programme, 0o755);
  }
}

let loaded: PtySpawn | null | undefined;
/** node-pty, chargé à la première demande : sans lui, le service tourne, seul le terminal manque. */
function nodePty(): PtySpawn | null {
  if (loaded !== undefined) return loaded;
  try {
    const charge = createRequire(import.meta.url);
    const m = charge("node-pty") as { spawn: PtySpawn };
    if (process.platform === "darwin") rendExecutable(join(dirname(charge.resolve("node-pty/package.json")), "prebuilds", `darwin-${process.arch}`, "spawn-helper"));
    loaded = m.spawn;
  } catch (e) {
    console.warn("terminal : node-pty ne se charge pas :", e);
    loaded = null;
  }
  return loaded;
}

type Term = { info: TermInfo; pty: Pty; out: string };

export class Terminals extends EventEmitter {
  private terms = new Map<string, Term>();
  private spawn: PtySpawn | null;
  private shell: () => { file: string; args: string[] };
  /** Le dernier numéro donné dans chaque session : « Terminal 1 », « Terminal 2 »… */
  private numbers = new Map<string, number>();

  constructor(opts: { spawn?: PtySpawn; shell?: () => { file: string; args: string[] } } = {}) {
    super();
    this.spawn = opts.spawn ?? null;
    this.shell = opts.shell ?? defaultShell;
  }

  /** La famille du shell qu'un terminal neuf lancera. */
  family(): ShellFamily {
    return shellFamily(this.shell().file);
  }

  list(sessionId: string): TermInfo[] {
    return [...this.terms.values()].filter((t) => t.info.sessionId === sessionId).map((t) => ({ ...t.info }));
  }

  get(id: string): TermInfo | null {
    const t = this.terms.get(id);
    return t ? { ...t.info } : null;
  }

  /** La sortie gardée d'un terminal : un écran qui s'y branche la reçoit d'abord. */
  output(id: string): string {
    return this.terms.get(id)?.out ?? "";
  }

  open(sessionId: string, cwd: string, size: { cols?: number; rows?: number } = {}): TermInfo {
    const spawn = this.spawn ?? nodePty();
    if (!spawn) throw new Error("le terminal n'est pas installé sur la machine du service (node-pty)");
    // Seuls les terminaux vivants comptent ; un terminal fini se garde (sa sortie se relit), les plus vieux s'oublient.
    const mine = [...this.terms.values()].filter((t) => t.info.sessionId === sessionId);
    if (mine.filter((t) => t.info.alive).length >= PER_SESSION) throw new Error(`pas plus de ${PER_SESSION} terminaux ouverts par session`);
    if ([...this.terms.values()].filter((t) => t.info.alive).length >= TOTAL) throw new Error(`pas plus de ${TOTAL} terminaux ouverts en tout`);
    const finished = mine.filter((t) => !t.info.alive);
    for (const t of finished.slice(0, Math.max(0, mine.length - PER_SESSION + 1))) this.close(t.info.id);
    const sh = this.shell();
    const env: Record<string, string> = {};
    for (const [k, v] of Object.entries(agentEnv())) if (typeof v === "string") env[k] = v;
    sansNotreProtection(env);
    env.TERM = "xterm-256color";
    const pty = spawn(sh.file, sh.args, { cwd, cols: clamp(size.cols, 80), rows: clamp(size.rows, 24), env, name: "xterm-256color" });
    const id = randomUUID();
    const n = (this.numbers.get(sessionId) ?? 0) + 1;
    this.numbers.set(sessionId, n);
    const t: Term = { info: { id, sessionId, cwd, title: `Terminal ${n}`, alive: true, exitCode: null, shell: shellFamily(sh.file) }, pty, out: "" };
    this.terms.set(id, t);
    pty.onData((data) => {
      t.out = t.out + data;
      // Coupée au début d'une ligne : un écran qui s'y rebranche ne reprend pas au milieu d'une séquence de couleur.
      if (t.out.length > KEEP) {
        const cut = t.out.slice(-KEEP);
        const nl = cut.indexOf("\n");
        t.out = nl >= 0 && nl < 4096 ? cut.slice(nl + 1) : cut;
      }
      this.emit("data", id, data);
    });
    pty.onExit(({ exitCode }) => {
      t.info.alive = false;
      t.info.exitCode = exitCode;
      this.emit("exit", id, exitCode);
    });
    return { ...t.info };
  }

  write(id: string, data: string): void {
    const t = this.terms.get(id);
    if (!t) throw new Error("terminal inconnu");
    if (t.info.alive) t.pty.write(data);
  }

  resize(id: string, cols: number, rows: number): void {
    const t = this.terms.get(id);
    if (t?.info.alive) t.pty.resize(clamp(cols, 80), clamp(rows, 24));
  }

  close(id: string): void {
    const t = this.terms.get(id);
    if (!t) return;
    this.terms.delete(id);
    // Même terminé, on le tue : sous Windows, sa console garde sinon le service en vie (mesuré le 10/12/2026).
    try {
      t.pty.kill();
    } catch {
      /* déjà parti */
    }
    this.emit("closed", id, t.info.sessionId);
  }

  /**
   * Ferme les terminaux d'une session (supprimée), ou tous (le service s'arrête).
   * `waitMs` : attendre qu'ils soient vraiment partis, ce qu'ils ont lancé compris.
   * Sous Windows, node-pty fait la liste des programmes de la console avant de les
   * tuer, après coup : un service qui s'arrête tout de suite laisserait un
   * `npm run dev` orphelin (pas mesuré, signalé par la relecture du 10/12/2026).
   */
  async closeAll(sessionId?: string, waitMs = 0): Promise<void> {
    const gone: Promise<void>[] = [];
    for (const t of [...this.terms.values()]) {
      if (sessionId && t.info.sessionId !== sessionId) continue;
      if (waitMs > 0 && t.info.alive) gone.push(new Promise((r) => t.pty.onExit(() => r())));
      this.close(t.info.id);
    }
    if (waitMs > 0 && gone.length) {
      await Promise.race([Promise.all(gone).then(() => new Promise((r) => setTimeout(r, 300))), new Promise((r) => setTimeout(r, waitMs))]);
    }
  }
}

const clamp = (n: number | undefined, fallback: number): number => (Number.isInteger(n) && n! >= 2 && n! <= 1000 ? n! : fallback);
