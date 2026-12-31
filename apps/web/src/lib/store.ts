// L'état de l'écran et son lien au service : une seule source pour tous les composants.
// Le fil se rebranche seul après une coupure et redemande la suite par numéro.
import { surRetour } from "./retour.ts";
import { lireReleve } from "./contexte.ts";
import { lireCause, type CausePoste, type EtatPoste } from "./poste.ts";
import { useRef } from "react";
import { estVider } from "../../../../packages/protocol/src/notices.ts";
import { hold, load, save, type Envoi } from "./outbox.ts";
import { motiver, oublier } from "./reponse-pieces.ts";
import { create } from "zustand";
import { useShallow } from "zustand/react/shallow";
import { pick, type How, type Pick as Choisies } from "./selection.ts";
import { resteAuTerminal } from "./comptes.ts";
import { JETON_REFUSE } from "../../../../packages/protocol/src/reseau.ts";
import type { FileView } from "./files.ts";
import { modeKey, neighbor, rememberMode } from "./comfort.ts";
import { accorder, isLogo, LOGO_DEFAUT, logoChoisi, type Logo } from "./logo.ts";
import { groupSessions, RANGEMENT, readRangement, type Rangement } from "./groups.ts";
import { dropPane, openBeside, selectPane, subscriptions, watched } from "./panes.ts";
import { clearNotifications, disablePush, enablePush, environment, pushObstacle, pushState, type PushState } from "./push.ts";
import { see, type Seen } from "./seen.ts";
import { commandKeys } from "./term.ts";
import { rangerReleve, suivreActif } from "./usage.ts";
import { useAlertes } from "./alertes.ts";
import { changerModele } from "./avis-modele.ts";
import { emptyTimeline, memeSaufTexte, reduce, reduceAll, type Timeline } from "./timeline.ts";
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
  HarnaisHealthReport,
  MajAgentResult,
  EnvoiEcart,
  MonitoringReport,
  ResultatVerification,
  SauvegardeReport,
  SauvegardeEtat,
  SauvegardeResultat,
  HarnaisOverview,
  HarnaisRepetitionsReport,
  HarnaisToolRunRequest,
  HarnaisToolRunResult,
  ImportReport,
  UpdateAgentToolsRequest,
  UpdateAgentToolsResult,
  RemoteState,
  Section,
  AnswerInput,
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
  SuiteCompte,
  MultiUsage,
  Usage,
  DetailsCoupes,
  NormalizedEvent,
} from "../../../../packages/protocol/src/index.ts";
import { chargeBenchmark, type Charge } from "./benchmarks.ts";
import { lireEntree, SANS_SUIVI, sessionsPrises, type Entree, type SuiviMaj } from "./atelier.ts";
import { ouvertureArtefact } from "./apercu.ts";
import { cleFichier } from "../../../../packages/protocol/src/avis.ts";
import { CLE_PLACE, lisPlace, type Place } from "./apercu-panneau.ts";
import { ecrireTexte, lireTexte } from "./brouillons.ts";
import { ajouteEnvoi, ajouteGeste, confirme, type Geste, gesteCase, gestePause, gesteRang, gesteRetire, gesteTexte, gesteVide, prevoir, type Prevu, retireEnvoi, retireGeste, retireGestes } from "./prevision.ts";
import { maintenantLocal } from "./sauvegarde.ts";
import { annoncerMaj, revenuDeMaj } from "./maj.ts";
import { ICI } from "./postes.ts";
import { etatArret, sansArret } from "./arret.ts";

export type Theme = "auto" | "light" | "dark";

/** Ce qu'une reprise de l'app Claude (+ CLI/tmux) trouverait, avant de rien changer. */
export type ImportPreview = { sections: string[]; sessions: number; linked: number; nouvelles?: number; cliSessions?: number };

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
  reseauPrive?: boolean;
  createdAt: number;
};

export type AccountProfileItem = {
  id: string;
  provider: ProviderId;
  label: string;
  configDir: string | null;
  agyAccount: string | null;
  createdAt: number;
  /** Le nom que l'humain lui a donné. */
  nom?: string;
  email?: string;
  /** La couleur choisie (1 à 6) ; sans elle, celle de sa place. */
  teinte?: number;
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
  /** Pour un modèle d'OpenCode Go : son identifiant dans le catalogue. */
  goId?: string;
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
  /** Les modèles du catalogue Go sans chiffres chez Artificial Analysis. */
  goSansChiffres?: string[];
};

/** Les quatre onglets : le code, les conversations, les pages (comme l'app Claude), et l'atelier. */
export type Tab = "code" | "chat" | "pages" | "atelier";

type State = {
  /** La consommation du forfait Claude ; `null` tant qu'aucun relevé n'est revenu. */
  usage: Usage | null;
  /** La consommation par fournisseur (Claude, Antigravity…). */
  usages: Partial<Record<ProviderId, Usage>>;
  /** Relève la consommation ; `fresh` refait le relevé au lieu de prendre le dernier. */
  loadUsage: (fresh?: boolean) => Promise<void>;
  /** Bascule une session sur un autre agent (Claude ↔ Antigravity) en gardant le même fil. */
  switchProvider: (id: string, provider: ProviderId, force?: boolean) => Promise<string | null>;
  /** Les sessions qui changent d'agent en ce moment, et vers lequel : l'écran le montre dès le clic. */
  bascules: Record<string, ProviderId>;
  resumeQuotaStopped: (ids?: string[]) => Promise<{ resumed: string[]; skipped: string[] } | null>;
  /** Analyse détaillée (Claude) ou synthèse (Antigravity) de la fenêtre de contexte d'une session. */
  loadContext: (id: string, fresh?: boolean) => Promise<string | null>;
  /** Le dernier relevé détaillé de chaque session : l'anneau, le Suivi et le panneau lisent le même. */
  releves: Record<string, ContextBreakdown>;
  /** Compacte la session via `/compact` (Claude et Antigravity) ; rend l'erreur éventuelle. */
  compactSession: (id: string) => Promise<string | null>;
  /** Vide la conversation : même agent, contexte à zéro. Rend l'erreur éventuelle. */
  viderConversation: (id: string) => Promise<string | null>;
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
  loadRepetitions: (opts?: { cwd?: string; days?: number }) => Promise<HarnaisRepetitionsReport | null>;
  /** Santé du parc (`harnais mesure`) : rend toujours un état, jamais rien. */
  loadSante: () => Promise<HarnaisHealthReport>;
  /** Le Monitoring du harnais : lire ne lance rien. */
  loadMonitoring: () => Promise<MonitoringReport>;
  /** Lance une vérification de la liste du paquet (sur le clic de l'humain). */
  lancerVerification: (nom: string) => Promise<{ ok: true; resultat: ResultatVerification } | { ok: false; error: string }>;
  /** Envoie UN écart à sa cible (sur le clic de l'humain) ; `quand` : le résultat que l'écran montrait. */
  envoyerEcart: (nom: string, i: number, quand: string) => Promise<{ ok: true; envoi: EnvoiEcart } | { ok: false; error: string }>;
  /** Sauvegarde de l'atelier, lot 1 : l'inventaire à blanc (`harnais sauvegarde inventaire`) ; toujours un état. */
  loadSauvegarde: () => Promise<SauvegardeReport>;
  loadSauvegardeEtat: () => Promise<SauvegardeEtat | { error: string }>;
  choisirSauvegarde: (choix: string[]) => Promise<SauvegardeEtat | { error: string }>;
  /** Prépare les cochés dans le dépôt local : à blanc, ou écrit (`go`). Le service n'envoie jamais. */
  preparerSauvegarde: (go: boolean) => Promise<SauvegardeResultat>;
  /** Ouvre la fenêtre d'envoi sur le poste de HUD, ou la ramène devant ; rend l'erreur, s'il y en a une. */
  ouvrirEnvoi: () => Promise<string | null>;
  /** Relit l'état tant que la fenêtre d'envoi est ouverte. */
  suivreEnvoi: () => Promise<void>;
  runHarnaisTool: (req: HarnaisToolRunRequest) => Promise<HarnaisToolRunResult>;
  updateAgentTools: (req: UpdateAgentToolsRequest) => Promise<UpdateAgentToolsResult>;
  readHarnaisDoc: (path: string) => Promise<{ ok: boolean; path: string; content: string; truncated: boolean; error?: string }>;
  loadAgentMemory: (cwd: string) => Promise<AgentMemoryResponse>;
  createAgent: (req: CreateAgentRequest) => Promise<CreateAgentResult>;
  /** `message` : posé dans la saisie de la session neuve, jamais envoyé. */
  openAgentSession: (cwd: string, provider: ProviderId, title?: string, message?: string) => Promise<string | null>;
  /** Ouvre toutes les sessions d'une équipe (parent QA en tête, membres rattachés dessous en famille Git). */
  openTeamSessions: (members: { cwd: string; title: string; isParent?: boolean }[], provider: ProviderId, message?: string) => Promise<string | null>;
  /** La feuille ouverte par-dessus l'écran : consommation, réglages de l'app, import ou création d'agent. */
  sheet: null | "usage" | "settings" | "settings_comptes" | "settings_liste" | "settings_remote" | "settings_systeme" | "accueil" | "import" | "create_agent" | "agent";
  /** L'agent que règle la fenêtre « agent », et sa partie ouverte. */
  reglagesAgent: { cwd: string; partie: PartieAgent | null } | null;
  /** L'import ouvert depuis la carte d'un compte commence par ce service. */
  importSource: "claude" | "antigravity";
  /** L'entrée du mode Atelier montrée au centre. */
  atelierEntree: Entree;
  /** L'agent dont la page est ouverte, et la partie montrée en grand ; `null` : sa page entière. */
  atelierAgent: { cwd: string; partie: PartieAgent | null } | null;
  /** Le dernier relevé des vérifications (lire ne lance rien) : les pastilles du sommaire, l'accueil, l'entretien. */
  monitoring: MonitoringReport | null;
  /** La dernière mesure des agents demandée depuis cet écran (une trentaine de secondes) ; `null` : pas encore demandée. */
  sante: HarnaisHealthReport | null;
  /** Les vérifications lancées d'ici, l'une après l'autre ; `null` quand rien ne tourne. */
  verification: { noms: string[]; fait: number; total: number } | null;
  /** Par nom : pourquoi la dernière vérification lancée d'ici n'a pas abouti. */
  verifErreurs: Record<string, string>;
  /** Les mises à jour demandées d'ici : la file, les échecs, ce qui est fait tant que la page reste ouverte. */
  suiviMaj: SuiviMaj;
  /** Met ces agents à la version montrée, l'un après l'autre. Aucun ne redémarre. */
  mettreAJour: (cwds: string[]) => Promise<void>;
  /** Redémarre, un agent après l'autre, leurs sessions restées sur l'ancienne version ; leur conversation reprend. */
  redemarrerAgents: (cwds: string[]) => Promise<void>;
  /** On quitte la page : « à jour » a été lu. */
  oublierMajFaites: () => void;
  /** Après une mise à jour ou un redémarrage : la vérification des versions, seule, si le paquet la porte. */
  reverifierVersions: () => Promise<void>;
  /** Lance ces vérifications l'une après l'autre, puis la mesure des agents si on la demande. */
  verifier: (noms: string[], sante?: boolean) => Promise<void>;
  /** Le dernier inventaire et le dernier état de la sauvegarde ; `null` tant qu'ils ne sont pas lus. */
  sauvegardeInventaire: SauvegardeReport | null;
  /** La liste montrée est la dernière gardée, sa relecture est en cours. */
  sauvegardeRelit: boolean;
  sauvegardeEtat: SauvegardeEtat | null;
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
  tab: Tab;
  /** L'écran de départ ouvre une conversation (sinon une session de code). */
  draftChat: boolean;
  /** Démarre une nouvelle session de code, ou une nouvelle conversation. */
  start: (chat: boolean) => void;
  /** Les pages écrites par les agents ; `null` tant qu'on ne les a pas demandées. */
  pages: PageEntry[] | null;
  /** Le service range encore les anciennes sessions : la liste des pages n'est pas complète. */
  pagesPartielles: boolean;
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
  /** Ce que l'humain vient de faire et que le service n'a pas encore redit : posé par-dessus le fil, jamais dedans. */
  prevus: Record<string, Prevu>;
  /** Le texte d'un envoi refusé vient de revenir au brouillon de cette session : la saisie le relit. */
  saisieRendue: { id: string; n: number } | null;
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
  /** Le modèle choisi pour les nouvelles sessions d'un agent, par fournisseur et par dossier (page de l'agent, dans l'Atelier). */
  modeles: Record<string, string>;
  /** Le modèle ou le mode des nouvelles sessions de ce dossier ; `null` rend le choix au service. */
  choisirDepart: (provider: ProviderId, cwd: string, patch: { mode?: string | null; model?: string | null }) => void;
  /** Oublie le mode retenu pour ce fournisseur dans ce dossier. */
  forgetMode: (provider: ProviderId, cwd: string) => void;
  /** Donne un nom à une session. */
  rename: (id: string, title: string) => Promise<void>;
  /** Range une session aux archives, ou l'en ressort. */
  archive: (id: string, on: boolean) => Promise<void>;
  /** Garde une session en tête de la liste, ou l'y retire. */
  pin: (id: string, on: boolean) => Promise<void>;
  /** Cherche dans ce qui s'est dit, toutes sessions confondues. */
  search: (query: string) => Promise<{ hits: SearchHit[]; partiel: boolean }>;
  /** Passe à la session d'avant ou d'après dans la barre latérale. */
  step: (delta: 1 | -1) => void;
  /** La prochaine session travaillera dans une copie isolée du dépôt, sur sa branche. */
  draftIsolate: boolean;
  /** Le nom de la machine où tournent les agents, dit par le service. */
  machine: string | null;
  /** Le panneau de droite : les détails de la session, ses modifications, ou un de ses fichiers. */
  panel: Panel;
  /** La question ouverte choisie dans le panneau « Questions en attente » : la carte la montre au lieu de la première. */
  askFocus: string | null;
  /** La question à déplier en ouvrant le Backlog. */
  backlogVise: string | null;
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
  /** Les fichiers ouverts dans le panneau d'aperçu, à droite. */
  openFiles: string[];
  activeFile: string | null;
  centerLayout: CenterLayout;
  /** Le fichier ouvert couvre tout l'écran, jusqu'à sa fermeture. */
  apercuPlein: boolean;
  setApercuPlein: (oui: boolean) => void;
  setCenterLayout: (l: CenterLayout) => void;
  /** Ouvre un fichier dans le panneau d'aperçu. */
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
  joindre: { sessionId: string; path?: string; n: number } | null;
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
  /** Le sous-agent (ou la commande) ouvert à la place du suivi, et sa session ; `arret` : son arrêt attend d'être confirmé. */
  paralleleVu: { sid: string; id: string; arret?: true } | null;
  /** Ouvre la barre sur un sous-agent ou une commande ; `null` : sur le suivi. */
  voirParallele: (id: string | null, arret?: boolean) => void;
  /** Arrête un sous-agent, lui seul : son agent et les autres continuent. */
  arreterSousAgent: (id: string) => void;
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
  /** `sansLancer` : la commande s'écrit dans le terminal, l'humain la valide. */
  runCommand: (sessionId: string, command: string, sansLancer?: boolean) => Promise<void>;
  sidebar: boolean;
  theme: Theme;
  compact: boolean;
  ctrlEnter: boolean;
  logo: Logo;
  notice: string | null;
  boot: () => Promise<void>;
  /** Les sessions affichées sont celles du poste choisi ; `false` entre deux postes, le temps de les lire. */
  sessionsLues: boolean;
  login: (token: string) => Promise<boolean>;
  logout: () => Promise<void>;
  select: (id: string | null) => void;
  /** Envoie un message, avec ses images ; pendant un tour, il attend la fin du tour. */
  /** `true` quand le message est confié au service ; `false` s'il n'est pas parti (la raison s'affiche). */
  /** `maintenant` : sans attendre la fin du tour, comme l'éclair de la file. */
  send: (text: string, images?: ImageInput[], maintenant?: boolean) => Promise<boolean>;
  /** Retire un message en attente. */
  unqueue: (queueId: string) => void;
  /** Modifie le texte d'un message en attente. */
  /** `keep` : les images déjà jointes qu'on garde, dans l'ordre (absent : toutes) ; `images` : les nouvelles. */
  editQueued: (queueId: string, text: string, keep?: string[], images?: { mimeType: string; data: string; name?: string }[]) => boolean;
  /** Déplace un message dans la file d'attente. */
  moveQueued: (queueId: string, toIndex: number) => void;
  /** Passe un message en tête de file et l'envoie immédiatement (interrompt le tour en cours si besoin). */
  sendQueuedNow: (queueId: string) => void;
  /** Met en pause ou reprend l'envoi automatique de la file d'attente. */
  pauseQueue: (paused: boolean) => void;
  /** La case d'un message en attente : il part avec les autres cochés, ou seul. */
  setQueuedTogether: (queueId: string, ensemble: boolean) => void;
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
  /** Prend ce compte pour les nouveaux agents ; « tous » : ceux qui existent le suivent aussi, à leur prochain message. */
  activateAccountProfile: (id: string, agents: SuiteCompte) => Promise<string | null>;
  /** Le compte Claude d'un seul agent ; `null` : il suit celui des nouveaux agents. Un refus s'affiche. */
  choisirCompte: (id: string, compte: string | null) => Promise<string | null>;
  /** Le nom court montré à côté de chaque agent ; vide, celui de son adresse. Rend l'erreur, ou `null`. */
  renommerCompte: (id: string, nom: string) => Promise<string | null>;
  colorerCompte: (id: string, teinte: number | null) => Promise<string | null>;
  probeAccountProfileUsage: (id: string) => Promise<Usage | null>;
  removeAccountProfile: (id: string) => Promise<string | null>;
  /** L'état de connexion de chaque compte ajouté, actif ou non, par id de compte. */
  profileAccounts: Record<string, AccountState>;
  loadProfileAccount: (id: string, fresh?: boolean) => Promise<void>;
  /** Connecte un compte précis sans le rendre actif. */
  profileAccount: (id: string, action: "login" | "code" | "cancel" | "logout", code?: string) => Promise<string | null>;
  /** Inventorie tous les dépôts Git (GitHub, GitLab, Gerrit…) et les agents HUD qui les utilisent. */
  loadGitRepos: () => Promise<GitRepoEntry[]>;
  /** Benchmark & comparateur modèles Claude vs Gemini (avec actualisation live). */
  loadBenchmarks: () => Promise<Charge<BenchmarksPayload>>;
  refreshBenchmarks: () => Promise<Charge<BenchmarksPayload>>;
  /** Enregistre la clé Artificial Analysis côté service (jamais relue par l'écran) et relève aussitôt. */
  saveBenchmarkKey: (key: string) => Promise<{ ok: true; data: BenchmarksPayload } | { ok: false; error: string }>;
  /** Postes HUD distants (ex. Poste distant) accessibles en Remote Control complet depuis ce HUD. */
  remoteHosts: RemoteHostPublic[];
  activeHostId: string | null;
  loadRemoteHosts: () => Promise<void>;
  addRemoteHost: (input: { name: string; url: string; token: string; cfClientId?: string; cfClientSecret?: string; reseauPrive?: boolean }) => Promise<{ ok: true; host: RemoteHostPublic } | { ok: false; error: string }>;
  removeRemoteHost: (id: string) => Promise<void>;
  /** Le nom de ce poste-ci dans la liste ; « Local » tant qu'il n'en a pas. */
  nomIci: string;
  renommerIci: (nom: string) => Promise<string | null>;
  testRemoteHost: (id: string) => Promise<{ ok: boolean; machine?: string; sessionsCount?: number; error?: string; cause?: CausePoste }>;
  switchHost: (id: string | null) => Promise<void>;
  /** Le poste distant choisi qui ne s'ouvre pas, ou pas encore ; `null` sinon. */
  poste: EtatPoste;
  /** Pourquoi le fil du poste distant est coupé, s'il le dit ; `null` sinon. */
  causeFil: CausePoste | null;
  /** Le poste dont les réglages s'ouvrent prêts à modifier. */
  modifierPoste: string | null;
  /** Les réglages des postes s'ouvrent sur le formulaire d'ajout. */
  ajouterPoste: boolean;
  /** Un autre jeton ou accès protégé pour un poste enregistré, gardé seulement s'il l'accepte. */
  changerAcces: (id: string, acces: { name?: string; token?: string; cfClientId?: string; cfClientSecret?: string }) => Promise<{ ok: true } | { ok: false; cause: CausePoste; error: string }>;
  answer: (requestId: string, optionId: string) => void;
  /** Répond à une question de l'agent ; `null` l'écarte. */
  /** `true` quand la réponse est confiée au service. */
  reply: (requestId: string, answers: AnswerInput[] | null) => boolean;
  /** Une réponse gardée mais jamais partie repart telle quelle. */
  renvoyerReponse: (sessionId: string, requestId: string) => Promise<void>;
  cancel: () => void;
  /** Les interruptions demandées, et quand, jusqu'à ce que l'agent s'arrête. */
  arrets: Record<string, number>;
  setMode: (mode: string) => void;
  setModel: (model: string) => void;
  /** Change un réglage de la session : l'effort de réflexion, le mode rapide… */
  setOption: (option: string, value: string) => void;
  remove: (id: string) => Promise<void>;
  git: (id: string) => Promise<GitState | null>;
  set: (patch: Partial<Pick<State, "draftProvider" | "draftCwd" | "draftIsolate" | "panel" | "askFocus" | "backlogVise" | "joindre" | "arbo" | "sidebar" | "theme" | "compact" | "ctrlEnter" | "logo" | "notice" | "tab" | "sheet" | "importSource" | "atelierEntree" | "atelierAgent" | "reglagesAgent" | "poste" | "modifierPoste" | "ajouterPoste">>) => void;
};

export type Panel = null | "rail" | "files" | "diff" | "git" | "file" | "terminal" | "plan";
export type CenterLayout = Place;
function readCenterLayout(): CenterLayout {
  try {
    return lisPlace(localStorage.getItem(CLE_PLACE));
  } catch {
    return lisPlace(null);
  }
}

/** Sur un écran large, les détails de la session restent ouverts tant qu'on ne les a pas fermés. */
export const railByDefault = (): Panel => (typeof window !== "undefined" && window.innerWidth >= 1200 && pref<boolean>("rail", true) ? "rail" : null);

/** Les parties de la page d'un agent qui s'ouvrent en grand. */
export type PartieAgent = "consignes" | "retenu" | "travail" | "documents" | "outils";

/** Le modèle et le mode retenus pour les nouvelles sessions de ce dossier. */
const depart = (provider: ProviderId, cwd: string): { mode?: string; model?: string } => {
  const { modes, modeles } = useStore.getState();
  const cle = modeKey(provider, cwd);
  return { ...(modes[cle] ? { mode: modes[cle] } : {}), ...(modeles[cle] ? { model: modeles[cle] } : {}) };
};

export const pref = <T>(key: string, fallback: T): T => {
  try {
    const v = localStorage.getItem("cockpit." + key);
    return v === null ? fallback : (JSON.parse(v) as T);
  } catch {
    return fallback;
  }
};
export const keep = (key: string, value: unknown) => {
  try {
    localStorage.setItem("cockpit." + key, JSON.stringify(value));
  } catch {
    /* navigation privée : la préférence vaut pour la visite */
  }
};

const LOCAL_ONLY_API = /^\/api\/(hosts(?:\/|$)|login$|logout$|push(?:\/|$)|health$|apparence$)/; // le logo : celui de ce poste, ses icônes

/** Réécrit une URL `/api/...` ou `/preview/...` vers le proxy du poste distant actif (Remote Control). */
export function remoteUrl(path: string, hostId: string | null = useStore.getState().activeHostId): string {
  if (!hostId) return path;
  if (path.startsWith("/api/") && !LOCAL_ONLY_API.test(path)) return `/api/host/${encodeURIComponent(hostId)}/${path.slice(5)}`;
  if (path.startsWith("/preview/")) return `/host-preview/${encodeURIComponent(hostId)}/${path.slice(9)}`;
  return path;
}

/** Le refus d'une demande, avec la cause que le service donne pour un poste distant. */
class RefusApi extends Error {
  readonly cause: unknown;
  constructor(message: string, cause: unknown) {
    super(message);
    this.cause = cause;
  }
}

export async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const url = remoteUrl(path);
  // Le type n'est annoncé qu'avec un corps : un JSON annoncé mais vide est refusé par le service (une suppression, par exemple).
  const r = await fetch(url, { credentials: "same-origin", ...init, headers: { ...(init?.body !== undefined ? { "content-type": "application/json" } : {}), ...(init?.headers ?? {}) } });
  // 401 : la connexion de cet écran à CE service. Un poste distant qui refuse le dit autrement (voir relais-distant.ts).
  if (r.status === 401) {
    useStore.setState({ authed: false });
    throw new Error("connexion requise");
  }
  const body = await r.json().catch(() => ({}));
  if (!r.ok) throw new RefusApi((body as any)?.error ?? "erreur " + r.status, (body as any)?.cause);
  return body as T;
}

/** Le logo choisi, donné au service : la fenêtre, la barre des tâches et les raccourcis le suivent. */
const garderLogo = (logo: Logo) => api("/api/apparence", { method: "PUT", body: JSON.stringify({ logo, choisi: true }) }).catch(() => {});

/** Le logo choisi sur cet écran ; `null` tant que l'humain n'a pas choisi : il suit alors le défaut. */
const choixLogo = () => logoChoisi(pref<unknown>("logo-choisi", null), pref<unknown>("logo", null));

/** À l'ouverture : prendre le logo choisi ailleurs depuis, ou donner le nôtre au service qui n'en a pas. */
async function accorderLogo(): Promise<void> {
  const r = await api<{ logo: unknown }>("/api/apparence").catch(() => null);
  if (!r) return; // un service d'avant, sans réglage gardé : l'écran garde le sien
  const { prendre, donner } = accorder(choixLogo(), r.logo);
  if (prendre) {
    keep("logo-choisi", prendre);
    useStore.setState({ logo: prendre });
  }
  if (donner) await garderLogo(donner);
}

// ── le fil ──────────────────────────────────────────────────────────────
let ws: WebSocket | null = null;
let retry = 0;
let timer: ReturnType<typeof setTimeout> | undefined;
let ping: ReturnType<typeof setInterval> | undefined;

/** L'arrêt demandé a eu lieu, ou un autre message est parti : le bouton redevient celui du tour en cours. */
const FINIT_ARRET = new Set(["turn_complete", "user_message", "error"]);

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
/** Les sessions où un artefact a déjà ouvert le panneau d'office pendant ce tour. */
const ouvertCeTour = new Set<string>();
/** Les sessions où l'humain a fermé le panneau depuis son dernier message : on ne le rouvre pas d'office. */
const fermePar = new Set<string>();

/** Le même fichier déjà ouvert, sous son autre écriture (chemin entier, ou depuis le dossier de la session). */
function dejaOuvert(path: string): string | undefined {
  const { openFiles, activeId, sessions } = useStore.getState();
  const cwd = activeId ? sessions[activeId]?.cwd : undefined;
  const cle = cleFichier(path, cwd);
  return openFiles.find((p) => cleFichier(p, cwd) === cle);
}

/** Un artefact arrive en direct : le panneau s'ouvre de lui-même si rien n'est dérangé (forme de Designer, 28/12). */
function artefactArrive(id: string, montre: string): void {
  const st = useStore.getState();
  const path = (st.activeId === id ? dejaOuvert(montre) : undefined) ?? montre;
  const quoi = ouvertureArtefact(path, {
    regarde: st.activeId === id && document.visibilityState === "visible",
    saisie: lireTexte(id),
    ouverts: st.openFiles,
    dejaCeTour: ouvertCeTour.has(id),
    fermeDepuis: fermePar.has(id),
  });
  if (!quoi) return;
  ouvertCeTour.add(id);
  if (quoi === "ouvrir") st.openFile(path);
  else useStore.setState({ openFiles: [...st.openFiles, path] });
}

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


export type DetailsOutil = { input?: unknown; output?: string; diff?: { path: string; oldText: string | null; newText: string } };
/** Les gros détails d'un outil de l'historique ; `null` s'ils n'ont pas pu être lus. */
export const detailsOutil = (sid: string, ou: DetailsCoupes): Promise<DetailsOutil | null> =>
  api<DetailsOutil>(`/api/sessions/${encodeURIComponent(sid)}/details-outil?${new URLSearchParams(Object.entries(ou).map(([k, v]) => [k, String(v)]))}`).catch(() => null);

/** La fin de ce qu'une commande en arrière-plan a écrit ; `null` : le service ne l'a plus. */
export const sortieCommande = (sid: string, id: string): Promise<{ texte: string; coupee: boolean } | null> =>
  api<{ texte: string; coupee: boolean }>(`/api/sessions/${encodeURIComponent(sid)}/commandes/${encodeURIComponent(id)}`).catch(() => null);

/** Sessions dont le rejeu initial n'est pas encore terminé : ne pas se désabonner en cours de route. */
const replaying = new Set<string>();
/**
 * L'historique d'un fil en cours de chargement, gardé de côté jusqu'à la fin du rejeu : dessiné lot par lot, un long
 * fil sautait 156 fois et bloquait l'écran dix secondes (28/12).
 */
const enAttente = new Map<string, NormalizedEvent[]>();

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

type Bootstrap = { providers: ProviderInfo[]; projects: Project[]; sessions: SessionSummary[]; sections?: Section[]; contextPolicy?: ContextPolicyState; agentPrefs?: AgentPrefs; machine?: string };

/** Ce qu'un poste dit de lui à l'ouverture, rangé pour l'écran. */
function lirePoste(b: Bootstrap, st: State) {
  const provider = b.providers.find((p) => p.id === st.draftProvider && p.available) ?? b.providers.find((p) => p.available);
  return {
    providers: b.providers,
    projects: b.projects,
    sections: Array.isArray(b.sections) ? b.sections : [],
    contextPolicy: b.contextPolicy ?? st.contextPolicy,
    agentPrefs: b.agentPrefs ?? st.agentPrefs,
    machine: typeof b.machine === "string" && b.machine ? b.machine : null,
    sessions: Object.fromEntries(b.sessions.map((s) => [s.id, s])),
    draftProvider: provider?.id ?? st.draftProvider,
    draftCwd: b.projects.some((p) => p.path === st.draftCwd) ? st.draftCwd : (b.projects[0]?.path ?? null),
  };
}

/** Le dernier écran connu de chaque poste : y revenir le montre d'un coup, puis la lecture le met à jour (30/12). */
type EcranPoste = ReturnType<typeof lirePoste> & Partial<Pick<State, "timelines" | "activeId" | "splitId" | "panel" | "accountProfiles" | "profileAccounts" | "usage" | "usages">>;
const ecrans = new Map<string | null, EcranPoste>();

function garderEcran(st: State): void {
  if (!st.sessionsLues || st.poste) return; // jamais lu, ou fermé : rien de sûr à remontrer
  const { providers, projects, sections, contextPolicy, agentPrefs, machine, sessions, draftProvider, draftCwd, timelines, activeId, splitId, accountProfiles, profileAccounts, usage, usages } = st;
  const large = window.innerWidth >= 900; // au téléphone, on revient à la liste
  const panel = st.panel === "rail" ? st.panel : null; // les fichiers ouverts et les terminaux ne se gardent pas
  ecrans.set(st.activeHostId, { providers, projects, sections, contextPolicy, agentPrefs, machine, sessions, draftProvider, draftCwd, timelines, accountProfiles, profileAccounts, usage, usages, ...(large ? { activeId, splitId, panel } : {}) });
}

/** Les postes jamais ouverts se lisent d'avance, un par un, pour que le premier passage soit immédiat lui aussi. */
async function lireDavance(): Promise<void> {
  for (const h of useStore.getState().remoteHosts) {
    const st = useStore.getState();
    if (ecrans.has(h.id) || st.activeHostId === h.id) continue;
    const r = await fetch(`/api/host/${encodeURIComponent(h.id)}/bootstrap`, { credentials: "same-origin" }).catch(() => null);
    // Un poste éteint n'a rien à montrer : c'est en l'ouvrant que l'écran dit pourquoi.
    if (!r?.ok) continue;
    const b = (await r.json()) as Bootstrap;
    if (useStore.getState().authed && !ecrans.has(h.id)) ecrans.set(h.id, lirePoste(b, useStore.getState()));
  }
}

/** Sans réponse à un signe de vie après ce délai, le fil est mort même s'il paraît ouvert. */
const REPONSE_MS = 5000;
/** Un fil qui ne s'ouvre pas : au-delà, on recommence. Le relais d'un poste distant a déjà dit sa cause avant. */
const OUVERTURE_MS = 30_000;
let couper: (() => void) | null = null;
let entendu = 0;
let verif: ReturnType<typeof setTimeout> | undefined;

/** Au retour, un fil peut paraître ouvert et ne plus mener nulle part : on le met à l'épreuve, ou on le refait. */
function verifierFil(): void {
  if (!useStore.getState().authed) return;
  if (!ws || ws.readyState === WebSocket.CLOSING || ws.readyState === WebSocket.CLOSED) {
    clearTimeout(timer);
    retry = 0;
    couper?.();
    clearTimeout(timer);
    return connect();
  }
  const sock = ws;
  const depuis = Date.now();
  say({ type: "ping" });
  clearTimeout(verif);
  verif = setTimeout(() => {
    if (ws !== sock || entendu >= depuis) return;
    retry = 0;
    couper?.();
  }, REPONSE_MS);
}

function connect(): void {
  if (useStore.getState().poste) return; // le poste choisi ne s'ouvre pas : son état a ses propres gestes
  if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) return;
  const proto = location.protocol === "https:" ? "wss:" : "ws:";
  const hostId = useStore.getState().activeHostId;
  const wsPath = hostId ? `/ws/host/${encodeURIComponent(hostId)}` : "/ws";
  const sock = new WebSocket(`${proto}//${location.host}${wsPath}`);
  ws = sock;
  let relie = false;
  let sansReponse = false;
  const ouverture = setTimeout(() => !relie && ws === sock && coupe(1006, ""), OUVERTURE_MS);
  const ouvert = () => {
    relie = true;
    clearTimeout(ouverture);
    retry = 0;
    useStore.setState({ connected: true, causeFil: null });
    revenuDeMaj(hostId ?? ICI);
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
    ping = setInterval(() => {
      // Le signe de vie d'avant n'a rien ramené : ce fil est mort sans l'avoir dit.
      if (sansReponse) return coupe(1006, "");
      sansReponse = say({ type: "ping" });
    }, 25000);
    // Ce qui n'a pas été accusé repart.
    for (const m of unacked.values()) deliver(m);
  };
  // Vers un poste distant, le fil s'ouvre d'abord avec le relais d'ici : on n'est relié que quand le poste répond.
  sock.onopen = () => (hostId ? sock.send(JSON.stringify({ type: "ping" })) : ouvert());
  sock.onmessage = (e) => {
    if (ws !== sock) return; // le fil du poste qu'on vient de quitter
    sansReponse = false;
    entendu = Date.now();
    if (!relie) ouvert();
    onMessage(JSON.parse(String(e.data)) as ServerMessage);
  };
  let fini = false;
  const coupe = (code: number, reason: string) => {
    if (fini) return; // coupé par nous : sa fermeture, plus tard, ne dit plus rien
    fini = true;
    clearTimeout(ouverture);
    useStore.setState({ sentAsks: [] });
    if (ws !== sock) return;
    ws = null;
    sock.close();
    // La connexion de cet appareil est fermée (déconnexion depuis un autre onglet) ou expirée : l'écran redemande le jeton.
    if (code === 4401) useStore.setState({ authed: false });
    // Le poste distant refuse son jeton, même en plein travail : réessayer ne servirait à rien.
    if (code === JETON_REFUSE) useStore.setState({ poste: { etat: "refus", cause: "jeton", detail: "" }, sessions: {} });
    // Les autres causes arrivent par le motif, comme en HTTP. Réseau privé éteint : c'est un geste à faire, l'état du
    // poste le dit. Le reste peut revenir seul : l'écran se rebranche, et son bandeau dit pourquoi.
    const cause = hostId && code === 1011 ? lireCause(reason) : null;
    if (cause === "reseau-eteint") useStore.setState({ poste: { etat: "refus", cause, detail: "" }, sessions: {} });
    useStore.setState({ causeFil: cause });
    replaying.clear();
    // Coupé en plein chargement : ce qui est arrivé est gardé, la reprise repart de là au lieu de tout redemander.
    const timelines = { ...useStore.getState().timelines };
    for (const [id, lu] of enAttente) timelines[id] = reduceAll(lu, timelines[id] ?? emptyTimeline());
    enAttente.clear();
    // Un geste coupé en route n'est peut-être jamais arrivé ; un envoi, lui, repart à la reconnexion.
    const prevus = sansVide(Object.fromEntries(Object.entries(useStore.getState().prevus).map(([id, p]) => [id, retireGestes(p)])));
    useStore.setState({ connected: false, loading: {}, timelines, prevus });
    clearInterval(ping);
    if (useStore.getState().authed) {
      clearTimeout(timer);
      timer = setTimeout(connect, Math.min(8000, 400 * 2 ** retry++));
    }
  };
  sock.onclose = (e) => coupe(e.code, e.reason);
  couper = () => coupe(1006, "");
}

/** Les gestes faits sur chaque compte (connexion, code, annulation) : une lecture partie avant l'un d'eux ne compte plus. */
const gestesCompte = new Map<string, number>();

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

/** L'écran est sous les yeux : HUD derrière une autre fenêtre ne lit rien. Au doigt, être affiché suffit. */
const enVue = () => document.visibilityState === "visible" && (document.hasFocus() || matchMedia("(pointer: coarse)").matches);
/** Ce qu'on regarde est lu, ce qu'on n'avait jamais croisé aussi ; gardé sur l'appareil. */
function look(): void {
  tellRead();
  const st = useStore.getState();
  const next = see(st.seen, Object.values(st.sessions), enVue() ? [st.activeId, st.splitId] : []);
  if (next === st.seen) return;
  useStore.setState({ seen: next });
  keep("vu", next);
}

/** Les listes des autres postes (vue « Tous ») avancent le « pas lu » comme celle d'ici. */
export function noter(sessions: SessionSummary[]): void {
  const st = useStore.getState();
  const next = see(st.seen, sessions, enVue() ? [st.activeId, st.splitId] : []);
  if (next === st.seen) return;
  useStore.setState({ seen: next });
  keep("vu", next);
}

/** Le fil réel avance, et ce qu'on avait prévu s'efface dans le même dessin : ni doublon, ni clignotement. */
function publier(id: string, next: Timeline, events: NormalizedEvent[], avec: Partial<State> = {}): void {
  for (const e of events) if (e.type === "question_resolved") oublier((e.payload as { requestId: string }).requestId);
  const st = useStore.getState();
  const avant = st.prevus[id];
  const apres = confirme(avant, events, next);
  if (next === st.timelines[id] && apres === avant && !Object.keys(avec).length) return;
  useStore.setState({ ...avec, timelines: { ...st.timelines, [id]: next }, ...(apres === avant ? {} : { prevus: sansVide({ ...st.prevus, [id]: apres }) }) });
}
const sansVide = (p: Record<string, Prevu | undefined>): Record<string, Prevu> => Object.fromEntries(Object.entries(p).filter((e): e is [string, Prevu] => Boolean(e[1])));

function prevoirPour(id: string, f: (p: Prevu | undefined) => Prevu | undefined): void {
  const st = useStore.getState();
  const apres = f(st.prevus[id]);
  if (apres !== st.prevus[id]) useStore.setState({ prevus: sansVide({ ...st.prevus, [id]: apres }) });
}

/** Le service a refusé un envoi : sa bulle s'en va, son texte revient en saisie. `false` s'il n'a pas pu y revenir (l'humain a recommencé d'écrire, ou des images y sont jointes). */
function refuse(clientId: string, sessionId: string | undefined, images: boolean): boolean {
  const st = useStore.getState();
  const id = sessionId ?? Object.keys(st.prevus).find((k) => st.prevus[k]!.envois.some((e) => e.clientId === clientId));
  const envoi = id && st.prevus[id]?.envois.find((e) => e.clientId === clientId);
  if (!id || !envoi) return false;
  prevoirPour(id, (p) => retireEnvoi(p, clientId));
  if (images || lireTexte(id)) return false;
  ecrireTexte(id, envoi.bulle.text);
  useStore.setState({ saisieRendue: { id, n: (st.saisieRendue?.n ?? 0) + 1 } });
  return true;
}

/** Fait un geste sur la file : montré tout de suite, confié au service. S'il ne le fait pas sien, le fil réel revient. */
function gesteFile(msg: Extract<ClientMessage, { sessionId: string }>, g: Geste, refus: string): boolean {
  if (!say(msg)) {
    useStore.setState({ notice: refus });
    return false;
  }
  prevoirPour(msg.sessionId, (p) => ajouteGeste(p, g));
  setTimeout(() => prevoirPour(msg.sessionId, (p) => (p?.gestes.includes(g) ? retireGeste(p, g) : p)), GESTE_MS);
  return true;
}
/** Passé ce délai sans que le service ait fait le geste, l'écran remontre ce qui est vrai. */
const GESTE_MS = 15_000;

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
    case "usage":
      useStore.setState(rangerReleve(m.provider, m.usage, st, "actif"));
      break;
    case "usage_compte":
      useStore.setState(rangerReleve(m.provider, m.usage, st, "autre"));
      break;
    case "alerte_conso":
      useAlertes.getState().ajouter(m.alerte);
      break;
    case "session": {
      const before = st.sessions[m.session.id];
      useStore.setState({ sessions: { ...st.sessions, [m.session.id]: m.session }, ...(m.session.status === "running" ? {} : { arrets: sansArret(st.arrets, m.session.id) }) });
      look();
      if (m.session.status === "waiting_permission" && before?.status !== "waiting_permission") notify(m.session, "attend ton autorisation");
      else if (m.session.status === "waiting_question" && before?.status !== "waiting_question") notify(m.session, "te pose une question");
      else if (before?.status === "running" && m.session.status === "idle") notify(m.session, "a terminé");
      break;
    }
    case "event": {
      const id = m.event.sessionId;
      const tl = st.timelines[id] ?? emptyTimeline();
      publier(id, reduce(tl, m.event), [m.event]);
      if (m.event.type === "turn_complete") ouvertCeTour.delete(id);
      if (FINIT_ARRET.has(m.event.type)) useStore.setState((s) => ({ arrets: sansArret(s.arrets, id) }));
      const art = m.event.payload as { path?: unknown } | null;
      if (m.event.type === "artifact" && typeof art?.path === "string") artefactArrive(id, art.path);
      if (m.event.type === "error" && useStore.getState().sentAsks.length) useStore.setState({ sentAsks: [] });
      break;
    }
    case "events": {
      if (!m.events.length) break;
      const id = m.sessionId;
      if (replaying.has(id)) {
        const lu = enAttente.get(id);
        if (lu) for (const e of m.events) lu.push(e);
        else enAttente.set(id, m.events.slice());
        break;
      }
      const tl = st.timelines[id] ?? emptyTimeline();
      publier(id, reduceAll(m.events, tl), m.events);
      if (m.events.some((e) => FINIT_ARRET.has(e.type))) useStore.setState((s) => ({ arrets: sansArret(s.arrets, id) }));
      // Le service n'a pas pu passer une réponse : sa carte revient.
      if (m.events.some((e) => e.type === "error")) useStore.setState({ sentAsks: [] });
      break;
    }
    case "error": {
      useStore.setState({ sentAsks: [] });
      if (m.requestId) motiver(m.requestId, m.message);
      const envoi = m.clientId ? (unacked.get(m.clientId) ?? sent.get(m.clientId)) : undefined;
      useStore.setState({ notice: m.message });
      if (m.clientId) {
        // À un seul endroit : revenu en saisie, ou gardé au bas du fil avec « Renvoyer ».
        const rendu = refuse(m.clientId, m.sessionId, Boolean(envoi?.images?.length));
        if (rendu) dropEnvoi(m.clientId);
        else if (envoi) {
          unacked.set(envoi.clientId, { ...envoi, refused: m.message });
          publish();
        }
      } else if (m.sessionId) prevoirPour(m.sessionId, retireGestes);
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
      const lu = enAttente.get(m.sessionId);
      enAttente.delete(m.sessionId);
      const { [m.sessionId]: charge, ...loading } = st.loading;
      // Le fil et la fin du chargement paraissent ensemble, en un seul dessin.
      if (lu) publier(m.sessionId, reduceAll(lu, st.timelines[m.sessionId] ?? emptyTimeline()), lu, charge ? { loading } : {});
      else if (charge) useStore.setState({ loading });
      // Si l'utilisateur a changé d'écran pendant le chargement, on libère maintenant que tout est en cache.
      if (!watched({ active: st.activeId, split: st.splitId }).includes(m.sessionId)) {
        say({ type: "unsubscribe", sessionId: m.sessionId });
      }
      break;
    }
    case "pong":
      break;
    case "arret":
      annoncerMaj(m.relais ? ICI : (st.activeHostId ?? ICI));
      break;
  }
}

/** Une notification du système, seulement quand l'écran n'est pas regardé. */
function notify(s: SessionSummary, what: string): void {
  if (typeof Notification === "undefined" || Notification.permission !== "granted") return;
  const st = useStore.getState();
  if (document.visibilityState === "visible" && (st.activeId === s.id || st.splitId === s.id)) return;
  try {
    const n = new Notification(s.title, { body: `${{ claude: "Claude", antigravity: "Antigravity", opencode: "OpenCode" }[s.provider]} ${what}`, tag: s.id });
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
  window.addEventListener("focus", look);
  document.addEventListener("visibilitychange", () => {
    look();
    if (document.visibilityState === "visible" && useStore.getState().authed) {
      const id = useStore.getState().activeId;
      if (id) void clearNotifications(id);
      // Écran quitté un moment : la jauge montrait encore le relevé d'avant, jusqu'à cinq minutes de plus.
      void useStore.getState().loadUsage();
    }
  });
  // Une notification touchée alors que l'écran était déjà ouvert : le service de fond dit quelle session ouvrir.
  const openAsked = (data: unknown) => {
    const d = data as { type?: string; sessionId?: string; host?: string | null } | null;
    if (d?.type !== "open-session" || typeof d.sessionId !== "string") return;
    const id = d.sessionId;
    // Elle peut être sur un autre poste que celui affiché : on y va d'abord. Sans poste dit, elle est d'ici.
    void useStore.getState().switchHost(d.host ?? null).then(() => {
      if (useStore.getState().sessions[id]) useStore.getState().select(id);
    });
  };
  navigator.serviceWorker?.addEventListener("message", (e) => openAsked(e.data));
  // L'application de bureau le dit par la fenêtre elle-même ; une page dans un cadre (autre origine) n'est pas écoutée.
  window.addEventListener("message", (e) => {
    if (e.origin === location.origin && e.source === window) openAsked(e.data);
  });
  surRetour(verifierFil);
  window.addEventListener("online", verifierFil);
}

const TABS: Tab[] = ["code", "chat", "pages", "atelier"];
const firstTab = pref<Tab>("onglet", "code");

let usageTimer: ReturnType<typeof setInterval> | undefined;

/** Le rang du dernier choix d'agents envoyé : seule sa réponse se montre. */
let choixEnVol = 0;
/** Un seul suivi de la fenêtre d'envoi à la fois. */
let envoiSuivi = false;

/**
 * Les comptes relus ; les jauges suivent si l'actif a changé. `hote` : le poste qui répond. Le compte principal porte le
 * même identifiant partout : un relevé du poste qu'on vient de quitter se rangeait sous celui du poste ouvert (30/12/2026).
 */
const poserComptes = ({ active, profiles, usages }: AccountProfilesView, hote: string | null): void => {
  if (useStore.getState().activeHostId !== hote) return;
  useStore.setState({ accountProfiles: { active, profiles, usages }, ...suivreActif(useStore.getState().usages, { active, usages }) });
};

export const useStore = create<State>((set, get) => ({
  usage: null,
  usages: {},
  contextPolicy: null,
  releves: {},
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
  importSource: "claude",
  atelierEntree: lireEntree(pref<unknown>("atelier-entree", "accueil")),
  reglagesAgent: null,
  atelierAgent: null,
  monitoring: null,
  sante: null,
  verification: null,
  verifErreurs: {},
  suiviMaj: SANS_SUIVI,
  mettreAJour: async (cwds) => {
    const voulue = get().harnais?.version;
    if (get().suiviMaj.maj || !voulue || !cwds.length) return;
    const hote = get().activeHostId;
    const ici = () => get().activeHostId === hote;
    const suivre = (p: Partial<SuiviMaj>) => set({ suiviMaj: { ...get().suiviMaj, ...p } });
    const echecs = { ...get().suiviMaj.echecs };
    for (const c of cwds) delete echecs[c];
    suivre({ maj: { cwds, fait: 0 }, echecs });
    for (const [i, cwd] of cwds.entries()) {
      const r = await api<MajAgentResult>("/api/harnais/agent/maj", { method: "POST", body: JSON.stringify({ cwd, voulue, suite: i > 0 }) }).catch((e): MajAgentResult => ({ ok: false, apres: null, raison: (e as Error).message }));
      if (!ici()) return;
      const m = get().suiviMaj;
      suivre({ maj: { cwds, fait: i + 1 }, ...(r.ok ? { faits: [...m.faits.filter((x) => x !== cwd), cwd] } : { echecs: { ...m.echecs, [cwd]: r.raison ?? "raison inconnue" } }) });
    }
    // Le registre relu d'abord : la ligne passe d'un état à l'autre sans revenir en arrière.
    await get().loadHarnais();
    if (!ici()) return;
    suivre({ maj: null });
    void get().reverifierVersions();
  },
  redemarrerAgents: async (cwds) => {
    const hote = get().activeHostId;
    const ici = () => get().activeHostId === hote;
    const suivre = (f: (m: SuiviMaj) => Partial<SuiviMaj>) => set({ suiviMaj: { ...get().suiviMaj, ...f(get().suiviMaj) } });
    const file = cwds.filter((c) => !get().suiviMaj.redemarre.includes(c));
    if (!file.length) return;
    suivre((m) => ({ redemarre: [...m.redemarre, ...file] }));
    for (const cwd of file) {
      const a = get().harnais?.agents.find((x) => x.cwd === cwd);
      let neuve: string | null = null;
      let rate: string | null = null;
      // Il s'est mis au travail pendant que les autres redémarraient : sa ligne le dira, on n'y touche pas.
      const ids = a && !sessionsPrises(a, get().sessions).length ? (a.aRedemarrer ?? []) : [];
      for (const id of ids) {
        try {
          const r = await api<{ reprise: boolean }>(`/api/sessions/${id}/redemarrer`, { method: "POST" });
          if (!r.reprise) neuve = id;
        } catch (e) {
          rate = `Redémarrage impossible : ${(e as Error).message}`;
        }
        if (!ici()) return;
      }
      await get().loadHarnais();
      if (!ici()) return;
      suivre((m) => ({
        redemarre: m.redemarre.filter((x) => x !== cwd),
        ...(ids.length && !rate ? { faits: [...m.faits.filter((x) => x !== cwd), cwd], relances: [...m.relances.filter((x) => x !== cwd), cwd] } : {}),
        ...(neuve ? { neuves: { ...m.neuves, [cwd]: neuve } } : {}),
      }));
      if (rate) set({ notice: rate });
    }
    void get().reverifierVersions();
  },
  oublierMajFaites: () => {
    const m = get().suiviMaj;
    if (m.faits.length) set({ suiviMaj: { ...m, faits: [], relances: [], neuves: {} } });
  },
  reverifierVersions: async () => {
    // Le dernier relevé date d'avant le geste : il dirait encore l'ancienne version.
    if (get().monitoring?.liste.some((v) => v.nom === "versions" && v.livree)) await get().verifier(["versions"]);
  },
  sauvegardeRelit: false,
  sauvegardeInventaire: null,
  sauvegardeEtat: null,
  verifier: async (noms, sante = false) => {
    // Une seule file à la fois : chaque vérification lit tout le poste.
    if (get().verification) return;
    const hote = get().activeHostId;
    const ici = () => get().activeHostId === hote;
    const total = noms.length + (sante ? 1 : 0);
    const erreurs = { ...get().verifErreurs };
    for (const n of noms) delete erreurs[n];
    set({ verification: { noms, fait: 0, total }, verifErreurs: erreurs });
    try {
      for (const [i, nom] of noms.entries()) {
        const res = await get().lancerVerification(nom);
        if (!ici()) return;
        if (!res.ok) set({ verifErreurs: { ...get().verifErreurs, [nom]: res.error } });
        await get().loadMonitoring();
        if (!ici()) return;
        set({ verification: { noms, fait: i + 1, total } });
      }
      if (sante) await get().loadSante();
    } finally {
      if (ici()) set({ verification: null });
    }
  },
  accountProfiles: null,
  loadAccountProfiles: async () => {
    const hote = get().activeHostId;
    try {
      const r = await api<AccountProfilesView>("/api/account-profiles");
      poserComptes(r, hote);
    } catch {
      /* ignore */
    }
  },
  addAccountProfile: async (input) => {
    const hote = get().activeHostId;
    try {
      const r = await api<AccountProfilesView & { profile: AccountProfileItem }>("/api/account-profiles", {
        method: "POST",
        body: JSON.stringify(input),
      });
      poserComptes(r, hote);
      return { ok: true as const, id: r.profile.id };
    } catch (e) {
      return { ok: false as const, error: (e as Error).message };
    }
  },
  choisirCompte: async (id, compte) => {
    try {
      const s = await api<SessionSummary>(`/api/sessions/${encodeURIComponent(id)}/compte`, { method: "POST", body: JSON.stringify({ compte }) });
      set({ sessions: { ...get().sessions, [id]: s } });
      return null;
    } catch (e) {
      set({ notice: `Le compte n'a pas changé : ${(e as Error).message}` });
      return (e as Error).message;
    }
  },
  activateAccountProfile: async (id, agents) => {
    const hote = get().activeHostId;
    try {
      const r = await api<AccountProfilesView & { agents?: { terminal: string[] } }>(`/api/account-profiles/${encodeURIComponent(id)}/activate`, {
        method: "POST",
        body: JSON.stringify({ agents }),
      });
      poserComptes(r, hote);
      const restent = r.agents?.terminal ?? [];
      if (restent.length) set({ notice: resteAuTerminal(restent) });
      void get().loadUsage(true);
      return null;
    } catch (e) {
      return (e as Error).message;
    }
  },
  colorerCompte: async (id, teinte) => {
    const hote = get().activeHostId;
    try {
      poserComptes(await api<AccountProfilesView>(`/api/account-profiles/${encodeURIComponent(id)}/teinte`, { method: "POST", body: JSON.stringify({ teinte }) }), hote);
      return null;
    } catch (e) {
      return (e as Error).message;
    }
  },
  renommerCompte: async (id, nom) => {
    const hote = get().activeHostId;
    try {
      poserComptes(await api<AccountProfilesView>(`/api/account-profiles/${encodeURIComponent(id)}/nom`, { method: "POST", body: JSON.stringify({ nom }) }), hote);
      return null;
    } catch (e) {
      return (e as Error).message;
    }
  },
  probeAccountProfileUsage: async (id) => {
    const hote = get().activeHostId;
    try {
      const r = await api<{ profileId: string; usage: Usage; usages: Record<string, Usage> }>(
        `/api/account-profiles/${encodeURIComponent(id)}/usage`,
        { method: "POST", body: "{}" },
      );
      const cur = get().accountProfiles;
      if (cur && get().activeHostId === hote) set({ accountProfiles: { ...cur, usages: r.usages } });
      return r.usage;
    } catch {
      return null;
    }
  },
  removeAccountProfile: async (id) => {
    const hote = get().activeHostId;
    try {
      const r = await api<AccountProfilesView>(`/api/account-profiles/${encodeURIComponent(id)}`, { method: "DELETE" });
      poserComptes(r, hote);
      return null;
    } catch (e) {
      return (e as Error).message;
    }
  },
  profileAccounts: {},
  loadProfileAccount: async (id, fresh) => {
    const hote = get().activeHostId;
    const gestes = gestesCompte.get(id) ?? 0;
    try {
      const s = await api<AccountState>(`/api/account-profiles/${encodeURIComponent(id)}/account` + (fresh ? "?fresh=1" : ""));
      // Une réponse arrivée après un changement de poste parle d'un autre poste.
      if (get().activeHostId !== hote) return;
      // Une lecture partie avant un geste sur ce compte dit l'état d'avant : la rendre effacerait la connexion en cours.
      if ((gestesCompte.get(id) ?? 0) !== gestes) return;
      set({ profileAccounts: { ...get().profileAccounts, [id]: s } });
    } catch {
      /* le service ne répond pas : on garde le dernier état */
    }
  },
  profileAccount: async (id, action, code) => {
    const geste = () => gestesCompte.set(id, (gestesCompte.get(id) ?? 0) + 1);
    geste();
    try {
      const s = await api<AccountState>(`/api/account-profiles/${encodeURIComponent(id)}/${action}`, {
        method: "POST",
        body: JSON.stringify(action === "code" ? { code } : {}),
      });
      geste();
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
  loadBenchmarks: () => chargeBenchmark(() => api<BenchmarksPayload>("/api/benchmarks")),
  refreshBenchmarks: () => chargeBenchmark(() => api<BenchmarksPayload>("/api/benchmarks/refresh", { method: "POST", body: "{}" })),
  saveBenchmarkKey: async (key) => {
    try {
      return { ok: true as const, data: await api<BenchmarksPayload>("/api/benchmarks/key", { method: "PUT", body: JSON.stringify({ key }) }) };
    } catch (e) {
      return { ok: false as const, error: (e as Error).message };
    }
  },
  remoteHosts: [],
  nomIci: "Local",
  renommerIci: async (name) => {
    try {
      const r = await api<{ ici: string | null }>("/api/hosts/ici", { method: "PATCH", body: JSON.stringify({ name }) });
      set({ nomIci: r.ici ?? "Local" });
      return null;
    } catch (e) {
      return (e as Error).message;
    }
  },
  activeHostId: null,
  loadRemoteHosts: async () => {
    try {
      const r = await api<{ hosts: RemoteHostPublic[]; ici?: string | null }>("/api/hosts");
      set({ remoteHosts: r.hosts ?? [], nomIci: r.ici ?? "Local" });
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
    ecrans.delete(id);
  },
  testRemoteHost: async (id) => {
    try {
      return await api<{ ok: boolean; machine?: string; sessionsCount?: number; error?: string; cause?: CausePoste }>(`/api/hosts/${encodeURIComponent(id)}/test`, {
        method: "POST",
        body: "{}",
      });
    } catch (e) {
      return { ok: false, error: (e as Error).message };
    }
  },
  poste: null,
  causeFil: null,
  modifierPoste: null,
  ajouterPoste: false,
  changerAcces: async (id, acces) => {
    try {
      const r = await api<{ ok: boolean; cause?: unknown; error?: string; hosts?: RemoteHostPublic[] }>(`/api/hosts/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify(acces) });
      if (r.ok) {
        if (r.hosts) set({ remoteHosts: r.hosts });
        return { ok: true as const };
      }
      return { ok: false as const, cause: lireCause(r.cause), error: r.error ?? "" };
    } catch (e) {
      return { ok: false as const, cause: "autre" as const, error: (e as Error).message };
    }
  },
  switchHost: async (id) => {
    if (get().activeHostId === id) return;
    garderEcran(get());
    const connu = ecrans.get(id);
    clearTimeout(timer);
    clearInterval(ping);
    replaying.clear();
    enAttente.clear();
    const prev = ws;
    ws = null;
    try {
      prev?.close();
    } catch {
      /* ignore */
    }
    set({
      activeHostId: id,
      poste: id && !connu ? { etat: "connexion" } : null,
      causeFil: null,
      connected: false,
      sessionsLues: Boolean(connu),
      sessions: {},
      timelines: {},
      prevus: {},
      loading: {},
      activeId: null,
      splitId: null,
      sections: [],
      projects: [],
      pages: null,
  pagesPartielles: false,
      harnais: null,
      // L'Atelier aussi : ses agents, ses relevés et sa sauvegarde sont ceux de l'autre machine.
      atelierAgent: null,
      atelierEntree: lireEntree(get().atelierEntree),
      monitoring: null,
      sante: null,
      verification: null,
      verifErreurs: {},
      suiviMaj: SANS_SUIVI,
      sauvegardeInventaire: null,
      sauvegardeEtat: null,
      // Les comptes sont ceux de la machine qu'on quitte.
      accountProfiles: null,
      profileAccounts: {},
      usage: null,
      usages: {},
      viewing: null,
      openFiles: [],
      activeFile: null,
      panel: null,
      releves: {},
      terminals: {},
      termActive: {},
      notice: null,
      ...connu,
    });
    await get().boot();
  },
  loadUsage: async (fresh = false) => {
    const hote = get().activeHostId;
    try {
      const data = await api<MultiUsage>("/api/usage" + (fresh ? "?fresh=1" : ""));
      if (get().activeHostId !== hote) return;
      // Le compte actif a pu changer pendant le relevé : chacun se range sous le sien.
      for (const [p, u] of Object.entries(data.providers ?? { claude: data })) set(rangerReleve(p as ProviderId, u, get()));
    } catch {
      /* le service ne répond pas : la jauge garde son dernier relevé */
    }
  },
  bascules: {},
  switchProvider: async (id, provider, force = false) => {
    set({ bascules: { ...get().bascules, [id]: provider } });
    try {
      const s = await api<SessionSummary>(`/api/sessions/${id}/provider`, { method: "POST", body: JSON.stringify({ provider, ...(force ? { force: true } : {}) }) });
      set({ sessions: { ...get().sessions, [id]: s } });
      return null;
    } catch (e) {
      const msg = (e as Error).message;
      set({ notice: msg });
      return msg;
    } finally {
      const { [id]: _faite, ...reste } = get().bascules;
      set({ bascules: reste });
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
  tab: TABS.includes(firstTab) ? firstTab : "code",
  draftChat: firstTab === "chat",
  pages: null,
  pagesPartielles: false,
  start: (chat) => {
    set({ draftChat: chat });
    get().select(null);
  },
  loadPages: async () => {
    try {
      const r = await api<{ pages: PageEntry[]; partiel?: boolean }>("/api/pages");
      set({ pages: r.pages, pagesPartielles: r.partiel === true });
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
  sessionsLues: false,
  providers: [],
  projects: [],
  sessions: {},
  timelines: {},
  prevus: {},
  saisieRendue: null,
  loading: {},
  activeId: null,
  splitId: null,
  seen: pref<Seen>("vu", {}),
  draftProvider: pref<ProviderId>("provider", "claude"),
  draftCwd: pref<string | null>("cwd", null),
  draftIsolate: pref<boolean>("isolate", false),
  modes: pref<Record<string, string>>("modes", {}),
  modeles: pref<Record<string, string>>("modeles", {}),
  choisirDepart: (provider, cwd, patch) => {
    const cle = modeKey(provider, cwd);
    const change = (avant: Record<string, string>, v: string | null) => {
      if (v !== null) return rememberMode(avant, cle, v);
      const { [cle]: _parti, ...reste } = avant;
      return reste;
    };
    if (patch.mode !== undefined) {
      const modes = change(get().modes, patch.mode);
      keep("modes", modes);
      set({ modes });
    }
    if (patch.model !== undefined) {
      const modeles = change(get().modeles, patch.model);
      keep("modeles", modeles);
      set({ modeles });
    }
  },
  machine: null,
  panel: null,
  askFocus: null,
  backlogVise: null,
  sentAsks: [],
  arrets: {},
  joindre: null,
  arbo: null,
  picked: { sel: [], anchor: null },
  pickRow: (id, h, order) => {
    const p = pick(get().picked, id, h, order, get().activeId);
    // Le panneau de la sélection est à droite : on l'ouvre s'il était fermé, à la place d'un fichier ouvert.
    if (p.sel.length >= 2 && get().openFiles.length) get().closeAllFiles();
    set({ picked: p, ...(p.sel.length >= 2 && get().activeId && !get().panel ? { panel: "rail" as Panel } : {}) });
  },
  clearPick: () => set({ picked: { sel: [], anchor: null } }),
  viewing: null,
  openFiles: [],
  activeFile: null,
  centerLayout: readCenterLayout(),
  setCenterLayout: (l) => {
    try {
      localStorage.setItem(CLE_PLACE, l);
    } catch {
      /* ignore */
    }
    set({ centerLayout: l, apercuPlein: false });
  },
  apercuPlein: false,
  setApercuPlein: (oui) => set({ apercuPlein: oui }),
  push: null,
  collapsed: pref<string[]>("collapsed", []),
  rangement: readRangement(pref<unknown>("rangement", null)),
  // Au téléphone, la liste des sessions est l'accueil ; elle s'efface quand on en ouvre une.
  sidebar: true,
  theme: pref<Theme>("theme", "auto"),
  compact: pref<boolean>("densite-compacte", false),
  ctrlEnter: pref<boolean>("ctrl-entree", false),
  logo: choixLogo() ?? LOGO_DEFAUT,
  notice: null,

  boot: async () => {
    const hote = get().activeHostId;
    if (hote && get().poste) set({ poste: { etat: "connexion" } });
    try {
      const b = await api<Bootstrap>("/api/bootstrap");
      const st = get();
      if (st.activeHostId !== hote) return; // on a changé de poste pendant la lecture
      const lu = lirePoste(b, st);
      const la = (id: string | null) => (id && lu.sessions[id] ? id : null); // supprimée pendant qu'on était ailleurs
      set({ authed: true, poste: null, sessionsLues: true, ...lu, activeId: la(st.activeId), splitId: la(st.splitId) });
      connect();
      void accorderLogo();
      // La jauge de l'accueil : un relevé tout de suite, puis toutes les cinq minutes tant que l'écran est regardé.
      void get().loadRemoteHosts().then(lireDavance);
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
      if (get().activeHostId !== hote) return;
      // L'échec d'un poste distant est son état à lui : la page de connexion ne vaut que pour ce HUD-ci.
      // Son dernier écran ne vaut plus rien : on ne montre pas des agents dont on ne sait plus l'état.
      ecrans.delete(hote);
      if (hote && get().authed) return set({ sessionsLues: false, sessions: {}, timelines: {}, activeId: null, splitId: null, poste: { etat: "refus", cause: lireCause((e as RefusApi).cause), detail: (e as Error).message } });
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
    set({ authed: false, sessionsLues: false, sessions: {}, timelines: {}, prevus: {}, activeId: null });
  },

  select: (id) => {
    const before = { active: get().activeId, split: get().splitId };
    const after = selectPane(before, id);
    const { leave, join } = subscriptions(before, after);
    for (const x of leave) leaveSession(x);
    // La liste suit la session ouverte : une conversation trouvée par la recherche se montre dans son onglet.
    const kind = id ? get().sessions[id]?.kind : undefined;
    const tab = get().tab;
    // Depuis l'atelier, ouvrir une session ramène à son onglet.
    const follow = kind && (tab === "atelier" || (tab !== "pages" && (kind === "chat") !== (tab === "chat"))) ? { tab: (kind === "chat" ? "chat" : "code") as Tab } : {};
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
    if (id) gesteFile({ type: "unqueue", sessionId: id, queueId }, gesteRetire(queueId), "Le service ne répond pas : message toujours en attente.");
  },
  editQueued: (queueId, text, keep, images = []) => {
    const id = get().activeId;
    return id !== null && gesteFile({ type: "queue_edit", sessionId: id, queueId, text, ...(keep ? { keep } : {}), images, drop: [] }, gesteTexte(queueId, text, keep), "Le service ne répond pas : modification non enregistrée.");
  },
  moveQueued: (queueId, toIndex) => {
    const id = get().activeId;
    if (id) gesteFile({ type: "queue_move", sessionId: id, queueId, toIndex }, gesteRang(queueId, toIndex), "Le service ne répond pas : ordre inchangé.");
  },
  sendQueuedNow: (queueId) => {
    const id = get().activeId;
    if (id) gesteFile({ type: "queue_send_now", sessionId: id, queueId }, gesteRang(queueId, 0), "Le service ne répond pas : envoi immédiat impossible.");
  },
  pauseQueue: (paused) => {
    const id = get().activeId;
    if (id) gesteFile({ type: "queue_pause", sessionId: id, paused }, gestePause(paused), "Le service ne répond pas : état de la file inchangé.");
  },
  setQueuedTogether: (queueId, ensemble) => {
    const id = get().activeId;
    if (id) gesteFile({ type: "queue_together", sessionId: id, queueId, ensemble }, gesteCase(queueId, ensemble), "Le service ne répond pas : case inchangée.");
  },
  clearQueue: () => {
    const id = get().activeId;
    if (id) gesteFile({ type: "queue_clear", sessionId: id }, gesteVide((get().timelines[id]?.queued ?? []).map((q) => q.queueId)), "Le service ne répond pas : file non vidée.");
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

  send: async (text, images = [], maintenant = false) => {
    let id = get().activeId;
    if (id) fermePar.delete(id); // son message : le panneau peut de nouveau s'ouvrir d'office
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
      const { draftProvider, draftCwd, draftIsolate, projects } = get();
      if (!draftCwd) {
        set({ notice: "Choisis d'abord un dossier." });
        return false;
      }
      try {
        const s = await api<SessionSummary>("/api/sessions", { method: "POST", body: JSON.stringify({ provider: draftProvider, cwd: draftCwd, ...depart(draftProvider, draftCwd), ...(draftIsolate && projects.find((p) => p.path === draftCwd)?.git ? { isolate: true } : {}) }) });
        set({ sessions: { ...get().sessions, [s.id]: s } });
        get().select(s.id);
        id = s.id;
      } catch (e) {
        set({ notice: (e as Error).message });
        return false;
      }
    }
    // « /clear » écrit seul : le geste, pas un message ; le fil n'attend pas de le voir revenir.
    const session = get().sessions[id];
    if (session && !images.length && estVider(text, session.provider, session.commands)) {
      const err = await get().viderConversation(id);
      if (err) set({ notice: err });
      return !err;
    }
    const clientId = newClientId();
    sendTracked({ type: "prompt", sessionId: id, text, images, clientId, ...(maintenant ? { now: true } : {}), host: get().activeHostId, at: Date.now() });
    // Sans liaison, il attend sous le fil (« en attente du réseau ») : on ne le montre pas comme parti.
    if (get().connected) prevoirPour(id, (p) => ajouteEnvoi(p, clientId, text, images, maintenant));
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
    if (!ok) {
      const motif = "Le service ne répond pas : réponse non envoyée, elle reste sur la carte.";
      motiver(requestId, motif);
      set({ notice: motif });
    }
    else {
      set({ sentAsks: [...get().sentAsks, requestId] });
      // Ni confirmation ni refus au bout d'une demi-minute : mieux vaut la remontrer.
      setTimeout(() => set({ sentAsks: get().sentAsks.filter((r) => r !== requestId) }), 30_000);
    }
    return ok;
  },
  renvoyerReponse: async (sessionId, requestId) => {
    try {
      await api(`/api/sessions/${sessionId}/answer/resend`, { method: "POST", body: JSON.stringify({ requestId }) });
    } catch (e) {
      set({ notice: `Pas renvoyée : ${(e as Error).message}` });
    }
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
    // Un fichier ouvert tient la place du Suivi : le demander le referme.
    const masque = get().openFiles.length > 0;
    if (masque) get().closeAllFiles();
    const open = masque || get().panel !== "rail";
    keep("rail", open);
    set({ panel: open ? "rail" : null });
  },
  paralleleVu: null,
  voirParallele: (id, arret) => {
    const sid = get().activeId;
    // Le Suivi et le détail d'un sous-agent se montrent à la place du fichier ouvert.
    if (get().openFiles.length) get().closeAllFiles();
    if (sid) set({ panel: "rail", paralleleVu: id ? { sid, id, ...(arret ? { arret: true as const } : {}) } : null });
  },
  arreterSousAgent: (id) => {
    const sid = get().activeId;
    if (sid && !say({ type: "cancel_subagent", sessionId: sid, id })) set({ notice: "Le service ne répond pas : l'arrêt n'est pas parti." });
  },
  cancel: () => {
    const id = get().activeId;
    if (!id) return;
    const etat = etatArret(get().arrets[id], Date.now());
    // Déjà demandé : un second envoi arrêterait le message suivant.
    if (etat === "demande") return;
    // Ouvert dans un terminal, HUD ne peut que redemander.
    const force = etat === "lent" && !get().sessions[id]?.outside;
    if (!say({ type: "cancel", sessionId: id, ...(force ? { force: true as const } : {}) })) return set({ notice: "Le service ne répond pas : l'arrêt n'est pas parti." });
    set({ arrets: { ...get().arrets, [id]: Date.now() } });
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
      const r = await api<{ hits: SearchHit[]; partiel?: boolean }>(`/api/search?q=${encodeURIComponent(query)}`);
      return { hits: r.hits, partiel: r.partiel === true };
    } catch {
      return { hits: [], partiel: false };
    }
  },
  step: (delta) => {
    const st = get();
    const id = neighbor(groupSessions(Object.values(st.sessions), st.projects, st.rangement), st.activeId, delta);
    if (id && id !== st.activeId) st.select(id);
  },
  setModel: (model) => {
    const id = get().activeId;
    const s = id ? get().sessions[id] : undefined;
    if (!id) return;
    const envoyer = () => void say({ type: "set_model", sessionId: id, model });
    if (!s) return envoyer();
    void changerModele({ sessionId: id, jetons: get().timelines[id]?.usage?.used ?? 0, provider: s.provider, models: s.models, actuel: s.model, choisi: model, envoyer, tarifs: async () => { const r = await get().loadBenchmarks(); return r.ok ? r.data.entries : []; } });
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
  loadRepetitions: async (opts = {}) => {
    const q = new URLSearchParams();
    if (opts.cwd) q.set("cwd", opts.cwd);
    if (opts.days) q.set("days", String(opts.days));
    const qs = q.toString();
    return api<HarnaisRepetitionsReport>(`/api/harnais/repetitions${qs ? "?" + qs : ""}`).catch(() => null);
  },
  loadSante: async () => {
    const hote = get().activeHostId;
    const rep = await api<HarnaisHealthReport>("/api/harnais/sante").catch((e): HarnaisHealthReport => ({ etat: "erreur", version: null, racine: null, mesure: null, error: (e as Error).message }));
    if (get().activeHostId === hote) set({ sante: rep });
    return rep;
  },
  loadMonitoring: async () => {
    const hote = get().activeHostId;
    try {
      const rep = await api<MonitoringReport>("/api/harnais/verifications");
      if (get().activeHostId === hote) set({ monitoring: rep });
      return rep;
    } catch (e) {
      return { etat: "erreur", version: null, error: (e as Error).message, liste: [], resultats: {}, illisibles: {}, enCours: {}, cibles: {}, envois: {} };
    }
  },
  lancerVerification: async (nom) => {
    try {
      return await api<{ ok: true; resultat: ResultatVerification }>(`/api/harnais/verifications/${encodeURIComponent(nom)}/lancer`, { method: "POST", body: "{}" });
    } catch (e) {
      return { ok: false, error: (e as Error).message };
    }
  },
  envoyerEcart: async (nom, i, quand) => {
    try {
      return await api<{ ok: true; envoi: EnvoiEcart }>(`/api/harnais/verifications/${encodeURIComponent(nom)}/ecarts/${i}/envoyer`, { method: "POST", body: JSON.stringify({ quand }) });
    } catch (e) {
      return { ok: false, error: (e as Error).message };
    }
  },
  loadSauvegarde: async () => {
    const hote = get().activeHostId;
    const lire = (frais: boolean) => api<SauvegardeReport>("/api/harnais/sauvegarde" + (frais ? "?frais=1" : "")).catch((e): SauvegardeReport => ({ etat: "erreur", version: null, racine: null, inventaire: null, error: (e as Error).message }));
    // Le dernier inventaire gardé tout de suite, puis le frais : la relecture prend une vingtaine de secondes.
    let rep = await lire(false);
    if (get().activeHostId === hote) set({ sauvegardeInventaire: rep });
    if (rep.lu && Date.now() - rep.lu > 60_000) {
      set({ sauvegardeRelit: true });
      const neuf = await lire(true);
      // Une relecture ratée n'efface pas une liste bonne : elle le dit.
      rep = neuf.inventaire ? neuf : { ...rep, error: neuf.error };
      if (get().activeHostId === hote) set({ sauvegardeInventaire: rep });
      set({ sauvegardeRelit: false });
    }
    return rep;
  },
  loadSauvegardeEtat: async () => {
    const hote = get().activeHostId;
    try {
      const e = await api<SauvegardeEtat>("/api/sauvegarde/etat");
      if (get().activeHostId === hote) set({ sauvegardeEtat: e });
      return e;
    } catch (e) {
      return { error: (e as Error).message };
    }
  },
  choisirSauvegarde: async (choix) => {
    const hote = get().activeHostId;
    const avant = get().sauvegardeEtat;
    // La case répond au clic ; le service confirme ensuite, et un refus la remet.
    if (avant) set({ sauvegardeEtat: { ...avant, choix } });
    const n = ++choixEnVol;
    try {
      const e = await api<SauvegardeEtat>("/api/sauvegarde/choix", { method: "PUT", body: JSON.stringify({ choix }) });
      // Un clic plus récent est parti : sa réponse à lui fera foi.
      if (get().activeHostId === hote && n === choixEnVol) set({ sauvegardeEtat: e });
      return e;
    } catch (e) {
      if (get().activeHostId === hote && n === choixEnVol) void get().loadSauvegardeEtat();
      return { error: (e as Error).message };
    }
  },
  preparerSauvegarde: async (go) => {
    try {
      return await api<SauvegardeResultat>("/api/sauvegarde/preparer", { method: "POST", body: JSON.stringify({ go }) });
    } catch (e) {
      return { ok: false, quand: maintenantLocal(), preparation: null, error: (e as Error).message };
    }
  },
  ouvrirEnvoi: async () => {
    const hote = get().activeHostId;
    try {
      await api("/api/sauvegarde/ouvrir", { method: "POST", body: "{}" });
    } catch (e) {
      return (e as Error).message;
    }
    // La fenêtre met une à trois secondes à venir : on l'attend, et on dit si elle ne vient pas.
    for (let i = 0; i < 20 && get().activeHostId === hote; i++) {
      const e = await get().loadSauvegardeEtat();
      if (!("error" in e) && e.fenetre === "ouverte") {
        void get().suivreEnvoi();
        return null;
      }
      await new Promise((r) => setTimeout(r, 500));
    }
    return get().activeHostId === hote ? "La fenêtre d'envoi ne s'est pas ouverte sur le poste." : null;
  },
  suivreEnvoi: async () => {
    if (envoiSuivi) return;
    envoiSuivi = true;
    const hote = get().activeHostId;
    try {
      while (get().activeHostId === hote && get().sauvegardeEtat?.fenetre === "ouverte") {
        await new Promise((r) => setTimeout(r, 2000));
        if (get().activeHostId === hote) await get().loadSauvegardeEtat();
      }
    } finally {
      envoiSuivi = false;
    }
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
  openAgentSession: async (cwd, provider, title, message) => {
    try {
      const s = await api<SessionSummary>("/api/sessions", {
        method: "POST",
        body: JSON.stringify({ provider, cwd, ...depart(provider, cwd), ...(title ? { title } : {}) }),
      });
      const b = await api<{ projects?: Project[] }>("/api/bootstrap").catch(() => null);
      set({ sessions: { ...get().sessions, [s.id]: s }, ...(b?.projects ? { projects: b.projects } : {}), sheet: null, tab: "code" });
      if (message) ecrireTexte(s.id, message);
      get().select(s.id);
      return null;
    } catch (e) {
      return (e as Error).message;
    }
  },
  openTeamSessions: async (members, provider, message) => {
    if (!members.length) return "aucun membre d'équipe à ouvrir";
    try {
      const ordered = [...members].sort((a, b) => Number(Boolean(b.isParent)) - Number(Boolean(a.isParent)));
      const head = ordered[0]!;
      const parent = await api<SessionSummary>("/api/sessions", {
        method: "POST",
        body: JSON.stringify({ provider, cwd: head.cwd, ...depart(provider, head.cwd), title: head.title }),
      });
      const added: Record<string, SessionSummary> = { [parent.id]: parent };
      for (const m of ordered.slice(1)) {
        const child = await api<SessionSummary>("/api/sessions", {
          method: "POST",
          body: JSON.stringify({ provider, cwd: m.cwd, ...depart(provider, m.cwd), title: m.title }),
        });
        added[child.id] = child;
        await get().place(child.id, { parentId: parent.id });
        added[child.id] = { ...child, parentId: parent.id };
      }
      const b = await api<{ projects?: Project[] }>("/api/bootstrap").catch(() => null);
      set({ sessions: { ...get().sessions, ...added }, ...(b?.projects ? { projects: b.projects } : {}), sheet: null, tab: "code" });
      if (message) ecrireTexte(parent.id, message);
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

  openFile: (demande) => {
    const cur = get().openFiles;
    const path = dejaOuvert(demande) ?? demande;
    const next = cur.includes(path) ? cur : [...cur, path];
    set({ openFiles: next, activeFile: path, viewing: path });
  },
  closeFile: (path) => {
    const cur = get().openFiles;
    const idx = cur.indexOf(path);
    const next = cur.filter((p) => p !== path);
    const prevActive = get().activeFile;
    const nextActive = prevActive === path ? (next[Math.min(idx, next.length - 1)] ?? null) : prevActive;
    set({ openFiles: next, activeFile: nextActive, viewing: nextActive, ...(next.length ? {} : { apercuPlein: false }) });
    const id = get().activeId;
    if (!next.length && id) fermePar.add(id);
  },
  closeAllFiles: () => {
    set({ openFiles: [], activeFile: null, viewing: null, apercuPlein: false });
    const id = get().activeId;
    if (id) fermePar.add(id);
  },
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
  runCommand: async (sessionId, command, sansLancer) => {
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
    termInput(t.id, sansLancer ? command : commandKeys(command));
  },
  file: async (id, path) => {
    // Le poste à qui le fichier est demandé : changer de poste pendant la lecture ne change pas son adresse.
    const hote = get().activeHostId;
    return api<FileView>(`/api/sessions/${id}/file?path=${encodeURIComponent(path)}`)
      // L'adresse du fichier est donnée par le service qui le tient : d'un autre poste, elle passe par le relais.
      .then((view) => ({ view: { ...view, raw: remoteUrl(view.raw, hote) } }))
      .catch((e) => ({ error: (e as Error).message }));
  },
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
  loadContext: async (id, fresh = false) => {
    try {
      const releve = lireReleve(await api<unknown>(`/api/sessions/${id}/context${fresh ? "?fresh=1" : ""}`));
      set((s) => ({ releves: { ...s.releves, [id]: releve } }));
      return null;
    } catch (e) {
      return (e as Error).message;
    }
  },
  viderConversation: async (id) => {
    try {
      const r = await api<{ deja?: true }>(`/api/sessions/${id}/vider`, { method: "POST", body: "{}" });
      if (r.deja) set({ notice: "La conversation est déjà vide." });
      return null;
    } catch (e) {
      return (e as Error).message;
    }
  },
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
      if (k in patch) keep(k === "compact" ? "densite-compacte" : k === "ctrlEnter" ? "ctrl-entree" : k === "logo" ? "logo-choisi" : k, patch[k]);
    }
    if (isLogo(patch.logo)) void garderLogo(patch.logo);
    if ("draftProvider" in patch) keep("provider", patch.draftProvider);
    if ("draftCwd" in patch) keep("cwd", patch.draftCwd);
    if ("draftIsolate" in patch) keep("isolate", patch.draftIsolate);
    if ("tab" in patch) keep("onglet", patch.tab);
    if ("atelierEntree" in patch) keep("atelier-entree", patch.atelierEntree);
    set(patch);
  },
}));

// Déconnecté : plus rien des autres postes ne reste en mémoire.
useStore.subscribe((st, avant) => void (!st.authed && avant.authed && ecrans.clear()));

/**
 * Prend ces clés de l'état, et ne redessine que si l'une d'elles change. Jamais `useStore()` nu : le composant
 * se redessinerait à chaque morceau de texte de chaque agent.
 */
export function usePick<K extends keyof State>(...cles: K[]): Pick<State, K> {
  return useStore(useShallow((s) => Object.fromEntries(cles.map((k) => [k, s[k]])) as Pick<State, K>));
}

const FIL_VIDE = emptyTimeline();

/** Le fil d'une session, à chaque morceau de texte : pour ce qui montre ce texte. */
const filVu = (s: State, id: string | null): Timeline => (id ? prevoir(s.timelines[id] ?? FIL_VIDE, s.prevus[id]) : FIL_VIDE);
export const useFil = (id: string | null): Timeline => useStore((s) => filVu(s, id));

/** Le même fil, pour ce qui ne montre pas le texte en train de s'écrire : ne change que quand autre chose change. */
export function useFilCalme(id: string | null): Timeline {
  const vu = useRef<{ id: string | null; tl: Timeline } | null>(null);
  return useStore((s) => {
    const tl = filVu(s, id);
    if (!vu.current || vu.current.id !== id || !memeSaufTexte(vu.current.tl, tl)) vu.current = { id, tl };
    return vu.current.tl;
  });
}
