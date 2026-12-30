// Analyse de la consommation réelle de jetons par agent, moteur et période (1 h, 24 h, 7 j, 30 j).
// Combine deux sources exactes :
// 1. Les événements `turn_complete` de HUD (Antigravity et tout agent dont le pont fournit `usage`).
// 2. Les journaux `.jsonl` horodatés de Claude Code (`~/.claude/projects` et comptes additionnels).
import { anciennes } from "./vider.ts";
import { existsSync, readdirSync, readFileSync, realpathSync, statSync } from "node:fs";
import { basename, join } from "node:path";
import type { Store } from "./store.ts";

export type TokenPeriod = "1h" | "24h" | "7d" | "30d";
export type TokenProviderFilter = "all" | "claude" | "antigravity";

export interface TokenBucket {
  /** Jetons nouvellement traités ou générés (entrée + écriture cache + sortie, hors relecture de cache). */
  freshTokens: number;
  /** Total brut (jetons neufs + cache relu). */
  totalTokens: number;
  inputTokens: number;
  outputTokens: number;
  cachedReadTokens: number;
  cachedWriteTokens: number;
  thoughtTokens: number;
  turns: number;
}

export interface AgentTokenStat extends TokenBucket {
  key: string;
  name: string;
  provider: "claude" | "antigravity";
}

export interface TokenStatsReport {
  period: TokenPeriod;
  provider: TokenProviderFilter;
  since: number;
  totals: TokenBucket;
  byProvider: {
    claude: TokenBucket;
    antigravity: TokenBucket;
  };
  agents: AgentTokenStat[];
}

const PERIOD_MS: Record<TokenPeriod, number> = {
  "1h": 60 * 60 * 1000,
  "24h": 24 * 60 * 60 * 1000,
  "7d": 7 * 24 * 60 * 60 * 1000,
  "30d": 30 * 24 * 60 * 60 * 1000,
};

function emptyBucket(): TokenBucket {
  return {
    freshTokens: 0,
    totalTokens: 0,
    inputTokens: 0,
    outputTokens: 0,
    cachedReadTokens: 0,
    cachedWriteTokens: 0,
    thoughtTokens: 0,
    turns: 0,
  };
}

function addBucket(target: TokenBucket, add: TokenBucket): void {
  target.freshTokens += add.freshTokens;
  target.totalTokens += add.totalTokens;
  target.inputTokens += add.inputTokens;
  target.outputTokens += add.outputTokens;
  target.cachedReadTokens += add.cachedReadTokens;
  target.cachedWriteTokens += add.cachedWriteTokens;
  target.thoughtTokens += add.thoughtTokens;
  target.turns += add.turns;
}

function num(v: unknown): number {
  return typeof v === "number" && Number.isFinite(v) && v > 0 ? v : 0;
}

function canonicalPath(p: string): string {
  try {
    return realpathSync(p);
  } catch {
    return p;
  }
}

/**
 * Calcule la consommation de jetons sur la période demandée, pour Claude et Antigravity.
 */
export function computeTokenStats(
  store: Store,
  opts: {
    period?: TokenPeriod;
    provider?: TokenProviderFilter;
    claudeProjectRoots?: string[];
    now?: number;
  } = {},
): TokenStatsReport {
  const period: TokenPeriod = opts.period && opts.period in PERIOD_MS ? opts.period : "24h";
  const provider: TokenProviderFilter = opts.provider === "claude" || opts.provider === "antigravity" ? opts.provider : "all";
  const now = opts.now ?? Date.now();
  const since = now - PERIOD_MS[period];

  const sessions = store.listSessions();
  const byId = new Map(sessions.map((s) => [s.id, s]));
  const bySlug = new Map<string, { id: string; title: string }>();
  const bySessionFile = new Map<string, { id: string; title: string }>();
  for (const s of sessions) {
    if (s.cwd) {
      const slug = s.cwd.replace(/[/.]/g, "-");
      if (!bySlug.has(slug) || !s.archived) bySlug.set(slug, { id: s.id, title: s.title });
    }
    if (s.providerSessionId) bySessionFile.set(s.providerSessionId, { id: s.id, title: s.title });
    if (s.providerSessions?.claude) bySessionFile.set(s.providerSessions.claude, { id: s.id, title: s.title });
    for (const c of anciennes(store, s.id, "claude")) bySessionFile.set(c, { id: s.id, title: s.title });
  }

  const map = new Map<string, AgentTokenStat>();
  const upsert = (key: string, name: string, prov: "claude" | "antigravity", delta: TokenBucket) => {
    if (delta.totalTokens <= 0 && delta.turns <= 0) return;
    let entry = map.get(key);
    if (!entry) {
      entry = { key, name, provider: prov, ...emptyBucket() };
      map.set(key, entry);
    }
    addBucket(entry, delta);
  };

  // 1. Journaux Claude Code `.jsonl` horodatés (source complète et prioritaire pour Claude : couvre HUD + hors HUD).
  // Dédoublonnage des racines et fichiers par `realpathSync` pour éviter tout double-comptage par lien symbolique
  // (ex. `~/.claude-pro/projects` -> `~/.claude/projects`).
  const coveredClaudeSessions = new Set<string>();
  if (provider === "all" || provider === "claude") {
    const seenRoots = new Set<string>();
    const roots: string[] = [];
    for (const r of opts.claudeProjectRoots ?? []) {
      if (!r || !existsSync(r)) continue;
      const realRoot = canonicalPath(r);
      if (seenRoots.has(realRoot)) continue;
      seenRoots.add(realRoot);
      roots.push(realRoot);
    }
    const seenFiles = new Set<string>();
    for (const root of roots) {
      let dirs: string[];
      try {
        dirs = readdirSync(root);
      } catch {
        continue;
      }
      for (const dirName of dirs) {
        const dirPath = join(root, dirName);
        let files: string[];
        try {
          if (!statSync(dirPath).isDirectory()) continue;
          files = readdirSync(dirPath);
        } catch {
          continue;
        }
        for (const f of files) {
          if (!f.endsWith(".jsonl")) continue;
          const full = canonicalPath(join(dirPath, f));
          if (seenFiles.has(full)) continue;
          seenFiles.add(full);
          let st;
          try {
            st = statSync(full);
          } catch {
            continue;
          }
          if (!st.isFile() || st.mtimeMs < since) continue;
          const convId = basename(f, ".jsonl");
          const matched = bySessionFile.get(convId) ?? bySlug.get(dirName);
          const label = matched?.title ?? prettyProjectDir(dirName);
          const key = `claude:${matched?.id ?? dirName}`;
          const bucket = readClaudeJsonlUsage(full, since);
          if (bucket.totalTokens > 0 || bucket.turns > 0) {
            if (matched) coveredClaudeSessions.add(matched.id);
            upsert(key, label, "claude", bucket);
          }
        }
      }
    }
  }

  // 2. Événements HUD (`turn_complete` avec `usage` — source principale Antigravity ; repli Claude seulement si aucun `.jsonl` lu).
  const hudRows = store.turnUsageSince(since);
  for (const r of hudRows) {
    const s = byId.get(r.sessionId);
    const prov: "claude" | "antigravity" = r.provider === "claude" ? "claude" : "antigravity";
    if (provider !== "all" && prov !== provider) continue;
    if (prov === "claude" && coveredClaudeSessions.has(r.sessionId)) continue;
    let payload: any;
    try {
      payload = JSON.parse(r.payload);
    } catch {
      continue;
    }
    const u = payload?.usage;
    if (!u || typeof u !== "object") continue;
    const input = num(u.inputTokens ?? u.input_tokens);
    const output = num(u.outputTokens ?? u.output_tokens);
    const cachedRead = num(u.cachedReadTokens ?? u.cache_read_input_tokens);
    const cachedWrite = num(u.cachedWriteTokens ?? u.cache_creation_input_tokens);
    const thought = num(u.thoughtTokens ?? u.thinking_tokens);
    // `thoughtTokens` est déjà inclus dans `outputTokens` (Antigravity comme Claude) : ne pas le compter deux fois.
    const fresh = input + output + cachedWrite;
    const total = num(u.totalTokens ?? u.total_tokens) || fresh + cachedRead;
    if (total <= 0) continue;
    const name = s?.title || r.sessionId;
    upsert(`${prov}:${r.sessionId}`, name, prov, {
      freshTokens: fresh,
      totalTokens: total,
      inputTokens: input,
      outputTokens: output,
      cachedReadTokens: cachedRead,
      cachedWriteTokens: cachedWrite,
      thoughtTokens: thought,
      turns: 1,
    });
  }

  const agents = [...map.values()].sort((a, b) => b.freshTokens - a.freshTokens || b.totalTokens - a.totalTokens);
  const totals = emptyBucket();
  const byProvider = { claude: emptyBucket(), antigravity: emptyBucket() };
  for (const a of agents) {
    addBucket(totals, a);
    addBucket(byProvider[a.provider], a);
  }

  return { period, provider, since, totals, byProvider, agents };
}

function prettyProjectDir(dirName: string): string {
  const parts = dirName.split("-").filter(Boolean);
  return parts[parts.length - 1] || dirName;
}

/**
 * Lit les usages horodatés dans un `.jsonl` Claude Code à partir de `since`.
 * - Dédoublonne les appels modèle par `(message.id, requestId)` en gardant la dernière occurrence.
 * - Compte les tours réels (`system/turn_duration`, repli sur les messages utilisateur hors `tool_result`)
 *   pour rester comparable au compteur `turn_complete` d'Antigravity.
 */
function readClaudeJsonlUsage(filePath: string, since: number): TokenBucket {
  const out = emptyBucket();
  let raw: string;
  try {
    raw = readFileSync(filePath, "utf8");
  } catch {
    return out;
  }
  const byCall = new Map<string, Omit<TokenBucket, "turns">>();
  let anonIdx = 0;
  let turnDurations = 0;
  let userPrompts = 0;
  for (const line of raw.split("\n")) {
    if (!line) continue;
    const hasUsage = line.includes("input_tokens");
    const hasTurnMarker = line.includes("turn_duration") || line.includes('"type":"user"') || line.includes('"type": "user"');
    if (!hasUsage && !hasTurnMarker) continue;
    let j: any;
    try {
      j = JSON.parse(line);
    } catch {
      continue;
    }
    const ts = typeof j.timestamp === "string" ? Date.parse(j.timestamp) : typeof j.timestamp === "number" ? j.timestamp : NaN;
    if (!Number.isFinite(ts) || ts < since) continue;

    if (j.type === "system" && j.subtype === "turn_duration") {
      turnDurations += 1;
      continue;
    }
    if (j.type === "user" && !j.isMeta) {
      const c = j.message?.content;
      const isToolRes = Array.isArray(c) && c.length > 0 && c.every((x: any) => x?.type === "tool_result");
      if (!isToolRes) userPrompts += 1;
      continue;
    }

    if (!hasUsage) continue;
    const u = j.message?.usage ?? j.usage;
    if (!u || typeof u !== "object") continue;
    const input = num(u.input_tokens);
    const output = num(u.output_tokens);
    const cachedRead = num(u.cache_read_input_tokens);
    const cachedWrite = num(u.cache_creation_input_tokens);
    const thought = num(u.output_tokens_details?.thinking_tokens);
    // `thinking_tokens` est un sous-ensemble de `output_tokens` chez Claude : ne pas le compter deux fois.
    const fresh = input + output + cachedWrite;
    const total = fresh + cachedRead;
    if (total <= 0) continue;
    const msgId = typeof j.message?.id === "string" ? j.message.id : "";
    const reqId = typeof j.requestId === "string" ? j.requestId : "";
    const callKey = msgId || reqId ? `${msgId}:${reqId}` : `anon:${anonIdx++}`;
    byCall.set(callKey, {
      freshTokens: fresh,
      totalTokens: total,
      inputTokens: input,
      outputTokens: output,
      cachedReadTokens: cachedRead,
      cachedWriteTokens: cachedWrite,
      thoughtTokens: thought,
    });
  }
  for (const b of byCall.values()) {
    out.freshTokens += b.freshTokens;
    out.totalTokens += b.totalTokens;
    out.inputTokens += b.inputTokens;
    out.outputTokens += b.outputTokens;
    out.cachedReadTokens += b.cachedReadTokens;
    out.cachedWriteTokens += b.cachedWriteTokens;
    out.thoughtTokens += b.thoughtTokens;
  }
  if (byCall.size > 0) {
    out.turns = turnDurations > 0 ? turnDurations : userPrompts > 0 ? userPrompts : 1;
  }
  return out;
}
