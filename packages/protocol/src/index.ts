// Le protocole du cockpit : ce que le service et l'écran s'échangent.
// Une seule source, lue par les deux (schémas Zod, types déduits).
import { z } from "zod";

// À l'écran, la politique de contenu interdit le code fabriqué à la volée : les contrôles de forme s'en passent.
// À régler avant la première forme, qui fait l'essai.
if ("document" in globalThis) z.config({ jitless: true });

export const ProviderId = z.enum(["claude", "antigravity", "opencode"]);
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

/** Les détails d'un outil laissés hors de l'historique : pour chacun, le numéro de l'événement qui le porte en entier. */
export const DetailsCoupes = z.object({ input: z.number().int().optional(), output: z.number().int().optional(), diff: z.number().int().optional() });
export type DetailsCoupes = z.infer<typeof DetailsCoupes>;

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

/** La réponse à UNE question : les libellés choisis, le texte libre s’il y en a, et ses images, gardées par le service. */
export const QuestionAnswer = z.object({ selected: z.array(z.string().max(200)).max(24).default([]), other: z.string().max(8000).optional(), attachments: z.array(Attachment).optional() });
export type QuestionAnswer = z.infer<typeof QuestionAnswer>;

/** La même réponse telle que l'écran l'envoie : ses images portent leur contenu. */
export const AnswerInput = z.object({ selected: QuestionAnswer.shape.selected, other: QuestionAnswer.shape.other, images: z.array(ImageInput).max(6).optional() });
export type AnswerInput = z.infer<typeof AnswerInput>;

/** L'auteur d'un message que l'humain n'a pas écrit : une autre session (rapport d'une fille, ou message de sa famille). */
export const MessageFrom = z.object({ id: z.string(), title: z.string(), kind: z.enum(["report", "message"]) });

/**
 * Où en est un travail mené en parallèle du fil. `waiting` : il attend ton accord. `lost` : il a été coupé avec son
 * agent, ou on ne peut plus savoir où il en est.
 */
export const EtatParallele = z.enum(["running", "waiting", "done", "failed", "cancelled", "lost"]);
export type EtatParallele = z.infer<typeof EtatParallele>;
export const vivant = (e: EtatParallele): boolean => e === "running" || e === "waiting";

/** Un sous-agent, en entier à chaque fois : un fil relu à partir du milieu sait encore qui il est. */
export const SousAgent = z.object({
  id: z.string(),
  title: z.string(),
  /** Son type chez le fournisseur (« Explore », « Plan ») ; absent quand il ne le dit pas. */
  kind: z.string().optional(),
  /** Le modèle qui répond, sous le nom que lui donne l'agent, et son effort ; absents tant qu'on ne les connaît pas. */
  model: z.string().optional(),
  effort: z.string().optional(),
  /** Lancé par un autre sous-agent. */
  parent: z.string().optional(),
  state: EtatParallele,
  startedAt: z.number(),
  endedAt: z.number().optional(),
  /** Ce qu'on lui a demandé, et ce qu'il a rendu. */
  request: z.string().optional(),
  result: z.string().optional(),
  error: z.string().optional(),
  /** C'est l'humain qui l'a arrêté. */
  parToi: z.boolean().optional(),
});
export type SousAgent = z.infer<typeof SousAgent>;

/** Un geste d'un sous-agent, dans son dernier état ; `n` : son rang parmi les siens. Les longs détails sont coupés. */
export const GesteSousAgent = z.object({
  id: z.string(),
  n: z.number().int(),
  toolCallId: z.string(),
  title: z.string(),
  kind: ToolKind,
  status: ToolStatus,
  paths: z.array(z.string()).default([]),
  input: z.unknown().optional(),
  output: z.string().optional(),
  diff: z.object({ path: z.string(), oldText: z.string().nullable(), newText: z.string() }).optional(),
  /** Dans l'historique, un détail trop gros se lit à la demande, comme celui d'un outil de l'agent. */
  coupe: DetailsCoupes.optional(),
});
export type GesteSousAgent = z.infer<typeof GesteSousAgent>;

/** Une commande lancée en arrière-plan. `suivie` faux : personne ne dira sa fin, on ne prétend pas qu'elle tourne. */
export const CommandeFond = z.object({
  id: z.string(),
  toolCallId: z.string(),
  title: z.string(),
  command: z.string(),
  state: EtatParallele,
  suivie: z.boolean(),
  startedAt: z.number(),
  endedAt: z.number().optional(),
  /** Le code rendu par la commande, quand il est dit. */
  code: z.number().optional(),
  /** L'humain peut l'arrêter, elle seule, par « cancel_subagent ». Absent : aucun service n'offre ce geste. */
  arretable: z.boolean().optional(),
  /** Arrêtée à la demande de l'humain. */
  parToi: z.boolean().optional(),
  /** Le fichier où sa sortie s'écrit ; l'écran la demande au service, il ne l'ouvre pas. */
  sortie: z.string().optional(),
  /** Une surveillance (l'outil « Monitor ») et non une commande lancée pour finir. */
  surveillance: z.boolean().optional(),
});
export type CommandeFond = z.infer<typeof CommandeFond>;

export const Payloads = {
  /** `clientId` : l'identifiant que l'écran a donné à son envoi (un renvoi après coupure n'en fait pas deux). */
  user_message: z.object({
    text: z.string(),
    attachments: z.array(Attachment).optional(),
    clientId: z.string().optional(),
    /** La question à laquelle ce message répond : le fil le montre sur la ligne de la réponse, pas en bulle. */
    repond: z.string().optional(),
    /** Parti avec d'autres demandes, en un seul message : son lot, son rang et le nombre de demandes. */
    lot: z.object({ id: z.string(), rang: z.number(), total: z.number() }).optional(),
  }),
  /** Un message écrit pendant que l'agent travaillait : il partira quand le tour sera fini. */
  /** `info` : un message d'agent marqué « information » ; il n'appelle pas de travail tout de suite. `muet` : au bout d'une suite d'informations qui se répondent, il ne réveille personne. */
  message_queued: z.object({ queueId: z.string(), text: z.string(), attachments: z.array(Attachment).optional(), from: MessageFrom.optional(), clientId: z.string().optional(), info: z.boolean().optional(), muet: z.boolean().optional(), answer: z.boolean().optional(), repond: z.string().optional() }),
  /** Le message en attente est parti (il devient alors un message ordinaire), a été retiré, ou s'est perdu à l'arrêt du service. */
  message_unqueued: z.object({ queueId: z.string(), reason: z.enum(["sent", "cancelled", "lost"]) }),
  /** État complet de la file d'attente après édition, réordonnancement, pause ou vidage. */
  queue_updated: z.object({
    queued: z.array(z.object({ queueId: z.string(), text: z.string(), attachments: z.array(Attachment).optional(), from: MessageFrom.optional(), info: z.boolean().optional(), muet: z.boolean().optional(), answer: z.boolean().optional(), repond: z.string().optional(), /** Décoché par l'humain : il part seul. */ seul: z.boolean().optional() })),
    paused: z.boolean(),
    /** Avant le 28/12 : un interrupteur pour toute la file. Lu dans les anciens fils, plus jamais écrit. */
    unParUn: z.boolean().optional(),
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
    coupe: DetailsCoupes.optional(),
  }),
  tool_use_update: z.object({
    toolCallId: z.string(),
    status: ToolStatus.optional(),
    title: z.string().optional(),
    output: z.string().optional(),
    diff: z.object({ path: z.string(), oldText: z.string().nullable(), newText: z.string() }).optional(),
    coupe: DetailsCoupes.optional(),
  }),
  permission_request: z.object({
    requestId: z.string(),
    toolCallId: z.string().optional(),
    title: z.string(),
    detail: z.string().optional(),
    /** Ce que l'agent dit vouloir faire, dans ses mots : il aide à comprendre, il ne prouve rien. */
    description: z.string().optional(),
    /** Les lignes que la modification change. `coupe` : trop longues, la fin n'est pas là. */
    diffs: z.array(z.object({ path: z.string(), oldText: z.string().nullable(), newText: z.string(), coupe: z.boolean().optional() })).optional(),
    /** Les paramètres d'un outil dont on ne sait dire ni la commande ni le fichier. */
    params: z.string().optional(),
    kind: ToolKind.optional(),
    /** Le sous-agent qui demande, quand ce n'est pas l'agent lui-même. */
    subagent: z.string().optional(),
    /** Le motif de la garde qui a forcé cette demande : elle attend toujours l'humain. */
    guard: z.string().optional(),
    /** OpenCode, gardes du harnais posées : la demande peut venir d'une garde, et son motif n'arrive pas jusqu'à HUD. */
    sansMotif: z.boolean().optional(),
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
    /** Le délai après lequel elle se met de côté, compté depuis l'heure de l'événement ; absent : jamais. */
    deferAfterMs: z.number().positive().optional(),
    /**
     * La réponse peut porter des images. `false` : cet agent ne les lit pas. Absent : le service qui a posé la
     * question ne sait pas les joindre (version plus ancienne), l'écran n'en envoie pas.
     */
    images: z.boolean().optional(),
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
  /**
   * La place prise dans la fenêtre de contexte de l'agent : unités utilisées, taille totale. `limit` : la fenêtre dans
   * laquelle l'agent résume, quand un réglage de la machine la veut plus petite que celle du modèle.
   */
  context_usage: z.object({ used: z.number().nonnegative(), size: z.number().positive(), limit: z.number().positive().optional() }),
  /** La liste de tâches de l'agent, en entier à chaque fois (vide : il l'a retirée). */
  plan: z.object({ entries: z.array(PlanEntry).max(100) }),
  /** Le message que l'agent propose à l'humain d'envoyer ensuite (vide : il retire sa proposition). */
  suggestion: z.object({ text: z.string().max(2000) }),
  turn_complete: z.object({
    stopReason: z.string(),
    durationMs: z.number(),
    usage: z.record(z.string(), z.number()).optional(),
    /** Arrêté par HUD pour remettre la réponse de l'humain à une question : ce n'est pas une interruption. */
    reponse: z.boolean().optional(),
    /** Le compte où tournait vraiment le processus de ce tour (son identifiant dans HUD) ; absent : inconnu. */
    accountId: z.string().optional(),
  }),
  session_info: z.object({
    title: z.string().optional(),
    model: z.string().optional(),
    mode: z.string().optional(),
  }),
  /** `enCours` : un avertissement en route, le tour continue. */
  error: z.object({ message: z.string(), enCours: z.boolean().optional() }),
  /**
   * Un message d'avant le cockpit, relu dans la conversation reprise (app Claude).
   * `notice` : un avis glissé comme message (session liée, commande, hook…), replié au fil.
   */
  history: z.object({ role: z.enum(["user", "assistant", "notice"]), text: z.string() }),
  /**
   * Un fichier que l'agent montre à l'humain (outil `show_artifact`), comme un artefact de l'app Claude :
   * `path` tel que l'écran le rouvre (relatif au dossier de la session, ou absolu s'il l'a écrit ailleurs).
   */
  artifact: z.object({ path: z.string(), title: z.string().optional() }),
  /** Les avis « Validé » notés que l'agent n'a pas encore : la liste entière ; `seq` : l'événement de la version jugée. */
  avis: z.object({ notes: z.array(z.object({ seq: z.number(), path: z.string() })) }),
  subagent: SousAgent,
  subagent_step: GesteSousAgent,
  background_command: CommandeFond,
} as const;

export { noticeTag } from "./notices.ts";
import { AlerteConso } from "./conso.ts";
export * from "./conso.ts";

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
  /** Un fichier que l'agent montre à l'humain, comme un artefact : `{ path, title? }`. */
  "artifact",
  /** Les avis notés qui attendent le prochain tour : `{ notes }`, la liste entière. */
  "avis",
  /** Un sous-agent naît, finit, attend ou rend son travail : son état entier. */
  "subagent",
  /** Un geste d'un sous-agent, jamais mêlé à ceux de l'agent. */
  "subagent_step",
  /** Une commande en arrière-plan part ou finit. */
  "background_command",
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
  /** Ses sous-agents au travail : ils continuent après la fin de son tour. */
  sousAgents: z.number().int().default(0),
  /** L'agent tourne hors de HUD, dans un terminal : HUD le suit et lui écrit là-bas. */
  outside: z.boolean().optional(),
  /** L'abonnement sur lequel cet agent tourne vraiment (« Perso »…) ; éteint, celui qu'il prendra. */
  account: z.string().optional(),
  /** Le compte de HUD derrière `account` : ses jauges sont celles de cet agent, même quand un autre compte est actif. */
  accountId: z.string().optional(),
  /** Le compte qu'il prendra en redémarrant : tout de suite au repos, sinon à la fin de son tour et de ce qu'il a lancé. */
  accountNext: z.object({ id: z.string(), nom: z.string() }).optional(),
  /** Il ne suit pas le compte des nouveaux agents. « choisi » : l'humain l'a réglé pour lui seul, il le garde quand les autres en changent. */
  accountFixe: z.enum(["choisi", "reste"]).optional(),
  /** Des messages attendent dans sa file, et la file est en pause : rien ne partira sans toi. */
  queuePaused: z.boolean().optional(),
  /** Son dernier tour s'est arrêté : une erreur, ou la limite du forfait. Effacé au message suivant. */
  halted: z.enum(["error", "limit"]).optional(),
  /** « running », mais seulement pour un compactage lancé par HUD : dans la liste, il est au repos. */
  compactage: z.boolean().optional(),
  /** La conversation du CTO, le premier agent. */
  cto: z.boolean().optional(),
  /** Le harnais n'est pas posé chez lui : il reste en Manuel, et l'écran le dit. */
  gardesManquantes: z.boolean().optional(),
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

export * from "./limites.ts";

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
  /** Le compte dont c'est la consommation. */
  accountId: z.string().optional(),
  available: z.boolean(),
  /** Pourquoi il n'y a rien à montrer ; avec des limites, pourquoi elles ne sont pas plus fraîches. */
  reason: z.string().nullable(),
  /** Le forfait (« max », « pro »…), quand l'agent le dit. */
  plan: z.string().nullable(),
  limits: z.array(UsageLimit),
  checkedAt: z.number(),
  /** La limite a refusé un agent de ce compte : bloqué jusqu'à cette heure (`null` : inconnue), quoi que dise la jauge. */
  bloque: z.object({ jusqua: z.number().nullable() }).optional(),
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
  /** Le code que la page doit montrer, à comparer (connexion par appareil d'OpenCode). */
  code: z.string().nullable().optional(),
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

/** Créer le CTO : le moteur seul se choisit, le dossier et le nom sont ceux de HUD. */
export const CreateCto = z.object({ provider: ProviderId }).strict();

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
  /** Ses sessions ouvertes restées sur une version plus ancienne que celle qu'un redémarrage leur donnerait. */
  aRedemarrer: z.array(z.string()).optional(),
  /** La plus ancienne version chargée par ces sessions. */
  versionChargee: z.string().optional(),
  /** La version que Claude prend dans ce dossier, quand ce n'est pas celle inscrite pour lui : une autre inscription passe devant. */
  versionPrise: z.string().optional(),
  priseEnRetard: z.boolean().optional(),
  /** Claude ne chargerait pas les gardes du harnais dans ce dossier. Absent pour le CTO, qui a sa propre pose. */
  gardesManquantes: z.boolean().optional(),
  /** Ce dossier se montre comme un agent : le service en décide seul. Absent : un service d'avant, l'écran regarde alors ses consignes. */
  estAgent: z.boolean().optional(),
  /** L'humain a dit « ce n'est pas un agent ». */
  misDeCote: z.boolean().optional(),
  /** Les autres dossiers de cet agent, où il travaille aussi. */
  dossiers: z.array(z.string()).optional(),
});
export type HarnaisAgentStatus = z.infer<typeof HarnaisAgentStatus>;

/** Les gestes de l'humain sur un dossier : rien n'est écrit ni déplacé sur le disque. `agent` : celui à qui on le rattache. */
export const GesteDossierRequest = z.object({ geste: z.enum(["ecarter", "remettre", "rattacher", "detacher"]), cwd: z.string().min(1), agent: z.string().min(1).optional() });
export type GesteDossierRequest = z.infer<typeof GesteDossierRequest>;
/** Ce que dit le service avant de mettre un dossier à la Corbeille. `refus` : pourquoi il ne le fera pas. */
export const LectureSuppression = z.object({
  chemin: z.string(),
  /** Le nom à retaper. */
  nom: z.string(),
  refus: z.string().nullable(),
  fichiers: z.number().int().nonnegative(),
  octets: z.number().nonnegative(),
  /** `null` : aucun historique dans ce dossier. */
  git: z.object({ nonEnregistres: z.number(), nonEnvoyes: z.number(), ailleurs: z.enum(["github", "autre", "nulle-part"]) }).nullable(),
  sauvegarde: z.enum(["envoyee", "choisie", "non"]),
  /** Ses dossiers rattachés, qui restent sur le poste. */
  rattaches: z.number().int().nonnegative(),
});
export type LectureSuppression = z.infer<typeof LectureSuppression>;
/** `nom` : le nom du dossier, retapé par l'humain. */
export const SupprimerDossierRequest = z.object({ cwd: z.string().min(1), nom: z.string().min(1) });

/** Mettre un agent à la version montrée à l'écran, et rien d'autre. `suite` : le marché vient d'être relu. */
export const MajAgentRequest = z.object({ cwd: z.string().min(1), voulue: z.string().regex(/^\d+(\.\d+){1,3}$/), suite: z.boolean().default(false) });
/** `apres` : la version inscrite ensuite, si on la connaît. `raison` : pourquoi ce n'est pas fait. */
export const MajAgentResult = z.object({ ok: z.boolean(), apres: z.string().nullable(), raison: z.string().nullable() });
export type MajAgentResult = z.infer<typeof MajAgentResult>;
/** « Brancher les gardes » : inscrire le paquet pour le dossier d'un agent. */
export const BrancherGardesRequest = z.object({ cwd: z.string().min(1) });
/** `raison` : pourquoi ce n'est pas fait ; `message` : ce qui est fait, à dire à l'humain. */
export const BrancherGardesResult = z.object({ ok: z.boolean(), raison: z.string().nullable(), message: z.string().nullable() });
export type BrancherGardesResult = z.infer<typeof BrancherGardesResult>;
/** Les gardes chez OpenCode. `posee` : la version copiée ; `chargee` : un chargement de cette version a été vu depuis la pose. */
export const HarnaisOpenCode = z.object({
  posee: z.string().nullable(),
  temoin: z.object({ quand: z.string(), version: z.string(), dossier: z.string() }).nullable(),
  temoinIllisible: z.boolean(),
  chargee: z.boolean(),
});
export type HarnaisOpenCode = z.infer<typeof HarnaisOpenCode>;
/** Le geste de l'humain : poser les gardes chez OpenCode, ou les retirer. */
export const GesteOpencodeRequest = z.object({ geste: z.enum(["poser", "retirer"]) });
/** La réponse de `harnais maj … --json`, format 1 ; `erreur` : rien n'a pu commencer. */
export const SortieMaj = z.object({
  format: z.literal(1),
  erreur: z.string().optional(),
  dossiers: z.array(z.object({ dossier: z.string(), avant: z.string().nullable(), apres: z.string().nullable(), etat: z.enum(["a_faire", "fait", "rien", "refuse", "echec"]), raison: z.string().nullable() })),
});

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
  /** Absent : le service ne lit pas la configuration d'OpenCode. */
  opencode: HarnaisOpenCode.optional(),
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

// ── santé du parc : sortie de `harnais mesure --json` (format 1) ──────────
// Les noms de champs restent ceux du paquet : c'est son contrat, pas le nôtre.
// Ce que le paquet n'a pas pu lire arrive à `null` (« pas mesuré »), jamais à 0.

export const HarnaisMesureCrochet = z.object({
  age_h: z.number().nullable(),
  code: z.number().nullable(),
  ms: z.number().nullable(),
  erreur: z.string().nullable(),
  lents_7j: z.number().int().nonnegative(),
  refus_7j: z.number().int().nonnegative(),
});
export type HarnaisMesureCrochet = z.infer<typeof HarnaisMesureCrochet>;

export const HarnaisMesureLeurre = z.object({
  quand: z.number().nullable(),
  ok: z.array(z.string()),
  echecs: z.array(z.string()),
  pas_mesure: z.array(z.string()),
});
export type HarnaisMesureLeurre = z.infer<typeof HarnaisMesureLeurre>;

export const HarnaisMesureAgent = z.object({
  projet: z.string(),
  agent: z.string(),
  dossier: z.string(),
  versions: z.object({
    /** « paquet », « hooks » (crochets à la main) ou « non ». */
    declare: z.string(),
    inscrit: z.boolean().nullable(),
    inscrite: z.string().nullable(),
    servie: z.string().nullable(),
  }),
  crochets: z.record(z.string(), HarnaisMesureCrochet),
  battement: z.enum(["jamais", "muet", "vivant"]),
  renvois_7j: z.record(z.string(), z.number().int().nonnegative()),
  erreurs_7j: z.array(z.object({ crochet: z.string(), quand: z.number().nullable(), erreur: z.string().nullable() })),
  memoire: z.object({
    state: z.number().int().nullable(),
    todo: z.number().int().nullable(),
    decisions: z.number().int().nullable(),
    faits: z.number().int().nullable(),
    faits_vides: z.number().int().nullable(),
  }),
  savoir_faire: z.number().int().nonnegative(),
  /** « aucun », la ligne de l'étape en cours, ou null si la todo n'a pas pu être lue. */
  parcours: z.string().nullable(),
  /** Dernier essai sur leurre de la version servie ; null = cette version n'a jamais été essayée. */
  leurre: HarnaisMesureLeurre.nullable(),
});
export type HarnaisMesureAgent = z.infer<typeof HarnaisMesureAgent>;

export const HarnaisMesure = z.object({
  format: z.literal(1),
  quand: z.string(),
  paquet: z.string().nullable(),
  racine: z.string(),
  pas_mesure: z.array(z.string()),
  agents: z.array(HarnaisMesureAgent),
});
export type HarnaisMesure = z.infer<typeof HarnaisMesure>;

/**
 * Ce que HUD rend pour l'onglet Santé. `etat` dit toujours pourquoi il n'y a
 * pas de mesure : une liste vide ne doit jamais pouvoir se lire « tout va bien ».
 * - ok : mesure lue ;
 * - absent : paquet harnais introuvable sur la machine ;
 * - ancien : le paquet installé ne connaît pas `mesure` (ou n'en rend pas du JSON) ;
 * - erreur : la commande existe mais a échoué, dépassé son délai ou rendu un format inconnu.
 */
export const HarnaisHealthReport = z.object({
  etat: z.enum(["ok", "absent", "ancien", "erreur"]),
  /** Version du paquet qui a été lancé (lue dans son plugin.json). */
  version: z.string().nullable(),
  /** Racine de l'atelier passée à `--racine`. */
  racine: z.string().nullable(),
  mesure: HarnaisMesure.nullable(),
  error: z.string().nullable(),
});
export type HarnaisHealthReport = z.infer<typeof HarnaisHealthReport>;

/** Une des vérifications du CTO, telle que la liste le paquet (`harnais verifie --liste --json`). */
export const Verification = z.object({
  numero: z.number().int(),
  nom: z.string().regex(/^[a-z0-9][a-z0-9-]{0,39}$/),
  libelle: z.string(),
  /** 24, 168, ou 0 = « à chaque passage » (pas de fenêtre, donc jamais « sans résultat récent »). */
  frequence_h: z.number().nonnegative(),
  livree: z.boolean(),
  duree_max_s: z.number().positive().nullable(),
});
export type Verification = z.infer<typeof Verification>;
export const ListeVerifications = z.array(Verification);

/** Un écart relevé : `destinataire` vaut « agent » quand il revient à l'agent lui-même. */
export const EcartVerification = z.object({
  agent: z.string(),
  constat: z.string(),
  geste: z.string(),
  destinataire: z.string(),
});
export type EcartVerification = z.infer<typeof EcartVerification>;

/** Le résultat d'une vérification (`<nom>.json` du dossier des vérifications). */
export const ResultatVerification = z.object({
  numero: z.number().int(),
  nom: z.string(),
  etat: z.enum(["bon", "mauvais", "pas_mesure"]),
  quand: z.string(),
  duree_s: z.number().nonnegative().nullable(),
  paquet: z.string().nullable(),
  claude_code: z.string().nullable(),
  ecarts: z.array(EcartVerification),
  pas_mesure: z.array(z.string()),
});
export type ResultatVerification = z.infer<typeof ResultatVerification>;

/** Le message qui part à l'agent pour un écart : d'où il vient, le constat, le geste proposé (montré tel quel en infobulle). */
export function texteEcart(r: Pick<ResultatVerification, "nom" | "quand">, e: EcartVerification): string {
  return `[Monitoring du harnais · vérification « ${r.nom} » du ${r.quand}]\nConstat (${e.agent}) : ${e.constat}\nGeste proposé : ${e.geste}`;
}

/** Où part un écart : la session de HUD de son destinataire, ou null si HUD n'en a aucune. */
export const CibleEcart = z.object({ nom: z.string(), sessionId: z.string().nullable(), titre: z.string().nullable() });
export type CibleEcart = z.infer<typeof CibleEcart>;

/** Un écart déjà envoyé : il ne repart pas pour le même résultat. */
export const EnvoiEcart = z.object({ a: z.string(), at: z.number() });
export type EnvoiEcart = z.infer<typeof EnvoiEcart>;

/**
 * L'onglet Monitoring. Comme pour la Santé, `etat` dit pourquoi il n'y a rien à montrer.
 * HUD ne contient aucune règle de vérification : il lit, affiche et lance, sur la liste fermée du paquet.
 */
export const MonitoringReport = z.object({
  etat: z.enum(["ok", "absent", "ancien", "erreur"]),
  version: z.string().nullable(),
  error: z.string().nullable(),
  liste: z.array(Verification),
  /** Par nom : le dernier résultat ; absent = jamais lancée. */
  resultats: z.record(z.string(), ResultatVerification),
  /** Par nom : le fichier de résultat existe mais ne se lit pas. */
  illisibles: z.record(z.string(), z.string()),
  /** Par nom : l'heure de lancement des vérifications en cours. */
  enCours: z.record(z.string(), z.number()),
  /** Par nom puis rang d'écart : sa cible. */
  cibles: z.record(z.string(), z.array(CibleEcart)),
  /** Par nom puis rang d'écart (du résultat affiché) : l'envoi déjà fait. */
  envois: z.record(z.string(), z.record(z.string(), EnvoiEcart)),
});
export type MonitoringReport = z.infer<typeof MonitoringReport>;
/** `harnais sauvegarde inventaire --json`, format 1 : ce que la sauvegarde de l'atelier emporterait, à blanc. */
export const SauvegardeFichier = z.object({ chemin: z.string(), octets: z.number() });
export const SauvegardeExclu = z.object({ chemin: z.string(), raison: z.string() });
export const SauvegardeUnite = z.object({
  nom: z.string(),
  /** Depuis le paquet 1.2.0 : la clé à passer au choix (chemin relatif à l'atelier, ou `compte`). */
  cle: z.string().optional(),
  sorte: z.enum(["agent", "equipe", "compte"]),
  dossier: z.string(),
  fichiers: z.array(SauvegardeFichier),
  exclus: z.array(SauvegardeExclu),
  octets: z.number(),
  paquets: z.array(z.object({ nom: z.string(), version: z.string().nullable(), portee: z.string().nullable() })).optional(),
  /** Paquet 1.3.0 : agent que ce poste n'envoie jamais (réglage local) — montré, jamais coché. */
  exclu_poste: z.boolean().optional(),
});
export type SauvegardeUnite = z.infer<typeof SauvegardeUnite>;
export const SauvegardeInventaire = z.object({
  format: z.literal(1),
  quand: z.string(),
  racine: z.string(),
  maison: z.string(),
  unites: z.array(SauvegardeUnite),
  total: z.object({ unites: z.number(), fichiers: z.number(), octets: z.number(), exclus: z.number() }),
  jamais: z.array(z.string()),
});
export type SauvegardeInventaire = z.infer<typeof SauvegardeInventaire>;
/** Même forme que la santé : jamais un inventaire vide sans dire pourquoi. */
export const SauvegardeReport = z.object({
  etat: z.enum(["ok", "absent", "ancien", "erreur"]),
  version: z.string().nullable(),
  racine: z.string().nullable(),
  inventaire: SauvegardeInventaire.nullable(),
  error: z.string().nullable(),
  /** Quand il a été lu : le service rend d'abord le dernier gardé. */
  lu: z.number().optional(),
});
export type SauvegardeReport = z.infer<typeof SauvegardeReport>;

/** `harnais sauvegarde preparer --json` (paquet 1.2.0) : les agents choisis recopiés dans le dépôt local. */
export const SauvegardeEcarte = z.object({ chemin: z.string(), motif: z.string() });
export const SauvegardePreparation = z.object({
  format: z.literal(1),
  depot: z.string(),
  go: z.boolean(),
  rien_coche: z.boolean(),
  inconnus: z.array(z.string()),
  /** Paquet 1.3.0 : cochés que le poste exclut, jamais préparés. */
  exclus_poste: z.array(z.string()).default([]),
  commit: z.string().nullable(),
  /** null à blanc : on ne le sait qu'en écrivant. */
  rien_de_neuf: z.boolean().nullable(),
  /** Paquet 1.3.0 : touches du scan avant commit (secret, mentions du poste) ; une seule, et rien n'est commité. */
  bloque: z.array(z.object({ chemin: z.string(), liste: z.string() })).default([]),
  /** Paquet 1.3.0 : l'empreinte de ce qui partirait, à montrer puis à rendre à l'envoi (`--vu`). */
  arbre: z.string().nullable().default(null),
  /** Paquet 1.3.0 : tout ce que contient le dépôt local, donc tout ce qui partirait. */
  contenu: z.array(z.string()).default([]),
  unites: z.array(z.object({
    cle: z.string(),
    nom: z.string(),
    sorte: z.string(),
    retenus: z.array(z.string()),
    ecartes: z.array(SauvegardeEcarte),
    retires: z.array(z.string()),
  })),
});
export type SauvegardePreparation = z.infer<typeof SauvegardePreparation>;
/** `harnais sauvegarde envoyer --json` (paquet 1.3.0), lancé par l'app de bureau seulement : jamais forcé, un distant public refusé. */
export const SauvegardeEnvoi = z.object({
  format: z.literal(1),
  depot: z.string(),
  etat: z.enum(["ok", "rien", "a_voir", "en_retard", "refuse"]),
  commit: z.string().nullable(),
  arbre: z.string().nullable().default(null),
  raison: z.string().nullable(),
  prive: z.boolean().nullable(),
  premier: z.boolean().nullable().default(null),
});
export type SauvegardeEnvoi = z.infer<typeof SauvegardeEnvoi>;
/** Une ligne du journal local des envois, tenu par le paquet dans le dossier git du dépôt local. */
export const SauvegardeJournal = z.object({
  quand: z.string(),
  url: z.string(),
  etat: z.enum(["ok", "rien", "a_voir", "en_retard", "refuse"]),
  raison: z.string().nullable(),
  commit: z.string().nullable(),
  arbre: z.string().nullable(),
  premier: z.boolean().nullable(),
  fichiers: z.array(z.string()).nullable(),
});
export type SauvegardeJournal = z.infer<typeof SauvegardeJournal>;
/** Le paquet (1.3.2) refuse de préparer : le dernier envoi est resté sans réponse, il faut d'abord relire GitHub. */
export const TETE_REQUISE = "tete_distante_requise";
/** La raison d'un envoi dans les mots de l'humain : pour le paquet, le dépôt d'en face est « le distant » ; ici, c'est toujours GitHub. */
export const raisonDite = (raison: string): string =>
  raison
    .replace(/(?<!\p{L})du (?:dépôt )?distant(?!\p{L})/gu, "de GitHub")
    .replace(/(?<!\p{L})le (?:dépôt )?distant(?!\p{L})/giu, "GitHub")
    .replace(/^distant (?=injoignable)/, "GitHub est ");
/** Le résultat d'une préparation (à blanc ou écrite) : jamais vide sans dire pourquoi. */
export const SauvegardeResultat = z.object({
  ok: z.boolean(),
  quand: z.string(),
  preparation: SauvegardePreparation.nullable(),
  error: z.string().nullable(),
  /** `TETE_REQUISE` : seule la fenêtre, qui aura un accès, peut relire GitHub. */
  code: z.string().optional(),
});
export type SauvegardeResultat = z.infer<typeof SauvegardeResultat>;
export const SauvegardeRelie = z.object({
  app: z.object({ slug: z.string(), owner: z.string() }),
  depot: z.object({ id: z.number(), full_name: z.string() }).nullable(),
});
export type SauvegardeRelie = z.infer<typeof SauvegardeRelie>;
export const SauvegardeGeste = z.object({
  quand: z.string(),
  etat: z.enum(["en-cours", "ok", "rien", "en_retard", "refuse", "erreur", "abandonne"]),
  raison: z.string().nullable(),
  depot: z.string().nullable(),
  /** Un accès GitHub a-t-il été ouvert ? */
  jeton: z.boolean(),
  /** Cet accès est-il éteint ? `null` : pas encore ; `false` : GitHub ne l'a pas confirmé. */
  revoque: z.boolean().nullable(),
});
export type SauvegardeGeste = z.infer<typeof SauvegardeGeste>;
export const SauvegardeEtat = z.object({
  /** Le dépôt local de sauvegarde (dans le dossier de HUD). */
  depot: z.string(),
  /** Les clés cochées : rien par défaut, jamais un agent coché d'office. */
  choix: z.array(z.string()),
  /** La dernière préparation écrite (`go`). */
  preparation: SauvegardeResultat.nullable(),
  /** La dernière tentative d'envoi, lue dans le journal du paquet (l'envoi part de sa propre fenêtre, pas du service). */
  envoi: SauvegardeJournal.nullable(),
  /** L'app et le dépôt GitHub reliés ; `null` : jamais relié. La clé de l'app reste sur le poste, jamais ici. */
  relie: SauvegardeRelie.nullable().default(null),
  /** Le dernier geste dans la fenêtre d'envoi, abouti ou non. */
  geste: SauvegardeGeste.nullable().default(null),
  /** La fenêtre d'envoi, sur le poste de HUD. */
  fenetre: z.enum(["ouverte", "fermee", "impossible"]).default("impossible"),
});
export type SauvegardeEtat = z.infer<typeof SauvegardeEtat>;
export const SauvegardePreparerRequest = z.object({ go: z.boolean() });
export const SauvegardeChoixRequest = z.object({ choix: z.array(z.string().min(1).max(300)).max(500) });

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
  /** Paquet présent, mais il n'a pas pu monter la mémoire : sa raison. */
  harnaisRaison: z.string().nullable().optional(),
  createdAgents: z.array(z.object({ name: z.string(), cwd: z.string(), role: z.string().nullable() })).default([]),
  /** Ce qui manque au profil de l'agent créé ; `null` : rien. */
  profilManque: z.string().nullable().optional(),
  /** Les agents créés dont les gardes du harnais ne sont pas actives, et pourquoi ; `null` : toutes le sont. */
  gardesManquent: z.string().nullable().optional(),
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
  /**
   * `clientId` : l'identifiant de cet envoi ; le service en accuse réception (`ack`) et ignore un renvoi.
   * `now` : comme l'éclair de la file, interrompt le tour en cours et part avant les autres.
   */
  z.object({ type: z.literal("prompt"), sessionId: z.string(), text: z.string().max(400_000), images: z.array(ImageInput).max(6).default([]), clientId: z.string().min(8).max(64).optional(), now: z.boolean().optional() }),
  z.object({ type: z.literal("unqueue"), sessionId: z.string(), queueId: z.string() }),
  z.object({
    type: z.literal("queue_edit"),
    sessionId: z.string(),
    queueId: z.string(),
    text: z.string().max(400_000),
    /** Les images déjà jointes qu'on garde, dans l'ordre ; absent : toutes gardées. */
    keep: z.array(z.string().max(40)).max(6).optional(),
    /** Les images ajoutées pendant la modification. */
    images: z.array(ImageInput).max(6).default([]),
    /** Les pièces déjà jointes qu'on retire (les apps iPhone et iPad le disent ainsi). */
    drop: z.array(z.string()).max(6).default([]),
  }),
  z.object({ type: z.literal("queue_move"), sessionId: z.string(), queueId: z.string(), toIndex: z.number().int().min(0).max(19) }),
  z.object({ type: z.literal("queue_send_now"), sessionId: z.string(), queueId: z.string() }),
  z.object({ type: z.literal("queue_pause"), sessionId: z.string(), paused: z.boolean() }),
  /** La case d'un message en attente : cochée, il part avec les autres cochés ; décochée, il part seul. */
  z.object({ type: z.literal("queue_together"), sessionId: z.string(), queueId: z.string(), ensemble: z.boolean() }),
  z.object({ type: z.literal("queue_clear"), sessionId: z.string() }),
  z.object({ type: z.literal("permission"), sessionId: z.string(), requestId: z.string(), optionId: z.string() }),
  z.object({ type: z.literal("answer"), sessionId: z.string(), requestId: z.string(), answers: z.array(AnswerInput).max(12) }),
  z.object({ type: z.literal("dismiss"), sessionId: z.string(), requestId: z.string() }),
  /** Interrompt le tour. `force` : l'agent n'a pas obéi à une première demande, il se ferme et reprend au message suivant. */
  z.object({ type: z.literal("cancel"), sessionId: z.string(), force: z.literal(true).optional() }),
  /** Arrête un sous-agent ou une commande en arrière-plan, et lui seul. */
  z.object({ type: z.literal("cancel_subagent"), sessionId: z.string(), id: z.string().max(200) }),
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
  /** `requestId` : la réponse à cette question a été refusée ; sa carte revient avec ce motif. */
  z.object({ type: z.literal("error"), message: z.string(), sessionId: z.string().optional(), clientId: z.string().optional(), requestId: z.string().optional() }),
  /** Le service a reçu l'envoi `clientId` : l'écran n'a plus à le renvoyer. */
  z.object({ type: z.literal("ack"), sessionId: z.string(), clientId: z.string() }),
  z.object({ type: z.literal("pong") }),
  /**
   * Le service s'arrête exprès, pour se mettre à jour : l'écran ne doit pas le prendre pour une panne. `relais` : c'est
   * le service qui relaie ce fil vers un autre poste qui s'arrête, pas ce poste.
   */
  z.object({ type: z.literal("arret"), motif: z.literal("maj"), relais: z.boolean().optional() }),
  /** La consommation du compte actif d'un service vient d'être relevée. */
  z.object({ type: z.literal("usage"), provider: ProviderId, usage: Usage }),
  /** Celle d'un autre compte : à part, un écran d'avant la prendrait pour celle du compte actif. */
  z.object({ type: z.literal("usage_compte"), provider: ProviderId, usage: Usage }),
  z.object({ type: z.literal("alerte_conso"), alerte: AlerteConso }),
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

/**
 * Ce qui se change sur un poste distant enregistré : son accès (jeton, accès protégé) et son passage par le réseau privé.
 * Jamais son adresse : le jeton gardé partirait vers une autre machine. Un champ d'accès vide ne change rien.
 */
/** Le compte Claude d'un seul agent ; `null` : il suit le compte choisi. */
export const CompteAgent = z.strictObject({ compte: z.string().nullable() });
/** Qui suit un compte qu'on choisit : tous les agents, ou seulement les nouveaux. */
export const SuiteCompte = z.enum(["tous", "nouveaux"]);
export type SuiteCompte = z.infer<typeof SuiteCompte>;

export const ChangerPoste = z
  .strictObject({ name: z.string().trim().min(1).max(60).optional(), token: z.string().optional(), cfClientId: z.string().optional(), cfClientSecret: z.string().optional(), reseauPrive: z.boolean().optional() })
  .refine((c) => c.name !== undefined || c.reseauPrive !== undefined || Boolean(c.token?.trim() || c.cfClientId?.trim() || c.cfClientSecret?.trim()));
