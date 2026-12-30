// Client minimal du protocole d'agent (ACP) : JSON-RPC 2.0, une ligne par
// message, sur l'entrée et la sortie standard d'un processus d'agent.
// Écrit à la main (≈ 150 lignes) pour ne dépendre d'aucune version d'un kit.
import { tuerArbre } from "./arbre.ts";
import { spawn, type ChildProcess } from "node:child_process";
import { EventEmitter } from "node:events";

export type RpcError = { code: number; message: string; data?: unknown };

export class AcpError extends Error {
  code: number;
  data?: unknown;
  constructor(e: RpcError) {
    super(e.message);
    this.code = e.code;
    this.data = e.data;
  }
}

export type AgentCommand = { command: string; args: string[]; env?: Record<string, string | undefined> };

/** Une demande venue de l'agent (ex. `session/request_permission`) : on y répond par `respond`. */
export type IncomingRequest = {
  method: string;
  params: any;
  respond: (result: unknown) => void;
  reject: (error: RpcError) => void;
};

type Pending = { resolve: (v: any) => void; reject: (e: Error) => void };

export class AcpConnection extends EventEmitter {
  private child: ChildProcess;
  private buffer = "";
  private nextId = 1;
  private pending = new Map<number, Pending>();
  private closed = false;
  private resolveDone!: () => void;
  /** Tenue quand le processus de l'agent est vraiment terminé. */
  readonly done: Promise<void> = new Promise((r) => (this.resolveDone = r));
  stderrTail = "";

  constructor(cmd: AgentCommand, cwd: string) {
    super();
    this.child = spawn(cmd.command, cmd.args, {
      cwd,
      env: cmd.env as NodeJS.ProcessEnv | undefined,
      stdio: ["pipe", "pipe", "pipe"],
      windowsHide: true,
    });
    this.child.stdout!.setEncoding("utf8");
    this.child.stdout!.on("data", (d: string) => this.onData(d));
    this.child.stderr!.setEncoding("utf8");
    this.child.stderr!.on("data", (d: string) => {
      this.stderrTail = (this.stderrTail + d).slice(-4000);
    });
    // Une écriture vers un agent qui meurt ou ferme son entrée échoue ici. Sans écouteur, l'erreur arrêtait tout le
    // service, avec tous les agents (audit d'Archi, 28/12, H4) : elle ne ferme que cette connexion. Un court délai
    // laisse d'abord parler l'arrêt du processus, qui en dit plus long (son code).
    this.child.stdin!.on("error", (e) => {
      setTimeout(() => {
        if (this.closed) return;
        this.onClose(`l'agent n'écoute plus : ${e.message}`);
        if (this.child.exitCode === null && this.child.signalCode === null) void tuerArbre(this.child);
      }, 300).unref();
    });
    this.child.on("error", (e) => this.onClose(`le processus de l'agent n'a pas pu partir : ${e.message}`));
    this.child.on("exit", (code, signal) =>
      this.onClose(`le processus de l'agent s'est arrêté (code ${code ?? "?"}${signal ? ", signal " + signal : ""})`),
    );
  }

  get pid(): number | undefined {
    return this.child.pid;
  }

  get isClosed(): boolean {
    return this.closed;
  }

  private onData(chunk: string): void {
    this.buffer += chunk;
    let i: number;
    while ((i = this.buffer.indexOf("\n")) >= 0) {
      const line = this.buffer.slice(0, i).trim();
      this.buffer = this.buffer.slice(i + 1);
      if (!line) continue;
      let msg: any;
      try {
        msg = JSON.parse(line);
      } catch {
        continue; // une ligne qui n'est pas du JSON (un journal égaré) ne casse pas le fil
      }
      this.dispatch(msg);
    }
  }

  private dispatch(msg: any): void {
    if (msg === null || typeof msg !== "object") return;
    const hasId = msg.id !== undefined && msg.id !== null;
    if (hasId && typeof msg.method !== "string") {
      const p = this.pending.get(msg.id);
      if (!p) return;
      this.pending.delete(msg.id);
      if (msg.error) p.reject(new AcpError(msg.error));
      else p.resolve(msg.result);
      return;
    }
    if (typeof msg.method !== "string") return;
    if (hasId) {
      let done = false;
      const req: IncomingRequest = {
        method: msg.method,
        params: msg.params,
        respond: (result) => {
          if (done) return;
          done = true;
          this.write({ jsonrpc: "2.0", id: msg.id, result });
        },
        reject: (error) => {
          if (done) return;
          done = true;
          this.write({ jsonrpc: "2.0", id: msg.id, error });
        },
      };
      if (!this.emit("request", req)) req.reject({ code: -32601, message: "méthode non gérée" });
    } else {
      this.emit("notification", msg.method, msg.params);
    }
  }

  private write(obj: unknown): void {
    if (this.closed || !this.child.stdin || this.child.stdin.destroyed) return;
    this.child.stdin.write(JSON.stringify(obj) + "\n");
  }

  request<T = any>(method: string, params: unknown, timeoutMs = 0): Promise<T> {
    if (this.closed) return Promise.reject(new Error("la connexion à l'agent est fermée"));
    const id = this.nextId++;
    return new Promise<T>((resolve, reject) => {
      let timer: NodeJS.Timeout | undefined;
      const end = (f: () => void) => {
        if (timer) clearTimeout(timer);
        f();
      };
      this.pending.set(id, {
        resolve: (v) => end(() => resolve(v)),
        reject: (e) => end(() => reject(e)),
      });
      if (timeoutMs > 0) {
        timer = setTimeout(() => {
          if (this.pending.delete(id)) reject(new Error(`l'agent n'a pas répondu à ${method} en ${timeoutMs} ms`));
        }, timeoutMs);
      }
      this.write({ jsonrpc: "2.0", id, method, params });
    });
  }

  notify(method: string, params: unknown): void {
    this.write({ jsonrpc: "2.0", method, params });
  }

  private onClose(reason: string): void {
    if (this.closed) return;
    this.closed = true;
    const detail = this.stderrTail.trim() ? `${reason} — ${this.stderrTail.trim().slice(-600)}` : reason;
    for (const p of this.pending.values()) p.reject(new Error(detail));
    this.pending.clear();
    this.emit("close", detail);
    this.resolveDone();
  }

  /** Arrêt immédiat, tout l'arbre, attendu : pour qui n'a rien à laisser finir. */
  async couper(): Promise<void> {
    await tuerArbre(this.child);
    await this.done;
  }

  /**
   * Ce qu'il faut finir avant d'éteindre l'agent. Sous Windows, ses commandes de fond lui survivent sinon, sans plus
   * personne pour les arrêter (mesuré le 30/12/2026).
   */
  avantFermeture: (() => Promise<unknown> | null) | null = null;
  private fermeture = false;

  close(): void {
    if (this.closed || this.fermeture) return;
    this.fermeture = true;
    const avant = this.avantFermeture?.();
    if (avant) void avant.catch((e: Error) => console.error("avant d'éteindre l'agent :", e.message)).then(() => this.eteindre());
    else this.eteindre();
  }

  private eteindre(): void {
    if (this.closed) return;
    try {
      this.child.stdin?.end();
    } catch {
      /* déjà fermé */
    }
    const c = this.child;
    setTimeout(() => {
      // L'arbre entier : l'adaptateur et ce qu'il a lancé (audit du CTO, 22/12).
      if (c.exitCode === null && c.signalCode === null) void tuerArbre(c);
    }, 1500).unref();
  }
}
