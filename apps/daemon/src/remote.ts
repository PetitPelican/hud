// Contrôle à distance unifié : accès réseau HUD (local / LAN / tunnel privé / tunnel sortant),
// daemon natif `agy remote-control` (Antigravity) et réglage `remoteControlAtStartup` (Claude).
// Zéro secret ou jeton exposé dans les URLs ou réponses.
import { tuerArbre } from "./arbre.ts";
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { ecrireReglages } from "./atomique.ts";
import { homedir, networkInterfaces, type NetworkInterfaceInfo } from "node:os";
import { dirname, join } from "node:path";
import type { AgentCommand } from "./acp.ts";
import type { RemoteState } from "../../../packages/protocol/src/index.ts";

/** Relit la sortie de `agy remote-control status`. */
export function parseAgyRemoteStatus(raw: string): { running: boolean; statusText: string; instanceName: string | null } {
  const dm = /Daemon status:\s*(.+)/i.exec(raw);
  const im = /Instance name:\s*(.+)/i.exec(raw);
  const statusLine = dm?.[1]?.trim() ?? (raw.trim().split(/\r?\n/)[0] || "inconnu");
  const running = /\b(running|active|connected|started|online)\b/i.test(statusLine) && !/\b(not|inactive|stopped|offline)\b/i.test(statusLine);
  const rawName = im?.[1]?.trim() ?? null;
  const instanceName = rawName && !/not assigned|none|n\/a/i.test(rawName) ? rawName : null;
  return { running, statusText: statusLine, instanceName };
}

/** Relit la sortie de `agy server status`. */
export function parseAgyServerStatus(raw: string): boolean | null {
  const m = /Status:\s*(.+)/i.exec(raw);
  const line = m?.[1]?.trim() ?? raw.trim();
  if (!line) return null;
  if (/\b(inactive|stopped|not running|offline)\b/i.test(line)) return false;
  if (/\b(active|running|started|online)\b/i.test(line)) return true;
  return null;
}

/** Calcule les adresses d'accès HUD (sans jamais y inclure de jeton). */
export function collectHudUrls(
  host: string,
  port: number,
  ifaces: Record<string, NetworkInterfaceInfo[] | undefined> = networkInterfaces(),
  ts: { ip: string | null; dnsName: string | null } = { ip: null, dnsName: null },
  tunnelHostname: string | null = null,
): { exposed: boolean; urls: RemoteState["hud"]["urls"] } {
  const localOnly = host === "127.0.0.1" || host === "localhost" || host === "::1";
  const exposed = !localOnly;
  const urls: RemoteState["hud"]["urls"] = [{ label: "Cette machine", url: `http://127.0.0.1:${port}`, kind: "local" }];
  const seen = new Set<string>([`http://127.0.0.1:${port}`]);
  const add = (label: string, url: string, kind: "lan" | "tailscale" | "tunnel") => {
    if (seen.has(url)) return;
    seen.add(url);
    urls.push({ label, url, kind });
  };
  // Un tunnel sortant mène au HUD local : son adresse vaut même quand HUD n'écoute que 127.0.0.1.
  if (tunnelHostname) add("Tunnel (adresse publique)", `https://${tunnelHostname}`, "tunnel");
  if (ts.dnsName) add("Tunnel privé (nom)", `http://${ts.dnsName.replace(/\.$/, "")}:${port}`, "tailscale");
  if (ts.ip) add("Tunnel privé (adresse)", `http://${ts.ip}:${port}`, "tailscale");
  if (exposed) {
    for (const [name, list] of Object.entries(ifaces)) {
      for (const info of list ?? []) {
        if (info.family !== "IPv4" || info.internal) continue;
        if (ts.ip && info.address === ts.ip) continue;
        if (host !== "0.0.0.0" && host !== "::" && info.address !== host) continue;
        add(`Réseau local (${name})`, `http://${info.address}:${port}`, "lan");
      }
    }
  }
  return { exposed, urls };
}

/** Lit `remoteControlAtStartup` dans `~/.claude/settings.json` (false par défaut). */
export function readClaudeRemoteAuto(homeDir = homedir()): boolean {
  const file = join(homeDir, ".claude", "settings.json");
  try {
    if (!existsSync(file)) return false;
    const data = JSON.parse(readFileSync(file, "utf8"));
    return data?.remoteControlAtStartup === true;
  } catch {
    return false;
  }
}

/** Active ou désactive `remoteControlAtStartup` dans `~/.claude/settings.json` en préservant toutes les autres clés. */
export function setClaudeRemoteAuto(enabled: boolean, homeDir = homedir()): boolean {
  const file = join(homeDir, ".claude", "settings.json");
  let data: Record<string, unknown> = {};
  if (existsSync(file)) {
    try {
      const parsed = JSON.parse(readFileSync(file, "utf8"));
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) data = parsed as Record<string, unknown>;
    } catch {
      throw new Error("impossible de lire les réglages Claude existants (JSON invalide)");
    }
  } else {
    mkdirSync(dirname(file), { recursive: true });
  }
  data.remoteControlAtStartup = Boolean(enabled);
  ecrireReglages(file, JSON.stringify(data, null, 2) + "\n");
  return Boolean(enabled);
}

function runHidden(command: string, args: string[], env: NodeJS.ProcessEnv | undefined, timeoutMs = 15_000): Promise<{ code: number | null; text: string }> {
  return new Promise((resolve) => {
    let text = "";
    let done = false;
    const finish = (code: number | null) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      resolve({ code, text: text.trim() });
    };
    const child = spawn(command, args, { env: env ?? process.env, stdio: ["ignore", "pipe", "pipe"], windowsHide: true });
    child.stdout.on("data", (d) => (text += d));
    child.stderr.on("data", (d) => (text += d));
    child.on("error", (e) => {
      text += e.message;
      finish(1);
    });
    child.on("close", (code) => finish(code));
    const timer = setTimeout(() => {
      try {
        void tuerArbre(child);
      } catch {
        /* déjà arrêté */
      }
      finish(null);
    }, timeoutMs);
  });
}

async function detectTailscale(): Promise<{ installed: boolean; ip: string | null; dnsName: string | null }> {
  const r = await runHidden("tailscale", ["status", "--json"], process.env, 3000);
  if (r.code !== 0 || !r.text.includes("{")) {
    const installed = r.code !== null && !/ENOENT|not recognized|introuvable/i.test(r.text);
    return { installed, ip: null, dnsName: null };
  }
  try {
    const j = JSON.parse(r.text.slice(r.text.indexOf("{"))) as any;
    const ips = Array.isArray(j?.Self?.TailscaleIPs) ? (j.Self.TailscaleIPs as string[]) : [];
    const ip = ips.find((x) => /^\d+\.\d+\.\d+\.\d+$/.test(x)) ?? ips[0] ?? null;
    const dnsName = typeof j?.Self?.DNSName === "string" && j.Self.DNSName.trim() ? j.Self.DNSName.trim().replace(/\.$/, "") : null;
    return { installed: true, ip, dnsName };
  } catch {
    return { installed: true, ip: null, dnsName: null };
  }
}

/**
 * Dans la configuration d'un tunnel sortant (`ingress:` de cloudflared), le nom public dont le service mène au
 * port de HUD sur cette machine ; `null` sinon. Lecture ligne à ligne : un `hostname:` vaut pour le `service:` qui suit.
 */
export function parseTunnelHostname(yaml: string, port: number): string | null {
  let host: string | null = null;
  const local = new RegExp(`^https?://(localhost|127\\.0\\.0\\.1|\\[::1\\]):${port}/?$`);
  for (const raw of yaml.split(/\r?\n/)) {
    const line = raw.trim().replace(/^-\s*/, "");
    const h = /^hostname:\s*["']?([^"'\s#]+)["']?/.exec(line);
    if (h) {
      host = h[1]!;
      continue;
    }
    const s = /^service:\s*["']?([^"'\s#]+)["']?/.exec(line);
    if (s) {
      if (host && local.test(s[1]!)) return host;
      host = null;
    }
  }
  return null;
}

export type TunnelState = RemoteState["hud"]["tunnel"];

/** Le tunnel sortant de cette machine : programme présent, processus en marche, nom public menant à HUD. */
async function detectTunnel(port: number, homeDir = homedir()): Promise<TunnelState> {
  const running =
    process.platform === "win32"
      ? /cloudflared\.exe/i.test((await runHidden("tasklist", ["/FI", "IMAGENAME eq cloudflared.exe", "/NH"], process.env, 4000)).text)
      : (await runHidden("pgrep", ["-x", "cloudflared"], process.env, 3000)).code === 0;
  const installed = running || (await runHidden("cloudflared", ["--version"], process.env, 4000)).code === 0;
  return { installed, running, hostname: tunnelHostname(port, homeDir) };
}

/** Le nom public du tunnel sortant qui mène à HUD, lu dans la configuration de cloudflared ; `null` sinon. */
export function tunnelHostname(port: number, homeDir = homedir()): string | null {
  const configs = [
    join(homeDir, ".cloudflared", "config.yml"),
    join(homeDir, ".cloudflared", "config.yaml"),
    "/etc/cloudflared/config.yml",
    "/usr/local/etc/cloudflared/config.yml",
  ];
  for (const file of configs) {
    try {
      const h = existsSync(file) ? parseTunnelHostname(readFileSync(file, "utf8"), port) : null;
      if (h) return h;
    } catch {
      /* fichier illisible : le nom reste inconnu, le tunnel peut être géré depuis le tableau de bord */
    }
  }
  return null;
}

export type RemoteControllerOptions = {
  host: string;
  port: number;
  homeDir?: string;
  claudeCommand: () => { ok: true; cmd: AgentCommand } | { ok: false; reason: string };
  agyCommand: () => { ok: true; cmd: AgentCommand } | { ok: false; reason: string };
  detectTailscale?: () => Promise<{ installed: boolean; ip: string | null; dnsName: string | null }>;
  detectTunnel?: () => Promise<TunnelState>;
};

const SAFE_NAME = /^[A-Za-z0-9][A-Za-z0-9 ._@-]{0,63}$/;

export class RemoteController {
  private opts: RemoteControllerOptions;

  constructor(opts: RemoteControllerOptions) {
    this.opts = opts;
  }

  private agyBase(): { command: string; args: string[]; env: NodeJS.ProcessEnv | undefined } | null {
    const c = this.opts.agyCommand();
    if (!c.ok) return null;
    return { command: c.cmd.command, args: c.cmd.args.filter((a) => a !== "acp"), env: c.cmd.env };
  }

  async status(): Promise<RemoteState> {
    const [ts, tunnel] = await Promise.all([
      (this.opts.detectTailscale ?? detectTailscale)(),
      (this.opts.detectTunnel ?? (() => detectTunnel(this.opts.port, this.opts.homeDir)))(),
    ]);
    const { exposed, urls } = collectHudUrls(this.opts.host, this.opts.port, networkInterfaces(), ts, tunnel.running ? tunnel.hostname : null);
    const agy = this.agyBase();
    let agyState: RemoteState["antigravity"] = {
      available: false,
      running: false,
      statusText: "Antigravity CLI introuvable sur cette machine",
      instanceName: null,
      serverActive: null,
    };
    if (agy) {
      const [rc, srv] = await Promise.all([
        runHidden(agy.command, [...agy.args, "remote-control", "status"], agy.env, 8000),
        runHidden(agy.command, [...agy.args, "server", "status"], agy.env, 5000),
      ]);
      const parsed = parseAgyRemoteStatus(rc.text);
      agyState = {
        available: true,
        running: parsed.running,
        statusText: parsed.statusText,
        instanceName: parsed.instanceName,
        serverActive: parseAgyServerStatus(srv.text),
      };
    }
    const claudeOk = this.opts.claudeCommand().ok;
    return {
      hud: { host: this.opts.host, port: this.opts.port, exposed, urls, tailscale: ts, tunnel },
      antigravity: agyState,
      claude: { available: claudeOk, autoEnable: readClaudeRemoteAuto(this.opts.homeDir) },
      checkedAt: Date.now(),
    };
  }

  async antigravityAction(action: "start" | "stop" | "pair", opts: { name?: string; sessionOnly?: boolean } = {}): Promise<{ state: RemoteState; output: string }> {
    const agy = this.agyBase();
    if (!agy) throw new Error("Antigravity CLI introuvable sur cette machine");
    const sub: string[] = ["remote-control", action];
    if (action === "start") {
      if (opts.name && opts.name.trim()) {
        const clean = opts.name.trim();
        if (!SAFE_NAME.test(clean)) throw new Error("nom d'instance invalide (lettres, chiffres, tirets et espaces uniquement)");
        sub.push("--name", clean);
      }
      if (opts.sessionOnly) sub.push("--session");
    }
    const res = await runHidden(agy.command, [...agy.args, ...sub], agy.env, 20_000);
    if (res.code !== 0) throw new Error(res.text || `échec de remote-control ${action}`);
    return { state: await this.status(), output: res.text };
  }

  async setClaudeAuto(autoEnable: boolean): Promise<RemoteState> {
    setClaudeRemoteAuto(autoEnable, this.opts.homeDir);
    return this.status();
  }
}
