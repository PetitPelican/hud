// Lire le rangement de l'app Claude (onglet Code) pour le reprendre dans le
// cockpit : ses sections, la section de chaque session, la session qui en a
// lancé une autre, et la conversation de Claude Code derrière chacune.
//
// Ces fichiers sont ceux de l'app, sans contrat public : relevés le 10/12/2026
// sous Windows (app de bureau), ils peuvent changer avec elle. On n'y lit que
// ce qui suit, en lecture seule, et rien d'autre de ses réglages :
//   <dossier>/claude_desktop_config.json → preferences.epitaxyPrefs :
//     « dframe-group-scopes »[portée] = { groups: [{id, name}], assignments: { "code:<session>": <groupe> } }
//     « dframe-code-sections »[portée].sections = [{ id, kind: "manual", order }]
//   <dossier>/claude-code-sessions/<compte>/<organisation>/local_*.json, une par session :
//     sessionId, cliSessionId, cwd, title, isArchived, lastActivityAt, model, effort, permissionMode, spawnedFrom.sessionId
import { closeSync, existsSync, openSync, readdirSync, readFileSync, readSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { noticeTag } from "../../../packages/protocol/src/index.ts";

export type AppGroup = { origin: string; name: string; order: number };
export type AppSession = {
  origin: string;
  cliSessionId: string | null;
  cwd: string;
  title: string;
  parentOrigin: string | null;
  groupOrigin: string | null;
  pinned?: boolean;
  archived: boolean;
  at: number;
  model: string | null;
  /** L'effort de réflexion (low, medium, high…) et le mode d'autorisation (auto, plan…) réglés là-bas. */
  effort: string | null;
  mode: string | null;
};
export type AppLayout = { groups: AppGroup[]; sessions: AppSession[] };

/** Le dossier de données de l'app Claude sur cette machine, ou `null`. */
export function findClaudeAppDir(): string | null {
  const env = process.env.COCKPIT_CLAUDE_APP_DIR;
  if (env) return existsSync(env) ? env : null;
  // Sous Windows (mesuré) ; sur le Mac, pas mesuré : les deux emplacements probables.
  const bases = [process.env.LOCALAPPDATA && join(process.env.LOCALAPPDATA, "Claude-Data"), join(homedir(), "Library", "Application Support", "Claude-Data"), join(homedir(), "Library", "Application Support", "Claude")].filter(
    (b): b is string => Boolean(b) && existsSync(b as string),
  );
  for (const base of bases) {
    if (existsSync(join(base, "claude-code-sessions"))) return base;
    const inner = readdirSync(base)
      .filter((n) => n.startsWith("claude_") && existsSync(join(base, n, "claude-code-sessions")))
      .map((n) => join(base, n));
    if (inner[0]) return inner[0];
  }
  return null;
}

const str = (v: unknown): string | null => (typeof v === "string" && v ? v : null);

/** Les dossiers de sessions, un par portée (compte/organisation), le plus récent d'abord. */
function scopes(dir: string): { key: string; path: string; at: number }[] {
  const root = join(dir, "claude-code-sessions");
  if (!existsSync(root)) return [];
  const out: { key: string; path: string; at: number }[] = [];
  for (const a of readdirSync(root)) {
    const pa = join(root, a);
    if (!statSync(pa).isDirectory()) continue;
    for (const o of readdirSync(pa)) {
      const po = join(pa, o);
      if (!statSync(po).isDirectory()) continue;
      const files = readdirSync(po).filter((f) => /^local_.+\.json$/.test(f));
      const at = Math.max(0, ...files.map((f) => statSync(join(po, f)).mtimeMs));
      out.push({ key: `${a}/${o}`, path: po, at });
    }
  }
  return out.sort((x, y) => y.at - x.at);
}

/** Relit le rangement de l'app Claude. Une portée seulement : celle où l'on a travaillé le plus récemment. */
export function readClaudeApp(dir: string): AppLayout {
  const scope = scopes(dir)[0];
  if (!scope) return { groups: [], sessions: [] };
  // Sur macOS, `claude_desktop_config.json` peut vivre dans le dossier parent ou ~/Library/Application Support/Claude.
  let prefs: any = {};
  const cfgCandidates = [
    join(dir, "claude_desktop_config.json"),
    join(dirname(dir), "claude_desktop_config.json"),
    join(homedir(), "Library", "Application Support", "Claude", "claude_desktop_config.json"),
  ];
  for (const cfgPath of cfgCandidates) {
    if (!existsSync(cfgPath)) continue;
    try {
      const parsed = JSON.parse(readFileSync(cfgPath, "utf8"))?.preferences?.epitaxyPrefs;
      if (parsed && typeof parsed === "object") {
        prefs = parsed;
        break;
      }
    } catch {
      /* essaie le candidat suivant */
    }
  }
  // Charge d'abord les fichiers de sessions pour pouvoir recouper la bonne portée dans `dframe-group-scopes`.
  const rawSessions: Array<{ origin: string; j: any }> = [];
  for (const f of readdirSync(scope.path)) {
    if (!/^local_.+\.json$/.test(f)) continue;
    let j: any;
    try {
      j = JSON.parse(readFileSync(join(scope.path, f), "utf8"));
    } catch {
      continue;
    }
    const origin = str(j?.sessionId);
    const cwd = str(j?.cwd);
    if (!origin || !cwd) continue;
    rawSessions.push({ origin, j });
  }
  const originSet = new Set(rawSessions.map((r) => r.origin));
  const groupScopes: Record<string, any> = prefs["dframe-group-scopes"] && typeof prefs["dframe-group-scopes"] === "object" ? prefs["dframe-group-scopes"] : {};
  let scopeKey = scope.key;
  if (!groupScopes[scopeKey]) {
    // Repli macOS : choisit la portée de `dframe-group-scopes` dont les assignations recoupent le plus nos sessions.
    let bestKey = scopeKey;
    let bestHits = -1;
    for (const [k, val] of Object.entries(groupScopes)) {
      const asgn = val && typeof val === "object" && val.assignments && typeof val.assignments === "object" ? val.assignments : {};
      let hits = 0;
      for (const ak of Object.keys(asgn)) {
        const id = ak.startsWith("code:") ? ak.slice(5) : ak;
        if (originSet.has(id)) hits++;
      }
      if (hits > bestHits || (hits === bestHits && Array.isArray((val as any)?.groups) && (val as any).groups.length > 0)) {
        bestHits = hits;
        bestKey = k;
      }
    }
    scopeKey = bestKey;
  }
  const g = groupScopes[scopeKey] ?? {};
  const order = new Map<string, number>();
  const sections = prefs["dframe-code-sections"]?.[scopeKey]?.sections ?? prefs["dframe-code-sections"]?.[scope.key]?.sections;
  if (Array.isArray(sections)) for (const s of sections) if (s?.kind === "manual" && str(s.id)) order.set(s.id, Number(s.order) || 0);
  const groups: AppGroup[] = (Array.isArray(g.groups) ? g.groups : [])
    .filter((x: any) => str(x?.id) && str(x?.name) && (x.mode === undefined || x.mode === "code"))
    .map((x: any, i: number) => ({ origin: x.id, name: x.name, order: order.get(x.id) ?? 100 + i }))
    .sort((a: AppGroup, b: AppGroup) => a.order - b.order);
  const assigned: Record<string, unknown> = g.assignments && typeof g.assignments === "object" ? g.assignments : {};
  const known = new Set(groups.map((x) => x.origin));
  // Sessions épinglées dans l'app Claude (plusieurs clés possibles selon version).
  const pinnedSet = new Set<string>();
  const rawPinned = prefs["dframe-pinned-sessions"]?.[scopeKey] ?? prefs["dframe-pinned"]?.[scopeKey] ?? prefs["dframe-pinned-sessions"] ?? prefs["dframe-pinned"];
  if (Array.isArray(rawPinned)) {
    for (const id of rawPinned) if (typeof id === "string") pinnedSet.add(id.startsWith("code:") ? id.slice(5) : id);
  }
  const sessions: AppSession[] = [];
  for (const { origin, j } of rawSessions) {
    const cwd = str(j.cwd)!;
    const group = str(assigned["code:" + origin]) ?? str(assigned[origin]);
    sessions.push({
      origin,
      cliSessionId: str(j.cliSessionId),
      cwd,
      title: str(j.title) ?? "Session",
      parentOrigin: str(j.spawnedFrom?.sessionId),
      groupOrigin: group && known.has(group) ? group : null,
      pinned: j.isPinned === true || pinnedSet.has(origin),
      archived: j.isArchived === true,
      at: Number(j.lastActivityAt) || Number(j.createdAt) || 0,
      model: str(j.model),
      effort: str(j.effort),
      mode: str(j.permissionMode),
    });
  }
  // Une session lancée par une autre, sans section à elle, se range avec sa mère (comme dans l'app).
  const byOrigin = new Map(sessions.map((s) => [s.origin, s]));
  for (const s of sessions) {
    const seen = new Set<string>();
    let p = s;
    while (!s.groupOrigin && p.parentOrigin && !seen.has(p.parentOrigin)) {
      seen.add(p.parentOrigin);
      const parent = byOrigin.get(p.parentOrigin);
      if (!parent) break;
      if (parent.groupOrigin) s.groupOrigin = parent.groupOrigin;
      p = parent;
    }
  }
  return { groups, sessions };
}

// ── lecture directe d'un transcript Claude Code sur le disque ────────────
// Évite de démarrer un processus Claude Code complet + `session/load` juste
// pour relire la conversation d'une session reprise. On ne lit que la fin du
// fichier (8 Mo max, une session peut peser 500 Mo) : ~15 ms au lieu de 15 s.

const MAX_TAIL_BYTES = 8 * 1024 * 1024;
const MAX_HISTORY_MESSAGES = 300;
const MAX_HISTORY_CHARS = 20_000;

function extractClaudeText(content: unknown): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  const parts: string[] = [];
  for (const b of content) {
    if (b && typeof b === "object" && (b as any).type === "text" && typeof (b as any).text === "string") {
      parts.push((b as any).text);
    }
  }
  return parts.join("");
}

/** Retrouve le fichier `.jsonl` d'une session Claude Code sans lire le contenu des autres dossiers. */
function findTranscriptFile(cwd: string, cliSessionId: string, root: string): string | null {
  if (!cliSessionId || /[\\/]|\.\./.test(cliSessionId) || !existsSync(root)) return null;
  const file = `${cliSessionId}.jsonl`;
  const slug = cwd.replace(/[^A-Za-z0-9]/g, "-");
  const direct = join(root, slug, file);
  if (existsSync(direct)) return direct;
  try {
    for (const d of readdirSync(root)) {
      const candidate = join(root, d, file);
      if (existsSync(candidate)) return candidate;
    }
  } catch {
    /* dossier illisible */
  }
  return null;
}

/**
 * Relit les derniers messages (user, assistant, notice) d'un transcript Claude Code
 * directement sur le disque. Rend `null` si le fichier est absent ou vide.
 */
/** La fin d'un transcript (au plus `MAX_TAIL_BYTES`, à partir d'une ligne entière), ou `null` s'il est absent ou vide. */
function readTranscriptTail(cwd: string, cliSessionId: string, projectsRoot: string): string | null {
  const path = findTranscriptFile(cwd, cliSessionId, projectsRoot);
  if (!path) return null;
  try {
    const size = statSync(path).size;
    if (size <= 0) return null;
    if (size <= MAX_TAIL_BYTES) return readFileSync(path, "utf8");
    const fd = openSync(path, "r");
    try {
      const buf = Buffer.alloc(MAX_TAIL_BYTES);
      const n = readSync(fd, buf, 0, MAX_TAIL_BYTES, size - MAX_TAIL_BYTES);
      const raw = buf.subarray(0, n).toString("utf8");
      const nl = raw.indexOf("\n");
      return nl >= 0 ? raw.slice(nl + 1) : raw;
    } finally {
      closeSync(fd);
    }
  } catch {
    return null;
  }
}

/**
 * L'effort que Claude Code a vraiment appliqué au dernier tour, tel qu'il l'inscrit
 * dans le transcript (champ `effort` d'une réponse). `null` tant qu'aucun tour ne le dit :
 * l'adaptateur ACP ne transmet pas l'effort que Claude Code prend quand rien n'est imposé.
 */
export function readClaudeEffort(cwd: string, cliSessionId: string, projectsRoot: string = join(homedir(), ".claude", "projects")): string | null {
  const text = readTranscriptTail(cwd, cliSessionId, projectsRoot);
  if (!text) return null;
  const lines = text.split(/\r?\n/);
  for (let i = lines.length - 1; i >= 0; i--) {
    const line = lines[i]!;
    if (!line.includes('"effort"')) continue;
    let entry: any;
    try {
      entry = JSON.parse(line);
    } catch {
      continue;
    }
    if (entry?.type === "assistant" && typeof entry.effort === "string" && entry.effort) return entry.effort;
  }
  return null;
}

export function readClaudeTranscript(
  cwd: string,
  cliSessionId: string,
  projectsRoot: string = join(homedir(), ".claude", "projects"),
): { role: "user" | "assistant" | "notice"; text: string }[] | null {
  const text = readTranscriptTail(cwd, cliSessionId, projectsRoot);
  if (!text) return null;
  const list: { role: "user" | "assistant" | "notice"; text: string }[] = [];
  for (const line of text.split(/\r?\n/)) {
    if (!line || (line[0] !== "{" && line.trim()[0] !== "{")) continue;
    let entry: any;
    try {
      entry = JSON.parse(line);
    } catch {
      continue;
    }
    if (entry?.isMeta === true) continue;
    const kind = entry?.type;
    if (kind !== "user" && kind !== "assistant") continue;
    const raw = extractClaudeText(entry?.message?.content).trim();
    if (!raw) continue;
    if (kind === "user") {
      const tag = noticeTag(raw);
      if (tag === "silent") continue;
      if (tag) {
        list.push({ role: "notice", text: raw });
        continue;
      }
    }
    list.push({ role: kind, text: raw });
  }
  if (!list.length) return null;
  return list
    .slice(-MAX_HISTORY_MESSAGES)
    .map((m) => (m.text.length > MAX_HISTORY_CHARS ? { ...m, text: m.text.slice(0, MAX_HISTORY_CHARS) + " […]" } : m));
}

const HEAD_BYTES = 32 * 1024;

/**
 * Inventorie les sessions Claude Code lancées en CLI (terminal, tmux, cmux) depuis
 * `~/.claude/projects/<slug>/<sessionId>.jsonl`. Fonctionne sous macOS, Linux et Windows,
 * même si l'app Claude Desktop n'est pas installée sur la machine.
 */
export function readClaudeCliSessions(
  projectsRoot: string = join(homedir(), ".claude", "projects"),
  limit = 150,
): AppSession[] {
  if (!existsSync(projectsRoot)) return [];
  const candidates: { path: string; id: string; mtime: number }[] = [];
  try {
    for (const dir of readdirSync(projectsRoot)) {
      const fullDir = join(projectsRoot, dir);
      try {
        if (!statSync(fullDir).isDirectory()) continue;
      } catch {
        continue;
      }
      let files: string[];
      try {
        files = readdirSync(fullDir);
      } catch {
        continue;
      }
      for (const f of files) {
        if (!f.endsWith(".jsonl")) continue;
        const id = f.slice(0, -6);
        if (!id || /^agent-/i.test(id)) continue;
        const full = join(fullDir, f);
        try {
          const st = statSync(full);
          if (st.isFile() && st.size > 0) candidates.push({ path: full, id, mtime: Math.round(st.mtimeMs) });
        } catch {
          /* ignore */
        }
      }
    }
  } catch {
    return [];
  }

  candidates.sort((a, b) => b.mtime - a.mtime);
  const out: AppSession[] = [];
  for (const c of candidates) {
    if (out.length >= limit) break;
    let raw = "";
    try {
      const fd = openSync(c.path, "r");
      try {
        const buf = Buffer.alloc(HEAD_BYTES);
        const n = readSync(fd, buf, 0, HEAD_BYTES, 0);
        raw = buf.subarray(0, n).toString("utf8");
      } finally {
        closeSync(fd);
      }
    } catch {
      continue;
    }
    let cwd: string | null = null;
    let title: string | null = null;
    let firstPrompt: string | null = null;
    let model: string | null = null;
    let sidechain = false;
    for (const line of raw.split(/\r?\n/)) {
      if (!line || line.trim()[0] !== "{") continue;
      let entry: any;
      try {
        entry = JSON.parse(line);
      } catch {
        continue;
      }
      if (entry?.isSidechain === true) {
        sidechain = true;
        break;
      }
      if (!cwd && typeof entry?.cwd === "string" && entry.cwd.trim()) cwd = entry.cwd.trim();
      if (!model && typeof entry?.message?.model === "string") model = entry.message.model;
      if (typeof entry?.customTitle === "string" && entry.customTitle.trim()) title = entry.customTitle.trim();
      if (!title && entry?.type === "summary" && typeof entry?.summary === "string" && entry.summary.trim()) title = entry.summary.trim();
      if (!firstPrompt && entry?.type === "user" && entry?.isMeta !== true) {
        const txt = extractClaudeText(entry?.message?.content).trim();
        if (txt && !noticeTag(txt)) firstPrompt = txt.replace(/\s+/g, " ").slice(0, 90);
      }
    }
    if (sidechain || !cwd || !existsSync(cwd)) continue;
    // Ignore les sessions internes de sondage d'usage HUD.
    if (/[\\/]\.agent-cockpit[\\/]usage$/i.test(cwd)) continue;
    const base = cwd.replace(/[\\/]+$/, "").split(/[\\/]/).pop() || "Session CLI";
    out.push({
      origin: `cli:${c.id}`,
      cliSessionId: c.id,
      cwd,
      title: (title || firstPrompt || base).slice(0, 120),
      parentOrigin: null,
      groupOrigin: null,
      archived: false,
      at: c.mtime,
      model,
      effort: null,
      mode: null,
    });
  }
  return out;
}

/**
 * Fusionne le rangement de l'app Claude Desktop avec les sessions CLI (tmux/cmux) non encore présentes :
 * dédoublonne par identifiant CLI ET par dossier `cwd` (au plus 1 dernière session CLI par dossier
 * absent de l'app Claude, pour éviter d'importer des dizaines d'anciens fils en double).
 */
export function mergeClaudeCliSessions(layout: AppLayout, cliSessions: AppSession[]): { layout: AppLayout; addedCli: number } {
  const norm = (p: string) => p.replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase();
  const knownIds = new Set<string>();
  const knownCwds = new Set<string>();
  for (const s of layout.sessions) {
    if (s.cliSessionId) knownIds.add(s.cliSessionId);
    if (!s.archived && s.cwd) knownCwds.add(norm(s.cwd));
  }
  const sortedCli = [...cliSessions].sort((a, b) => b.at - a.at);
  const extra: AppSession[] = [];
  for (const s of sortedCli) {
    if (!s.cliSessionId || knownIds.has(s.cliSessionId)) continue;
    const key = norm(s.cwd);
    if (knownCwds.has(key)) continue;
    knownIds.add(s.cliSessionId);
    knownCwds.add(key);
    extra.push(s);
  }
  return {
    layout: {
      groups: layout.groups,
      sessions: [...layout.sessions, ...extra],
    },
    addedCli: extra.length,
  };
}
