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
import { separerAvis } from "../../../packages/protocol/src/avis.ts";
import { sansMarquesCollage } from "../../../packages/protocol/src/collages.ts";

export type AppGroup = { origin: string; name: string; order: number };
export type AppSession = {
  origin: string;
  cliSessionId: string | null;
  bridgeId?: string | null;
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
export type AppLayout = { groups: AppGroup[]; sessions: AppSession[]; assignments?: Record<string, string> };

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

/** Extrait les objets JSON équilibrés qui suivent une clé donnée dans un tampon texte (ex. journal LevelDB). */
function extractJsonAfterKey(text: string, key: string): any[] {
  const out: any[] = [];
  let pos = 0;
  while ((pos = text.indexOf(key, pos)) !== -1) {
    const start = text.indexOf("{", pos + key.length);
    if (start === -1) break;
    let depth = 0;
    let inStr = false;
    let esc = false;
    let end = -1;
    const limit = Math.min(text.length, start + 300_000);
    for (let i = start; i < limit; i++) {
      const ch = text[i];
      if (inStr) {
        if (esc) esc = false;
        else if (ch === "\\") esc = true;
        else if (ch === '"') inStr = false;
      } else {
        if (ch === '"') inStr = true;
        else if (ch === "{") depth++;
        else if (ch === "}") {
          depth--;
          if (depth === 0) {
            end = i + 1;
            break;
          }
        }
      }
    }
    if (end !== -1) {
      try {
        const parsed = JSON.parse(text.slice(start, end));
        if (parsed && typeof parsed === "object") out.push(parsed);
      } catch {
        /* fragment incomplet dans le journal */
      }
    }
    pos = start + 1;
  }
  return out;
}

function readVarint(buf: Buffer, pos: number): [number, number] {
  let val = 0;
  let shift = 0;
  while (pos < buf.length) {
    const b = buf[pos++]!;
    val += (b & 0x7f) * 2 ** shift;
    if ((b & 0x80) === 0) return [val, pos];
    shift += 7;
    if (shift > 49) return [0, -1];
  }
  return [0, -1];
}

function snappyUncompress(src: Buffer): Buffer | null {
  const [len, start] = readVarint(src, 0);
  if (start < 0 || len > 16 * 1024 * 1024) return null;
  const out = Buffer.allocUnsafe(len);
  let pos = start;
  let op = 0;
  while (pos < src.length && op < len) {
    const tag = src[pos++]!;
    const kind = tag & 3;
    if (kind === 0) {
      let l = (tag >> 2) + 1;
      if (l > 60) {
        const extra = l - 60;
        if (pos + extra > src.length) return null;
        l = 0;
        for (let i = 0; i < extra; i++) l |= src[pos++]! << (8 * i);
        l += 1;
      }
      if (pos + l > src.length || op + l > len) return null;
      src.copy(out, op, pos, pos + l);
      pos += l;
      op += l;
    } else {
      let l: number;
      let off: number;
      if (kind === 1) {
        if (pos >= src.length) return null;
        l = ((tag >> 2) & 7) + 4;
        off = ((tag & 0xe0) << 3) | src[pos++]!;
      } else if (kind === 2) {
        if (pos + 2 > src.length) return null;
        l = (tag >> 2) + 1;
        off = src[pos]! | (src[pos + 1]! << 8);
        pos += 2;
      } else {
        if (pos + 4 > src.length) return null;
        l = (tag >> 2) + 1;
        off = (src[pos]! | (src[pos + 1]! << 8) | (src[pos + 2]! << 16) | (src[pos + 3]! << 24)) >>> 0;
        pos += 4;
      }
      if (off === 0 || off > op || op + l > len) return null;
      for (let i = 0; i < l; i++) out[op + i] = out[op - off + i]!;
      op += l;
    }
  }
  return op === len ? out : null;
}

const LDB_MAGIC = Buffer.from([0x57, 0xfb, 0x80, 0x8b, 0x24, 0x75, 0x47, 0xdb]);

/** Décompresse les blocs d'une table LevelDB (`.ldb`, Snappy ou brut) en texte UTF-8. */
function readLdbText(filePath: string): string {
  const buf = readFileSync(filePath);
  if (buf.length < 48 || !buf.subarray(buf.length - 8).equals(LDB_MAGIC)) return "";
  const footer = buf.subarray(buf.length - 48, buf.length - 8);
  let p = readVarint(footer, 0)[1];
  if (p < 0) return "";
  p = readVarint(footer, p)[1];
  if (p < 0) return "";
  const [idxOff, p2] = readVarint(footer, p);
  if (p2 < 0) return "";
  const [idxSize] = readVarint(footer, p2);
  const readBlock = (off: number, sz: number): Buffer | null => {
    if (off < 0 || sz < 0 || off + sz + 5 > buf.length) return null;
    const raw = buf.subarray(off, off + sz);
    const type = buf[off + sz];
    if (type === 0) return raw;
    if (type === 1) return snappyUncompress(raw);
    return null;
  };
  const idx = readBlock(idxOff, idxSize);
  if (!idx || idx.length < 4) return "";
  const numRestarts = idx.readUInt32LE(idx.length - 4);
  const limit = idx.length - 4 - numRestarts * 4;
  const chunks: string[] = [];
  let pos = 0;
  while (pos < limit) {
    let nonShared: number;
    let valLen: number;
    [, pos] = readVarint(idx, pos);
    [nonShared, pos] = readVarint(idx, pos);
    [valLen, pos] = readVarint(idx, pos);
    if (pos < 0 || pos + nonShared + valLen > limit) break;
    pos += nonShared;
    const val = idx.subarray(pos, pos + valLen);
    pos += valLen;
    const [bOff, vp] = readVarint(val, 0);
    if (vp < 0) continue;
    const [bSz] = readVarint(val, vp);
    const blk = readBlock(bOff, bSz);
    if (blk) chunks.push(blk.toString("utf8"));
  }
  return chunks.join("\n");
}

/**
 * Relit en lecture seule les sections et assignations stockées dans le Local Storage LevelDB
 * de Claude Desktop (utilisé par les versions récentes sur macOS pour les sessions Remote Control / bridge).
 */
function readLeveldbLayout(dir: string): { customGroupsByScope: Record<string, any>; codeSidebarByScope: Record<string, any> } {
  const empty = { customGroupsByScope: {}, codeSidebarByScope: {} };
  const ldbDir = join(dir, "Local Storage", "leveldb");
  if (!existsSync(ldbDir)) return empty;
  let files: { path: string; isLdb: boolean; mtime: number }[];
  try {
    files = readdirSync(ldbDir)
      .filter((f) => f.endsWith(".log") || f.endsWith(".ldb"))
      .map((f) => {
        const p = join(ldbDir, f);
        return { path: p, isLdb: f.endsWith(".ldb"), mtime: statSync(p).mtimeMs };
      })
      .sort((a, b) => b.mtime - a.mtime)
      .slice(0, 8);
  } catch {
    return empty;
  }
  let customGroupsByScope: Record<string, any> = {};
  let codeSidebarByScope: Record<string, any> = {};
  for (const f of files) {
    let text = "";
    try {
      text = f.isLdb ? readLdbText(f.path) : readFileSync(f.path, "utf8");
    } catch {
      continue;
    }
    if (!text) continue;
    if (!Object.keys(customGroupsByScope).length) {
      const found = extractJsonAfterKey(text, '"customGroupsByScope":');
      if (found.length) customGroupsByScope = found[found.length - 1];
    }
    if (!Object.keys(codeSidebarByScope).length) {
      const found = extractJsonAfterKey(text, '"codeSidebarByScope":');
      if (found.length) codeSidebarByScope = found[found.length - 1];
    }
    if (Object.keys(customGroupsByScope).length && Object.keys(codeSidebarByScope).length) break;
  }
  return { customGroupsByScope, codeSidebarByScope };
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
  const ldb = readLeveldbLayout(dir);
  const rawGroupScopes: Record<string, any> = prefs["dframe-group-scopes"] && typeof prefs["dframe-group-scopes"] === "object" ? prefs["dframe-group-scopes"] : {};
  const groupScopes: Record<string, any> = Object.keys(rawGroupScopes).length ? rawGroupScopes : ldb.customGroupsByScope;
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
  const sectionGroups = new Map<string, { id: string; name: string; order: number }>();
  const stripCode = (id: string) => (id.startsWith("code:") ? id.slice(5) : id);
  const memberAssignments: Record<string, string> = {};
  const sectionsSources = [
    prefs["dframe-code-sections"]?.[scopeKey]?.sections,
    prefs["dframe-code-sections"]?.[scope.key]?.sections,
    ldb.codeSidebarByScope?.[scopeKey]?.sections,
    ldb.codeSidebarByScope?.[scope.key]?.sections,
  ];
  for (const sections of sectionsSources) {
    if (!Array.isArray(sections)) continue;
    for (const s of sections) {
      if (s?.kind !== "manual" || !str(s.id)) continue;
      const ord = Number(s.order) || 0;
      if (!order.has(s.id)) order.set(s.id, ord);
      if (str(s.name) && !sectionGroups.has(s.id)) sectionGroups.set(s.id, { id: s.id, name: s.name, order: ord });
      if (Array.isArray(s.members)) {
        for (const m of s.members) if (typeof m === "string" && m) memberAssignments[stripCode(m)] = s.id;
      }
    }
  }
  const groupList: Array<{ id: string; name: string; mode?: string }> =
    Array.isArray(g.groups) && g.groups.length
      ? g.groups
      : [...sectionGroups.values()].map((s) => ({ id: s.id, name: s.name }));
  const groups: AppGroup[] = groupList
    .filter((x: any) => str(x?.id) && str(x?.name) && (x.mode === undefined || x.mode === "code"))
    .map((x: any, i: number) => ({ origin: x.id, name: x.name, order: order.get(x.id) ?? 100 + i }))
    .sort((a: AppGroup, b: AppGroup) => a.order - b.order);
  const assigned: Record<string, unknown> = g.assignments && typeof g.assignments === "object" ? g.assignments : {};
  const known = new Set(groups.map((x) => x.origin));
  const allAssignments: Record<string, string> = {};
  for (const [k, v] of Object.entries(assigned)) {
    if (typeof v === "string" && known.has(v)) allAssignments[stripCode(k)] = v;
  }
  for (const [k, v] of Object.entries(memberAssignments)) {
    if (known.has(v)) allAssignments[k] = v;
  }
  // Sessions épinglées dans l'app Claude (plusieurs clés possibles selon version).
  const pinnedSet = new Set<string>();
  const rawPinned = prefs["dframe-pinned-sessions"]?.[scopeKey] ?? prefs["dframe-pinned"]?.[scopeKey] ?? prefs["dframe-pinned-sessions"] ?? prefs["dframe-pinned"];
  if (Array.isArray(rawPinned)) {
    for (const id of rawPinned) if (typeof id === "string") pinnedSet.add(stripCode(id));
  }
  const sessions: AppSession[] = [];
  for (const { origin, j } of rawSessions) {
    const cwd = str(j.cwd)!;
    const group = str(assigned["code:" + origin]) ?? str(assigned[origin]) ?? str(allAssignments[origin]);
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
  return Object.keys(allAssignments).length ? { groups, sessions, assignments: allAssignments } : { groups, sessions };
}

// ── lecture directe d'un transcript Claude Code sur le disque ────────────
// Évite de démarrer un processus Claude Code complet + `session/load` juste
// pour relire la conversation d'une session reprise. On ne lit que la fin du
// fichier (8 Mo max, une session peut peser 500 Mo) : ~15 ms au lieu de 15 s.

const MAX_TAIL_BYTES = 8 * 1024 * 1024;
const MAX_HISTORY_MESSAGES = 300;
const MAX_HISTORY_CHARS = 20_000;

export function extractClaudeText(content: unknown): string {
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
export function findTranscriptFile(cwd: string, cliSessionId: string, root: string): string | null {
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
export function readTranscriptTail(cwd: string, cliSessionId: string, projectsRoot: string): string | null {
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

/** Le journal d'une conversation de Claude Code et sa taille, pour en lire la suite ; `null` s'il n'est pas là. */
export function journalClaude(cwd: string, cliSessionId: string, projectsRoot: string = join(homedir(), ".claude", "projects")): { path: string; size: number } | null {
  const path = findTranscriptFile(cwd, cliSessionId, projectsRoot);
  try {
    return path ? { path, size: statSync(path).size } : null;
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
    let raw = extractClaudeText(entry?.message?.content).trim();
    if (!raw) continue;
    if (kind === "user") {
      // Les avis joints par HUD : le message d'abord, leur trace dessous.
      const { avis, reste } = separerAvis(raw);
      if (avis) {
        if (reste && noticeTag(reste) === null) list.push({ role: "user", text: reste });
        list.push({ role: "notice", text: avis });
        continue;
      }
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
const TAIL_META_BYTES = 64 * 1024;

/**
 * Retrouve le vrai chemin sur disque correspondant au slug de `~/.claude/projects/<slug>`
 * (utile quand un très gros transcript commence par >32 Ko de métadonnées/snapshots avant le premier `cwd`).
 */
function resolveProjectSlug(slug: string): string | null {
  if (!slug || !slug.startsWith("-")) return null;
  const target = slug.slice(1);
  const walk = (base: string, rem: string): string | null => {
    if (!rem) return base;
    let entries: string[];
    try {
      entries = readdirSync(base);
    } catch {
      return null;
    }
    const matches: { name: string; rest: string }[] = [];
    for (const name of entries) {
      const enc = name.replace(/[^A-Za-z0-9]/g, "-");
      if (rem === enc) matches.push({ name, rest: "" });
      else if (rem.startsWith(enc + "-")) matches.push({ name, rest: rem.slice(enc.length + 1) });
    }
    // Essaie d'abord les noms les plus longs (ex. « Soleil QA » avant « Soleil »).
    matches.sort((a, b) => b.name.length - a.name.length);
    for (const m of matches) {
      const next = join(base, m.name);
      try {
        if (!statSync(next).isDirectory()) continue;
      } catch {
        continue;
      }
      const found = walk(next, m.rest);
      if (found) return found;
    }
    return null;
  };
  return walk("/", target);
}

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
  const candidates: { path: string; slug: string; id: string; size: number; mtime: number }[] = [];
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
          if (st.isFile() && st.size > 0) candidates.push({ path: full, slug: dir, id, size: st.size, mtime: Math.round(st.mtimeMs) });
        } catch {
          /* ignore */
        }
      }
    }
  } catch {
    return [];
  }

  candidates.sort((a, b) => b.mtime - a.mtime);
  const slugCache = new Map<string, string | null>();
  const out: AppSession[] = [];
  for (const c of candidates) {
    if (out.length >= limit) break;
    let headRaw = "";
    let tailRaw = "";
    try {
      const fd = openSync(c.path, "r");
      try {
        const buf = Buffer.alloc(Math.min(HEAD_BYTES, c.size));
        const n = readSync(fd, buf, 0, buf.length, 0);
        headRaw = buf.subarray(0, n).toString("utf8");
        if (c.size > HEAD_BYTES) {
          const tLen = Math.min(TAIL_META_BYTES, c.size);
          const tBuf = Buffer.alloc(tLen);
          const tn = readSync(fd, tBuf, 0, tLen, c.size - tLen);
          tailRaw = tBuf.subarray(0, tn).toString("utf8");
        }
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
    let bridgeId: string | null = null;
    let sidechain = false;
    const scan = (raw: string, isTail: boolean) => {
      const lines = raw.split(/\r?\n/);
      if (isTail && lines.length > 1) lines.shift();
      for (const line of lines) {
        if (!line || line.trim()[0] !== "{") continue;
        let entry: any;
        try {
          entry = JSON.parse(line);
        } catch {
          continue;
        }
        if (!isTail && entry?.isSidechain === true) {
          sidechain = true;
          break;
        }
        if (!cwd && typeof entry?.cwd === "string" && entry.cwd.trim()) cwd = entry.cwd.trim();
        if (!model && typeof entry?.message?.model === "string") model = entry.message.model;
        if (!bridgeId && entry?.type === "bridge-session" && typeof entry?.bridgeSessionId === "string" && entry.bridgeSessionId.trim()) {
          bridgeId = entry.bridgeSessionId.trim();
        }
        if (typeof entry?.customTitle === "string" && entry.customTitle.trim()) title = entry.customTitle.trim();
        if (!title && entry?.type === "summary" && typeof entry?.summary === "string" && entry.summary.trim()) title = entry.summary.trim();
        if (!isTail && !firstPrompt && entry?.type === "user" && entry?.isMeta !== true) {
          const txt = extractClaudeText(entry?.message?.content).trim();
          if (txt && !noticeTag(txt)) firstPrompt = sansMarquesCollage(txt).replace(/\s+/g, " ").trim().slice(0, 90);
        }
      }
    };
    scan(headRaw, false);
    if (!sidechain && tailRaw && (!cwd || !title || !bridgeId || !model)) scan(tailRaw, true);
    if (!sidechain && (!cwd || !existsSync(cwd))) {
      if (!slugCache.has(c.slug)) slugCache.set(c.slug, resolveProjectSlug(c.slug));
      const resolved = slugCache.get(c.slug);
      if (resolved) cwd = resolved;
    }
    if (sidechain || !cwd || !existsSync(cwd)) continue;
    // Ignore les sessions internes de sondage d'usage HUD.
    if (/[\\/]\.agent-cockpit[\\/]usage$/i.test(cwd)) continue;
    const base = cwd.replace(/[\\/]+$/, "").split(/[\\/]/).pop() || "Session CLI";
    out.push({
      origin: `cli:${c.id}`,
      cliSessionId: c.id,
      ...(bridgeId ? { bridgeId } : {}),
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
  const knownGroups = new Set(layout.groups.map((g) => g.origin));
  const assignments = layout.assignments ?? {};
  for (const s of layout.sessions) {
    if (s.cliSessionId) knownIds.add(s.cliSessionId);
    if (!s.archived && s.cwd) knownCwds.add(norm(s.cwd));
  }
  const resolveGroup = (s: AppSession): string | null => {
    if (s.groupOrigin && knownGroups.has(s.groupOrigin)) return s.groupOrigin;
    const keys = [s.bridgeId, s.bridgeId?.replace(/^cse_/, "session_"), s.cliSessionId, s.origin].filter((k): k is string => Boolean(k));
    for (const k of keys) {
      const g = assignments[k];
      if (g && knownGroups.has(g)) return g;
    }
    return null;
  };
  const enrichedCli = cliSessions.map((s) => {
    const groupOrigin = resolveGroup(s);
    return groupOrigin !== s.groupOrigin ? { ...s, groupOrigin } : s;
  });
  // Privilégie une session CLI rattachée à une section Claude Desktop, puis la plus récente.
  const sortedCli = [...enrichedCli].sort((a, b) => Number(Boolean(b.groupOrigin)) - Number(Boolean(a.groupOrigin)) || b.at - a.at);
  const extra: AppSession[] = [];
  for (const s of sortedCli) {
    if (!s.cliSessionId || knownIds.has(s.cliSessionId)) continue;
    const key = norm(s.cwd);
    if (knownCwds.has(key)) continue;
    knownIds.add(s.cliSessionId);
    knownCwds.add(key);
    extra.push(s);
  }
  const sessions = [...layout.sessions, ...extra];
  const usedGroups = new Set(sessions.map((s) => s.groupOrigin).filter((g): g is string => Boolean(g)));
  const groups = layout.sessions.length === 0 ? layout.groups.filter((g) => usedGroups.has(g.origin)) : layout.groups;
  return {
    layout: {
      groups,
      sessions,
    },
    addedCli: extra.length,
  };
}
