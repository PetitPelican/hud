// Arrêter un processus et toute sa descendance. `kill()` seul n'arrête que lui : sous Windows, l'agent (adaptateur)
// et ce qu'il a lancé (Claude Code, ses commandes) restaient orphelins (audit du CTO, 22/12).
import { execFile, spawn, type ChildProcess } from "node:child_process";

/** La descendance d'un processus dans la liste « pid ppid » de `ps`, les plus proches d'abord. */
export function descendance(liste: string, pid: number): number[] {
  const enfants = new Map<number, number[]>();
  for (const l of liste.split("\n")) {
    const m = /^\s*(\d+)\s+(\d+)\s*$/.exec(l);
    if (m) enfants.set(Number(m[2]), [...(enfants.get(Number(m[2])) ?? []), Number(m[1])]);
  }
  const out: number[] = [];
  const vus = new Set([pid]);
  for (const file = [pid]; file.length; )
    for (const e of enfants.get(file.shift()!) ?? []) {
      if (vus.has(e)) continue;
      vus.add(e);
      out.push(e);
      file.push(e);
    }
  return out;
}

export function tuerArbre(child: ChildProcess): Promise<void> {
  const pid = child.pid;
  if (!pid || child.exitCode !== null || child.signalCode !== null) return Promise.resolve();
  if (process.platform !== "win32") {
    // Nos enfants partagent le groupe du service : tuer « leur » groupe ne trouvait rien, et leurs propres enfants
    // restaient (audit d'Archi, 28/12). On lit la descendance avant d'arrêter le parent, qui en effacerait le lien.
    return new Promise((resolve) => {
      execFile("ps", ["-A", "-o", "pid=,ppid="], { timeout: 5000 }, (_e, sortie) => {
        const siens = child.exitCode === null && child.signalCode === null ? descendance(String(sortie ?? ""), pid) : [];
        child.kill("SIGKILL");
        for (const p of siens) {
          try {
            process.kill(p, "SIGKILL");
          } catch {
            /* déjà parti */
          }
        }
        resolve();
      });
    });
  }
  return new Promise((resolve) => {
    const t = spawn("taskkill", ["/PID", String(pid), "/T", "/F"], { stdio: "ignore", windowsHide: true });
    t.on("error", () => (child.kill(), resolve()));
    t.on("close", () => resolve());
  });
}
