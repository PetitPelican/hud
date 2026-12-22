// Arrêter un processus et toute sa descendance. `kill()` seul n'arrête que lui : sous Windows, l'agent (adaptateur)
// et ce qu'il a lancé (Claude Code, ses commandes) restaient orphelins (audit du CTO, 22/12).
import { spawn, type ChildProcess } from "node:child_process";

export function tuerArbre(child: ChildProcess): Promise<void> {
  const pid = child.pid;
  if (!pid || child.exitCode !== null || child.signalCode !== null) return Promise.resolve();
  if (process.platform !== "win32") {
    try {
      process.kill(-pid, "SIGKILL"); // son groupe, s'il en a un à lui
    } catch {
      child.kill("SIGKILL");
    }
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    const t = spawn("taskkill", ["/PID", String(pid), "/T", "/F"], { stdio: "ignore", windowsHide: true });
    t.on("error", () => (child.kill(), resolve()));
    t.on("close", () => resolve());
  });
}
