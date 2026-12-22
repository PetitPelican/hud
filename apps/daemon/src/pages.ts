// Les pages que les agents ont écrites, toutes sessions confondues : ce que
// l'onglet « Pages » montre, à la façon des artefacts de l'app Claude.
//
// Une page, c'est un fichier HTML qu'un agent a réellement écrit (un geste
// d'écriture FINI), qui existe encore et se trouve dans le dossier de sa session.
// Le journal dit lesquels ; le disque dit s'ils sont encore là, et depuis quand.
import { closeSync, openSync, readSync, statSync } from "node:fs";
import { locate } from "./files.ts";
import type { PageEntry } from "../../../packages/protocol/src/index.ts";

type Tool = { kind: string; status: string; path: string | null };

const PAGE = /\.html?$/i;

/**
 * Les fichiers écrits par chaque session, d'après ses gestes d'outil, le dernier
 * écrit en dernier ; `n` dit l'ordre des écritures, toutes sessions confondues
 * (les lignes arrivent dans l'ordre du temps).
 */
export function written(rows: Iterable<{ id: string; type: string; payload: string }>): Map<string, { path: string; n: number }[]> {
  const tools = new Map<string, Tool>();
  const out = new Map<string, { path: string; n: number }[]>();
  let n = 0;
  const done = (id: string, path: string) => {
    const list = (out.get(id) ?? []).filter((x) => x.path !== path);
    list.push({ path, n: ++n });
    out.set(id, list);
  };
  for (const r of rows) {
    let p: any;
    try {
      p = JSON.parse(r.payload);
    } catch {
      continue;
    }
    if (!p || typeof p.toolCallId !== "string") continue;
    const key = r.id + "\0" + p.toolCallId;
    const was = tools.get(key);
    const t: Tool =
      r.type === "tool_use_start"
        ? { kind: String(p.kind ?? "other"), status: String(p.status ?? "pending"), path: (Array.isArray(p.paths) && typeof p.paths[0] === "string" && p.paths[0]) || null }
        : was
          ? { ...was }
          : { kind: "other", status: "pending", path: null };
    if (r.type === "tool_use_update") {
      if (typeof p.status === "string") t.status = p.status;
      if (typeof p.diff?.path === "string" && p.diff.path) t.path = p.diff.path;
    }
    tools.set(key, t);
    // Seul un geste fini compte : une écriture qui attend ton accord, ou qui a échoué, n'a rien produit.
    if (t.kind === "edit" && t.status === "completed" && t.path && was?.status !== "completed") done(r.id, t.path);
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

/**
 * Les pages de toutes les sessions, la plus récemment écrite d'abord. Un même
 * fichier écrit depuis deux sessions (même dossier) n'apparaît qu'une fois,
 * sous la dernière qui l'a écrit. Ce qui a disparu, ou sort du dossier de sa
 * session, ou peut porter un secret, n'est pas montré.
 */
export function listPages(sessions: { id: string; cwd: string }[], rows: Iterable<{ id: string; type: string; payload: string }>, max = 200): PageEntry[] {
  const cwd = new Map(sessions.map((s) => [s.id, s.cwd]));
  const seen = new Map<string, { page: PageEntry; n: number }>();
  for (const [id, files] of written(rows)) {
    const dir = cwd.get(id);
    if (!dir) continue;
    for (const { path, n } of files) {
      if (!PAGE.test(path)) continue;
      let found: ReturnType<typeof locate>;
      try {
        found = locate(dir, path);
      } catch {
        continue;
      }
      const key = process.platform === "win32" ? found.abs.toLowerCase() : found.abs;
      if ((seen.get(key)?.n ?? 0) > n) continue; // une autre session l'a écrit plus tard
      const page = { sessionId: id, path: found.rel, name: found.rel.split("/").pop()!, title: pageTitle(found.abs), updatedAt: Math.round(statSync(found.abs).mtimeMs) };
      seen.set(key, { page, n });
    }
  }
  return [...seen.values()]
    .map((x) => x.page)
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .slice(0, max);
}
