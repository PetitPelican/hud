// La barre latérale rangée comme celle de l'app Claude : des groupes repliables,
// et dans chaque groupe une ligne par session, nommée d'après son dossier.
//
// Le groupe se déduit du dossier de la session, sans rien demander :
//   une équipe « un dossier par agent »  Equipe/agents/OPS  → groupe « Equipe », ligne « OPS »
//   un projet seul                       Atelier/Projet     → groupe « Atelier », ligne « Projet »
// L'ordre est alphabétique par défaut, pour que les lignes ne bougent pas quand un agent
// travaille ; le menu de rangement le change (date, état, sens).
import type { Project, SessionSummary } from "../../../../packages/protocol/src/index.ts";
import { arretQuota, auTravail, etatListe } from "./etat.ts";

/** `depth` : rangée sous sa session mère (0 à la racine de sa section). */
export type Row = { s: SessionSummary; label: string; depth?: number };
export type Group = { name: string; rows: Row[] };

/**
 * Le rangement de la liste, choisi par l'humain comme dans le menu de l'app
 * Claude : grouper, trier, afficher. Gardé sur l'appareil.
 * Par défaut, celui d'avant : par dossier, par nom, tout affiché.
 */
export type Rangement = {
  group: "dossier" | "date" | "statut" | "aucun";
  sort: "maj" | "creation" | "nom" | "manuel";
  dir: "desc" | "asc";
  /** La seconde ligne sous le nom : l'état de la session, et son titre si une autre porte le même nom. Le compte, lui, reste toujours. */
  meta: boolean;
  /** Les sessions lancées par une autre session. */
  launched: boolean;
  /** Ce qu'on ne montre pas : des sections (par leur id), « recents », « archives ». */
  hidden: string[];
  /** Ordre personnalisé des sessions (IDs) quand `sort === "manuel"`. */
  customOrder: string[];
};
export const RANGEMENT: Rangement = { group: "dossier", sort: "nom", dir: "asc", meta: true, launched: true, hidden: [], customOrder: [] };

/** Un rangement lu sur l'appareil : ce qui est illisible revient au défaut. */
export function readRangement(v: unknown): Rangement {
  const o = (v && typeof v === "object" ? v : {}) as Partial<Record<keyof Rangement, unknown>>;
  const pick = <T extends string>(x: unknown, ok: readonly T[], d: T): T => (ok.includes(x as T) ? (x as T) : d);
  return {
    group: pick(o.group, ["dossier", "date", "statut", "aucun"] as const, RANGEMENT.group),
    sort: pick(o.sort, ["maj", "creation", "nom", "manuel"] as const, RANGEMENT.sort),
    dir: pick(o.dir, ["desc", "asc"] as const, RANGEMENT.dir),
    meta: typeof o.meta === "boolean" ? o.meta : RANGEMENT.meta,
    launched: typeof o.launched === "boolean" ? o.launched : RANGEMENT.launched,
    hidden: Array.isArray(o.hidden) ? o.hidden.filter((x): x is string => typeof x === "string") : [],
    customOrder: Array.isArray(o.customOrder) ? o.customOrder.filter((x): x is string => typeof x === "string") : [],
  };
}

export const isDefault = (r: Rangement): boolean => JSON.stringify(readRangement(r)) === JSON.stringify(RANGEMENT);

/** Réordonne `draggedId` juste avant ou après `targetId` en préservant l'ordre des autres sessions. */
export function reorderIds(
  visibleIds: string[],
  draggedId: string,
  targetId: string,
  position: "before" | "after",
  existingOrder: string[] = [],
): string[] {
  if (!draggedId || !targetId || draggedId === targetId) return existingOrder.slice();
  const base: string[] = [];
  const seen = new Set<string>();
  // Garde d'abord les IDs déjà ordonnés dans `existingOrder` (hors `visibleIds` ou dans l'ordre connu),
  // puis complète avec `visibleIds` dans leur ordre affiché actuel.
  const visSet = new Set(visibleIds);
  for (const id of existingOrder) {
    if (!visSet.has(id) && !seen.has(id)) {
      seen.add(id);
      base.push(id);
    }
  }
  for (const id of visibleIds) {
    if (!seen.has(id)) {
      seen.add(id);
      base.push(id);
    }
  }
  const without = base.filter((id) => id !== draggedId);
  const idx = without.indexOf(targetId);
  if (idx === -1) return [...without, draggedId];
  const insertAt = position === "before" ? idx : idx + 1;
  without.splice(insertAt, 0, draggedId);
  return without;
}

/** L'ordre des lignes : la clé choisie dans le sens choisi ; à égalité, la plus récente, puis le nom. */
export function compare(r: Pick<Rangement, "sort" | "dir"> & { customOrder?: string[] }): (a: Row, b: Row) => number {
  if (r.sort === "manuel") {
    const rank = new Map<string, number>();
    (r.customOrder ?? []).forEach((id, i) => rank.set(id, i));
    return (a, b) => {
      const ra = rank.get(a.s.id);
      const rb = rank.get(b.s.id);
      if (ra !== undefined && rb !== undefined) return ra - rb;
      if (ra !== undefined) return -1;
      if (rb !== undefined) return 1;
      return fr(a.label, b.label) || b.s.updatedAt - a.s.updatedAt;
    };
  }
  const sign = r.dir === "asc" ? 1 : -1;
  const key = (x: Row): number | string => (r.sort === "maj" ? x.s.updatedAt : r.sort === "creation" ? x.s.createdAt : x.label);
  return (a, b) => {
    const ka = key(a);
    const kb = key(b);
    const c = typeof ka === "string" ? fr(ka, kb as string) : ka - (kb as number);
    return sign * c || b.s.updatedAt - a.s.updatedAt || fr(a.label, b.label);
  };
}

const DAY = 86_400_000;
/** Le groupe d'une date, comme l'app Claude : aujourd'hui, hier, la semaine, le mois, avant. */
export function dateGroup(at: number, now = Date.now()): string {
  const d = new Date(now);
  const midnight = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  if (at >= midnight) return "Aujourd'hui";
  if (at >= midnight - DAY) return "Hier";
  if (at >= midnight - 7 * DAY) return "7 derniers jours";
  if (at >= midnight - 30 * DAY) return "30 derniers jours";
  return "Plus ancien";
}
const DATES = ["Aujourd'hui", "Hier", "7 derniers jours", "30 derniers jours", "Plus ancien"];

/** Le groupe d'un état : ce qui t'attend d'abord, puis ce qui travaille, ce qui a échoué, le repos. */
export function statusGroup(s: SessionSummary): string {
  if (waits(s)) return "T'attend";
  if (auTravail(s)) return "En cours";
  if (s.status === "error") return "Erreur";
  return "Au repos";
}
const STATUTS = ["T'attend", "En cours", "Erreur", "Au repos"];

const parts = (p: string) => p.split(/[\\/]+/).filter(Boolean);
const same = (a: string, b: string) => parts(a).join("/").toLowerCase() === parts(b).join("/").toLowerCase();

/** Où se range un dossier : son groupe, et le nom de sa ligne. */
export function place(cwd: string, projects: Project[]): { group: string; label: string } {
  const p = projects.find((x) => same(x.path, cwd));
  const dirs = parts(cwd);
  const leaf = dirs[dirs.length - 1] ?? cwd;
  if (p) {
    // « Equipe · OPS » : le service nomme ainsi l'agent d'une équipe.
    const i = p.name.indexOf(" · ");
    if (i > 0) return { group: p.name.slice(0, i), label: p.name.slice(i + 3) };
    return { group: dirs[dirs.length - 2] ?? "Sessions", label: p.name };
  }
  return { group: dirs[dirs.length - 2] ?? "Sessions", label: leaf };
}

const waits = (s: SessionSummary) => s.status === "waiting_permission" || s.status === "waiting_question";

/** Le nom d'une ligne : son titre quand il a été choisi (renommé, conversation, rangé ou suivi), sinon son dossier. */
export const rowLabel = (s: SessionSummary, projects: Project[]): string => {
  if (s.kind === "chat" || s.sectionId || s.outside || s.titleFixed) return s.title;
  const folder = place(s.worktree?.origin ?? s.cwd, projects).label;
  if (s.title && s.title !== "Nouvelle session" && s.title.toLowerCase() === folder.toLowerCase()) return s.title;
  return folder;
};

/** Les noms que plusieurs lignes portent : elles seules ont besoin de leur titre pour se distinguer. */
export function nomsPartages(sessions: SessionSummary[], projects: Project[]): Set<string> {
  const vus = new Set<string>();
  const doubles = new Set<string>();
  for (const s of sessions) {
    const nom = rowLabel(s, projects);
    if (vus.has(nom)) doubles.add(nom);
    vus.add(nom);
  }
  return doubles;
}

/**
 * Sous le nom d'un agent, à côté de son compte : un état qui apprend quelque chose, et le titre entre homonymes. Jamais
 * le début d'un message (l'humain, 30/12/2026 : « ça fait surchargé »). Au travail, les trois points le disent déjà.
 * `muet` : son poste ne répond plus, ce qu'on dit à la place de l'état.
 */
export function sousNom(s: Pick<SessionSummary, "status" | "title">, o: { label: string; partage: boolean; etats: Record<string, string>; ligne?: string | null; muet?: string }): { etat: string; titre: string } {
  const etat = o.muet ?? ((s.status === "running" ? "" : o.etats[s.status]) || o.ligne || "");
  return { etat, titre: o.partage && s.title !== o.label ? s.title : "" };
}

const fr = (a: string, b: string) => a.localeCompare(b, "fr", { sensitivity: "base", numeric: true });

/** Ce qu'une section montre : ni conversation, ni archivée, ni épinglée (elles ont leur place ailleurs). */
const listed = (s: SessionSummary) => s.kind !== "chat" && !s.archived && !s.pinned;

/**
 * Une section rangée comme celles de l'app Claude : ses sessions nommées par leur
 * titre, et sous chacune les sessions qu'elle a lancées, en retrait. Une session
 * dont la mère est ailleurs (autre section, Récents, archives) est à la racine.
 */
export function sectionRows(sessions: SessionSummary[], sectionId: string, r: Pick<Rangement, "sort" | "dir" | "launched"> & { customOrder?: string[] } = RANGEMENT): Row[] {
  const order = compare(r);
  const by = (a: SessionSummary, b: SessionSummary) => order({ s: a, label: a.title }, { s: b, label: b.title });
  const here = sessions.filter((s) => listed(s) && s.sectionId === sectionId && (r.launched || !s.parentId));
  const ids = new Set(here.map((s) => s.id));
  const kids = new Map<string, SessionSummary[]>();
  const roots: SessionSummary[] = [];
  for (const s of here) {
    if (s.parentId && ids.has(s.parentId) && s.parentId !== s.id) kids.set(s.parentId, [...(kids.get(s.parentId) ?? []), s]);
    else roots.push(s);
  }
  const out: Row[] = [];
  const seen = new Set<string>();
  const walk = (s: SessionSummary, depth: number) => {
    if (seen.has(s.id)) return; // une boucle de mères ne fait pas tourner la liste
    seen.add(s.id);
    out.push({ s, label: s.title, depth });
    for (const k of (kids.get(s.id) ?? []).sort(by)) walk(k, depth + 1);
  };
  for (const x of roots.sort(by)) walk(x, 0);
  // Ce qu'une boucle aurait laissé de côté reste visible, à la racine.
  for (const s of here) if (!seen.has(s.id)) walk(s, 0);
  return out;
}

/** Ce qu'une section repliée laisse voir : quelqu'un y attend, ou y travaille. */
export function rowsState(rows: Row[]): "waiting" | "running" | "idle" {
  if (rows.some((r) => waits(r.s))) return "waiting";
  if (rows.some((r) => auTravail(r.s))) return "running";
  return "idle";
}

/**
 * Les sessions de « Récents » : celles qui ne sont rangées dans aucune section.
 * Groupées par dossier (défaut), par date, par état, ou pas du tout (un seul groupe sans nom).
 */
export function groupSessions(sessions: SessionSummary[], projects: Project[], r: Rangement = RANGEMENT, now = Date.now()): Group[] {
  const here = sessions.filter(
    (s) =>
      s.kind !== "chat" && // les conversations ont leur onglet
      !s.archived && // les sessions rangées ont leur coin, en bas de la barre
      !s.pinned && // les épinglées sont en tête, hors de leur groupe
      !s.sectionId && // rangée dans une section : elle y est
      (r.launched || !s.parentId), // les sessions lancées par une autre, masquées sur demande
  );
  const own = new Map<string, string>();
  const labels = new Map<string, string>();
  for (const s of here) {
    // Une session en copie isolée se range avec son dépôt d'origine, pas avec le dossier de sa copie.
    const where = place(s.worktree?.origin ?? s.cwd, projects);
    // Le nom choisi par l'humain d'abord, comme dans les épinglés et « À suivre ».
    labels.set(s.id, rowLabel(s, projects));
    own.set(s.id, r.group === "dossier" ? where.group : r.group === "date" ? dateGroup(r.sort === "creation" ? s.createdAt : s.updatedAt, now) : r.group === "statut" ? statusGroup(s) : "");
  }
  // Une fille se range sous sa mère, même d'un autre dossier ou d'un autre agent : on prend le groupe de son aïeule la plus haute ici.
  const parent = new Map(here.map((s) => [s.id, s.parentId]));
  const groupOf = (id: string): string => {
    let top = id;
    for (let p = parent.get(id), n = 0; p && own.has(p) && p !== id && n < 1000; p = parent.get(p), n++) top = p;
    return own.get(top)!;
  };
  const by = new Map<string, Row[]>();
  for (const s of here) {
    const group = r.group === "dossier" ? groupOf(s.id) : own.get(s.id)!;
    const rows = by.get(group) ?? [];
    rows.push({ s, label: labels.get(s.id)! });
    by.set(group, rows);
  }
  const fixed = r.group === "date" ? DATES : r.group === "statut" ? STATUTS : null;
  const rank = (name: string) => (fixed ? fixed.indexOf(name) : 0);
  return [...by]
    .sort(([a], [b]) => rank(a) - rank(b) || fr(a, b))
    // Une fille sous sa mère quand elles sont dans le même groupe.
    .map(([name, rows]) => ({ name, rows: nest(rows.sort(compare(r))) }));
}

/** Range chaque ligne sous sa mère quand la mère est dans la même liste, en gardant l'ordre donné. */
function nest(rows: Row[]): Row[] {
  const ids = new Set(rows.map((r) => r.s.id));
  const kids = new Map<string, Row[]>();
  const roots: Row[] = [];
  for (const r of rows) {
    const p = r.s.parentId;
    if (p && p !== r.s.id && ids.has(p)) kids.set(p, [...(kids.get(p) ?? []), r]);
    else roots.push(r);
  }
  const out: Row[] = [];
  const seen = new Set<string>();
  const walk = (r: Row, depth: number) => {
    if (seen.has(r.s.id)) return;
    seen.add(r.s.id);
    out.push({ ...r, depth });
    for (const k of kids.get(r.s.id) ?? []) walk(k, depth + 1);
  };
  for (const r of roots) walk(r, 0);
  for (const r of rows) if (!seen.has(r.s.id)) walk(r, 0);
  return out;
}

/** Les sessions épinglées, en tête de la liste : dans l'ordre de leur nom, pour qu'elles ne bougent pas. */
export function pinnedRows(sessions: SessionSummary[], projects: Project[]): Row[] {
  return sessions
    .filter((s) => s.pinned && !s.archived)
    .map((s) => ({ s, label: rowLabel(s, projects) }))
    .sort((a, b) => fr(a.label, b.label) || b.s.updatedAt - a.s.updatedAt);
}

/**
 * « À suivre », en tête de la liste, comme sur iPhone : qui demande, qui a fini sans qu'on l'ait lu, ce qui est en
 * pause, qui travaille, ce qui tourne en fond. `held` : celle qu'on vient d'ouvrir de là, pour qu'elle ne saute pas.
 */
export function followRows(sessions: SessionSummary[], projects: Project[], unread: (s: SessionSummary) => boolean, held: string | null): Row[] {
  const rank = (s: SessionSummary) =>
    s.status === "waiting_question" || s.status === "waiting_permission" ? 0
    : etatListe(s) === "running" ? 3
    : unread(s) ? 1
    : s.queuePaused ? 2
    : s.tasks?.some((t) => t.kind !== "serve") ? 4
    : s.id === held ? 1 // lue à l'instant : elle garde sa place
    : 5;
  return sessions
    .filter((s) => !s.archived && rank(s) < 5)
    .map((s) => ({ s, label: rowLabel(s, projects) }))
    // Au travail, par nom : la date d'un agent actif bouge sans cesse, la ligne sauterait sous le pointeur.
    .sort((a, b) => rank(a.s) - rank(b.s) || (rank(a.s) < 3 ? b.s.updatedAt - a.s.updatedAt : fr(a.label, b.label)));
}

/** Les conversations, comme les discussions de l'app Claude : la plus récente d'abord, nommées par leur titre. */
export function chatRows(sessions: SessionSummary[]): Row[] {
  return sessions
    .filter((s) => s.kind === "chat" && !s.archived && !s.pinned)
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .map((s) => ({ s, label: s.title }));
}

/** Les sessions rangées aux archives, la plus récemment touchée d'abord, nommées comme dans leur groupe. */
export function archivedRows(sessions: SessionSummary[], projects: Project[]): Row[] {
  return sessions
    .filter((s) => s.archived)
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .map((s) => ({ s, label: rowLabel(s, projects) }));
}

/** Ce qu'un groupe replié doit quand même laisser voir : quelqu'un y attend l'humain, ou y travaille. */
export function groupState(g: Group): "waiting" | "running" | "idle" {
  if (g.rows.some((r) => waits(r.s))) return "waiting";
  if (g.rows.some((r) => auTravail(r.s))) return "running";
  return "idle";
}

/** Pastille d'état devant un agent dans la barre latérale (façon Claude) : rien au repos déjà lu. */
export type SessionDot = "waiting" | "running" | "done" | "error" | "quota" | null;
export function sessionDot(s: Pick<SessionSummary, "status" | "compactage" | "sousAgents" | "halted">, fresh: boolean): SessionDot {
  if (s.status === "waiting_question" || s.status === "waiting_permission") return "waiting";
  if (auTravail(s)) return "running";
  if (s.status === "error") return "error";
  if (arretQuota(s)) return "quota";
  if (fresh) return "done";
  return null;
}

/** Le signe devant le nom d'un agent : un seul à la fois. Ce qui tourne en fond ne se montre que si rien d'autre n'est à dire. */
export type Signe = Exclude<SessionDot, null> | "task" | null;
export function signeAgent(s: Pick<SessionSummary, "status" | "tasks" | "compactage" | "sousAgents" | "halted">, fresh: boolean): Signe {
  const etat = sessionDot(s, fresh);
  if (etat) return etat;
  // Une page servie seule ne se signale pas : l'agent est au repos.
  return s.tasks?.some((t) => t.kind !== "serve") ? "task" : null;
}

/** La largeur de la liste des sessions : 288 px d'emblée, entre 268 et 560 ; une valeur illisible revient au défaut. */
export const SIDE_DEFAULT = 288;
export const SIDE_MIN = 268;
export const SIDE_MAX = 560;
export function sideWidth(w: number): number {
  if (!Number.isFinite(w)) return SIDE_DEFAULT;
  return Math.round(Math.min(SIDE_MAX, Math.max(SIDE_MIN, w)));
}

/** Combien de lignes un dossier montre avant « Afficher plus », comme dans l'app Claude. */
export const FOLD_AT = 3;

/** Géométrie des branches minimalistes (façon graphe Git) pour une liste de lignes visibles. */
export type TreeMeta = {
  /** Profondeur visuelle bornée (0 à 4). */
  depth: number;
  /** Vrai si la ligne suivante est une fille directe (un tronc descend de cette ligne). */
  hasChildren: boolean;
  /** Pour chaque colonne ancêtre (0 .. depth - 2), vrai si un rail vertical traverse la ligne. */
  rails: boolean[];
  /** Vrai si cette ligne est la dernière fille de son parent dans la liste visible. */
  isLast: boolean;
  /** Identifiant de la racine visible de cette famille, ou `null` si ligne isolée. */
  familyId: string | null;
};

/** Calcule les connecteurs d'arbre (rails verticaux et courbes de fin) pour une liste de lignes. */
export function computeTree(rows: Row[]): TreeMeta[] {
  const depths = rows.map((r) => Math.min(r.depth ?? 0, 4));
  const hasNextSibling = (idx: number, level: number): boolean => {
    for (let j = idx + 1; j < depths.length; j++) {
      const dj = depths[j]!;
      if (dj < level) return false;
      if (dj === level) return true;
    }
    return false;
  };
  const out: TreeMeta[] = [];
  let rootId: string | null = null;
  for (let i = 0; i < rows.length; i++) {
    const depth = depths[i]!;
    const hasChildren = i + 1 < depths.length && depths[i + 1]! > depth;
    if (depth === 0) rootId = hasChildren ? rows[i]!.s.id : null;
    const rails: boolean[] = [];
    for (let col = 0; col < depth - 1; col++) rails.push(hasNextSibling(i, col + 1));
    const isLast = depth === 0 ? true : !hasNextSibling(i, depth);
    out.push({ depth, hasChildren, rails, isLast, familyId: rootId });
  }
  return out;
}

/**
 * Les lignes montrées d'un dossier replié à moitié : les `n` premières, plus
 * celles qu'on ne cache jamais (ouverte, qui attend, qui travaille, du nouveau).
 * `hidden` : combien restent derrière « Afficher plus ».
 */
export function foldRows(rows: Row[], keep: (r: Row) => boolean, n = FOLD_AT): { shown: Row[]; hidden: number } {
  if (rows.length <= n) return { shown: rows, hidden: 0 };
  const shown = rows.filter((r, i) => i < n || keep(r));
  return { shown, hidden: rows.length - shown.length };
}
