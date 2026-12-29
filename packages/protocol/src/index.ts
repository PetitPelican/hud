// Le protocole du cockpit : ce que le service et l'écran s'échangent.
// Une seule source, lue par les deux (schémas Zod, types déduits).
import { z } from "zod";

export const ProviderId = z.enum(["claude", "antigravity"]);
export type ProviderId = z.infer<typeof ProviderId>;

export const SessionStatus = z.enum(["idle", "running", "waiting_permission", "waiting_question", "error", "closed"]);
export type SessionStatus = z.infer<typeof SessionStatus>;

// ── les événements normalisés ───────────────────────────────────────────
// Un fournisseur ne parle jamais directement à l'écran : tout passe par ces
// formes, numérotées (seq) et gardées en base pour être rejouées.

export const ToolKind = z.enum(["read", "edit", "delete", "move", "search", "execute", "think", "fetch", "other"]);
export type ToolKind = z.infer<typeof ToolKind>;

export const ToolStatus = z.enum(["pending", "in_progress", "completed", "failed"]);
export type ToolStatus = z.infer<typeof ToolStatus>;

export const PermissionOption = z.object({
  optionId: z.string(),
  name: z.string(),
  kind: z.enum(["allow_once", "allow_always", "reject_once", "reject_always"]),
});
export type PermissionOption = z.infer<typeof PermissionOption>;

// ── les questions de l’agent à l’humain ─────────────────────────────────
// Une question fermée : des options à cocher (une ou plusieurs), et toujours
// la possibilité d’une réponse libre. L agent en pose une à six d’un coup.

export const QuestionOption = z.object({ label: z.string().min(1).max(200), description: z.string().max(800).optional() });
export type QuestionOption = z.infer<typeof QuestionOption>;

export const Question = z.object({
  question: z.string().min(1).max(4000),
  header: z.string().max(80).optional(),
  multiSelect: z.boolean().default(false),
  options: z.array(QuestionOption).max(24).default([]),
});
export type Question = z.infer<typeof Question>;

/** La réponse à UNE question : les libellés choisis, et le texte libre s’il y en a. */
export const QuestionAnswer = z.object({ selected: z.array(z.string().max(200)).max(24).default([]), other: z.string().max(8000).optional() });
export type QuestionAnswer = z.infer<typeof QuestionAnswer>;

export const Questions = z.array(Question).min(1).max(12);

/** Une ligne de la liste de tâches que l'agent tient pendant son travail. */
export const PlanEntry = z.object({ title: z.string().min(1).max(500), status: z.enum(["pending", "in_progress", "completed"]) });
export type PlanEntry = z.infer<typeof PlanEntry>;

/** Une image jointe à un message, gardée par le service : l'écran la charge par son identifiant. */
export const Attachment = z.object({ id: z.string(), mimeType: z.string(), size: z.number(), name: z.string().optional() });
export type Attachment = z.infer<typeof Attachment>;

/** Une image telle que l'écran l'envoie avec un message. */
export const ImageInput = z.object({ mimeType: z.string().max(40), data: z.string().max(7_200_000), name: z.string().max(200).optional() });
export type ImageInput = z.infer<typeof ImageInput>;

/** L'auteur d'un message que l'humain n'a pas écrit : une autre session (rapport d'une fille, ou message de sa famille). */
export const MessageFrom = z.object({ id: z.string(), title: z.string(), kind: z.enum(["report", "message"]) });

export const Payloads = {
  /** `clientId` : l'identifiant que l'écran a donné à son envoi (un renvoi après coupure n'en fait pas deux). */
  user_message: z.object({ text: z.string(), attachments: z.array(Attachment).optional(), clientId: z.string().optional() }),
  /** Un message écrit pendant que l'agent travaillait : il partira quand le tour sera fini. */
  /** `info` : un message d'agent marqué « information » ; il ne lance pas de tour, il part avec le suivant. */
  message_queued: z.object({ queueId: z.string(), text: z.string(), attachments: z.array(Attachment).optional(), from: MessageFrom.optional(), clientId: z.string().optional(), info: z.boolean().optional() }),
  /** Le message en attente est parti (il devient alors un message ordinaire), a été retiré, ou s'est perdu à l'arrêt du service. */
  message_unqueued: z.object({ queueId: z.string(), reason: z.enum(["sent", "cancelled", "lost"]) }),
  /** État complet de la file d'attente après édition, réordonnancement, pause ou vidage. */
  queue_updated: z.object({
    queued: z.array(z.object({ queueId: z.string(), text: z.string(), attachments: z.array(Attachment).optional(), from: MessageFrom.optional(), info: z.boolean().optional() })),
    paused: z.boolean(),
  }),
  assistant_text_delta: z.object({ text: z.string() }),
  thinking_delta: z.object({ text: z.string() }),
  tool_use_start: z.object({
    toolCallId: z.string(),
    title: z.string(),
    kind: ToolKind,
    status: ToolStatus,
    input: z.unknown().optional(),
    paths: z.array(z.string()).default([]),
  }),
  tool_use_update: z.object({
    toolCallId: z.string(),
    status: ToolStatus.optional(),
    title: z.string().optional(),
    output: z.string().optional(),
    diff: z.object({ path: z.string(), oldText: z.string().nullable(), newText: z.string() }).optional(),
  }),
  permission_request: z.object({
    requestId: z.string(),
    toolCallId: z.string().optional(),
    title: z.string(),
    detail: z.string().optional(),
    kind: ToolKind.optional(),
    /** Le motif de la garde qui a forcé cette demande : elle attend toujours l'humain. */
    guard: z.string().optional(),
    /** Refusée d'office par le cockpit (une conversation qui sort de son rôle) : le motif. Elle n'attend personne. */
    refused: z.string().optional(),
    /** La sortie du mode plan : le plan soumis (titre, texte, fichier où l'agent l'a écrit). */
    plan: z.object({ title: z.string(), content: z.string(), path: z.string().optional() }).optional(),
    options: z.array(PermissionOption),
  }),
  permission_resolved: z.object({
    requestId: z.string(),
    optionId: z.string().nullable(),
    outcome: z.enum(["selected", "cancelled"]),
  }),
  question_request: z.object({
    requestId: z.string(),
    questions: Questions,
    /** L'appel d'outil par lequel l'agent a posé la question : l'écran ne le montre pas en plus de la carte. */
    toolCallId: z.string().optional(),
  }),
  question_resolved: z.object({
    requestId: z.string(),
    outcome: z.enum(["answered", "dismissed", "cancelled"]),
    answers: z.array(QuestionAnswer).optional(),
    /** Répondue après que l’agent a cessé d’attendre : la réponse lui est partie en message. */
    late: z.boolean().optional(),
  }),
  /**
   * L'humain n'a pas répondu dans le délai : l'agent a reçu la consigne de continuer
   * sans lui. La question reste ouverte ; sa réponse partira en message.
   */
  question_deferred: z.object({ requestId: z.string(), afterMs: z.number().nonnegative() }),
  /** La place prise dans la fenêtre de contexte de l'agent : unités utilisées, taille totale. */
  context_usage: z.object({ used: z.number().nonnegative(), size: z.number().positive() }),
  /** La liste de tâches de l'agent, en entier à chaque fois (vide : il l'a retirée). */
  plan: z.object({ entries: z.array(PlanEntry).max(100) }),
  /** Le message que l'agent propose à l'humain d'envoyer ensuite (vide : il retire sa proposition). */
  suggestion: z.object({ text: z.string().max(2000) }),
  turn_complete: z.object({
    stopReason: z.string(),
    durationMs: z.number(),
    usage: z.record(z.string(), z.number()).optional(),
  }),
  session_info: z.object({
    title: z.string().optional(),
    model: z.string().optional(),
    mode: z.string().optional(),
  }),
  error: z.object({ message: z.string() }),
  /**
   * Un message d'avant le cockpit, relu dans la conversation reprise (app Claude).
   * `notice` : un avis glissé comme message (session liée, commande, hook…), replié au fil.
   */
  history: z.object({ role: z.enum(["user", "assistant", "notice"]), text: z.string() }),
} as const;

export { noticeTag } from "./notices.ts";

export const EventType = z.enum([
  "user_message",
  "message_queued",
  "message_unqueued",
  "queue_updated",
  "assistant_text_delta",
  "thinking_delta",
  "tool_use_start",
  "tool_use_update",
  "permission_request",
  "permission_resolved",
  "question_request",
  "question_resolved",
  "question_deferred",
  "context_usage",
  "plan",
  "suggestion",
  "turn_complete",
  "session_info",
  "error",
  /** Un message d'avant le cockpit, relu dans la conversation reprise (app Claude) : `{ role, text }`. */
  "history",
]);
export type EventType = z.infer<typeof EventType>;

export const NormalizedEvent = z.object({
  seq: z.number().int().nonnegative(),
  sessionId: z.string(),
  provider: ProviderId,
  timestamp: z.number(),
  type: EventType,
  payload: z.unknown(),
});
export type NormalizedEvent = z.infer<typeof NormalizedEvent>;

export type PayloadOf<T extends EventType> = z.infer<(typeof Payloads)[T]>;

/** Vérifie la charge d'un événement d'après son type. Lève si elle est fausse. */
export function parsePayload<T extends EventType>(type: T, payload: unknown): PayloadOf<T> {
  return Payloads[type].parse(payload) as PayloadOf<T>;
}

// ── les sessions ────────────────────────────────────────────────────────

export const Choice = z.object({ id: z.string(), name: z.string(), description: z.string().optional() });
export type Choice = z.infer<typeof Choice>;

/** Une commande « / » que l'agent annonce savoir exécuter. */
export const Command = z.object({ name: z.string().min(1).max(80), description: z.string().max(2000).optional(), hint: z.string().max(200).optional() });
export type Command = z.infer<typeof Command>;

/** Un réglage de la session que l'agent laisse changer en cours de route (l'effort de réflexion, le mode rapide…). */
export const SessionOption = z.object({ id: z.string(), name: z.string(), value: z.string(), choices: z.array(Choice) });
export type SessionOption = z.infer<typeof SessionOption>;

/** La copie de travail isolée d'une session : sa branche, dans son dossier, partie d'un dépôt. */
export const WorktreeInfo = z.object({ repo: z.string(), origin: z.string(), dir: z.string(), branch: z.string(), base: z.string().nullable() });
export type WorktreeInfo = z.infer<typeof WorktreeInfo>;

/**
 * « code » : un agent qui travaille dans un dossier de projet.
 * « chat » : une conversation, ouverte dans un dossier à elle ; l'agent n'y
 * exécute rien et n'écrit que dans ce dossier (ses pages).
 */
export const SessionKind = z.enum(["code", "chat"]);
export type SessionKind = z.infer<typeof SessionKind>;

export const SessionSummary = z.object({
  id: z.string(),
  provider: ProviderId,
  kind: SessionKind.default("code"),
  title: z.string(),
  titleFixed: z.boolean().optional(),
  cwd: z.string(),
  model: z.string().nullable(),
  mode: z.string().nullable(),
  status: SessionStatus,
  createdAt: z.number(),
  updatedAt: z.number(),
  lastSeq: z.number().int(),
  models: z.array(Choice).default([]),
  modes: z.array(Choice).default([]),
  options: z.array(SessionOption).default([]),
  commands: z.array(Command).default([]),
  /** `null` : la session travaille directement dans le dossier choisi. */
  worktree: WorktreeInfo.nullable().default(null),
  /** Rangée à part : elle garde son fil, son agent est éteint. */
  archived: z.boolean().default(false),
  /** Gardée en tête de la liste, au-dessus des groupes. */
  pinned: z.boolean().default(false),
  /** Le début du dernier message échangé, sur une ligne : ce que la liste montre sous le nom. */
  preview: z.string().nullable().default(null),
  /** La session qui l'a lancée : la liste la range dessous, et ses fins de tour lui remontent. */
  parentId: z.string().nullable().default(null),
  /** La section où l'humain l'a rangée ; `null` : dans « Récents ». */
  sectionId: z.string().nullable().default(null),
  /** Reprise de l'app Claude : l'identifiant de la session là-bas. */
  origin: z.string().nullable().default(null),
  /** L'effort que l'agent a vraiment pris au dernier tour, lu dans son journal ; `null` avant le premier tour ou s'il ne le dit pas. */
  effortSeen: z.string().nullable().default(null),
  /** L'agent tourne hors de HUD, dans un terminal : HUD le suit et lui écrit là-bas. */
  outside: z.boolean().optional(),
  /** L'abonnement qui paie cet agent (« Perso »…). */
  account: z.string().optional(),
  /** Des messages attendent dans sa file, et la file est en pause : rien ne partira sans toi. */
  queuePaused: z.boolean().optional(),
  /** Son dernier tour s'est arrêté : une erreur, ou la limite du forfait. Effacé au message suivant. */
  halted: z.enum(["error", "limit"]).optional(),
  /** Pendant qu'il travaille : ce qu'il est en train de faire, pour l'animer. */
  doing: z.enum(["think", "write", "execute", "read", "search", "edit", "fetch"]).optional(),
  /** Ce qu'il laisse tourner en fond, même son tour fini ("serve" : une page servie, calme). */
  tasks: z.array(z.object({ id: z.string(), kind: z.enum(["shell", "agent", "serve"]), title: z.string(), since: z.number() })).optional(),
  /** Le dernier événement que l'humain a lu, sur n'importe lequel de ses écrans. */
  readSeq: z.number().int().optional(),
});
export type SessionSummary = z.infer<typeof SessionSummary>;

/** Une section de la liste, comme celles de l'app Claude : un nom, une place, repliée ou non. */
export const Section = z.object({
  id: z.string(),
  name: z.string(),
  position: z.number(),
  collapsed: z.boolean().default(false),
  /** Reprise de l'app Claude : l'identifiant du groupe là-bas. */
  origin: z.string().nullable().default(null),
});
export type Section = z.infer<typeof Section>;

/** Ce qu'une reprise de l'app Claude a trouvé et fait. */
export const ImportReport = z.object({
  sections: z.number().int(),
  created: z.number().int(),
  updated: z.number().int(),
  /** Conversations reliées à une session HUD existante (même dossier, sans doublon). */
  linked: z.number().int().optional(),
  /** Les sessions laissées de côté, et pourquoi. */
  skipped: z.array(z.object({ title: z.string(), reason: z.string() })),
});
export type ImportReport = z.infer<typeof ImportReport>;

/** Un passage trouvé dans une conversation. */
export const SearchHit = z.object({ sessionId: z.string(), seq: z.number().int(), role: z.enum(["user", "assistant"]), excerpt: z.string() });
export type SearchHit = z.infer<typeof SearchHit>;

/** Une page écrite par un agent, dans n'importe quelle session : ce que l'onglet « Pages » montre. */
export const PageEntry = z.object({
  sessionId: z.string(),
  /** Le chemin dans le dossier de la session, barres droites. */
  path: z.string(),
  name: z.string(),
  /** Le titre que la page se donne (« <title> »), s'il y en a un. */
  title: z.string().nullable(),
  /** La dernière écriture du fichier sur le disque. */
  updatedAt: z.number(),
  /** Le lien claude.ai de la page, quand un agent l'a publiée en artefact. */
  url: z.string().optional(),
});
export type PageEntry = z.infer<typeof PageEntry>;

/** Une limite du forfait : la session de cinq heures, ou une limite de la semaine. */
export const UsageLimit = z.object({
  name: z.string(),
  window: z.enum(["session", "week", "other"]),
  /** La part déjà utilisée, de 0 à 100. */
  used: z.number(),
  /** Quand elle repart de zéro ; `null` si l'agent ne le dit pas ou que ça ne se lit pas. */
  resetsAt: z.number().nullable(),
});
export type UsageLimit = z.infer<typeof UsageLimit>;

/** La consommation d'un forfait, relevée par le service (Claude, Antigravity…). */
export const Usage = z.object({
  provider: ProviderId.optional(),
  available: z.boolean(),
  /** Pourquoi il n'y a rien à montrer. */
  reason: z.string().nullable(),
  /** Le forfait (« max », « pro »…), quand l'agent le dit. */
  plan: z.string().nullable(),
  limits: z.array(UsageLimit),
  checkedAt: z.number(),
});
export type Usage = z.infer<typeof Usage>;

/** Consommation agrégée multi-fournisseurs (rétro-compatible : la racine porte Claude, `providers` détaille chacun). */
export type MultiUsage = Usage & { providers?: Partial<Record<ProviderId, Usage>> };

/** Une catégorie de l'occupation de la fenêtre de contexte (Messages, Invite système, Skills, MCP…). */
export const ContextCategory = z.object({
  id: z.string(),
  label: z.string(),
  tokens: z.number().nonnegative(),
  percent: z.number().nonnegative().nullable(),
  role: z.enum(["used", "buffer", "free", "deferred"]),
});
export type ContextCategory = z.infer<typeof ContextCategory>;

/** Un élément détaillé d'une catégorie du contexte (un fichier mémoire, un skill, un outil MCP). */
export const ContextItem = z.object({
  name: z.string(),
  detail: z.string().optional(),
  tokens: z.number().nonnegative(),
});
export type ContextItem = z.infer<typeof ContextItem>;

/** Un groupe dépliable dans la fiche Contexte (Outils MCP, Fichiers mémoire, Skills…). */
export const ContextGroup = z.object({
  id: z.string(),
  label: z.string(),
  count: z.number().int().nonnegative(),
  items: z.array(ContextItem),
});
export type ContextGroup = z.infer<typeof ContextGroup>;

/** Analyse détaillée (Claude) ou synthèse (Antigravity) de la fenêtre de contexte d'une session. */
export const ContextBreakdown = z.object({
  provider: ProviderId,
  detailed: z.boolean(),
  model: z.string().nullable(),
  used: z.number().nonnegative(),
  size: z.number().nonnegative(),
  percent: z.number().nonnegative().nullable(),
  tokensBeforeCompact: z.number().nonnegative().nullable(),
  categories: z.array(ContextCategory),
  groups: z.array(ContextGroup),
  canCompact: z.boolean(),
  note: z.string().nullable(),
  checkedAt: z.number(),
});
export type ContextBreakdown = z.infer<typeof ContextBreakdown>;

/** Un connecteur MCP configuré sur la machine ou dans le projet (métadonnées seules, zéro secret). */
export const ConnectorInfo = z.object({
  name: z.string(),
  provider: z.enum(["claude", "antigravity", "shared"]),
  scope: z.enum(["user", "project"]),
  transport: z.enum(["stdio", "http", "unknown"]),
});
export type ConnectorInfo = z.infer<typeof ConnectorInfo>;

/** Un plug-in installé sur la machine (Claude ou Antigravity). */
export const PluginInfo = z.object({
  id: z.string(),
  name: z.string(),
  version: z.string().nullable(),
  provider: ProviderId,
  enabled: z.boolean(),
  description: z.string().nullable(),
});
export type PluginInfo = z.infer<typeof PluginInfo>;

export const ExtrasInfo = z.object({
  connectors: z.array(ConnectorInfo),
  plugins: z.array(PluginInfo),
  permissions: z
    .object({
      allowCount: z.number().int().nonnegative(),
      denyCount: z.number().int().nonnegative(),
      allow: z.array(z.string()),
      deny: z.array(z.string()),
    })
    .optional(),
});
export type ExtrasInfo = z.infer<typeof ExtrasInfo>;

/** État unifié de l'accès distant : serveur HUD (local/LAN/Tailscale), daemon Antigravity Remote Control et réglage Claude. */
export const RemoteState = z.object({
  hud: z.object({
    host: z.string(),
    port: z.number().int(),
    exposed: z.boolean(),
    urls: z.array(z.object({ label: z.string(), url: z.string(), kind: z.enum(["local", "lan", "tailscale", "tunnel"]) })),
    tailscale: z.object({
      installed: z.boolean(),
      ip: z.string().nullable(),
      dnsName: z.string().nullable(),
    }),
    /** Tunnel sortant (cloudflared) : aucun port ouvert, HUD reste en écoute locale. */
    tunnel: z
      .object({ installed: z.boolean(), running: z.boolean(), hostname: z.string().nullable() })
      .default({ installed: false, running: false, hostname: null }),
  }),
  antigravity: z.object({
    available: z.boolean(),
    running: z.boolean(),
    statusText: z.string(),
    instanceName: z.string().nullable(),
    serverActive: z.boolean().nullable(),
  }),
  claude: z.object({
    available: z.boolean(),
    autoEnable: z.boolean(),
  }),
  checkedAt: z.number(),
});
export type RemoteState = z.infer<typeof RemoteState>;

/** Une connexion d'agent en cours, lancée depuis l'écran. */
export const LoginState = z.object({
  status: z.enum(["waiting", "done", "failed"]),
  /** La page de connexion, à ouvrir sur l'appareil qu'on a en main. */
  url: z.string().nullable(),
  message: z.string().nullable(),
  startedAt: z.number(),
  /** La page peut donner un code à coller ici (connexion loin de la machine). */
  acceptsCode: z.boolean(),
});
export type LoginState = z.infer<typeof LoginState>;

/** Le compte d'un agent sur la machine du service. */
export const AccountState = z.object({
  provider: ProviderId,
  name: z.string(),
  installed: z.boolean(),
  /** `null` : on n'a pas pu le savoir (voir `detail`). */
  connected: z.boolean().nullable(),
  method: z.string().nullable(),
  email: z.string().nullable().optional(),
  organization: z.string().nullable().optional(),
  version: z.string().nullable(),
  detail: z.string().nullable(),
  checkedAt: z.number(),
  login: LoginState.nullable(),
});
export type AccountState = z.infer<typeof AccountState>;

export const CreateSession = z.object({
  provider: ProviderId,
  /** Une conversation n'en a pas besoin : le service lui ouvre un dossier à elle. */
  cwd: z.string().min(1).optional(),
  kind: SessionKind.optional(),
  title: z.string().optional(),
  model: z.string().optional(),
  mode: z.string().optional(),
  /** Travailler dans une copie isolée du dépôt, sur une branche à elle. */
  isolate: z.boolean().optional(),
});
export type CreateSession = z.infer<typeof CreateSession>;

export const ProviderInfo = z.object({
  id: ProviderId,
  name: z.string(),
  available: z.boolean(),
  reason: z.string().optional(),
});
export type ProviderInfo = z.infer<typeof ProviderInfo>;

export const Project = z.object({ name: z.string(), path: z.string(), git: z.boolean() });
export type Project = z.infer<typeof Project>;

// ── profils d'agents, plafond de contexte et auto-compactage ──────────────

export const ProfileClass = z.enum(["conseiller", "executant", "autre"]);
export type ProfileClass = z.infer<typeof ProfileClass>;

export const CategoryContextPolicy = z.object({
  /** Plafond max souhaité en tokens (ex. 250_000, 350_000, 400_000) ; `null` = fenêtre native du modèle. */
  maxContextTokens: z.number().int().min(50_000).max(2_000_000).nullable(),
  /** Auto-compactage actif dès que le contexte atteint le plafond. */
  autoCompact: z.boolean(),
  /** Auto-compactage après X minutes d'inactivité (si le contexte dépasse 30 k tokens) ; `null` = désactivé. */
  idleCompactMinutes: z.number().int().min(5).max(240).nullable().default(null),
});
export type CategoryContextPolicy = z.infer<typeof CategoryContextPolicy>;

export const AgentContextOverride = z.object({
  /** Reclassement manuel de l'agent dans une catégorie (`null` ou omis = détection auto). */
  profileClass: ProfileClass.nullable().optional(),
  /** Surcharge du plafond (`undefined` = hérite de sa catégorie, `null` = natif du modèle, nombre = plafond en tokens). */
  maxContextTokens: z.number().int().min(50_000).max(2_000_000).nullable().optional(),
  /** Surcharge de l'auto-compactage (`undefined` ou `null` = hérite de sa catégorie). */
  autoCompact: z.boolean().nullable().optional(),
  /** Surcharge du délai d'inactivité (`undefined` = hérite, `null` = désactivé, nombre = minutes). */
  idleCompactMinutes: z.number().int().min(5).max(240).nullable().optional(),
});
export type AgentContextOverride = z.infer<typeof AgentContextOverride>;

export const ContextPolicy = z.object({
  categories: z.object({
    conseiller: CategoryContextPolicy,
    executant: CategoryContextPolicy,
    autre: CategoryContextPolicy,
  }),
  /** Surcharges par dossier d'agent (clé = chemin normalisé). */
  agents: z.record(z.string(), AgentContextOverride),
});
export type ContextPolicy = z.infer<typeof ContextPolicy>;

export const AgentProfileEntry = z.object({
  name: z.string(),
  path: z.string(),
  key: z.string(),
  detectedClass: ProfileClass,
  profileClass: ProfileClass,
  maxContextTokens: z.number().int().nullable(),
  autoCompact: z.boolean(),
  idleCompactMinutes: z.number().int().nullable(),
  override: AgentContextOverride.nullable(),
});
export type AgentProfileEntry = z.infer<typeof AgentProfileEntry>;

export const ContextPolicyState = z.object({
  policy: ContextPolicy,
  agents: z.array(AgentProfileEntry),
});
export type ContextPolicyState = z.infer<typeof ContextPolicyState>;

// ── préférences globales d'agents (Claude + Antigravity) ──────────────────

export const OutputStyle = z.enum(["default", "concise", "explanatory", "learning", "proactive"]);
export type OutputStyle = z.infer<typeof OutputStyle>;

export const TranscriptView = z.enum(["normal", "focus", "reasoning", "detailed"]);
export type TranscriptView = z.infer<typeof TranscriptView>;

export const AgentPrefs = z.object({
  outputStyle: OutputStyle.default("default"),
  transcriptView: TranscriptView.default("normal"),
  branchPrefix: z.string().max(40).default("hud/"),
  statusBadges: z.boolean().default(true),
  dynamicWorkflows: z.boolean().default(true),
  promptSuggestions: z.boolean().default(true),
  turnSummary: z.boolean().default(false),
  autoOpenFiles: z.boolean().default(false),
  allowBypassMode: z.boolean().default(false),
  autoArchiveDays: z.number().int().min(1).max(365).nullable().default(null),
});
export type AgentPrefs = z.infer<typeof AgentPrefs>;

// ── harnais & création d'agents ───────────────────────────────────────────

export const HarnaisTool = z.object({
  id: z.string(),
  name: z.string(),
  category: z.enum(["diagnostic", "metier", "organisation", "garde", "maintenance"]),
  command: z.string(),
  summary: z.string(),
  version: z.string().nullable(),
  readOnly: z.boolean(),
});
export type HarnaisTool = z.infer<typeof HarnaisTool>;

export const HarnaisSkill = z.object({
  id: z.string(),
  name: z.string(),
  command: z.string(),
  description: z.string(),
});
export type HarnaisSkill = z.infer<typeof HarnaisSkill>;

export const HarnaisToolType = z.object({
  id: z.string(),
  label: z.string(),
  description: z.string().default(""),
  tools: z.array(z.string()),
  estimatedTokens: z.number().int().nonnegative(),
  stackDependent: z.boolean().default(false),
  defaultEnabled: z.boolean().default(false),
});
export type HarnaisToolType = z.infer<typeof HarnaisToolType>;

export const HarnaisWorkflow = z.object({
  id: z.string(),
  name: z.string(),
  tagline: z.string(),
  saves: z.string(),
  command: z.string(),
  defaultEnabled: z.boolean().default(false),
});
export type HarnaisWorkflow = z.infer<typeof HarnaisWorkflow>;

export const HarnaisProfileSheet = z.object({
  id: z.string(),
  name: z.string(),
  tagline: z.string().default(""),
  path: z.string().nullable(),
  summary: z.string(),
  profileClass: ProfileClass,
  harnaisProfil: z.enum(["developpeur", "expert"]),
  contextWindow: z.number().int().positive().nullable().default(null),
  skillsCount: z.number().int().nonnegative().default(0),
  recommendedTools: z.array(z.string()),
});
export type HarnaisProfileSheet = z.infer<typeof HarnaisProfileSheet>;

export const HarnaisParcours = z.object({
  title: z.string(),
  current: z.string().nullable(),
  done: z.number().int().nonnegative(),
  total: z.number().int().nonnegative(),
});
export type HarnaisParcours = z.infer<typeof HarnaisParcours>;

export const HarnaisAgentStatus = z.object({
  name: z.string(),
  cwd: z.string(),
  hasMemory: z.boolean(),
  hasClaudeMd: z.boolean(),
  hasAgentsMd: z.boolean(),
  harnaisDeclared: z.boolean(),
  harnaisVersion: z.string().nullable(),
  upToDate: z.boolean().nullable(),
  profileName: z.string().nullable(),
  profileClass: ProfileClass,
  harnaisProfil: z.enum(["developpeur", "expert"]),
  parcours: HarnaisParcours.nullable(),
  deniedTools: z.array(z.string()),
  savedTokensEstimate: z.number().int().nonnegative(),
});
export type HarnaisAgentStatus = z.infer<typeof HarnaisAgentStatus>;

export const HarnaisHookEntry = z.object({
  id: z.string(),
  name: z.string(),
  event: z.string(),
  matcher: z.string().nullable(),
  source: z.enum(["harnais", "user", "project"]),
  scope: z.string(),
  engines: z.enum(["both", "claude", "antigravity"]),
  kind: z.enum(["block", "inject", "audit", "notify"]),
  summary: z.string(),
  command: z.string(),
  path: z.string().nullable(),
});
export type HarnaisHookEntry = z.infer<typeof HarnaisHookEntry>;

export const HarnaisInstructionFile = z.object({
  id: z.string(),
  level: z.enum(["global_user", "global_atelier", "project", "agent"]),
  label: z.string(),
  appliesTo: z.string(),
  path: z.string(),
  lines: z.number().int().nonnegative(),
  sizeBytes: z.number().int().nonnegative(),
  estimatedTokens: z.number().int().nonnegative(),
  headings: z.array(z.string()),
  summary: z.string(),
  parentProject: z.string().nullable(),
});
export type HarnaisInstructionFile = z.infer<typeof HarnaisInstructionFile>;

export const AgentMemoryFile = z.object({
  path: z.string(),
  relPath: z.string(),
  name: z.string(),
  group: z.enum(["identity", "fact", "mind", "docs"]),
  shared: z.boolean().default(false),
  lines: z.number().int().nonnegative(),
  sizeBytes: z.number().int().nonnegative(),
  updatedAt: z.number().nonnegative(),
  summary: z.string(),
});
export type AgentMemoryFile = z.infer<typeof AgentMemoryFile>;

export const AgentMemoryResponse = z.object({
  ok: z.boolean(),
  cwd: z.string(),
  teamRoot: z.string().nullable(),
  files: z.array(AgentMemoryFile),
  counts: z.object({
    identity: z.number().int().nonnegative(),
    fact: z.number().int().nonnegative(),
    mind: z.number().int().nonnegative(),
    docs: z.number().int().nonnegative(),
  }),
  error: z.string().optional(),
});
export type AgentMemoryResponse = z.infer<typeof AgentMemoryResponse>;

export const HarnaisOverview = z.object({
  available: z.boolean(),
  version: z.string().nullable(),
  root: z.string().nullable(),
  pythonAvailable: z.boolean(),
  profilsDir: z.string().nullable(),
  atelierRoot: z.string().nullable(),
  tools: z.array(HarnaisTool),
  skills: z.array(HarnaisSkill),
  toolTypes: z.array(HarnaisToolType),
  workflows: z.array(HarnaisWorkflow).default([]),
  profiles: z.array(HarnaisProfileSheet),
  agents: z.array(HarnaisAgentStatus),
  hooks: z.array(HarnaisHookEntry).default([]),
  instructions: z.array(HarnaisInstructionFile).default([]),
  guardsCount: z.number().int().nonnegative(),
});
export type HarnaisOverview = z.infer<typeof HarnaisOverview>;

export const HarnaisRepetitionItem = z.object({
  family: z.string(),
  target: z.string(),
  label: z.string(),
  count: z.number().int().nonnegative(),
  sessions: z.number().int().nonnegative(),
  estimatedTokens: z.number().int().nonnegative(),
  folder: z.string().nullable().optional(),
});
export type HarnaisRepetitionItem = z.infer<typeof HarnaisRepetitionItem>;

export const HarnaisRepetitionsReport = z.object({
  available: z.boolean(),
  days: z.number().int().positive(),
  scope: z.string(),
  items: z.array(HarnaisRepetitionItem),
  rawSummary: z.string().nullable(),
  error: z.string().nullable(),
});
export type HarnaisRepetitionsReport = z.infer<typeof HarnaisRepetitionsReport>;

export const TeamMemberSpec = z.object({
  name: z.string().min(1).max(32),
  role: z.enum(["po", "qa", "ops", "nxt"]),
});
export type TeamMemberSpec = z.infer<typeof TeamMemberSpec>;

export const CreateAgentRequest = z.object({
  name: z.string().min(1).max(80),
  parentDir: z.string().min(1),
  mode: z.enum(["solo", "team_project", "team_member"]).default("solo"),
  teamMembers: z.array(TeamMemberSpec).max(8).optional(),
  harnaisProfil: z.enum(["developpeur", "expert"]).default("developpeur"),
  profileSheet: z.string().nullable().optional(),
  cap: z.string().max(600).optional(),
  provider: ProviderId.default("claude"),
  enabledToolTypes: z.array(z.string()).default([]),
  enabledWorkflows: z.array(z.string()).default([]),
  createAgentsMd: z.boolean().default(false),
  dryRun: z.boolean().default(true),
});
export type CreateAgentRequest = z.infer<typeof CreateAgentRequest>;

export const CreateAgentResult = z.object({
  ok: z.boolean(),
  dryRun: z.boolean(),
  cwd: z.string(),
  alreadyExists: z.boolean(),
  files: z.array(z.object({ path: z.string(), action: z.enum(["create", "keep", "update"]) })),
  deniedTools: z.array(z.string()),
  savedTokensEstimate: z.number().int().nonnegative(),
  harnaisApplied: z.boolean(),
  createdAgents: z.array(z.object({ name: z.string(), cwd: z.string(), role: z.string().nullable() })).default([]),
  error: z.string().nullable().optional(),
});
export type CreateAgentResult = z.infer<typeof CreateAgentResult>;

export const HarnaisToolRunRequest = z.object({
  tool: z.enum(["pbi_carte", "pbi_cherche", "pbi_connexion", "parcours_range", "menage", "curateur", "aligne"]),
  cwd: z.string().optional(),
  query: z.string().max(200).optional(),
  apply: z.boolean().default(false),
});
export type HarnaisToolRunRequest = z.infer<typeof HarnaisToolRunRequest>;

export const HarnaisToolRunResult = z.object({
  ok: z.boolean(),
  tool: z.string(),
  dryRun: z.boolean(),
  output: z.string(),
  error: z.string().nullable(),
});
export type HarnaisToolRunResult = z.infer<typeof HarnaisToolRunResult>;

export const UpdateAgentToolsRequest = z.object({
  cwd: z.string().min(1),
  enabledToolTypes: z.array(z.string()),
});
export type UpdateAgentToolsRequest = z.infer<typeof UpdateAgentToolsRequest>;

export const UpdateAgentToolsResult = z.object({
  ok: z.boolean(),
  cwd: z.string(),
  deniedTools: z.array(z.string()),
  savedTokensEstimate: z.number().int().nonnegative(),
  error: z.string().nullable().optional(),
});
export type UpdateAgentToolsResult = z.infer<typeof UpdateAgentToolsResult>;

// ── les terminaux de l'humain ─────────────────────────────────────────────

/** Un terminal ouvert dans le dossier d'une session (pseudo-terminal sur la machine du service). */
export const TermInfo = z.object({ id: z.string(), sessionId: z.string(), cwd: z.string(), title: z.string(), alive: z.boolean(), exitCode: z.number().int().nullable(), shell: z.enum(["powershell", "cmd", "posix"]).default("posix") });
export type TermInfo = z.infer<typeof TermInfo>;

// ── le fil WebSocket ────────────────────────────────────────────────────

export const ClientMessage = z.discriminatedUnion("type", [
  z.object({ type: z.literal("subscribe"), sessionId: z.string(), lastSeq: z.number().int().default(0), batch: z.boolean().optional(), tail: z.number().int().positive().max(2000).optional() }),
  z.object({ type: z.literal("unsubscribe"), sessionId: z.string() }),
  /** `clientId` : l'identifiant de cet envoi ; le service en accuse réception (`ack`) et ignore un renvoi. */
  z.object({ type: z.literal("prompt"), sessionId: z.string(), text: z.string().max(400_000), images: z.array(ImageInput).max(6).default([]), clientId: z.string().min(8).max(64).optional(), now: z.boolean().optional() }),
  z.object({ type: z.literal("unqueue"), sessionId: z.string(), queueId: z.string() }),
  /** `images` s'ajoutent au message en attente ; `drop` : les pièces déjà jointes qu'on en retire. */
  z.object({ type: z.literal("queue_edit"), sessionId: z.string(), queueId: z.string(), text: z.string().max(400_000), images: z.array(ImageInput).max(6).default([]), drop: z.array(z.string()).max(6).default([]) }),
  z.object({ type: z.literal("queue_move"), sessionId: z.string(), queueId: z.string(), toIndex: z.number().int().min(0).max(19) }),
  z.object({ type: z.literal("queue_send_now"), sessionId: z.string(), queueId: z.string() }),
  z.object({ type: z.literal("queue_pause"), sessionId: z.string(), paused: z.boolean() }),
  z.object({ type: z.literal("queue_clear"), sessionId: z.string() }),
  z.object({ type: z.literal("permission"), sessionId: z.string(), requestId: z.string(), optionId: z.string() }),
  z.object({ type: z.literal("answer"), sessionId: z.string(), requestId: z.string(), answers: z.array(QuestionAnswer).max(12) }),
  z.object({ type: z.literal("dismiss"), sessionId: z.string(), requestId: z.string() }),
  z.object({ type: z.literal("cancel"), sessionId: z.string() }),
  z.object({ type: z.literal("set_mode"), sessionId: z.string(), mode: z.string() }),
  z.object({ type: z.literal("set_model"), sessionId: z.string(), model: z.string() }),
  z.object({ type: z.literal("set_option"), sessionId: z.string(), option: z.string(), value: z.string() }),
  z.object({ type: z.literal("ping") }),
  // Le terminal : s'y brancher (sa sortie gardée arrive d'abord), taper, le redimensionner, s'en débrancher.
  z.object({ type: z.literal("term_attach"), termId: z.string() }),
  z.object({ type: z.literal("term_detach"), termId: z.string() }),
  z.object({ type: z.literal("term_input"), termId: z.string(), data: z.string().max(64_000) }),
  z.object({ type: z.literal("term_resize"), termId: z.string(), cols: z.number().int().min(2).max(1000), rows: z.number().int().min(2).max(1000) }),
]);
export type ClientMessage = z.infer<typeof ClientMessage>;

export const ServerMessage = z.discriminatedUnion("type", [
  z.object({ type: z.literal("event"), event: NormalizedEvent }),
  z.object({ type: z.literal("events"), sessionId: z.string(), events: z.array(NormalizedEvent) }),
  z.object({ type: z.literal("replay_done"), sessionId: z.string(), lastSeq: z.number().int() }),
  z.object({ type: z.literal("sessions"), sessions: z.array(SessionSummary) }),
  z.object({ type: z.literal("sections"), sections: z.array(Section) }),
  z.object({ type: z.literal("session"), session: SessionSummary }),
  z.object({ type: z.literal("error"), message: z.string(), sessionId: z.string().optional(), clientId: z.string().optional() }),
  /** Le service a reçu l'envoi `clientId` : l'écran n'a plus à le renvoyer. */
  z.object({ type: z.literal("ack"), sessionId: z.string(), clientId: z.string() }),
  z.object({ type: z.literal("pong") }),
  /** `reset` : la sortie gardée, à la place de ce que l'écran montrait. */
  z.object({ type: z.literal("term_data"), termId: z.string(), data: z.string(), reset: z.boolean().optional() }),
  z.object({ type: z.literal("terminals"), sessionId: z.string(), terminals: z.array(TermInfo) }),
]);
export type ServerMessage = z.infer<typeof ServerMessage>;

// ── git ─────────────────────────────────────────────────────────────────

export const GitFile = z.object({ path: z.string(), status: z.string(), added: z.number(), removed: z.number() });
export type GitFile = z.infer<typeof GitFile>;

export const GitState = z.object({
  repo: z.boolean(),
  branch: z.string().nullable(),
  files: z.array(GitFile),
  added: z.number(),
  removed: z.number(),
  diff: z.string(),
  /** Pour une copie isolée : ce qui reste à valider, à proposer, à pousser. */
  worktree: z
    .object({ dirty: z.number(), ahead: z.number().nullable(), remote: z.string().nullable(), unpushed: z.number().nullable() })
    .nullable()
    .default(null),
});
export type GitState = z.infer<typeof GitState>;

/** Le rangement des pages par la main : dossiers, pages ouvertes et masquées. Le même sur l'iPhone et l'iPad. */
const PageKey = z.string().max(2000);
export const PageShelf = z.object({
  folders: z.array(z.object({ id: z.string().min(1).max(64), name: z.string().min(1).max(80) })).max(100).default([]),
  filed: z.record(PageKey, z.string().max(64)).default({}),
  opened: z.record(PageKey, z.number()).default({}),
  hidden: z.array(PageKey).max(2000).default([]),
});
export type PageShelf = z.infer<typeof PageShelf>;
