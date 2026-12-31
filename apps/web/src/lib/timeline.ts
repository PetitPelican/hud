// Du flux d'événements au fil de conversation affiché.
// Fonction pure : mêmes événements, même fil — c'est elle qui regroupe les
// appels d'outils consécutifs en UNE ligne repliable, au lieu d'un journal.
import type { Attachment, CommandeFond, DetailsCoupes, GesteSousAgent, NormalizedEvent, PermissionOption, PlanEntry, Question, QuestionAnswer, SousAgent, ToolKind, ToolStatus } from "../../../../packages/protocol/src/index.ts";
import { vivant } from "../../../../packages/protocol/src/index.ts";
import type { Jauge } from "./contexte.ts";
import { noticeTag } from "../../../../packages/protocol/src/notices.ts";

const NOTICE_LABEL: Record<string, string> = {
  "side-sessions-event": "Avis de l'app sur les sessions liées",
  "ci-monitor-event": "Avis du suivi de la CI",
  "local-command-stdout": "Sortie d'une commande",
  "local-command-stderr": "Erreur d'une commande",
  "user-prompt-submit-hook": "Hook à l'envoi du message",
  "task-notification": "Avis d'une tâche de fond",
  "tools-used-before-summary": "Outils utilisés avant le résumé",
  "artifact-content-authored-by-others": "Avis sur un contenu écrit par d'autres",
  "handoff-agent": "Changement d'agent",
  "auto-compact": "Auto-compactage HUD",
  compaction: "Contexte compacté",
  "tour-hors-hud": "Tour hors HUD : session remise au repos",
};

/** Ce que dit la ligne repliée d'un avis : son genre, et la commande quand c'en est une. */
export function noticeLabel(tag: string, text: string): string {
  if (tag.startsWith("command-")) {
    const name = /<command-name>\s*([^<\s]{1,60})\s*<\/command-name>/.exec(text)?.[1];
    return name ? `Commande ${name.startsWith("/") ? name : "/" + name}` : "Commande";
  }
  // L'avis de l'agent porte son titre : il se lit sans déplier.
  if (tag === "avis-agent") return /^\s*<avis-agent>([^\n<]*)/.exec(text)?.[1]?.trim() || "Avis de l'agent";
  return NOTICE_LABEL[tag] ?? `Avis de l'app · ${tag}`;
}

export type Tool = {
  id: string;
  title: string;
  kind: ToolKind;
  status: ToolStatus;
  input?: unknown;
  paths: string[];
  output?: string;
  /** `compte` : les lignes ajoutées et retirées d'un diff resté au journal. */
  diff?: { path: string; oldText: string | null; newText: string; compte?: { plus: number; moins: number } };
  /** Début et fin, d'après les événements : absents quand on ne les a pas vus, et la durée ne se dit pas. */
  startedAt?: number;
  endedAt?: number;
  /** Détails trop gros pour l'historique : le numéro de l'événement où chacun se lit, demandé au dépliage. */
  coupe?: DetailsCoupes;
};

/** Ce qui manque encore à un outil, une fois ces nouveaux détails reçus. */
function resteCoupe(avant: DetailsCoupes | undefined, p: { input?: unknown; output?: unknown; diff?: unknown; coupe?: DetailsCoupes }): { coupe?: DetailsCoupes } {
  if (!avant && !p.coupe) return {};
  const c: DetailsCoupes = {};
  for (const k of ["input", "output", "diff"] as const) {
    const n = p.coupe?.[k] ?? (p[k] !== undefined ? undefined : avant?.[k]);
    if (n) c[k] = n;
  }
  return { coupe: Object.keys(c).length ? c : undefined };
}

const terminal = (s: unknown) => s === "completed" || s === "failed";

export type Permission = {
  requestId: string;
  toolCallId?: string;
  title: string;
  detail?: string;
  /** Ce que l'agent dit vouloir faire, dans ses mots. */
  description?: string;
  diffs?: { path: string; oldText: string | null; newText: string; coupe?: boolean }[];
  params?: string;
  kind?: ToolKind;
  guard?: string;
  /** La demande peut venir d'une garde du harnais dont OpenCode ne transmet pas le motif. */
  sansMotif?: boolean;
  /** Le nom du sous-agent qui la demande ; absent quand c'est l'agent lui-même. */
  subagent?: string;
  /** La sortie du mode plan : le plan soumis. */
  plan?: SubmittedPlan;
  options: PermissionOption[];
  resolved?: { optionId: string | null; outcome: "selected" | "cancelled" };
};

/** Le plan qu'un agent soumet en sortant du mode plan : son titre, son texte, le fichier où il l'a écrit. */
export type SubmittedPlan = { title: string; content: string; path?: string };

/** Le dernier plan soumis, et où il en est : à approuver, approuvé, renvoyé à l'agent. */
export type PlanDoc = SubmittedPlan & { requestId: string; state: "proposed" | "approved" | "rejected" };

/** Une question de l'agent : tant qu'elle n'est pas `resolved`, elle attend l'humain — même après la fin du tour. */
export type Ask = {
  requestId: string;
  questions: Question[];
  /** La réponse peut porter des images ; `false` : l'agent ne les lit pas ; absent : service plus ancien. */
  images?: boolean;
  resolved?: { outcome: "answered" | "dismissed" | "cancelled"; answers?: QuestionAnswer[]; late?: boolean };
  /** Sa réponse est partie dans un message (images, ou réponse tardive) : ce que l'agent a lu, et où en est l'envoi. */
  envoi?: { texte: string; etat: "attente" | "parti" | "perdu"; queueId?: string };
  /** Répondue plus tard : sa ligne est là où la réponse est partie, plus bas. */
  ailleurs?: true;
  /** Mise de côté après ce délai sans réponse : l'agent a continué sans l'humain, la question attend encore. */
  deferred?: number;
  /** L'heure de la question, puis celle de sa mise de côté (celles du service). */
  askedAt?: number;
  deferredAt?: number;
  /** Le délai réglé avant la mise de côté ; absent : jamais, ou pas connu. */
  deferAfterMs?: number;
  /** Le tour s'est fini sans réponse : plus aucun agent ne l'attend. */
  delaissee?: boolean;
};

/** Un sous-agent et ses gestes. `efface` : fini avant le dernier message de l'humain, la barre ne le montre plus ; le fil y mène encore. */
export type SousAgentVu = SousAgent & { gestes: Tool[]; efface?: true };
export type CommandeVue = CommandeFond & { efface?: true };

/** Un message en attente de la fin du tour : écrit par l'humain, ou envoyé par une autre session (`from`). */
/** `info` : une information d'agent ; elle ne lance pas de tour, elle part avec le prochain. */
export type Queued = { queueId: string; text: string; attachments?: Attachment[]; from?: From; info?: true; /** Une information qui ne réveille personne. */ muet?: true; /** Décoché : il part seul, à son tour. */ seul?: true };

/** Un message qui vient d'une autre session : le rapport d'une fille, ou un message de sa famille. */
export type From = { id: string; title: string; kind: "report" | "message" };

export function readFrom(v: unknown): From | null {
  const f = v as Partial<From> | null;
  if (!f || typeof f.id !== "string" || typeof f.title !== "string" || (f.kind !== "report" && f.kind !== "message")) return null;
  return { id: f.id, title: f.title, kind: f.kind };
}

export type Item =
  /** `lost` : le message attendait son tour et n'est jamais parti. */
  | {
      kind: "user";
      key: string;
      text: string;
      attachments?: Attachment[];
      lost?: boolean;
      from?: From;
      /** Les demandes de l'humain parties ensemble, en un seul message : une bulle, chacune numérotée avec ses images. */
      lot?: string;
      blocs?: { rang: number; text: string; attachments?: Attachment[] }[];
    }
  | ({ kind: "question"; key: string } & Ask)
  | { kind: "thinking"; key: string; text: string; startedAt: number; endedAt: number | null }
  | { kind: "assistant"; key: string; text: string }
  /** Un avis glissé dans la conversation (session liée, commande, hook) : une ligne repliée, qui se déplie. */
  | { kind: "notice"; key: string; tag: string; text: string; at?: number }
  /** La conversation a été vidée ici : l'agent ne garde rien de ce qui est au-dessus. */
  | { kind: "vidage"; key: string }
  /** La pose du harnais chez le CTO : une seule carte, à la place où elle a commencé. */
  | { kind: "harnais"; key: string; etat: "en_cours" | "pose" | "en_place" | "echec"; raison?: string; detail?: string }
  | { kind: "tools"; key: string; tools: Tool[] }
  /** Le lancement d'un sous-agent : son nom, et de quoi ouvrir son détail. */
  | { kind: "subagent"; key: string; id: string; title: string }
  /** Un plan auquel l'humain a répondu : son nom et la réponse, et son texte au dépliage. */
  | { kind: "plan"; key: string; plan: PlanDoc }
  | { kind: "error"; key: string; message: string; enCours?: boolean }
  /** Une demande que le cockpit a refusée d'office (une conversation sort de son rôle) : le motif, et ce que l'agent voulait faire. */
  | { kind: "refused"; key: string; message: string; title: string }
  | { kind: "turn_end"; key: string; stopReason: string; durationMs: number }
  /** Un fichier que l'agent montre (outil `show_artifact`) : une carte qui l'ouvre dans le panneau d'aperçu. */
  | { kind: "artifact"; key: string; path: string; title?: string }
  /** Les « Validé » que HUD a joints au message au-dessus : `text` est ce que l'agent a lu. */
  | { kind: "avis"; key: string; text: string };

/** Un « Validé » noté que l'agent n'a pas encore ; `seq` : l'événement de la version jugée. */
export type AvisNote = { seq: number; path: string };

export type Timeline = {
  items: Item[];
  pending: Permission[];
  /** Les questions de l'agent restées sans réponse, dans l'ordre où il les a posées. */
  asks: Ask[];
  /** Les appels d'outil qui ne se montrent pas : la carte de la question les remplace. */
  hidden: string[];
  /** Les sous-agents de la session et ses commandes en arrière-plan, dans l'ordre de leur lancement. */
  agents: SousAgentVu[];
  commandes: CommandeVue[];
  /** La dernière jauge de contexte dite par l'agent. */
  usage: Jauge | null;
  /** La liste de tâches que l'agent tient, telle qu'il l'a dite en dernier. */
  plan: PlanEntry[] | null;
  /** Le dernier plan soumis en sortant du mode plan. */
  /** La liste de tâches a bougé depuis la dernière fin de tour. */
  planTouche: boolean;
  planDoc: PlanDoc | null;
  /** Le message que l'agent propose d'envoyer ensuite. */
  suggestion: string | null;
  /** Les messages en attente, dans l'ordre où ils partiront. */
  queued: Queued[];
  /** File d'attente mise en pause par l'humain (les messages s'empilent sans partir). */
  queuePaused: boolean;
  notes: AvisNote[];
  running: boolean;
  lastSeq: number;
};

export const emptyTimeline = (): Timeline => ({ items: [], pending: [], asks: [], hidden: [], agents: [], commandes: [], usage: null, plan: null, planTouche: false, planDoc: null, suggestion: null, queued: [], queuePaused: false, notes: [], running: false, lastSeq: 0 });

/** Ajoute un événement au fil. Rend un NOUVEAU fil (l'ancien n'est pas touché) ; un événement déjà vu est ignoré. */
export function reduce(tl: Timeline, e: NormalizedEvent): Timeline {
  return reduceAll([e], tl);
}

/** Deux états d'un fil qui ne diffèrent que par le texte de la dernière parole (ou réflexion) en train de s'écrire. */
export function memeSaufTexte(a: Timeline, b: Timeline): boolean {
  if (a === b) return true;
  for (const k of Object.keys(b) as (keyof Timeline)[]) if (k !== "items" && k !== "lastSeq" && a[k] !== b[k]) return false;
  const n = b.items.length;
  if (a.items.length !== n) return false;
  for (let i = 0; i < n - 1; i++) if (a.items[i] !== b.items[i]) return false;
  const x = a.items[n - 1];
  const y = b.items[n - 1];
  if (x === y || !x || !y) return x === y;
  if (x.kind === "assistant" && y.kind === "assistant") return x.key === y.key;
  return x.kind === "thinking" && y.kind === "thinking" && x.key === y.key && x.endedAt === y.endedAt;
}

/** Deux lignes montrées identiques : un groupe est refait à chaque lecture du fil, ses éléments non. */
export function memeLigne(a: Shown, b: Shown): boolean {
  if (a === b) return true;
  if (a.kind === "bundle" && b.kind === "bundle") return a.key === b.key && a.items.length === b.items.length && a.items.every((x, i) => x === b.items[i]);
  if (a.kind === "lancements" && b.kind === "lancements") return a.key === b.key && a.items.length === b.items.length && a.items.every((x, i) => x === b.items[i]);
  return a.kind === "said_in_thought" && b.kind === "said_in_thought" && a.key === b.key && a.text === b.text;
}

/** Où en est la liste de tâches : combien de faites, et celle du moment (en cours, sinon la prochaine). */
export function planProgress(plan: PlanEntry[] | null): { done: number; total: number; current: string | null } | null {
  if (!plan || !plan.length) return null;
  const now = plan.find((x) => x.status === "in_progress") ?? plan.find((x) => x.status === "pending");
  return { done: plan.filter((x) => x.status === "completed").length, total: plan.length, current: now?.title ?? null };
}

/**
 * Réduit un lot d'événements en une seule passe O(N) sans jamais muter `from`.
 * Évite les milliers de copies intermédiaires lors du rejeu d'une longue conversation.
 */
export function reduceAll(events: NormalizedEvent[], from: Timeline = emptyTimeline()): Timeline {
  let first = -1;
  for (let i = 0; i < events.length; i++) {
    if (events[i]!.seq > from.lastSeq) {
      first = i;
      break;
    }
  }
  if (first < 0) return from;

  const items = from.items.slice();
  const owned = new Set<number>();
  let pending = from.pending;
  let asks = from.asks;
  let hidden = from.hidden;
  let agents = from.agents;
  let commandes = from.commandes;
  let usage = from.usage;
  let plan = from.plan;
  let planTouche = from.planTouche;
  let planDoc = from.planDoc;
  let suggestion = from.suggestion;
  let queued = from.queued;
  let queuePaused = from.queuePaused;
  let notes = from.notes;
  let running = from.running;
  let lastSeq = from.lastSeq;
  let toolIndex: Map<string, [number, number]> | null = null;

  const buildToolIndex = (): Map<string, [number, number]> => {
    const m = new Map<string, [number, number]>();
    for (let i = 0; i < items.length; i++) {
      const it = items[i]!;
      if (it.kind !== "tools") continue;
      for (let j = 0; j < it.tools.length; j++) m.set(it.tools[j]!.id, [i, j]);
    }
    return m;
  };
  const findTool = (id: string): [number, number] | null => {
    if (!toolIndex) toolIndex = buildToolIndex();
    return toolIndex.get(id) ?? null;
  };
  const setTool = (id: string, loc: [number, number]): void => {
    if (toolIndex) toolIndex.set(id, loc);
  };
  const ownItem = <T extends Item>(idx: number): T => {
    if (!owned.has(idx)) {
      const cur = items[idx]!;
      items[idx] = cur.kind === "tools" ? { ...cur, tools: cur.tools.slice() } : { ...cur };
      owned.add(idx);
    }
    return items[idx] as T;
  };
  const closeThinking = (ts: number) => {
    const idx = items.length - 1;
    const l = idx >= 0 ? items[idx] : undefined;
    if (l && l.kind === "thinking" && l.endedAt === null) {
      ownItem<Extract<Item, { kind: "thinking" }>>(idx).endedAt = ts;
    }
  };
  const pushItem = (it: Item) => {
    const idx = items.length;
    items.push(it);
    owned.add(idx);
    return idx;
  };

  type QuestionVue = Extract<Item, { kind: "question" }>;
  /** La ligne d'une question, la plus récente : une réponse tardive la redonne plus bas. */
  const ligneQuestion = (requestId: unknown): number => (typeof requestId === "string" ? items.findLastIndex((it) => it.kind === "question" && it.requestId === requestId) : -1);
  const noterEnvoi = (requestId: unknown, etat: "attente" | "parti" | "perdu", texte?: string, queueId?: string): boolean => {
    const i = ligneQuestion(requestId);
    if (i < 0) return false;
    const q = ownItem<QuestionVue>(i);
    q.envoi = { texte: texte ?? q.envoi?.texte ?? "", etat, ...(queueId ? { queueId } : {}) };
    return true;
  };
  /** Une réponse remise tout de suite ne passe pas par la file à l'écran : sa ligne la dit déjà. */
  const enLigne = (requestId: unknown): boolean => {
    const q = items[ligneQuestion(requestId)];
    return q?.kind === "question" && q.resolved?.outcome === "answered" && !q.resolved.late;
  };

  for (let i = first; i < events.length; i++) {
    const e = events[i]!;
    if (e.seq <= lastSeq) continue;
    lastSeq = e.seq;
    const p = e.payload as any;
    const lastIdx = items.length - 1;
    const last = lastIdx >= 0 ? items[lastIdx] : undefined;
    const key = "e" + e.seq;

    switch (e.type) {
      case "user_message": {
        const lot = p.lot && typeof p.lot.id === "string" && typeof p.lot.rang === "number" && !readFrom(p.from) ? (p.lot as { id: string; rang: number }) : null;
        const images = Array.isArray(p.attachments) && p.attachments.length ? (p.attachments as Attachment[]) : undefined;
        const bloc = lot ? { rang: lot.rang, text: String(p.text ?? ""), ...(images ? { attachments: images } : {}) } : null;
        if (lot && bloc && last && last.kind === "user" && last.lot === lot.id) {
          // La demande suivante du même lot rejoint la bulle de la précédente.
          const u = ownItem<Extract<Item, { kind: "user" }>>(lastIdx);
          u.blocs = [...(u.blocs ?? []), bloc];
          u.text = u.blocs.map((b) => b.text).filter(Boolean).join("\n\n");
          const toutes = u.blocs.flatMap((b) => b.attachments ?? []);
          if (toutes.length) u.attachments = toutes;
        } else if (noterEnvoi(p.repond, "parti", String(p.text ?? ""))) {
          // La réponse à une question : une seule trace, sa ligne. Tardive, elle se lit là où elle est partie.
          const qi = ligneQuestion(p.repond);
          const q = items[qi] as QuestionVue;
          if (q.resolved?.late && qi < items.length - 1) {
            ownItem<QuestionVue>(qi).ailleurs = true;
            const { ailleurs: _a, ...ici } = q;
            pushItem({ ...ici, key });
          }
        } else
          pushItem({
            kind: "user",
            key,
            text: p.text,
            ...(images ? { attachments: images } : {}),
            ...(readFrom(p.from) ? { from: readFrom(p.from)! } : {}),
            ...(lot && bloc ? { lot: lot.id, blocs: [bloc] } : {}),
          });
        running = true;
        // Une liste finie a fait son temps ; une liste en cours reste, l'agent la poursuit. La proposition, elle, est consommée.
        if (plan && plan.every((x) => x.status === "completed")) plan = null;
        suggestion = null;
        // Ce qui a fini en parallèle a été vu : son message suivant l'efface de la barre. Un message d'agent, non.
        if (!readFrom(p.from)) {
          if (agents.some((a) => !a.efface && !vivant(a.state))) agents = agents.map((a) => (a.efface || vivant(a.state) ? a : { ...a, efface: true }));
          if (commandes.some((c) => !c.efface && !vivant(c.state))) commandes = commandes.map((c) => (c.efface || vivant(c.state) ? c : { ...c, efface: true }));
        }
        break;
      }
      case "subagent": {
        const a = p as SousAgent;
        const avant = agents.find((x) => x.id === a.id);
        // Relancé après avoir fini : le même nom, un nouveau travail. Ses gestes d'avant ne sont plus les siens.
        const nouveau = !avant || avant.startedAt !== a.startedAt;
        const vu: SousAgentVu = { ...a, gestes: nouveau ? [] : avant.gestes, ...(!nouveau && avant.efface && !vivant(a.state) ? { efface: true as const } : {}) };
        agents = nouveau ? [...agents.filter((x) => x.id !== a.id), vu] : agents.map((x) => (x === avant ? vu : x));
        if (nouveau) {
          closeThinking(e.timestamp);
          pushItem({ kind: "subagent", key, id: a.id, title: a.title });
        }
        break;
      }
      case "subagent_step": {
        const g = p as GesteSousAgent;
        const avant = agents.find((x) => x.id === g.id);
        if (!avant) break; // son lancement n'est pas dans ce qu'on a lu
        const t: Tool = { id: g.toolCallId, title: g.title, kind: g.kind, status: g.status, paths: g.paths ?? [], ...(g.input !== undefined ? { input: g.input } : {}), ...(g.output !== undefined ? { output: g.output } : {}), ...(g.diff ? { diff: g.diff } : {}), ...(g.coupe ? { coupe: g.coupe } : {}) };
        const at = avant.gestes.findIndex((x) => x.id === t.id);
        const debut = (p as { debut?: number }).debut ?? (at < 0 ? undefined : avant.gestes[at]!.startedAt) ?? (terminal(g.status) ? undefined : e.timestamp);
        if (debut !== undefined) Object.assign(t, { startedAt: debut, ...(terminal(g.status) ? { endedAt: e.timestamp } : {}) });
        const gestes = at < 0 ? [...avant.gestes, t] : avant.gestes.map((x, k) => (k === at ? t : x));
        agents = agents.map((x) => (x === avant ? { ...avant, gestes } : x));
        break;
      }
      case "background_command": {
        const c = p as CommandeFond;
        const avant = commandes.find((x) => x.id === c.id);
        commandes = avant ? commandes.map((x) => (x === avant ? { ...c, ...(avant.efface ? { efface: true as const } : {}) } : x)) : [...commandes, c];
        break;
      }
      case "thinking_delta":
        if (last && last.kind === "thinking" && last.endedAt === null) ownItem<Extract<Item, { kind: "thinking" }>>(lastIdx).text += p.text;
        else pushItem({ kind: "thinking", key, text: p.text, startedAt: e.timestamp, endedAt: null });
        break;
      case "assistant_text_delta":
        closeThinking(e.timestamp);
        if (last && last.kind === "assistant") ownItem<Extract<Item, { kind: "assistant" }>>(lastIdx).text += p.text;
        else pushItem({ kind: "assistant", key, text: p.text });
        break;
      case "tool_use_start": {
        if (hidden.includes(p.toolCallId)) break;
        closeThinking(e.timestamp);
        const tool: Tool = { id: p.toolCallId, title: p.title, kind: p.kind, status: p.status, input: p.input, paths: p.paths ?? [], startedAt: terminal(p.status) ? undefined : e.timestamp, endedAt: undefined, ...(p.coupe ? { coupe: p.coupe } : {}) };
        const at = findTool(tool.id);
        if (at) {
          const g = ownItem<Extract<Item, { kind: "tools" }>>(at[0]);
          g.tools[at[1]] = { ...g.tools[at[1]]!, ...tool, ...resteCoupe(g.tools[at[1]]!.coupe, { ...p, input: p.input ?? null }) };
        } else if (last && last.kind === "tools") {
          const g = ownItem<Extract<Item, { kind: "tools" }>>(lastIdx);
          const pos = g.tools.length;
          g.tools.push(tool);
          setTool(tool.id, [lastIdx, pos]);
        } else {
          const idx = pushItem({ kind: "tools", key, tools: [tool] });
          setTool(tool.id, [idx, 0]);
        }
        break;
      }
      case "tool_use_update": {
        const at = findTool(p.toolCallId);
        if (!at) break;
        const g = ownItem<Extract<Item, { kind: "tools" }>>(at[0]);
        const t = g.tools[at[1]]!;
        g.tools[at[1]] = {
          ...t,
          ...(p.status ? { status: p.status } : {}),
          ...(p.title ? { title: p.title } : {}),
          ...(p.input !== undefined || p.coupe?.input ? { input: p.input } : {}),
          ...(p.paths?.length ? { paths: p.paths } : {}),
          ...(terminal(p.status) && t.startedAt !== undefined ? { endedAt: e.timestamp } : {}),
          ...(p.output !== undefined || p.coupe?.output ? { output: p.output } : {}),
          ...(p.diff ? { diff: p.diff } : {}),
          ...resteCoupe(t.coupe, p),
        };
        break;
      }
      case "permission_request":
        // Refusée d'office : elle n'attend personne, le fil dit seulement pourquoi.
        if (typeof p.refused === "string") {
          pushItem({ kind: "refused", key, message: p.refused, title: p.detail || p.title });
          break;
        }
        pending = [...pending, { requestId: p.requestId, toolCallId: p.toolCallId, title: p.title, detail: p.detail, ...(p.description ? { description: p.description } : {}), ...(p.diffs ? { diffs: p.diffs } : {}), ...(p.params ? { params: p.params } : {}), kind: p.kind, ...(p.guard ? { guard: p.guard } : {}), ...(p.sansMotif ? { sansMotif: true } : {}), ...(typeof p.subagent === "string" ? { subagent: p.subagent } : {}), ...(p.plan ? { plan: p.plan } : {}), options: p.options }];
        if (p.plan) planDoc = { requestId: p.requestId, ...p.plan, state: "proposed" };
        break;
      case "permission_resolved": {
        // Le plan est approuvé par tout « oui » ; un « non » (continuer à planifier) ou un tour interrompu le renvoie.
        const doc: PlanDoc | null = planDoc;
        if (doc && doc.requestId === p.requestId) {
          const kind = pending.find((x) => x.requestId === p.requestId)?.options.find((o) => o.optionId === p.optionId)?.kind;
          const state: PlanDoc["state"] = p.outcome === "selected" && p.optionId !== "reject" && !kind?.startsWith("reject") ? "approved" : "rejected";
          planDoc = { ...doc, state };
          closeThinking(e.timestamp);
          pushItem({ kind: "plan", key, plan: planDoc });
        }
        pending = pending.filter((x) => x.requestId !== p.requestId);
        break;
      }
      case "question_request": {
        closeThinking(e.timestamp);
        // L'appel d'outil par lequel l'agent pose sa question ne se montre pas en plus de la carte.
        if (typeof p.toolCallId === "string") {
          hidden = [...hidden, p.toolCallId];
          const at = findTool(p.toolCallId);
          if (at) {
            const g = ownItem<Extract<Item, { kind: "tools" }>>(at[0]);
            g.tools.splice(at[1], 1);
            if (!g.tools.length) {
              items.splice(at[0], 1);
              owned.clear();
            }
            toolIndex = null; // les indices ont bougé : recalcul paresseux si besoin
          }
        }
        const ask: Ask = { requestId: p.requestId, questions: p.questions, askedAt: e.timestamp, ...(p.deferAfterMs ? { deferAfterMs: p.deferAfterMs } : {}), ...(typeof p.images === "boolean" ? { images: p.images } : {}) };
        pushItem({ kind: "question", key, ...ask });
        asks = [...asks, ask];
        break;
      }
      case "question_deferred": {
        asks = asks.map((x) => (x.requestId === p.requestId ? { ...x, deferred: p.afterMs, deferredAt: e.timestamp } : x));
        const qi = items.findIndex((it) => it.kind === "question" && it.requestId === p.requestId);
        if (qi >= 0) ownItem<Extract<Item, { kind: "question" }>>(qi).deferred = p.afterMs;
        break;
      }
      case "question_resolved": {
        asks = asks.filter((x) => x.requestId !== p.requestId);
        const qi = items.findIndex((it) => it.kind === "question" && it.requestId === p.requestId);
        if (qi >= 0) {
          const it = ownItem<Extract<Item, { kind: "question" }>>(qi);
          it.resolved = { outcome: p.outcome, ...(p.answers ? { answers: p.answers } : {}), ...(p.late ? { late: true } : {}) };
        }
        break;
      }
      case "turn_complete":
        closeThinking(e.timestamp);
        if (asks.some((x) => x.deferred === undefined && !x.delaissee)) asks = asks.map((x) => (x.deferred === undefined ? { ...x, delaissee: true } : x));
        if (p.stopReason === "cancelled_unsent") {
          const q = items.findLast((it) => it.kind === "question" || it.kind === "user" || it.kind === "assistant");
          if (q?.kind === "question" && q.envoi?.etat === "parti") noterEnvoi(q.requestId, "perdu");
        }
        // Le tour que HUD arrête pour remettre une réponse n'a pas été interrompu.
        pushItem({ kind: "turn_end", key, stopReason: p.reponse === true ? "reponse" : p.stopReason, durationMs: p.durationMs });
        // Un tour mené à son terme sans toucher à la liste : elle date d'un travail passé, et l'agent n'a aucun geste pour la retirer.
        // S'il la reprend, elle revient entière. Un tour coupé ne dit rien du travail : elle reste.
        if (p.stopReason === "end_turn" && !planTouche) plan = null;
        planTouche = false;
        running = false;
        pending = [];
        break;
      case "error":
        // Un avertissement en route ne finit rien : l'agent travaille toujours.
        if (p.enCours) {
          pushItem({ kind: "error", key, message: p.message, enCours: true });
          break;
        }
        closeThinking(e.timestamp);
        pushItem({ kind: "error", key, message: p.message });
        running = false;
        pending = [];
        break;
      case "context_usage":
        usage = { used: p.used, size: p.size, ...(typeof p.limit === "number" ? { limit: p.limit } : {}) };
        break;
      case "plan":
        plan = Array.isArray(p.entries) && p.entries.length ? p.entries : null;
        planTouche = true;
        break;
      case "suggestion":
        suggestion = typeof p.text === "string" && p.text ? p.text : null;
        break;
      case "message_queued":
        noterEnvoi(p.repond, "attente", String(p.text ?? ""), String(p.queueId));
        if (enLigne(p.repond)) break;
        queued = [...queued, { queueId: p.queueId, text: p.text, ...(Array.isArray(p.attachments) && p.attachments.length ? { attachments: p.attachments } : {}), ...(readFrom(p.from) ? { from: readFrom(p.from)! } : {}), ...(p.info === true ? { info: true as const } : {}), ...(p.muet === true ? { muet: true as const } : {}) }];
        break;
      case "message_unqueued": {
        // Retirée ou perdue avant de partir : sa ligne le dit, et propose de la renvoyer.
        const repond = p.reason === "sent" ? undefined : items.find((it) => it.kind === "question" && it.envoi?.etat === "attente" && it.envoi.queueId === p.queueId);
        if (repond?.kind === "question") {
          noterEnvoi(repond.requestId, "perdu");
          queued = queued.filter((x) => x.queueId !== p.queueId);
          break;
        }
        const q = queued.find((x) => x.queueId === p.queueId);
        queued = queued.filter((x) => x.queueId !== p.queueId);
        // Parti : il revient en message ordinaire. Retiré : il disparaît. Perdu : il reste au fil, marqué.
        if (q && p.reason === "lost") {
          queuePaused = false;
          pushItem({ kind: "user", key, text: q.text, ...(q.attachments ? { attachments: q.attachments } : {}), lost: true });
        }
        break;
      }
      case "queue_updated":
        if (Array.isArray(p.queued)) {
          queued = p.queued.filter((x: any) => !enLigne(x.repond)).map((x: any) => ({
            queueId: String(x.queueId),
            text: String(x.text ?? ""),
            ...(Array.isArray(x.attachments) && x.attachments.length ? { attachments: x.attachments } : {}),
            ...(readFrom(x.from) ? { from: readFrom(x.from)! } : {}),
            ...(x.info === true ? { info: true as const } : {}),
            ...(x.muet === true ? { muet: true as const } : {}),
            ...(x.seul === true ? { seul: true as const } : {}),
          }));
        }
        if (typeof p.paused === "boolean") queuePaused = p.paused;
        break;
      case "session_info":
        break;
      case "history": {
        // La conversation d'avant le cockpit (app Claude) : des messages, sans tour en cours.
        // Un avis glissé comme message (session liée, commande, hook) se replie sur une ligne,
        // y compris ceux relus avant ce tri, rangés alors comme messages de l'humain.
        if (/^(en_cours|pose|en_place|echec)$/.test(p?.harnaisCto?.etat)) {
          const i = items.findIndex((x) => x.kind === "harnais");
          const avant = items[i] as Extract<Item, { kind: "harnais" }> | undefined;
          const dit = (v: unknown) => typeof v === "string" && v !== "";
          const carte = { kind: "harnais" as const, key: avant?.key ?? key, etat: p.harnaisCto.etat, ...(dit(p.harnaisCto.raison) ? { raison: p.harnaisCto.raison } : {}), ...(dit(p.harnaisCto.detail) ? { detail: p.harnaisCto.detail } : {}) };
          // Relancée après un échec, elle redescend là où la nouvelle pose commence : sa suite se lit sans remonter le fil.
          if (avant?.etat === "echec" && carte.etat === "en_cours") {
            items.splice(i, 1);
            owned.clear();
            toolIndex = null;
            pushItem(carte);
          } else if (avant) items[i] = carte;
          else pushItem(carte);
          break;
        }
        if (typeof p?.text !== "string" || !p.text) break;
        if (p.videe === true) {
          closeThinking(e.timestamp);
          pushItem({ kind: "vidage", key });
          // Tout repart avec elle : contexte, plan, proposition ; ce qui avait tourné à côté quitte la barre.
          usage = null;
          plan = null;
          planDoc = null;
          suggestion = null;
          agents = agents.map((a) => (a.efface ? a : { ...a, efface: true }));
          commandes = commandes.map((c) => (c.efface ? c : { ...c, efface: true }));
          break;
        }
        const tag = p.role === "assistant" ? null : noticeTag(p.text);
        if (tag === "silent") break;
        if (tag === "hud-avis") pushItem({ kind: "avis", key, text: p.text });
        else if (tag === "compaction") {
          // Les fils d'avant le 30/12 portent la même compaction deux fois, à moins d'une seconde.
          const avant = items.at(-1);
          if (avant?.kind === "notice" && avant.tag === tag && e.timestamp - (avant.at ?? 0) < 3000) break;
          pushItem({ kind: "notice", key, tag, text: p.text, at: e.timestamp });
        } else if (tag || p.role === "notice") pushItem({ kind: "notice", key, tag: tag ?? "avis", text: p.text });
        else pushItem(p.role === "user" ? { kind: "user", key, text: p.text } : { kind: "assistant", key, text: p.text });
        break;
      }
      case "avis":
        if (Array.isArray(p?.notes)) notes = p.notes;
        break;
      case "artifact":
        if (typeof p?.path === "string" && p.path) pushItem({ kind: "artifact", key, path: p.path, ...(typeof p.title === "string" && p.title ? { title: p.title } : {}) });
        break;
    }
  }
  return { items, pending, asks, hidden, agents, commandes, usage, plan, planTouche, planDoc, suggestion, queued, queuePaused, notes, running, lastSeq };
}

// ── la ligne de résumé d'un groupe d'outils ─────────────────────────────

const plural = (n: number, one: string, many: string) => `${n} ${n > 1 ? many : one}`;

const LABELS: Record<string, (n: number) => string> = {
  read: (n) => plural(n, "fichier lu", "fichiers lus"),
  edit: (n) => plural(n, "fichier modifié", "fichiers modifiés"),
  delete: (n) => plural(n, "fichier supprimé", "fichiers supprimés"),
  move: (n) => plural(n, "fichier déplacé", "fichiers déplacés"),
  search: (n) => plural(n, "recherche", "recherches"),
  execute: (n) => plural(n, "commande exécutée", "commandes exécutées"),
  fetch: (n) => plural(n, "page consultée", "pages consultées"),
  think: (n) => plural(n, "réflexion", "réflexions"),
  other: (n) => plural(n, "action", "actions"),
};
const ORDER = ["read", "search", "fetch", "edit", "move", "delete", "execute", "think", "other"];

/** « 5 fichiers lus · 2 fichiers modifiés · 1 commande exécutée (en cours…) » */
export function summarize(tools: Tool[]): { text: string; running: boolean; failed: number } {
  const counts = new Map<string, number>();
  for (const t of tools) counts.set(t.kind, (counts.get(t.kind) ?? 0) + 1);
  const parts = ORDER.filter((k) => counts.has(k)).map((k) => LABELS[k]!(counts.get(k)!));
  const running = tools.some((t) => t.status === "pending" || t.status === "in_progress");
  const failed = tools.filter((t) => t.status === "failed").length;
  let text = parts.join(" · ");
  if (failed) text += ` · ${plural(failed, "échec", "échecs")}`;
  if (running) text += " (en cours…)";
  return { text, running, failed };
}

export type Result = { path: string; name: string };

/**
 * Les fichiers que l'agent a écrits ou modifiés dans cette session, le plus
 * récent d'abord, chacun une seule fois. Seul un geste FINI compte : une
 * écriture qui attend encore ton accord, ou qui a échoué, n'a rien produit.
 */
export function results(tl: Timeline): Result[] {
  const out = new Map<string, Result>();
  for (const it of tl.items) {
    // Ce qu'écrit un sous-agent, la session l'a écrit : ses fichiers prennent rang à son lancement.
    const gestes = it.kind === "tools" ? it.tools : it.kind === "subagent" ? (tl.agents.find((a) => a.id === it.id)?.gestes ?? []) : [];
    for (const t of gestes) {
      if (t.kind !== "edit" || t.status !== "completed") continue;
      const path = t.diff?.path ?? t.paths[0];
      if (!path) continue;
      // « /C:/a/b » et « C:\a\b » sont le même fichier : chaque agent écrit les chemins à sa façon.
      const key = path.replace(/^\/(?=[A-Za-z]:)/, "").split(/[\\/]+/).join("/").toLowerCase();
      out.delete(key); // le plus récent repasse devant
      out.set(key, { path, name: baseName(path) });
    }
  }
  return [...out.values()].reverse();
}

/** La durée d'une réflexion, pour « Réflexion (4 s) ». */
export function thinkingSeconds(it: Extract<Item, { kind: "thinking" }>, now: number): number {
  return Math.max(1, Math.round(((it.endedAt ?? now) - it.startedAt) / 1000));
}

const VERBE: Partial<Record<ToolKind, string>> = { read: "Lire", edit: "Modifier", delete: "Supprimer", move: "Déplacer" };

/** Le nom court d'un chemin, quel que soit le sens de ses barres. */
export function baseName(path: string): string {
  const parts = path.split(/[\\/]/).filter(Boolean);
  return parts[parts.length - 1] ?? path;
}

/**
 * Ce qu'on lit sur la ligne d'un outil. Chaque fournisseur titre à sa façon
 * (« File /C:/… », « Read src/a.ts ») : pour un geste sur un fichier, on dit
 * le geste et le nom du fichier, toujours pareil ; sinon on garde son titre.
 */
export function toolLabel(kind: ToolKind | undefined, title: string, paths: string[] = []): string {
  const verbe = kind ? VERBE[kind] : undefined;
  const chemin = paths[0];
  if (verbe && chemin) return `${verbe} ${baseName(chemin)}`;
  return title;
}

/**
 * Une ligne du fil telle qu'elle s'affiche : un élément, plusieurs éléments discrets
 * réunis en une ligne repliée, ou une réflexion montrée comme une parole (voir
 * `ditEnReflexion`).
 */
export type Shown = Item | { kind: "bundle"; key: string; items: Item[] } | { kind: "said_in_thought"; key: string; text: string }
  /** Des sous-agents lancés à la suite : une seule liste serrée. */
  | { kind: "lancements"; key: string; items: Extract<Item, { kind: "subagent" }>[] };

/**
 * Les réflexions qui sont la SEULE chose que l'agent a dite avant de poser une
 * question, depuis ton dernier message : sa réponse est restée dans sa réflexion,
 * et, repliée, on ne verrait que la question (mesuré le 21/12/2026 : une réponse à
 * « c'est valable pour tous les agents ? » arrivée en réflexion seule). On montre
 * la dernière, finie et non vide ; une vraie parole avant la question l'emporte.
 */
export function ditEnReflexion(items: Item[]): Set<string> {
  const out = new Set<string>();
  let derniere: string | null = null;
  let parle = false;
  for (const it of items) {
    if (it.kind === "user" && !it.from) {
      derniere = null;
      parle = false;
    } else if (it.kind === "assistant" && it.text.trim()) parle = true;
    else if (it.kind === "thinking") derniere = it.endedAt !== null && it.text.trim() ? it.key : null;
    else if (it.kind === "question") {
      if (!parle && derniere) out.add(derniere);
      derniere = null;
      parle = false;
    }
  }
  return out;
}

/**
 * Ce qui se dit en passant : un avis, un message d'une autre session, une
 * réflexion finie, des outils. Le rapport d'une session lancée n'en est pas :
 * c'est un résultat qu'on attend, il garde sa carte (relu le 10/12/2026).
 */
function quiet(it: Item): boolean {
  return it.kind === "notice" || it.kind === "tools" || (it.kind === "thinking" && it.endedAt !== null) || (it.kind === "user" && Boolean(it.from) && it.from!.kind !== "report");
}

/**
 * Réunit les éléments discrets qui se suivent en UNE ligne repliée, comme l'app
 * Claude (« a reçu un message, a lancé une commande › »). Un élément discret
 * seul garde sa ligne ; la parole de l'agent et tes messages coupent la suite.
 */
export function bundle(items: Item[]): Shown[] {
  const out: Shown[] = [];
  let run: Item[] = [];
  const flush = () => {
    if (run.length > 1) out.push({ kind: "bundle", key: `b:${run[0]!.key}`, items: run });
    else out.push(...run);
    run = [];
  };
  const dites = ditEnReflexion(items);
  for (const it of items) {
    if (it.kind === "thinking" && dites.has(it.key)) {
      flush();
      out.push({ kind: "said_in_thought", key: it.key, text: it.text });
    } else if (it.kind === "subagent") {
      flush();
      const avant = out.at(-1);
      if (avant?.kind === "lancements") avant.items.push(it);
      else out.push({ kind: "lancements", key: `l:${it.key}`, items: [it] });
    } else if (quiet(it)) run.push(it);
    else {
      flush();
      out.push(it);
    }
  }
  flush();
  return out;
}

/** « 1 message reçu · réflexion 4 s · 3 fichiers lus · 1 commande exécutée » : dans l'ordre où c'est arrivé. */
export function bundleLabel(items: Item[]): { text: string; running: boolean } {
  const parts = new Map<string, string>();
  const messages = items.filter((it) => it.kind === "user" && it.from).length;
  const notices = items.filter((it) => it.kind === "notice").length;
  const thought = items.reduce((n, it) => n + (it.kind === "thinking" && it.endedAt !== null ? Math.max(1, Math.round((it.endedAt - it.startedAt) / 1000)) : 0), 0);
  const tools = items.flatMap((it) => (it.kind === "tools" ? it.tools : []));
  const s = summarize(tools);
  for (const it of items) {
    if (it.kind === "user" && it.from && !parts.has("m")) parts.set("m", plural(messages, "message reçu", "messages reçus"));
    else if (it.kind === "notice" && !parts.has("n")) parts.set("n", `${notices} avis`);
    else if (it.kind === "thinking" && !parts.has("t")) parts.set("t", `réflexion ${thought} s`);
    else if (it.kind === "tools" && !parts.has("o") && s.text) parts.set("o", s.text);
  }
  return { text: [...parts.values()].join(" · "), running: s.running };
}
