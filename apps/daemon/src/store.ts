// La mémoire du service : sessions et événements, dans une base SQLite locale.
// Chaque événement porte un numéro (seq) propre à sa session, sans trou : c'est
// ce qui permet à l'écran de dire « j'en suis au 42 » et de recevoir la suite.
import { DatabaseSync, type StatementSync } from "node:sqlite";
import { isQuotaLimitMessage } from "./normalize.ts";
import { searchSegments, segments, type Hit } from "./search.ts";
import type {
  Choice,
  Command,
  EventType,
  NormalizedEvent,
  ProviderId,
  Section,
  SessionKind,
  SessionOption,
  SessionStatus,
  SessionSummary,
  WorktreeInfo,
} from "../../../packages/protocol/src/index.ts";

/** `effort` : l'effort de réflexion voulu, redonné à l'agent à chaque reprise comme le modèle. */
/** `titleFixed` : l'humain a nommé la session, le titre proposé par l'agent ne le remplace plus. */
/** `providerSessions` : dernier identifiant de session connu par fournisseur (permet la bascule aller-retour). */
/** `handoffPending` : un changement d'agent a eu lieu ; le prochain message embarque le contexte du fil. */
export type SessionRow = SessionSummary & {
  providerSessionId: string | null;
  providerSessions: Partial<Record<ProviderId, string>>;
  handoffPending: boolean;
  always: string[];
  titleFixed: boolean;
  effort: string | null;
};

type Patch = Partial<
  Pick<
    SessionRow,
    "provider" | "title" | "model" | "mode" | "effort" | "status" | "providerSessionId" | "providerSessions" | "handoffPending" | "models" | "modes" | "always" | "options" | "commands" | "archived" | "titleFixed" | "pinned" | "preview"
  >
>;

export class Store {
  private db: DatabaseSync;
  /** Les requêtes de l'écriture d'un événement, préparées une fois (audit du CTO, 22/12 : 1,2 à 1,4 ms par événement). */
  private ecriture?: { seq: StatementSync; insert: StatementSync; update: StatementSync };

  constructor(file: string) {
    this.db = new DatabaseSync(file);
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      -- En WAL, NORMAL ne force le disque qu'aux points de contrôle : un plantage du service ne perd rien, une
      -- coupure de courant peut perdre les toutes dernières écritures. Le prix d'un fsync par événement en moins.
      PRAGMA synchronous = NORMAL;
      CREATE TABLE IF NOT EXISTS sessions (
        id TEXT PRIMARY KEY, provider TEXT NOT NULL, title TEXT NOT NULL, cwd TEXT NOT NULL,
        model TEXT, mode TEXT, status TEXT NOT NULL, provider_session_id TEXT,
        created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, last_seq INTEGER NOT NULL DEFAULT 0,
        models TEXT NOT NULL DEFAULT '[]', modes TEXT NOT NULL DEFAULT '[]', always TEXT NOT NULL DEFAULT '[]'
      );
      CREATE TABLE IF NOT EXISTS events (
        session_id TEXT NOT NULL, seq INTEGER NOT NULL, ts INTEGER NOT NULL,
        type TEXT NOT NULL, payload TEXT NOT NULL,
        PRIMARY KEY (session_id, seq)
      );
    `);
    // Les appareils abonnés aux notifications poussées.
    this.db.exec(`CREATE TABLE IF NOT EXISTS push_subs (endpoint TEXT PRIMARY KEY, p256dh TEXT NOT NULL, auth TEXT NOT NULL, created_at INTEGER NOT NULL)`);
    // Une base d'avant ces colonnes les reçoit ici : rien à migrer à la main.
    const have = new Set((this.db.prepare("PRAGMA table_info(sessions)").all() as { name: string }[]).map((c) => c.name));
    for (const col of ["options", "commands"]) if (!have.has(col)) this.db.exec(`ALTER TABLE sessions ADD COLUMN ${col} TEXT NOT NULL DEFAULT '[]'`);
    if (!have.has("worktree")) this.db.exec("ALTER TABLE sessions ADD COLUMN worktree TEXT");
    for (const col of ["archived", "title_fixed", "pinned"]) if (!have.has(col)) this.db.exec(`ALTER TABLE sessions ADD COLUMN ${col} INTEGER NOT NULL DEFAULT 0`);
    if (!have.has("preview")) this.db.exec("ALTER TABLE sessions ADD COLUMN preview TEXT");
    if (!have.has("read_seq")) this.db.exec("ALTER TABLE sessions ADD COLUMN read_seq INTEGER");
    if (!have.has("kind")) this.db.exec("ALTER TABLE sessions ADD COLUMN kind TEXT NOT NULL DEFAULT 'code'");
    for (const col of ["parent_id", "section_id", "origin", "effort", "effort_seen"]) if (!have.has(col)) this.db.exec(`ALTER TABLE sessions ADD COLUMN ${col} TEXT`);
    if (!have.has("provider_sessions")) this.db.exec("ALTER TABLE sessions ADD COLUMN provider_sessions TEXT NOT NULL DEFAULT '{}'");
    if (!have.has("handoff_pending")) this.db.exec("ALTER TABLE sessions ADD COLUMN handoff_pending INTEGER NOT NULL DEFAULT 0");
    // Les sections de la liste, rangées par l'humain (ou reprises de l'app Claude).
    this.db.exec(`CREATE TABLE IF NOT EXISTS sections (id TEXT PRIMARY KEY, name TEXT NOT NULL, position REAL NOT NULL, collapsed INTEGER NOT NULL DEFAULT 0, origin TEXT)`);
    // Réglages persistants du service (politique de contexte par profil / agent, etc.).
    this.db.exec(`CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)`);
  }

  getSetting<T>(key: string): T | null {
    const r = this.db.prepare("SELECT value FROM settings WHERE key = ?").get(key) as { value?: string } | undefined;
    if (!r?.value) return null;
    try {
      return JSON.parse(r.value) as T;
    } catch {
      return null;
    }
  }

  setSetting(key: string, value: unknown): void {
    this.db.prepare("INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(key, JSON.stringify(value));
  }

  // ── les sections ──────────────────────────────────────────────────────

  private section(r: any): Section {
    return { id: r.id, name: r.name, position: Number(r.position), collapsed: Number(r.collapsed) === 1, origin: r.origin ?? null };
  }

  listSections(): Section[] {
    return this.db.prepare("SELECT * FROM sections ORDER BY position, name").all().map((r) => this.section(r));
  }

  getSection(id: string): Section | null {
    const r = this.db.prepare("SELECT * FROM sections WHERE id = ?").get(id);
    return r ? this.section(r) : null;
  }

  sectionByOrigin(origin: string): Section | null {
    const r = this.db.prepare("SELECT * FROM sections WHERE origin = ?").get(origin);
    return r ? this.section(r) : null;
  }

  createSection(s: { id: string; name: string; position: number; origin?: string | null }): Section {
    this.db.prepare("INSERT INTO sections (id, name, position, origin) VALUES (?, ?, ?, ?)").run(s.id, s.name, s.position, s.origin ?? null);
    return this.getSection(s.id)!;
  }

  updateSection(id: string, patch: Partial<Pick<Section, "name" | "position" | "collapsed">>): Section | null {
    if (patch.name !== undefined) this.db.prepare("UPDATE sections SET name = ? WHERE id = ?").run(patch.name, id);
    if (patch.position !== undefined) this.db.prepare("UPDATE sections SET position = ? WHERE id = ?").run(patch.position, id);
    if (patch.collapsed !== undefined) this.db.prepare("UPDATE sections SET collapsed = ? WHERE id = ?").run(patch.collapsed ? 1 : 0, id);
    return this.getSection(id);
  }

  /** Supprime une section ; ses sessions retournent dans « Récents ». */
  deleteSection(id: string): void {
    this.db.prepare("UPDATE sessions SET section_id = NULL WHERE section_id = ?").run(id);
    this.db.prepare("DELETE FROM sections WHERE id = ?").run(id);
  }

  /** La session a-t-elle déjà un événement de ce genre ? */
  hasEvent(sessionId: string, type: EventType): boolean {
    return Boolean(this.db.prepare("SELECT 1 FROM events WHERE session_id = ? AND type = ? LIMIT 1").get(sessionId, type));
  }

  /** Le dernier événement d'un type donné pour cette session, ou `null`. */
  lastEvent(sessionId: string, type: EventType, provider: ProviderId): NormalizedEvent | null {
    const r = this.db.prepare("SELECT seq, ts, type, payload FROM events WHERE session_id = ? AND type = ? ORDER BY seq DESC LIMIT 1").get(sessionId, type) as any;
    if (!r) return null;
    return { seq: Number(r.seq), sessionId, provider, timestamp: Number(r.ts), type: r.type as EventType, payload: JSON.parse(r.payload) };
  }

  sessionByOrigin(origin: string): SessionRow | null {
    const r = this.db.prepare("SELECT * FROM sessions WHERE origin = ?").get(origin);
    return r ? this.row(r) : null;
  }

  close(): void {
    this.db.close();
  }

  private row(r: any): SessionRow {
    return {
      id: r.id,
      provider: r.provider as ProviderId,
      kind: r.kind === "chat" ? "chat" : "code",
      title: r.title,
      cwd: r.cwd,
      model: r.model ?? null,
      mode: r.mode ?? null,
      effort: r.effort ?? null,
      status: r.status as SessionStatus,
      createdAt: Number(r.created_at),
      updatedAt: Number(r.updated_at),
      lastSeq: Number(r.last_seq),
      models: JSON.parse(r.models) as Choice[],
      modes: JSON.parse(r.modes) as Choice[],
      options: JSON.parse(r.options) as SessionOption[],
      commands: (JSON.parse(r.commands) as Command[]).map((c) =>
        c.description && c.description.length > 120 ? { ...c, description: c.description.slice(0, 119) + "…" } : c,
      ),
      worktree: r.worktree ? (JSON.parse(r.worktree) as WorktreeInfo) : null,
      archived: Number(r.archived) === 1,
      titleFixed: Number(r.title_fixed) === 1,
      pinned: Number(r.pinned) === 1,
      preview: typeof r.preview === "string" ? r.preview : null,
      ...(r.read_seq != null ? { readSeq: Number(r.read_seq) } : {}),
      parentId: r.parent_id ?? null,
      sectionId: r.section_id ?? null,
      origin: r.origin ?? null,
      effortSeen: typeof r.effort_seen === "string" ? r.effort_seen : null,
      providerSessionId: r.provider_session_id ?? null,
      providerSessions: r.provider_sessions ? (JSON.parse(r.provider_sessions) as Partial<Record<ProviderId, string>>) : {},
      handoffPending: Number(r.handoff_pending ?? 0) === 1,
      always: JSON.parse(r.always) as string[],
    };
  }

  createSession(s: {
    id: string;
    provider: ProviderId;
    kind?: SessionKind;
    title: string;
    cwd: string;
    model?: string | null;
    mode?: string | null;
    effort?: string | null;
    worktree?: WorktreeInfo | null;
    parentId?: string | null;
    sectionId?: string | null;
    origin?: string | null;
    providerSessionId?: string | null;
    titleFixed?: boolean;
    /** Le moment de la dernière activité, pour une session reprise d'ailleurs. */
    at?: number;
  }): SessionRow {
    const now = s.at ?? Date.now();
    this.db
      .prepare(
        "INSERT INTO sessions (id, provider, kind, title, cwd, model, mode, effort, status, created_at, updated_at, worktree, parent_id, section_id, origin, provider_session_id, title_fixed) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'idle', ?, ?, ?, ?, ?, ?, ?, ?)",
      )
      .run(
        s.id,
        s.provider,
        s.kind ?? "code",
        s.title,
        s.cwd,
        s.model ?? null,
        s.mode ?? null,
        s.effort ?? null,
        now,
        now,
        s.worktree ? JSON.stringify(s.worktree) : null,
        s.parentId ?? null,
        s.sectionId ?? null,
        s.origin ?? null,
        s.providerSessionId ?? null,
        s.titleFixed ? 1 : 0,
      );
    return this.getSession(s.id)!;
  }

  /** Range une session (section, parent, réglages repris) sans toucher à son heure : la liste ne la remonte pas pour autant. */
  placeSession(id: string, patch: { sectionId?: string | null; parentId?: string | null; title?: string; model?: string | null; mode?: string | null; effort?: string | null }): SessionRow | null {
    for (const k of ["model", "mode", "effort"] as const) if (patch[k] !== undefined) this.db.prepare(`UPDATE sessions SET ${k} = ? WHERE id = ?`).run(patch[k], id);
    if (patch.sectionId !== undefined) this.db.prepare("UPDATE sessions SET section_id = ? WHERE id = ?").run(patch.sectionId, id);
    if (patch.parentId !== undefined) this.db.prepare("UPDATE sessions SET parent_id = ? WHERE id = ?").run(patch.parentId, id);
    if (patch.title !== undefined) this.db.prepare("UPDATE sessions SET title = ? WHERE id = ?").run(patch.title, id);
    return this.getSession(id);
  }

  getSession(id: string): SessionRow | null {
    const r = this.db.prepare("SELECT * FROM sessions WHERE id = ?").get(id);
    return r ? this.row(r) : null;
  }

  listSessions(): SessionRow[] {
    return this.db.prepare("SELECT * FROM sessions ORDER BY updated_at DESC").all().map((r) => this.row(r));
  }

  updateSession(id: string, patch: Patch): SessionRow | null {
    const cols: string[] = [];
    const vals: any[] = [];
    const set = (c: string, v: unknown) => {
      cols.push(c + " = ?");
      vals.push(v);
    };
    if (patch.provider !== undefined) set("provider", patch.provider);
    if (patch.title !== undefined) set("title", patch.title);
    if (patch.model !== undefined) set("model", patch.model);
    if (patch.mode !== undefined) set("mode", patch.mode);
    if (patch.effort !== undefined) set("effort", patch.effort);
    if (patch.status !== undefined) set("status", patch.status);
    if (patch.providerSessionId !== undefined) set("provider_session_id", patch.providerSessionId);
    if (patch.providerSessions !== undefined) set("provider_sessions", JSON.stringify(patch.providerSessions));
    if (patch.handoffPending !== undefined) set("handoff_pending", patch.handoffPending ? 1 : 0);
    if (patch.models !== undefined) set("models", JSON.stringify(patch.models));
    if (patch.modes !== undefined) set("modes", JSON.stringify(patch.modes));
    if (patch.always !== undefined) set("always", JSON.stringify(patch.always));
    if (patch.options !== undefined) set("options", JSON.stringify(patch.options));
    if (patch.commands !== undefined) set("commands", JSON.stringify(patch.commands));
    if (patch.archived !== undefined) set("archived", patch.archived ? 1 : 0);
    if (patch.titleFixed !== undefined) set("title_fixed", patch.titleFixed ? 1 : 0);
    if (patch.pinned !== undefined) set("pinned", patch.pinned ? 1 : 0);
    if (patch.preview !== undefined) set("preview", patch.preview);
    set("updated_at", Date.now());
    vals.push(id);
    this.db.prepare(`UPDATE sessions SET ${cols.join(", ")} WHERE id = ?`).run(...vals);
    return this.getSession(id);
  }

  /** Note l'effort vu au dernier tour, sans toucher `updated_at` : la session ne remonte pas dans la liste. Rend vrai s'il a changé. */
  setEffortSeen(id: string, effort: string | null): boolean {
    return Number(this.db.prepare("UPDATE sessions SET effort_seen = ? WHERE id = ? AND effort_seen IS NOT ?").run(effort, id, effort).changes) > 0;
  }

  /** Lue jusqu'au dernier événement, sans toucher `updated_at`. Rend vrai s'il y avait du nouveau à noter. */
  setReadSeq(id: string): boolean {
    return Number(this.db.prepare("UPDATE sessions SET read_seq = last_seq WHERE id = ? AND read_seq IS NOT last_seq").run(id).changes) > 0;
  }

  deleteSession(id: string): void {
    // Ses filles restent, rangées à sa place : elles remontent d'un cran.
    const parent = (this.db.prepare("SELECT parent_id FROM sessions WHERE id = ?").get(id) as { parent_id?: string | null } | undefined)?.parent_id ?? null;
    this.db.prepare("UPDATE sessions SET parent_id = ? WHERE parent_id = ?").run(parent, id);
    this.db.prepare("DELETE FROM events WHERE session_id = ?").run(id);
    this.db.prepare("DELETE FROM sessions WHERE id = ?").run(id);
  }

  /** Ajoute un événement à la suite de sa session et rend l'événement numéroté. */
  appendEvent(sessionId: string, provider: ProviderId, type: EventType, payload: unknown): NormalizedEvent {
    const ts = Date.now();
    const w = (this.ecriture ??= {
      seq: this.db.prepare("SELECT last_seq FROM sessions WHERE id = ?"),
      insert: this.db.prepare("INSERT INTO events (session_id, seq, ts, type, payload) VALUES (?, ?, ?, ?, ?)"),
      update: this.db.prepare("UPDATE sessions SET last_seq = ?, updated_at = ? WHERE id = ?"),
    });
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const r = w.seq.get(sessionId) as any;
      if (!r) throw new Error("session inconnue : " + sessionId);
      const seq = Number(r.last_seq) + 1;
      w.insert.run(sessionId, seq, ts, type, JSON.stringify(payload ?? null));
      w.update.run(seq, ts, sessionId);
      this.db.exec("COMMIT");
      return { seq, sessionId, provider, timestamp: ts, type, payload };
    } catch (e) {
      this.db.exec("ROLLBACK");
      throw e;
    }
  }

  /** Les événements d'une session après `lastSeq`, dans l'ordre. */
  eventsSince(sessionId: string, lastSeq: number, provider: ProviderId): NormalizedEvent[] {
    return this.db
      .prepare("SELECT seq, ts, type, payload FROM events WHERE session_id = ? AND seq > ? ORDER BY seq")
      .all(sessionId, lastSeq)
      .map((r: any) => ({
        seq: Number(r.seq),
        sessionId,
        provider,
        timestamp: Number(r.ts),
        type: r.type as EventType,
        payload: JSON.parse(r.payload),
      }));
  }

  /**
   * Les `tail` derniers événements d'une session, allégés des très gros contenus d'outils anciens,
   * précédés de l'état encore ouvert (file, contexte, plan, questions/autorisations non résolues).
   */
  eventsTail(sessionId: string, tail: number, provider: ProviderId): NormalizedEvent[] {
    const parse = (r: any): NormalizedEvent => ({
      seq: Number(r.seq),
      sessionId,
      provider,
      timestamp: Number(r.ts),
      type: r.type as EventType,
      payload: JSON.parse(r.payload),
    });
    const recent = (
      this.db
        .prepare("SELECT seq, ts, type, payload FROM (SELECT seq, ts, type, payload FROM events WHERE session_id = ? ORDER BY seq DESC LIMIT ?) ORDER BY seq")
        .all(sessionId, tail) as any[]
    ).map(parse);
    if (!recent.length) return recent;
    const firstSeq = recent[0]!.seq;
    const prefix: NormalizedEvent[] = [];
    if (firstSeq > 1) {
      // Derniers états globaux avant la fenêtre (contexte, plan).
      for (const kind of ["context_usage", "plan"] as const) {
        const row = this.db
          .prepare("SELECT seq, ts, type, payload FROM events WHERE session_id = ? AND seq < ? AND type = ? ORDER BY seq DESC LIMIT 1")
          .get(sessionId, firstSeq, kind);
        if (row) prefix.push(parse(row));
      }
      // File d'attente encore ouverte avant la fenêtre : ne jamais ressusciter des messages déjà partis (`message_unqueued`).
      const queueRows = this.db
        .prepare("SELECT seq, ts, type, payload FROM events WHERE session_id = ? AND seq < ? AND type IN ('message_queued', 'message_unqueued', 'queue_updated') ORDER BY seq")
        .all(sessionId, firstSeq) as any[];
      const openQueued = new Map<string, NormalizedEvent>();
      let lastQueueUpdate: NormalizedEvent | null = null;
      for (const r of queueRows) {
        const ev = parse(r);
        const p = ev.payload as any;
        if (ev.type === "message_queued" && typeof p?.queueId === "string") {
          openQueued.set(p.queueId, ev);
        } else if (ev.type === "message_unqueued" && typeof p?.queueId === "string") {
          openQueued.delete(p.queueId);
          if (openQueued.size === 0) lastQueueUpdate = null;
        } else if (ev.type === "queue_updated") {
          lastQueueUpdate = openQueued.size > 0 ? ev : null;
        }
      }
      for (const ev of openQueued.values()) prefix.push(ev);
      if (lastQueueUpdate && openQueued.size > 0) prefix.push(lastQueueUpdate);
      // Demandes d'autorisation ou questions posées avant la fenêtre et pas encore résolues.
      const pendingRows = this.db
        .prepare(
          "SELECT seq, ts, type, payload FROM events WHERE session_id = ? AND seq < ? AND type IN ('permission_request', 'permission_resolved', 'question_request', 'question_deferred', 'question_resolved') ORDER BY seq",
        )
        .all(sessionId, firstSeq) as any[];
      const openPerm = new Map<string, NormalizedEvent>();
      const openAsk = new Map<string, NormalizedEvent[]>();
      for (const r of pendingRows) {
        const ev = parse(r);
        const rid = (ev.payload as any)?.requestId;
        if (typeof rid !== "string") continue;
        if (ev.type === "permission_request") openPerm.set(rid, ev);
        else if (ev.type === "permission_resolved") openPerm.delete(rid);
        else if (ev.type === "question_request") openAsk.set(rid, [ev]);
        else if (ev.type === "question_deferred") {
          const arr = openAsk.get(rid);
          if (arr) arr.push(ev);
        } else if (ev.type === "question_resolved") openAsk.delete(rid);
      }
      for (const ev of openPerm.values()) prefix.push(ev);
      for (const arr of openAsk.values()) prefix.push(...arr);
      prefix.sort((a, b) => a.seq - b.seq);
    }
    return [...prefix, ...recent].map(compactReplayEvent);
  }

  /** Les questions posées dans une session et restées sans réponse, dans l'ordre où elles ont été posées. */
  /** Un envoi de l'écran (son `clientId`) déjà reçu dans cette session : écrit au fil ou mis en file. */
  sawClientId(sessionId: string, clientId: string): boolean {
    return Boolean(
      this.db
        .prepare("SELECT 1 FROM events WHERE session_id = ? AND type IN ('user_message', 'message_queued') AND json_extract(payload, '$.clientId') = ? LIMIT 1")
        .get(sessionId, clientId),
    );
  }

  openQuestions(sessionId: string): { requestId: string; questions: unknown }[] {
    const rows = this.db
      .prepare("SELECT type, payload FROM events WHERE session_id = ? AND type IN ('question_request', 'question_resolved') ORDER BY seq")
      .all(sessionId) as { type: string; payload: string }[];
    const open = new Map<string, unknown>();
    for (const r of rows) {
      const p = JSON.parse(r.payload);
      if (r.type === "question_request") open.set(p.requestId, p.questions);
      else open.delete(p.requestId);
    }
    return [...open].map(([requestId, questions]) => ({ requestId, questions }));
  }

  /** Les demandes d'autorisation d'une session qui attendent encore. */
  openPermissions(sessionId: string): string[] {
    const rows = this.db
      .prepare("SELECT type, payload FROM events WHERE session_id = ? AND type IN ('permission_request', 'permission_resolved') ORDER BY seq")
      .all(sessionId) as { type: string; payload: string }[];
    const open = new Set<string>();
    for (const r of rows) {
      const p = JSON.parse(r.payload);
      if (r.type === "permission_request") open.add(p.requestId);
      else open.delete(p.requestId);
    }
    return [...open];
  }

  // ── les appareils abonnés aux notifications ───────────────────────────

  savePush(sub: { endpoint: string; p256dh: string; auth: string }): void {
    this.db
      .prepare("INSERT INTO push_subs (endpoint, p256dh, auth, created_at) VALUES (?, ?, ?, ?) ON CONFLICT(endpoint) DO UPDATE SET p256dh = excluded.p256dh, auth = excluded.auth")
      .run(sub.endpoint, sub.p256dh, sub.auth, Date.now());
  }

  deletePush(endpoint: string): void {
    this.db.prepare("DELETE FROM push_subs WHERE endpoint = ?").run(endpoint);
  }

  listPush(): { endpoint: string; p256dh: string; auth: string }[] {
    return this.db.prepare("SELECT endpoint, p256dh, auth FROM push_subs ORDER BY created_at").all() as { endpoint: string; p256dh: string; auth: string }[];
  }

  /** Les passages des conversations qui répondent à une recherche, les sessions les plus récentes d'abord. */
  search(query: string, limit = 20): Hit[] {
    const rows = this.db
      .prepare(
        "SELECT e.session_id AS id, e.seq AS seq, e.type AS type, e.payload AS payload FROM events e JOIN sessions s ON s.id = e.session_id " +
          "WHERE e.type IN ('user_message', 'assistant_text_delta', 'tool_use_start', 'turn_complete', 'error', 'question_request') " +
          "ORDER BY s.updated_at DESC, e.session_id, e.seq",
      )
      .iterate() as Iterable<{ id: string; seq: number; type: string; payload: string }>;
    return searchSegments(segments(rows), query, limit);
  }

  /** Les gestes d'outil de toutes les sessions, dans l'ordre : de quoi retrouver les fichiers que les agents ont écrits. */
  toolEvents(): Iterable<{ id: string; type: string; payload: string }> {
    return this.db
      .prepare("SELECT session_id AS id, type, payload FROM events WHERE type IN ('tool_use_start', 'tool_use_update') ORDER BY ts, session_id, seq")
      .iterate() as Iterable<{ id: string; type: string; payload: string }>;
  }

  /** Ce qui a arrêté la session, si la dernière chose qu'elle a dite ou reçue est une erreur. */
  halted(sessionId: string): "error" | "limit" | undefined {
    const last = this.db
      .prepare("SELECT type, payload FROM events WHERE session_id = ? AND type IN ('user_message', 'assistant_text_delta', 'tool_use_start', 'error') ORDER BY seq DESC LIMIT 1")
      .get(sessionId) as { type: string; payload: string } | undefined;
    if (last?.type !== "error") return undefined;
    const msg = String(JSON.parse(last.payload).message ?? "");
    return isQuotaLimitMessage(msg) || /\blimit\b/i.test(msg) ? "limit" : "error";
  }

  /** Ce que fait l'agent au travail : le dernier geste lancé qui n'a pas rendu, sinon il rédige ou réfléchit. */
  doing(sessionId: string): "think" | "write" | "execute" | "read" | "search" | "edit" | "fetch" {
    const rows = this.db
      .prepare("SELECT type, payload FROM events WHERE session_id = ? AND type IN ('user_message', 'assistant_text_delta', 'thinking_delta', 'tool_use_start', 'tool_use_update') ORDER BY seq DESC LIMIT 40")
      .all(sessionId) as { type: string; payload: string }[];
    const done = new Set<string>();
    for (const [i, r] of rows.entries()) {
      if (r.type === "tool_use_update" || r.type === "tool_use_start") {
        const p = JSON.parse(r.payload);
        if (p.status === "completed" || p.status === "failed") done.add(p.toolCallId);
        else if (r.type === "tool_use_start" && !done.has(p.toolCallId))
          return (["execute", "read", "search", "edit", "fetch"] as const).find((k) => k === p.kind) ?? "think";
      } else {
        if (i === 0 && r.type === "assistant_text_delta") return "write";
        break;
      }
    }
    return "think";
  }

  /** Les messages mis en attente dans une session et jamais partis ni retirés. */
  openQueued(sessionId: string): string[] {
    const rows = this.db
      .prepare("SELECT type, payload FROM events WHERE session_id = ? AND type IN ('message_queued', 'message_unqueued') ORDER BY seq")
      .all(sessionId) as { type: string; payload: string }[];
    const open = new Set<string>();
    for (const r of rows) {
      const p = JSON.parse(r.payload);
      if (r.type === "message_queued") open.add(p.queueId);
      else open.delete(p.queueId);
    }
    return [...open];
  }

  /**
   * La file d'attente d'une session telle que le fil la laisse : les messages jamais partis ni retirés, dans
   * l'ordre du dernier réarrangement, et si elle était en pause. Relue au démarrage (audit du CTO, 22/12).
   */
  queueState(sessionId: string): { items: { queueId: string; text: string; attachments?: unknown[]; from?: unknown; info?: true }[]; paused: boolean } {
    const rows = this.db
      .prepare("SELECT type, payload FROM events WHERE session_id = ? AND type IN ('message_queued', 'message_unqueued', 'queue_updated') ORDER BY seq")
      .all(sessionId) as { type: string; payload: string }[];
    let items: { queueId: string; text: string; attachments?: unknown[]; from?: unknown }[] = [];
    let paused = false;
    for (const r of rows) {
      const p = JSON.parse(r.payload);
      if (r.type === "message_queued") items.push({ queueId: p.queueId, text: p.text ?? "", ...(p.attachments ? { attachments: p.attachments } : {}), ...(p.from ? { from: p.from } : {}), ...(p.info === true ? { info: true as const } : {}) });
      else if (r.type === "message_unqueued") items = items.filter((i) => i.queueId !== p.queueId);
      else {
        paused = Boolean(p.paused);
        const ordre = new Map<string, number>((p.queued ?? []).map((q: { queueId: string }, i: number) => [q.queueId, i]));
        items = [...items].sort((a, b) => (ordre.get(a.queueId) ?? Infinity) - (ordre.get(b.queueId) ?? Infinity));
      }
    }
    return { items, paused: paused && items.length > 0 };
  }

  /** Tous les tours terminés avec relevé d'usage depuis `since` (ms), pour l'analyse de consommation de jetons. */
  turnUsageSince(since: number): { sessionId: string; provider: ProviderId; ts: number; payload: string }[] {
    return this.db
      .prepare(
        "SELECT e.session_id AS sessionId, s.provider AS provider, e.ts AS ts, e.payload AS payload " +
          "FROM events e JOIN sessions s ON s.id = e.session_id " +
          "WHERE e.type = 'turn_complete' AND e.ts >= ? AND e.payload LIKE '%usage%'",
      )
      .all(since) as { sessionId: string; provider: ProviderId; ts: number; payload: string }[];
  }

  /** Au démarrage : plus aucun tour ne tourne, les états « en cours » d'avant sont faux. */
  resetRunning(): number {
    const r = this.db.prepare("UPDATE sessions SET status = 'idle' WHERE status IN ('running', 'waiting_permission')").run();
    return Number(r.changes);
  }
}

const ARTIFACT_URL = /https:\/\/claude\.ai\/(?:code\/)?artifact\/[A-Za-z0-9_-]+/;

/** Allège un événement d'outil dans un rejeu d'ouverture (sans toucher à la base). */
function compactReplayEvent(ev: NormalizedEvent): NormalizedEvent {
  if (ev.type !== "tool_use_start" && ev.type !== "tool_use_update") return ev;
  const p = ev.payload as Record<string, any> | null;
  if (!p || typeof p !== "object") return ev;
  let changed = false;
  const next: Record<string, any> = { ...p };
  if (typeof next.output === "string" && next.output.length > 900) {
    const url = next.output.match(ARTIFACT_URL)?.[0];
    next.output = next.output.slice(0, 600) + "\n…" + (url ? `\n${url}` : "");
    changed = true;
  }
  if (next.input && typeof next.input === "object") {
    const raw = JSON.stringify(next.input);
    if (raw.length > 800) {
      const keep: Record<string, unknown> = {};
      for (const k of ["file_path", "path", "title", "command", "pattern"]) {
        if (k in next.input) keep[k] = next.input[k];
      }
      next.input = keep;
      changed = true;
    }
  }
  if (next.diff && typeof next.diff === "object") {
    const oldT = typeof next.diff.oldText === "string" ? next.diff.oldText : "";
    const newT = typeof next.diff.newText === "string" ? next.diff.newText : "";
    if (oldT.length + newT.length > 1500) {
      next.diff = { ...(next.diff.path ? { path: next.diff.path } : {}) };
      changed = true;
    }
  }
  return changed ? { ...ev, payload: next } : ev;
}
