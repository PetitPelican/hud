// Les pages et artefacts que les agents ont écrits, toutes sessions confondues :
// ce que l'onglet « Pages » montre, à la façon des artefacts de l'app Claude.
//
// Une page, c'est un fichier HTML qu'un agent a réellement écrit ou publié en
// artefact (un geste FINI), qui existe encore et se trouve dans le dossier de sa session,
// OU un artefact Markdown (.md) écrit par une session Antigravity dans son dossier
// brain/<conversation-id>/ (hors .system_generated/ et scratch/).
import { closeSync, openSync, readdirSync, readSync, realpathSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { resolve, sep } from "node:path";
import { locate, secret } from "./files.ts";
import type { PageEntry } from "../../../packages/protocol/src/index.ts";

/** Préfixe virtuel pour un artefact natif Antigravity (dossier brain/<conversation-id>/). */
export const ARTIFACT_PREFIX = "@artifact/";

const SAFE_ID = /^[A-Za-z0-9._-]+$/;
const MARKDOWN = /\.(?:md|markdown)$/i;

type Tool = { kind: string; status: string; path: string | null; publishes: boolean };

/** Le fichier qu'une publication d'artefact met en ligne : la page d'entrée. */
export function published(title: unknown, input: any): string | null {
  const path =
    title === "Artifact"
      ? input?.file_path
      : typeof title === "string" && /^mcp__.*artifacts?__publish_files$/i.test(title) && Array.isArray(input?.files)
        ? input.files.find((f: any) => f?.as === "index.html")?.path
        : null;
  return typeof path === "string" && path ? path : null;
}

export const LINK = /https:\/\/claude\.ai\/(?:code\/)?artifact\/[A-Za-z0-9_-]+/;

const PAGE = /\.html?$/i;

/**
 * Les fichiers écrits par chaque session, d'après ses gestes d'outil, le dernier
 * écrit en dernier ; `n` dit l'ordre des écritures, toutes sessions confondues
 * (les lignes arrivent dans l'ordre du temps).
 */
export function written(rows: Iterable<{ id: string; type: string; payload: string }>): Map<string, { path: string; n: number; url?: string }[]> {
  const tools = new Map<string, Tool>();
  const out = new Map<string, { path: string; n: number; url?: string }[]>();
  let n = 0;
  const done = (id: string, path: string, url?: string) => {
    const was = out.get(id) ?? [];
    const link = url ?? was.find((x) => x.path === path)?.url;
    const list = was.filter((x) => x.path !== path);
    list.push({ path, n: ++n, ...(link ? { url: link } : {}) });
    out.set(id, list);
  };
  for (const r of rows) {
    let p: any;
    try {
      p = JSON.parse(r.payload);
    } catch {
      continue;
    }
    // Un fichier montré par l'agent (`show_artifact`) est une page au même titre qu'un fichier écrit.
    if (r.type === "artifact") {
      if (p && typeof p.path === "string" && p.path) done(r.id, p.path);
      continue;
    }
    if (!p || typeof p.toolCallId !== "string") continue;
    const key = r.id + "\0" + p.toolCallId;
    const was = tools.get(key);
    const t: Tool =
      r.type === "tool_use_start"
        ? {
            kind: String(p.kind ?? "other"),
            status: String(p.status ?? "pending"),
            path: published(p.title, p.input) ?? ((Array.isArray(p.paths) && typeof p.paths[0] === "string" && p.paths[0]) || null),
            publishes: published(p.title, p.input) !== null,
          }
        : was
          ? { ...was }
          : { kind: "other", status: "pending", path: null, publishes: false };
    if (r.type === "tool_use_update") {
      if (typeof p.status === "string") t.status = p.status;
      if (typeof p.diff?.path === "string" && p.diff.path) t.path = p.diff.path;
    }
    tools.set(key, t);
    // Seul un geste fini compte : une écriture qui attend ton accord, ou qui a échoué, n'a rien produit.
    if ((t.kind === "edit" || t.publishes) && t.status === "completed" && t.path && was?.status !== "completed") done(r.id, t.path, t.publishes ? LINK.exec(r.payload)?.[0] : undefined);
  }
  return out;
}

/** Le titre qu'une page se donne, lu dans son début. */
export function pageTitle(abs: string): string | null {
  const fd = openSync(abs, "r");
  try {
    const buf = Buffer.alloc(16384);
    const head = buf.subarray(0, readSync(fd, buf, 0, buf.length, 0)).toString("utf8");
    const m = /<title[^>]*>([^<]*)<\/title>/i.exec(head);
    const t = m?.[1]?.replace(/\s+/g, " ").trim();
    return t ? t.slice(0, 200) : null;
  } finally {
    closeSync(fd);
  }
}

/** Le titre qu'un document Markdown se donne : son premier titre de niveau 1, sans frontmatter. */
export function markdownTitle(abs: string): string | null {
  const fd = openSync(abs, "r");
  try {
    const buf = Buffer.alloc(16384);
    let head = buf.subarray(0, readSync(fd, buf, 0, buf.length, 0)).toString("utf8");
    if (head.startsWith("---\n") || head.startsWith("---\r\n")) {
      const end = head.indexOf("\n---", 3);
      if (end !== -1) head = head.slice(end + 4);
    }
    const m = /^#\s+(.+)$/m.exec(head);
    const t = m?.[1]?.replace(/[*_`~]/g, "").replace(/\s+/g, " ").trim();
    return t ? t.slice(0, 200) : null;
  } finally {
    closeSync(fd);
  }
}

/**
 * Le chemin relatif à l'intérieur du dossier d'artefacts Antigravity d'une session,
 * ou `null` si le chemin n'est pas un artefact ou vise un dossier exclu (.system_generated, scratch, caché).
 */
export function artifactSubpath(path: string): string | null {
  if (!path.startsWith(ARTIFACT_PREFIX)) return null;
  const sub = path.slice(ARTIFACT_PREFIX.length).replace(/\\/g, "/").replace(/^\/+/, "");
  if (!sub || sub.includes("\0")) return null;
  const segs = sub.split("/");
  if (segs.some((s) => !s || s === "." || s === ".." || s.startsWith("."))) return null;
  if (segs[0]?.toLowerCase() === "scratch") return null;
  if (secret(sub)) return null;
  return sub;
}

/** Le dossier d'artefacts Antigravity d'une session, s'il existe sur le disque. */
export function antigravityArtifactDir(
  session: { provider?: string; providerSessionId?: string | null; providerSessions?: Record<string, string> },
  brainRoot: string = resolve(homedir(), ".gemini", "antigravity-cli", "brain"),
): string | null {
  const agyId = session.providerSessions?.antigravity ?? (session.provider === "antigravity" ? session.providerSessionId : null);
  if (!agyId || !SAFE_ID.test(agyId) || agyId === "." || agyId === "..") return null;
  try {
    const root = realpathSync.native(brainRoot);
    const dir = realpathSync.native(resolve(root, agyId));
    const norm = (p: string) => (process.platform === "win32" ? p.toLowerCase() : p);
    if (!norm(dir).startsWith(norm(root).replace(/[\\/]+$/, "") + sep)) return null;
    if (!statSync(dir).isDirectory()) return null;
    return dir;
  } catch {
    return null;
  }
}

function walkArtifacts(root: string, dir: string, prefix: string, depth: number, out: { abs: string; rel: string; updatedAt: number }[]): void {
  if (depth > 4) return;
  let entries;
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    return;
  }
  const norm = (p: string) => (process.platform === "win32" ? p.toLowerCase() : p);
  const rootPrefix = norm(root).replace(/[\\/]+$/, "") + sep;
  for (const e of entries) {
    if (e.name.startsWith(".")) continue;
    if (depth === 0 && e.name.toLowerCase() === "scratch") continue;
    const rel = prefix ? `${prefix}/${e.name}` : e.name;
    if (secret(rel)) continue;
    const full = resolve(dir, e.name);
    let real: string;
    let st;
    try {
      real = realpathSync.native(full);
      if (!norm(real).startsWith(rootPrefix)) continue;
      st = statSync(real);
    } catch {
      continue;
    }
    if (st.isDirectory()) {
      walkArtifacts(root, real, rel, depth + 1, out);
    } else if (st.isFile() && MARKDOWN.test(e.name)) {
      out.push({ abs: real, rel, updatedAt: Math.round(st.mtimeMs) });
    }
  }
}

/**
 * Les pages et artefacts de toutes les sessions, le plus récemment écrit d'abord.
 * Un même fichier écrit depuis deux sessions (même dossier) n'apparaît qu'une fois,
 * sous la dernière qui l'a écrit. Ce qui a disparu, ou sort du dossier de sa
 * session, ou peut porter un secret, n'est pas montré.
 */
export function listPages(
  sessions: { id: string; cwd: string; provider?: string; providerSessionId?: string | null; providerSessions?: Record<string, string> }[],
  rows: Iterable<{ id: string; type: string; payload: string }>,
  max = 200,
  brainRoot?: string | null,
): PageEntry[] {
  const cwd = new Map(sessions.map((s) => [s.id, s.cwd]));
  const seen = new Map<string, { page: PageEntry; n: number }>();
  for (const [id, files] of written(rows)) {
    const dir = cwd.get(id);
    if (!dir) continue;
    for (const { path, n, url } of files) {
      if (!PAGE.test(path)) continue;
      let found: ReturnType<typeof locate>;
      try {
        found = locate(dir, path);
      } catch {
        continue;
      }
      const key = process.platform === "win32" ? found.abs.toLowerCase() : found.abs;
      if ((seen.get(key)?.n ?? 0) > n) continue; // une autre session l'a écrit plus tard
      const page = { sessionId: id, path: found.rel, name: found.rel.split("/").pop()!, title: pageTitle(found.abs), updatedAt: Math.round(statSync(found.abs).mtimeMs), ...(url ? { url } : {}) };
      seen.set(key, { page, n });
    }
  }
  if (brainRoot !== null) {
    const root = brainRoot ?? resolve(homedir(), ".gemini", "antigravity-cli", "brain");
    for (const s of sessions) {
      const artDir = antigravityArtifactDir(s, root);
      if (!artDir) continue;
      const found: { abs: string; rel: string; updatedAt: number }[] = [];
      walkArtifacts(artDir, artDir, "", 0, found);
      for (const f of found) {
        const key = process.platform === "win32" ? f.abs.toLowerCase() : f.abs;
        if (seen.has(key)) continue;
        const page: PageEntry = {
          sessionId: s.id,
          path: ARTIFACT_PREFIX + f.rel,
          name: f.rel.split("/").pop()!,
          title: markdownTitle(f.abs),
          updatedAt: f.updatedAt,
        };
        seen.set(key, { page, n: 0 });
      }
    }
  }
  return [...seen.values()]
    .map((x) => x.page)
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .slice(0, max);
}
