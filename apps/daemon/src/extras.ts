// Lecture seule des connecteurs MCP et plug-ins installés (Claude et Antigravity).
// Ne lit et ne renvoie JAMAIS de valeurs de secrets, variables d'environnement, jetons ou URLs :
// uniquement les noms, versions, portées et types de transport.
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { ecrireReglages } from "./atomique.ts";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import type { AgentCommand } from "./acp.ts";
import type { ConnectorInfo, ExtrasInfo, PluginInfo, ProviderId } from "../../../packages/protocol/src/index.ts";

function readJson(path: string): any | null {
  try {
    if (!existsSync(path)) return null;
    return JSON.parse(readFileSync(path, "utf8"));
  } catch {
    return null;
  }
}

function transportOf(entry: unknown): ConnectorInfo["transport"] {
  if (!entry || typeof entry !== "object") return "unknown";
  const o = entry as Record<string, unknown>;
  if (typeof o.command === "string" && o.command) return "stdio";
  if (typeof o.url === "string" && o.url) return "http";
  if (typeof o.type === "string" && /http|sse/i.test(o.type)) return "http";
  if (typeof o.type === "string" && /stdio/i.test(o.type)) return "stdio";
  return "unknown";
}

function collectServers(
  obj: unknown,
  provider: ConnectorInfo["provider"],
  scope: ConnectorInfo["scope"],
  seen: Set<string>,
  out: ConnectorInfo[],
): void {
  if (!obj || typeof obj !== "object" || Array.isArray(obj)) return;
  for (const [name, entry] of Object.entries(obj as Record<string, unknown>)) {
    const clean = name.trim();
    if (!clean) continue;
    const key = `${provider}:${scope}:${clean.toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ name: clean, provider, scope, transport: transportOf(entry) });
  }
}

export type ExtrasOptions = {
  homeDir?: string;
  cwd?: string | null;
};

/** Inventorie les connecteurs MCP et plug-ins installés (Claude + Antigravity), sans aucune donnée sensible. */
export function readExtras(opts: ExtrasOptions = {}): ExtrasInfo {
  const home = opts.homeDir ?? homedir();
  const cwd = opts.cwd ?? null;
  const connectors: ConnectorInfo[] = [];
  const seenConn = new Set<string>();
  const plugins: PluginInfo[] = [];
  const seenPlug = new Set<string>();

  // ── Connecteurs MCP (utilisateur + projet) ─────────────────────────────
  const claudeJson = readJson(join(home, ".claude.json"));
  collectServers(claudeJson?.mcpServers, "claude", "user", seenConn, connectors);
  if (cwd && claudeJson?.projects && typeof claudeJson.projects === "object") {
    const norm = cwd.replace(/\\/g, "/").toLowerCase();
    for (const [k, proj] of Object.entries(claudeJson.projects as Record<string, any>)) {
      if (k.replace(/\\/g, "/").toLowerCase() === norm) {
        collectServers(proj?.mcpServers, "claude", "project", seenConn, connectors);
      }
    }
  }
  const agyMcp = readJson(join(home, ".gemini", "antigravity", "mcp_config.json"));
  collectServers(agyMcp?.mcpServers, "antigravity", "user", seenConn, connectors);
  const geminiSettings = readJson(join(home, ".gemini", "settings.json"));
  collectServers(geminiSettings?.mcpServers, "antigravity", "user", seenConn, connectors);

  if (cwd) {
    const projMcp = readJson(join(cwd, ".mcp.json"));
    collectServers(projMcp?.mcpServers ?? projMcp, "shared", "project", seenConn, connectors);
  }

  // ── Plug-ins Claude ────────────────────────────────────────────────────
  const claudeSettings = readJson(join(home, ".claude", "settings.json"));
  const projClaudeSettings = cwd ? readJson(join(cwd, ".claude", "settings.json")) : null;
  const enabledMap: Record<string, boolean> = {
    ...(claudeSettings?.enabledPlugins && typeof claudeSettings.enabledPlugins === "object" ? claudeSettings.enabledPlugins : {}),
    ...(projClaudeSettings?.enabledPlugins && typeof projClaudeSettings.enabledPlugins === "object" ? projClaudeSettings.enabledPlugins : {}),
  };
  const installed = readJson(join(home, ".claude", "plugins", "installed_plugins.json"));
  const rawPlugins = installed?.plugins && typeof installed.plugins === "object" ? installed.plugins : {};
  const claudePluginIds = new Set<string>([...Object.keys(rawPlugins), ...Object.keys(enabledMap)]);

  for (const id of claudePluginIds) {
    const entries = Array.isArray(rawPlugins[id]) ? rawPlugins[id] : [];
    const first = entries[0] as { version?: unknown } | undefined;
    const version = typeof first?.version === "string" && first.version.trim() ? first.version.trim() : null;
    const enabled = id in enabledMap ? Boolean(enabledMap[id]) : entries.length > 0;
    const shortName = id.split("@")[0] || id;
    const key = `claude:${id.toLowerCase()}`;
    if (seenPlug.has(key)) continue;
    seenPlug.add(key);
    plugins.push({ id, name: shortName, version, provider: "claude", enabled, description: null });
  }

  // ── Plug-ins Antigravity ───────────────────────────────────────────────
  const agyPluginsDir = join(home, ".gemini", "config", "plugins");
  if (existsSync(agyPluginsDir)) {
    try {
      for (const entry of readdirSync(agyPluginsDir, { withFileTypes: true })) {
        if (!entry.isDirectory()) continue;
        const dir = join(agyPluginsDir, entry.name);
        const manifest = readJson(join(dir, "plugin.json")) ?? readJson(join(dir, ".claude-plugin", "plugin.json"));
        const name = typeof manifest?.name === "string" && manifest.name.trim() ? manifest.name.trim() : entry.name;
        const version = typeof manifest?.version === "string" && manifest.version.trim() ? manifest.version.trim() : null;
        const description = typeof manifest?.description === "string" && manifest.description.trim() ? manifest.description.trim().slice(0, 140) : null;
        const key = `antigravity:${name.toLowerCase()}`;
        if (seenPlug.has(key)) continue;
        seenPlug.add(key);
        plugins.push({ id: entry.name, name, version, provider: "antigravity", enabled: true, description });
      }
    } catch {
      /* répertoire illisible : rien de bloquant */
    }
  }

  // ── Résumé des règles d'autorisation (allow / deny, zéro secret) ───────
  const permAllow = new Set<string>();
  const permDeny = new Set<string>();
  for (const src of [claudeSettings?.permissions, projClaudeSettings?.permissions]) {
    if (!src || typeof src !== "object") continue;
    if (Array.isArray(src.allow)) for (const r of src.allow) if (typeof r === "string" && r.trim()) permAllow.add(r.trim());
    if (Array.isArray(src.deny)) for (const r of src.deny) if (typeof r === "string" && r.trim()) permDeny.add(r.trim());
  }

  connectors.sort((a, b) => a.name.localeCompare(b.name, "fr", { sensitivity: "base" }));
  plugins.sort((a, b) => Number(b.enabled) - Number(a.enabled) || a.name.localeCompare(b.name, "fr", { sensitivity: "base" }));
  return {
    connectors,
    plugins,
    permissions: {
      allowCount: permAllow.size,
      denyCount: permDeny.size,
      allow: [...permAllow].slice(0, 40),
      deny: [...permDeny].slice(0, 40),
    },
  };
}

const SAFE_PLUGIN_ID = /^[A-Za-z0-9][A-Za-z0-9._@/-]{0,120}$/;

/** Active ou désactive un plug-in Claude (`~/.claude/settings.json`) ou Antigravity (`agy plugin enable/disable`). */
export async function togglePlugin(opts: {
  provider: ProviderId;
  id: string;
  enabled: boolean;
  homeDir?: string;
  agyCommand?: () => { ok: true; cmd: AgentCommand } | { ok: false; reason: string };
}): Promise<void> {
  const id = opts.id.trim();
  if (!SAFE_PLUGIN_ID.test(id)) throw new Error("identifiant de plug-in invalide");
  if (opts.provider === "claude") {
    const file = join(opts.homeDir ?? homedir(), ".claude", "settings.json");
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
    const cur = data.enabledPlugins && typeof data.enabledPlugins === "object" && !Array.isArray(data.enabledPlugins) ? { ...(data.enabledPlugins as Record<string, boolean>) } : {};
    cur[id] = Boolean(opts.enabled);
    data.enabledPlugins = cur;
    ecrireReglages(file, JSON.stringify(data, null, 2) + "\n");
    return;
  }
  const c = opts.agyCommand?.();
  if (!c || !c.ok) throw new Error(c?.reason ?? "Antigravity CLI introuvable");
  const baseArgs = c.cmd.args.filter((a) => a !== "acp");
  const action = opts.enabled ? "enable" : "disable";
  const res = await new Promise<{ code: number | null; text: string }>((resolve) => {
    let text = "";
    const child = spawn(c.cmd.command, [...baseArgs, "plugin", action, id], { env: c.cmd.env ?? process.env, stdio: ["ignore", "pipe", "pipe"], windowsHide: true });
    child.stdout.on("data", (d) => (text += d));
    child.stderr.on("data", (d) => (text += d));
    child.on("error", (e) => resolve({ code: 1, text: e.message }));
    child.on("close", (code) => resolve({ code, text: text.trim() }));
  });
  if (res.code !== 0) throw new Error(res.text || `échec de plugin ${action}`);
}
