// Le service du cockpit, vu de l'application de bureau : voir s'il tourne déjà,
// le lancer en processus fils, attendre qu'il réponde, l'arrêter proprement.
import { fork, type ChildProcess } from "node:child_process";
import { createServer, type AddressInfo } from "node:net";
import { homedir } from "node:os";
import { join } from "node:path";
import { SERVICE, type Probe } from "./plan.ts";

type Get = (url: string, init?: { headers?: Record<string, string>; signal?: AbortSignal }) => Promise<{ ok: boolean; status: number; json: () => Promise<unknown> }>;

/** Un port libre sur la machine, choisi par le système. */
export const freePort = (): Promise<number> =>
  new Promise((resolve, reject) => {
    const s = createServer();
    s.unref();
    s.on("error", reject);
    s.listen(0, "127.0.0.1", () => {
      const port = (s.address() as AddressInfo).port;
      s.close(() => resolve(port));
    });
  });

/** Ce qui répond sur ce port de la machine : rien, notre cockpit (il accepte notre jeton), un autre cockpit, autre chose. */
export async function probe(port: number, token: string, get: Get = fetch, timeoutMs = 1500): Promise<Probe> {
  const base = `http://127.0.0.1:${port}`;
  let health: unknown;
  try {
    const r = await get(`${base}/api/health`, { signal: AbortSignal.timeout(timeoutMs) });
    health = r.ok ? await r.json().catch(() => null) : null;
  } catch (e) {
    // Personne n'écoute : le port est à prendre. Quelqu'un écoute sans répondre : il est pris.
    const code = ((e as { cause?: { code?: string } }).cause?.code ?? (e as { code?: string }).code) as string | undefined;
    return code === "ECONNREFUSED" ? "free" : "busy";
  }
  if ((health as { name?: unknown } | null)?.name !== SERVICE) return "busy";
  try {
    const r = await get(`${base}/api/sessions`, { headers: { authorization: "Bearer " + token }, signal: AbortSignal.timeout(timeoutMs) });
    return { cockpit: true, ours: r.status === 200 };
  } catch {
    return { cockpit: true, ours: false };
  }
}

export type Launched = {
  child: ChildProcess;
  /** Se résout quand le service est sorti, avec son code. */
  exited: Promise<number | null>;
  /** Demande l'arrêt, attend, et ne coupe de force que si le service ne sort pas. */
  stop: (graceMs?: number) => Promise<void>;
};

/**
 * Lance le service en processus fils. Sous Electron, « fork » relance le
 * programme de l'application en simple Node : aucun Node à installer à côté.
 * L'arrêt se demande par le canal entre les deux ; si l'application disparaît,
 * le canal se ferme et le service s'arrête de lui-même.
 */
export function launch(opts: { entry: string; port: number; env?: NodeJS.ProcessEnv; log?: (line: string) => void; start?: typeof fork }): Launched {
  const baseEnv: NodeJS.ProcessEnv = { ...(opts.env ?? process.env), COCKPIT_PORT: String(opts.port) };
  if (process.platform === "darwin") {
    const extra = ["/opt/homebrew/bin", join(homedir(), ".local", "bin"), "/usr/local/bin"];
    const current = (baseEnv.PATH ?? "").split(":").filter(Boolean);
    baseEnv.PATH = [...new Set([...extra, ...current])].join(":");
  }
  const env = baseEnv;
  const child = (opts.start ?? fork)(opts.entry, [], { env, stdio: ["ignore", "pipe", "pipe", "ipc"], windowsHide: true });
  const log = opts.log;
  for (const out of [child.stdout, child.stderr]) {
    if (!out) continue;
    let buf = "";
    out.setEncoding("utf8");
    out.on("data", (chunk: string) => {
      buf += chunk;
      const lines = buf.split(/\r?\n/);
      buf = lines.pop() ?? "";
      for (const line of lines) if (line.trim()) log?.("service : " + line);
    });
    out.on("end", () => {
      if (buf.trim()) log?.("service : " + buf);
      buf = "";
    });
  }
  let gone = false;
  const exited = new Promise<number | null>((resolve) => {
    child.once("exit", (code) => {
      gone = true;
      resolve(code);
    });
    child.once("error", (e) => {
      log?.("service : lancement impossible — " + e.message);
      gone = true;
      resolve(null);
    });
  });
  const stop = async (graceMs = 8000): Promise<void> => {
    if (gone) return;
    try {
      child.send("stop");
    } catch {
      /* canal déjà fermé : le service est en train de sortir */
    }
    const timer = setTimeout(() => {
      if (!gone) child.kill();
    }, graceMs);
    await exited;
    clearTimeout(timer);
  };
  return { child, exited, stop };
}

/** Attend que le service réponde ; échoue s'il sort avant, ou s'il tarde trop. */
export async function waitReady(port: number, launched: Pick<Launched, "exited">, timeoutMs = 30000, get: Get = fetch): Promise<void> {
  let out: { code: number | null } | null = null;
  void launched.exited.then((code) => (out = { code }));
  const until = Date.now() + timeoutMs;
  while (Date.now() < until) {
    if (out) throw new Error(`le service s'est arrêté au démarrage (code ${(out as { code: number | null }).code ?? "inconnu"})`);
    try {
      const r = await get(`http://127.0.0.1:${port}/api/health`, { signal: AbortSignal.timeout(1000) });
      const h = r.ok ? ((await r.json().catch(() => null)) as { name?: unknown } | null) : null;
      if (h?.name === SERVICE) return;
    } catch {
      /* pas encore là */
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error("le service ne répond pas");
}
