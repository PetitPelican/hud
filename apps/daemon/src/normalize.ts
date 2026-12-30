// De ce que dit un agent (protocole ACP) à ce que l'écran affiche.
// Fonctions pures : aucun état, aucun effet — tout se teste sans agent.
import type { Choice, Command, EventType, PermissionOption, PlanEntry, SessionOption, ToolKind, ToolStatus } from "../../../packages/protocol/src/index.ts";

/** `message` : le message de l'agent d'où vient ce texte, quand le service le dit. */
export type Draft = { type: EventType; payload: unknown; message?: string };

const KINDS: ToolKind[] = ["read", "edit", "delete", "move", "search", "execute", "think", "fetch", "other"];
const STATUSES: ToolStatus[] = ["pending", "in_progress", "completed", "failed"];

export function toolKind(k: unknown): ToolKind {
  return typeof k === "string" && (KINDS as string[]).includes(k) ? (k as ToolKind) : "other";
}

function toolStatus(s: unknown): ToolStatus | undefined {
  return typeof s === "string" && (STATUSES as string[]).includes(s) ? (s as ToolStatus) : undefined;
}

function text(content: any): string {
  if (!content) return "";
  if (typeof content === "string") return content;
  if (content.type === "text" && typeof content.text === "string") return content.text;
  return "";
}

/** Le texte et le diff portés par le contenu d'un appel d'outil. */
function toolContent(content: unknown): { output?: string; diff?: { path: string; oldText: string | null; newText: string } } {
  if (!Array.isArray(content)) return {};
  let output = "";
  let diff: { path: string; oldText: string | null; newText: string } | undefined;
  for (const c of content) {
    if (!c || typeof c !== "object") continue;
    if (c.type === "content") output += text(c.content);
    else if (c.type === "diff" && typeof c.path === "string" && typeof c.newText === "string") {
      diff = { path: c.path, oldText: typeof c.oldText === "string" ? c.oldText : null, newText: c.newText };
    }
  }
  return { ...(output ? { output: output.slice(0, 20000) } : {}), ...(diff ? { diff } : {}) };
}

function paths(locations: unknown, raw?: unknown): string[] {
  if (Array.isArray(locations)) {
    const out = locations.map((l) => (l && typeof l.path === "string" ? l.path : "")).filter(Boolean);
    if (out.length) return out;
  }
  if (raw && typeof raw === "object") {
    const r = raw as Record<string, unknown>;
    for (const k of ["file_path", "Path", "TargetFile", "AbsolutePath", "notebook_path", "path"]) {
      if (typeof r[k] === "string" && r[k]) return [r[k] as string];
    }
  }
  return [];
}

const TEXTES = new Set(["content", "old_string", "new_string", "new_source", "edits", "Content", "CodeContent"]);
function entreeSansTexte(raw: unknown): Record<string, unknown> | undefined {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;
  const out = Object.fromEntries(Object.entries(raw).filter(([k]) => !TEXTES.has(k)));
  return Object.keys(out).length ? out : undefined;
}

// ── la liste de tâches ──────────────────────────────────────────────────
// Deux écritures, une seule forme à l'écran. Le protocole a la sienne
// (`plan`, lignes { content, status } — lue dans le connecteur de Claude) ;
// Antigravity tient sa liste par un outil, `update_steps`, lignes
// { title, status } où « done » vaut fini (mesuré le 08/12/2026, agy 1.5.25).

const STEP: Record<string, PlanEntry["status"]> = { pending: "pending", in_progress: "in_progress", completed: "completed", done: "completed", skipped: "completed" };

function planEntries(list: unknown): PlanEntry[] | null {
  if (!Array.isArray(list)) return null;
  const out: PlanEntry[] = [];
  for (const e of list) {
    const title = typeof e?.title === "string" && e.title.trim() ? e.title : typeof e?.content === "string" ? e.content : "";
    if (!title.trim()) continue;
    out.push({ title: title.trim().slice(0, 500), status: STEP[String(e.status)] ?? "pending" });
  }
  return out.slice(0, 100);
}

/** L'appel d'outil par lequel Antigravity tient sa liste de tâches : ses lignes, ou `null` si ce n'en est pas un. */
function stepsCall(update: any): PlanEntry[] | null {
  if (update.name !== "update_steps") return null;
  const entries = planEntries((update.rawInput ?? update.args)?.steps);
  return entries && entries.length ? entries : null;
}

/** Une notification `session/update` → zéro, un ou plusieurs événements. */
export function fromUpdate(update: any): Draft[] {
  if (!update || typeof update !== "object") return [];
  if ((update.sessionUpdate === "tool_call" || update.sessionUpdate === "tool_call_update") && typeof update.toolCallId === "string") {
    const steps = stepsCall(update);
    // La liste de tâches se montre en liste, jamais en appel d'outil.
    if (steps) return [{ type: "plan", payload: { entries: steps } }];
  }
  switch (update.sessionUpdate) {
    case "plan": {
      const entries = planEntries(update.entries);
      return entries ? [{ type: "plan", payload: { entries } }] : [];
    }
    case "prompt_suggestions_update": {
      // Lu dans le connecteur de Claude (0.115.0), jamais vu tourner : une liste, vide pour retirer la proposition.
      if (!Array.isArray(update.suggestions)) return [];
      const first = update.suggestions[0]?.prompt;
      const t = Array.isArray(first) ? first.map(text).join("") : "";
      return [{ type: "suggestion", payload: { text: t.trim().slice(0, 2000) } }];
    }
    case "agent_message_chunk": {
      const t = text(update.content);
      // Un message long arrive en plusieurs parties (« id:segment:2 ») : c'est le même.
      const message = typeof update.messageId === "string" ? update.messageId.replace(/:segment:\d+$/, "") : "";
      return t ? [{ type: "assistant_text_delta", payload: { text: t }, ...(message ? { message } : {}) }] : [];
    }
    case "agent_thought_chunk": {
      const t = text(update.content);
      return t ? [{ type: "thinking_delta", payload: { text: t } }] : [];
    }
    case "tool_call": {
      if (typeof update.toolCallId !== "string") return [];
      const out: Draft[] = [
        {
          type: "tool_use_start",
          payload: {
            toolCallId: update.toolCallId,
            title: typeof update.title === "string" && update.title ? update.title : (update.name ?? "outil"),
            kind: toolKind(update.kind),
            status: toolStatus(update.status) ?? "pending",
            input: update.rawInput ?? update.args,
            paths: paths(update.locations, update.rawInput ?? update.args),
          },
        },
      ];
      const extra = toolContent(update.content);
      if (extra.output || extra.diff) out.push({ type: "tool_use_update", payload: { toolCallId: update.toolCallId, ...extra } });
      return out;
    }
    case "tool_call_update": {
      if (typeof update.toolCallId !== "string") return [];
      const payload: Record<string, unknown> = { toolCallId: update.toolCallId, ...toolContent(update.content) };
      // L'adaptateur de Claude n'envoie l'entrée entière (la commande, sa description) qu'ici, le premier envoi
      // partant avant qu'elle soit écrite ; le texte d'un fichier, lui, est déjà dans le diff.
      const entree = entreeSansTexte(update.rawInput);
      if (entree) payload.input = entree;
      const chemins = paths(update.locations, update.rawInput);
      if (chemins.length) payload.paths = chemins;
      const st = toolStatus(update.status);
      if (st) payload.status = st;
      if (typeof update.title === "string" && update.title) payload.title = update.title;
      if (payload.output === undefined && typeof update.rawOutput === "string") payload.output = update.rawOutput.slice(0, 20000);
      return [{ type: "tool_use_update", payload }];
    }
    case "session_info_update":
      return typeof update.title === "string" && update.title ? [{ type: "session_info", payload: { title: update.title } }] : [];
    case "current_mode_update":
      return typeof update.currentModeId === "string" ? [{ type: "session_info", payload: { mode: update.currentModeId } }] : [];
    case "usage_update":
      // La jauge de contexte : vue chez Antigravity le 08/12/2026 ({ used, size }), lue dans le connecteur de Claude.
      return typeof update.used === "number" && typeof update.size === "number" && update.used >= 0 && update.size > 0
        ? [{ type: "context_usage", payload: { used: update.used, size: update.size } }]
        : [];
    case "compaction_update":
      // Compaction automatique ou manuelle annoncée par Claude Code ACP (`clientCapabilities.session.compaction`).
      if (update.status === "completed") {
        // Le résumé : un texte, ou des blocs de texte (connecteur 0.120.1).
        const blocs: unknown[] = Array.isArray(update.summary) ? update.summary : [{ text: update.summary }];
        const resume = blocs.map((b) => (b as { text?: unknown } | null)?.text).filter((t): t is string => typeof t === "string").join("\n").trim();
        const detail = resume ? `\n${resume.slice(0, 600)}` : "";
        return [{ type: "history", payload: { role: "notice", text: `<compaction>Contexte de la session compacté.${detail}</compaction>` } }];
      }
      return [];
    case "notice": {
      // Un avis de l'agent sur la session (serveur MCP en panne, connexion à distance…) : jamais une réponse (`clientCapabilities.session.notices`).
      const titre = typeof update.title === "string" ? update.title.replace(/\s+/g, " ").trim() : "";
      if (!titre) return [];
      const detail = typeof update.description === "string" && update.description.trim() ? `\n${update.description.trim()}` : "";
      return [{ type: "history", payload: { role: "notice", text: `<avis-agent>${titre}${detail}</avis-agent>` } }];
    }
    default:
      return []; // rejeu du message de l'humain, états internes : rien à afficher
  }
}

// ── ce que l'agent dit de la session, hors du fil ───────────────────────

/** Les commandes « / » annoncées par l'agent (`available_commands_update`) ; `null` si ce n'est pas cette annonce. */
export function commandsOf(update: any): Command[] | null {
  if (update?.sessionUpdate !== "available_commands_update" || !Array.isArray(update.availableCommands)) return null;
  const seen = new Set<string>();
  const out: Command[] = [];
  for (const c of update.availableCommands) {
    const name = typeof c?.name === "string" ? c.name.trim().replace(/^\/+/, "") : "";
    if (!name || /\s/.test(name) || name.length > 80 || seen.has(name)) continue;
    seen.add(name);
    const hint = typeof c.input?.hint === "string" ? c.input.hint.trim() : "";
    out.push({ name, ...(typeof c.description === "string" && c.description.trim() ? { description: c.description.trim().slice(0, 2000) } : {}), ...(hint ? { hint: hint.slice(0, 200) } : {}) });
  }
  return out.slice(0, 300);
}

const flat = (options: unknown): Choice[] => {
  if (!Array.isArray(options)) return [];
  const out: Choice[] = [];
  for (const o of options.flatMap((x: any) => (Array.isArray(x?.options) ? x.options : [x]))) {
    if (typeof o?.value !== "string") continue;
    out.push({ id: o.value, name: typeof o.name === "string" && o.name ? o.name : o.value, ...(typeof o.description === "string" ? { description: o.description } : {}) });
  }
  return out;
};

/** Le nom que l'écran donne aux réglages connus ; les autres gardent celui de l'agent. */
const OPTION_NAME: Record<string, string> = { thought_level: "Effort", effort: "Effort", fast: "Mode rapide", fast_mode: "Mode rapide" };

export type Config = {
  /** Le modèle, quand l'agent le range parmi ses options : l'identifiant de l'option, ses valeurs, la valeur courante. */
  model: { option: string; choices: Choice[]; value: string | null } | null;
  /** Les autres réglages qu'on peut changer : tout sauf le modèle et le mode, qui ont leurs propres sélecteurs. */
  options: SessionOption[];
  /** Les réglages à bascule : leur valeur part en vrai ou faux, pas en texte. */
  booleans: string[];
  /** L'identifiant du réglage d'effort de réflexion, s'il y en a un. */
  effort: string | null;
};

/**
 * Les « options de configuration » d'une session. Vu chez Antigravity le
 * 08/12/2026 (modèle, niveau de réflexion, mode — tous des listes) ; lu dans le
 * connecteur de Claude 0.115.0 (modèle, effort, mode rapide, mode ; certaines à bascule).
 */
export function readConfig(configOptions: unknown): Config {
  const out: Config = { model: null, options: [], booleans: [], effort: null };
  if (!Array.isArray(configOptions)) return out;
  for (const o of configOptions) {
    if (!o || typeof o.id !== "string" || !o.id) continue;
    const role = typeof o.category === "string" && o.category ? o.category : o.id;
    if (role === "mode" || o.id === "mode") continue;
    if (role === "model" || o.id === "model") {
      const choices = flat(o.options);
      if (choices.length && !out.model) out.model = { option: o.id, choices, value: typeof o.currentValue === "string" ? o.currentValue : null };
      continue;
    }
    if (!out.effort && (role === "thought_level" || role === "effort" || o.id === "effort")) out.effort = o.id;
    const name = OPTION_NAME[role] ?? OPTION_NAME[o.id] ?? (typeof o.name === "string" && o.name ? o.name : o.id);
    if (o.type === "boolean" && typeof o.currentValue === "boolean") {
      out.booleans.push(o.id);
      out.options.push({ id: o.id, name, value: String(o.currentValue), choices: [{ id: "true", name: "activé" }, { id: "false", name: "désactivé" }] });
      continue;
    }
    const choices = flat(o.options);
    // Un réglage à une seule valeur n'est pas un choix : on ne le montre pas.
    if (choices.length < 2 || typeof o.currentValue !== "string") continue;
    out.options.push({ id: o.id, name, value: o.currentValue, choices });
  }
  return out;
}

/** La forme commune d'un nom de modèle ou de réglage : « claude-opus-5-5 » et « Opus 5.5 » se lisent pareil. */
const choiceKey = (x: string): string =>
  x
    .toLowerCase()
    .replace(/\[.*\]$/, "")
    .replace(/^claude-/, "")
    .replace(/-\d{8}$/, "")
    .replace(/-(\d+)-(\d+)$/, " $1.$2")
    .replace(/-(\d+)$/, " $1")
    .replace(/[\s_-]+/g, " ")
    .trim();

/**
 * Le choix de l'agent qui répond à un réglage venu d'ailleurs. L'app Claude écrit
 * « claude-opus-5-5 » quand le connecteur propose « opus », nommé « Opus 5.5 »
 * (mesuré le 10/12/2026) : l'identifiant exact d'abord, sinon le nom.
 */
export function matchChoice(want: string | null | undefined, choices: Choice[]): string | null {
  if (!want) return null;
  if (choices.some((c) => c.id === want)) return want;
  const k = choiceKey(want);
  if (!k) return null;
  return choices.find((c) => choiceKey(c.id) === k)?.id ?? choices.find((c) => choiceKey(c.name) === k)?.id ?? null;
}

const OPTION_KINDS = ["allow_once", "allow_always", "reject_once", "reject_always"];

/** Claude ne dit plus quoi quand la liste est trop longue : « similar commands ». Un accord durable qu'on ne sait pas nommer ne se propose pas. */
const SANS_NOM = /\bsimilar commands$/;

/** Les options d'une demande d'autorisation, telles que l'écran les montre. */
export function permissionOptions(options: unknown): PermissionOption[] {
  if (!Array.isArray(options)) return [];
  const out: PermissionOption[] = [];
  for (const o of options) {
    if (!o || typeof o.optionId !== "string") continue;
    const kind = OPTION_KINDS.includes(o.kind) ? o.kind : /reject|deny/i.test(String(o.kind)) ? "reject_once" : "allow_once";
    if (kind === "allow_always" && SANS_NOM.test(String(o.name))) continue;
    out.push({ optionId: o.optionId, name: typeof o.name === "string" ? o.name : o.optionId, kind });
  }
  return out;
}

/**
 * D'où vient une demande d'autorisation, pour savoir si « toujours autoriser »
 * peut y répondre. Mesuré en session réelle (agy 1.5.18, 08/12/2026) : hors de
 * son mode par défaut, Antigravity étiquette chaque demande — `force_ask_hook`
 * quand un crochet (une garde) l'a forcée, avec son motif ; `default_fallback`
 * pour sa demande ordinaire. Dans son mode par défaut il n'étiquette rien : la
 * demande d'une garde y est identique à l'ordinaire. Seule l'étiquette mesurée
 * vaut « ordinaire » ; tout le reste est inconnu, et l'inconnu attend l'humain.
 */
export type AskOrigin = { nature: "garde"; motif: string } | { nature: "ordinaire" } | { nature: "inconnue" };
export function askOrigin(params: any): AskOrigin {
  const t = params?._meta?.antigravity?.autoReview?.trigger;
  const type = typeof t?.type === "string" ? t.type : "";
  if (/hook/i.test(type)) return { nature: "garde", motif: typeof t.detail === "string" ? t.detail.trim() : "" };
  if (type === "default_fallback") return { nature: "ordinaire" };
  return { nature: "inconnue" };
}

/** Ce sur quoi porte « toujours autoriser » : le nom de l'outil, sinon sa famille. */
export function permissionKey(toolCall: any): string {
  if (toolCall && typeof toolCall.name === "string" && toolCall.name) return "outil:" + toolCall.name;
  return "famille:" + toolKind(toolCall?.kind);
}

/** Le plan qu'un agent soumet en sortant du mode plan : son titre, son texte, et le fichier où il l'a écrit. */
export type ExitPlan = { title: string; content: string; path?: string };

/**
 * La demande de sortie du mode plan (outil `ExitPlanMode` de Claude Code) : le plan
 * qu'elle soumet, sinon `null`. Claude Code écrit le plan dans un fichier
 * (`~/.claude/plans/<nom>.md`, `planFilePath`) et le joint en texte (`plan`) — relevé
 * sur l'adaptateur 0.119.0 le 22/12/2026. Le titre : son premier intitulé markdown.
 */
export function exitPlan(toolCall: any): ExitPlan | null {
  if (toolCall?.name !== "ExitPlanMode") return null;
  const raw = toolCall.rawInput;
  const content = typeof raw?.plan === "string" ? raw.plan : "";
  if (!content.trim()) return null;
  const heading = /^\s*#{1,6}\s+(.+?)\s*#*\s*$/m.exec(content)?.[1]?.trim();
  const path = typeof raw?.planFilePath === "string" && raw.planFilePath ? raw.planFilePath : undefined;
  return { title: heading ? heading.slice(0, 160) : "Plan", content: content.slice(0, 100_000), ...(path ? { path } : {}) };
}

/** La commande ou le fichier visé, en une ligne, pour la carte d'approbation. */
export function permissionDetail(toolCall: any): string | undefined {
  const raw = toolCall?.rawInput ?? toolCall?.args;
  if (raw && typeof raw === "object") {
    for (const k of ["command", "CommandLine", "file_path", "Path", "TargetFile", "AbsolutePath", "DirectoryPath", "SearchPath", "path", "url", "Url"]) {
      if (typeof raw[k] === "string" && raw[k]) return raw[k];
    }
  }
  const p = paths(toolCall?.locations);
  return p[0];
}

/** L'explication que l'agent joint à son geste, sur une ligne. */
export function permissionDescription(toolCall: any): string | undefined {
  const d = toolCall?.rawInput?.description;
  const t = typeof d === "string" ? d.replace(/\s+/g, " ").trim() : "";
  return t ? t.slice(0, 300) : undefined;
}

type DiffDemande = { path: string; oldText: string | null; newText: string; coupe?: boolean };
const DIFF_MAX = 20_000;
/** Les lignes qu'une modification change : celles que l'agent joint à sa demande, sinon celles de son appel (Edit, MultiEdit, Write). */
export function permissionDiffs(toolCall: any): DiffDemande[] {
  const joints = (Array.isArray(toolCall?.content) ? toolCall.content : []).filter((c: any) => c?.type === "diff");
  const raw = toolCall?.rawInput;
  const path = typeof raw?.file_path === "string" ? raw.file_path : (paths(toolCall?.locations)[0] ?? "");
  const appels = joints.length ? joints : (Array.isArray(raw?.edits) ? raw.edits : [raw]).map((e: any) => ({ path, oldText: e?.old_string, newText: e?.new_string ?? e?.content }));
  const court = (t: string) => t.slice(0, DIFF_MAX);
  return appels.flatMap((c: any) => {
    if (typeof c.newText !== "string" || typeof c.path !== "string" || !c.path) return [];
    const avant = typeof c.oldText === "string" ? c.oldText : null;
    const coupe = c.newText.length > DIFF_MAX || (avant?.length ?? 0) > DIFF_MAX;
    return [{ path: c.path, oldText: avant === null ? null : court(avant), newText: court(c.newText), ...(coupe ? { coupe } : {}) }];
  });
}

/** Les paramètres d'un outil inconnu, lisibles : sans eux, l'humain autoriserait un nom. */
export function permissionParams(toolCall: any): string | undefined {
  const raw = toolCall?.rawInput ?? toolCall?.args;
  if (!raw || typeof raw !== "object" || !Object.keys(raw).length) return undefined;
  const t = JSON.stringify(raw, null, 2);
  return t.length > 4000 ? t.slice(0, 4000) + "\n… (coupé)" : t;
}

/**
 * Une erreur d'agent, dite pour être comprise. Le cas qui compte : l'agent
 * n'est pas connecté à son compte sur cette machine : on dit où le connecter
 * dans l'écran (Réglages, Comptes), sans terminal.
 */
export function humanError(provider: string, message: string): string {
  if (/authentication required|not logged in|unauthenticated|please (log|sign) ?in|login required|run \/login/i.test(message)) {
    const nom = provider === "claude" ? "Claude" : provider === "opencode" ? "OpenCode" : "Antigravity";
    return `${nom} n'est pas connecté à son compte sur la machine du service : connecte-le dans Réglages, Comptes, puis renvoie ton message. (${message})`;
  }
  return message;
}

/** Reconnaît une erreur ou un refus de quota / limite de consommation (Claude ou Antigravity / Gemini). */
export function isQuotaLimitMessage(message: string): boolean {
  return /\b(rate[\s_-]*limit|usage[\s_-]*limit|quota|resource[\s_-]*exhausted|capacity[\s_-]*exhausted|too many requests|hit your (?:[\w-]+ ){0,3}limit|credit balance|overloaded|429)\b/i.test(message);
}

/**
 * Le moteur a répondu par son refus à la place de l'agent, sans erreur : la réponse COMMENCE par la phrase du moteur.
 * Un agent qui parle de quota ou d'une erreur 429 n'est pas arrêté : sa réponse remettait le message en file (30/12/2026).
 */
export function estRefusDeQuota(reponse: string): boolean {
  return /^(?:(?:internal |api )?error:? *)?(?:you['’]ve (?:hit|reached) your (?:[\w-]+ ){0,3}limit|you['’]re out of (?:extra )?usage|(?:claude (?:ai )?)?usage limit reached|(?:\d{3} )?resource[_ ](?:has been )?exhausted|you exceeded your current quota|(?:your )?credit balance is too low|rate limit (?:reached|exceeded)|too many requests|overloaded|429\b|529\b)/i.test(reponse.trim());
}
