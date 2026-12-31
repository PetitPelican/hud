// Le journal garde tout, événement par événement : y chercher un mot ou les fichiers écrits obligeait à le relire
// en entier, et le service entier attendait (audit d'Archi, H7). Ces tables en tiennent l'essentiel à part :
//   - les passages (ce que l'humain et les agents ont dit) et leur index de recherche ;
//   - les gestes d'écriture et les publications d'artefact, sans le contenu des fichiers.
// Elles se refont depuis le journal, qui n'est jamais modifié ici. Un repère par session dit jusqu'où le journal est
// relu : il n'avance qu'avec ce qu'il couvre, dans la même transaction. Un arrêt brutal reprend donc au bon endroit.
import { sansMarquesCollage } from "../../../packages/protocol/src/collages.ts";
import type { DatabaseSync } from "node:sqlite";
import { LINK, published } from "./pages.ts";
import { fold, searchSegments, type Hit, type Segment } from "./search.ts";

/** Ce qui sépare deux paroles d'un agent. Le reste (réflexion, avis…) laisse le texte se poursuivre. */
const COUPURES = new Set(["user_message", "tool_use_start", "turn_complete", "error", "question_request"]);
const GESTES = new Set(["tool_use_start", "tool_use_update", "artifact", "subagent_step"]);
/** Le geste d'un sous-agent se lit comme un geste de l'agent : ce qu'il écrit, la session l'a écrit. */
const commeGeste = (type: string): string => (type === "subagent_step" ? "tool_use_start" : type);

/** Une tranche de la reprise en arrière-plan : assez petite pour que personne n'attende. */
const TRANCHE = 1500;
const SOUFFLE_MS = 15;
/** Ce qu'une recherche accepte de relire elle-même avant de répondre ; au-delà, c'est à l'arrière-plan. */
const BUDGET = 6000;

export type Geste = { id: string; type: string; payload: string };
type LigneGeste = Geste & { seq: number; ts: number };
type Reste = { paroles: Segment[]; gestes: LigneGeste[]; fini: boolean };

export class IndexJournal {
  private readonly db: DatabaseSync;
  private readonly signaler: (ligne: string) => void;
  private readonly reperes = new Map<string, number>();
  private minuteur: ReturnType<typeof setTimeout> | null = null;
  private ferme = false;

  constructor(db: DatabaseSync, signaler: (ligne: string) => void) {
    this.db = db;
    this.signaler = signaler;
    db.exec(`
      CREATE TABLE IF NOT EXISTS index_reperes (session_id TEXT PRIMARY KEY, seq INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS passages (id INTEGER PRIMARY KEY, session_id TEXT NOT NULL, seq INTEGER NOT NULL, role TEXT NOT NULL, texte TEXT NOT NULL);
      CREATE INDEX IF NOT EXISTS passages_session ON passages (session_id, seq);
      CREATE VIRTUAL TABLE IF NOT EXISTS passages_mots USING fts5(texte, content='', contentless_delete=1, tokenize='trigram case_sensitive 1');
      CREATE TABLE IF NOT EXISTS gestes (session_id TEXT NOT NULL, appel TEXT NOT NULL, seq INTEGER NOT NULL, ts INTEGER NOT NULL, type TEXT NOT NULL, payload TEXT NOT NULL, PRIMARY KEY (session_id, appel, seq)) WITHOUT ROWID;
    `);
    for (const r of db.prepare("SELECT session_id, seq FROM index_reperes").all() as { session_id: string; seq: number }[]) this.reperes.set(r.session_id, Number(r.seq));
  }

  fermer(): void {
    this.ferme = true;
    if (this.minuteur) clearTimeout(this.minuteur);
    this.minuteur = null;
  }

  private repere(id: string): number {
    return this.reperes.get(id) ?? 0;
  }

  /** Les sessions dont le journal dépasse le repère, la plus récente d'abord. */
  private enRetard(): { id: string; ecart: number }[] {
    return (this.db.prepare("SELECT id, last_seq FROM sessions ORDER BY updated_at DESC").all() as { id: string; last_seq: number }[])
      .map((s) => ({ id: s.id, ecart: Number(s.last_seq) - this.repere(s.id) }))
      .filter((s) => s.ecart > 0);
  }

  /**
   * Relit le journal d'une session à partir de son repère, au plus `borne` événements (un peu plus si une parole est
   * en cours : elle ne se coupe pas). Rend ce qui ne peut pas encore se ranger : la parole en train de s'écrire.
   */
  private avancer(id: string, borne: number): Reste {
    const depuis = this.repere(id);
    const paroles: Segment[] = [];
    const gestes: LigneGeste[] = [];
    let cours: Segment | null = null;
    let repere = depuis;
    let n = 0;
    let fini = true;
    const rows = this.db.prepare("SELECT seq, ts, type, payload FROM events WHERE session_id = ? AND seq > ? ORDER BY seq").iterate(id, depuis) as Iterable<{ seq: number; ts: number; type: string; payload: string }>;
    const texte = (payload: string) => String((JSON.parse(payload) as { text?: unknown } | null)?.text ?? "");
    for (const r of rows) {
      if (n >= borne && !cours) {
        fini = false;
        break;
      }
      n++;
      const seq = Number(r.seq);
      if (r.type === "assistant_text_delta") {
        const t = texte(r.payload);
        if (cours) cours.text += t;
        else cours = { sessionId: id, seq, role: "assistant", text: t };
        continue;
      }
      if (COUPURES.has(r.type)) {
        if (cours) paroles.push(cours);
        cours = null;
        if (r.type === "user_message") paroles.push({ sessionId: id, seq, role: "user", text: sansMarquesCollage(texte(r.payload)) });
      }
      if (GESTES.has(r.type)) gestes.push({ id, seq, ts: Number(r.ts), type: commeGeste(r.type), payload: r.payload });
      if (!cours) repere = seq;
    }
    if (repere > depuis) this.ranger(id, repere, paroles, gestes.filter((g) => g.seq <= repere));
    return { paroles: cours ? [cours] : [], gestes: gestes.filter((g) => g.seq > repere), fini };
  }

  private ranger(id: string, repere: number, paroles: Segment[], gestes: LigneGeste[]): void {
    const connu = this.db.prepare("SELECT 1 FROM gestes WHERE session_id = ? AND appel = ? LIMIT 1");
    const passage = this.db.prepare("INSERT INTO passages (session_id, seq, role, texte) VALUES (?, ?, ?, ?)");
    const mots = this.db.prepare("INSERT INTO passages_mots (rowid, texte) VALUES (?, ?)");
    const geste = this.db.prepare("INSERT OR REPLACE INTO gestes (session_id, appel, seq, ts, type, payload) VALUES (?, ?, ?, ?, ?, ?)");
    this.db.exec("BEGIN IMMEDIATE");
    try {
      for (const p of paroles) if (p.text.trim()) mots.run(passage.run(id, p.seq, p.role, p.text).lastInsertRowid, fold(p.text));
      for (const g of gestes) {
        const court = abrege(g, (appel) => Boolean(connu.get(id, appel)));
        if (court) geste.run(id, court.appel, g.seq, g.ts, g.type, court.payload);
      }
      this.db.prepare("INSERT INTO index_reperes (session_id, seq) VALUES (?, ?) ON CONFLICT(session_id) DO UPDATE SET seq = excluded.seq").run(id, repere);
      this.db.exec("COMMIT");
      this.reperes.set(id, repere);
    } catch (e) {
      this.db.exec("ROLLBACK");
      throw e;
    }
  }

  /**
   * Un événement vient de s'écrire. À la fin d'un tour, et de loin en loin pendant un long tour, ce qui est dit se
   * range. L'événement, lui, est déjà au journal : un index qui échoue se dit, et se rattrape au passage suivant.
   */
  noter(id: string, type: string, seq: number): void {
    const ecart = seq - this.repere(id);
    if (type !== "turn_complete" && !(ecart > 500 && COUPURES.has(type))) return;
    if (ecart > BUDGET) return this.preparer();
    try {
      this.avancer(id, Infinity);
    } catch (e) {
      this.signaler(`index : ${(e as Error).message}`);
    }
  }

  /** Reprend en arrière-plan tout ce qui n'est pas encore rangé, tranche par tranche, la session la plus récente d'abord. */
  preparer(): void {
    if (this.minuteur || this.ferme) return;
    const faites = new Set<string>();
    const tranche = () => {
      this.minuteur = null;
      if (this.ferme) return;
      const s = this.enRetard().find((x) => !faites.has(x.id));
      if (!s) return;
      try {
        if (this.avancer(s.id, TRANCHE).fini) faites.add(s.id);
      } catch (e) {
        faites.add(s.id);
        this.signaler(`index de ${s.id} : ${(e as Error).message}`);
      }
      this.minuteur = setTimeout(tranche, SOUFFLE_MS).unref();
    };
    this.minuteur = setTimeout(tranche, SOUFFLE_MS).unref();
  }

  /** Met à jour ce qui peut l'être tout de suite ; `partiel` : le reste se prépare, la réponse ne dit pas tout. */
  private aJour(): { restes: Reste[]; partiel: boolean } {
    const restes: Reste[] = [];
    let budget = BUDGET;
    let partiel = false;
    for (const s of this.enRetard()) {
      if (s.ecart > budget) {
        partiel = true;
        continue;
      }
      budget -= s.ecart;
      restes.push(this.avancer(s.id, Infinity));
    }
    if (partiel) this.preparer();
    return { restes, partiel };
  }

  /** Les passages qui répondent à une recherche, les sessions les plus récentes d'abord, dans l'ordre du fil. */
  chercher(query: string, limit: number): { hits: Hit[]; partiel: boolean } {
    const q = fold(query.trim());
    if (q.length < 2) return { hits: [], partiel: false };
    const { restes, partiel } = this.aJour();
    const rang = new Map((this.db.prepare("SELECT id FROM sessions ORDER BY updated_at DESC, id").all() as { id: string }[]).map((s, i) => [s.id, i]));
    type Ref = { sessionId: string; seq: number; lire: () => Segment };
    const lire = this.db.prepare("SELECT role, texte FROM passages WHERE id = ?");
    // L'index connaît des suites de trois signes ; pour deux, on lit les passages, sans le journal.
    const rows = (
      [...q].length >= 3
        ? this.db.prepare("SELECT p.id AS id, p.session_id AS s, p.seq AS seq FROM passages_mots m JOIN passages p ON p.id = m.rowid WHERE passages_mots MATCH ?").all(`"${q.replaceAll('"', '""')}"`)
        : this.db.prepare("SELECT id, session_id AS s, seq FROM passages").all()
    ) as { id: number; s: string; seq: number }[];
    const refs: Ref[] = rows.map((r) => ({
      sessionId: r.s,
      seq: Number(r.seq),
      lire: () => {
        const p = lire.get(r.id) as { role: Segment["role"]; texte: string };
        return { sessionId: r.s, seq: Number(r.seq), role: p.role, text: p.texte };
      },
    }));
    for (const r of restes) for (const p of r.paroles) refs.push({ sessionId: p.sessionId, seq: p.seq, lire: () => p });
    const connues = refs.filter((r) => rang.has(r.sessionId)).sort((a, b) => rang.get(a.sessionId)! - rang.get(b.sessionId)! || a.seq - b.seq);
    const textes = function* (): Generator<Segment> {
      for (const r of connues) yield r.lire();
    };
    return { hits: searchSegments(textes(), query, limit), partiel };
  }

  /** Les gestes d'écriture de toutes les sessions, dans l'ordre du temps. */
  gestes(): { rows: Geste[]; partiel: boolean } {
    const { restes, partiel } = this.aJour();
    const rows = [...(this.db.prepare("SELECT session_id AS id, seq, ts, type, payload FROM gestes").all() as LigneGeste[]), ...restes.flatMap((r) => r.gestes)];
    rows.sort((a, b) => a.ts - b.ts || (a.id < b.id ? -1 : a.id > b.id ? 1 : a.seq - b.seq));
    return { rows, partiel };
  }

  /** Ceux d'une session, dans l'ordre du fil, toujours complets : ils disent ce que l'écran a le droit d'ouvrir. */
  gestesDe(id: string): Geste[] {
    const ranges = this.db.prepare("SELECT session_id AS id, type, payload FROM gestes WHERE session_id = ? ORDER BY seq").all(id) as Geste[];
    const suite = this.db.prepare("SELECT session_id AS id, type, payload FROM events WHERE session_id = ? AND seq > ? AND type IN ('tool_use_start', 'tool_use_update', 'artifact', 'subagent_step') ORDER BY seq").all(id, this.repere(id)) as Geste[];
    return [...ranges, ...suite.map((g) => ({ ...g, type: commeGeste(g.type) }))];
  }

  /** La session s'en va : ce qu'on en avait tiré aussi. Dans la transaction de l'appelant. */
  oublier(id: string): void {
    // Effacer dans l'index de recherche laisse, comme « dernier numéro inséré » de la connexion, un numéro interne trop
    // grand pour Node : toute requête suivante lèverait. On le lit en entier long, puis une insertion ordinaire le remplace.
    const mots = this.db.prepare("DELETE FROM passages_mots WHERE rowid IN (SELECT id FROM passages WHERE session_id = ?)");
    mots.setReadBigInts(true);
    mots.run(id);
    this.db.exec("CREATE TEMP TABLE IF NOT EXISTS numero (n INTEGER PRIMARY KEY); INSERT OR REPLACE INTO numero VALUES (1);");
    for (const t of ["passages", "gestes", "index_reperes"]) this.db.prepare(`DELETE FROM ${t} WHERE session_id = ?`).run(id);
    this.reperes.delete(id);
  }
}

/** Ce qu'un geste dit d'un fichier écrit, sans son contenu ; `null` s'il n'en écrit aucun. */
function abrege(g: Geste, connu: (appel: string) => boolean): { appel: string; payload: string } | null {
  const p = JSON.parse(g.payload) as { toolCallId?: unknown; kind?: unknown; status?: unknown; paths?: unknown; diff?: { path?: unknown }; path?: unknown; title?: unknown; input?: unknown } | null;
  if (!p) return null;
  if (g.type === "artifact") return { appel: "", payload: JSON.stringify({ path: p.path }) };
  if (typeof p.toolCallId !== "string") return null;
  const appel = p.toolCallId;
  if (g.type === "tool_use_start") {
    // Une page publiée en artefact : son fichier d'entrée, redit sous la forme où l'outil le reçoit.
    const page = published(p.title, p.input);
    if (p.kind !== "edit" && !page && !connu(appel)) return null;
    const publie = page ? { title: p.title, input: p.title === "Artifact" ? { file_path: page } : { files: [{ as: "index.html", path: page }] } } : {};
    return { appel, payload: JSON.stringify({ toolCallId: appel, kind: p.kind, status: p.status, paths: Array.isArray(p.paths) ? p.paths.slice(0, 1) : [], ...publie }) };
  }
  if ((typeof p.status !== "string" && typeof p.diff?.path !== "string") || !connu(appel)) return null;
  const url = LINK.exec(g.payload)?.[0];
  return { appel, payload: JSON.stringify({ toolCallId: appel, ...(url ? { url } : {}), ...(typeof p.status === "string" ? { status: p.status } : {}), ...(typeof p.diff?.path === "string" ? { diff: { path: p.diff.path } } : {}) }) };
}
