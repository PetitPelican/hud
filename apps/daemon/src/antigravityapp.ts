// Lire les conversations locales d'Antigravity (App + CLI) depuis sa base
// SQLite `conversation_summaries.db` en lecture seule. Seule écriture : le titre (`nameAntigravityConversation`).
// Permet à HUD de lister les conversations existantes dans les dossiers
// autorisés, de les importer sans doublon (avec leur `conversation_id` natif
// pour `session/load`), et de relire leur historique depuis `conversations_fts`.
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";

export type AntigravityConv = {
  id: string;
  title: string;
  preview: string;
  cwd: string;
  updatedAt: number;
  stepCount: number;
  source: "app" | "cli";
};

/** Chemin de la base locale des résumés Antigravity, ou `null` si absente. */
export function findAntigravityDb(): string | null {
  const env = process.env.COCKPIT_AGY_DB;
  if (env) return existsSync(env) ? env : null;
  const p = join(homedir(), ".gemini", "antigravity", "conversation_summaries.db");
  return existsSync(p) ? p : null;
}

/** Décode une URI `file:///c%3A/...` ou `file:///C:/...` en chemin local. */
export function uriToPath(uri: string): string | null {
  if (!uri || typeof uri !== "string") return null;
  try {
    if (/^file:\/\//i.test(uri)) return fileURLToPath(uri);
    return uri;
  } catch {
    return null;
  }
}

function parseWorkspace(raw: unknown): string | null {
  if (typeof raw !== "string" || !raw.trim()) return null;
  try {
    const arr = JSON.parse(raw);
    if (Array.isArray(arr)) {
      for (const u of arr) {
        const p = uriToPath(String(u ?? ""));
        if (p) return p;
      }
    }
  } catch {
    return uriToPath(raw);
  }
  return null;
}

function parseTimestamp(raw: unknown): number {
  if (typeof raw === "number" && Number.isFinite(raw)) return raw;
  if (typeof raw !== "string" || !raw.trim() || raw.startsWith("0001-")) return 0;
  // Format Go/SQLite : « 2026-12-18 09:18:02.0280179+00:00 » → ISO standard.
  const iso = raw.replace(" ", "T").replace(/(\.\d{3})\d+/, "$1");
  const t = Date.parse(iso);
  return Number.isFinite(t) ? t : 0;
}

/** Liste les conversations principales (hors sous-agents) d'Antigravity sur cette machine. */
export function readAntigravityConversations(dbPath: string, limit = 120): AntigravityConv[] {
  if (!existsSync(dbPath)) return [];
  const db = new DatabaseSync(dbPath, { readOnly: true });
  try {
    const rows = db
      .prepare(
        `SELECT conversation_id, title, preview, step_count, last_modified_time, workspace_uris, source, nesting_depth, killed, app_data_dir
         FROM conversation_summaries
         WHERE COALESCE(nesting_depth, 0) = 0 AND COALESCE(killed, 0) = 0 AND workspace_uris IS NOT NULL AND workspace_uris != '' AND workspace_uris != '[]'
         ORDER BY last_modified_time DESC
         LIMIT ?`,
      )
      .all(limit) as any[];
    const out: AntigravityConv[] = [];
    for (const r of rows) {
      const id = typeof r.conversation_id === "string" ? r.conversation_id.trim() : "";
      const cwd = parseWorkspace(r.workspace_uris);
      if (!id || !cwd || !existsSync(cwd)) continue;
      const title = (typeof r.title === "string" && r.title.trim()) || (typeof r.preview === "string" && r.preview.trim().slice(0, 80)) || "Conversation Antigravity";
      const preview = typeof r.preview === "string" ? r.preview.trim().slice(0, 200) : "";
      const source: "app" | "cli" = r.app_data_dir === "antigravity-cli" || /CLI/i.test(String(r.source ?? "")) ? "cli" : "app";
      out.push({
        id,
        title: title.slice(0, 120),
        preview,
        cwd,
        updatedAt: parseTimestamp(r.last_modified_time),
        stepCount: Number(r.step_count ?? 0),
        source,
      });
    }
    return out;
  } catch {
    return [];
  } finally {
    db.close();
  }
}

const MAX_MESSAGES = 300;
const MAX_CHARS = 20_000;

/** Relit les échanges texte d'une conversation Antigravity depuis `conversations_fts` (lecture seule). */
export function readAntigravityTranscript(dbPath: string, conversationId: string): { role: "user" | "assistant"; text: string }[] {
  if (!existsSync(dbPath) || !conversationId) return [];
  const db = new DatabaseSync(dbPath, { readOnly: true });
  try {
    const rows = db
      .prepare("SELECT user_body, agent_body FROM conversations_fts WHERE conversation_id = ? ORDER BY CAST(chunk_index AS INTEGER) ASC")
      .all(conversationId) as { user_body?: unknown; agent_body?: unknown }[];
    const out: { role: "user" | "assistant"; text: string }[] = [];
    for (const r of rows) {
      const u = typeof r.user_body === "string" ? r.user_body.trim() : "";
      const a = typeof r.agent_body === "string" ? r.agent_body.trim() : "";
      if (u) out.push({ role: "user", text: u.length > MAX_CHARS ? u.slice(0, MAX_CHARS) + " […]" : u });
      if (a) out.push({ role: "assistant", text: a.length > MAX_CHARS ? a.slice(0, MAX_CHARS) + " […]" : a });
    }
    return out.slice(-MAX_MESSAGES);
  } catch {
    return [];
  } finally {
    db.close();
  }
}

/**
 * Donne à une conversation le nom de l'agent. CONTOURNEMENT assumé (accord de l'humain, 29/12/2026) : Antigravity
 * n'offre pas de renommer par le protocole, HUD écrit donc le titre dans sa base interne. Si Google en change la
 * forme, rien ne casse : le titre choisi par Antigravity reste.
 */
export function nameAntigravityConversation(dbPath: string, conversationId: string, title: string): boolean {
  if (!existsSync(dbPath)) return false;
  let db: DatabaseSync | undefined;
  try {
    db = new DatabaseSync(dbPath, { timeout: 500 });
    return Number(db.prepare("UPDATE conversation_summaries SET title = ? WHERE conversation_id = ? AND title IS NOT ?").run(title, conversationId, title).changes) > 0;
  } catch (e) {
    console.error("titre Antigravity non écrit :", (e as Error).message);
    return false;
  } finally {
    db?.close();
  }
}
