// L'état de l'écran et son lien au service : une seule source pour tous les composants.
// Le fil se rebranche seul après une coupure et redemande la suite par numéro.
import { hold, load, save, type Envoi } from "./outbox.ts";
import { create } from "zustand";
import { pick, type How, type Pick as Choisies } from "./selection.ts";
import type { FileView } from "./files.ts";
import { modeKey, neighbor, rememberMode } from "./comfort.ts";
import { isLogo, LOGO_DEFAUT, type Logo } from "./logo.ts";
import { groupSessions, RANGEMENT, readRangement, type Rangement } from "./groups.ts";
import { dropPane, openBeside, selectPane, subscriptions, watched } from "./panes.ts";
import { clearNotifications, disablePush, enablePush, environment, pushObstacle, pushState, type PushState } from "./push.ts";
import { see, type Seen } from "./seen.ts";
import { commandKeys } from "./term.ts";
import { emptyTimeline, reduce, reduceAll, type Timeline } from "./timeline.ts";
import type {
  TermInfo,
  AccountState,
  AgentMemoryResponse,
  AgentPrefs,
  ContextBreakdown,
  ContextPolicy,
  ContextPolicyState,
  CreateAgentRequest,
  CreateAgentResult,
  ExtrasInfo,
  HarnaisAgentStatus,
  HarnaisOverview,
  HarnaisRepetitionsReport,
  HarnaisToolRunRequest,
  HarnaisToolRunResult,
  ImportReport,
  UpdateAgentToolsRequest,
  UpdateAgentToolsResult,
  RemoteState,
  Section,
  QuestionAnswer,
  ClientMessage,
  GitState,
  ImageInput,
  PageEntry,
  Project,
  ProviderId,
  ProviderInfo,
  ServerMessage,
  SearchHit,
  SessionSummary,
  MultiUsage,
  Usage,
} from "../../../../packages/protocol/src/index.ts";

export type Theme = "auto" | "light" | "dark";

/** Ce qu'une reprise de l'app Claude (+ CLI/tmux) trouverait, avant de rien changer. */
export type ImportPreview = { sections: string[]; sessions: number; linked: number; cliSessions?: number };

/** Une conversation Antigravity détectée sur la machine du service, prête à importer. */
export type AntigravityImportMatch = {
  id: string;
  title: string;
  provider: ProviderId;
  alreadyLinked?: boolean;
};

export type AntigravityImportItem = {
  id: string;
  title: string;
  preview: string;
  cwd: string;
  updatedAt: number;
  stepCount: number;
  source: "app" | "cli";
  imported: boolean;
  linkedTo?: { id: string; title: string; provider: ProviderId } | null;
  matches?: AntigravityImportMatch[];
};

export type RemoteHostPublic = {
  id: string;
  name: string;
  url: string;
  hasCfAccess?: boolean;
  createdAt: number;
};

export type AccountProfileItem = {
  id: string;
  provider: ProviderId;
  label: string;
  configDir: string | null;
  agyAccount: string | null;
  createdAt: number;
};

export type AccountProfilesView = {
  active: Record<ProviderId, string>;
  profiles: AccountProfileItem[];
  usages: Record<string, Usage>;
};

export type GitRepoEntry = {
  name: string;
  path: string;
  branch: string | null;
  dirty: number;
  forge: "github" | "gitlab" | "gerrit" | "bitbucket" | "azure" | "other" | "local";
  remotes: { name: string; url: string; host: string | null; forge: string }[];
  agents: { id: string; title: string; provider: ProviderId; status: SessionSummary["status"]; archived: boolean }[];
};

/** Une entrée Artificial Analysis : un modèle à un niveau d'effort (voir benchmarks.ts du service). */
export type BenchmarkEntry = {
  id: string;
  provider: ProviderId;
  creator: string;
  model: string;
  effort: string | null;
  releaseDate: string | null;
  aaIndex: number | null;
  costPerTaskUsd: number | null;
  priceInPerM: number | null;
  priceOutPerM: number | null;
  speedTps: number | null;
  ttftS: number | null;
};

export type BenchmarksPayload = {
  schemaVersion: number;
  indexVersion: string | null;
  updatedAt: number | null;
  source: "aa" | "none";
  note: string | null;
  keyConfigured: boolean;
  entries: BenchmarkEntry[];
};

/** Les trois onglets, comme ceux de l'app Claude : le code, les conversations, les pages. */
export type Tab = "code" | "chat" | "pages";

type State = {
  /** La consommation du forfait Claude ; `null` tant qu'aucun relevé n'est revenu. */
  usage: Usage | null;
  /** La consommation par fournisseur (Claude, Antigravity…). */
  usages: Partial<Record<ProviderId, Usage>>;
  /** Relève la consommation ; `fresh` refait le relevé au lieu de prendre le dernier. */
  loadUsage: (fresh?: boolean) => Promise<void>;
  /** Bascule une session sur un autre agent (Claude ↔ Antigravity) en gardant le même fil. */
  switchProvider: (id: string, provider: ProviderId, force?: boolean) => Promise<string | null>;
  resumeQuotaStopped: (ids?: string[]) => Promise<{ resumed: string[]; skipped: string[] } | null>;
  /** Analyse détaillée (Claude) ou synthèse (Antigravity) de la fenêtre de contexte d'une session. */
  loadContext: (id: string, fresh?: boolean) => Promise<ContextBreakdown | null>;
  /** Compacte la session via `/compact` (Claude et Antigravity) ; rend l'erreur éventuelle. */
  compactSession: (id: string) => Promise<string | null>;
  /** Politique de plafonds de contexte et d'auto-compactage par profil et par agent. */
  contextPolicy: ContextPolicyState | null;
  loadContextPolicy: () => Promise<void>;
  saveContextPolicy: (policy: ContextPolicy) => Promise<string | null>;
  /** Préférences comportementales d'agents (Claude + Antigravity). */
  agentPrefs: AgentPrefs;
  saveAgentPrefs: (patch: Partial<AgentPrefs>) => Promise<string | null>;
  /** Vue Harnais & Atelier (outils, compétences, profils, versions du parc). */
  harnais: HarnaisOverview | null;
  loadHarnais: () => Promise<HarnaisOverview | null>;
  loadHarnaisAgent: (cwd: string) => Promise<HarnaisAgentStatus | null>;
  loadRepetitions: (opts?: { cwd?: string; days?: number }) => Promise<HarnaisRepetitionsReport | null>;
  runHarnaisTool: (req: HarnaisToolRunRequest) => Promise<HarnaisToolRunResult>;
  updateAgentTools: (req: UpdateAgentToolsRequest) => Promise<UpdateAgentToolsResult>;
  readHarnaisDoc: (path: string) => Promise<{ ok: boolean; path: string; content: string; truncated: boolean; error?: string }>;
  loadAgentMemory: (cwd: string) => Promise<AgentMemoryResponse>;
  createAgent: (req: CreateAgentRequest) => Promise<CreateAgentResult>;
  openAgentSession: (cwd: string, provider: ProviderId, title?: string) => Promise<string | null>;
  /** Ouvre toutes les sessions d'une équipe (parent QA en tête, membres rattachés dessous en famille Git). */
  openTeamSessions: (members: { cwd: string; title: string; isParent?: boolean }[], provider: ProviderId) => Promise<string | null>;
  /** La feuille ouverte par-dessus l'écran : consommation, réglages, import, atelier, mémoire d'agents, comparateur ou création d'agent. */
  sheet: null | "usage" | "settings" | "settings_remote" | "import" | "atelier" | "agents_memory" | "benchmarks" | "create_agent";
  /** Les sections de la liste, dans leur ordre. */
  sections: Section[];
  /** Créer, modifier ou supprimer une section ; rend l'erreur à montrer. */
  section: (action: "create" | "update" | "delete", id?: string, body?: { name?: string; position?: number; collapsed?: boolean }) => Promise<string | null>;
  toggleSection: (id: string) => void;
  /** Ranger une session : sa section, sa session mère ; rend l'erreur à montrer. */
  place: (id: string, patch: { sectionId?: string | null; parentId?: string | null }) => Promise<string | null>;
  /** Reprendre le rangement de l'app Claude ; `look` : seulement dire ce qu'on trouverait. */
  importClaudeApp: (look: boolean, includeCli?: boolean) => Promise<{ ok: true; result: ImportReport | ImportPreview } | { ok: false; error: string }>;
  /** Liste les conversations Antigravity locales disponibles à l'import. */
  listAntigravityImports: () => Promise<{ ok: true; available: boolean; conversations: AntigravityImportItem[] } | { ok: false; error: string }>;
  /** Importe les conversations Antigravity choisies (`ids` omis = toutes, `mergeInto` relie à une session existante). */
  importAntigravity: (ids?: string[], mergeInto?: Record<string, string>) => Promise<{ ok: true; result: ImportReport } | { ok: false; error: string }>;
  /** Les comptes des agents sur la machine du service ; `null` tant qu'on ne les a pas lus. */
  accounts: AccountState[] | null;
  loadAccounts: (fresh?: boolean) => Promise<void>;
  /** Connecter, transmettre le code, abandonner ou déconnecter un agent ; rend l'erreur à montrer. */
  account: (p: ProviderId, action: "login" | "code" | "cancel" | "logout", code?: string) => Promise<string | null>;
  tab: Tab;
  /** L'écran de départ ouvre une conversation (sinon une session de code). */
  draftChat: boolean;
  /** Démarre une nouvelle session de code, ou une nouvelle conversation. */
  start: (chat: boolean) => void;
  /** Les pages écrites par les agents ; `null` tant qu'on ne les a pas demandées. */
  pages: PageEntry[] | null;
  loadPages: () => Promise<void>;
  /** Ouvre une page : sa session, et la page à côté du fil (en plein écran au téléphone). */
  openPage: (sessionId: string, path: string) => void;
  authed: boolean | null; // null : on ne sait pas encore
  connected: boolean;
  /** Écrits et pas encore accusés par le service : ils partent dès que la liaison est là. */
  envois: Envoi[];
  providers: ProviderInfo[];
  projects: Project[];
  sessions: Record<string, SessionSummary>;
  timelines: Record<string, Timeline>;
  /** Sessions en cours de chargement d'historique (poursuit en arrière-plan même si l'on change d'écran). */
  loading: Record<string, boolean>;
  activeId: string | null;
  /** La session suivie à côté de la principale, sur un écran large. */
  splitId: string | null;
  /** Le dernier événement vu de chaque fil : ce qui allume le point bleu « pas lu ». */
  seen: Seen;
  /** Ouvre une session à côté de la principale. */
  beside: (id: string) => void;
  /** Referme la vue d'à côté. */
  unsplit: () => void;
  draftProvider: ProviderId;
  draftCwd: string | null;
  /** Le dernier mode choisi, par fournisseur et par dossier : la session suivante au même endroit le reprend. */
  modes: Record<string, string>;
  /** Oublie le mode retenu pour ce fournisseur dans ce dossier. */
  forgetMode: (provider: ProviderId, cwd: string) => void;
  /** Donne un nom à une session. */
  rename: (id: string, title: string) => Promise<void>;
  /** Range une session aux archives, ou l'en ressort. */
  archive: (id: string, on: boolean) => Promise<void>;
  /** Garde une session en tête de la liste, ou l'y retire. */
  pin: (id: string, on: boolean) => Promise<void>;
  /** Cherche dans ce qui s'est dit, toutes sessions confondues. */
  search: (query: string) => Promise<SearchHit[]>;
  /** Passe à la session d'avant ou d'après dans la barre latérale. */
  step: (delta: 1 | -1) => void;
  /** La prochaine session travaillera dans une copie isolée du dépôt, sur sa branche. */
  draftIsolate: boolean;
  /** Valide ce que l'agent a modifié dans la copie isolée de la session. */
  commit: (id: string, message: string) => Promise<boolean>;
  /** Pousse la branche de la copie isolée ; rend la page où ouvrir la demande de fusion, si on la connaît. */
  publish: (id: string) => Promise<{ remote: string; url: string | null } | null>;
  /** Le nom de la machine où tournent les agents, dit par le service. */
  machine: string | null;
  /** Le panneau de droite : les détails de la session, ses modifications, ou un de ses fichiers. */
  panel: Panel;
  /** La question ouverte choisie dans le panneau « Questions en attente » : la carte la montre au lieu de la première. */
  askFocus: string | null;
  /** Les questions dont la réponse est partie : leur carte s'efface sans attendre le Mac. */
  sentAsks: string[];
  /** Les sessions choisies ensemble dans la liste (Ctrl, Maj) : un réglage vaut pour toutes. */
  picked: Choisies;
  /** Ajoute ou étend la sélection ; `order` : les lignes dans l'ordre de la liste. */
  pickRow: (id: string, h: How, order: string[]) => void;
  /** Vide la sélection. */
  clearPick: () => void;
  /** Les notifications poussées sur cet appareil ; `null` tant qu'on n'a pas regardé. */
  push: PushState | null;
  /** Abonne ou désabonne cet appareil, et dit pourquoi quand ce n'est pas possible. */
  togglePush: () => Promise<void>;
  /** Le fichier montré dans le panneau latéral hérité (ou onglet actif au centre). */
  viewing: string | null;
  /** Onglets de fichiers ouverts dans la zone centrale (façon VS Code). */
  openFiles: string[];
  activeFile: string | null;
  centerLayout: CenterLayout;
  setCenterLayout: (l: CenterLayout) => void;
  /** Ouvre un fichier dans la zone centrale (garde le panneau droit intact). */
  openFile: (path: string) => void;
  closeFile: (path: string) => void;
  closeAllFiles: () => void;
  /** Liste l'arborescence (ou cherche un fichier) dans le dossier d'une session. */
  tree: (id: string, opts?: { path?: string; q?: string }) => Promise<{ name: string; path: string; kind: "dir" | "file"; dimmed?: boolean }[]>;
  /** La fiche d'un fichier de la session, ou pourquoi il ne se montre pas. */
  file: (id: string, path: string) => Promise<{ view: FileView } | { error: string }>;
  revealFile: (id: string, path: string) => Promise<void>;
  /** Ouvre le fichier dans VS Code, sur le poste du service. */
  openInEditor: (id: string, path: string) => Promise<void>;
  /** Un fichier à joindre comme contexte à la saisie de sa session (« @chemin ») ; `n` change à chaque demande. */
  joindre: { sessionId: string; path: string; n: number } | null;
  /** Ce que la visionneuse demande à l'arborescence : montrer un fichier, ou tout replier ; `n` change à chaque demande. */
  arbo: { path?: string; replier?: boolean; n: number } | null;
  /** Les groupes repliés de la barre latérale. */
  collapsed: string[];
  toggleGroup: (name: string) => void;
  /** Le rangement de la liste (grouper, trier, afficher), gardé sur l'appareil. */
  rangement: Rangement;
  setRangement: (patch: Partial<Rangement> | null) => void;
  /** Ouvre ou ferme les détails de la session, et s'en souvient. */
  toggleRail: () => void;
  /** Les terminaux ouverts, par session, et celui qu'on regarde dans chacune. */
  terminals: Record<string, TermInfo[]>;
  /** Le shell que lance un terminal de cette session : « Lancer » ne vaut que pour les commandes écrites pour lui. */
  termShell: Record<string, TermInfo["shell"]>;
  termActive: Record<string, string>;
  loadTerminals: (sessionId: string) => Promise<void>;
  /** Ouvre un terminal de plus dans le dossier de la session, et le montre. */
  openTerminal: (sessionId: string) => Promise<TermInfo | null>;
  closeTerminal: (termId: string) => Promise<void>;
  pickTerminal: (sessionId: string, termId: string) => void;
  /** Ouvre ou ferme le panneau du terminal ; il s'ouvre sur un terminal, créé s'il n'y en a pas. */
  toggleTerminal: () => void;
  /** Lance une commande proposée au fil dans le terminal de la session (ouvert s'il le faut). */
  runCommand: (sessionId: string, command: string) => Promise<void>;
  sidebar: boolean;
  theme: Theme;
  compact: boolean;
  ctrlEnter: boolean;
  logo: Logo;
  notice: string | null;
  boot: () => Promise<void>;
  login: (token: string) => Promise<boolean>;
  logout: () => Promise<void>;
  select: (id: string | null) => void;
  /** Envoie un message, avec ses images ; pendant un tour, il attend la fin du tour. */
  /** `true` quand le message est confié au service ; `false` s'il n'est pas parti (la raison s'affiche). */
  send: (text: string, images?: ImageInput[], now?: boolean) => Promise<boolean>;
  /** Retire un message en attente. */
  unqueue: (queueId: string) => void;
  /** Modifie le texte d'un message en attente. */
  editQueued: (queueId: string, text: string, images?: ImageInput[], drop?: string[]) => boolean;
  /** Déplace un message dans la file d'attente. */
  moveQueued: (queueId: string, toIndex: number) => void;
  /** Passe un message en tête de file et l'envoie immédiatement (interrompt le tour en cours si besoin). */
  sendQueuedNow: (queueId: string) => void;
  /** Met en pause ou reprend l'envoi automatique de la file d'attente. */
  pauseQueue: (paused: boolean) => void;
  /** Vide toute la file d'attente de la session. */
  clearQueue: () => void;
  /** Les fichiers d'un dossier qui répondent à une recherche, pour les citer. */
  files: (cwd: string, query: string) => Promise<string[]>;
  /** Les sous-dossiers d'un projet, pour « Ajouter un dossier » dans le menu `+`. */
  dirs: (cwd: string, query: string) => Promise<string[]>;
  /** Les connecteurs MCP et plug-ins installés (métadonnées seules, zéro secret). */
  loadExtras: (cwd?: string | null) => Promise<ExtrasInfo>;
  /** Active ou désactive un plug-in Claude ou Antigravity. */
  togglePlugin: (provider: ProviderId, id: string, enabled: boolean, cwd?: string | null) => Promise<{ ok: true; extras: ExtrasInfo } | { ok: false; error: string }>;
  /** Lit l'état du contrôle à distance (HUD réseau, Antigravity Remote Control, Claude). */
  loadRemote: () => Promise<RemoteState | null>;
  /** Démarre, arrête ou appaire le Remote Control Antigravity. */
  remoteAntigravity: (action: "start" | "stop" | "pair", opts?: { name?: string; sessionOnly?: boolean }) => Promise<{ ok: true; state: RemoteState; output: string } | { ok: false; error: string }>;
  /** Active ou coupe `remoteControlAtStartup` sur Claude. */
  remoteClaude: (autoEnable: boolean) => Promise<{ ok: true; state: RemoteState } | { ok: false; error: string }>;
  /** Gestion multi-comptes (Claude + Antigravity) et consommation par compte (local et Remote Control). */
  accountProfiles: AccountProfilesView | null;
  loadAccountProfiles: () => Promise<void>;
  addAccountProfile: (input: { provider: ProviderId; label: string; agyAccount?: string }) => Promise<{ ok: true; id: string } | { ok: false; error: string }>;
  activateAccountProfile: (id: string) => Promise<string | null>;
  probeAccountProfileUsage: (id: string) => Promise<Usage | null>;
  removeAccountProfile: (id: string) => Promise<string | null>;
  /** L'état de connexion de chaque compte ajouté, actif ou non, par id de compte. */
  profileAccounts: Record<string, AccountState>;
  loadProfileAccount: (id: string, fresh?: boolean) => Promise<void>;
  /** Connecte un compte précis sans le rendre actif. */
  profileAccount: (id: string, action: "login" | "code" | "cancel", code?: string) => Promise<string | null>;
  /** Inventorie tous les dépôts Git (GitHub, GitLab, Gerrit…) et les agents HUD qui les utilisent. */
  loadGitRepos: () => Promise<GitRepoEntry[]>;
  /** Benchmark & comparateur modèles Claude vs Gemini (avec actualisation live). */
  loadBenchmarks: () => Promise<BenchmarksPayload | null>;
  refreshBenchmarks: () => Promise<BenchmarksPayload | null>;
  /** Enregistre la clé Artificial Analysis côté service (jamais relue par l'écran) et relève aussitôt. */
  saveBenchmarkKey: (key: string) => Promise<{ ok: true; data: BenchmarksPayload } | { ok: false; error: string }>;
  /** Postes HUD distants (ex. Poste distant) accessibles en Remote Control complet depuis ce HUD. */
  remoteHosts: RemoteHostPublic[];
  activeHostId: string | null;
  loadRemoteHosts: () => Promise<void>;
  addRemoteHost: (input: { name: string; url: string; token: string; cfClientId?: string; cfClientSecret?: string }) => Promise<{ ok: true; host: RemoteHostPublic } | { ok: false; error: string }>;
  removeRemoteHost: (id: string) => Promise<void>;
  testRemoteHost: (id: string) => Promise<{ ok: boolean; machine?: string; sessionsCount?: number; error?: string }>;
  switchHost: (id: string | null) => Promise<void>;
  answer: (requestId: string, optionId: string) => void;
  /** Répond à une question de l'agent ; `null` l'écarte. */
  /** `true` quand la réponse est confiée au service. */
  reply: (requestId: string, answers: QuestionAnswer[] | null) => boolean;
  cancel: () => void;
  setMode: (mode: string) => void;
  setModel: (model: string) => void;
  /** Change un réglage de la session : l'effort de réflexion, le mode rapide… */
  setOption: (option: string, value: string) => void;
  remove: (id: string) => Promise<void>;
  git: (id: string) => Promise<GitState | null>;
  set: (patch: Partial<Pick<State, "draftProvider" | "draftCwd" | "draftIsolate" | "panel" | "askFocus" | "joindre" | "arbo" | "sidebar" | "theme" | "compact" | "ctrlEnter" | "logo" | "notice" | "tab" | "sheet">>) => void;
};

export type Panel = null | "rail" | "files" | "diff" | "file" | "terminal";
export type CenterLayout = "split_top" | "split_bottom" | "full";
const LAYOUT_KEY = "hud.centerLayout";
function readCenterLayout(): CenterLayout {
  try {
    const v = localStorage.getItem(LAYOUT_KEY);
    if (v === "split_top" || v === "split_bottom" || v === "full") return v;
  } catch {
    /* ignore */
  }
  return "split_top";
}

/** Sur un écran large, les détails de la session restent ouverts tant qu'on ne les a pas fermés. */
export const railByDefault = (): Panel => (typeof window !== "undefined" && window.innerWidth >= 1200 && pref<boolean>("rail", true) ? "rail" : null);

const pref = <T>(key: string, fallback: T): T => {
  try {
    const v = localStorage.getItem("cockpit." + key);
    return v === null ? fallback : (JSON.parse(v) as T);
  } catch {
    return fallback;
  }
};
const keep = (key: string, value: unknown) => {
  try {
    localStorage.setItem("cockpit." + key, JSON.stringify(value));
  } catch {
    /* navigation privée : la préférence vaut pour la visite */
  }
};

const LOCAL_ONLY_API = /^\/api\/(hosts(?:\/|$)|login$|logout$|push(?:\/|$)|health$)/;

/** Réécrit une URL `/api/...` ou `/preview/...` vers le proxy du poste distant actif (Remote Control). */
export function remoteUrl(path: string): string {
  const hostId = useStore.getState().activeHostId;
  if (!hostId) return path;
  if (path.startsWith("/api/") && !LOCAL_ONLY_API.test(path)) return `/api/host/${encodeURIComponent(hostId)}/${path.slice(5)}`;
  if (path.startsWith("/preview/")) return `/host-preview/${encodeURIComponent(hostId)}/${path.slice(9)}`;
  return path;
}

async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const hostId = useStore.getState().activeHostId;
  const url = remoteUrl(path);
  // Le type n'est annoncé qu'avec un corps : un JSON annoncé mais vide est refusé par le service (une suppression, par exemple).
  const r = await fetch(url, { credentials: "same-origin", ...init, headers: { ...(init?.body !== undefined ? { "content-type": "application/json" } : {}), ...(init?.headers ?? {}) } });
  if (r.status === 401 && !hostId) {
    useStore.setState({ authed: false });
    throw new Error("connexion requise");
  }
  const body = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error((body as any)?.error ?? "erreur " + r.status);
  return body as T;
}

// ── le fil ──────────────────────────────────────────────────────────────
let ws: WebSocket | null = null;
let retry = 0;
let timer: ReturnType<typeof setTimeout> | undefined;
let ping: ReturnType<typeof setInterval> | undefined;

function say(msg: ClientMessage): boolean {
  if (ws && ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(msg));
    return true;
  }
  return false;
}

// ── les envois en attente d'accusé ──
// Un message part avec un identifiant ; tant que le service ne l'a pas accusé, il est gardé ici et repart à la
// reconnexion (le service ignore un doublon). Une liaison qui semble ouverte mais n'accuse rien en 10 s est
// coupée pour se refaire (audit du CTO, 22/12 : un envoi sur une liaison morte se perdait en silence).
const disk = typeof localStorage === "undefined" ? { getItem: () => null, setItem: () => {}, removeItem: () => {} } : localStorage;
const unacked = load(disk);
/** Accusés depuis peu : le service peut encore les refuser, on les rend alors. */
const sent = new Map<string, Envoi>();
const ACK_MS = 10_000;

function newClientId(): string {
  // crypto.randomUUID n'existe qu'en contexte sûr (https, localhost) : le téléphone sur le réseau local n'en a pas.
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") return crypto.randomUUID();
  const b = new Uint8Array(16);
  crypto.getRandomValues(b);
  return [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
}

function publish(): void {
  save(unacked, disk);
  useStore.setState({ envois: [...unacked.values()] });
}

/** Le message est gardé d'abord, envoyé ensuite : sans liaison il attend, et part au retour. */
function sendTracked(msg: Envoi): void {
  hold(unacked, msg);
  publish();
  deliver(msg);
}

function deliver({ host, at, refused, ...msg }: Envoi): void {
  if (refused || host !== useStore.getState().activeHostId) return;
  if (say(msg)) watchAck(msg.clientId);
}

export function dropEnvoi(clientId: string): void {
  unacked.delete(clientId);
  publish();
}

export function retryEnvoi(clientId: string): void {
  const envoi = unacked.get(clientId);
  if (!envoi) return;
  const { refused, ...again } = envoi;
  unacked.set(clientId, again);
  publish();
  deliver(again);
}

function watchAck(clientId: string): void {
  const sock = ws;
  setTimeout(() => {
    if (unacked.has(clientId) && ws === sock && sock?.readyState === WebSocket.OPEN) sock.close(4000, "pas d'accusé");
  }, ACK_MS);
}

// ── les terminaux : leur sortie va droit à l'écran qui les montre, hors de l'état ──
type Sink = (data: string, reset: boolean) => void;
const sinks = new Map<string, Sink>();
/** Ce qu'un terminal a dit avant qu'un écran s'y branche : de quoi savoir qu'il est prêt. */
const heard = new Set<string>();

/** Branche un écran de terminal : sa sortie gardée arrive d'abord, puis la suite. Rend de quoi le débrancher. */
export function attachTerminal(termId: string, sink: Sink): () => void {
  sinks.set(termId, sink);
  say({ type: "term_attach", termId });
  return () => {
    if (sinks.get(termId) === sink) {
      sinks.delete(termId);
      say({ type: "term_detach", termId });
    }
  };
}
/** Un terminal que l'écran connaît encore, vivant : on n'écrit qu'à lui (sinon, une erreur par touche). */
const liveTerm = (termId: string): boolean => Object.values(useStore.getState().terminals).some((l) => l.some((t) => t.id === termId && t.alive));
export const termInput = (termId: string, data: string): void => {
  if (liveTerm(termId)) say({ type: "term_input", termId, data });
};
export const termResize = (termId: string, cols: number, rows: number): void => void say({ type: "term_resize", termId, cols, rows });


/** Sessions dont le rejeu initial n'est pas encore terminé : ne pas se désabonner en cours de route. */
const replaying = new Set<string>();

function subscribe(id: string): void {
  const st = useStore.getState();
  const lastSeq = st.timelines[id]?.lastSeq ?? 0;
  const s = st.sessions[id];
  const needsLoad = !s || lastSeq < s.lastSeq || (lastSeq === 0 && Boolean(s.origin));
  replaying.add(id);
  if (needsLoad && !st.loading[id]) useStore.setState({ loading: { ...st.loading, [id]: true } });
  say({ type: "subscribe", sessionId: id, lastSeq, batch: true });
}

/** Ne coupe l'abonnement qu'une fois le chargement fini : changer d'écran laisse le fil finir en arrière-plan. */
function leaveSession(id: string): void {
  if (!replaying.has(id)) say({ type: "unsubscribe", sessionId: id });
}

function connect(): void {
  if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) return;
  const proto = location.protocol === "https:" ? "wss:" : "ws:";
  const hostId = useStore.getState().activeHostId;
  const wsPath = hostId ? `/ws/host/${encodeURIComponent(hostId)}` : "/ws";
  const sock = new WebSocket(`${proto}//${location.host}${wsPath}`);
  ws = sock;
  sock.onopen = () => {
    retry = 0;
    useStore.setState({ connected: true });
    // On dit où l'on en était, pour chaque fil suivi : le service rejoue la suite.
    const st = useStore.getState();
    for (const id of watched({ active: st.activeId, split: st.splitId })) subscribe(id);
    // Les terminaux : leur liste se relit (le service a pu redémarrer et les perdre), puis
    // ceux qui sont montrés et existent encore se rebranchent ; leur sortie gardée revient en entier.
    for (const sid of Object.keys(st.terminals)) {
      void st.loadTerminals(sid).then(() => {
        const known = new Set((useStore.getState().terminals[sid] ?? []).map((t) => t.id));
        for (const termId of sinks.keys()) if (known.has(termId)) say({ type: "term_attach", termId });
      });
    }
    clearInterval(ping);
    ping = setInterval(() => say({ type: "ping" }), 25000);
    // Ce qui n'a pas été accusé repart.
    for (const m of unacked.values()) deliver(m);
  };
  sock.onmessage = (e) => onMessage(JSON.parse(String(e.data)) as ServerMessage);
  sock.onclose = () => {
    useStore.setState({ sentAsks: [] });
    if (ws !== sock) return;
    replaying.clear();
    useStore.setState({ connected: false, loading: {} });
    clearInterval(ping);
    if (useStore.getState().authed) {
      clearTimeout(timer);
      timer = setTimeout(connect, Math.min(8000, 400 * 2 ** retry++));
    }
  };
}

/** Déjà dit au service, pour ne pas le redire à chaque nouvelle. */
const told = new Map<string, number>();

/** Ce qu'on a vraiment sous les yeux est lu aussi sur les autres appareils : le service le retient. */
function tellRead(): void {
  if (typeof document === "undefined" || document.visibilityState !== "visible" || !document.hasFocus()) return;
  const st = useStore.getState();
  for (const id of [st.activeId, st.splitId]) {
    const s = id ? st.sessions[id] : undefined;
    if (!s || s.status !== "idle" || (s.readSeq ?? -1) >= s.lastSeq || told.get(s.id) === s.lastSeq) continue;
    told.set(s.id, s.lastSeq);
    void api(`/api/sessions/${s.id}`, { method: "PATCH", body: JSON.stringify({ read: true }) }).catch(() => told.delete(s.id));
  }
}
if (typeof window !== "undefined") window.addEventListener("focus", () => tellRead());

/** Ce qu'on regarde est lu, ce qu'on n'avait jamais croisé aussi ; gardé sur l'appareil. */
function look(): void {
  tellRead();
  const st = useStore.getState();
  const next = see(st.seen, Object.values(st.sessions), [st.activeId, st.splitId]);
  if (next === st.seen) return;
  useStore.setState({ seen: next });
  keep("vu", next);
}

function onMessage(m: ServerMessage): void {
  const st = useStore.getState();
  switch (m.type) {
    case "sessions":
      useStore.setState({ sessions: Object.fromEntries(m.sessions.map((s) => [s.id, s])) });
      look();
      break;
    case "sections":
      useStore.setState({ sections: m.sections });
      break;
    case "session": {
      const before = st.sessions[m.session.id];
      useStore.setState({ sessions: { ...st.sessions, [m.session.id]: m.session } });
      look();
      if (m.session.status === "waiting_permission" && before?.status !== "waiting_permission") notify(m.session, "attend ton autorisation");
      else if (m.session.status === "waiting_question" && before?.status !== "waiting_question") notify(m.session, "te pose une question");
      else if (before?.status === "running" && m.session.status === "idle") notify(m.session, "a terminé");
      break;
    }
    case "event": {
      const id = m.event.sessionId;
      const tl = st.timelines[id] ?? emptyTimeline();
      const next = reduce(tl, m.event);
      if (m.event.type === "error" && st.sentAsks.length) useStore.setState({ sentAsks: [] });
      if (next !== tl) useStore.setState({ timelines: { ...st.timelines, [id]: next } });
      break;
    }
    case "events": {
      if (!m.events.length) break;
      const id = m.sessionId;
      const tl = st.timelines[id] ?? emptyTimeline();
      const next = reduceAll(m.events, tl);
      if (next !== tl) useStore.setState({ timelines: { ...st.timelines, [id]: next } });
      // Le Mac n'a pas pu passer une réponse : sa carte revient.
      if (m.events.some((e) => e.type === "error")) useStore.setState({ sentAsks: [] });
      break;
    }
    case "error": {
      useStore.setState({ sentAsks: [] });
      const envoi = m.clientId ? (unacked.get(m.clientId) ?? sent.get(m.clientId)) : undefined;
      if (envoi) {
        unacked.set(envoi.clientId, { ...envoi, refused: m.message });
        publish();
      }
      useStore.setState({ notice: m.message });
      break;
    }
    case "ack": {
      const envoi = unacked.get(m.clientId);
      if (envoi) sent.set(m.clientId, envoi);
      dropEnvoi(m.clientId);
      break;
    }
    case "terminals":
      useStore.setState({ terminals: { ...st.terminals, [m.sessionId]: m.terminals } });
      break;
    case "term_data":
      if (m.data) heard.add(m.termId);
      sinks.get(m.termId)?.(m.data, Boolean(m.reset));
      break;
    case "replay_done": {
      replaying.delete(m.sessionId);
      if (st.loading[m.sessionId]) {
        const loading = { ...st.loading };
        delete loading[m.sessionId];
        useStore.setState({ loading });
      }
      // Si l'utilisateur a changé d'écran pendant le chargement, on libère maintenant que tout est en cache.
      if (!watched({ active: st.activeId, split: st.splitId }).includes(m.sessionId)) {
        say({ type: "unsubscribe", sessionId: m.sessionId });
      }
      break;
    }
    case "pong":
      break;
  }
}

/** Une notification du système, seulement quand l'écran n'est pas regardé. */
function notify(s: SessionSummary, what: string): void {
  if (typeof Notification === "undefined" || Notification.permission !== "granted") return;
  const st = useStore.getState();
  if (document.visibilityState === "visible" && (st.activeId === s.id || st.splitId === s.id)) return;
  try {
    const n = new Notification(s.title, { body: `${s.provider === "claude" ? "Claude" : "Antigravity"} ${what}`, tag: s.id });
    n.onclick = () => {
      window.focus();
      useStore.getState().select(s.id);
    };
  } catch {
    /* certains téléphones n'acceptent les notifications que par le service de fond */
  }
}

// Au retour de veille ou d'arrière-plan, on rebranche tout de suite au lieu d'attendre le délai.
if (typeof document !== "undefined") {
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible" && useStore.getState().authed) {
      clearTimeout(timer);
      connect();
      const id = useStore.getState().activeId;
      if (id) void clearNotifications(id);
    }
  });
  // Une notification touchée alors que l'écran était déjà ouvert : le service de fond dit quelle session ouvrir.
  const openAsked = (data: unknown) => {
    const d = data as { type?: string; sessionId?: string } | null;
    if (d?.type === "open-session" && typeof d.sessionId === "string" && useStore.getState().sessions[d.sessionId]) useStore.getState().select(d.sessionId);
  };
  navigator.serviceWorker?.addEventListener("message", (e) => openAsked(e.data));
  // L'application de bureau le dit par la fenêtre elle-même ; une page dans un cadre (autre origine) n'est pas écoutée.
  window.addEventListener("message", (e) => {
    if (e.origin === location.origin && e.source === window) openAsked(e.data);
  });
  window.addEventListener("online", () => useStore.getState().authed && connect());
}

const TABS: Tab[] = ["code", "chat", "pages"];
const firstTab = pref<Tab>("onglet", "code");

let usageTimer: ReturnType<typeof setInterval> | undefined;

export const useStore = create<State>((set, get) => ({
  usage: null,
  usages: {},
  contextPolicy: null,
  agentPrefs: {
    outputStyle: "default",
    transcriptView: "normal",
    branchPrefix: "hud/",
    statusBadges: true,
    dynamicWorkflows: true,
    promptSuggestions: true,
    turnSummary: false,
    autoOpenFiles: false,
    allowBypassMode: false,
    autoArchiveDays: null,
  },
  harnais: null,
  sheet: null,
  accountProfiles: null,
  loadAccountProfiles: async () => {
    try {
      const r = await api<AccountProfilesView>("/api/account-profiles");
      set({ accountProfiles: r });
    } catch {
      /* ignore */
    }
  },
  addAccountProfile: async (input) => {
    try {
      const r = await api<AccountProfilesView & { profile: AccountProfileItem }>("/api/account-profiles", {
        method: "POST",
        body: JSON.stringify(input),
      });
      set({ accountProfiles: { active: r.active, profiles: r.profiles, usages: r.usages } });
      return { ok: true as const, id: r.profile.id };
    } catch (e) {
      return { ok: false as const, error: (e as Error).message };
    }
  },
  activateAccountProfile: async (id) => {
    try {
      const r = await api<AccountProfilesView>(`/api/account-profiles/${encodeURIComponent(id)}/activate`, {
        method: "POST",
        body: "{}",
      });
      set({ accountProfiles: { active: r.active, profiles: r.profiles, usages: r.usages } });
      void get().loadAccounts(true);
      void get().loadUsage(true);
      return null;
    } catch (e) {
      return (e as Error).message;
    }
  },
  probeAccountProfileUsage: async (id) => {
    try {
      const r = await api<{ profileId: string; usage: Usage; usages: Record<string, Usage> }>(
        `/api/account-profiles/${encodeURIComponent(id)}/usage`,
        { method: "POST", body: "{}" },
      );
      const cur = get().accountProfiles;
      if (cur) set({ accountProfiles: { ...cur, usages: r.usages } });
      return r.usage;
    } catch {
      return null;
    }
  },
  removeAccountProfile: async (id) => {
    try {
      const r = await api<AccountProfilesView>(`/api/account-profiles/${encodeURIComponent(id)}`, { method: "DELETE" });
      set({ accountProfiles: { active: r.active, profiles: r.profiles, usages: r.usages } });
      void get().loadAccounts(true);
      return null;
    } catch (e) {
      return (e as Error).message;
    }
  },
  profileAccounts: {},
  loadProfileAccount: async (id, fresh) => {
    try {
      const s = await api<AccountState>(`/api/account-profiles/${encodeURIComponent(id)}/account` + (fresh ? "?fresh=1" : ""));
      set({ profileAccounts: { ...get().profileAccounts, [id]: s } });
    } catch {
      /* le service ne répond pas : on garde le dernier état */
    }
  },
  profileAccount: async (id, action, code) => {
    try {
      const s = await api<AccountState>(`/api/account-profiles/${encodeURIComponent(id)}/${action}`, {
        method: "POST",
        body: JSON.stringify(action === "code" ? { code } : {}),
      });
      set({ profileAccounts: { ...get().profileAccounts, [id]: s } });
      return null;
    } catch (e) {
      return (e as Error).message;
    }
  },
  loadGitRepos: async () => {
    try {
      return (await api<{ repos: GitRepoEntry[] }>("/api/git-repos")).repos ?? [];
    } catch {
      return [];
    }
  },
  loadBenchmarks: async () => api<BenchmarksPayload>("/api/benchmarks").catch(() => null),
  refreshBenchmarks: async () => api<BenchmarksPayload>("/api/benchmarks/refresh", { method: "POST", body: "{}" }).catch(() => null),
  saveBenchmarkKey: async (key) => {
    try {
      return { ok: true as const, data: await api<BenchmarksPayload>("/api/benchmarks/key", { method: "PUT", body: JSON.stringify({ key }) }) };
    } catch (e) {
      return { ok: false as const, error: (e as Error).message };
    }
  },
  remoteHosts: [],
  activeHostId: null,
  loadRemoteHosts: async () => {
    try {
      const r = await api<{ hosts: RemoteHostPublic[] }>("/api/hosts");
      set({ remoteHosts: r.hosts ?? [] });
    } catch {
      /* ignore */
    }
  },
  addRemoteHost: async (input) => {
    try {
      const r = await api<{ host: RemoteHostPublic; hosts: RemoteHostPublic[] }>("/api/hosts", {
        method: "POST",
        body: JSON.stringify(input),
      });
      set({ remoteHosts: r.hosts ?? [] });
      return { ok: true as const, host: r.host };
    } catch (e) {
      return { ok: false as const, error: (e as Error).message };
    }
  },
  removeRemoteHost: async (id) => {
    const wasActive = get().activeHostId === id;
    try {
      const r = await api<{ hosts: RemoteHostPublic[] }>(`/api/hosts/${encodeURIComponent(id)}`, { method: "DELETE" });
      set({ remoteHosts: r.hosts ?? [] });
    } catch {
      /* ignore */
    }
    if (wasActive) await get().switchHost(null);
  },
  testRemoteHost: async (id) => {
    try {
      return await api<{ ok: boolean; machine?: string; sessionsCount?: number; error?: string }>(`/api/hosts/${encodeURIComponent(id)}/test`, {
        method: "POST",
        body: "{}",
      });
    } catch (e) {
      return { ok: false, error: (e as Error).message };
    }
  },
  switchHost: async (id) => {
    if (get().activeHostId === id) return;
    clearTimeout(timer);
    clearInterval(ping);
    replaying.clear();
    const prev = ws;
    ws = null;
    try {
      prev?.close();
    } catch {
      /* ignore */
    }
    set({
      activeHostId: id,
      connected: false,
      sessions: {},
      timelines: {},
      loading: {},
      activeId: null,
      splitId: null,
      sections: [],
      projects: [],
      pages: null,
      harnais: null,
      viewing: null,
      openFiles: [],
      activeFile: null,
      panel: null,
      terminals: {},
      termActive: {},
      notice: null,
    });
    await get().boot();
  },
  loadUsage: async (fresh = false) => {
    try {
      const data = await api<MultiUsage>("/api/usage" + (fresh ? "?fresh=1" : ""));
      const usages: Partial<Record<ProviderId, Usage>> = data.providers ?? { claude: data };
      set({ usage: usages.claude ?? data, usages });
    } catch {
      /* le service ne répond pas : la jauge garde son dernier relevé */
    }
  },
  switchProvider: async (id, provider, force = false) => {
    try {
      const s = await api<SessionSummary>(`/api/sessions/${id}/provider`, { method: "POST", body: JSON.stringify({ provider, ...(force ? { force: true } : {}) }) });
      set({ sessions: { ...get().sessions, [id]: s } });
      return null;
    } catch (e) {
      const msg = (e as Error).message;
      set({ notice: msg });
      return msg;
    }
  },
  resumeQuotaStopped: async (ids) => {
    try {
      return await api<{ resumed: string[]; skipped: string[] }>("/api/sessions/resume-quota", {
        method: "POST",
        body: JSON.stringify(ids ? { ids } : {}),
      });
    } catch (e) {
      set({ notice: (e as Error).message });
      return null;
    }
  },
  listAntigravityImports: async () => {
    try {
      const r = await api<{ available: boolean; conversations: AntigravityImportItem[] }>("/api/import/antigravity");
      return { ok: true, available: r.available, conversations: r.conversations };
    } catch (e) {
      return { ok: false, error: (e as Error).message };
    }
  },
  importAntigravity: async (ids, mergeInto) => {
    try {
      const body: { ids?: string[]; mergeInto?: Record<string, string> } = {};
      if (ids) body.ids = ids;
      if (mergeInto && Object.keys(mergeInto).length) body.mergeInto = mergeInto;
      const result = await api<ImportReport>("/api/import/antigravity", { method: "POST", body: JSON.stringify(body) });
      return { ok: true, result };
    } catch (e) {
      return { ok: false, error: (e as Error).message };
    }
  },
  accounts: null,
  loadAccounts: async (fresh = false) => {
    try {
      set({ accounts: (await api<{ accounts: AccountState[] }>("/api/accounts" + (fresh ? "?fresh=1" : ""))).accounts });
    } catch {
      /* le service ne répond pas : on garde le dernier état */
    }
  },
  account: async (p, action, code) => {
    try {
      const s = await api<AccountState>(`/api/accounts/${p}/${action}`, { method: "POST", body: JSON.stringify(action === "code" ? { code } : {}) });
      set({ accounts: (get().accounts ?? []).map((a) => (a.provider === p ? s : a)) });
      // La consommation est celle du compte : déconnecté, elle se relève de nouveau.
      if (action === "logout") void get().loadUsage(true);
      return null;
    } catch (e) {
      return (e as Error).message;
    }
  },
  tab: TABS.includes(firstTab) ? firstTab : "code",
  draftChat: firstTab === "chat",
  pages: null,
  start: (chat) => {
    set({ draftChat: chat });
    get().select(null);
  },
  loadPages: async () => {
    try {
      set({ pages: (await api<{ pages: PageEntry[] }>("/api/pages")).pages });
    } catch (e) {
      set({ notice: (e as Error).message });
    }
  },
  openPage: (sessionId, path) => {
    get().select(sessionId);
    get().openFile(path);
  },
  authed: null,
  envois: [...unacked.values()],
  connected: false,
  providers: [],
  projects: [],
  sessions: {},
  timelines: {},
  loading: {},
  activeId: null,
  splitId: null,
  seen: pref<Seen>("vu", {}),
  draftProvider: pref<ProviderId>("provider", "claude"),
  draftCwd: pref<string | null>("cwd", null),
  draftIsolate: pref<boolean>("isolate", false),
  modes: pref<Record<string, string>>("modes", {}),
  machine: null,
  panel: null,
  askFocus: null,
  sentAsks: [],
  joindre: null,
  arbo: null,
  picked: { sel: [], anchor: null },
  pickRow: (id, h, order) => {
    const p = pick(get().picked, id, h, order, get().activeId);
    // Le panneau de la sélection est à droite : on l'ouvre s'il était fermé.
    set({ picked: p, ...(p.sel.length >= 2 && get().activeId && !get().panel ? { panel: "rail" as Panel } : {}) });
  },
  clearPick: () => set({ picked: { sel: [], anchor: null } }),
  viewing: null,
  openFiles: [],
  activeFile: null,
  centerLayout: readCenterLayout(),
  setCenterLayout: (l) => {
    try {
      localStorage.setItem(LAYOUT_KEY, l);
    } catch {
      /* ignore */
    }
    set({ centerLayout: l });
  },
  push: null,
  collapsed: pref<string[]>("collapsed", []),
  rangement: readRangement(pref<unknown>("rangement", null)),
  // Au téléphone, la liste des sessions est l'accueil ; elle s'efface quand on en ouvre une.
  sidebar: true,
  theme: pref<Theme>("theme", "auto"),
  compact: pref<boolean>("densite-compacte", false),
  ctrlEnter: pref<boolean>("ctrl-entree", false),
  logo: ((v) => (isLogo(v) ? v : LOGO_DEFAUT))(pref<unknown>("logo", LOGO_DEFAUT)),
  notice: null,

  boot: async () => {
    try {
      const b = await api<{ providers: ProviderInfo[]; projects: Project[]; sessions: SessionSummary[]; sections?: Section[]; contextPolicy?: ContextPolicyState; agentPrefs?: AgentPrefs; machine?: string }>("/api/bootstrap");
      const st = get();
      const provider = b.providers.find((p) => p.id === st.draftProvider && p.available) ?? b.providers.find((p) => p.available);
      set({
        authed: true,
        providers: b.providers,
        projects: b.projects,
        sections: Array.isArray(b.sections) ? b.sections : [],
        contextPolicy: b.contextPolicy ?? st.contextPolicy,
        agentPrefs: b.agentPrefs ?? st.agentPrefs,
        machine: typeof b.machine === "string" && b.machine ? b.machine : null,
        sessions: Object.fromEntries(b.sessions.map((s) => [s.id, s])),
        draftProvider: provider?.id ?? st.draftProvider,
        draftCwd: b.projects.some((p) => p.path === st.draftCwd) ? st.draftCwd : (b.projects[0]?.path ?? null),
      });
      connect();
      // La jauge de l'accueil : un relevé tout de suite, puis toutes les cinq minutes tant que l'écran est regardé.
      void get().loadRemoteHosts();
      void get().loadUsage();
      clearInterval(usageTimer);
      usageTimer = setInterval(() => document.visibilityState === "visible" && void get().loadUsage(), 5 * 60_000);
      void pushState()
        .catch(() => "unsupported" as const)
        .then((push) => set({ push }));
      // Arrivé par une notification : on ouvre la session qui a prévenu.
      const wanted = new URLSearchParams(location.search).get("session");
      if (wanted) {
        history.replaceState(null, "", location.pathname);
        if (b.sessions.some((s) => s.id === wanted)) get().select(wanted);
      }
    } catch (e) {
      if (get().authed !== false) set({ authed: false, notice: (e as Error).message === "connexion requise" ? null : (e as Error).message });
    }
  },

  login: async (token) => {
    const r = await fetch("/api/login", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ token }) });
    if (!r.ok) return false;
    await get().boot();
    return true;
  },

  logout: async () => {
    await fetch("/api/logout", { method: "POST" }).catch(() => {});
    ws?.close();
    set({ authed: false, sessions: {}, timelines: {}, activeId: null });
  },

  select: (id) => {
    const before = { active: get().activeId, split: get().splitId };
    const after = selectPane(before, id);
    const { leave, join } = subscriptions(before, after);
    for (const x of leave) leaveSession(x);
    // La liste suit la session ouverte : une conversation trouvée par la recherche se montre dans son onglet.
    const kind = id ? get().sessions[id]?.kind : undefined;
    const tab = get().tab;
    const follow = kind && tab !== "pages" && (kind === "chat") !== (tab === "chat") ? { tab: (kind === "chat" ? "chat" : "code") as Tab } : {};
    if (follow.tab) keep("onglet", follow.tab);
    // Avec une session à côté, les détails restent fermés : la place est aux deux fils.
    set({ ...follow, activeId: after.active, splitId: after.split, panel: after.active && !after.split ? (get().panel ?? railByDefault()) : null, viewing: null, openFiles: [], activeFile: null, ...(window.innerWidth < 900 ? { sidebar: false } : {}) });
    for (const x of join) subscribe(x);
    look();
    // On regarde cette session : ses notifications n'ont plus rien à dire.
    if (id) void clearNotifications(id);
  },
  beside: (id) => {
    const before = { active: get().activeId, split: get().splitId };
    const after = openBeside(before, id);
    if (after === before) return;
    const { leave, join } = subscriptions(before, after);
    for (const x of leave) leaveSession(x);
    set({ activeId: after.active, splitId: after.split, ...(after.split ? { panel: null, viewing: null } : {}) });
    for (const x of join) subscribe(x);
    look();
    void clearNotifications(id);
  },
  unsplit: () => {
    const id = get().splitId;
    if (!id) return;
    leaveSession(id);
    set({ splitId: null });
  },

  togglePush: async () => {
    try {
      if (get().push === "on") await disablePush(api);
      else {
        const obstacle = pushObstacle(environment());
        if (obstacle) throw new Error(obstacle);
        await enablePush(api);
        // Une notification d'essai tout de suite : on voit que ça marche, sans attendre un agent.
        const sub = await (await navigator.serviceWorker.ready).pushManager.getSubscription();
        if (sub) await api("/api/push/test", { method: "POST", body: JSON.stringify({ endpoint: sub.endpoint }) });
      }
    } catch (e) {
      set({ notice: (e as Error).message });
    }
    set({ push: await pushState().catch(() => "unsupported" as const) });
  },

  unqueue: (queueId) => {
    const id = get().activeId;
    if (id && !say({ type: "unqueue", sessionId: id, queueId })) set({ notice: "Le service ne répond pas : message toujours en attente." });
  },
  editQueued: (queueId, text, images = [], drop = []) => {
    const id = get().activeId;
    if (!id) return false;
    const sent = say({ type: "queue_edit", sessionId: id, queueId, text, images, drop });
    if (!sent) set({ notice: "Le service ne répond pas : modification non enregistrée." });
    return sent;
  },
  moveQueued: (queueId, toIndex) => {
    const id = get().activeId;
    if (id && !say({ type: "queue_move", sessionId: id, queueId, toIndex })) set({ notice: "Le service ne répond pas : ordre inchangé." });
  },
  sendQueuedNow: (queueId) => {
    const id = get().activeId;
    if (id && !say({ type: "queue_send_now", sessionId: id, queueId })) set({ notice: "Le service ne répond pas : envoi immédiat impossible." });
  },
  pauseQueue: (paused) => {
    const id = get().activeId;
    if (id && !say({ type: "queue_pause", sessionId: id, paused })) set({ notice: "Le service ne répond pas : état de la file inchangé." });
  },
  clearQueue: () => {
    const id = get().activeId;
    if (id && !say({ type: "queue_clear", sessionId: id })) set({ notice: "Le service ne répond pas : file non vidée." });
  },
  files: async (cwd, query) => {
    try {
      return (await api<{ files: string[] }>(`/api/files?cwd=${encodeURIComponent(cwd)}&q=${encodeURIComponent(query)}`)).files;
    } catch {
      return [];
    }
  },
  dirs: async (cwd, query) => {
    try {
      return (await api<{ dirs: string[] }>(`/api/dirs?cwd=${encodeURIComponent(cwd)}&q=${encodeURIComponent(query)}`)).dirs;
    } catch {
      return [];
    }
  },
  loadExtras: async (cwd) => {
    try {
      return await api<ExtrasInfo>(`/api/extras${cwd ? `?cwd=${encodeURIComponent(cwd)}` : ""}`);
    } catch {
      return { connectors: [], plugins: [] };
    }
  },
  togglePlugin: async (provider, id, enabled, cwd) => {
    try {
      const extras = await api<ExtrasInfo>("/api/extras/plugin", { method: "POST", body: JSON.stringify({ provider, id, enabled, ...(cwd ? { cwd } : {}) }) });
      return { ok: true as const, extras };
    } catch (e) {
      return { ok: false as const, error: (e as Error).message };
    }
  },
  loadRemote: async () => api<RemoteState>("/api/remote").catch(() => null),
  remoteAntigravity: async (action, opts = {}) => {
    try {
      const r = await api<{ state: RemoteState; output: string }>("/api/remote/antigravity", { method: "POST", body: JSON.stringify({ action, ...opts }) });
      return { ok: true as const, ...r };
    } catch (e) {
      return { ok: false as const, error: (e as Error).message };
    }
  },
  remoteClaude: async (autoEnable) => {
    try {
      const r = await api<{ state: RemoteState }>("/api/remote/claude", { method: "POST", body: JSON.stringify({ autoEnable }) });
      return { ok: true as const, ...r };
    } catch (e) {
      return { ok: false as const, error: (e as Error).message };
    }
  },

  send: async (text, images = [], now = false) => {
    let id = get().activeId;
    if (!id && get().draftChat) {
      // Une conversation : ni dossier ni mode à choisir, le service lui ouvre le sien.
      try {
        const s = await api<SessionSummary>("/api/sessions", { method: "POST", body: JSON.stringify({ provider: get().draftProvider, kind: "chat" }) });
        set({ sessions: { ...get().sessions, [s.id]: s } });
        get().select(s.id);
        id = s.id;
      } catch (e) {
        set({ notice: (e as Error).message });
        return false;
      }
    }
    if (!id) {
      const { draftProvider, draftCwd, draftIsolate, projects, modes } = get();
      if (!draftCwd) {
        set({ notice: "Choisis d'abord un dossier." });
        return false;
      }
      try {
        const s = await api<SessionSummary>("/api/sessions", { method: "POST", body: JSON.stringify({ provider: draftProvider, cwd: draftCwd, ...(modes[modeKey(draftProvider, draftCwd)] ? { mode: modes[modeKey(draftProvider, draftCwd)] } : {}), ...(draftIsolate && projects.find((p) => p.path === draftCwd)?.git ? { isolate: true } : {}) }) });
        set({ sessions: { ...get().sessions, [s.id]: s } });
        get().select(s.id);
        id = s.id;
      } catch (e) {
        set({ notice: (e as Error).message });
        return false;
      }
    }
    sendTracked({ type: "prompt", sessionId: id, text, images, clientId: newClientId(), host: get().activeHostId, at: Date.now(), ...(now ? { now: true } : {}) });
    if (typeof Notification !== "undefined" && Notification.permission === "default") void Notification.requestPermission();
    return true;
  },

  answer: (requestId, optionId) => {
    const id = get().activeId;
    if (id) say({ type: "permission", sessionId: id, requestId, optionId });
  },
  reply: (requestId, answers) => {
    const id = get().activeId;
    if (!id) return false;
    const ok = answers ? say({ type: "answer", sessionId: id, requestId, answers }) : say({ type: "dismiss", sessionId: id, requestId });
    if (!ok) set({ notice: "Le service ne répond pas : réponse non envoyée, elle reste sur la carte." });
    else {
      set({ sentAsks: [...get().sentAsks, requestId] });
      // Ni confirmation ni refus au bout d'une demi-minute : mieux vaut la remontrer.
      setTimeout(() => set({ sentAsks: get().sentAsks.filter((r) => r !== requestId) }), 30_000);
    }
    return ok;
  },
  // « null » : revenir au rangement par défaut.
  setRangement: (patch) => {
    const next = patch ? readRangement({ ...get().rangement, ...patch }) : RANGEMENT;
    keep("rangement", next);
    set({ rangement: next });
  },
  toggleGroup: (name) => {
    const now = get().collapsed;
    const next = now.includes(name) ? now.filter((x) => x !== name) : [...now, name];
    keep("collapsed", next);
    set({ collapsed: next });
  },
  toggleRail: () => {
    const open = get().panel !== "rail";
    keep("rail", open);
    set({ panel: open ? "rail" : null });
  },
  cancel: () => {
    const id = get().activeId;
    if (id) say({ type: "cancel", sessionId: id });
  },
  setMode: (mode) => {
    const id = get().activeId;
    if (!id || !say({ type: "set_mode", sessionId: id, mode })) return;
    // Le mode choisi ici vaudra pour la prochaine session du même fournisseur dans ce dossier.
    const s = get().sessions[id];
    if (!s) return;
    const modes = rememberMode(get().modes, modeKey(s.provider, s.worktree?.origin ?? s.cwd), mode);
    keep("modes", modes);
    set({ modes });
  },
  forgetMode: (provider, cwd) => {
    const { [modeKey(provider, cwd)]: _gone, ...modes } = get().modes;
    keep("modes", modes);
    set({ modes });
  },
  sections: [],
  terminals: {},
  termShell: {},
  termActive: {},
  section: async (action, id, body) => {
    try {
      if (action === "create") await api<Section>("/api/sections", { method: "POST", body: JSON.stringify(body ?? {}) });
      else if (action === "update") await api<Section>(`/api/sections/${id}`, { method: "PATCH", body: JSON.stringify(body ?? {}) });
      else await api(`/api/sections/${id}`, { method: "DELETE" });
      // Le service redit la liste à tous les écrans ; celui-ci la relit sans attendre le fil.
      set({ sections: (await api<{ sections: Section[] }>("/api/sections")).sections });
      return null;
    } catch (e) {
      return (e as Error).message;
    }
  },
  toggleSection: (id) => {
    const s = get().sections.find((x) => x.id === id);
    if (!s) return;
    // Tout de suite à l'écran ; le service le garde pour les autres appareils.
    set({ sections: get().sections.map((x) => (x.id === id ? { ...x, collapsed: !x.collapsed } : x)) });
    void get().section("update", id, { collapsed: !s.collapsed });
  },
  place: async (id, patch) => {
    try {
      const s = await api<SessionSummary>(`/api/sessions/${id}`, { method: "PATCH", body: JSON.stringify(patch) });
      set({ sessions: { ...get().sessions, [id]: s } });
      return null;
    } catch (e) {
      return (e as Error).message;
    }
  },
  importClaudeApp: async (look, includeCli) => {
    try {
      const r = await api<ImportReport | ImportPreview>("/api/import/claude-app", {
        method: "POST",
        body: JSON.stringify({ look, ...(includeCli ? { includeCli: true } : {}) }),
      });
      return { ok: true as const, result: r };
    } catch (e) {
      return { ok: false as const, error: (e as Error).message };
    }
  },
  rename: async (id, title) => {
    try {
      const s = await api<SessionSummary>(`/api/sessions/${id}`, { method: "PATCH", body: JSON.stringify({ title }) });
      set({ sessions: { ...get().sessions, [id]: s } });
    } catch (e) {
      set({ notice: (e as Error).message });
    }
  },
  pin: async (id, on) => {
    try {
      const s = await api<SessionSummary>(`/api/sessions/${id}`, { method: "PATCH", body: JSON.stringify({ pinned: on }) });
      set({ sessions: { ...get().sessions, [id]: s } });
    } catch (e) {
      set({ notice: (e as Error).message });
    }
  },
  archive: async (id, on) => {
    try {
      const s = await api<SessionSummary>(`/api/sessions/${id}`, { method: "PATCH", body: JSON.stringify({ archived: on }) });
      set({ sessions: { ...get().sessions, [id]: s } });
      // Rangée : on quitte son fil, la place revient à celle d'à côté ou à une nouvelle session.
      if (on && (get().activeId === id || get().splitId === id)) {
        const before = { active: get().activeId, split: get().splitId };
        const after = dropPane(before, id);
        for (const x of subscriptions(before, after).leave) say({ type: "unsubscribe", sessionId: x });
        set({ activeId: after.active, splitId: after.split, panel: after.active && !after.split ? railByDefault() : null, viewing: null });
      }
    } catch (e) {
      set({ notice: (e as Error).message });
    }
  },
  search: async (query) => {
    try {
      return (await api<{ hits: SearchHit[] }>(`/api/search?q=${encodeURIComponent(query)}`)).hits;
    } catch {
      return [];
    }
  },
  step: (delta) => {
    const st = get();
    const id = neighbor(groupSessions(Object.values(st.sessions), st.projects, st.rangement), st.activeId, delta);
    if (id && id !== st.activeId) st.select(id);
  },
  setModel: (model) => {
    const id = get().activeId;
    if (id) say({ type: "set_model", sessionId: id, model });
  },
  setOption: (option, value) => {
    const id = get().activeId;
    if (id) say({ type: "set_option", sessionId: id, option, value });
  },

  remove: async (id) => {
    const done = await api<{ kept?: string | null }>(`/api/sessions/${id}`, { method: "DELETE" }).catch((e) => (set({ notice: (e as Error).message }), null));
    if (done?.kept) set({ notice: `Session supprimée. Sa copie de travail reste sur le disque, elle porte des modifications non validées : ${done.kept}` });
    const { [id]: _s, ...sessions } = get().sessions;
    const { [id]: _t, ...timelines } = get().timelines;
    // Celle d'à côté prend la place de la principale supprimée ; son fil était déjà suivi.
    const after = dropPane({ active: get().activeId, split: get().splitId }, id);
    set({ sessions, timelines, activeId: after.active, splitId: after.split });
  },

  loadContextPolicy: async () => {
    try {
      const cp = await api<ContextPolicyState>("/api/context-policy");
      set({ contextPolicy: cp });
    } catch {
      /* gardé tel quel */
    }
  },
  loadHarnais: async () => {
    try {
      const data = await api<HarnaisOverview>("/api/harnais");
      set({ harnais: data });
      return data;
    } catch {
      return null;
    }
  },
  loadHarnaisAgent: async (cwd) =>
    api<HarnaisAgentStatus>(`/api/harnais/agent?cwd=${encodeURIComponent(cwd)}`).catch(() => null),
  loadRepetitions: async (opts = {}) => {
    const q = new URLSearchParams();
    if (opts.cwd) q.set("cwd", opts.cwd);
    if (opts.days) q.set("days", String(opts.days));
    const qs = q.toString();
    return api<HarnaisRepetitionsReport>(`/api/harnais/repetitions${qs ? "?" + qs : ""}`).catch(() => null);
  },
  runHarnaisTool: async (req) => {
    try {
      return await api<HarnaisToolRunResult>("/api/harnais/run", { method: "POST", body: JSON.stringify(req) });
    } catch (e) {
      return { ok: false, tool: req.tool, dryRun: !req.apply, output: "", error: (e as Error).message };
    }
  },
  updateAgentTools: async (req) => {
    try {
      const res = await api<UpdateAgentToolsResult>("/api/harnais/agent/tools", { method: "PUT", body: JSON.stringify(req) });
      void get().loadHarnais();
      return res;
    } catch (e) {
      return { ok: false, cwd: req.cwd, deniedTools: [], savedTokensEstimate: 0, error: (e as Error).message };
    }
  },
  readHarnaisDoc: async (path) => {
    try {
      return await api<{ ok: boolean; path: string; content: string; truncated: boolean; error?: string }>(
        `/api/harnais/doc?path=${encodeURIComponent(path)}`,
      );
    } catch (e) {
      return { ok: false, path, content: "", truncated: false, error: (e as Error).message };
    }
  },
  createAgent: async (req) => {
    try {
      return await api<CreateAgentResult>("/api/harnais/agents", { method: "POST", body: JSON.stringify(req) });
    } catch (e) {
      return { ok: false, dryRun: req.dryRun, cwd: "", alreadyExists: false, files: [], deniedTools: [], savedTokensEstimate: 0, harnaisApplied: false, createdAgents: [], error: (e as Error).message };
    }
  },
  openAgentSession: async (cwd, provider, title) => {
    try {
      const s = await api<SessionSummary>("/api/sessions", {
        method: "POST",
        body: JSON.stringify({ provider, cwd, ...(title ? { title } : {}) }),
      });
      const b = await api<{ projects?: Project[] }>("/api/bootstrap").catch(() => null);
      set({ sessions: { ...get().sessions, [s.id]: s }, ...(b?.projects ? { projects: b.projects } : {}), sheet: null, tab: "code" });
      get().select(s.id);
      return null;
    } catch (e) {
      return (e as Error).message;
    }
  },
  openTeamSessions: async (members, provider) => {
    if (!members.length) return "aucun membre d'équipe à ouvrir";
    try {
      const ordered = [...members].sort((a, b) => Number(Boolean(b.isParent)) - Number(Boolean(a.isParent)));
      const head = ordered[0]!;
      const parent = await api<SessionSummary>("/api/sessions", {
        method: "POST",
        body: JSON.stringify({ provider, cwd: head.cwd, title: head.title }),
      });
      const added: Record<string, SessionSummary> = { [parent.id]: parent };
      for (const m of ordered.slice(1)) {
        const child = await api<SessionSummary>("/api/sessions", {
          method: "POST",
          body: JSON.stringify({ provider, cwd: m.cwd, title: m.title }),
        });
        added[child.id] = child;
        await get().place(child.id, { parentId: parent.id });
        added[child.id] = { ...child, parentId: parent.id };
      }
      const b = await api<{ projects?: Project[] }>("/api/bootstrap").catch(() => null);
      set({ sessions: { ...get().sessions, ...added }, ...(b?.projects ? { projects: b.projects } : {}), sheet: null, tab: "code" });
      get().select(parent.id);
      return null;
    } catch (e) {
      return (e as Error).message;
    }
  },
  saveContextPolicy: async (policy) => {
    try {
      const cp = await api<ContextPolicyState>("/api/context-policy", { method: "PUT", body: JSON.stringify(policy) });
      set({ contextPolicy: cp });
      return null;
    } catch (e) {
      return (e as Error).message;
    }
  },
  saveAgentPrefs: async (patch) => {
    const next = { ...get().agentPrefs, ...patch };
    set({ agentPrefs: next });
    try {
      const saved = await api<AgentPrefs>("/api/agent-prefs", { method: "PUT", body: JSON.stringify(next) });
      set({ agentPrefs: saved });
      return null;
    } catch (e) {
      return (e as Error).message;
    }
  },
  git: async (id) => api<GitState>(`/api/sessions/${id}/git`).catch(() => null),
  commit: async (id, message) => {
    try {
      await api(`/api/sessions/${id}/commit`, { method: "POST", body: JSON.stringify({ message }) });
      return true;
    } catch (e) {
      set({ notice: (e as Error).message });
      return false;
    }
  },
  publish: async (id) => {
    try {
      return await api<{ remote: string; url: string | null }>(`/api/sessions/${id}/publish`, { method: "POST", body: "{}" });
    } catch (e) {
      set({ notice: (e as Error).message });
      return null;
    }
  },

  openFile: (path) => {
    const cur = get().openFiles;
    const next = cur.includes(path) ? cur : [...cur, path];
    set({ openFiles: next, activeFile: path, viewing: path });
  },
  closeFile: (path) => {
    const cur = get().openFiles;
    const idx = cur.indexOf(path);
    const next = cur.filter((p) => p !== path);
    const prevActive = get().activeFile;
    const nextActive = prevActive === path ? (next[Math.min(idx, next.length - 1)] ?? null) : prevActive;
    set({ openFiles: next, activeFile: nextActive, viewing: nextActive });
  },
  closeAllFiles: () => set({ openFiles: [], activeFile: null, viewing: null }),
  tree: async (id, opts = {}) => {
    const qs = new URLSearchParams();
    if (opts.path) qs.set("path", opts.path);
    if (opts.q) qs.set("q", opts.q);
    try {
      const r = await api<{ entries: { name: string; path: string; kind: "dir" | "file"; dimmed?: boolean }[] }>(
        `/api/sessions/${id}/tree${qs.toString() ? "?" + qs.toString() : ""}`,
      );
      return r.entries ?? [];
    } catch {
      return [];
    }
  },
  loadTerminals: async (sessionId) => {
    try {
      const r = await api<{ terminals: TermInfo[]; shell?: TermInfo["shell"] }>(`/api/sessions/${sessionId}/terminals`);
      set({ terminals: { ...get().terminals, [sessionId]: r.terminals }, ...(r.shell ? { termShell: { ...get().termShell, [sessionId]: r.shell } } : {}) });
    } catch {
      /* la session a disparu : rien à montrer */
    }
  },
  openTerminal: async (sessionId) => {
    try {
      const t = await api<TermInfo>(`/api/sessions/${sessionId}/terminals`, { method: "POST", body: "{}" });
      const list = (get().terminals[sessionId] ?? []).filter((x) => x.id !== t.id);
      set({ terminals: { ...get().terminals, [sessionId]: [...list, t] }, termActive: { ...get().termActive, [sessionId]: t.id }, panel: "terminal" });
      return t;
    } catch (e) {
      set({ notice: (e as Error).message });
      return null;
    }
  },
  closeTerminal: async (termId) => {
    await api(`/api/terminals/${termId}`, { method: "DELETE" }).catch(() => {});
    const terminals = Object.fromEntries(Object.entries(get().terminals).map(([k, v]) => [k, v.filter((t) => t.id !== termId)]));
    set({ terminals });
  },
  pickTerminal: (sessionId, termId) => set({ termActive: { ...get().termActive, [sessionId]: termId } }),
  toggleTerminal: () => {
    const { panel, activeId, sessions } = get();
    if (panel === "terminal") return set({ panel: railByDefault() });
    // Une conversation n'a pas de terminal.
    if (!activeId || sessions[activeId]?.kind === "chat") return;
    set({ panel: "terminal" });
    void (async () => {
      // La liste d'abord (après un rechargement, elle est vide tant qu'on ne l'a pas lue) : pas de terminal en double.
      if (get().terminals[activeId] === undefined) await get().loadTerminals(activeId);
      if (!(get().terminals[activeId] ?? []).some((t) => t.alive)) await get().openTerminal(activeId);
    })();
  },
  runCommand: async (sessionId, command) => {
    if (get().terminals[sessionId] === undefined) await get().loadTerminals(sessionId);
    const st = get();
    const list = (st.terminals[sessionId] ?? []).filter((t) => t.alive);
    const chosen = list.find((t) => t.id === st.termActive[sessionId]) ?? list.at(-1);
    let t: TermInfo | null | undefined = chosen;
    if (t) set({ panel: "terminal", termActive: { ...get().termActive, [sessionId]: t.id } });
    else t = await get().openTerminal(sessionId);
    if (!t) return;
    // Un terminal neuf : on attend que son shell ait parlé (son invite), trois secondes au plus.
    for (let i = 0; i < 30 && !heard.has(t.id); i++) await new Promise((r) => setTimeout(r, 100));
    termInput(t.id, commandKeys(command));
  },
  file: async (id, path) =>
    api<FileView>(`/api/sessions/${id}/file?path=${encodeURIComponent(path)}`)
      .then((view) => ({
        view: "url" in view && typeof view.url === "string" ? { ...view, url: remoteUrl(view.url) } : view,
      }))
      .catch((e) => ({ error: (e as Error).message })),
  openInEditor: async (id, path) => {
    try {
      await api(`/api/sessions/${id}/open-in`, { method: "POST", body: JSON.stringify({ path, app: "vscode" }) });
    } catch (e) {
      set({ notice: (e as Error).message });
    }
  },
  revealFile: async (id, path) => {
    try {
      await api(`/api/sessions/${id}/reveal`, { method: "POST", body: JSON.stringify({ path }) });
    } catch (e) {
      set({ notice: (e as Error).message });
    }
  },
  loadAgentMemory: async (cwd) => {
    try {
      return await api<AgentMemoryResponse>(`/api/harnais/agent-memory?cwd=${encodeURIComponent(cwd)}`);
    } catch (e) {
      return {
        ok: false,
        cwd,
        teamRoot: null,
        files: [],
        counts: { identity: 0, fact: 0, mind: 0, docs: 0 },
        error: (e as Error).message,
      };
    }
  },
  loadContext: async (id, fresh = false) =>
    api<ContextBreakdown>(`/api/sessions/${id}/context${fresh ? "?fresh=1" : ""}`).catch(() => null),
  compactSession: async (id) => {
    try {
      await api(`/api/sessions/${id}/compact`, { method: "POST", body: "{}" });
      return null;
    } catch (e) {
      return (e as Error).message;
    }
  },

  set: (patch) => {
    for (const k of ["theme", "compact", "ctrlEnter", "logo"] as const) {
      if (k in patch) keep(k === "compact" ? "densite-compacte" : k === "ctrlEnter" ? "ctrl-entree" : k, patch[k]);
    }
    if ("draftProvider" in patch) keep("provider", patch.draftProvider);
    if ("draftCwd" in patch) keep("cwd", patch.draftCwd);
    if ("draftIsolate" in patch) keep("isolate", patch.draftIsolate);
    if ("tab" in patch) keep("onglet", patch.tab);
    set(patch);
  },
}));
