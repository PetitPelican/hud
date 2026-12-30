// Garde d'installation de HUD : refuse d'arrêter ou de remplacer l'application
// tant qu'une session non archivée travaille ou attend une réponse de l'humain.
// Décision du 14/12/2026 : une session en attente d'une question avait été coupée
// par une réinstallation ; ce contrôle bloque désormais en dur, sauf `--force`.
import { existsSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { pluriel } from "../../../packages/protocol/src/mots.ts";

export type SessionActive = {
  id: string;
  title: string;
  provider: string;
  status: string;
};

/** Les états où arrêter le service couperait un travail ou une attente en cours. */
export const NON_REPOS = new Set(["running", "waiting_permission", "waiting_question"]);

const LIBELLE: Record<string, string> = {
  running: "au travail",
  waiting_permission: "attend une autorisation",
  waiting_question: "attend une réponse",
};

type Get = (url: string, init?: { headers?: Record<string, string>; signal?: AbortSignal }) => Promise<{ ok: boolean; status: number; json: () => Promise<unknown> }>;

/**
 * Sessions non au repos lues dans la base SQLite (lecture seule), quand le service ne répond pas. Fail-closed si
 * la base existe mais est illisible. Une session qui n'attend que des questions mises de côté est au repos : ces
 * questions restent ouvertes dans la base et leur réponse repartira en message (audit du CTO, 22/12 : elles
 * bloquaient l'installation sans limite, 268 refus sur 270 essais).
 */
export function sessionsActivesDb(dbPath: string): SessionActive[] {
  if (!existsSync(dbPath)) return [];
  const db = new DatabaseSync(dbPath, { readOnly: true });
  try {
    const rows = db
      .prepare("SELECT id, title, provider, status, archived FROM sessions")
      .all() as { id: string; title: string; provider: string; status: string; archived?: number }[];
    const enAttenteVive = (id: string) => {
      const ev = db
        .prepare("SELECT type, payload FROM events WHERE session_id = ? AND type IN ('question_request', 'question_resolved', 'question_deferred') ORDER BY seq")
        .all(id) as { type: string; payload: string }[];
      const ouvertes = new Map<string, boolean>(); // requestId → mise de côté
      for (const e of ev) {
        const rid = (JSON.parse(e.payload) as { requestId?: string }).requestId ?? "";
        if (e.type === "question_request") ouvertes.set(rid, false);
        else if (e.type === "question_deferred") ouvertes.has(rid) && ouvertes.set(rid, true);
        else ouvertes.delete(rid);
      }
      // Au repos seulement si l'on voit ses questions ouvertes, toutes mises de côté ; dans le doute, occupée.
      return !(ouvertes.size > 0 && [...ouvertes.values()].every((deCote) => deCote));
    };
    return rows
      .filter((r) => Number(r.archived ?? 0) === 0 && NON_REPOS.has(r.status))
      .filter((r) => r.status !== "waiting_question" || enAttenteVive(r.id))
      .map((r) => ({ id: r.id, title: r.title, provider: r.provider, status: r.status }));
  } finally {
    db.close();
  }
}

/**
 * Sessions non au repos selon le service en marche : son propre jugement (`/api/service/repos`, qui sait si une
 * question est encore attendue par l'agent ou mise de côté), sinon, pour un service d'avant, la liste des sessions.
 * `null` : le service ne répond pas.
 */
export async function sessionsActivesService(port: number, token: string, get: Get = fetch, timeoutMs = 2000): Promise<SessionActive[] | null> {
  if (!token) return null;
  const lire = (chemin: string) =>
    get(`http://127.0.0.1:${port}${chemin}`, { headers: { authorization: "Bearer " + token }, signal: AbortSignal.timeout(timeoutMs) });
  try {
    let r = await lire("/api/service/repos");
    if (r.status === 404) r = await lire("/api/sessions");
    if (!r.ok) return null;
    const data = (await r.json()) as unknown;
    type RawSession = { id?: string; title?: string; provider?: string; status?: string; archived?: boolean };
    const o = data as { sessions?: unknown; actives?: unknown } | null;
    const list: RawSession[] = Array.isArray(data)
      ? (data as RawSession[])
      : Array.isArray(o?.actives)
        ? (o!.actives as RawSession[])
        : Array.isArray(o?.sessions)
          ? (o!.sessions as RawSession[])
          : [];
    return list
      .filter((s) => !s.archived && typeof s.id === "string" && typeof s.status === "string" && NON_REPOS.has(s.status))
      .map((s) => ({ id: s.id!, title: String(s.title ?? s.id), provider: String(s.provider ?? "?"), status: s.status! }));
  } catch {
    return null;
  }
}

export type VerdictRepos =
  | { ok: true; actives: SessionActive[] }
  | { ok: false; actives: SessionActive[]; message: string };

/**
 * Vérifie que toutes les sessions sont au repos avant d'arrêter ou réinstaller HUD.
 * Combine l'état du service en marche et la base SQLite (un état non repos de l'un
 * ou de l'autre bloque). `--force` laisse passer en le signalant.
 */
export async function verifierRepos(opts: {
  dbPath: string;
  port?: number;
  token?: string;
  force?: boolean;
  get?: Get;
}): Promise<VerdictRepos> {
  // Le service en marche juge (il sait ce qui vit) ; sinon, la base.
  const vivantes = opts.port && opts.token ? await sessionsActivesService(opts.port, opts.token, opts.get) : null;
  const actives = vivantes ?? sessionsActivesDb(opts.dbPath);
  if (!actives.length || opts.force) return { ok: true, actives };
  const detail = actives.map((s) => `  · ${s.title} (${s.provider}) — ${LIBELLE[s.status] ?? s.status}`).join("\n");
  return {
    ok: false,
    actives,
    message:
      `installation refusée : ${pluriel(actives.length, "session")} HUD ${actives.length > 1 ? "ne sont pas" : "n'est pas"} au repos :\n${detail}\n\n` +
      `Termine ou réponds à ces sessions avant de réinstaller HUD (ou passe --force avec l'accord explicite de l'humain).`,
  };
}

/**
 * Attend que HUD soit au repos assez longtemps pour l'installer sans couper personne :
 * `calmeMs` de calme continu (un tour qui reprend remet le compte à zéro), relu tous les
 * `pasMs`, abandon après `maxMs`. Une vérification qui échoue compte comme occupée.
 */
export async function attendreRepos(o: {
  verifier: () => Promise<VerdictRepos>;
  calmeMs: number;
  pasMs: number;
  maxMs: number;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
  log?: (ligne: string) => void;
}): Promise<"repos" | "délai"> {
  const now = o.now ?? Date.now;
  const sleep = o.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const debut = now();
  let calmeDepuis: number | null = null;
  let dernier = "";
  for (;;) {
    let v: VerdictRepos;
    try {
      v = await o.verifier();
    } catch (e) {
      v = { ok: false, actives: [], message: `vérification impossible : ${(e as Error).message}` };
    }
    const etat = v.ok ? "repos" : v.actives.length ? v.actives.map((s) => `${s.title} (${s.status})`).join(", ") : v.message;
    if (etat !== dernier) o.log?.(v.ok ? "au repos, calme en cours" : `pas au repos : ${etat}`);
    dernier = etat;
    if (v.ok) {
      calmeDepuis ??= now();
      if (now() - calmeDepuis >= o.calmeMs) return "repos";
    } else calmeDepuis = null;
    if (now() - debut >= o.maxMs) return "délai";
    await sleep(o.pasMs);
  }
}
