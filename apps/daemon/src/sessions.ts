// Le chef d'orchestre : il ouvre les sessions, lance l'agent de chacune, lui
// passe les messages, range ce qu'il répond et tient les demandes d'autorisation
// en attente jusqu'à ce que l'humain réponde depuis l'écran.
import { ECOUTE_INIT, versionAnnoncee, versionPrise } from "./version-chargee.ts";
import { gardesActives } from "./gardes.ts";
import { copiePosee, etatOpencode, versionDe } from "./gardes-opencode.ts";
import { findHarnaisRoot, findPython, reglagesIllisibles, runHarnais } from "./harnais.ts";
import type { BrancherGardesResult, HarnaisAgentStatus, HarnaisOpenCode } from "../../../packages/protocol/src/index.ts";
import { Avis } from "./avis.ts";
import { separerAvis } from "../../../packages/protocol/src/avis.ts";
import { antigravityTurns, claudeTurns, writeHistory, type Turn } from "./handoff.ts";
import { randomUUID } from "node:crypto";
import { texteReveil, type Reveil } from "./reveil.ts";
import { homedir } from "node:os";
import { EventEmitter } from "node:events";
import { existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, rmdirSync, statSync, writeFileSync, rmSync } from "node:fs";
import { antigravityArtifactDir, listPages } from "./pages.ts";
import { estVider } from "../../../packages/protocol/src/notices.ts";
import { anciennes, depuisVidage, noterAnciennes, repere, toutesAnciennes } from "./vider.ts";
import { dirname, basename, join, resolve, sep } from "node:path";
import { AcpConnection, AcpError, type IncomingRequest } from "./acp.ts";
import { checkAnswers, deferContent, deferText, delaiLisible, fromElicitation, lateText, toContent, type Field } from "./ask.ts";
import { addWorktree, branchName, commitAll, publish, removeWorktree, standing, type Standing } from "./worktree.ts";
import { imagePath, loadImage, MAX_IMAGES, removeImage, removeImages, sansChemins, saveImage, type Attachment, type ImageInput } from "./attachments.ts";
import { FileGarde } from "./file-garde.ts";
import { asNode, claudeCli, providerCommand, type ProviderCommand } from "./config.ts";
import { RELAY_SCRIPT, relayToken, wrapFor, type From } from "./relay.ts";
import { preview } from "./search.ts";
import { askOrigin, commandsOf, estRefusDeQuota, exitPlan, fromUpdate, humanError, isQuotaLimitMessage, permissionDescription, permissionDetail, permissionDiffs, permissionKey, permissionParams, permissionOptions, matchChoice, readConfig, toolKind, type Draft } from "./normalize.ts";
import type { SessionRow, Store } from "./store.ts";
import { pasteable, Terminal, toolImage, type Dehors, type Reglages } from "./suivi.ts";
import { sertUnePage, type Tache } from "./taches.ts";
import { nameAntigravityConversation } from "./antigravityapp.ts";
import { findTranscriptFile, journalClaude, readClaudeEffort, readClaudeTranscript, type AppLayout } from "./claudeapp.ts";
import { finsDeCommandes, lireSortie, lireSuite, Paralleles } from "./paralleles.ts";
import { parseClaudeContext, summaryContext } from "./context.ts";
import { antigravityContextEnv, claudeContextEnv, loadContextPolicy, resolveAgentPolicy, saveContextPolicy } from "./profiles.ts";
import { sousAgentsEnv } from "./reglages.ts";
import { ANTIGRAVITY, AUTORISATION_DE_DEPART, catalogue, enService, noterCatalogue, TOUT } from "./reglages-catalogue.ts";
import { configOpencode, dejaRegle, poserConfig } from "./reglages-opencode.ts";
import { chargerReglages } from "./reglages-store.ts";
import { accorder, reglageDe } from "./reglages-session.ts";
import { locate, writtenPaths } from "./files.ts";
import { computeTokenStats, type TokenPeriod, type TokenProviderFilter, type TokenStatsReport } from "./tokenStats.ts";
import { NotesTodo } from "./todo-notes.ts";
import { buildPrefsDirective, loadAgentPrefs, normalizeBranchPrefix, saveAgentPrefs } from "./prefs.ts";
import type {
  AgentPrefs,
  ContextBreakdown,
  ContextPolicy,
  ImportReport,
  Section,
  Choice,
  CreateSession,
  EventType,
  NormalizedEvent,
  PageEntry,
  PermissionOption,
  ProviderId,
  Question,
  QuestionAnswer,
  AnswerInput,
  SessionSummary,
  DetailsCoupes,
  SousAgent,
  CommandeFond,
} from "../../../packages/protocol/src/index.ts";
import { noticeTag, PageShelf, type SuiteCompte } from "../../../packages/protocol/src/index.ts";
import { cleDossier, cleSansCasse, memeDossier } from "./dossier.ts";
import { CLE_DOSSIERS, dossiersEnPlus, lireGarde } from "./dossiers.ts";
import { CLE_CTO, commandesPermises, consigneCto, CTO_EN_MANUEL, type CtoGarde, gardesPosees, MANUEL, NOM_CTO } from "./cto.ts";
import { COUPEE, type HarnaisCtoEtat, PoseCto, SANS_PREREQUIS } from "./cto-pose.ts";
import type { AgentCommand } from "./acp.ts";
import { type Cause, PaquetHarnais } from "./paquet-harnais.ts";
import { BALISE_HARNAIS_CTO } from "../../../packages/protocol/src/notices.ts";
import { chercherPoste, lirePrerequis, type Sondes } from "./prerequis.ts";
import type { EtatCto, EtatPaquet, Prerequis } from "../../../packages/protocol/src/aide.ts";

/**
 * Une question que l'agent attend encore : sa demande de formulaire est ouverte,
 * on lui doit une réponse. `fields` dit comment rendre les réponses de l'humain
 * dans la forme que CET agent a demandée.
 */
type Ask = {
  questions: Question[];
  fields: Field[];
  req: IncomingRequest;
  /** La minuterie qui met la question en attente si l'humain ne répond pas à temps. */
  timer?: ReturnType<typeof setTimeout>;
};

/**
 * Le délai au-delà duquel l'humain est tenu pour absent : sa question se met en
 * attente et l'agent continue ce qui n'en dépend pas (demande de l'humain, 20/12/2026 :
 * « si je ne suis pas là pdt plus de 5min […] l'agent continue son travail si il peut »).
 */
export const QUESTION_DEFER_MS = 5 * 60_000;

/**
 * Le silence au bout duquel HUD tient pour fini un tour qu'il n'a pas lancé (un
 * message d'une autre session, que Claude Code glisse lui-même dans la file de
 * l'agent) : aucune réponse à une requête de HUD ne viendra le dire. Trois minutes :
 * plus que le délai par défaut d'une commande de Claude Code (2 min), pendant lequel
 * l'agent ne dit rien ; moins que l'attente d'un humain qui voit ses messages
 * bloqués (21/12/2026 : il a fermé la session après 6 min). Se tromper coûte peu :
 * le message qui part pendant que l'agent travaille encore, l'adaptateur de Claude
 * le joint au travail en cours (lu dans 0.115.0, relu dans 0.119.0 le 22/12 : `turnQueue`, puis la file
 * de Claude Code) et sa réponse fera foi.
 */
export const OUTSIDE_TURN_IDLE_MS = 3 * 60_000;
/** Combien de fois de suite des informations peuvent en réveiller d'autres sans une vraie demande : au-delà, elles attendent. */
export const REBONDS_INFOS = 3;

const CONTOURNEMENT = /^bypass[-_]?permissions$/i;
/** Le même contournement, offert par la carte de fin de plan (`exit-plan-bypass` chez l'adaptateur de Claude). */
const PLAN_SANS_GARDE = /\bbypass\b/i;
export const CONTOURNEMENT_ETEINT = "le mode de contournement des autorisations est désactivé dans Atelier → Agents → Autres réglages, « Développement local »";

/** Combien d'agents redémarrent ensemble pour vider leurs files, au lancement du service. */
const REPRISES_ENSEMBLE = 3;

/**
 * Le silence de l'agent, pendant un tour de HUD et hors attente de l'humain, au-delà duquel HUD l'interrompt
 * (audit du CTO, 22/12 : un adaptateur figé laissait sa session « au travail » pour toujours). Mesuré le 22/12
 * sur la base du HUD installé : le plus long silence vu dans un tour est de 9 min, sur 63 000 écarts.
 */
export const TURN_SILENCE_MS = 30 * 60_000;
/** Quand une commande longue tourne en fond dans le tour (ex. essais simulateur), HUD laisse jusqu'à 2 h avant d'interrompre (26/12). */
export const TURN_BG_SILENCE_MS = 2 * 60 * 60_000;
/** Après l'interruption restée sans effet, le délai avant que HUD ferme la liaison (et arrête l'agent). */
export const TURN_KILL_MS = 30_000;
/** Un tour que l'agent ouvre seul si peu après une interruption est la suite de ce qu'elle arrêtait. */
const ARRET_SUITE_MS = 5_000;
const ARRET_FORCE = "L'agent ne s'arrêtait pas : HUD l'a fermé. Il reprend cette conversation à ton prochain message.";
/** Des arrêts rapprochés se disent à l'agent en un seul message. */
const ARRETS_DITS_MS = 3_000;
/** Au plus ce temps pour arrêter les commandes d'un agent qu'on éteint : il s'éteint ensuite de toute façon. */
const ARRET_COMMANDES_MS = 3000;
/**
 * Claude accuse l'arrêt avant que le processus soit mort (70 ms plus tard, mesuré le 30/12/2026), et rien ne dit cette
 * mort. Éteint entre les deux, il laisse la commande vivre : on lui laisse une bonne marge.
 */
const MORT_COMMANDES_MS = 1000;
/** Ce que le connecteur de Claude attend pour annoncer ses tâches de fond et en accepter l'arrêt. */
const TACHES_DE_FOND = { jetbrains: { air: { version: 1, capabilities: ["asyncTasks"] } } };
const JOURNAL_MS = 3000;
/** Les sous-agents et commandes au travail, gardés pour dire leur coupure après un arrêt du service. */
const VIFS = "paralleles_vivants";

/** L'option que le cockpit ajoute quand l'agent ne propose pas « toujours autoriser ». */
export const ALWAYS = "cockpit:always";
/** Ce que ce « oui » couvre vraiment : tout l'outil, pas la seule action montrée (audit d'Archi, 28/12). */
const libelleToujours = (key: string) => (key.startsWith("outil:") ? `Toujours autoriser l'outil ${key.slice(6, 46)} dans cette session` : "Toujours autoriser ce genre d'action dans cette session");

type Pending = { req: IncomingRequest; options: PermissionOption[]; key: string; /** « toujours » a été proposé pour cette demande */ always: boolean; /** une sortie du mode plan */ plan: boolean };

type Live = {
  conn: AcpConnection;
  providerSessionId: string;
  pending: Map<string, Pending>;
  turnStart: number | null;
  /** L'agent a annoncé savoir lire les images (sans annonce, le protocole dit que non). */
  images: boolean;
  /** L'agent a annoncé `_session/steering` : un message peut lui être glissé pendant son tour. */
  steering?: boolean;
  /** Les questions dont l'agent attend la réponse. */
  asks: Map<string, Ask>;
  /** Quand l'agent range le modèle parmi ses options de configuration : l'identifiant de cette option. */
  modelOption?: string;
  /** Le réglage d'effort de réflexion, quand l'agent en a un. */
  effortOption?: string;
  /** La dernière jauge de contexte dite à l'écran : la même, redite, ne s'écrit pas deux fois. */
  usage?: string;
  /**
   * La fenêtre où l'agent résume, par modèle : la plus petite taille qu'il a dite. Claude annonce au démarrage celle de
   * son réglage (`CLAUDE_CODE_AUTO_COMPACT_WINDOW`), puis, dès le premier résultat, celle du modèle entier (relevé du 29/12/2026).
   */
  fenetres: Map<string, number>;
  /** La dernière liste de tâches dite à l'écran : l'agent la redit à chaque geste, on ne l'écrit qu'une fois. */
  plan?: string;
  /** L'agent sait dire la consommation de son compte (`quota/status`). */
  quota?: boolean;
  /** Les réglages à bascule de cet agent : leur valeur lui part en vrai ou faux. */
  booleans: Set<string>;
  /** Sonde silencieuse en cours (ex. `/context` sur Claude) : capte le texte sans rien écrire au fil. */
  silentCapture?: { text: string };
  /** Dernier volume de tokens utilisé rapporté par l'agent (sert à l'auto-compactage HUD). */
  lastContextUsed?: number;
  /** La dernière compaction dite : le connecteur en annonce la fin deux fois, avec le même identifiant (mesuré le 30/12). */
  compactee?: string;
  /** Volume de tokens au dernier auto-compactage déclenché par HUD (évite toute boucle). */
  lastAutoCompactAt?: number;
  /** Le tour s'arrête parce que HUD remet la réponse de l'humain à une question, pas sur un « Interrompre ». */
  coupePourReponse?: boolean;
  /** Quand « Interrompre » a été demandé, tant qu'aucun message n'est reparti. */
  arretA?: number;
  /** « Forcer l'arrêt » : la liaison se ferme parce que l'humain l'a voulu, pas sur une panne. */
  force?: true;
  /** Minuterie d'auto-compactage après inactivité prolongée. */
  idleTimer?: ReturnType<typeof setTimeout>;
  /** Le dernier signe de l'agent (une `session/update`, en dehors des rejeux) : le chien de garde des tours hors HUD le lit. */
  lastUpdate: number;
  /** Le CTO parti sans ses gardes : il reste en Manuel jusqu'à son prochain départ, même posées entre-temps. */
  sansGardes?: boolean;
  /** Parti après la pose du harnais : son premier tour dit s'il l'a chargé. */
  attendPreuve?: true;
  /** La consigne du CTO que l'agent a reçue ; différente de celle d'aujourd'hui, elle lui repart. */
  consigne?: string;
  /** Le dossier de réglages de son compte Claude. */
  dossierClaude?: string;
  /** Les variables de contexte et de sous-agents avec lesquelles il est parti (Claude seul) : changées, il repart. */
  reglagesEnv?: string;
  /** Le compte Claude pris au lancement, tel que `compteDe` le rend. */
  compte?: string;
  /**
   * La version du paquet d'outils de cet agent (Claude seul), qu'il garde jusqu'à son arrêt : d'abord celle qu'il doit
   * prendre à son départ, puis celle qu'il annonce avoir chargée.
   */
  paquet: string | null;
  /** Ses sous-agents et ses commandes en arrière-plan. */
  paralleles: Paralleles;
  /** Le journal de Claude, relu tant qu'une commande tourne en arrière-plan : il en dit la fin. */
  suiviJournal?: { path: string; pos: number; timer: ReturnType<typeof setInterval> };
  /** Processus `agy acp` à recycler dès la fin du tour (ex. après annulation sur silence). */
  recycleAfterTurn?: boolean;
  /** Fermeture volontaire pour recyclage : `onClose` ne publie pas d'erreur. */
  recycling?: boolean;
  /** Commandes `execute` encore ouvertes dans ce tour. */
  openExecTools: Set<string>;
  /** Commandes `execute` restées ouvertes pendant que l'agent est passé à autre chose (tâches de fond). */
  bgTools: Set<string>;
};

/** Un message écrit pendant un tour : il attend que l'agent ait fini. `from` : écrit par une autre session. */
/** `answer` : la réponse tardive de l'humain à une question, qui passe devant toute la file, même en pause. */
/** `rebond` : le rang d'une information dans une suite d'informations qui se répondent. `muet` : au-delà de REBONDS_INFOS, elle ne réveille personne. */
/** `devant` : écrit par l'humain devant une demande restée sans réponse. `reprise` : le tour que HUD lance à la bascule. */
/** `repond` : la question à laquelle il répond ; ses images restent à la réponse, même si le message est retiré. */
/** `seul` : l'humain l'a décoché, il part seul à son tour ; sans cette marque, il part avec les autres cochés. */
type Queued = { queueId: string; text: string; attachments: Attachment[]; from?: From; clientId?: string; info?: true; rebond?: number; muet?: true; answer?: true; seul?: true; devant?: true; reprise?: true; repond?: string };
/** Ce que lit l'agent, en plus du message, quand l'humain lui écrit sans avoir répondu à sa demande. */
export const REDEMANDE = "(Je n'ai pas encore répondu à ta demande : traite d'abord ce message, puis redemande-la-moi.)";
/** Ce qu'un tour porte : un message, ou plusieurs (messages d'agents groupés, informations qui l'accompagnent). */
/** La table des agents en route, qui dit quand elle change. */
class LiveMap<V> extends Map<string, V> {
  private changed: () => void;
  constructor(changed: () => void) {
    super();
    this.changed = changed;
  }
  override set(id: string, v: V): this {
    super.set(id, v);
    this.changed();
    return this;
  }
  override delete(id: string): boolean {
    const had = super.delete(id);
    if (had) this.changed();
    return had;
  }
}

type Part = { text: string; attachments: Attachment[]; from?: From; clientId?: string; info?: true; rebond?: number; devant?: true; reprise?: true; repond?: string };
const COMPACT = /^\/compact(?:\s|$)/i;
/** Ce qu'un agent n'émet qu'après avoir reçu le tour. */
const RECU = new Set<EventType>(["assistant_text_delta", "thinking_delta", "tool_use_start", "permission_request", "question_request", "plan", "artifact", "turn_complete"]);
/** Le fournisseur dit que la conversation n'existe plus chez lui (-32002, vérifié sur l'adaptateur de Claude 0.120.1). */
const introuvable = (e: unknown): boolean => e instanceof AcpError && (e.code === -32002 || /not found|unknown session|no such session/i.test(e.message));
/** Rouvrir une longue conversation prend du temps, surtout sur un poste chargé : trois minutes avant de renoncer. */
const REPRISE_MS = 180_000;

/** Une commande de l'humain (/compact, /review…) : elle part toujours seule, jamais dans un message groupé. */
const estCommande = (q: { text: string; from?: unknown }): boolean => !q.from && q.text.trimStart().startsWith("/");

/**
 * Ce que HUD dit à l'agent quand plusieurs demandes partent ensemble (l'humain, 28/12 : « est-ce qu'il y a un
 * risque qu'ils soient noyés ? »). Elles se notent avant tout travail, et la réponse les reprend une à une.
 */
export function consigneGroupe(n: number): string {
  return (
    `HUD : ${n} demandes sont arrivées pendant ton tour ; elles partent ensemble, numérotées, pour économiser des tours. ` +
    `Avant de commencer, note-les toutes en tête de ta todo, une ligne chacune. Traite-les toutes ; si l'une attend une décision ` +
    `de l'humain, pose-la et continue les autres. Termine par une réponse point par point (1, 2…), une par demande.`
  );
}

/**
 * La conversation d'avant, relue pendant une reprise : les messages de
 * l'humain et les réponses, à la suite (pas les outils, ni la réflexion). Les
 * avis glissés comme messages (session liée, commande, hook) restent à part,
 * pour se replier au fil ; les rappels système n'y viennent pas. On garde les
 * derniers, et chacun raisonnablement court.
 */
export class History {
  private list: { role: "user" | "assistant" | "notice"; text: string }[] = [];
  private last: string | null = null;
  private max: number;
  private cut: number;
  private avis: string | null = null;
  constructor(max = 300, cut = 20_000) {
    this.max = max;
    this.cut = cut;
  }

  take(u: any): void {
    const kind = u?.sessionUpdate;
    if (kind !== "user_message_chunk" && kind !== "agent_message_chunk") {
      if (kind === "tool_call") (this.poserAvis(), (this.last = null)); // un outil sépare deux réponses
      return;
    }
    let text = u?.content?.type === "text" && typeof u.content.text === "string" ? u.content.text : "";
    // Les avis joints en tête d'un tour : leur trace se pose sous le message qu'ils accompagnaient.
    if (kind === "user_message_chunk") {
      const { avis, reste } = separerAvis(text);
      if (avis) ((this.avis = avis), (text = reste));
    } else this.poserAvis();
    if (!text) return;
    const tag = kind === "user_message_chunk" ? noticeTag(text) : null;
    if (tag === "silent") return;
    if (tag) {
      this.list.push({ role: "notice", text });
      this.last = null;
      return;
    }
    const role = kind === "user_message_chunk" ? "user" : "assistant";
    const prev = this.list.at(-1);
    if (prev && prev.role === role && this.last === role) prev.text += text;
    else this.list.push({ role, text });
    this.last = role;
    if (this.list.length > this.max * 2) this.list = this.list.slice(-this.max);
  }

  private poserAvis(): void {
    if (!this.avis) return;
    this.list.push({ role: "notice", text: this.avis });
    this.avis = null;
    this.last = null;
  }

  messages(): { role: "user" | "assistant" | "notice"; text: string }[] {
    this.poserAvis();
    return this.list
      .slice(-this.max)
      .map((m) => ({ role: m.role, text: m.text.trim() }))
      .filter((m) => m.text)
      .map((m) => (m.text.length > this.cut ? { ...m, text: m.text.slice(0, this.cut) + " […]" } : m));
  }
}

/** Une fille ne lance pas plus de sessions que ça : une boucle d'agents s'arrête là. */
const MAX_DAUGHTERS = 20;
/** Les rapports qui attendent le prochain tour d'une mère : le dernier de chaque fille, et pas plus de tant. */
const MAX_NOTES = 30;

export type ManagerOptions = {
  roots: string[];
  /** Où garder les images jointes aux messages ; sans ce dossier, le service n'en accepte pas. */
  attachmentsDir?: string;
  /** Où ranger les copies de travail isolées ; sans ce dossier, le service n'en fait pas. */
  worktreesDir?: string;
  /** Le préfixe des branches que le service crée pour ces copies. */
  branchPrefix?: string;
  /** Où ouvrir le dossier de chaque conversation ; sans ce dossier, le service n'en ouvre pas. */
  chatsDir?: string;
  /** Où poser ce que HUD règle chez OpenCode ; sans ce dossier, OpenCode garde ses réglages. */
  opencodeDir?: string;
  /** L'environnement d'OpenCode, où lire et poser les gardes du harnais ; sans lui, HUD n'y lit ni n'y écrit rien. */
  opencodeEnv?: Record<string, string | undefined>;
  command?: (id: ProviderId) => ProviderCommand;
  initTimeoutMs?: number;
  /** Le délai pour rouvrir une conversation (défaut : `initTimeoutMs`, sinon REPRISE_MS). */
  repriseTimeoutMs?: number;
  /** Dossier des transcripts Claude Code (essais : null désactive la lecture disque directe). */
  claudeProjectsDir?: string | null;
  antigravityBrainDir?: string | null;
  /** La liste des conversations d'agy, où HUD écrit le nom de l'agent ; `null` : ne rien écrire. */
  antigravitySummaries?: string | null;
  /** Où écrire l'historique complet transmis à la bascule ; sans lui, seul le résumé part. */
  /** Où noter les agents en route. */
  liveFile?: string;
  handoffDir?: string;
  /** Les journaux des autres comptes Claude de la machine. */
  otherProjectsDirs?: () => string[];
  /** Délai avant qu'une question sans réponse se mette en attente (défaut : QUESTION_DEFER_MS ; 0 : jamais). */
  questionDeferMs?: number;
  /** Silence après lequel un tour que HUD n'a pas lancé est tenu pour fini (défaut : OUTSIDE_TURN_IDLE_MS ; 0 : jamais). */
  outsideTurnIdleMs?: number;
  /** Silence de l'agent pendant un tour, avant l'interruption (défaut : TURN_SILENCE_MS ; 0 : jamais). */
  turnSilenceMs?: number;
  /** Silence toléré quand une commande de fond tourne encore dans le tour (défaut : TURN_BG_SILENCE_MS). */
  turnBgSilenceMs?: number;
  /** Délai entre l'interruption sans effet et la fermeture de la liaison (défaut : TURN_KILL_MS). */
  turnKillMs?: number;
  /** Le temps laissé à des arrêts rapprochés pour se dire ensemble à l'agent. */
  arretsDitsMs?: number;
  /** Tous les combien relire le journal de Claude tant qu'une commande tourne en arrière-plan (défaut : JOURNAL_MS). */
  journalMs?: number;
  /** Le harnais est-il posé dans ce dossier (essais) ; par défaut, ses réglages et le registre des paquets. */
  gardesPosees?: (dossier: string, dossierClaude?: string) => boolean;
  /** La version du paquet d'outils que Claude prendra en démarrant dans un dossier, avec le compte donné. */
  versionPrise?: (cwd: string, dossierClaude?: string) => string | null;
  /** Le dossier du compte Claude choisi, s'il n'est pas celui de la machine. */
  compteActif?: () => string | undefined;
  /** Avant de lancer un Claude sous un compte : ce dossier a sa conversation et ses outils (`compte-partage.ts`). */
  preparerCompte?: (dossierClaude: string | undefined, conversation: string | null) => Promise<void>;
  /** Où dire à la garde du harnais ce qui attend dans chaque file ; sans ce dossier, rien ne s'écrit. */
  filesDir?: string;
  /** Comment écrire dans le terminal d'un agent ouvert hors de HUD (essais). */
  terminal?: Pick<Terminal, "send" | "interrupt" | "exit" | "model" | "mode" | "answer" | "permission" | "decide">;
  /** Le nom court de l'abonnement d'un agent ; `dir` : le compte Claude relevé sur lui, s'il y en a un. */
  account?: (provider: ProviderId, dir: string | undefined) => { id: string; nom: string } | undefined;
};

function inside(child: string, parent: string): boolean {
  const norm = (p: string) => (process.platform === "win32" ? p.toLowerCase() : p);
  const c = norm(child);
  const p = norm(parent).replace(/[\\/]+$/, "");
  return c === p || c.startsWith(p + sep);
}

/** Les fichiers qu'un geste d'outil vise : ses emplacements, et ce que dit sa demande. */
function targets(tc: any): string[] {
  const out: string[] = [];
  if (Array.isArray(tc?.locations)) for (const l of tc.locations) if (typeof l?.path === "string" && l.path) out.push(l.path);
  const raw = tc?.rawInput ?? tc?.args;
  if (raw && typeof raw === "object") {
    for (const k of ["file_path", "notebook_path", "path", "Path", "TargetFile", "AbsolutePath", "destination", "Destination"]) if (typeof raw[k] === "string" && raw[k]) out.push(raw[k]);
  }
  return out;
}

/**
 * Ce qu'une conversation refuse d'elle-même, sans rien demander : exécuter une
 * commande, et écrire, supprimer ou déplacer hors de son propre dossier (ou sans
 * dire où). Rend le motif du refus, ou `null` si la demande peut aller à l'humain.
 */
const EXEC_TOOLS = new Set(["run_command", "Bash", "PowerShell"]);
const EDIT_TOOLS = new Set(["write_file", "edit_file", "write_to_file", "replace_file_content", "multi_replace_file_content", "Write", "Edit", "NotebookEdit"]);

export function chatRefusal(cwd: string, tc: any): string | null {
  let kind = toolKind(tc?.kind);
  if (kind === "other" && typeof tc?.name === "string") {
    if (EXEC_TOOLS.has(tc.name)) kind = "execute";
    else if (EDIT_TOOLS.has(tc.name)) kind = "edit";
  }
  if (kind === "execute") return "une conversation n'exécute aucune commande";
  if (kind !== "edit" && kind !== "delete" && kind !== "move") return null;
  const paths = targets(tc);
  if (!paths.length) return "une conversation n'écrit que dans son propre dossier, et cette demande ne dit pas où";
  let root: string;
  try {
    root = realpathSync.native(cwd);
  } catch {
    return "le dossier de la conversation n'existe plus";
  }
  for (const p of paths) {
    const abs = resolve(root, /^\/[A-Za-z]:[\\/]/.test(p) ? p.slice(1) : p);
    let real = abs;
    try {
      real = realpathSync.native(abs); // un raccourci posé dans le dossier ne mène pas ailleurs
    } catch {
      /* pas encore écrit : son chemin suffit */
    }
    if (!inside(real, root) || real.toLowerCase() === root.toLowerCase()) return "une conversation n'écrit que dans son propre dossier";
  }
  return null;
}

function choices(list: unknown, idKey: string): Choice[] {
  if (!Array.isArray(list)) return [];
  const out: Choice[] = [];
  for (const m of list) {
    const id = m?.[idKey] ?? m?.id;
    if (typeof id !== "string") continue;
    out.push({ id, name: typeof m.name === "string" ? m.name : id, ...(typeof m.description === "string" ? { description: m.description } : {}) });
  }
  return out;
}

export function summary(r: SessionRow, sousAgents = 0): SessionSummary {
  const { providerSessionId: _p, providerSessions: _ps, handoffPending: _h, always: _a, effort: _e, titleFixed, ...s } = r;
  return { ...s, sousAgents, ...(titleFixed ? { titleFixed } : {}) };
}

/** Le tour que HUD lance lui-même à la bascule : l'agent a tout en main, d'où qu'on lui écrive ensuite. */
const REPRISE = "Reprise après bascule : dis en une ligne où nous en sommes. N'utilise aucun outil et ne lance aucun travail.";

const PROVIDER_LABEL: Record<ProviderId, string> = { claude: "Claude", antigravity: "Antigravity", opencode: "OpenCode" };

/**
 * Construit un paquet de reprise propre depuis l'historique SQLite d'une session
 * lors d'une bascule Claude ↔ Antigravity sur le même fil (les plus récents gardés en priorité).
 */
export function buildHandoffContext(
  events: NormalizedEvent[],
  to: ProviderId,
  maxChars = 60_000,
  more: { journal?: { role: string; text: string }[]; historyFile?: string } = {},
): string {
  let turns: { role: string; text: string }[] = [];
  const edited = new Set<string>();
  const push = (role: string, text: string) => {
    const clean = text.trim();
    if (!clean) return;
    const prev = turns.at(-1);
    if (prev && prev.role === role) prev.text += "\n" + clean;
    else turns.push({ role, text: clean });
  };
  let assistantBuf = "";
  const flushAssistant = () => {
    if (assistantBuf.trim()) push("Assistant", assistantBuf);
    assistantBuf = "";
  };
  for (const e of events) {
    const p = e.payload as any;
    if (e.type === "assistant_text_delta" && typeof p?.text === "string") {
      assistantBuf += p.text;
      continue;
    }
    flushAssistant();
    if (e.type === "user_message" && typeof p?.text === "string") {
      push("Utilisateur", p.text);
    } else if (e.type === "history" && typeof p?.text === "string" && (p.role === "user" || p.role === "assistant")) {
      push(p.role === "user" ? "Utilisateur" : "Assistant", p.text);
    } else if (e.type === "tool_use_start" && p?.kind === "edit" && Array.isArray(p.paths)) {
      for (const f of p.paths) if (typeof f === "string" && f) edited.add(f);
    } else if (e.type === "subagent_step" && p?.kind === "edit" && Array.isArray(p.paths)) {
      for (const f of p.paths) if (typeof f === "string" && f) edited.add(f);
    } else if (e.type === "tool_use_update" && typeof p?.diff?.path === "string" && p.diff.path) {
      edited.add(p.diff.path);
    }
  }
  flushAssistant();
  // Les journaux des agents, quand on les a, disent aussi ce qui s'est écrit hors de HUD.
  if (more.journal?.length) {
    turns = [];
    for (const t of more.journal) if (t.role !== "Outil") push(t.role, t.text);
  }
  const kept: string[] = [];
  let used = 0;
  for (let i = turns.length - 1; i >= 0; i--) {
    const t = turns[i]!;
    const body = maxChars !== Number.MAX_SAFE_INTEGER && t.text.length > 8000 ? t.text.slice(0, 8000) + " […]" : t.text;
    const block = `[${t.role}]\n${body}`;
    if (used + block.length > maxChars && kept.length > 0) break;
    kept.push(block);
    used += block.length + 2;
  }
  kept.reverse();
  const files = [...edited].slice(-20);
  const head = [
    `<reprise-conversation vers="${PROVIDER_LABEL[to]}">`,
    `Tu reprends cette conversation dans HUD sur le même dossier de travail après une bascule d'agent.`,
    files.length ? `Fichiers récemment modifiés dans ce fil : ${files.join(", ")}` : "",
    kept.length ? `Derniers échanges de la conversation :\n\n${kept.join("\n\n")}` : "Aucun échange précédent enregistré.",
    more.historyFile ? `L'historique complet du fil (rien de coupé) est dans ${more.historyFile} : lis-le dès qu'un détail te manque.` : "",
    `</reprise-conversation>`,
  ]
    .filter(Boolean)
    .join("\n");
  return head;
}

/** Un geste sur le dossier d'un agent demandé alors qu'il n'est pas au repos. */
export class AuTravail extends Error {}

export class SessionManager extends EventEmitter {
  /** Les dossiers dont les agents sont arrêtés le temps d'un geste sur leurs fichiers : rien n'y démarre. */
  private figes = new Map<string, Promise<void>>();
  private store: Store;
  private opts: ManagerOptions;
  private live = new LiveMap<Live>(() => this.noteLive());
  /** Agents à remettre en route après une relance, pas encore rouverts. */
  private toReopen = new Set<string>();
  private liveFrozen = false;
  private connecting = new Map<string, Promise<Live>>();
  /** Les messages en attente, par session. Gardés aussi dans la base : un arrêt du service ne les perd pas. */
  private queues = new Map<string, Queued[]>();
  /** Sessions dont la file d'attente est mise en pause par l'humain. */
  private pausedQueues = new Set<string>();
  /** Ce qui attend, dit à la garde du harnais : elle demande à l'agent de rendre la main. */
  private garde: FileGarde | null;
  /** Le message lancé par ⚡ : il part seul, même coché. */
  private envoiSeul = new Map<string, string>();
  private stopped = false;
  /**
   * L'arrêt est décidé (installation) : plus aucun tour ne part. Un message qui arrive va en file, gardée sur
   * disque ; il partira au redémarrage. Ferme la course entre « au repos ? » et l'arrêt (audit du CTO, 22/12).
   */
  private draining = false;
  /** Les sessions dont le tour part, avant même qu'elles se disent « en cours ». */
  private starting = new Set<string>();
  /** Les sessions supprimées depuis le démarrage : ce que leur agent dit encore ne s'écrit nulle part. */
  private removed = new Set<string>();
  /** Cache par session de l'analyse détaillée du contexte (invalidé dès que `lastSeq` avance ou qu'on compacte). */
  private contextCache = new Map<string, { seq: number; data: ContextBreakdown }>();
  private contextGoing = new Map<string, Promise<ContextBreakdown>>();
  /** Qui a lancé le tour en cours de chaque session : une autre session (son id), ou l'humain (`null`). */
  private turnFrom = new Map<string, string | null>();
  /**
   * Les sessions dont un tour lancé par HUD démarre ou attend sa réponse : de
   * l'entrée dans `start()` à la fin de sa requête. Le chien de garde des tours
   * hors HUD n'y touche jamais (`turnStart` n'est posé qu'après la connexion).
   */
  private hudTurns = new Set<string>();
  /** Le chien de garde de chaque session au travail sans tour HUD en vol. */
  private watchdogs = new Map<string, ReturnType<typeof setTimeout>>();
  /** La garde du silence de chaque tour de HUD en vol. */
  private turnGuards = new Map<string, ReturnType<typeof setTimeout>>();
  /** Les envois de l'écran reçus mais pas encore écrits au fil : un renvoi pendant ce temps est ignoré. */
  private receiving = new Set<string>();
  /**
   * Les rapports des filles qui attendent le prochain tour de leur mère : ceux des
   * tours que l'humain a menés lui-même dans la fille (la mère ne les a pas
   * demandés, on ne la réveille pas pour eux). En mémoire seulement.
   */
  private notes = new Map<string, { from: From; text: string }[]>();
  /** Le relais donné aux agents (adresse du service, secret des jetons) ; sans lui, pas d'outils « cockpit ». */
  private relay: { url: string; secret: string } | null = null;

  /** Les agents ouverts hors de HUD, dans un terminal, par session : c'est leur Claude qui tient la conversation. */
  private outside = new Map<string, Dehors>();
  /** Le message de l'agent dont le texte finit le fil ; oublié dès qu'autre chose s'y ajoute. */
  private dernierTexte = new Map<string, string>();
  /** Ce que HUD vient de leur écrire : leur journal le redira, on ne le montre pas deux fois. */
  private echoes = new Map<string, string[]>();

  /** La session telle que l'écran la voit : ses sous-agents au travail, et l'état d'un agent ouvert ailleurs, qui est le sien, pas le nôtre. */
  private show(r: SessionRow): SessionSummary {
    const d = this.outside.get(r.id);
    const s = summary(r, this.live.get(r.id)?.paralleles.auTravail().length ?? 0);
    if (d) Object.assign(s, { status: d.status, outside: true });
    if (this.pausedQueues.has(r.id) && this.queues.get(r.id)?.length) s.queuePaused = true;
    // Le compte qu'il dépense : celui de son terminal, celui pris à son départ, celui où il est rattaché, sinon l'actif.
    const fixe = this.store.getSetting<Record<string, string>>("claudeDirs")?.[r.id];
    const pris = this.live.get(r.id)?.compte ?? this.enRoute.get(r.id);
    const account = this.opts.account?.(r.provider, d ? dirname(d.projects) : (pris ?? fixe));
    if (account) Object.assign(s, { account: account.nom, accountId: account.id });
    if (r.provider === "claude" && !d) {
      if (fixe !== undefined) s.accountFixe = this.comptesChoisis().has(r.id) ? "choisi" : "reste";
      const suivant = pris === undefined ? undefined : this.opts.account?.(r.provider, fixe);
      if (suivant && suivant.id !== account?.id) s.accountNext = suivant;
    }
    const halted = s.status === "idle" ? this.store.halted(r.id) : undefined;
    if (halted) s.halted = halted;
    const avant = this.compactages.get(r.id);
    if (avant !== undefined) {
      s.updatedAt = avant;
      if (s.status === "running") s.compactage = true;
    }
    if (s.status === "running") s.doing = this.store.doing(r.id);
    if (this.estCto(r)) {
      s.cto = true;
      if (this.sansProtections(r)) s.gardesManquantes = true;
    }
    // Ailleurs, son journal le dit ; ici, ses commandes suivies. Une commande dont personne ne dira la fin n'est pas annoncée.
    const tasks = d
      ? this.background.get(r.id)
      : this.live.get(r.id)?.paralleles.commandes().filter((c) => c.suivie).map((c): Tache => ({ id: c.id, kind: sertUnePage(c.command) ? "serve" : "shell", title: c.title, since: c.startedAt }));
    if (tasks?.length) s.tasks = tasks;
    return s;
  }

  /**
   * Les compactages que HUD lance de lui-même, avec la date de la session juste avant. L'agent n'y travaille pas pour
   * quelqu'un : il ne monte pas dans la liste, n'est pas « à relire » ensuite, et rien n'est annoncé (l'humain, 30/12).
   */
  private compactages = new Map<string, number>();

  /** Lance un compactage de HUD, une fois l'agent au repos. */
  private compacterSeul(id: string, avis: string): void {
    const row = this.store.getSession(id);
    if (!row) return;
    this.compactages.set(id, row.updatedAt);
    this.emitEvent(id, row.provider, "history", { role: "notice", text: `<auto-compact>${avis}</auto-compact>` });
    this.contextCache.delete(id);
    void this.prompt(id, "/compact").catch(() => this.finCompactage(id));
  }

  /** Le compactage est fini, ou un vrai message a pris le tour : la session redevient ordinaire. */
  private finCompactage(id: string, rendreDate = true): void {
    const avant = this.compactages.get(id);
    if (avant === undefined) return;
    this.compactages.delete(id);
    if (rendreDate) this.store.remettreDate(id, avant);
  }

  /** Ce que l'humain a changé dans les todos, à joindre au prochain message. */
  readonly todoNotes: NotesTodo;
  /** Les « Validé » notés sans tour, à joindre au prochain départ. */
  readonly avis: Avis;
  private prevenant = new Set<string>();

  constructor(store: Store, opts: ManagerOptions) {
    super();
    this.store = store;
    this.opts = opts;
    this.todoNotes = new NotesTodo(store);
    this.avis = new Avis({
      gardes: store.avis,
      cwd: (id) => this.store.getSession(id)!.cwd,
      fichier: (id, path) => locate(this.store.getSession(id)!.cwd, path, this.writtenFiles(id)).abs,
      enFile: (id) => (this.queues.get(id) ?? []).filter((q) => !q.from).map((q) => q.text),
      dire: (id, notes) => {
        const r = this.store.getSession(id);
        if (!r) return;
        this.emitEvent(id, r.provider, "avis", { notes });
        this.store.remettreDate(id, r.updatedAt); // noter un avis ne remonte pas la session dans la liste
      },
      tracer: (id, bloc) => {
        const r = this.store.getSession(id);
        if (r) this.emitEvent(id, r.provider, "history", { role: "notice", text: bloc });
      },
    });
    this.garde = opts.filesDir ? new FileGarde(opts.filesDir) : null;
    // Un tour que l'arrêt a coupé se dit dans son fil, au lieu de s'y taire (audit d'Archi, 28/12, M14).
    for (const s of store.resetRunning()) store.appendEvent(s.id, s.provider, "turn_complete", { stopReason: "service_stopped", durationMs: 0 });
    this.direCoupes();
    this.direPoseCoupee();
    // Une autorisation demandée par un agent que HUD menait est morte avec le service : sa carte ne répondrait
    // plus. Celles d'un terminal (« tty_ ») vivent toujours, leur agent n'a pas été coupé.
    for (const row of store.listSessions()) {
      const mortes = store.openPermissions(row.id).filter((r) => !r.startsWith("tty_"));
      if (!mortes.length) continue;
      for (const requestId of mortes) this.emitEvent(row.id, row.provider, "permission_resolved", { requestId, optionId: null, outcome: "cancelled" });
      this.emitEvent(row.id, row.provider, "error", { message: "HUD a été relancé : sa demande d'autorisation est tombée avec son tour. Écris-lui pour qu'il reprenne." });
    }
    // Les messages qui attendaient quand le service s'est arrêté reprennent leur place, dans leur ordre, avec
    // leurs images encore sur le disque ; ils partent à `resumeQueues`, quand le service est prêt (audit du CTO, 22/12).
    for (const s of store.listSessions()) {
      const { items, paused, ancienUnParUn } = store.queueState(s.id);
      if (!items.length && !ancienUnParUn) continue;
      const dir = opts.attachmentsDir;
      this.queues.set(
        s.id,
        items.map((i) => ({
          queueId: i.queueId,
          text: i.text,
          attachments: ((i.attachments ?? []) as Attachment[]).filter((a) => dir && imagePath(dir, s.id, a.id) && existsSync(imagePath(dir, s.id, a.id)!)),
          ...(i.from ? { from: i.from as From } : {}),
          ...(i.info ? { info: true as const } : {}),
          ...(i.muet ? { muet: true as const } : {}),
          ...(i.answer ? { answer: true as const } : {}),
          ...(i.repond ? { repond: i.repond } : {}),
          ...(i.seul ? { seul: true as const } : {}),
        })),
      );
      if (paused) this.pausedQueues.add(s.id);
      // L'ancien interrupteur « un par tour » devient une case décochée sur chaque message : écrit une fois pour toutes,
      // pour que les messages ajoutés ensuite soient cochés comme partout.
      if (ancienUnParUn) this.emitQueue(s.id, s.provider);
      this.direFile(s.id);
    }
  }

  /** Le service est prêt (relais posé) : les files relues au démarrage se remettent à partir. */
  resumeQueues(): void {
    // Un agent de terminal Claude n'est pas encore revu : sa file partira quand il le sera, HUD ne le reprend pas à sa place.
    // S'il a basculé sur un autre moteur (mené par HUD), sa file repart tout de suite.
    const ids = [...this.queues.keys()].filter((id) => {
      const s = this.store.getSession(id);
      // Sauf s'il était en route dans HUD avant la relance : c'est HUD qui le menait.
      return s && !(s.provider === "claude" && s.origin?.startsWith("cli:") && !this.toReopen.has(id));
    });
    // Par petits groupes : après une réinstallation, tous les agents qui avaient un message en attente démarreraient ensemble.
    const suite = async (): Promise<void> => {
      for (let id = ids.shift(); id !== undefined && !this.stopped; id = ids.shift()) await this.next(id);
    };
    for (let i = 0; i < REPRISES_ENSEMBLE; i++) void suite();
  }

  /**
   * La consommation d'un compte, demandée à une session de ce service déjà ouverte sur lui (`dir`, son dossier ; « » : celui
   * de la machine) ; `null` si aucune ne sait la dire.
   * L'agent rend son dernier chiffre connu s'il n'en obtient pas de neuf en 5 s, sans le signaler.
   */
  async quotaVivant(provider: ProviderId, dir: string): Promise<unknown> {
    const principal = join(homedir(), ".claude");
    const ouvertes = [...this.live].filter(([id, l]) => l.compte !== undefined && memeDossier(l.compte || principal, dir || principal) && l.quota && l.providerSessionId && !l.conn.isClosed && this.store.getSession(id)?.provider === provider);
    const choisie = ouvertes.sort(([, a], [, b]) => b.lastUpdate - a.lastUpdate)[0];
    return choisie ? choisie[1].conn.request("quota/status", {}, 8_000) : null;
  }

  private command(id: ProviderId): ProviderCommand {
    return (this.opts.command ?? providerCommand)(id);
  }

  /** Donne aux agents le relais du service, une fois qu'on sait où il écoute. Vaut pour les agents lancés ensuite. */
  setRelay(url: string, secret: string): void {
    this.relay = { url, secret };
  }

  /** Le serveur d'outils « cockpit » de l'agent d'une session de code : sa famille, lancer une fille, écrire. */
  private mcpServers(row: SessionRow): unknown[] {
    // Le CTO sans ses gardes ne pilote pas d'autres agents : le premier se crée par le clic de l'humain.
    if (!this.relay || row.kind === "chat" || this.sansGardes(row)) return [];
    const env = { COCKPIT_RELAY_URL: this.relay.url, COCKPIT_RELAY_SESSION: row.id, COCKPIT_RELAY_TOKEN: relayToken(this.relay.secret, row.id), ...asNode(process.execPath) };
    return [{ name: "cockpit", command: process.execPath, args: [RELAY_SCRIPT], env: Object.entries(env).map(([name, value]) => ({ name, value })) }];
  }

  /**
   * Les sessions qu'une session peut joindre : sa famille (mère, filles, sœurs) et
   * tous les autres agents de HUD (« agent » : sessions de code non archivées).
   * Décision de l'humain du 20/12/2026 : sans voir les autres agents, un agent ouvrait
   * une session en double au lieu d'écrire à celle qui existe (Harness et Designer).
   */
  family(id: string): (SessionSummary & { relation: "mère" | "fille" | "sœur" | "agent" })[] {
    const me = this.store.getSession(id);
    if (!me) throw new Error("session inconnue");
    const out: (SessionSummary & { relation: "mère" | "fille" | "sœur" | "agent" })[] = [];
    for (const s of this.store.listSessions()) {
      if (s.id === id) continue;
      const kin = s.id === me.parentId ? "mère" : s.parentId === id ? "fille" : me.parentId && s.parentId === me.parentId ? "sœur" : null;
      if (kin) out.push({ ...this.show(s), relation: kin });
      else if (!s.archived && s.kind !== "chat") out.push({ ...this.show(s), relation: "agent" });
    }
    return out;
  }

  /**
   * Une session en lance une autre, sa fille : le même agent, ou celui qu'elle
   * demande (une session Claude peut lancer une fille Antigravity, et l'inverse :
   * chacune sur son abonnement, seul le texte passe), son dossier (ou un autre,
   * autorisé), rangée sous elle dans sa section. Le premier message part
   * au nom de la mère : le rapport de ce tour lui reviendra.
   */
  async spawn(motherId: string, req: { title: string; prompt: string; cwd?: string; provider?: ProviderId }): Promise<SessionSummary> {
    const m = this.store.getSession(motherId);
    if (!m) throw new Error("session inconnue");
    if (m.kind === "chat") throw new Error("une conversation ne lance pas de session");
    if (!req.prompt.trim()) throw new Error("il faut un premier message");
    if (this.store.listSessions().filter((s) => s.parentId === motherId && !s.archived).length >= MAX_DAUGHTERS) {
      throw new Error(`cette session a déjà ${MAX_DAUGHTERS} filles en service : archive celles qui ont fini`);
    }
    const home = m.worktree?.origin ?? m.cwd;
    const cwd = req.cwd ? resolve(home, req.cwd) : home;
    const s = await this.create({ provider: req.provider ?? m.provider, cwd, title: req.title });
    if (req.title.trim()) this.rename(s.id, req.title);
    this.place(s.id, { parentId: m.id, sectionId: m.sectionId });
    await this.prompt(s.id, req.prompt, [], { id: m.id, title: m.title, kind: "message" });
    return this.get(s.id)!;
  }

  /** Une session écrit à une autre qu'elle peut joindre. Rend si le message attend (l'autre travaille). */
  /** `info` : une « information » entre dans le tour en cours, comme tout message ; au repos, elle le réveille aussitôt, sauf au bout d'une suite d'informations qui se répondent.
   * Plus personne n'en envoie (l'humain, 29/12 : le relais les refuse) ; il ne reste que celles gardées en file par une version d'avant. */
  async tell(fromId: string, toId: string, message: string, info = false): Promise<{ queued: boolean; title: string }> {
    const from = this.store.getSession(fromId);
    if (!from) throw new Error("session inconnue");
    const to = this.family(fromId).find((s) => s.id === toId);
    if (!to) throw new Error("cette session n'est pas joignable (archivée, conversation ou inconnue) : list_sessions dit lesquelles tu peux joindre");
    if (!message.trim()) throw new Error("message vide");
    const row = this.store.getSession(toId)!;
    const by: From = { id: fromId, title: from.title, kind: "message" };
    if (await this.steer(toId, row, message, by, info)) return { queued: false, title: to.title };
    // Il attend si elle travaille, ou si sa file est en pause : l'envoyeuse ne doit pas croire qu'il est lu.
    const queued = this.inTurn(row) || this.pausedQueues.has(toId) || (info && this.rebond(fromId) > REBONDS_INFOS);
    await this.prompt(toId, message, [], by, undefined, info);
    return { queued, title: to.title };
  }

  /**
   * L'agent montre un fichier à l'humain, comme un artefact de l'app Claude (l'humain, 28/12 : « il faut que les
   * agents aient la même logique que dans Claude, montrer un artefact pour voir des maquettes ou autre ») : une
   * carte dans son fil, qui l'ouvre dans le panneau d'aperçu. Rien ne quitte le poste. Mêmes règles que
   * l'aperçu : dans le dossier de la session ou écrit par elle, jamais un fichier de secrets.
   */
  showArtifact(id: string, path: string, title?: string): { path: string; name: string } {
    const row = this.store.getSession(id);
    if (!row) throw new Error("session inconnue");
    const found = locate(row.cwd, path, this.writtenFiles(id));
    const t = title?.replace(/\s+/g, " ").trim().slice(0, 200);
    this.emitEvent(id, row.provider, "artifact", { path: found.rel, ...(t ? { title: t } : {}) });
    return { path: found.rel, name: found.rel.split("/").pop()! };
  }

  /**
   * Le message d'un agent glissé dans le tour en cours de la destinataire : elle le lit à sa prochaine étape, au lieu
   * d'attendre la fin d'un tour qui peut durer une heure (l'humain, 28/12 : « il faut que les agents puissent
   * communiquer entre eux sans que j'intervienne »). Seulement dans un tour de HUD, file ni en pause ni en
   * vidange. `false` : rien n'est parti, le message suit le chemin ordinaire (départ ou file).
   */
  private async steer(id: string, row: SessionRow, text: string, from: From, info: boolean): Promise<boolean> {
    const live = this.live.get(id);
    if (!live?.steering || live.turnStart === null || !this.hudTurns.has(id) || row.archived) return false;
    if (this.pausedQueues.has(id) || this.draining || this.stopped) return false;
    let res: { outcome?: unknown } | null = null;
    try {
      // « promptRequired » : si le tour vient de finir, l'agent ne lance rien de lui-même et nous rend la main.
      res = await live.conn.request("_session/steering", { sessionId: live.providerSessionId, prompt: [{ type: "text", text: wrapFor(from, text) }], _meta: { steering: { idleBehavior: "promptRequired" } } }, 15_000);
    } catch {
      return false;
    }
    if (res?.outcome !== "injected" || !this.store.getSession(id)) return false;
    if (!info) this.rebonds.delete(id); // une vraie demande est entrée : ce tour n'est plus un simple réveil
    this.emitEvent(id, row.provider, "user_message", { text, from, ...(info ? { info: true } : {}) });
    return true;
  }

  /**
   * La fin d'un tour d'une fille remonte à sa mère : tout de suite si c'est la
   * mère qui avait demandé ce tour (elle attend la réponse), sinon au prochain
   * tour de la mère, sans la réveiller (l'humain menait la fille lui-même).
   */
  private report(id: string, reply: string, failure: string | null, stopReason: string | null): void {
    const asked = this.turnFrom.get(id) ?? null;
    this.turnFrom.delete(id);
    if (this.compactages.has(id)) return; // un ménage de HUD n'est pas un rapport
    const row = this.store.getSession(id);
    if (!row?.parentId || this.removed.has(row.parentId)) return;
    const mother = this.store.getSession(row.parentId);
    if (!mother) return;
    const from: From = { id, title: row.title, kind: "report" };
    const said = reply.trim();
    const text = failure
      ? `Le tour de « ${row.title} » a échoué : ${failure}`
      : stopReason === "cancelled"
        ? `Le tour de « ${row.title} » a été interrompu.${said ? "\n\n" + said : ""}`
        : said
          ? said + (reply.length >= 4000 ? " […]" : "")
          : `« ${row.title} » a fini son tour sans réponse écrite.`;
    // Une mère archivée n'est pas réveillée : le rapport l'attend.
    if (asked === mother.id && !mother.archived) {
      this.prompt(mother.id, text, [], from).catch(() => this.note(mother.id, from, text));
    } else this.note(mother.id, from, text);
  }

  private note(motherId: string, from: From, text: string): void {
    const list = (this.notes.get(motherId) ?? []).filter((n) => n.from.id !== from.id);
    list.push({ from, text });
    this.notes.set(motherId, list.slice(-MAX_NOTES));
  }

  /** Dernière directive de préférences injectée par session (évite de la répéter tant qu'elle ne change pas). */
  private sentPrefs = new Map<string, string>();

  // ── le CTO, le premier agent ──────────────────────────────────────────

  private dossierCto(): string | null {
    return this.store.getSetting<CtoGarde>(CLE_CTO)?.dossier ?? null;
  }

  private estCto(row: SessionRow): boolean {
    const dossier = this.dossierCto();
    return Boolean(dossier) && row.kind !== "chat" && memeDossier(row.worktree?.origin ?? row.cwd, dossier!);
  }

  private gardesLa(): boolean {
    // Le registre du compte sur lequel il tourne : c'est là que la pose inscrit le paquet.
    const id = this.ficheCto()?.id;
    const cmd = this.command("claude");
    const env = cmd.ok ? (id ? this.onAccount(id, cmd.cmd.env ?? {}) : cmd.cmd.env) : undefined;
    return (this.opts.gardesPosees ?? gardesPosees)(this.dossierCto()!, env?.CLAUDE_CONFIG_DIR);
  }

  /** La conversation du CTO : la vivante d'abord, la plus récente ensuite. */
  private ficheCto(): SessionRow | undefined {
    return this.store.listSessions().filter((s) => this.estCto(s)).sort((a, b) => Number(a.archived) - Number(b.archived) || b.updatedAt - a.updatedAt)[0];
  }

  /**
   * Sa consigne d'aujourd'hui. « carte » seulement avec Claude en Manuel, sans commande déjà permise (ses réglages,
   * ceux du dossier, les « toujours » de la conversation) ; dans le doute, « écrit ».
   */
  private consigneDe(row: SessionRow, sansGardes: boolean, dossierClaude: string | undefined): string {
    const carte =
      row.provider === "claude" &&
      (sansGardes || (row.mode === MANUEL && !row.always.length)) &&
      !commandesPermises([join(dossierClaude ?? join(homedir(), ".claude"), "settings.json"), ...["settings.json", "settings.local.json"].map((f) => join(row.cwd, ".claude", f))]);
    return consigneCto({ harnais: this.gardesLa(), carte });
  }

  /** Le CTO sans ses gardes : sur le disque, ou parce que l'agent en marche est parti sans elles. */
  private sansGardes(row: SessionRow): boolean {
    return this.estCto(row) && (this.live.get(row.id)?.sansGardes === true || !this.gardesLa());
  }

  /** Ce que l'écran en dit : avec Antigravity, ou OpenCode sans les gardes vues chargées, rien n'arrête un geste risqué. */
  private sansProtections(row: SessionRow): boolean {
    if (!this.estCto(row)) return false;
    if (row.provider === "opencode") return !this.gardesOpencode()?.chargee;
    return row.provider !== "claude" || this.sansGardes(row);
  }

  gardesOpencode(): HarnaisOpenCode | undefined {
    return this.opts.opencodeEnv && etatOpencode(this.opts.opencodeEnv);
  }

  /** « Poser » ou « Retirer les gardes » chez OpenCode, sur le clic de l'humain seulement : un geste à la fois. */
  gesteOpencode(geste: "poser" | "retirer"): Promise<BrancherGardesResult> {
    const suite = this.branchements.catch(() => {}).then(() => this.poserOpencode(geste));
    this.branchements = suite;
    return suite;
  }

  private async poserOpencode(geste: "poser" | "retirer"): Promise<BrancherGardesResult> {
    const non = (raison: string): BrancherGardesResult => ({ ok: false, raison, message: null });
    const env = this.opts.opencodeEnv;
    if (!env) return non("HUD ne lit pas la configuration d'OpenCode sur ce service.");
    const sait = (r: string | null): r is string => r !== null && existsSync(join(r, "py", "opencode.py"));
    const duCompte = findHarnaisRoot(this.opts.roots, undefined, this.compteClaude());
    // Pour retirer, la copie posée sait aussi se retirer : un paquet revenu en arrière ne bloque pas le retrait.
    const racine = sait(duCompte) ? duCompte : geste === "retirer" && sait(copiePosee(env)) ? copiePosee(env) : null;
    if (!racine) {
      if (!duCompte) return non("Le paquet harnais est introuvable sur ce poste.");
      return non(`Le paquet harnais de ce compte (${versionDe(duCompte) ?? "version illisible"}) ne sait pas garder OpenCode : il faut la 1.5.0 ou plus.`);
    }
    if (!findPython()) return non("Python est introuvable sur ce poste : les gardes ne pourraient pas tourner.");
    const propres = Object.fromEntries(["HOME", "USERPROFILE", "XDG_CONFIG_HOME"].flatMap((k) => (env[k] ? [[k, env[k]!]] : [])));
    const r = await runHarnais(racine, ["opencode", ...(geste === "retirer" ? ["--retire"] : []), "--go"], { cwd: homedir(), env: propres, timeoutMs: 60_000 });
    // La session CTO sur OpenCode change d'état avec la pose : la liste le dit sans attendre son prochain message.
    for (const s of this.store.listSessions()) if (s.provider === "opencode" && this.estCto(s)) this.emit("session", this.show(s));
    if (!r.ok) return non(`La commande du harnais a échoué : ${(r.stderr || r.stdout).trim().slice(-400) || `code ${r.code}`}`);
    const apres = etatOpencode(env);
    if (geste === "poser" && !apres.posee) return non("La commande a répondu, mais les gardes ne sont pas posées chez OpenCode.");
    if (geste === "retirer" && apres.posee) return non("La commande a répondu, mais les gardes sont toujours chez OpenCode.");
    const message = geste === "poser" ? "Gardes posées pour tous les agents OpenCode de cet ordinateur. Leur chargement se verra à la prochaine session OpenCode." : "Gardes retirées d'OpenCode : plus aucun de ses agents n'est retenu par le harnais.";
    return { ok: true, raison: null, message };
  }

  private sansGardesDisque(row: SessionRow): boolean {
    return this.estCto(row) && !this.gardesLa();
  }

  /** L'agent du CTO a chargé le paquet : le harnais est là pour de bon, et l'écran peut le dire. */
  private prouverHarnais(id: string): void {
    const row = this.store.getSession(id);
    const cto = this.store.getSetting<CtoGarde>(CLE_CTO);
    if (!row || !cto || cto.preuve || !this.estCto(row) || !this.gardesLa()) return;
    this.store.setSetting(CLE_CTO, { dossier: cto.dossier, preuve: true } satisfies CtoGarde);
    if (cto.attente) this.direHarnais(id, "en_place", "Harnais en place : la mémoire et les gardes sont là.");
    this.emit("session", this.show(row));
  }

  private direHarnais(id: string, etat: HarnaisCtoEtat, texte: string, cause?: Cause): void {
    const row = this.store.getSession(id);
    if (!row || this.removed.has(id)) return;
    this.emitEvent(id, row.provider, "history", { role: "notice", harnaisCto: { etat, ...cause }, text: `<${BALISE_HARNAIS_CTO}>${texte}</${BALISE_HARNAIS_CTO}>` });
    this.emit("session", this.show(this.store.getSession(id)!));
  }

  /** Une pose que l'arrêt a coupée ne reste pas « en cours » : elle se dit ratée, avec « Réessayer ». */
  private direPoseCoupee(): void {
    const garde = this.store.getSetting<CtoGarde>(CLE_CTO);
    const id = this.ficheCto()?.id;
    if (garde?.pose?.etat !== "en_cours") return;
    this.store.setSetting(CLE_CTO, { dossier: garde.dossier, pose: { etat: "echec", raison: COUPEE } } satisfies CtoGarde);
    if (id) this.direHarnais(id, "echec", `Le harnais n'est pas posé : ${COUPEE}.`, { raison: COUPEE });
  }

  private readonly paquet = new PaquetHarnais();
  private readonly pose = new PoseCto({
    paquet: this.paquet,
    etatPaquet: () => this.etatPaquet(this.ficheCto()?.id),
    fiche: () => this.ficheCto() ?? null,
    garde: () => this.store.getSetting<CtoGarde>(CLE_CTO) ?? null,
    retenir: (garde) => this.store.setSetting(CLE_CTO, garde),
    posees: () => this.gardesLa(),
    libre: (id) => {
      const row = this.store.getSession(id);
      return !row || !(this.inTurn(row) || this.hudTurns.has(id) || this.departs.has(id) || this.vidages.has(id) || this.connecting.has(id));
    },
    claude: (id) => this.claudeSeul(id),
    dire: (id, etat, texte, cause) => this.direHarnais(id, etat, texte, cause),
    relancer: async (id, coupe) => {
      // Ouvert dans un terminal, il n'est pas à HUD : il prendra le paquet quand on l'y relancera.
      for (let row = this.store.getSession(id); row && !this.outside.has(id); row = this.store.getSession(id)) {
        if (!this.raisonOccupee(row, "au travail") && !this.connecting.has(id)) return void (await this.redemarrer(id));
        await new Promise((r) => setTimeout(r, 200));
        if (coupe.aborted) return;
      }
    },
  });

  /** Claude Code en ligne de commande, sur le compte d'une session ou celui du poste ; un texte : pourquoi on ne peut pas. */
  private async claudeSeul(id?: string): Promise<AgentCommand | string> {
    const cmd = this.command("claude");
    if (!cmd.ok) return cmd.reason;
    const agent = id ? { ...cmd.cmd, env: this.onAccount(id, cmd.cmd.env ?? {}) } : cmd.cmd;
    return (await claudeCli(agent)) ?? { ...agent, args: [...agent.args, "--cli"] };
  }

  private etatPaquet(id?: string): EtatPaquet {
    const cmd = this.command("claude");
    const env = (cmd.ok && cmd.cmd.env) || process.env;
    return this.paquet.etat(id ? this.onAccount(id, env) : env);
  }

  /** Python, Git et le paquet harnais, relus sur ce poste. */
  async lirePoste(sondes?: Sondes): Promise<Prerequis> {
    return { ...(await lirePrerequis(sondes)), harnais: this.etatPaquet() };
  }

  /** Le paquet harnais seul, sans CTO ni compte connecté. Rend la main dès qu'il part ; son état dit la suite. */
  async installerPaquet(sondes?: Sondes): Promise<Prerequis> {
    const { prerequis, python } = await chercherPoste(sondes);
    if (!python || prerequis.git !== "ok") throw new Error(SANS_PREREQUIS);
    const claude = await this.claudeSeul();
    if (typeof claude === "string") throw new Error(`Claude Code n'a pas pu être lancé : ${claude}`);
    void this.paquet.obtenir(claude);
    // Un CTO sans harnais l'attend déjà : il le reçoit du même clic. Les autres agents ne sont pas touchés.
    void this.pose.demander(sondes, true).catch((e: Error) => console.warn("harnais du CTO non posé :", e.message));
    return { ...prerequis, harnais: this.etatPaquet() };
  }

  /** Branche les gardes du harnais sur des agents que HUD vient de créer. Rend ce qui manque, dit à l'humain ; `null` : rien. */
  async inscrireHarnais(agents: { name: string; cwd: string }[]): Promise<string | null> {
    const claude = await this.claudeSeul();
    const dit = (noms: string[], pourquoi: string) => `Les gardes du harnais ne sont pas actives pour ${noms.join(", ")} : ${pourquoi}`;
    if (typeof claude === "string") return dit(agents.map((a) => a.name), claude);
    // Sur le compte que ces agents prendront en démarrant : chaque compte a son registre.
    const compte = this.opts.compteActif?.();
    const manques = await this.paquet.inscrireTous(compte ? { ...claude, env: { ...(claude.env ?? process.env), CLAUDE_CONFIG_DIR: compte } } : claude, agents.map((a) => a.cwd));
    if (!manques.length) return null;
    const { raison, detail } = manques[0]!.cause;
    return dit(agents.filter((a) => manques.some((m) => m.dossier === a.cwd)).map((a) => a.name), detail ? `${raison} (${detail})` : raison);
  }

  /** Le dossier du compte Claude actif, celui qu'une session neuve prend ; vide : celui de la machine. */
  compteClaude(): string {
    if (this.opts.compteActif) return this.opts.compteActif() ?? "";
    const cmd = this.command("claude");
    return (cmd.ok && cmd.cmd.env?.CLAUDE_CONFIG_DIR) || "";
  }

  private sessionsClaude(): SessionRow[] {
    return this.store.listSessions().filter((s) => s.provider === "claude" && s.kind !== "chat" && !s.archived);
  }

  /** Les comptes sur lesquels cet agent démarre : l'actif pour une session neuve, et celui de chacune des siennes. */
  private comptesDe(cwd: string, actif = this.compteClaude(), sessions = this.sessionsClaude()): string[] {
    const siens = sessions.filter((s) => memeDossier(s.cwd, cwd)).map((s) => this.onAccount(s.id, { CLAUDE_CONFIG_DIR: actif }).CLAUDE_CONFIG_DIR ?? "");
    return [...new Set([actif, ...siens])];
  }

  /** Dit de chaque agent si ses gardes manquent. Le CTO a sa propre pose. */
  avecGardes(agents: HarnaisAgentStatus[]): HarnaisAgentStatus[] {
    const cto = this.dossierCto();
    // Lus une fois pour tout le parc : cette lecture se fait sur le fil du service.
    const actif = this.compteClaude();
    const sessions = this.sessionsClaude();
    return agents.map((a) => {
      if (cto && memeDossier(a.cwd, cto)) return a;
      const comptes = this.comptesDe(a.cwd, actif, sessions);
      const gardesManquantes = !comptes.every((c) => gardesActives(a.cwd, c));
      return { ...a, gardesManquantes, harnaisVersion: a.harnaisVersion ?? (gardesManquantes ? null : versionPrise(a.cwd, comptes[0]!)) };
    });
  }

  private branchements: Promise<unknown> = Promise.resolve();

  /** « Brancher les gardes », sur le clic de l'humain : un à la fois, ils partagent les registres des comptes. */
  brancherGardes(cwd: string): Promise<BrancherGardesResult> {
    const suite = this.branchements.catch(() => {}).then(() => this.brancher(cwd));
    this.branchements = suite;
    return suite;
  }

  /** Inscrit le paquet pour ce dossier, sans toucher à ses consignes. */
  private async brancher(cwd: string): Promise<BrancherGardesResult> {
    const non = (raison: string): BrancherGardesResult => ({ ok: false, raison, message: null });
    const cto = this.dossierCto();
    if (cto && memeDossier(cwd, cto)) return non("Les gardes du CTO se posent depuis sa conversation.");
    // Claude réécrit les réglages à l'inscription : illisibles, ce qu'ils portent serait perdu.
    const illisible = reglagesIllisibles([join(cwd, ".claude", "settings.json"), join(cwd, ".claude", "settings.local.json")]);
    if (illisible) return non(illisible);
    if (!findPython()) return non("Python est introuvable sur ce poste : les gardes ne pourraient pas tourner.");
    const claude = await this.claudeSeul();
    if (typeof claude === "string") return non(`Claude Code n'a pas pu être lancé : ${claude}`);
    const comptes = this.comptesDe(cwd);
    const ditCause = (c: Cause) => non(c.detail ? `${c.raison} (${c.detail})` : c.raison);
    for (const compte of comptes) {
      const { CLAUDE_CONFIG_DIR: _, ...env } = claude.env ?? process.env;
      const agent = { ...claude, env: compte ? { ...env, CLAUDE_CONFIG_DIR: compte } : env };
      const absent = await this.paquet.obtenir(agent);
      if (absent) return ditCause(absent);
      const [manque] = await this.paquet.inscrireTous(agent, [cwd]);
      if (manque) return ditCause(manque.cause);
    }
    if (!comptes.every((c) => gardesActives(cwd, c)))
      return non("L'inscription est faite, mais les gardes restent inactives : un réglage de ce dossier (.claude/settings.local.json) ou du compte coupe le paquet.");
    const ouvertes = this.sessionsClaude().some((s) => memeDossier(s.cwd, cwd) && this.live.has(s.id));
    return { ok: true, raison: null, message: `Gardes branchées pour ${basename(cwd)}.${ouvertes ? " Sa conversation ouverte les prendra après « Redémarrer »." : ""}` };
  }

  /** Pose le harnais chez le CTO ; `seule` : à sa création, sans clic, si le paquet est déjà là ou en route. */
  async poserHarnais(sondes?: Sondes, seule = false): Promise<EtatCto> {
    await this.pose.demander(sondes, seule);
    return this.etatCto();
  }

  private harnaisCto(): EtatCto["harnais"] {
    if (!this.dossierCto() || !this.gardesLa()) return "absent";
    return this.store.getSetting<CtoGarde>(CLE_CTO)?.preuve ? "en_place" : "pose";
  }

  /** Pourquoi le CTO ne se crée pas ; `null` s'il peut l'être. */
  private raisonSansCto(): string | null {
    if (this.dossierCto()) return "le CTO a déjà été créé : il ne se recrée pas";
    if (this.store.listSessions().some((s) => s.kind !== "chat")) return "un agent existe déjà : le CTO n'est créé qu'au premier lancement";
    const racine = this.opts.roots[0];
    if (!racine) return "aucun dossier d'agents n'est réglé";
    if (existsSync(racine) && readdirSync(racine).some((n) => n.toLowerCase() === NOM_CTO.toLowerCase())) return "un dossier CTO existe déjà : HUD n'y touche pas";
    return null;
  }

  etatCto(): EtatCto {
    const agents = this.store.listSessions().filter((s) => s.kind !== "chat");
    const cto = this.ficheCto();
    const raison = this.raisonSansCto();
    return { sessionId: cto?.id ?? null, creable: raison === null, raison, agentExiste: agents.some((s) => !this.estCto(s)), gardesManquantes: cto ? this.sansProtections(cto) : false, harnais: this.harnaisCto(), pose: this.pose.etat() };
  }

  private creationCto: Promise<SessionSummary> | null = null;

  /** Le dossier `CTO`, vide, et sa conversation. Deux demandes en même temps n'en font qu'un. */
  creerCto(provider: ProviderId): Promise<SessionSummary> {
    this.creationCto ??= this.faireCto(provider).finally(() => (this.creationCto = null));
    return this.creationCto;
  }

  private async faireCto(provider: ProviderId): Promise<SessionSummary> {
    const raison = this.raisonSansCto();
    if (raison) throw new Error(raison);
    const cmd = this.command(provider);
    if (!cmd.ok) throw new Error(cmd.reason);
    consigneCto({ harnais: false, carte: false }); // illisible : on le sait avant d'avoir rien créé
    const racine = this.opts.roots[0]!;
    mkdirSync(racine, { recursive: true });
    const dossier = join(racine, NOM_CTO);
    mkdirSync(dossier); // pas `recursive` : un dossier apparu entre-temps n'est pas repris
    try {
      // Retenu avant de lancer l'agent : sa consigne et le mode Manuel valent dès son premier départ.
      this.store.setSetting(CLE_CTO, { dossier: realpathSync.native(dossier) } satisfies CtoGarde);
      const session = await this.create({ provider, cwd: dossier, title: NOM_CTO });
      this.pin(session.id, true); // épinglé d'office, désépinglable comme les autres
      return this.get(session.id)!;
    } catch (e) {
      this.store.setSetting(CLE_CTO, null);
      rmdirSync(dossier);
      throw e;
    }
  }

  /** La base, pour les routes des réglages par défaut (`reglages-routes.ts`). */
  base(): Store {
    return this.store;
  }

  /** Les variables que Claude ne lit qu'à son démarrage : contexte et sous-agents. */
  private envClaude(row: SessionRow): Record<string, string | undefined> {
    return { ...claudeContextEnv(resolveAgentPolicy(this.contextPolicy(), row.cwd, row.title), row.model), ...sousAgentsEnv(reglageDe(this.store, row)) };
  }

  /** Ce qu'OpenCode ne lit qu'à son démarrage ; `null` : rien à lui donner. Une conversation demande toujours. */
  private configOpencode(row: SessionRow): string | null {
    const deja = dejaRegle();
    if (!this.opts.opencodeDir || deja.tout) return null;
    const demander = !deja.droits && (row.kind === "chat" || chargerReglages(this.store).moteurs.opencode.autorisations === "default");
    // Avant sa première ouverture, son modèle n'est pas connu : c'est celui qu'OpenCode donne à ses sessions.
    const sessions = row.model ? [row] : this.store.listSessions();
    const modele = row.model ?? enService(this.store, sessions).opencode?.modele?.id ?? null;
    return configOpencode(reglageDe(this.store, row), { modele, effort: row.effort }, catalogue(this.store, sessions).opencode?.efforts ?? {}, demander);
  }

  /** L'agent tourne avec des réglages d'OpenCode changés depuis : ils attendent son prochain démarrage. */
  reglagesEnRetard(id: string): boolean {
    const live = this.live.get(id);
    const row = live && this.store.getSession(id);
    return Boolean(row && row.provider === "opencode" && live.reglagesEnv !== JSON.stringify(this.configOpencode(row)));
  }

  /** L'autorisation d'une nouvelle session de ce moteur ; `null` : la sienne. */
  private modeDeDepart(provider: ProviderId): string | null {
    // OpenCode reçoit la sienne à son lancement (`configOpencode`), pas en mode de session.
    if (provider === "opencode") return null;
    const m = chargerReglages(this.store).moteurs[provider].autorisations ?? AUTORISATION_DE_DEPART[provider] ?? null;
    // Le contournement éteint depuis que la case a été réglée : la session demande.
    return m === TOUT && provider !== "antigravity" && !this.agentPrefs().allowBypassMode ? MANUEL : m;
  }

  /**
   * Ses réglages de démarrage ou son compte ont changé depuis qu'il tourne : il repart sur la même conversation, avant le message.
   * Jamais pendant que ses sous-agents ou une commande travaillent : il faudra alors un message de plus.
   */
  private repartirSiRegle(id: string): void {
    const live = this.live.get(id);
    const row = this.store.getSession(id);
    if (!live || !row || row.provider !== "claude" || this.outside.has(id) || this.connecting.has(id) || this.vidages.has(id)) return;
    // Le CTO dont la consigne a changé (gardes posées, mode, commandes permises) repart avec la neuve.
    const change = this.estCto(row) && live.consigne !== this.consigneDe(row, this.sansGardesDisque(row), live.dossierClaude);
    if (!change && live.compte === this.compteDe(id) && live.reglagesEnv === JSON.stringify(this.envClaude(row))) return;
    if (live.paralleles.auTravail().length || this.hasBackgroundCommand(id, live)) return;
    clearInterval(live.suiviJournal?.timer);
    live.recycling = true;
    // Un échec se dira à qui l'attend : le message qui part, juste après.
    this.relancer(id, live).catch(() => {});
  }

  /** L'ancien compte de ceux qui redémarrent : le neuf ne se montre qu'une fois l'agent parti dessus. */
  private enRoute = new Map<string, string>();

  /** L'ancien fini, le neuf part. Un message écrit entre-temps attend ce même départ au lieu d'en lancer un autre. */
  private relancer(id: string, live: Live): Promise<Live> {
    clearTimeout(live.idleTimer);
    this.live.delete(id);
    if (live.compte !== undefined) this.enRoute.set(id, live.compte);
    live.conn.close();
    const p = live.conn.done
      .then(() => this.doConnect(id))
      .finally(() => {
        this.connecting.delete(id);
        this.enRoute.delete(id);
        const row = this.stopped || this.removed.has(id) ? null : this.store.getSession(id);
        if (row) this.emit("session", this.show(row));
        this.suivreCompte(id); // le compte a pu changer encore pendant ce départ
      });
    this.connecting.set(id, p);
    return p;
  }

  /** Les agents à faire passer sur leur compte, et combien redémarrent à la fois : tous ensemble, ils étoufferaient le poste. */
  private aPasser = new Set<string>();
  private passages = 0;

  /**
   * Un agent allumé sur un autre compte que le sien redémarre dessus, sur la même conversation : tout de suite au repos,
   * sinon quand il se libère (fin de tour, de ses sous-agents, de ses commandes). Le réglage seul ne change rien à un
   * agent qui tourne : cinq ont ainsi vidé l'ancien compte sans que rien ne le montre (l'humain, 30/12/2026).
   */
  private suivreCompte(id: string): void {
    if (this.aPasser.has(id) || !this.peutPasser(id)) return;
    this.aPasser.add(id);
    void this.passerLesSuivants();
  }

  private peutPasser(id: string): boolean {
    const live = this.live.get(id);
    if (this.stopped || this.draining || !live || live.conn.isClosed || live.recycling || live.compte === undefined) return false;
    const row = this.store.getSession(id);
    if (row?.provider !== "claude" || this.outside.has(id) || this.connecting.has(id) || this.hudTurns.has(id) || this.departs.has(id) || this.starting.has(id)) return false;
    return live.compte !== this.compteDe(id) && !this.raisonOccupee(row, "au travail") && !this.hasBackgroundCommand(id, live) && !live.paralleles.commandes().some((c) => c.suivie);
  }

  private async passerLesSuivants(): Promise<void> {
    if (this.passages >= REPRISES_ENSEMBLE) return;
    this.passages++;
    try {
      for (const id of this.aPasser) {
        this.aPasser.delete(id);
        // Il a pu se remettre au travail, ou revenir à son compte, pendant qu'il attendait son tour.
        if (!this.peutPasser(id)) continue;
        await this.redemarrer(id).catch((e: Error) => {
          const row = this.store.getSession(id);
          if (row && !this.stopped && !this.removed.has(id)) this.emitEvent(id, row.provider, "error", { message: `Le changement de compte n'a pas abouti : ${e.message}` });
        });
      }
    } finally {
      this.passages--;
    }
  }

  private async accorderReglages(id: string, live: Live): Promise<void> {
    const row = this.store.getSession(id);
    if (!row || this.outside.has(id) || this.stopped || this.removed.has(id)) return;
    await accorder(id, {
      store: this.store,
      effortOption: live.effortOption,
      modele: (m) => this.setModel(id, m, { auto: true }),
      effort: (o, v) => this.setOption(id, o, v, { auto: true }),
      refus: (text) => this.emitEvent(id, row.provider, "history", { role: "notice", text }),
    });
  }

  /** Politique de plafonds de contexte et d'auto-compactage (par profil et par agent). */
  contextPolicy(): ContextPolicy {
    return loadContextPolicy(this.store);
  }

  /** Enregistre la politique de contexte et d'auto-compactage dans la base HUD. */
  setContextPolicy(policy: ContextPolicy): ContextPolicy {
    return saveContextPolicy(this.store, policy);
  }

  /** Ce que le menu des modèles garde et compte : ses routes le lisent ici. */
  get modeles() {
    return this.store.modeles;
  }

  /** Préférences globales d'agents (style de sortie, préfixe de branche, vue de transcription…). */
  pageShelf(): PageShelf {
    const kept = PageShelf.safeParse(this.store.getSetting("pageShelf") ?? {});
    return kept.success ? kept.data : PageShelf.parse({});
  }

  setPageShelf(shelf: PageShelf): PageShelf {
    this.store.setSetting("pageShelf", shelf);
    return shelf;
  }

  agentPrefs(): AgentPrefs {
    return loadAgentPrefs(this.store);
  }

  /** Enregistre les préférences globales d'agents dans la base HUD. */
  setAgentPrefs(prefs: AgentPrefs): AgentPrefs {
    const saved = saveAgentPrefs(this.store, prefs);
    if (saved.autoArchiveDays !== null) void this.sweepInactiveSessions();
    return saved;
  }

  /** Archive les sessions au repos inactives depuis plus de `autoArchiveDays` jours (hors sessions épinglées). */
  async sweepInactiveSessions(): Promise<number> {
    const days = this.agentPrefs().autoArchiveDays;
    if (!days || days <= 0) return 0;
    const cutoff = Date.now() - days * 86_400_000;
    let count = 0;
    for (const s of this.store.listSessions()) {
      if (s.archived || s.pinned || s.status !== "idle") continue;
      if (s.updatedAt > 0 && s.updatedAt < cutoff) {
        try {
          await this.archive(s.id, true);
          count++;
        } catch {
          /* ignore si la session est repartie entre-temps */
        }
      }
    }
    return count;
  }

  /**
   * Les sessions qu'un arrêt couperait : un tour en vol, ou une demande que l'agent attend encore. Une question
   * mise de côté n'en est pas une : elle reste ouverte dans la base et sa réponse repartira en message.
   */
  nonAuRepos(): { id: string; title: string; provider: string; status: string }[] {
    return this.store
      .listSessions()
      .filter((r) => !r.archived && this.occupee(r))
      .map((r) => ({ id: r.id, title: r.title, provider: r.provider, status: r.status }));
  }

  /**
   * Arrête le service seulement s'il est au repos, d'un seul tenant : le contrôle et la fermeture aux nouveaux
   * tours se font sans rien attendre entre les deux. Rend les sessions qui empêchent l'arrêt (vide : accordé).
   */
  fermerSiRepos(): { id: string; title: string; provider: string; status: string }[] {
    const actives = this.nonAuRepos();
    if (!actives.length) this.draining = true;
    return actives;
  }

  /** Un arrêt lui couperait du travail : un tour en cours, ou des sous-agents qui continuent après lui. */
  private occupee(row: SessionRow): boolean {
    return this.inTurn(row) || (this.live.get(row.id)?.paralleles.auTravail().length ?? 0) > 0;
  }

  /** Pourquoi la session ne peut pas s'éteindre maintenant ; rien si elle le peut. */
  private raisonOccupee(row: SessionRow, tour: string): string | null {
    if (this.vidages.has(row.id)) return "sa conversation se vide : attends un instant";
    if (this.inTurn(row)) return tour;
    return this.occupee(row) ? "ses sous-agents travaillent encore : attends leur fin ou arrête-les" : null;
  }

  list(): SessionSummary[] {
    return this.store.listSessions().map((r) => this.show(r));
  }

  get(id: string): SessionSummary | null {
    const r = this.store.getSession(id);
    return r ? this.show(r) : null;
  }

  /** Le dossier demandé, vérifié : il existe et il est sous un dossier autorisé. */
  checkCwd(cwd: string): string {
    const abs = resolve(cwd);
    if (!existsSync(abs) || !statSync(abs).isDirectory()) throw new Error("ce dossier n'existe pas : " + cwd);
    const real = realpathSync.native(abs);
    // Les copies isolées et les conversations vivent dans le dossier du service : une session y travaille de plein droit.
    const allowed = [...this.opts.roots, ...[this.opts.worktreesDir, this.opts.chatsDir].filter((d): d is string => Boolean(d))];
    const ok = allowed.some((root) => existsSync(root) && inside(real, realpathSync.native(root)));
    if (!ok) throw new Error("ce dossier est hors des dossiers autorisés de HUD : " + cwd);
    return real;
  }

  private emitEvent(sessionId: string, provider: ProviderId, type: EventType, payload: unknown): NormalizedEvent {
    // Le premier signe de l'agent (ou la fin de son tour) : il a ce qui est parti. La trace se pose avant lui.
    if (RECU.has(type) && !(type === "turn_complete" && (payload as { stopReason?: string }).stopReason === "cancelled_unsent")) this.avis.recu(sessionId);
    const ev = this.store.appendEvent(sessionId, provider, type, payload);
    this.emit("event", ev);
    this.follow(sessionId, type, payload);
    if (type === "message_queued" || type === "message_unqueued" || type === "queue_updated") this.direFile(sessionId);
    if (type === "artifact" || type === "turn_complete" || (type === "tool_use_update" && (payload as { status?: string }).status === "completed")) this.avis.verifier(sessionId);
    return ev;
  }

  /** Redit à la garde du harnais les demandes de l'humain qui attendent ; ni celles des agents, ni une compaction. */
  private direFile(id: string): void {
    const messages = (this.queues.get(id) ?? []).filter((q) => !q.from && !COMPACT.test(q.text.trim())).map((q) => q.text.trim() || "(image)");
    this.garde?.dire(id, this.outside.get(id)?.conversation ?? this.store.getSession(id)?.providerSessionId ?? null, { paused: this.pausedQueues.has(id), messages });
  }

  /** La réponse en cours de chaque session, le temps du tour : elle devient l'aperçu à la fin. */
  private replies = new Map<string, string>();

  /** Ce que chaque agent de terminal laisse tourner en fond, et le dernier geste dit à l'écran. */
  private background = new Map<string, Tache[]>();
  private gestes = new Map<string, string>();

  tasks(id: string, list: Tache[]): void {
    if (JSON.stringify(this.background.get(id) ?? []) === JSON.stringify(list)) return;
    this.background.set(id, list);
    const row = this.store.getSession(id);
    if (row) this.emit("session", this.show(row));
  }

  /** L'aperçu de la liste suit la conversation : le message envoyé, puis la réponse quand le tour finit. */
  private follow(id: string, type: EventType, payload: unknown): void {
    const live = this.live.get(id);
    if (live) {
      const p = payload as { toolCallId?: unknown; kind?: unknown; status?: unknown } | null;
      const callId = typeof p?.toolCallId === "string" ? p.toolCallId : null;
      if (type === "tool_use_start" && callId) {
        if (p?.kind === "execute" && p?.status !== "completed" && p?.status !== "failed") {
          for (const prev of live.openExecTools) if (prev !== callId) live.bgTools.add(prev);
          live.openExecTools.add(callId);
        } else {
          for (const prev of live.openExecTools) live.bgTools.add(prev);
        }
      } else if (type === "assistant_text_delta") {
        for (const prev of live.openExecTools) live.bgTools.add(prev);
      } else if (type === "tool_use_update" && callId && (p?.status === "completed" || p?.status === "failed")) {
        live.openExecTools.delete(callId);
        live.bgTools.delete(callId);
      } else if (type === "turn_complete") {
        live.openExecTools.clear();
        live.bgTools.clear();
      }
    }
    if (type === "user_message" || type === "thinking_delta" || type === "tool_use_start" || type === "history" || type === "turn_complete") this.dernierTexte.delete(id);
    if (type === "user_message" || type === "assistant_text_delta" || type === "thinking_delta" || type === "tool_use_start" || type === "tool_use_update") {
      const doing = this.store.doing(id);
      const r = this.gestes.get(id) === doing ? null : this.store.getSession(id);
      this.gestes.set(id, doing);
      if (r) this.emit("session", this.show(r));
    }
    const text = String((payload as { text?: unknown } | null)?.text ?? "");
    if (type === "user_message") {
      this.replies.delete(id);
      const p = preview(text);
      if (p) this.touch(id, { preview: p });
    } else if (type === "assistant_text_delta") {
      const sofar = this.replies.get(id) ?? "";
      // Le début suffit à l'aperçu : on ne garde pas toute une longue réponse en mémoire.
      if (sofar.length < 4000) this.replies.set(id, sofar + text);
    } else if (type === "turn_complete") {
      const p = preview(this.replies.get(id) ?? "");
      this.replies.delete(id);
      if (p && this.store.getSession(id)) this.touch(id, { preview: p });
    } else if (type === "error") {
      const r = this.store.getSession(id);
      if (r) this.emit("session", this.show(r));
    }
  }

  private touch(id: string, patch: Parameters<Store["updateSession"]>[1]): void {
    const r = this.store.updateSession(id, patch);
    if (r) this.emit("session", this.show(r));
    if (r && patch.providerSessionId !== undefined) this.direFile(id); // la fiche porte le nom de la conversation
  }

  private written = new Map<string, { seq: number; paths: string[] }>();

  /**
   * Les fichiers que la session a écrits elle-même (ses gestes « modifier » finis), où
   * qu'ils soient : l'écran peut les ouvrir même hors de son dossier. Recalculé seulement
   * quand la session a de nouveaux événements.
   */
  /** Consommation réelle de jetons par agent et moteur sur une période (Claude + Antigravity). */
  tokenStats(period: TokenPeriod = "24h", provider: TokenProviderFilter = "all"): TokenStatsReport {
    return computeTokenStats(this.store, { period, provider, claudeProjectRoots: this.racinesJournaux() });
  }

  /** Les dossiers où Claude Code écrit ses conversations, tous comptes confondus. */
  racinesJournaux(): string[] {
    const main = this.opts.claudeProjectsDir === undefined ? join(homedir(), ".claude", "projects") : this.opts.claudeProjectsDir;
    return [main, ...(this.opts.otherProjectsDirs?.() ?? [])].filter((r): r is string => Boolean(r));
  }

  /** Une image que l'agent a regardée, pour le fil : depuis le journal de Claude Code ou directement sur disque (Antigravity). */
  async toolImage(id: string, call: string): Promise<{ type: string; data: Buffer } | null> {
    const row = this.store.getSession(id);
    if (!row) return null;
    const d = this.outside.get(id);
    const courante = d?.conversation ?? row.providerSessions?.claude ?? row.providerSessionId;
    // Une image d'avant un vidage se relit dans le journal de sa conversation d'alors.
    for (const conversation of [...(courante ? [courante] : []), ...anciennes(this.store, id, "claude")]) {
      const main = this.opts.claudeProjectsDir === undefined ? join(homedir(), ".claude", "projects") : this.opts.claudeProjectsDir;
      const roots = [d?.projects, main, ...(this.opts.otherProjectsDirs?.() ?? [])];
      for (const root of roots) {
        const file = root && findTranscriptFile(d?.cwd ?? row.cwd, conversation, root);
        if (file) {
          const found = await toolImage(file, call);
          if (found) return found;
        }
      }
    }
    // Antigravity (ou image lue par read_file hors journal Claude) : relire le fichier image si toujours présent.
    const events = this.store.eventsSince(id, 0, row.provider);
    for (let i = events.length - 1; i >= 0; i--) {
      const ev = events[i]!;
      if (ev.type !== "tool_use_start") continue;
      const p = ev.payload as { toolCallId?: string; input?: Record<string, unknown> };
      if (p.toolCallId !== call) continue;
      const raw = p.input?.Path ?? p.input?.path ?? p.input?.file_path;
      if (typeof raw !== "string" || !raw) break;
      const full = raw.startsWith("/") ? raw : resolve(row.cwd, raw);
      const mime = /\.png$/i.test(full) ? "image/png" : /\.jpe?g$/i.test(full) ? "image/jpeg" : /\.webp$/i.test(full) ? "image/webp" : /\.gif$/i.test(full) ? "image/gif" : null;
      if (!mime) break;
      try {
        const st = statSync(full);
        if (!st.isFile() || st.size > 16 * 1024 * 1024) break;
        return { type: mime, data: readFileSync(full) };
      } catch {
        break;
      }
    }
    return null;
  }

  writtenFiles(id: string): string[] {
    const row = this.store.getSession(id);
    if (!row) return [];
    const known = this.written.get(id);
    if (known && known.seq === row.lastSeq) return known.paths;
    const paths = writtenPaths(this.store.toolEventsOf(id).map((g) => ({ type: g.type, payload: JSON.parse(g.payload) as unknown })));
    this.written.set(id, { seq: row.lastSeq, paths });
    return paths;
  }

  /**
   * Relit dans le journal de Claude Code l'effort qu'il a vraiment pris au dernier tour :
   * c'est ce que « Par défaut » montre entre parenthèses. Annonce la session s'il a changé.
   */
  private noteEffortSeen(row: SessionRow): void {
    if (row.provider !== "claude" || !row.providerSessionId || this.opts.claudeProjectsDir === null) return;
    const seen = readClaudeEffort(row.cwd, row.providerSessionId, this.opts.claudeProjectsDir);
    if (seen === null || !this.store.setEffortSeen(row.id, seen)) return;
    const r = this.store.getSession(row.id);
    if (r) this.emit("session", this.show(r));
  }

  async create(req: CreateSession): Promise<SessionSummary> {
    if (req.kind === "chat") return this.createChat(req);
    if (!req.cwd) throw new Error("il faut un dossier");
    this.refuseBypass(req.mode, req.provider);
    const origin = this.checkCwd(req.cwd);
    const cmd = this.command(req.provider);
    if (!cmd.ok) throw new Error(cmd.reason);
    const id = randomUUID();
    let cwd = origin;
    let worktree: SessionRow["worktree"] = null;
    if (req.isolate) {
      const dir = this.opts.worktreesDir;
      if (!dir) throw new Error("ce service ne fait pas de copie isolée");
      mkdirSync(dir, { recursive: true });
      const hasUserPrefs = Boolean(this.store.getSetting<unknown>("agent_prefs_v1"));
      const prefix = normalizeBranchPrefix(hasUserPrefs ? this.agentPrefs().branchPrefix : this.opts.branchPrefix, "hud/");
      const made = await addWorktree(origin, join(dir, id), branchName(prefix, basename(origin), id));
      cwd = made.cwd;
      worktree = made.worktree;
    }
    const row = this.store.createSession({
      id,
      provider: req.provider,
      title: req.title?.trim() || basename(origin),
      titleFixed: Boolean(req.title?.trim()),
      cwd,
      model: req.model ?? (req.provider === "antigravity" ? ANTIGRAVITY.model : null),
      // Le CTO sans ses gardes part en Manuel, quel que soit le réglage demandé.
      mode: this.dossierCto() && memeDossier(origin, this.dossierCto()!) && !this.gardesLa() ? MANUEL : (req.mode ?? this.modeDeDepart(req.provider)),
      worktree,
    });
    if (req.provider === "antigravity" && (req.model ?? ANTIGRAVITY.model) === ANTIGRAVITY.model) this.store.updateSession(id, { effort: ANTIGRAVITY.effort });
    if (req.model) this.store.poserChoix(id, { modelManuel: true });
    this.emit("session", this.show(row));
    try {
      await this.connect(row.id);
    } catch (e) {
      // La session existe quand même : l'erreur se lit dans son fil, on pourra réessayer.
      this.emitEvent(row.id, row.provider, "error", { message: humanError(row.provider, (e as Error).message) });
    }
    return this.get(row.id)!;
  }

  /**
   * Une conversation : l'agent s'ouvre dans un dossier neuf, à elle, hors de tout
   * projet. Il garde le mode de départ de l'agent (celui qui demande avant
   * d'écrire) : ni dossier ni mode ne se choisissent.
   */
  private async createChat(req: CreateSession): Promise<SessionSummary> {
    const root = this.opts.chatsDir;
    if (!root) throw new Error("ce service n'ouvre pas de conversation");
    const cmd = this.command(req.provider);
    if (!cmd.ok) throw new Error(cmd.reason);
    const id = randomUUID();
    const cwd = join(root, id);
    mkdirSync(cwd, { recursive: true });
    const row = this.store.createSession({ id, provider: req.provider, kind: "chat", title: req.title?.trim() || "Conversation", cwd: realpathSync.native(cwd), model: req.model ?? (req.provider === "antigravity" ? ANTIGRAVITY.model : null) });
    if (req.provider === "antigravity" && !req.model) this.store.updateSession(id, { effort: ANTIGRAVITY.effort });
    if (req.model) this.store.poserChoix(id, { modelManuel: true });
    this.emit("session", this.show(row));
    try {
      await this.connect(row.id);
    } catch (e) {
      this.emitEvent(row.id, row.provider, "error", { message: humanError(row.provider, (e as Error).message) });
    }
    return this.get(row.id)!;
  }

  /** Une session reprise de l'app Claude dont on n'a encore jamais relu la conversation. */
  private wantsHistory(row: SessionRow): boolean {
    return Boolean(row.origin && row.providerSessionId) && !this.store.hasEvent(row.id, "history") && !this.store.aTourne(row.id);
  }

  /**
   * Relit l'historique d'une session reprise directement depuis son fichier disque
   * (quelques millisecondes, sans démarrer d'agent). Rend vrai si l'historique a été chargé.
   */
  hydrate(id: string): boolean {
    const row = this.store.getSession(id);
    return row ? this.hydrateFromDisk(row) : false;
  }

  private hydrateFromDisk(row: SessionRow): boolean {
    if (!this.wantsHistory(row) || row.provider !== "claude" || !row.providerSessionId) return false;
    if (this.opts.claudeProjectsDir === null) return false;
    const msgs = readClaudeTranscript(row.cwd, row.providerSessionId, this.opts.claudeProjectsDir);
    this.noteEffortSeen(row);
    if (!msgs?.length) return false;
    for (const m of msgs) this.emitEvent(row.id, row.provider, "history", m);
    return true;
  }

  /**
   * Précharge en arrière-plan (sans bloquer la boucle ni lancer d'agent) l'historique
   * disque des sessions reprises non encore relues.
   */
  preloadHistory(): void {
    if (this.stopped || this.opts.claudeProjectsDir === null) return;
    const pending = this.store.listSessions().filter((s) => !s.archived && this.wantsHistory(s) && s.provider === "claude" && s.providerSessionId);
    let i = 0;
    const step = () => {
      if (this.stopped || i >= pending.length) return;
      try {
        const row = this.store.getSession(pending[i++]!.id);
        if (row && !row.archived && this.wantsHistory(row)) this.hydrateFromDisk(row);
      } catch {
        return; // base fermée ou arrêt en cours
      }
      if (i < pending.length) setImmediate(step);
    };
    if (pending.length) setImmediate(step);
  }

  /**
   * On ouvre une session : si c'est une session reprise jamais relue, on tente
   * d'abord la lecture directe du transcript disque (~15 ms), sinon l'agent
   * démarre pour redire la conversation d'avant.
   */
  warm(id: string): void {
    const row = this.store.getSession(id);
    if (row) this.avis.verifier(id); // à l'ouverture : un fichier changé hors de HUD rend ses boutons
    if (!row || row.archived || !this.wantsHistory(row) || this.live.has(id)) return;
    if (this.hydrateFromDisk(row) || this.outside.has(id)) return;
    this.connect(id).catch((e: Error) => {
      if (!this.removed.has(id) && this.store.getSession(id)) this.emitEvent(id, row.provider, "error", { message: humanError(row.provider, e.message) });
    });
  }

  /** Lance l'agent de la session s'il ne tourne pas, et rend la liaison. */
  private connect(id: string): Promise<Live> {
    // Jamais un deuxième Claude sur une conversation déjà ouverte dans un terminal : les deux s'écriraient dessus.
    if (this.outside.has(id)) return Promise.reject(new Error("cet agent est ouvert dans un terminal : ce réglage se change dans l'app Claude"));
    const fige = this.figes.size ? this.fige(this.store.getSession(id)?.cwd) : null;
    if (fige) return fige.then(() => this.connect(id));
    const vidage = this.vidages.get(id);
    if (vidage) return vidage.catch(() => {}).then(() => this.connect(id));
    const have = this.live.get(id);
    if (have && !have.conn.isClosed) return Promise.resolve(have);
    const going = this.connecting.get(id);
    if (going) return going;
    const p = this.doConnect(id).finally(() => this.connecting.delete(id));
    this.connecting.set(id, p);
    return p;
  }

  /**
   * `neuve` : une session neuve du moteur derrière la même fiche, sans rien reprendre (conversation vidée). La fiche et
   * l'agent en marche ne changent qu'une fois la neuve ouverte : `basculer` peut encore refuser, et tout reste en l'état.
   */
  private async doConnect(id: string, neuve?: { basculer: () => SessionRow; bascule: () => void }): Promise<Live> {
    const avant = this.store.getSession(id);
    if (!avant) throw new Error("session inconnue");
    // Vidée, elle garde son nom : le moteur ne la renomme pas d'après sa nouvelle conversation.
    const row = neuve ? { ...avant, providerSessionId: null, titleFixed: true } : avant;
    const compte = this.compteDe(id);
    const cmd = this.command(row.provider);
    if (!cmd.ok) throw new Error(cmd.reason);
    const policy = resolveAgentPolicy(this.contextPolicy(), row.cwd, row.title);
    const reglagesEnv = row.provider === "claude" ? this.envClaude(row) : null;
    const opencode = row.provider === "opencode" ? this.configOpencode(row) : null;
    const launchCmd =
      row.provider === "claude"
        ? {
            ...cmd.cmd,
            env: {
              ...this.onAccount(id, cmd.cmd.env ?? {}),
              ...reglagesEnv,
            },
          }
        : row.provider === "antigravity"
          ? {
              ...cmd.cmd,
              env: {
                ...(cmd.cmd.env ?? {}),
                ...antigravityContextEnv(policy),
              },
            }
          : opencode
            ? { ...cmd.cmd, env: { ...(cmd.cmd.env ?? {}), OPENCODE_CONFIG: poserConfig(this.opts.opencodeDir!, id, opencode) } }
            : cmd.cmd;
    if (row.provider === "claude") await this.opts.preparerCompte?.(launchCmd.env?.CLAUDE_CONFIG_DIR, row.providerSessionId);
    const paquet = this.paquetPris(row);
    const conn = new AcpConnection(launchCmd, row.cwd);
    const t = this.opts.initTimeoutMs ?? 60000;
    let ouvert: Live | null = null;
    try {
      const init = await conn.request<any>(
        "initialize",
        {
          protocolVersion: 1,
          // « elicitation.form » : c'est en l'annonçant que l'agent garde son outil de question et nous
          // envoie ses questions en formulaire (mesuré le 08/12/2026 avec Antigravity ; l'adaptateur de
          // Claude coupe son outil de question quand le client ne l'annonce pas).
          // « session.promptSuggestions » : le message suivant que Claude prédit à la fin de chaque tour,
          // en gris dans la saisie vide comme dans l'app Claude. L'adaptateur ne le calcule (une requête
          // par tour, sur le cache du tour) que pour le client qui l'annonce (lu le 10/12/2026).
          // « session.notices » : sans elle, ses avis (« Remote Control connected ») arrivent comme une réponse, jusque dans l'aperçu.
          // « subagents » : chaque sous-agent arrive sous sa propre session, voir `paralleles.ts` (mesuré le 29/12/2026).
          // « asyncTasks » : ses commandes de fond se suivent et s'arrêtent une par une (mesuré le 30/12/2026).
          clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false, elicitation: { form: {} }, session: { promptSuggestions: {}, compaction: {}, notices: {} }, subagents: {}, ...(row.provider === "claude" ? { _meta: TACHES_DE_FOND } : {}) },
          clientInfo: { name: "agent-cockpit", version: "0.1.0" },
        },
        t,
      );
      let res: any = null;
      let sid = row.providerSessionId;
      const canLoad = Boolean(init?.agentCapabilities?.loadSession);
      const images = init?.agentCapabilities?.promptCapabilities?.image === true;
      // L'adaptateur de Claude l'annonce au premier niveau de la réponse (`_meta.steering.supported`, lu le 28/12/2026).
      const steering = init?._meta?.steering?.supported === true;
      const live: Live = { conn, providerSessionId: sid ?? "", pending: new Map(), turnStart: null, images, steering, quota: Boolean(init?.agentCapabilities?.quota), asks: new Map(), booleans: new Set(), fenetres: new Map(), lastUpdate: Date.now(), paquet, paralleles: this.suivreParalleles(id, row.provider), openExecTools: new Set(), bgTools: new Set() };
      ouvert = live;
      conn.avantFermeture = () => this.arreterSesCommandes(live);
      if (reglagesEnv) Object.assign(live, { reglagesEnv: JSON.stringify(reglagesEnv), compte });
      else if (row.provider === "opencode") live.reglagesEnv = JSON.stringify(opencode);
      const sansGardes = this.sansGardesDisque(row);
      if (sansGardes) live.sansGardes = true;
      // Des gardes retirées : la preuve d'avant ne vaut plus.
      if (sansGardes && this.store.getSetting<CtoGarde>(CLE_CTO)?.preuve) this.store.setSetting(CLE_CTO, { dossier: this.dossierCto()! } satisfies CtoGarde);
      if (this.estCto(row)) live.dossierClaude = launchCmd.env?.CLAUDE_CONFIG_DIR;
      if (this.estCto(row) && this.store.getSetting<CtoGarde>(CLE_CTO)?.attente) live.attendPreuve = true;
      // Claude la reçoit avec sa consigne système ; les autres, avec leur premier message.
      const consigne = this.estCto(row) && row.provider === "claude" ? this.consigneDe(row, sansGardes, live.dossierClaude) : undefined;
      live.consigne = consigne;
      // Pendant une reprise, l'agent rejoue l'historique : on l'a déjà, on ne l'écoute pas.
      // Sauf la première fois pour une session reprise de l'app Claude : ses messages d'avant viennent au fil.
      let replaying = false;
      // La reprise a échoué : l'agent peut encore redire l'ancienne conversation le temps de s'éteindre. Le 28/12, elle
      // s'est ainsi réécrite dans le fil.
      let abandonne = false;
      const past = !neuve && this.wantsHistory(row) ? new History() : null;
      // Une session neuve n'écrit rien au fil avant le repère : ce qu'elle dit d'ici là attend la bascule.
      let retenues: [string, any][] | null = neuve ? [] : null;
      const ecouter = (method: string, params: any): void => {
        // La consommation est celle du compte, pas de la session : elle vaut à tout moment, reprise comprise.
        if (method === "quota/status_update") return void this.emit("quota", row.provider, params, compte);
        if (method === "_claude/sdkMessage") {
          const chargee = versionAnnoncee(params?.message);
          if (chargee !== undefined) live.paquet = chargee;
          if (chargee) this.prouverHarnais(id);
          else if (chargee === null && live.attendPreuve && this.store.getSetting<CtoGarde>(CLE_CTO)?.attente) this.pose.echouer(id, { raison: "le CTO est reparti sans charger le harnais" });
          return;
        }
        // Une session supprimée n'écoute plus : son agent peut encore parler le temps de s'éteindre.
        if (method !== "session/update" || abandonne || this.removed.has(id)) return;
        const u = params?.update;
        if (replaying) {
          live.paralleles.connaitre(u);
          return past?.take(u);
        }
        live.lastUpdate = Date.now(); // un sous-agent qui avance est aussi un signe de vie de son agent
        if (live.paralleles.prendre(params?.sessionId, u, () => this.suivreJournal(id, live))) return;
        // Après une reprise, le connecteur redit le modèle de sous-agents d'avant, que HUD ne connaît plus : ce n'est
        // pas celui de l'agent. Le 31/12, deux agents en Opus se sont ainsi affichés en Haiku.
        if (u?.sessionUpdate === "config_option_update" && ((sid && params?.sessionId !== sid) || u._meta?.claudeCode?.parentToolUseId)) return;
        this.onUpdate(id, row.provider, live, u);
      };
      conn.on("notification", (method: string, params: any) => {
        if (retenues) retenues.push([method, params]);
        else ecouter(method, params);
      });
      conn.on("request", (req: IncomingRequest) => this.onRequest(id, row.provider, live, req));
      conn.on("close", (reason: string) => this.onClose(id, row.provider, live, reason));
      // Le nom de l'agent suit sa conversation Claude, même neuve : sans lui, l'app Claude en invente un.
      const nom = row.titleFixed && row.title ? { options: { extraArgs: { name: row.title } } } : {};
      // La consigne du CTO s'ajoute à celle de Claude, sans fichier ; elle part avec le processus.
      const named = row.provider === "claude" ? { _meta: { claudeCode: { emitRawSDKMessages: ECOUTE_INIT, ...nom }, ...(consigne ? { systemPrompt: { append: consigne } } : {}) } } : {};
      // Les dossiers rattachés à cet agent : seulement à un moteur qui les annonce (champ du protocole).
      const enPlus = init?.agentCapabilities?.sessionCapabilities?.additionalDirectories ? this.dossiersDe(row) : [];
      const dossiers = enPlus.length ? { additionalDirectories: enPlus } : {};
      if (sid && canLoad) {
        try {
          replaying = true;
          // Le fil a déjà la conversation : un agent qui sait la reprendre sans la redire le fait ainsi.
          const methode = !past && init?.agentCapabilities?.sessionCapabilities?.resume ? "session/resume" : "session/load";
          res = await conn.request<any>(methode, { sessionId: sid, cwd: row.cwd, mcpServers: this.mcpServers(row), ...dossiers, ...named }, this.opts.repriseTimeoutMs ?? this.opts.initTimeoutMs ?? REPRISE_MS);
          if (this.stopped || this.removed.has(id)) throw new Error("session fermée");
          if (past) for (const m of past.messages()) this.emitEvent(id, row.provider, "history", m);
        } catch (e) {
          // Seule une conversation disparue se remplace. Une reprise lente ou en erreur échoue et se dit : la remplacer
          // faisait perdre à l'agent tout ce qu'il savait, sans un mot (28/12, deux agents).
          if (this.stopped || this.removed.has(id) || !introuvable(e)) {
            abandonne = true;
            throw e;
          }
          sid = null;
          // Vidée et sans réponse depuis : le moteur n'a rien gardé d'elle, et rien ne se perd à en ouvrir une autre.
          const videe = this.store.dernierVidage(id);
          if (!videe || this.store.aReponduDepuis(id, videe))
            this.emitEvent(id, row.provider, "error", { message: "La conversation d'avant n'existe plus chez le fournisseur : l'agent repart d'une conversation neuve, sans le souvenir de ce fil.", enCours: true });
        }
        replaying = false;
      } else {
        sid = null;
      }
      if (!sid) {
        res = await conn.request<any>("session/new", { cwd: row.cwd, mcpServers: this.mcpServers(row), ...dossiers, ...named }, t);
        if (this.stopped || this.removed.has(id)) throw new Error("session fermée");
        sid = res?.sessionId;
        if (typeof sid !== "string" || !sid) throw new Error("l'agent n'a pas donné d'identifiant de session");
      }
      live.providerSessionId = sid;
      // La fiche telle qu'elle est au moment de basculer : un réglage touché pendant l'ouverture tient.
      const voulue = neuve ? neuve.basculer() : row;
      this.nameAgy(row, sid);
      let models = choices(res?.models?.availableModels, "modelId");
      let curModel = res?.models?.currentModelId;
      // Le connecteur de Claude (vu en 0.115.0) ne donne plus de liste de modèles : le modèle est
      // une de ses « options de configuration », et se change par une autre demande.
      // Quand l'agent donne les deux (Antigravity, mesuré le 08/12/2026 : une liste où chaque modèle est
      // répété par niveau d'effort, ET des options où modèle et effort sont séparés), les options font foi :
      // un réglage par chose, et l'écran ne peut pas en montrer deux qui se contredisent.
      const cfg = readConfig(res?.configOptions);
      if (cfg.model) {
        models = cfg.model.choices;
        curModel = cfg.model.value;
        live.modelOption = cfg.model.option;
      }
      if (cfg.effort) live.effortOption = cfg.effort;
      live.booleans = new Set(cfg.booleans);
      noterCatalogue(this.store, row.provider, cfg);
      const modes = choices(res?.modes?.availableModes, "id");
      const patch: Parameters<Store["updateSession"]>[1] = {
        providerSessionId: sid,
        // Vidée, elle ne reprend rien d'avant, pas même chez un autre moteur.
        providerSessions: neuve ? { [row.provider]: sid } : { ...row.providerSessions, [row.provider]: sid },
        ...(neuve ? { titleFixed: true, handoffPending: false, status: "idle" as const, preview: "Conversation vidée" } : {}),
      };
      if (Array.isArray(res?.configOptions)) patch.options = cfg.options;
      if (models.length) patch.models = models;
      // Antigravity n'annonce pas ce mode : HUD l'ajoute à une session de code qui a le mode « auto », et le tient lui-même.
      if (modes.length) patch.modes = row.provider === "antigravity" && row.kind !== "chat" && modes.some((m) => m.id === "auto") ? [...modes.filter((m) => m.id !== TOUT), { id: TOUT, name: "Tout autoriser" }] : modes;
      // Une conversation revient toujours au mode qui demande avant d'agir, quel que soit le défaut réglé chez l'agent.
      const want = { model: voulue.model, mode: voulue.kind === "chat" ? "default" : sansGardes ? null : voulue.mode, effort: voulue.effort };
      const curMode = res?.modes?.currentModeId;
      patch.model = typeof curModel === "string" ? curModel : voulue.model;
      patch.mode = typeof curMode === "string" ? curMode : voulue.mode;
      // Le Manuel du CTO se pose avant que quiconque ait l'agent : refusé par lui, il ne part pas.
      if (sansGardes && modes.some((m) => m.id === MANUEL)) {
        if (curMode !== MANUEL) await conn.request("session/set_mode", { sessionId: sid, modeId: MANUEL }, 20000);
        patch.mode = MANUEL;
        patch.modes = modes.filter((m) => m.id === MANUEL);
      }
      this.live.set(id, live);
      // Qui tourne sur quel compte, et jusqu'à quand : de quoi attribuer les appels de ses sous-agents.
      if (live.compte !== undefined) this.emit("processus", { id, dir: live.compte, fin: conn.done });
      this.contextCache.delete(id); // un agent qui redémarre peut avoir changé de modèle, d'outils, de réglages
      this.touch(id, patch);
      neuve?.bascule();
      for (const [method, params] of retenues ?? []) ecouter(method, params);
      retenues = null;
      // Le modèle, le mode et l'effort voulus (choisis ici, ou repris de l'app Claude), s'ils diffèrent de ceux de l'agent.
      const reglerTout = async () => {
        await this.applyWishes(id, want);
        await this.accorderReglages(id, live);
        if (!neuve) return;
        // Les autres réglages de la conversation d'avant (bascules) : la neuve part avec ceux du moteur.
        for (const o of voulue.options) {
          const ici = this.store.getSession(id)?.options.find((x) => x.id === o.id);
          if (o.id !== "effort" && ici && ici.value !== o.value && ici.choices.some((c) => c.id === o.value)) await this.setOption(id, o.id, o.value, { auto: true });
        }
      };
      // La bascule faite, un réglage refusé se dit dans le fil : la neuve est déjà celle de l'agent.
      if (neuve) await reglerTout().catch((e: Error) => this.emitEvent(id, row.provider, "error", { message: `Conversation vidée, mais un réglage n'a pas pris : ${e.message}` }));
      else await reglerTout();
      return live;
    } catch (e) {
      // Une session neuve abandonnée s'éteint sans rien dire au fil.
      if (neuve && ouvert) ouvert.recycling = true;
      conn.close();
      await Promise.race([conn.done, new Promise((r) => setTimeout(r, 2500))]);
      const tail = conn.stderrTail.trim();
      const msg = (e as Error).message + (tail && !(e as Error).message.includes(tail.slice(-80)) ? " — " + tail.slice(-400) : "");
      throw new Error(msg);
    }
  }

  private paquetPris(row: SessionRow): string | null {
    if (row.provider !== "claude") return null;
    return this.opts.versionPrise?.(row.cwd, this.onAccount(row.id, process.env).CLAUDE_CONFIG_DIR) ?? null;
  }

  /** Les agents en marche, avec la version du paquet que chacun a chargée. */
  versionsChargees(): { sessionId: string; cwd: string; version: string }[] {
    return [...this.live].flatMap(([sessionId, l]) => {
      const cwd = l.paquet && !l.conn.isClosed ? this.store.getSession(sessionId)?.cwd : undefined;
      return cwd ? [{ sessionId, cwd, version: l.paquet! }] : [];
    });
  }

  /**
   * Éteint l'agent d'une session au repos et le relance tout de suite sur la même conversation. Refusé pendant un
   * tour. `reprise` : faux quand le fournisseur n'a pas su rouvrir la conversation, et que l'agent repart d'une neuve.
   * `eteint` : aucun agent ne tournait, il n'y avait rien à redémarrer.
   */
  async redemarrer(id: string): Promise<{ reprise: boolean; eteint?: true }> {
    const aller = () => {
      const row = this.store.getSession(id);
      if (!row) throw new Error("session inconnue");
      if (this.stopped || this.draining) throw new Error("HUD est en train de s'arrêter");
      if (this.outside.has(id)) throw new Error("l'agent est ouvert dans un terminal : redémarre-le là-bas");
      const non = this.raisonOccupee(row, "l'agent travaille encore : attends la fin de son tour");
      if (non) throw new Error(non);
      return row;
    };
    aller();
    // Il démarre déjà : on attend qu'il soit là, et s'il a pris la version inscrite il n'y a rien à refaire.
    const encours = this.connecting.get(id);
    if (encours) {
      const l = await encours.catch(() => null);
      if (l && l.paquet === this.paquetPris(aller())) return { reprise: true };
    }
    const row = aller();
    const live = this.live.get(id);
    if (!live) return { reprise: true, eteint: true }; // il prendra tout à son prochain message
    this.unwatch(id);
    const neuf = await this.relancer(id, live);
    return { reprise: neuf.providerSessionId === row.providerSessionId };
  }

  /** Les conversations en train de se vider : ce qui leur arrive attend la session neuve. */
  private vidages = new Map<string, Promise<{ deja?: true }>>();

  /**
   * Vide la conversation : la même fiche, une session neuve du moteur, démarrée comme une neuve. Le fil garde tout,
   * avec un repère. Deux demandes n'en font qu'une ; `deja` : rien ne s'est dit depuis le début ou le dernier vidage.
   * La neuve s'ouvre avant que l'ancienne s'éteigne : si elle ne s'ouvre pas, rien n'a changé.
   */
  vider(id: string, clientId?: string): Promise<{ deja?: true }> {
    const encours = this.vidages.get(id);
    if (encours) return encours;
    const p = this.viderLaConversation(id, clientId).finally(() => this.vidages.delete(id));
    this.vidages.set(id, p);
    return p;
  }

  /** Pourquoi la conversation ne peut pas se vider maintenant ; rien si elle le peut. */
  private refusVider(id: string): string | null {
    const row = this.store.getSession(id);
    if (!row || this.removed.has(id)) return "session inconnue";
    if (this.stopped || this.draining) return "HUD est en train de s'arrêter";
    if (this.outside.has(id)) return "l'agent est ouvert dans un terminal : vide la conversation là-bas";
    if (row.archived) return "la session est archivée : ressors-la d'abord";
    if (this.figes.size && this.fige(row.cwd)) return "son profil est en train de changer : attends un instant";
    const live = this.live.get(id);
    if (row.status === "waiting_permission" || live?.pending.size) return "une autorisation attend ta réponse : réponds d'abord";
    if (live?.asks.size || this.store.openQuestions(id).length) return "une question attend ta réponse : réponds-y ou écarte-la d'abord";
    if (this.inTurn(row) || this.hudTurns.has(id) || this.departs.has(id)) return "l'agent travaille : attends la fin de son tour, ou interromps-le";
    if (this.queues.get(id)?.length) return "un message attend encore dans la file : retire-le, ou laisse-le partir";
    if (live?.paralleles.auTravail().length) return "ses sous-agents travaillent encore : attends leur fin ou arrête-les";
    if (live && (live.paralleles.commandes().some((c) => c.suivie) || this.hasBackgroundCommand(id, live))) return "une tâche de fond tourne encore : attends sa fin ou arrête-la";
    return null;
  }

  private async viderLaConversation(id: string, clientId?: string): Promise<{ deja?: true }> {
    // Il démarre, ou son contexte se mesure : on attend qu'il ait fini. Cette attente vient toujours en premier.
    await this.connecting.get(id)?.catch(() => {});
    await this.contextGoing.get(id);
    const refuser = () => {
      const non = this.refusVider(id);
      if (non) throw new Error(non);
    };
    refuser();
    let row = this.store.getSession(id)!;
    // Reprise d'ailleurs et jamais relue : sa conversation vient au fil avant de se vider, pour y rester.
    if (this.wantsHistory(row) && !this.hydrateFromDisk(row)) {
      const p = this.doConnect(id).finally(() => this.connecting.delete(id));
      this.connecting.set(id, p);
      await p;
      refuser();
    }
    if (!this.store.aParleDepuis(id, this.store.dernierVidage(id))) return { deja: true };
    row = this.store.getSession(id)!;
    const ancien = this.live.get(id);
    const jauge = this.store.lastEvent(id, "context_usage", row.provider)?.payload as { size: number; limit?: number } | undefined;
    const liste = this.store.lastEvent(id, "plan", row.provider)?.payload as { entries?: unknown[] } | undefined;
    const p = this.doConnect(id, {
      basculer: () => {
        refuser(); // ce qui a pu arriver pendant l'ouverture
        return this.store.getSession(id)!;
      },
      // La fiche porte la neuve : le reste suit d'un seul tenant, sans rien attendre.
      bascule: () => {
        noterAnciennes(this.store, id, { ...row.providerSessions, ...(row.providerSessionId ? { [row.provider]: row.providerSessionId } : {}) });
        this.unwatch(id);
        for (const m of [this.sentPrefs, this.rebonds, this.turnFrom, this.envoiSeul, this.replies, this.gestes, this.contextCache]) m.delete(id);
        this.pausedQueues.delete(id);
        this.openedBySwap.add(id);
        this.emitEvent(id, row.provider, "history", repere(clientId));
        // Les compteurs repartent : la jauge à zéro dans la même fenêtre, la liste de tâches retirée.
        if (jauge) this.emitEvent(id, row.provider, "context_usage", { used: 0, size: jauge.size, ...(jauge.limit ? { limit: jauge.limit } : {}) });
        if (liste?.entries?.length) this.emitEvent(id, row.provider, "plan", { entries: [] });
      },
    })
      .then((neuf) => {
        if (ancien) {
          ancien.recycling = true;
          clearTimeout(ancien.idleTimer);
          clearInterval(ancien.suiviJournal?.timer);
          ancien.conn.close();
        }
        return neuf;
      })
      .finally(() => this.connecting.delete(id));
    this.connecting.set(id, p);
    try {
      await p;
    } catch (e) {
      throw new Error(`La conversation n'a pas été vidée : ${(e as Error).message}`);
    }
    if (ancien) await Promise.race([ancien.conn.done, new Promise((r) => setTimeout(r, 2500))]);
    return {};
  }

  private fige(cwd: string | undefined): Promise<void> | null {
    return cwd === undefined ? null : ([...this.figes].find(([d]) => memeDossier(d, cwd))?.[1] ?? null);
  }

  private sessionsDu(dossier: string): SessionRow[] {
    return this.store.listSessions().filter((r) => r.kind !== "chat" && memeDossier(r.cwd, dossier));
  }

  /**
   * Arrête les agents d'un dossier au repos, fait `geste`, puis les relance, qu'il ait réussi ou non. Refusé
   * (`AuTravail`) si l'un travaille ; le contrôle et la fermeture aux départs se font sans rien attendre entre les deux.
   */
  async aLArret(dossier: string, geste: (arretes: boolean) => Promise<void>): Promise<{ relances: string[]; echecs: string[]; sessionId: string | null }> {
    if (this.stopped || this.draining) throw new AuTravail("HUD est en train de s'arrêter.");
    if (this.fige(dossier)) throw new AuTravail("Son profil est déjà en train de changer.");
    const rows = this.sessionsDu(dossier);
    for (const r of rows) {
      if (this.outside.has(r.id)) throw new AuTravail("Il est ouvert dans un terminal, hors de HUD : ferme-le d'abord.");
      if (this.connecting.has(r.id) || this.departs.has(r.id) || this.hudTurns.has(r.id)) throw new AuTravail("Il travaille : attends la fin de son tour.");
      const non = this.raisonOccupee(r, "Il travaille : attends la fin de son tour.");
      if (non) throw new AuTravail(non);
      if (this.live.get(r.id)?.paralleles.commandes().some((c) => c.suivie)) throw new AuTravail("Une de ses commandes tourne encore : attends sa fin ou arrête-la.");
    }
    let finir = () => {};
    this.figes.set(dossier, new Promise<void>((r) => (finir = r)));
    const arretes: string[] = [];
    const echecs: string[] = [];
    try {
      const fins: Promise<boolean>[] = [];
      for (const r of rows) {
        const live = this.live.get(r.id);
        if (!live || live.conn.isClosed) continue;
        clearTimeout(live.idleTimer);
        this.unwatch(r.id);
        this.live.delete(r.id);
        live.conn.close();
        arretes.push(r.id);
        fins.push(Promise.race([live.conn.done.then(() => true), new Promise<boolean>((ok) => setTimeout(() => ok(false), 8000).unref())]));
      }
      if ((await Promise.all(fins)).includes(false)) throw new AuTravail("Son agent ne s'est pas arrêté : rien n'est changé, réessaie.");
      await geste(arretes.length > 0);
    } finally {
      this.figes.delete(dossier);
      finir();
      for (const id of arretes) {
        const row = this.store.getSession(id);
        if (!row || this.stopped) continue;
        await this.connect(id).catch((e: Error) => {
          const message = humanError(row.provider, e.message);
          echecs.push(message);
          this.emitEvent(id, row.provider, "error", { message });
        });
      }
      for (const r of rows) void this.next(r.id);
    }
    const recente = rows.filter((r) => !r.archived).sort((a, b) => b.updatedAt - a.updatedAt)[0];
    return { relances: arretes, echecs, sessionId: recente?.id ?? null };
  }

  /** Les conversations de code tenues dans ce dossier ou plus bas ; une copie isolée compte pour son dossier d'origine. */
  private sessionsSous(dossier: string): SessionRow[] {
    const base = cleSansCasse(dossier);
    return this.store.listSessions().filter((r) => {
      if (r.kind === "chat") return false;
      const c = cleSansCasse(r.worktree?.origin ?? r.cwd);
      return c === base || c.startsWith(base + "/");
    });
  }

  /** Pourquoi ce dossier ne peut pas partir maintenant : quelqu'un y travaille ou attend. `null` : tout y est au repos. */
  dossierOccupe(dossier: string): string | null {
    if (this.stopped || this.draining) return "HUD est en train de s'arrêter.";
    if (this.fige(dossier)) return "Son profil est en train de changer : attends un instant.";
    // Rattaché ou non, ce qui travaille chez l'agent principal peut toucher ce dossier.
    const garde = lireGarde(this.store.getSetting(CLE_DOSSIERS));
    const principaux = Object.entries(garde.rattaches).filter(([d]) => memeDossier(d, dossier)).map(([, p]) => p);
    const rows = [...this.sessionsSous(dossier), ...principaux.flatMap((p) => this.sessionsDu(p))];
    for (const r of rows) {
      if (this.outside.has(r.id)) return "Il est ouvert dans un terminal, hors de HUD : ferme-le d'abord.";
      const attend = r.status.startsWith("waiting") || this.connecting.has(r.id) || this.departs.has(r.id) || this.hudTurns.has(r.id);
      if (attend || (!r.archived && this.raisonOccupee(r, "au travail"))) return "Il travaille ou attend ta réponse : réponds-lui, ou attends la fin.";
      if (this.live.get(r.id)?.paralleles.commandes().some((c) => c.suivie)) return "Une de ses commandes tourne encore : attends sa fin ou arrête-la.";
    }
    return null;
  }

  /**
   * Éteint les agents au repos de ce dossier, fait `geste`, puis archive leurs conversations : rien n'en est effacé.
   * Le geste raté, rien n'est archivé, et ils reprendront à leur prochain message.
   */
  async retirerDossier(dossier: string, geste: (ids: string[]) => Promise<void>): Promise<void> {
    const non = this.dossierOccupe(dossier);
    if (non) throw new Error(non);
    const rows = this.sessionsSous(dossier);
    // Contrôle et fermeture aux départs sans rien attendre entre les deux.
    let finir = () => {};
    const attente = new Promise<void>((r) => (finir = r));
    const figes = [...new Set([dossier, ...rows.map((r) => r.cwd)])];
    for (const d of figes) this.figes.set(d, attente);
    try {
      const fins: Promise<boolean>[] = [];
      for (const r of rows) {
        const live = this.live.get(r.id);
        if (!live || live.conn.isClosed) continue;
        clearTimeout(live.idleTimer);
        this.unwatch(r.id);
        this.live.delete(r.id);
        live.conn.close();
        fins.push(Promise.race([live.conn.done.then(() => true), new Promise<boolean>((ok) => setTimeout(() => ok(false), 8000).unref())]));
      }
      if ((await Promise.all(fins)).includes(false)) throw new Error("Son agent ne s'est pas arrêté : rien n'est changé, réessaie.");
      await geste(rows.map((r) => r.id));
      for (const r of rows) if (!r.archived) this.touch(r.id, { archived: true, status: "idle" });
    } finally {
      for (const d of figes) this.figes.delete(d);
      finir();
    }
  }

  /** Les autres dossiers de l'agent de cette conversation, pour le moteur qui sait les prendre. */
  private dossiersDe(row: SessionRow): string[] {
    if (row.kind === "chat" || row.provider !== "claude") return [];
    return dossiersEnPlus(row.worktree?.origin ?? row.cwd, lireGarde(this.store.getSetting(CLE_DOSSIERS)), this.opts.roots);
  }

  lireReglage<T>(cle: string): T | null {
    return this.store.getSetting<T>(cle);
  }

  garderReglage(cle: string, valeur: unknown): void {
    this.store.setSetting(cle, valeur);
  }

  /** Après un redémarrage : ce que l'agent n'a pas pris du modèle et de l'effort réglés pour lui. */
  ecartsReglages(ids: string[]): string[] {
    const ecarts = new Set<string>();
    for (const id of ids) {
      const row = this.store.getSession(id);
      if (!row || row.provider !== "claude") continue;
      const { modele, effort } = reglageDe(this.store, row);
      const choix = this.store.choix(id);
      const m = modele.origine === "agent" && modele.valeur?.service === "claude" ? modele.valeur.id : null;
      if (m && !choix.modelManuel && row.models.length && matchChoice(m, row.models) !== row.model) ecarts.add(`Il n'a pas pris le modèle de la fiche (${m}) : il reste sur ${row.models.find((x) => x.id === row.model)?.name ?? row.model ?? "le sien"}.`);
      const e = effort.origine === "agent" ? effort.valeur : null;
      const o = row.options.find((x) => x.id === "effort");
      if (e && !choix.effortManuel && o && matchChoice(e, o.choices) !== o.value) ecarts.add(`Il n'a pas pris l'effort de la fiche (${e}) : il reste sur ${o.choices.find((x) => x.id === o.value)?.name ?? o.value}.`);
    }
    return [...ecarts];
  }

  /**
   * Donne à l'agent en marche le modèle, le mode et l'effort voulus, chacun s'il
   * diffère du sien et s'il est parmi ses choix ; un refus de l'agent laisse le sien.
   */
  private async applyWishes(id: string, want: { model?: string | null; mode?: string | null; effort?: string | null }): Promise<void> {
    const live = this.live.get(id);
    let row = this.store.getSession(id);
    if (!live || !row) return;
    if (want.mode && want.mode !== row.mode && row.modes.some((m) => m.id === want.mode))
      await this.applyMode(id, want.mode).catch((e: Error) => {
        // Un refus de l'agent laisse le sien ; celui du réglage se dit, sinon la session paraît dans le mode demandé.
        if (e.message === CONTOURNEMENT_ETEINT) this.emitEvent(id, row!.provider, "error", { message: `La session garde son mode de départ : ${e.message}.`, enCours: true });
      });
    const model = matchChoice(want.model, row.models);
    if (model && model !== row.model) await this.setModel(id, model, { auto: true }).catch(() => {});
    row = this.store.getSession(id);
    const o = live.effortOption ? row?.options.find((x) => x.id === live.effortOption) : undefined;
    const effort = o ? matchChoice(want.effort, o.choices) : null;
    if (o && effort && effort !== o.value) await this.setOption(id, o.id, effort, { auto: true }).catch(() => {});
  }

  /** Les réglages que l'agent vient de redire : l'écran les suit, sans rien écrire s'ils n'ont pas bougé. */
  private applyConfig(id: string, live: Live, configOptions: unknown): void {
    if (!Array.isArray(configOptions)) return;
    const row = this.store.getSession(id);
    if (!row) return;
    const cfg = readConfig(configOptions);
    live.booleans = new Set(cfg.booleans);
    noterCatalogue(this.store, row.provider, cfg);
    const patch: Parameters<Store["updateSession"]>[1] = {};
    if (JSON.stringify(cfg.options) !== JSON.stringify(row.options)) patch.options = cfg.options;
    if (live.modelOption && cfg.model?.value && cfg.model.value !== row.model) patch.model = cfg.model.value;
    if (Object.keys(patch).length) this.touch(id, patch);
  }

  private onUpdate(id: string, provider: ProviderId, live: Live, update: any): void {
    live.lastUpdate = Date.now();
    if (live.silentCapture) {
      if (update?.sessionUpdate === "agent_message_chunk" && typeof update.content?.text === "string") {
        live.silentCapture.text += update.content.text;
      }
      return;
    }
    const commands = commandsOf(update);
    if (commands) {
      const row = this.store.getSession(id);
      if (row && JSON.stringify(row.commands) !== JSON.stringify(commands)) this.touch(id, { commands });
      return;
    }
    if (update?.sessionUpdate === "config_option_update") return this.applyConfig(id, live, update.configOptions);
    if (update?.sessionUpdate === "compaction_update" && update.status === "completed" && typeof update.compactionId === "string") {
      if (live.compactee === update.compactionId) return;
      live.compactee = update.compactionId;
    }
    for (const d of fromUpdate(update)) {
      this.separer(id, d);
      if (d.type === "plan") {
        const now = JSON.stringify(d.payload);
        if (now === live.plan) continue;
        live.plan = now;
      }
      if (d.type === "context_usage") {
        const p = d.payload as { used: number; size: number; limit?: number };
        live.lastContextUsed = p.used;
        if (provider === "claude") {
          const modele = this.store.getSession(id)?.model ?? "";
          const fenetre = Math.min(p.size, live.fenetres.get(modele) ?? p.size);
          live.fenetres.set(modele, fenetre);
          if (fenetre < p.size) p.limit = fenetre;
        }
        const now = JSON.stringify(d.payload);
        if (now === live.usage) continue;
        live.usage = now;
      }
      if (d.type === "session_info") {
        const p = d.payload as { title?: string; mode?: string };
        // Le CTO sans ses gardes qui change de mode de lui-même revient en Manuel ; s'il refuse, il s'arrête.
        if (p.mode && live.sansGardes && p.mode !== MANUEL && p.mode !== "plan") {
          void live.conn.request("session/set_mode", { sessionId: live.providerSessionId, modeId: MANUEL }, 20000).catch((e: Error) => {
            this.emitEvent(id, provider, "error", { message: `HUD arrête l'agent : ${CTO_EN_MANUEL} (${e.message}).` });
            live.conn.close();
          });
          continue;
        }
        // Un nom donné par l'humain tient : le titre que l'agent propose ensuite ne le remplace pas.
        const named = this.store.getSession(id)?.titleFixed;
        this.touch(id, { ...(p.title && !named ? { title: p.title } : {}), ...(p.mode && !this.heldMode(id, p.mode) ? { mode: p.mode } : {}) });
      }
      this.emitEvent(id, provider, d.type, d.payload);
    }
    // La proposition du message suivant : l'adaptateur de Claude (0.115.0, `v1/acp-agent.js` et
    // `prompt-suggestions.js` ; relu dans 0.119.0 le 22/12 : `resultArrived`, puis `suggested` qui la
    // jette si Claude travaille) ne l'envoie qu'après le résultat d'un tour, et la jette si Claude
    // travaille encore. Non vide, elle dit donc qu'un travail vient de finir. Vide, elle ne dit
    // rien de sûr : l'ACP la demande aussi quand un travail commence sans requête.
    if (update?.sessionUpdate === "prompt_suggestions_update" && Array.isArray(update.suggestions) && update.suggestions.length > 0) {
      this.outsideTurnEnded(id, live, "signal");
    }
  }

  // ── le silence d'un tour de HUD ──────────────────────────────────────

  private hasBackgroundCommand(id: string, live: Live): boolean {
    if (live.bgTools.size > 0) return true;
    return this.background.get(id)?.some((t) => t.kind !== "serve") ?? false;
  }

  private turnSilenceLimit(id: string, live: Live): number {
    const base = this.opts.turnSilenceMs ?? TURN_SILENCE_MS;
    if (base <= 0) return base;
    if (!this.hasBackgroundCommand(id, live)) return base;
    return Math.max(base, this.opts.turnBgSilenceMs ?? TURN_BG_SILENCE_MS);
  }

  /** Guette le silence de l'agent pendant le tour `turn` (son heure de départ) ; l'attente de l'humain ne compte pas. */
  private guardTurn(id: string, live: Live, turn: number, ms?: number): void {
    const delai = this.turnSilenceLimit(id, live);
    if (delai <= 0) return;
    clearTimeout(this.turnGuards.get(id));
    const t = setTimeout(() => this.turnGuardFires(id, live, turn), ms ?? delai);
    t.unref?.();
    this.turnGuards.set(id, t);
  }

  private turnGuardFires(id: string, live: Live, turn: number): void {
    this.turnGuards.delete(id);
    if (this.stopped || this.removed.has(id) || this.live.get(id) !== live || live.turnStart !== turn) return;
    const delai = this.turnSilenceLimit(id, live);
    // Une demande ouverte attend l'humain, pas l'agent.
    if (live.pending.size || live.asks.size) return this.guardTurn(id, live, turn);
    const quiet = Date.now() - live.lastUpdate;
    if (quiet < delai) return this.guardTurn(id, live, turn, delai - quiet);
    const row = this.store.getSession(id);
    if (!row) return;
    this.emitEvent(id, row.provider, "error", { message: `Aucun signe de l'agent depuis ${delaiLisible(delai)} : HUD interrompt le tour.` });
    // `agy acp` peut rester coincé après un cancel (« executor has not processed the previous input yet ») : on recycle le processus.
    if (row.provider === "antigravity") live.recycleAfterTurn = true;
    this.cancel(id);
    // L'interruption est restée sans effet : l'agent est figé, la liaison se ferme (l'agent et ses enfants s'arrêtent).
    const k = setTimeout(() => {
      if (this.stopped || this.removed.has(id) || this.live.get(id) !== live || live.turnStart !== turn) return;
      live.conn.close();
    }, this.opts.turnKillMs ?? TURN_KILL_MS);
    k.unref?.();
  }

  // ── les tours que HUD n'a pas lancés ──────────────────────────────────

  /** Un tour de HUD démarre ou attend sa réponse (une sonde silencieuse en est un aussi) : sa réponse fait foi. */
  private hudTurnInFlight(id: string, live: Live): boolean {
    return this.hudTurns.has(id) || live.turnStart !== null || Boolean(live.silentCapture);
  }

  /**
   * La session vient de passer au travail (ou d'y rester) alors qu'aucune requête
   * de HUD n'est en vol : un message d'une autre session a réveillé l'agent. Aucune
   * réponse ne viendra dire la fin de ce tour ; un chien de garde la guette.
   */
  private watchOutside(id: string, live: Live): void {
    const delai = this.silenceHors(id, live);
    if (delai <= 0 || this.watchdogs.has(id) || this.hudTurnInFlight(id, live)) return;
    this.armWatchdog(id, live, delai);
  }

  /** Un tour dont l'agent annonce la fin a droit au silence d'un tour de HUD ; les autres, à trois minutes. */
  private silenceHors(id: string, live: Live): number {
    return live.paralleles.enTourSeul() ? this.turnSilenceLimit(id, live) : (this.opts.outsideTurnIdleMs ?? OUTSIDE_TURN_IDLE_MS);
  }

  private armWatchdog(id: string, live: Live, ms: number): void {
    const t = setTimeout(() => this.watchdogFires(id, live), ms);
    t.unref?.();
    this.watchdogs.set(id, t);
  }

  private unwatch(id: string): void {
    clearTimeout(this.watchdogs.get(id));
    this.watchdogs.delete(id);
  }

  private watchdogFires(id: string, live: Live): void {
    this.watchdogs.delete(id);
    if (this.stopped || this.removed.has(id) || this.live.get(id) !== live) return;
    if (this.hudTurnInFlight(id, live)) return; // le tour de HUD a pris la suite : sa réponse fera foi
    const row = this.store.getSession(id);
    if (!row || !this.inTurn(row)) return; // déjà au repos
    const delai = this.silenceHors(id, live);
    if (delai <= 0) return;
    // Une demande ouverte attend l'humain, pas l'agent : elle n'est jamais balayée.
    if (live.pending.size || live.asks.size) return this.armWatchdog(id, live, delai);
    const quiet = Date.now() - live.lastUpdate;
    if (quiet < delai) return this.armWatchdog(id, live, delai - quiet);
    this.outsideTurnEnded(id, live, "silence");
  }

  /**
   * Le tour que HUD n'a pas lancé est fini (l'agent l'a dit, ou s'est tu assez
   * longtemps) : la session revient au repos, le fil le dit, et la file repart.
   */
  private outsideTurnEnded(id: string, live: Live, why: "signal" | "silence"): void {
    if (this.stopped || this.removed.has(id) || this.live.get(id) !== live || this.hudTurnInFlight(id, live)) return;
    if (live.pending.size || live.asks.size) return;
    if (why === "signal" && live.paralleles.enTourSeul()) return; // ce tour-là annonce lui-même sa fin
    const row = this.store.getSession(id);
    if (!row || !this.inTurn(row)) return;
    this.unwatch(id);
    const delai = this.silenceHors(id, live);
    live.paralleles.oublierToursSeuls();
    const text =
      why === "signal"
        ? "L'agent a fini un tour lancé hors de HUD (message d'une autre session ou tâche de fond) : la session revient au repos, les messages en attente partent."
        : `Aucun signe de l'agent depuis ${delaiLisible(delai)} sur un tour lancé hors de HUD (message d'une autre session ou tâche de fond) : HUD remet la session au repos, les messages en attente partent.`;
    this.emitEvent(id, row.provider, "history", { role: "notice", text: `<tour-hors-hud>${text}</tour-hors-hud>` });
    this.touch(id, { status: this.rest(id) });
    this.suivreCompte(id);
    void this.next(id);
  }

  private onRequest(id: string, provider: ProviderId, live: Live, req: IncomingRequest): void {
    if (req.method === "elicitation/create") return this.onElicitation(id, provider, live, req);
    if (req.method !== "session/request_permission") {
      req.reject({ code: -32601, message: "HUD ne fournit pas " + req.method });
      return;
    }
    const tc = req.params?.toolCall ?? {};
    const plan = exitPlan(tc);
    // Le réglage est une décision prise à froid : éteint, la fin d'un plan n'offre pas de le contourner (audit d'Archi, 28/12).
    const permis = this.agentPrefs().allowBypassMode;
    // Le CTO sans ses gardes : aucun « oui » qui vaille pour la suite, et un plan approuvé reste en Manuel.
    const restreint = live.sansGardes === true;
    const offertes = permissionOptions(req.params?.options);
    // Une demande de garde n'offre pas « toujours », et OpenCode n'en transmet pas le motif par ce protocole (2.6.7).
    const sansMotif = provider === "opencode" && !offertes.some((o) => o.kind === "allow_always") && Boolean(this.gardesOpencode()?.posee);
    const options = offertes
      .filter((o) => permis || !plan || !PLAN_SANS_GARDE.test(o.optionId))
      .filter((o) => !restreint || (plan ? !o.kind.startsWith("allow") || o.optionId === "exit-plan-default" : o.kind !== "allow_always"));
    const key = permissionKey(tc);
    const allowOnce = options.find((o) => o.kind === "allow_once");
    const requestId = randomUUID();
    // « Toujours » ne vaut que pour une demande dont on sait qu'elle est ordinaire :
    // jamais pour celle qu'une garde a forcée, ni pour celle dont on ignore l'origine.
    const origin = askOrigin(req.params);
    const sure = origin.nature === "ordinaire" && !restreint;
    const detail = permissionDetail(tc);
    const description = plan ? undefined : permissionDescription(tc);
    const diffs = toolKind(tc.kind) === "edit" ? permissionDiffs(tc) : [];
    const params = detail === undefined && !diffs.length && !plan ? permissionParams(tc) : undefined;
    const base = {
      requestId,
      toolCallId: typeof tc.toolCallId === "string" ? tc.toolCallId : undefined,
      title: typeof tc.title === "string" && tc.title ? tc.title : (tc.name ?? "action"),
      detail,
      ...(description ? { description } : {}),
      ...(diffs.length ? { diffs } : {}),
      ...(params ? { params } : {}),
      kind: toolKind(tc.kind),
      ...(live.paralleles.nom(req.params?.sessionId) ? { subagent: live.paralleles.nom(req.params?.sessionId) } : {}),
      ...(origin.nature === "garde" ? { guard: origin.motif || "une garde demande ton accord" } : {}),
      ...(plan ? { plan } : {}),
      ...(sansMotif ? { sansMotif } : {}),
    };
    const row = this.store.getSession(id);
    // Une conversation refuse d'elle-même ce qui sort de son rôle ; l'écran montre la demande et le refus.
    const refused = row?.kind === "chat" ? chatRefusal(row.cwd, tc) : null;
    if (refused) {
      const no = options.find((o) => o.kind === "reject_once") ?? options.find((o) => o.kind === "reject_always");
      this.emitEvent(id, provider, "permission_request", { ...base, refused, options });
      req.respond(no ? { outcome: { outcome: "selected", optionId: no.optionId } } : { outcome: { outcome: "cancelled" } });
      this.emitEvent(id, provider, "permission_resolved", { requestId, optionId: no?.optionId ?? null, outcome: no ? "selected" : "cancelled" });
      return;
    }
    // « Toujours autoriser » déjà donné pour ce genre d'action dans cette session, ou mode « Tout autoriser »
    // d'Antigravity : jamais pour ce qu'une garde du harnais force, une demande sans origine connue ou un plan.
    const tout = sure && !plan && row?.provider === "antigravity" && row.kind !== "chat" && row.mode === TOUT;
    if (row && allowOnce && sure && (tout || row.always.includes(key))) {
      this.emitEvent(id, provider, "permission_request", { ...base, options });
      req.respond({ outcome: { outcome: "selected", optionId: allowOnce.optionId } });
      this.emitEvent(id, provider, "permission_resolved", { requestId, optionId: ALWAYS, outcome: "selected" });
      return;
    }
    const shown = [...options];
    const offered = Boolean(allowOnce && sure && !options.some((o) => o.kind === "allow_always"));
    if (allowOnce && offered) {
      shown.splice(shown.indexOf(allowOnce) + 1, 0, { optionId: ALWAYS, name: libelleToujours(key), kind: "allow_always" });
    }
    live.pending.set(requestId, { req, options, key, always: offered, plan: plan !== null });
    this.emitEvent(id, provider, "permission_request", { ...base, options: shown });
    this.touch(id, { status: "waiting_permission" });
    this.watchOutside(id, live);
  }

  private onClose(id: string, provider: ProviderId, live: Live, raison: string): void {
    const reason = live.force ? ARRET_FORCE : raison;
    const enPoste = this.live.get(id) === live;
    if (enPoste) {
      this.live.delete(id);
      this.unwatch(id);
    }
    // Fermeture volontaire (recyclage d'un processus `agy acp` coincé) : aucune erreur publiée.
    if (live.recycling) return;
    // Le service s'arrête (la base est peut-être déjà fermée), ou la session vient d'être supprimée : plus rien à écrire.
    if (this.stopped || this.removed.has(id)) return;
    for (const [requestId] of live.pending) {
      this.emitEvent(id, provider, "permission_resolved", { requestId, optionId: null, outcome: "cancelled" });
    }
    live.pending.clear();
    clearInterval(live.suiviJournal?.timer);
    live.paralleles.couper();
    const held = live.asks.size > 0;
    this.dropAsks(live);
    // Un agent déjà remplacé (redémarré, changé de service) finit de s'éteindre : le tour en cours est celui du suivant.
    if (!enPoste) return;
    const row = this.store.getSession(id);
    if (row && (row.status === "running" || row.status === "waiting_permission" || (row.status === "waiting_question" && held))) {
      this.emitEvent(id, provider, "error", { message: reason });
      this.touch(id, { status: this.rest(id) });
    }
  }

  // ── les sous-agents et les commandes en arrière-plan ──────────────────

  /** Ce qui vivait au dernier mot, session par session : après un arrêt du service, il faut dire que c'est coupé. */
  private vifs: Record<string, { agents: SousAgent[]; commandes: CommandeFond[] }> = {};

  private suivreParalleles(id: string, provider: ProviderId): Paralleles {
    const p: Paralleles = new Paralleles(
      (type, payload) => {
        if (this.stopped || this.removed.has(id)) return;
        this.emitEvent(id, provider, type, payload);
        if (type !== "subagent_step") this.garderVifs(id, p);
      },
      () => {
        const row = this.stopped || this.removed.has(id) ? null : this.store.getSession(id);
        if (row) this.emit("session", this.show(row));
        setImmediate(() => this.suivreCompte(id)); // son dernier travail fini, il passe sur le compte qui l'attend
      },
      () => {
        const models = this.store.getSession(id)?.models ?? [];
        const vrai = models.find((m) => m.id === "default")?.description;
        return models.find((m) => m.id !== "default" && m.name === vrai)?.name;
      },
      (ouvert) => {
        const live = this.live.get(id);
        if (live?.paralleles === p) (ouvert ? this.tourSeulOuvert(id, live) : this.tourSeulFini(id, live));
      },
    );
    return p;
  }

  /**
   * L'agent s'est mis au travail de lui-même (sa commande de fond a fini, sa surveillance a vu quelque chose) : sans
   * cela il s'affichait au repos, et l'installation de HUD pouvait le couper en plein travail (31/12).
   */
  private tourSeulOuvert(id: string, live: Live): void {
    if (this.stopped || this.removed.has(id) || this.hudTurnInFlight(id, live)) return;
    // Interrompu dans sa première seconde, Claude a parfois déjà pris le message : il annonce alors un tour à lui, dont
    // la fin ne vient pas toujours, et la session restait « au travail » (mesuré le 31/12 : 5 fois sur 7, sans fin en
    // 40 s, un second « Interrompre » sans effet). L'humain l'a arrêté : il s'arrête, sans se remontrer au travail.
    if (live.arretA !== undefined && Date.now() - live.arretA < ARRET_SUITE_MS) return this.arreterToursSeuls(id, live);
    this.touch(id, { status: this.busy(live) });
    this.unwatch(id); // un délai déjà armé serait celui d'un tour sans fin annoncée
    this.watchOutside(id, live);
  }

  /** Arrête par leur identifiant les tours que l'agent a ouverts seul : `session/cancel` ne finit pas toujours les leurs. */
  private arreterToursSeuls(id: string, live: Live): void {
    for (const asyncTaskId of live.paralleles.toursOuverts())
      live.conn.request<{ stopped?: boolean }>("_session/async_task/stop", { sessionId: live.providerSessionId, asyncTaskId }, this.opts.turnKillMs ?? TURN_KILL_MS).then(
        (r) => {
          // Pour l'agent, il ne tournait déjà plus : sa fin ne sera pas redite.
          if (!r?.stopped) live.paralleles.prendre(live.providerSessionId, { sessionUpdate: "async_task_state_update", asyncTaskId, state: "stopped" });
        },
        // Il ne sait pas les arrêter un par un : l'interruption ordinaire, sauf si un message est reparti entre-temps.
        () => {
          if (this.live.get(id) !== live || this.hudTurnInFlight(id, live) || !live.paralleles.enTourSeul()) return;
          live.conn.notify("session/cancel", { sessionId: live.providerSessionId });
          this.touch(id, { status: this.busy(live) });
          this.watchOutside(id, live);
        },
      );
  }

  /** Ce tour est fini, l'agent l'a dit : la session revient au repos et la file repart. */
  private tourSeulFini(id: string, live: Live): void {
    if (this.stopped || this.removed.has(id) || this.hudTurnInFlight(id, live) || live.pending.size || live.asks.size) return;
    const row = this.store.getSession(id);
    if (!row || !this.inTurn(row)) return;
    this.unwatch(id);
    this.touch(id, { status: this.rest(id) });
    this.suivreCompte(id);
    void this.next(id);
  }

  private garderVifs(id: string, p: Paralleles | null): void {
    const agents = p?.auTravail() ?? [];
    const commandes = p?.commandes() ?? [];
    if (agents.length || commandes.length) this.vifs[id] = { agents, commandes };
    else if (this.vifs[id]) delete this.vifs[id];
    else return;
    this.store.setSetting(VIFS, this.vifs);
  }

  /** Au démarrage : ce qu'un arrêt du service a coupé se dit dans son fil, au lieu d'y tourner pour toujours. */
  private direCoupes(): void {
    const restes = this.store.getSetting<typeof this.vifs>(VIFS);
    if (!restes) return;
    const fin = { state: "lost" as const, endedAt: Date.now() };
    for (const [id, v] of Object.entries(restes)) {
      const row = this.store.getSession(id);
      if (!row) continue;
      for (const a of v.agents ?? []) this.store.appendEvent(id, row.provider, "subagent", { ...a, ...fin });
      for (const c of v.commandes ?? []) this.store.appendEvent(id, row.provider, "background_command", { ...c, ...fin });
    }
    this.store.setSetting(VIFS, {});
  }

  /** Relit le journal de Claude tant qu'une commande tourne ; vrai s'il y en a un à relire. */
  private suivreJournal(id: string, live: Live): boolean {
    if (live.suiviJournal) return true;
    const row = this.store.getSession(id);
    if (row?.provider !== "claude" || this.opts.claudeProjectsDir === null) return false;
    const j = journalClaude(row.cwd, live.providerSessionId, this.opts.claudeProjectsDir);
    if (!j) return false;
    const timer = setInterval(() => this.lireFins(live), this.opts.journalMs ?? JOURNAL_MS);
    timer.unref?.();
    // Un peu avant : une commande brève a pu finir avant que son départ nous parvienne.
    live.suiviJournal = { path: j.path, pos: Math.max(0, j.size - 64 * 1024), timer };
    return true;
  }

  private lireFins(live: Live): void {
    const s = live.suiviJournal;
    if (!s) return;
    try {
      const { lignes, a } = lireSuite(s.path, s.pos, statSync(s.path).size);
      s.pos = a;
      for (const f of finsDeCommandes(lignes)) live.paralleles.commandeFinie(f.id, f.state, f.code);
    } catch {
      return; // le journal est occupé : au prochain passage
    }
    if (live.paralleles.commandes().some((c) => c.suivie)) return;
    clearInterval(s.timer);
    live.suiviJournal = undefined;
  }

  /** Avant d'éteindre un agent : ses commandes de fond s'arrêtent avec lui ; `null` : il n'en a pas. */
  private arreterSesCommandes(live: Live): Promise<unknown> | null {
    const ids = live.paralleles.commandes().filter((c) => c.arretable).map((c) => c.id);
    if (!ids.length) return null;
    const arrets = ids.map((asyncTaskId) => live.conn.request("_session/async_task/stop", { sessionId: live.providerSessionId, asyncTaskId }, ARRET_COMMANDES_MS));
    // Une qui refuse ne prive pas les autres de leur marge ; son refus est dit ensuite.
    return Promise.allSettled(arrets).then(async (r) => {
      await new Promise((ok) => setTimeout(ok, MORT_COMMANDES_MS));
      const refus = r.find((x) => x.status === "rejected");
      if (refus) throw refus.reason;
    });
  }

  /** Arrête une commande en arrière-plan, et elle seule. Rejette si l'agent n'a pas pu : elle tourne encore. */
  private async arreterCommande(id: string, live: Live, commande: string): Promise<void> {
    try {
      const r = await live.conn.request<{ stopped?: boolean }>("_session/async_task/stop", { sessionId: live.providerSessionId, asyncTaskId: commande }, this.opts.turnKillMs ?? TURN_KILL_MS);
      // « stopped » faux : pour l'agent elle ne tournait déjà plus ; ce n'est pas l'humain qui l'a arrêtée.
      if (!r?.stopped) live.paralleles.arretRefuse(commande);
      live.paralleles.commandeFinie(commande, "cancelled");
      if (r?.stopped) this.direArret(id, live, commande);
    } catch (e) {
      live.paralleles.arretRefuse(commande);
      throw new Error(`cette commande n'a pas pu être arrêtée : ${(e as Error).message}`);
    }
  }

  /** Arrête un sous-agent ou une commande en arrière-plan, et lui seul. Un sous-agent sans réponse est tenu pour arrêté. */
  cancelSubagent(id: string, sousAgent: string): void | Promise<void> {
    const live = this.live.get(id);
    if (live?.paralleles.demanderArretCommande(sousAgent)) return this.arreterCommande(id, live, sousAgent);
    if (!live?.paralleles.demanderArret(sousAgent)) throw new Error("ce sous-agent ne travaille plus");
    live.conn.notify("session/cancel", { sessionId: sousAgent });
    this.direArret(id, live, sousAgent);
    const t = setTimeout(() => {
      if (!this.stopped && !this.removed.has(id)) live.paralleles.arreteSansReponse(sousAgent);
    }, this.opts.turnKillMs ?? TURN_KILL_MS);
    t.unref?.();
  }

  /** Ce que l'humain vient d'arrêter, par session, et pas encore dit à son agent. */
  private readonly arretsADire = new Map<string, { noms: string[]; timer: NodeJS.Timeout }>();

  /**
   * L'humain a arrêté ce que l'agent menait en parallèle : HUD le lui dit tout de suite (l'humain, 31/12 : « j'ai
   * arrêté un de tes process mais tu n'as pas été prévenu »). Mesuré avec Claude ce jour-là : au repos, il ne
   * l'apprenait qu'au message suivant ; au travail, aussitôt, mais sans savoir de qui.
   */
  private direArret(id: string, live: Live, quoi: string): void {
    const avant = this.arretsADire.get(id);
    clearTimeout(avant?.timer);
    const noms = [...(avant?.noms ?? []), live.paralleles.titre(quoi) ?? "une commande"];
    const timer = setTimeout(() => {
      this.arretsADire.delete(id);
      void this.envoyerArrets(id, noms).catch(() => {
        /* dit au fil de la session par un événement d'erreur */
      });
    }, this.opts.arretsDitsMs ?? ARRETS_DITS_MS);
    timer.unref?.();
    this.arretsADire.set(id, { noms, timer });
  }

  private async envoyerArrets(id: string, noms: string[]): Promise<void> {
    const row = this.store.getSession(id);
    if (!row || row.archived || this.stopped || this.removed.has(id)) return;
    const from: From = { id: "hud", title: "HUD", kind: "message" };
    const liste = noms.map((n) => `« ${n} »`).join(", ");
    const texte = `L'humain vient d'arrêter depuis HUD : ${liste}. Ne relance rien de cela sans qu'il le demande. Dis-lui en une ou deux phrases ce que cet arrêt laisse en suspens, puis continue ce qui n'en dépend pas.`;
    if (!(await this.steer(id, row, texte, from, false))) await this.prompt(id, texte, [], from);
  }

  /** La fin de ce qu'une commande en arrière-plan a écrit ; `null` si elle est inconnue ou son fichier parti. */
  sortieCommande(id: string, commande: string): { texte: string; coupee: boolean } | null {
    const c = this.store.dernierDe(id, "background_command", commande) as CommandeFond | null;
    return c ? lireSortie(c) : null;
  }

  // ── les questions de l'agent ──────────────────────────────────────────

  /** L'état d'une session au repos : elle attend l'humain tant qu'une de ses questions est restée ouverte. */
  private rest(id: string): "idle" | "waiting_question" {
    return this.store.openQuestions(id).length ? "waiting_question" : "idle";
  }

  /** L'état d'une session dont le tour vit encore. */
  private busy(live: Live): "waiting_permission" | "waiting_question" | "running" {
    return live.pending.size ? "waiting_permission" : live.asks.size ? "waiting_question" : "running";
  }

  /** Un tour est-il en cours dans cette session ? Une question restée ouverte après le tour n'en est pas un. */
  private inTurn(row: SessionRow): boolean {
    if (this.starting.has(row.id)) return true; // le tour part : il relit peut-être son historique
    if (this.figes.size && this.fige(row.cwd)) return true; // ses fichiers changent : ce qui arrive attend
    if (row.status === "running" || row.status === "waiting_permission") return true;
    return row.status === "waiting_question" && (this.live.get(row.id)?.asks.size ?? 0) > 0;
  }

  /**
   * Le tour est fini ou la liaison rompue alors que l'agent attendait encore :
   * sa demande ne sert plus, on la referme. La question, elle, reste ouverte
   * dans le journal — l'humain peut encore y répondre, et sa réponse partira en message.
   */
  private dropAsks(live: Live): void {
    for (const a of live.asks.values()) {
      clearTimeout(a.timer);
      a.req.respond({ action: "cancel" });
    }
    live.asks.clear();
  }

  /**
   * L'humain n'a pas répondu dans le délai : il est tenu pour absent. L'agent reçoit
   * la consigne de noter la question et de continuer ce qui n'en dépend pas ; la
   * question, elle, reste ouverte, et la réponse de l'humain lui partira en message.
   */
  private deferQuestion(id: string, provider: ProviderId, live: Live, requestId: string, afterMs: number): void {
    const ask = live.asks.get(requestId);
    if (!ask || this.live.get(id) !== live) return;
    live.asks.delete(requestId);
    live.lastUpdate = Date.now();
    const content = deferContent(ask.fields, deferText(afterMs));
    ask.req.respond(content ? { action: "accept", content } : { action: "decline" });
    this.emitEvent(id, provider, "question_deferred", { requestId, afterMs });
    this.touch(id, { status: this.busy(live) });
    this.watchOutside(id, live);
  }

  /**
   * L'agent pose une question : sa demande de formulaire devient une carte à
   * l'écran, et il attend. Un formulaire qu'on ne sait pas montrer est décliné
   * tout de suite — l'agent posera alors sa question en texte.
   */
  private onElicitation(id: string, provider: ProviderId, live: Live, req: IncomingRequest): void {
    const form = req.params?.mode === "form" ? fromElicitation(req.params, provider) : null;
    if (!form) return void req.respond({ action: "decline" });
    const requestId = randomUUID();
    const toolCallId = typeof req.params?.toolCallId === "string" ? req.params.toolCallId : undefined;
    const ask: Ask = { questions: form.questions, fields: form.fields, req };
    const delai = this.opts.questionDeferMs ?? QUESTION_DEFER_MS;
    if (delai > 0) {
      ask.timer = setTimeout(() => this.deferQuestion(id, provider, live, requestId, delai), delai);
      ask.timer.unref?.();
    }
    live.asks.set(requestId, ask);
    this.emitEvent(id, provider, "question_request", { requestId, questions: form.questions, ...(toolCallId ? { toolCallId } : {}), ...(delai > 0 ? { deferAfterMs: delai } : {}), images: Boolean(this.opts.attachmentsDir) && live.images });
    if (!live.pending.size) this.touch(id, { status: "waiting_question" });
    this.watchOutside(id, live);
  }

  /**
   * La réponse de l'humain à une question (`null` : il l'écarte). Si l'agent
   * l'attend encore, elle lui revient dans la forme qu'il a demandée ; sinon elle
   * lui part en message, ce qui relance la conversation là où elle s'était arrêtée.
   */
  resolveQuestion(id: string, requestId: string, answers: AnswerInput[] | null): void {
    const row = this.store.getSession(id);
    if (!row) throw new Error("session inconnue");
    const there = this.outside.get(id);
    if (there && requestId.startsWith("toolu_")) return this.answerOutside(id, row, there, requestId, answers);
    const live = this.live.get(id);
    const held = live?.asks.get(requestId);
    const open = held ? null : this.store.openQuestions(id).find((q) => q.requestId === requestId);
    if (!held && !open) throw new Error("cette question n'attend plus de réponse");
    const questions = held ? held.questions : (open!.questions as Question[]);
    const checked = answers ? checkAnswers(questions, answers) : null;
    // Les images se gardent avant de rien résoudre : refusées, la question reste ouverte.
    const attachments = checked ? this.garderImages(id, answers!, checked) : [];
    if (held && live && !attachments.length) {
      clearTimeout(held.timer);
      live.asks.delete(requestId);
      live.lastUpdate = Date.now(); // la réponse de l'humain relance l'horloge du silence
      this.emitEvent(id, row.provider, "question_resolved", checked ? { requestId, outcome: "answered", answers: checked } : { requestId, outcome: "dismissed" });
      held.req.respond(checked ? { action: "accept", content: toContent(held.fields, checked) } : { action: "decline" });
      this.touch(id, { status: this.busy(live) });
      this.watchOutside(id, live);
      return;
    }
    if (held && live) {
      // Le formulaire de l'agent ne prend que du texte : il se referme sans réponse, et la réponse part avec ses
      // images en un seul message, devant la file — le même chemin qu'un message écrit devant une question.
      clearTimeout(held.timer);
      live.asks.delete(requestId);
      live.lastUpdate = Date.now();
      this.emitEvent(id, row.provider, "question_resolved", { requestId, outcome: "answered", answers: checked! });
      held.req.respond({ action: "cancel" });
      const text = lateText(questions, checked!);
      const item: Queued = { queueId: randomUUID(), text, attachments, answer: true, repond: requestId };
      this.couperPour(id, row, live, item);
      return;
    }
    if (!checked) {
      this.emitEvent(id, row.provider, "question_resolved", { requestId, outcome: "dismissed", late: true });
      if (!this.inTurn(row)) this.touch(id, { status: this.rest(id) });
      return;
    }
    // Pendant un tour (l'agent a continué après la mise en attente), la réponse attend la fin du tour, comme tout message.
    const queue = this.queues.get(id) ?? [];
    if (this.inTurn(row) && queue.length >= 20) {
      this.retirerImages(id, attachments);
      throw new Error("trop de messages en attente dans cette session");
    }
    this.emitEvent(id, row.provider, "question_resolved", { requestId, outcome: "answered", answers: checked, late: true });
    void this.answerLate(id, row, lateText(questions, checked), attachments, requestId).catch((e) => this.emitEvent(id, row.provider, "error", { message: `réponse non envoyée : ${(e as Error).message}` }));
  }

  /** Une réponse gardée mais jamais partie (retirée de la file, agent arrêté avant) : la même repart, images comprises. */
  renvoyerReponse(id: string, requestId: string): void {
    const row = this.store.getSession(id);
    if (!row) throw new Error("session inconnue");
    const r = this.store.reponse(id, requestId);
    if (!r) throw new Error("cette réponse n'est plus là");
    if (r.partie) throw new Error("elle est déjà partie");
    if ((this.queues.get(id) ?? []).some((q) => q.repond === requestId)) throw new Error("cette réponse attend déjà son tour");
    if (this.inTurn(row) && (this.queues.get(id)?.length ?? 0) >= 20) throw new Error("trop de messages en attente dans cette session");
    const answers = r.answers as QuestionAnswer[];
    void this.answerLate(id, row, lateText(r.questions as Question[], answers), answers.flatMap((a) => a.attachments ?? []), requestId).catch((e) => this.emitEvent(id, row.provider, "error", { message: `réponse non envoyée : ${(e as Error).message}` }));
  }

  /**
   * La réponse tardive de l'humain : elle passe devant toute la file et part même si la file est en pause, la
   * pause restant pour le reste (demandé le 22/12 : « ça passe derrière la file, ça ne va pas »). Pendant un tour,
   * elle part à sa fin.
   */
  private async answerLate(id: string, row: SessionRow, text: string, attachments: Attachment[] = [], repond?: string): Promise<void> {
    if (this.outside.has(id)) return this.take(id, row, text, [], undefined, undefined, false, false, attachments); // elle part dans son terminal
    if (row.archived) this.touch(id, { archived: false });
    const paused = this.pausedQueues.has(id);
    if (!this.inTurn(row) && !this.draining) return this.start(id, [...(paused ? [] : this.takeInfos(id, row, text)), { text, attachments, ...(repond ? { repond } : {}) }]);
    const queue = this.queues.get(id) ?? [];
    const item: Queued = { queueId: randomUUID(), text, attachments, answer: true, ...(repond ? { repond } : {}) };
    queue.unshift(item);
    this.queues.set(id, queue);
    this.emitEvent(id, row.provider, "message_queued", { queueId: item.queueId, text, ...(attachments.length ? { attachments } : {}), answer: true, ...(repond ? { repond } : {}) });
    this.emitQueue(id, row.provider);
  }

  /**
   * Envoie un message à l'agent, avec ses images jointes. Rend dès que le tour est
   * lancé ; la suite arrive en événements. Écrit pendant un tour, le message
   * attend : il partira de lui-même quand l'agent aura fini. `maintenant` (Ctrl+Entrée) : il n'attend pas, comme
   * avec l'éclair de la file.
   */
  async prompt(id: string, text: string, images: ImageInput[] = [], from?: From, clientId?: string, info = false, maintenant = false): Promise<void> {
    // Un message écrit pendant qu'elle se vide part ensuite, dans la neuve, sous le repère.
    const vide = (r: SessionRow) => !from && !images.length && estVider(text, r.provider, r.commands);
    let row = this.store.getSession(id);
    while (row && this.vidages.has(id) && !vide(row)) {
      await this.vidages.get(id)!.catch(() => {});
      row = this.store.getSession(id);
    }
    if (!row) throw new Error("session inconnue");
    // Le renvoi d'un envoi déjà reçu (l'écran n'a pas vu l'accusé, la liaison a coupé) : rien de plus.
    if (clientId && (this.receiving.has(clientId) || this.store.sawClientId(id, clientId))) return;
    if (clientId) this.receiving.add(clientId);
    try {
      // « /clear » écrit seul : HUD vide lui-même, le relais ne saurait pas suivre.
      if (vide(row)) return void (await this.vider(id, clientId));
      return await this.take(id, row, text, images, from, clientId, info && Boolean(from), maintenant);
    } finally {
      if (clientId) this.receiving.delete(clientId);
    }
  }

  /** « Prévenir l'agent » : les avis notés partent tout de suite, en un seul message de l'humain. */
  async prevenirAvis(id: string): Promise<void> {
    if (this.prevenant.has(id)) return;
    this.prevenant.add(id);
    try {
      const texte = this.avis.message(id);
      if (texte) await this.prompt(id, texte);
    } finally {
      this.prevenant.delete(id);
    }
  }

  /** L'éclair : le message part tout de suite, devant la file, en interrompant le tour en cours s'il le faut. */
  promptNow(id: string, text: string, images: ImageInput[] = [], clientId?: string): Promise<void> {
    return this.prompt(id, text, images, undefined, clientId, false, true);
  }

  /** Garde les images d'un envoi : toutes, ou aucune. */
  private garder(id: string, images: ImageInput[]): Attachment[] {
    if (images.length > MAX_IMAGES) throw new Error(`${MAX_IMAGES} images au plus par message`);
    const dir = this.opts.attachmentsDir;
    if (images.length && !dir) throw new Error("ce service ne garde pas d'images jointes");
    const attachments: Attachment[] = [];
    try {
      for (const image of images) attachments.push(saveImage(dir!, id, image));
    } catch (e) {
      this.retirerImages(id, attachments); // une image refusée : aucune n'est gardée, le message ne part pas à moitié
      throw e;
    }
    return attachments;
  }

  private retirerImages(id: string, attachments: Attachment[]): void {
    for (const a of attachments) removeImage(this.opts.attachmentsDir!, id, a.id);
  }

  /**
   * Les images d'une réponse : gardées comme celles d'un message, avec les mêmes limites pour la réponse entière,
   * puis notées sur la réponse de leur question. Un agent qui ne lit pas les images la refuse tout de suite.
   */
  private garderImages(id: string, answers: AnswerInput[], checked: QuestionAnswer[]): Attachment[] {
    const images = answers.flatMap((a) => a.images ?? []);
    if (!images.length) return [];
    if (this.live.get(id)?.images === false) throw new Error("cet agent ne lit pas les images : retire-les pour répondre");
    const attachments = this.garder(id, images);
    let pris = 0;
    answers.forEach((a, i) => {
      const n = a.images?.length ?? 0;
      if (n) checked[i]!.attachments = attachments.slice(pris, (pris += n));
    });
    return attachments;
  }

  /** La demande de l'agent est retirée, son tour s'arrête, et ce message passe en premier. */
  private couperPour(id: string, row: SessionRow, live: Live, item: Queued): void {
    this.queues.set(id, [item, ...(this.queues.get(id) ?? [])]);
    this.emitEvent(id, row.provider, "message_queued", { queueId: item.queueId, text: item.text, ...(item.attachments.length ? { attachments: item.attachments } : {}), ...(item.clientId ? { clientId: item.clientId } : {}), ...(item.answer ? { answer: true } : {}), ...(item.repond ? { repond: item.repond } : {}) });
    this.emitQueue(id, row.provider);
    if (item.repond && this.hudTurnInFlight(id, live)) live.coupePourReponse = true;
    this.cancel(id);
    // Un tour lancé hors de HUD n'a pas de réponse qui le finisse : la file repart d'ici.
    if (!this.hudTurnInFlight(id, live)) {
      this.unwatch(id);
      this.touch(id, { status: this.rest(id) });
      void this.next(id);
    }
  }

  private async take(id: string, row: SessionRow, text: string, images: ImageInput[], from?: From, clientId?: string, info = false, maintenant = false, gardees: Attachment[] = []): Promise<void> {
    this.remplacee(row);
    if (!text.trim() && !images.length) throw new Error("message vide");
    // Écrire dans une session archivée la ressort : on ne parle pas à une session rangée.
    if (row.archived) this.touch(id, { archived: false });
    const attachments = [...gardees, ...this.garder(id, images)];
    const drop = () => this.retirerImages(id, attachments);
    const there = this.outside.get(id);
    // Au travail dans son terminal : le message attend dans la file de HUD, comme pour un agent que HUD mène (24/12) ;
    // « Envoyer maintenant » le pousse dans le terminal, qui le lit sans s'arrêter.
    // Devant une demande restée sans réponse, le message de l'humain n'attend pas : la demande, elle, attendra.
    const waits = there && !from && !there.status.startsWith("waiting_") && (there.status === "running" || this.pausedQueues.has(id) || Boolean(this.queues.get(id)?.length));
    if (there && !waits) {
      try {
        return await this.tellOutside(id, row, there, text, attachments, from, clientId);
      } catch (e) {
        drop();
        throw e;
      }
    }
    const rebond = info && from ? this.rebond(from.id) : 0;
    const muet = rebond > REBONDS_INFOS;
    const part: Part = { text, attachments, ...(from ? { from } : {}), ...(clientId ? { clientId } : {}), ...(info ? { info: true as const, rebond } : {}) };
    // Même chose pour un agent que HUD mène : sa demande est retirée, son tour s'arrête, et ce message passe en premier.
    const live = this.live.get(id);
    // Le compactage du service ne retire rien ; la réponse tardive à une ancienne question a son propre chemin.
    if (!there && !from && !info && !COMPACT.test(text.trim()) && live && (live.pending.size || live.asks.size)) {
      this.pausedQueues.delete(id);
      this.couperPour(id, row, live, { queueId: randomUUID(), ...part, devant: true });
      return;
    }
    // Un message part tout de suite si la session est libre, information comprise (l'humain, 28/12 : « tout de suite si il
    // ne fait rien »), et emporte avec lui les informations qui attendaient.
    // Des messages attendent déjà (la file repart à peine) : celui-ci prend son rang derrière eux, sans les doubler.
    const libre = !there && !muet && !this.inTurn(row) && !this.pausedQueues.has(id) && !this.draining;
    if (libre && !(this.queues.get(id) ?? []).some((q) => !q.info)) return this.start(id, [...this.takeInfos(id, row, info ? "" : text), part]);
    const queue = this.queues.get(id) ?? [];
    if (queue.length >= 20) {
      drop();
      throw new Error("trop de messages en attente dans cette session");
    }
    const item: Queued = { queueId: randomUUID(), ...part, ...(muet ? { muet: true as const } : {}) };
    // Le message de l'humain passe devant ceux des agents ; entre eux, chacun garde son rang d'arrivée. Une compaction
    // passe devant tous (l'humain, 28/12) : derrière eux, ils partiraient dans un contexte plein. Seule une réponse
    // tardive reste devant.
    const devant = from ? -1 : queue.findIndex((q) => (COMPACT.test(text.trim()) ? !q.answer : q.from));
    if (devant < 0) queue.push(item);
    else queue.splice(devant, 0, item);
    this.queues.set(id, queue);
    this.emitEvent(id, row.provider, "message_queued", { queueId: item.queueId, text, ...(attachments.length ? { attachments } : {}), ...(from ? { from } : {}), ...(clientId ? { clientId } : {}), ...(info ? { info: true } : {}), ...(muet ? { muet: true } : {}) });
    // Même chemin que l'éclair : en tête, tour interrompu, file relancée si elle était en pause.
    if (maintenant) return this.sendQueuedNow(id, item.queueId);
    if (devant >= 0) this.emitQueue(id, row.provider);
    if (libre || there) void this.next(id);
  }

  /** Les sessions dont le tour a été lancé par des informations seules, et leur rang dans la suite. */
  private rebonds = new Map<string, number>();

  /**
   * Le rang de l'information que cette session écrit : 1 depuis un tour demandé, un de plus à chaque tour que des
   * informations ont lancé. Passé REBONDS_INFOS, elle attend un vrai message : deux agents ne se relancent pas sans fin.
   */
  private rebond(fromId: string): number {
    return (this.rebonds.get(fromId) ?? 0) + 1;
  }

  /** Un message de la file part dans son terminal ; s'il n'y passe pas, il reprend sa place et la file s'arrête. */
  private pushOutside(id: string, d: Dehors, item: Queued): void {
    const row = this.store.getSession(id);
    if (!row) return;
    this.queues.set(id, (this.queues.get(id) ?? []).filter((q) => q !== item));
    this.direFile(id);
    this.tellOutside(id, row, d, item.text, item.attachments, undefined, item.clientId).then(
      () => {
        if (!this.stopped && this.store.getSession(id)) this.emitEvent(id, row.provider, "message_unqueued", { queueId: item.queueId, reason: "sent" });
      },
      (e) => {
        if (this.stopped || !this.store.getSession(id)) return;
        this.queues.set(id, [item, ...(this.queues.get(id) ?? [])]);
        this.pausedQueues.add(id);
        this.emitQueue(id, row.provider);
        this.emitEvent(id, row.provider, "error", { message: `le message n'a pas pu partir : ${(e as Error).message}` });
      },
    );
  }

  /**
   * Un signal du harnais à l'agent Antigravity d'un dossier : un message l'attend. Il ne porte rien d'autre qu'un
   * numéro, et un seul attend à la fois. Sans agent Antigravity dans ce dossier, rien n'est créé.
   */
  reveiller(dossier: string, numero: string): Reveil {
    const row = this.store
      .listSessions()
      .filter((s) => s.provider === "antigravity" && !s.archived && s.kind !== "chat" && memeDossier(s.cwd, dossier))
      .sort((a, b) => b.updatedAt - a.updatedAt)[0];
    if (!row) return "pas_antigravity";
    const queue = this.queues.get(row.id) ?? [];
    if (queue.some((q) => q.from?.id === "harnais")) return "deja_signale";
    if (queue.length >= 20) return "file_pleine";
    const etat = this.pausedQueues.has(row.id) ? "file_en_pause" : this.inTurn(row) || this.draining ? "en_file" : "reveille";
    void this.prompt(row.id, texteReveil(numero), [], { id: "harnais", title: "signal du harnais", kind: "message" }).catch(() => {
      /* dit au fil de la session par un événement d'erreur */
    });
    return etat;
  }

  /** Le message de l'humain part dans le terminal où l'agent est ouvert. */
  private async tellOutside(id: string, row: SessionRow, d: Dehors, text: string, attachments: Attachment[], from?: From, clientId?: string, repond = false): Promise<void> {
    if (from) throw new Error("cet agent est ouvert dans un terminal, hors de HUD : seul l'humain lui écrit d'ici. Pour le joindre : la commande « harnais dis »");
    // Une demande ouverte à l'écran prendrait le texte et « Entrée » pour une réponse : elle est écartée d'abord.
    const asking = d.status === "waiting_permission" || d.status === "waiting_question";
    const files = attachments.map((a) => imagePath(this.opts.attachmentsDir!, id, a.id)).filter(Boolean);
    const todo = this.todoNotes.bloc(id);
    const dite = todo ? todo.texte.replace(/<\/?system-reminder>\n?/g, "").trim() : "";
    // Les « Validé » notés partent avec ce que l'humain écrit d'ici : ce qu'il tape au terminal n'en emporte aucun.
    const avis = text.trimStart().startsWith("/") ? null : this.avis.prendre(id, [text]);
    const whole = pasteable([avis?.texte ?? "", text, ...files, asking && !repond ? REDEMANDE : "", dite].filter((t) => t && t.trim()).join("\n"));
    const list = this.echoes.get(id) ?? [];
    list.push(this.echoKey(whole));
    this.echoes.set(id, list.slice(-20));
    try {
      await (this.terminal ??= this.opts.terminal ?? new Terminal()).send(d, whole, asking);
    } catch (e) {
      this.echoes.set(id, (this.echoes.get(id) ?? []).filter((t) => t !== this.echoKey(whole)));
      this.avis.lacher(id);
      throw e;
    }
    if (todo) this.todoNotes.confirmer(id, todo.ids);
    this.emitEvent(id, row.provider, "user_message", { text, ...(attachments.length ? { attachments } : {}), ...(clientId ? { clientId } : {}) });
    this.avis.recu(id);
    this.avis.lacher(id);
  }

  /** Ce qui reconnaît un message de HUD relu dans le journal : le terminal y remplace le chemin d'une image par
   * « [Image #n] » et le met en tête, et les retours à la ligne ne s'y gardent pas tous. */
  private echoKey(text: string): string {
    const images = this.opts.attachmentsDir;
    const said = separerAvis(images ? sansChemins(images, text) : text).reste;
    return said.replace(/\[Image #\d+\]/g, "").replace(/\s+/g, "");
  }

  private terminal: Pick<Terminal, "send" | "interrupt" | "exit" | "model" | "mode" | "answer" | "permission" | "decide"> | undefined;

  /**
   * La session qui montre cet agent ouvert ailleurs : celle de sa conversation, sinon celle, reprise
   * de Claude Code, de son dossier (il a changé de conversation), sinon une neuve. Une session archivée le reste,
   * mais se suit aussi : lui écrire la ressort, et ne doit pas lancer un double. `null` : on ne le suit pas.
   */
  adoptOutside(d: Dehors, open: Set<string>): string | null {
    const all = this.store.listSessions();
    // Si une session (même passée sur Antigravity) porte déjà cette conversation Claude,
    // on ne crée jamais un doublon ; si elle est sur Antigravity, on ignore le terminal Claude résiduel.
    const existing = all.find(
      (s) =>
        s.providerSessionId === d.conversation ||
        s.providerSessions?.claude === d.conversation ||
        s.origin === `cli:${d.conversation}`,
    );
    if (existing) {
      if (existing.provider !== "claude") return null;
      return this.nameOutside(existing, d);
    }
    // Une conversation vidée, rouverte dans un terminal, ne revient jamais sur la fiche : l'agent a la sienne.
    if (Object.values(toutesAnciennes(this.store)).some((l) => l.some((a) => a.id === d.conversation))) return null;
    let cwd: string;
    try {
      cwd = this.checkCwd(d.cwd);
    } catch {
      return null; // hors des dossiers que HUD a le droit de montrer
    }
    // Un agent déjà actif sur Antigravity dans ce dossier ne reçoit jamais de doublon Claude.
    if (all.some((s) => !s.archived && s.kind === "code" && memeDossier(s.cwd, cwd) && s.provider === "antigravity")) return null;
    const rows = all.filter((s) => s.provider === "claude");
    const home = rows
      .filter((s) => s.origin?.startsWith("cli:") && memeDossier(s.cwd, cwd) && !this.live.has(s.id) && !(s.providerSessionId && open.has(s.providerSessionId)))
      .sort((a, b) => b.updatedAt - a.updatedAt)[0];
    if (home) {
      this.store.updateSession(home.id, { providerSessionId: d.conversation });
      return this.nameOutside(home, d);
    }
    const row = this.store.createSession({ id: randomUUID(), provider: "claude", title: d.name, cwd, origin: `cli:${d.conversation}`, providerSessionId: d.conversation, titleFixed: true });
    return row.id;
  }

  /** Un agent suivi porte le nom que la machine lui donne (« PO »), pas un titre d'avant, sauf renommé dans HUD. */
  private nameOutside(row: { id: string; title: string }, d: Dehors): string {
    if (row.title !== d.name && !this.renamed().includes(row.id)) this.touch(row.id, { title: d.name, titleFixed: true });
    return row.id;
  }

  /** Le compte Claude de cet agent, relevé sur son terminal : repris par HUD, il reste sur son abonnement. */
  private keepAccount(id: string, d: Dehors): void {
    if (!d.projects) return;
    const dir = dirname(d.projects);
    const kept = this.store.getSetting<Record<string, string>>("claudeDirs") ?? {};
    const value = memeDossier(dir, join(homedir(), ".claude")) ? "" : dir;
    if (kept[id] !== value) this.store.setSetting("claudeDirs", { ...kept, [id]: value });
  }

  /** L'environnement d'un Claude de HUD, remis sur le compte de l'agent s'il en a un de relevé. */
  private onAccount(id: string, env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
    const dir = this.store.getSetting<Record<string, string>>("claudeDirs")?.[id];
    if (dir === undefined) return env;
    const { CLAUDE_CONFIG_DIR: _, ...rest } = env;
    return dir ? { ...rest, CLAUDE_CONFIG_DIR: dir } : rest;
  }

  /** Le compte d'un tour, celui du processus qui l'a mené (`dir`, son dossier) : on ne le retrouve pas après coup. */
  private compteDuTour(provider: ProviderId, dir: string | undefined): { accountId?: string } {
    const compte = provider === "claude" && dir !== undefined ? this.opts.account?.(provider, dir) : undefined;
    return compte ? { accountId: compte.id } : {};
  }

  /** Le dossier du compte Claude que cet agent prendrait en démarrant maintenant ; vide : celui de la machine. */
  private compteDe(id: string): string {
    return this.onAccount(id, { CLAUDE_CONFIG_DIR: this.opts.compteActif?.() }).CLAUDE_CONFIG_DIR ?? "";
  }

  /**
   * Le compte Claude d'un seul agent : `dir` est son dossier (« » : celui de la machine), `null` lui fait suivre le compte
   * choisi. Il redémarre dessus dès qu'il est libre, sur la même conversation (`suivreCompte`).
   */
  choisirCompte(id: string, dir: string | null): SessionSummary {
    const row = this.store.getSession(id);
    if (!row) throw new Error("session inconnue");
    if (row.provider !== "claude") throw new Error("seul un agent Claude change de compte");
    if (this.outside.has(id)) throw new Error("cet agent est ouvert dans un terminal : c'est lui qui tient son compte. Ferme-le là-bas, puis change-le ici");
    const choisis = this.comptesChoisis();
    if (dir === null) choisis.delete(id);
    else choisis.add(id);
    this.store.setSetting("claudeDirsChoisis", [...choisis]);
    this.rattacher({ [id]: dir });
    return this.get(id)!;
  }

  /** Les agents dont l'humain a choisi le compte, un par un ; les autres rattachés le sont restés en suivant l'ancien. */
  private comptesChoisis(): Set<string> {
    return new Set(this.store.getSetting<string[]>("claudeDirsChoisis") ?? []);
  }

  /**
   * Un autre compte Claude vient d'être choisi. « tous » : les agents existants le suivent, sauf ceux que l'humain a réglés à part.
   * « nouveaux » : ceux qui suivaient l'ancien (`avant`) y restent. Rend qui n'a pas pu suivre, son terminal tenant son compte.
   */
  changerComptes(qui: SuiteCompte, avant: string): { changes: number; terminal: string[] } {
    const kept = this.store.getSetting<Record<string, string>>("claudeDirs") ?? {};
    const claude = this.store.listSessions().filter((s) => s.provider === "claude");
    if (qui === "nouveaux") {
      this.rattacher(Object.fromEntries(claude.filter((s) => kept[s.id] === undefined).map((s) => [s.id, avant])));
      return { changes: 0, terminal: [] };
    }
    const choisis = this.comptesChoisis();
    const suivent = claude.filter((s) => !choisis.has(s.id));
    const libres = suivent.filter((s) => !this.outside.has(s.id));
    this.rattacher(Object.fromEntries(libres.map((s) => [s.id, null])));
    const actifs = (l: typeof claude) => l.filter((s) => !s.archived);
    return { changes: actifs(libres).length, terminal: actifs(suivent).filter((s) => this.outside.has(s.id)).map((s) => s.title) };
  }

  /** Un compte retiré ne garde plus d'agent : les siens suivent le compte choisi. */
  detacherDe(dir: string): void {
    const kept = this.store.getSetting<Record<string, string>>("claudeDirs") ?? {};
    const siens = Object.keys(kept).filter((id) => kept[id] && memeDossier(kept[id], dir));
    this.store.setSetting("claudeDirsChoisis", [...this.comptesChoisis()].filter((id) => !siens.includes(id)));
    this.rattacher(Object.fromEntries(siens.map((id) => [id, null])));
  }

  private rattacher(choix: Record<string, string | null>): void {
    const kept = { ...(this.store.getSetting<Record<string, string>>("claudeDirs") ?? {}) };
    for (const [id, dir] of Object.entries(choix)) {
      if (dir === null) delete kept[id];
      else kept[id] = !dir || memeDossier(dir, join(homedir(), ".claude")) ? "" : dir;
    }
    this.store.setSetting("claudeDirs", kept);
    for (const id of Object.keys(choix)) {
      setImmediate(() => this.suivreCompte(id)); // un choix aussitôt défait ne redémarre personne
      const r = this.store.getSession(id);
      if (r) this.emit("session", this.show(r));
    }
  }

  private renamed(): string[] {
    return this.store.getSetting<string[]>("renamed") ?? [];
  }

  /** L'agent de cette session est ouvert ailleurs (`null` : il ne l'est plus). Rend faux si HUD y mène lui-même un tour. */
  setOutside(id: string, d: Dehors | null): boolean {
    const row = this.store.getSession(id);
    if (!row) {
      this.outside.delete(id);
      return false;
    }
    const before = this.outside.get(id);
    if (d && !before) {
      if (this.inTurn(row) || this.starting.has(id) || this.connecting.has(id)) return false;
      // Notre Claude, au repos sur la même conversation, laisse la place.
      const live = this.live.get(id);
      if (live) {
        this.dropAsks(live);
        this.live.delete(id);
        live.conn.close();
      }
    }
    if (d && !before) this.borrowCatalog(row);
    if (d) this.keepAccount(id, d);
    if (row.provider === "claude") this.emit("processus", { id, dir: d ? dirname(d.projects) : null, terminal: true });
    if (d) {
      this.outside.set(id, d);
      if (this.queues.get(id)?.length) this.direFile(id); // il a pu changer de conversation
    } else {
      this.outside.delete(id);
      this.echoes.delete(id);
      this.forgetPermissions(id, row.provider);
      // Son terminal est fermé : ce qui attendait reste, en pause. Reprendre la file, c'est le faire repartir dans HUD.
      if (before && this.queues.get(id)?.length) {
        this.pausedQueues.add(id);
        this.emitQueue(id, row.provider);
      }
    }
    if (before?.status !== d?.status) {
      this.emit("session", this.show(this.store.getSession(id)!));
      if (d?.status === "idle") void this.next(id);
    }
    return true;
  }

  /** Les questions d'un agent ouvert ailleurs auxquelles HUD vient de répondre, ou répond. */
  private readonly outsideAnswered = new Set<string>();

  /** La question qu'un agent ouvert ailleurs attend (`null` : plus aucune). */
  asking(id: string, q: { id: string; questions: Question[] } | null): void {
    const row = this.store.getSession(id);
    if (!row || this.stopped) return;
    const shown = this.store.openQuestions(id).filter((x) => x.requestId.startsWith("toolu_"));
    for (const x of shown) if (x.requestId !== q?.id) this.emitEvent(id, row.provider, "question_resolved", { requestId: x.requestId, outcome: "answered" });
    if (q && !this.outsideAnswered.has(q.id) && !shown.some((x) => x.requestId === q.id)) this.emitEvent(id, row.provider, "question_request", { requestId: q.id, questions: q.questions, toolCallId: q.id, images: Boolean(this.opts.attachmentsDir) });
  }

  /** Les sessions dont on lit l'écran pour y trouver une demande d'autorisation. */
  private readonly reading = new Set<string>();
  /** Les demandes auxquelles la réponse est en train de partir au clavier. */
  private readonly deciding = new Set<string>();

  /** La demande d'un agent ouvert ailleurs, lue à son écran ; celle qui n'y est plus quitte HUD. */
  permitting(id: string, waiting: boolean): void {
    const row = this.store.getSession(id);
    if (!row || this.stopped) return;
    const d = this.outside.get(id);
    if (!waiting || !d) return this.forgetPermissions(id, row.provider);
    if (this.reading.has(id)) return;
    this.reading.add(id);
    const terminal = (this.terminal ??= this.opts.terminal ?? new Terminal());
    const read = () => terminal.permission(d).catch(() => null);
    // La fiche devance parfois l'écran : on relit une fois avant de conclure.
    void read()
      .then((found) => found ?? new Promise((r) => setTimeout(r, 700)).then(read))
      .then((found) => {
        this.reading.delete(id);
        if (this.stopped || !this.store.getSession(id) || this.outside.get(id)?.status !== "waiting_permission") return;
        if (found && this.store.openPermissions(id).some((r) => r.startsWith(`tty_${found.key}_`))) return;
        this.forgetPermissions(id, row.provider);
        if (found) this.emitEvent(id, row.provider, "permission_request", { requestId: `tty_${found.key}_${randomUUID().slice(0, 8)}`, title: found.title, detail: found.detail, options: found.options });
      });
  }

  private forgetPermissions(id: string, provider: ProviderId): void {
    for (const requestId of this.store.openPermissions(id)) {
      if (requestId.startsWith("tty_") && !this.deciding.has(requestId)) this.emitEvent(id, provider, "permission_resolved", { requestId, optionId: null, outcome: "cancelled" });
    }
  }

  private decideOutside(id: string, row: SessionRow, d: Dehors, requestId: string, optionId: string): void {
    if (this.deciding.has(requestId) || !this.store.openPermissions(id).includes(requestId)) throw new Error("cette demande d'autorisation n'attend plus de réponse");
    this.deciding.add(requestId);
    const terminal = (this.terminal ??= this.opts.terminal ?? new Terminal());
    void terminal.decide(d, requestId.split("_")[1]!, optionId).then(
      () => {
        this.deciding.delete(requestId);
        if (!this.stopped && this.store.getSession(id)) this.emitEvent(id, row.provider, "permission_resolved", { requestId, optionId, outcome: "selected" });
      },
      (e: Error) => {
        this.deciding.delete(requestId);
        if (this.stopped || !this.store.getSession(id)) return;
        this.emitEvent(id, row.provider, "error", { message: e.message });
        this.permitting(id, this.outside.get(id)?.status === "waiting_permission");
      },
    );
  }

  /** La réponse part au clavier dans son terminal ; la question ne quitte l'écran que si elle y est bien passée. */
  private answerOutside(id: string, row: SessionRow, d: Dehors, requestId: string, answers: AnswerInput[] | null): void {
    const open = this.store.openQuestions(id).find((q) => q.requestId === requestId);
    if (!open || this.outsideAnswered.has(requestId)) throw new Error("cette question n'attend plus de réponse");
    const questions = open.questions as Question[];
    const checked = answers ? checkAnswers(questions, answers) : null;
    const attachments = checked ? this.garderImages(id, answers!, checked) : [];
    const terminal = (this.terminal ??= this.opts.terminal ?? new Terminal());
    this.outsideAnswered.add(requestId);
    // Écarter : « Échap », comme au clavier. Avec des images, la réponse se colle en message, chemins compris : ses
    // cases à cocher ne les prennent pas.
    const geste = !checked ? terminal.interrupt(d) : attachments.length ? this.tellOutside(id, row, d, lateText(questions, checked), attachments, undefined, undefined, true) : terminal.answer(d, questions, checked);
    void geste.then(
      () => this.emitEvent(id, row.provider, "question_resolved", checked ? { requestId, outcome: "answered", answers: checked } : { requestId, outcome: "dismissed" }),
      (e: Error) => {
        this.outsideAnswered.delete(requestId);
        this.retirerImages(id, attachments);
        this.emitEvent(id, row.provider, "error", { message: e.message });
      },
    );
  }

  /** Le dossier du compte Claude où cet agent tourne vraiment (« » : celui de la machine) ; éteint, celui qu'il prendra. */
  compteReel(id: string): string | null {
    if (this.store.getSession(id)?.provider !== "claude") return null;
    const d = this.outside.get(id);
    return d ? dirname(d.projects) : (this.live.get(id)?.compte ?? this.enRoute.get(id) ?? this.compteDe(id));
  }

  /** Redit aux écrans les sessions d'un moteur : ce qui les décrit a changé hors d'elles. */
  redire(provider: ProviderId): void {
    for (const r of this.store.listSessions()) if (r.provider === provider) this.emit("session", this.show(r));
  }

  /** L'heure du dernier message que HUD a de cette session. */
  lastEventAt(id: string): number {
    return Math.max(0, ...(["user_message", "assistant_text_delta", "history", "turn_complete"] as const).map((t) => this.store.lastEvent(id, t, "claude")?.timestamp ?? 0));
  }

  /** Ce que l'agent ouvert ailleurs a dit et fait, porté au fil. */
  feed(id: string, drafts: Draft[]): void {
    const row = this.store.getSession(id);
    if (!row || this.stopped) return;
    for (const d of drafts) {
      if (d.type === "user_message") {
        const list = this.echoes.get(id) ?? [];
        const i = list.indexOf(this.echoKey(String((d.payload as { text: string }).text)));
        if (i >= 0) {
          list.splice(i, 1);
          continue;
        }
      }
      this.separer(id, d);
      const dehors = d.type === "turn_complete" ? this.outside.get(id) : undefined;
      this.emitEvent(id, row.provider, d.type, dehors ? { ...(d.payload as object), ...this.compteDuTour(row.provider, dirname(dehors.projects)) } : d.payload);
    }
  }

  /** Deux messages de l'agent à la suite, sans rien entre eux : un paragraphe les sépare, sinon le fil lit « fini.Fait ». */
  private separer(id: string, d: Draft): void {
    if (d.type !== "assistant_text_delta" || !d.message) return;
    const avant = this.dernierTexte.get(id);
    this.dernierTexte.set(id, d.message);
    if (avant && avant !== d.message) d.payload = { text: "\n\n" + (d.payload as { text: string }).text };
  }

  /** Les informations qui attendaient, retirées de la file pour partir avec ce tour (jamais avec un /compact). */
  private takeInfos(id: string, row: SessionRow, text: string): Part[] {
    if (COMPACT.test(text.trim())) return [];
    const queue = this.queues.get(id) ?? [];
    const infos = queue.filter((q) => q.info);
    if (!infos.length) return [];
    this.queues.set(id, queue.filter((q) => !q.info));
    for (const q of infos) this.emitEvent(id, row.provider, "message_unqueued", { queueId: q.queueId, reason: "sent" });
    return infos.map(({ queueId: _q, muet: _m, ...p }) => p);
  }

  private emitQueue(id: string, provider: SessionRow["provider"]): void {
    const queue = this.queues.get(id) ?? [];
    this.emitEvent(id, provider, "queue_updated", {
      queued: queue.map((q) => ({ queueId: q.queueId, text: q.text, ...(q.attachments.length ? { attachments: q.attachments } : {}), ...(q.from ? { from: q.from } : {}), ...(q.info ? { info: true } : {}), ...(q.muet ? { muet: true } : {}), ...(q.answer ? { answer: true } : {}), ...(q.repond ? { repond: q.repond } : {}), ...(q.seul ? { seul: true } : {}) })),
      paused: this.pausedQueues.has(id),
    });
    // La liste le dit aussi (file en pause), sans que le fil soit ouvert.
    const r = this.store.getSession(id);
    if (r) this.emit("session", this.show(r));
  }

  /** La case d'un message en attente : cochée (par défaut), il part avec les autres cochés ; décochée, il part seul. */
  setQueuedTogether(id: string, queueId: string, ensemble: boolean): void {
    const row = this.store.getSession(id);
    const item = (this.queues.get(id) ?? []).find((q) => q.queueId === queueId);
    if (!row || !item) throw new Error("ce message n'attend plus : il est déjà parti ou retiré");
    if (item.from) throw new Error("un message d'agent n'a pas de case : il part toujours avec le tien");
    if (ensemble) delete item.seul;
    else item.seul = true;
    this.emitQueue(id, row.provider);
  }

  /** Retire un message en attente avant qu'il parte. */
  unqueue(id: string, queueId: string): void {
    const row = this.store.getSession(id);
    const queue = this.queues.get(id) ?? [];
    const i = queue.findIndex((q) => q.queueId === queueId);
    if (!row || i < 0) throw new Error("ce message n'attend plus : il est déjà parti ou retiré");
    const [item] = queue.splice(i, 1);
    if (this.opts.attachmentsDir && !item!.repond) for (const a of item!.attachments) removeImage(this.opts.attachmentsDir, id, a.id);
    this.emitEvent(id, row.provider, "message_unqueued", { queueId, reason: "cancelled" });
    if (queue.length === 0 && this.pausedQueues.delete(id)) this.emitQueue(id, row.provider);
  }

  /**
   * Modifie un message encore en file d'attente : son texte, et ses images (l'humain, 28/12 : « chaque
   * question/message éditable un à un, avec ses images »). `keep` dit, dans l'ordre, les images déjà jointes
   * qu'on garde (absent : toutes) ; un identifiant qui n'est pas à ce message est ignoré, jamais adopté.
   * `images` sont les nouvelles, `drop` celles qu'on retire (les apps iPhone et iPad le disent ainsi). Les images retirées quittent le disque, une fois la modification acquise.
   */
  editQueued(id: string, queueId: string, text: string, keep?: string[], images: ImageInput[] = [], drop: string[] = []): void {
    const row = this.store.getSession(id);
    const queue = this.queues.get(id) ?? [];
    const item = queue.find((q) => q.queueId === queueId);
    if (!row || !item) throw new Error("ce message n'attend plus : il est déjà parti ou retiré");
    const nextText = text.trim();
    const gardees = keep ? keep.map((k) => item.attachments.find((a) => a.id === k)).filter((a, i, all): a is Attachment => Boolean(a) && all.indexOf(a) === i) : item.attachments;
    const kept = gardees.filter((a) => !drop.includes(a.id));
    if (kept.length + images.length > MAX_IMAGES) throw new Error(`${MAX_IMAGES} images au plus par message`);
    if (!nextText && !kept.length && !images.length) throw new Error("message vide");
    const dir = this.opts.attachmentsDir;
    if (images.length && !dir) throw new Error("ce service ne garde pas d'images jointes");
    const added: Attachment[] = [];
    try {
      for (const image of images) added.push(saveImage(dir!, id, image));
    } catch (e) {
      for (const a of added) removeImage(dir!, id, a.id);
      throw e;
    }
    const removed = item.attachments.filter((a) => !kept.includes(a));
    item.text = nextText;
    item.attachments = [...kept, ...added];
    if (dir) for (const a of removed) removeImage(dir, id, a.id);
    this.emitQueue(id, row.provider);
  }

  /** Réordonne un message dans la file d'attente (0 = partira en premier). */
  moveQueued(id: string, queueId: string, toIndex: number): void {
    const row = this.store.getSession(id);
    const queue = this.queues.get(id) ?? [];
    const fromIndex = queue.findIndex((q) => q.queueId === queueId);
    if (!row || fromIndex < 0) throw new Error("ce message n'attend plus : il est déjà parti ou retiré");
    const target = Math.max(0, Math.min(queue.length - 1, Math.trunc(toIndex)));
    if (target === fromIndex) return;
    const [item] = queue.splice(fromIndex, 1);
    queue.splice(target, 0, item!);
    this.emitQueue(id, row.provider);
  }

  /** Met en pause ou reprend l'envoi automatique des messages en file d'attente. */
  pauseQueue(id: string, paused: boolean): void {
    const row = this.store.getSession(id);
    if (!row) throw new Error("session inconnue");
    if (paused) this.pausedQueues.add(id);
    else this.pausedQueues.delete(id);
    this.emitQueue(id, row.provider);
    if (!paused && !this.inTurn(row)) void this.next(id);
  }

  /** Vide tous les messages en attente d'une session. */
  clearQueue(id: string): void {
    const row = this.store.getSession(id);
    if (!row) throw new Error("session inconnue");
    const queue = this.queues.get(id) ?? [];
    for (const item of queue) {
      if (this.opts.attachmentsDir && !item.repond) for (const a of item.attachments) removeImage(this.opts.attachmentsDir, id, a.id);
      this.emitEvent(id, row.provider, "message_unqueued", { queueId: item.queueId, reason: "cancelled" });
    }
    this.queues.delete(id);
    const wasPaused = this.pausedQueues.delete(id);
    if (wasPaused || queue.length > 0) this.emitQueue(id, row.provider);
  }

  /** Passe un message en tête de file et le lance tout de suite (interrompt le tour en cours si besoin). */
  sendQueuedNow(id: string, queueId: string): void {
    const row = this.store.getSession(id);
    const queue = this.queues.get(id) ?? [];
    const i = queue.findIndex((q) => q.queueId === queueId);
    if (!row || i < 0) throw new Error("ce message n'attend plus : il est déjà parti ou retiré");
    const d = this.outside.get(id);
    // L'humain l'envoie lui-même : une information devient un message comme un autre.
    delete queue[i]!.info;
    delete queue[i]!.rebond;
    delete queue[i]!.muet;
    if (i > 0) {
      const [item] = queue.splice(i, 1);
      queue.unshift(item!);
    }
    this.pausedQueues.delete(id);
    this.envoiSeul.set(id, queueId);
    this.emitQueue(id, row.provider);
    if (d) return this.pushOutside(id, d, queue[0]!);
    // L'agent se réveille : rien à interrompre, et couper ici perdait le message qui l'a réveillé (28/12). Celui-ci, en
    // tête, part dès que l'agent est là : seul, ou avec le message qui partait (`rejoindre`).
    if (this.departs.has(id)) return;
    if (this.inTurn(row)) this.cancel(id);
    else void this.next(id);
  }

  /** Où se trouve une image jointe d'une session ; `null` si elle n'existe pas (ou plus). */
  attachmentPath(id: string, name: string): string | null {
    const dir = this.opts.attachmentsDir;
    return dir && this.store.getSession(id) ? imagePath(dir, id, name) : null;
  }

  /**
   * L'agent ne démarre pas : les messages qui attendaient restent, avec leurs images, et la file se met en pause ;
   * « Reprendre » réessaie. Rend ce que l'écran doit en dire (audit d'Archi, 28/12, H5 : ils étaient perdus).
   */
  private garderLaFile(id: string, provider: SessionRow["provider"]): string {
    const n = (this.queues.get(id) ?? []).filter((q) => !q.info).length;
    if (!n) return "";
    this.pausedQueues.add(id);
    this.emitQueue(id, provider);
    return n > 1 ? `\n${n} messages attendent, gardés dans la file : « Reprendre » pour réessayer.` : "\nUn message attend, gardé dans la file : « Reprendre » pour réessayer.";
  }

  /** Limite de quota atteinte : on remet les messages du tour en tête de file et on met la file en pause sans rien perdre. */
  private requeueForQuota(id: string, provider: SessionRow["provider"], parts: Part[]): void {
    const keep = parts.filter((p) => !p.reprise && (p.text.trim().length > 0 && !COMPACT.test(p.text.trim())) || p.attachments.length > 0);
    const existing = this.queues.get(id) ?? [];
    const restored: Queued[] = keep.map((p) => ({ queueId: randomUUID(), ...p }));
    if (restored.length || existing.length) {
      this.queues.set(id, [...restored, ...existing]);
      for (const item of restored) {
        this.emitEvent(id, provider, "message_queued", {
          queueId: item.queueId,
          text: item.text,
          ...(item.attachments.length ? { attachments: item.attachments } : {}),
          ...(item.from ? { from: item.from } : {}),
          ...(item.clientId ? { clientId: item.clientId } : {}),
          ...(item.info ? { info: true } : {}),
        });
      }
      this.pausedQueues.add(id);
      this.emitQueue(id, provider);
    }
  }

  /** Relance tous les agents arrêtés par limite de quota (ou ceux demandés), en reprenant leur file ou leur sujet. */
  async resumeQuotaStopped(ids?: string[]): Promise<{ resumed: string[]; skipped: string[] }> {
    const filter = ids ? new Set(ids) : null;
    const resumed: string[] = [];
    const skipped: string[] = [];
    for (const row of this.store.listSessions()) {
      if (row.archived) continue;
      if (filter && !filter.has(row.id)) continue;
      const halted = row.status === "idle" && !this.inTurn(row) ? this.store.halted(row.id) : undefined;
      if (halted !== "limit") {
        if (filter) skipped.push(row.id);
        continue;
      }
      const q = this.queues.get(row.id) ?? [];
      if (q.some((item) => !item.info)) {
        this.pausedQueues.delete(row.id);
        this.emitQueue(row.id, row.provider);
        void this.next(row.id);
        resumed.push(row.id);
      } else {
        try {
          await this.prompt(row.id, "Reprends là où tu t'étais arrêté.");
          resumed.push(row.id);
        } catch {
          skipped.push(row.id);
        }
      }
    }
    return { resumed, skipped };
  }

  /**
   * L'agent d'abord, puis le départ : tant qu'il n'est pas là, la file reste entière, à l'écran comme dans la base.
   * Un arrêt du service pendant ce temps n'écrit rien : elle repartira au lancement suivant.
   */
  private async reveillerPuisPartir(id: string, provider: SessionRow["provider"]): Promise<void> {
    this.starting.add(id);
    const depart = this.preparerDepart(id, true);
    let echec: string | null = null;
    try {
      await depart.agent();
    } catch (e) {
      echec = humanError(provider, (e as Error).message);
    } finally {
      depart.fini();
      this.starting.delete(id);
    }
    if (this.stopped || this.removed.has(id) || !this.store.getSession(id)) return;
    if (depart.coupe()) {
      // Interrompu avant qu'un message ne sorte : ils restent tous dans la file, en pause ; « Reprendre » les envoie.
      this.garderLaFile(id, provider);
      return;
    }
    if (echec === null) return this.next(id);
    const mene = (this.queues.get(id) ?? []).find((q) => !q.info);
    this.emitEvent(id, provider, "error", { message: echec + this.garderLaFile(id, provider) });
    this.turnFrom.set(id, mene?.from?.id ?? null);
    this.report(id, "", echec, null);
  }

  /**
   * Le tour est fini : le premier message en file part. Celui de l'humain part en tête et emporte tous les messages
   * d'agents qui attendent, en un seul tour : ils ne restent jamais bloqués derrière ses messages suivants (demandé le
   * 22/12 : « un gros message pour tous les agents »). Les informations partent avec lui, ou seules s'il n'y a rien d'autre.
   * S'il est coché, il emporte les autres messages cochés (l'humain, 28/12 : une case par ligne, « l'ordre d'abord »).
   */
  private async next(id: string): Promise<void> {
    if (this.draining) return;
    const queue = this.queues.get(id);
    if (!queue?.length || this.stopped) return;
    const d = this.outside.get(id);
    if (d) {
      const first = d.status === "idle" && !this.pausedQueues.has(id) && queue.find((q) => !q.info);
      if (first) this.pushOutside(id, d, first);
      return;
    }
    const row = this.store.getSession(id);
    if (!row || this.inTurn(row)) return;
    // Des informations seules lancent aussi un tour, sauf muettes ou dans une session rangée : elles attendent un vrai message.
    const head = queue.find((q) => !q.info) ?? (row.archived ? undefined : queue.find((q) => !q.muet));
    if (!head) return;
    // En pause, seule la réponse tardive de l'humain part, seule : le reste attend la reprise.
    const paused = this.pausedQueues.has(id);
    if (paused && !head.answer) return;
    const live = this.live.get(id);
    if (!live || live.conn.isClosed) return this.reveillerPuisPartir(id, row.provider);
    const seul = this.envoiSeul.get(id) === head.queueId;
    this.envoiSeul.delete(id);
    const groupe: Queued[] = [];
    if (head.info) {
      /* rien à grouper : `takeInfos` les prend toutes */
    } else if (paused || estCommande(head)) groupe.push(head);
    else if (seul && head.from)
      for (const q of queue) {
        if (q.info) continue;
        if (!q.from) break;
        groupe.push(q);
      }
    else {
      // Le premier message de l'humain mène : coché, il emporte les autres cochés jusqu'à la première commande, qui
      // partira seule au tour suivant ; décoché (ou lancé par ⚡), il part seul. Ceux des agents suivent toujours.
      const mene = queue.find((q) => !q.info && !q.from);
      const commande = queue.findIndex(estCommande);
      const ensemble = !seul && mene && !mene.seul && !mene.devant;
      queue.forEach((q, i) => {
        if (q.info) return;
        if (q.from) groupe.push(q);
        else if (commande >= 0 && i >= commande) return;
        else if (q === mene || (ensemble && !q.seul)) groupe.push(q);
      });
    }
    this.queues.set(id, queue.filter((q) => !groupe.includes(q)));
    for (const q of groupe) this.emitEvent(id, row.provider, "message_unqueued", { queueId: q.queueId, reason: "sent" });
    const parts: Part[] = [...(paused ? [] : this.takeInfos(id, row, head.info ? "" : head.text)), ...groupe.map(({ queueId: _q, answer: _a, seul: _s, ...p }) => p)];
    // Ce qui échappe au tour se dit dans le fil, au lieu de remonter jusqu'au service (audit du CTO, 22/12).
    this.start(id, parts).catch((e) => {
      this.hudTurns.delete(id);
      try {
        if (this.store.getSession(id)) this.emitEvent(id, row.provider, "error", { message: `le message n'a pas pu partir : ${(e as Error).message}` });
      } catch {
        /* session retirée entre-temps : rien à dire */
      }
    });
  }

  /**
   * L'agent est là et n'a encore rien reçu : le message que l'humain a voulu envoyer tout de suite part avec ce tour.
   * Une commande « / » part toujours seule, et des images que l'agent ne lit pas ne retiennent pas les autres : dans
   * ces cas il reste en tête de file, et passe au tour suivant.
   */
  private rejoindre(id: string, provider: SessionRow["provider"], parts: Part[], live: Live): Part[] {
    const queue = this.queues.get(id) ?? [];
    const q = queue[0];
    if (!q || this.envoiSeul.get(id) !== q.queueId || estCommande(q) || parts.some(estCommande) || (q.attachments.length && !live.images)) return parts;
    this.envoiSeul.delete(id);
    this.queues.set(id, queue.slice(1));
    this.emitEvent(id, provider, "message_unqueued", { queueId: q.queueId, reason: "sent" });
    const { queueId: _q, muet: _m, answer: _a, seul: _s, ...part } = q;
    this.emitEvent(id, provider, "user_message", {
      text: part.text,
      ...(part.attachments.length ? { attachments: part.attachments } : {}),
      ...(part.from ? { from: part.from } : {}),
      ...(part.clientId ? { clientId: part.clientId } : {}),
    });
    this.rebonds.delete(id); // un vrai message mène désormais ce tour
    return [...parts, part];
  }

  private async start(id: string, parts: Part[]): Promise<void> {
    const row = this.store.getSession(id);
    if (!row) return;
    // Le message qui mène le tour : le dernier qui n'est pas une information.
    const lead = [...parts].reverse().find((p) => !p.info) ?? parts[parts.length - 1]!;
    const text = lead.text;
    // Ce tour est à HUD : la réponse à sa requête en dira la fin, le chien de garde des tours hors HUD se retire.
    this.hudTurns.add(id);
    if (parts.every((p) => p.info)) this.rebonds.set(id, Math.max(...parts.map((p) => p.rebond ?? 1)));
    else this.rebonds.delete(id);
    this.unwatch(id);
    // Une session reprise jamais relue : sa conversation d'avant vient au fil avant ce message. Pendant cette
    // attente, la session compte déjà comme au travail : un second message attend son tour (audit du CTO, 22/12).
    this.repartirSiRegle(id);
    // « /model » et « /effort » écrits à l'agent sont des choix faits à la main.
    const [, commande, valeur] = /^\/(model|effort)\s+(\S+)/.exec(text.trim()) ?? [];
    if (commande) this.store.poserChoix(id, commande === "model" ? { modelManuel: true, modelAvant: null } : { effortManuel: true, effortAvant: null });
    if (commande === "effort") this.store.updateSession(id, { effort: valeur! });
    const depart = this.preparerDepart(id, false);
    if (this.wantsHistory(row)) {
      this.starting.add(id);
      try {
        await depart.agent().catch(() => {}); // une erreur se redira au tour, plus bas
      } finally {
        this.starting.delete(id);
      }
    }
    // Les rapports des filles qui attendaient ce tour partent avec lui, avant le message.
    const notes = this.notes.get(id) ?? [];
    this.notes.delete(id);
    for (const n of notes) this.emitEvent(id, row.provider, "user_message", { text: n.text, from: n.from });
    // Plusieurs demandes ensemble : chacune porte son lot et son rang, pour que le fil les montre en un seul
    // message, numérotées comme l'agent les a reçues (forme de Designer, 28/12).
    let demandes = parts.filter((p) => !p.info).length;
    const lot = demandes >= 2 ? randomUUID() : null;
    let rangLot = 0;
    for (const p of parts)
      this.emitEvent(id, row.provider, "user_message", {
        text: p.text,
        ...(p.attachments.length ? { attachments: p.attachments } : {}),
        ...(p.from ? { from: p.from } : {}),
        ...(p.clientId ? { clientId: p.clientId } : {}),
        ...(p.repond ? { repond: p.repond } : {}),
        ...(p.info ? { info: true } : {}),
        ...(lot && !p.info ? { lot: { id: lot, rang: ++rangLot, total: demandes } } : {}),
      });
    // Qui a demandé ce tour : la mère si l'un des messages (hors information) vient d'elle, sinon le premier auteur.
    const demandeurs = parts.filter((p) => !p.info).map((p) => p.from?.id ?? null);
    this.turnFrom.set(id, row.parentId && demandeurs.includes(row.parentId) ? row.parentId : (demandeurs[0] ?? null));
    this.touch(id, { status: "running" });
    let live: Live | null;
    try {
      live = await depart.agent();
    } catch (e) {
      this.hudTurns.delete(id);
      if (this.stopped || this.removed.has(id)) return; // le service s'arrête : rien à écrire, rien à perdre
      const errMsg = humanError(row.provider, (e as Error).message);
      this.touch(id, { status: this.rest(id) });
      const quota = isQuotaLimitMessage((e as Error).message) || isQuotaLimitMessage(errMsg);
      this.emitEvent(id, row.provider, "error", { message: errMsg + (quota ? "" : this.garderLaFile(id, row.provider)) });
      if (quota) this.requeueForQuota(id, row.provider, parts);
      if (notes.length) this.notes.set(id, [...notes, ...(this.notes.get(id) ?? [])]); // ils attendront le tour suivant
      this.report(id, "", errMsg, null);
      return;
    } finally {
      depart.fini();
    }
    if (!live) {
      this.finCompactage(id);
      this.hudTurns.delete(id);
      if (this.stopped || this.removed.has(id)) return;
      if (notes.length) this.notes.set(id, [...notes, ...(this.notes.get(id) ?? [])]); // l'agent ne les a pas lus non plus
      this.emitEvent(id, row.provider, "turn_complete", { stopReason: "cancelled_unsent", durationMs: 0 });
      if (this.store.getSession(id)?.status === "running") this.touch(id, { status: this.rest(id) });
      this.report(id, "", null, "cancelled");
      if (this.store.getSession(id)?.status === "closed") return void this.garderLaFile(id, row.provider); // fermée : rien d'autre ne part
      return this.next(id);
    }
    parts = this.rejoindre(id, row.provider, parts, live);
    if (parts.length > 1) this.finCompactage(id, false);
    demandes = parts.filter((p) => !p.info).length;
    if (parts.some((p) => p.attachments.length) && !live.images) {
      // On ne fait pas partir le message amputé de ce qu'il montrait : l'humain décide de la suite.
      this.hudTurns.delete(id);
      this.emitEvent(id, row.provider, "error", { message: "Cet agent ne lit pas les images : le message n'est pas parti. Renvoie-le sans elles." });
      this.touch(id, { status: this.rest(id) });
      return this.next(id);
    }
    live.turnStart = Date.now();
    live.arretA = undefined;
    live.lastUpdate = live.turnStart;
    this.guardTurn(id, live, live.turnStart);
    const isCompactTurn = parts.length === 1 && COMPACT.test(text.trim());
    // Ce qu'une autre session dit arrive balisé : l'agent sait qui parle.
    const blocks: unknown[] = [];
    if (!isCompactTurn) {
      const directive = buildPrefsDirective(this.agentPrefs());
      if (directive && this.sentPrefs.get(id) !== directive) {
        blocks.push({ type: "text", text: directive });
        this.sentPrefs.set(id, directive);
      }
    }
    // La consigne du CTO que l'agent n'a pas : sans consigne système, ou changée sans qu'il ait pu repartir.
    const actuelle = !isCompactTurn && this.estCto(row) ? this.consigneDe(this.store.getSession(id) ?? row, live.sansGardes === true, live.dossierClaude) : undefined;
    const consigne = actuelle !== live.consigne ? actuelle : undefined;
    if (consigne) blocks.push({ type: "text", text: consigne });
    const carried = row.handoffPending && !isCompactTurn;
    if (carried) {
      const hist = this.store.eventsSince(id, 0, row.provider);
      // Ne pas inclure le user_message qu'on vient juste d'écrire ci-dessus.
      const before = depuisVidage(hist).filter((e) => !(e.type === "user_message" && e.seq === this.store.getSession(id)?.lastSeq));
      blocks.push({ type: "text", text: this.handover(row, before) });
      this.store.updateSession(id, { handoffPending: false });
    }
    for (const n of notes) blocks.push({ type: "text", text: wrapFor(n.from, n.text) });
    // Avec le message de l'humain, ce qu'il a changé dans la todo (ni réveil, ni compaction).
    const todo = !isCompactTurn && parts.some((p) => !p.from && !p.info) ? this.todoNotes.bloc(id) : null;
    if (todo) blocks.push({ type: "text", text: todo.texte });
    const dir = this.opts.attachmentsDir;
    // Plusieurs demandes ensemble : la consigne de HUD d'abord, puis chacune numérotée, suivie de ses images.
    if (demandes >= 2) blocks.push({ type: "text", text: consigneGroupe(demandes) });
    let rang = 0;
    for (const p of parts) {
      const corps = p.from ? wrapFor(p.from, p.text) : p.text;
      if (demandes >= 2 && !p.info) blocks.push({ type: "text", text: `── Demande ${++rang}/${demandes} ──${p.text.trim() ? "\n" + corps : ""}` });
      else if (p.text.trim()) blocks.push({ type: "text", text: corps });
      if (p.devant) blocks.push({ type: "text", text: REDEMANDE });
      if (dir) for (const a of p.attachments) blocks.push(loadImage(dir, id, a) ?? { type: "text", text: "(une image jointe n'a pas pu être relue)" });
    }
    // Les « Validé » notés partent en tête, sauf devant une commande « / » ou un compactage, qui en seraient abîmés.
    const avis = isCompactTurn || parts.some(estCommande) ? null : this.avis.prendre(id, parts.filter((p) => !p.from).map((p) => p.text));
    if (avis?.texte) blocks.unshift({ type: "text", text: avis.texte });
    if (live.idleTimer) {
      clearTimeout(live.idleTimer);
      live.idleTimer = undefined;
    }
    let autoCompactTrigger: { used: number; max: number } | null = null;
    let idleCompactSchedule: number | null = null;
    let quotaHit = false;
    let activeLive = live;
    const sendPrompt = async (): Promise<any> => {
      try {
        return await activeLive.conn.request<any>("session/prompt", { sessionId: activeLive.providerSessionId, prompt: blocks });
      } catch (e: any) {
        // `agy acp` bloqué après une annulation : recycler le processus sur la même conversation et retenter une fois.
        if (
          row.provider === "antigravity" &&
          !this.stopped &&
          !this.removed.has(id) &&
          typeof e?.message === "string" &&
          /executor has not processed the previous input yet/i.test(e.message)
        ) {
          activeLive.recycling = true;
          if (this.live.get(id) === activeLive) this.live.delete(id);
          activeLive.conn.close();
          await Promise.race([activeLive.conn.done, new Promise((r) => setTimeout(r, 2000))]);
          const fresh = await this.connect(id);
          const turn = Date.now();
          fresh.turnStart = turn;
          fresh.lastUpdate = turn;
          this.guardTurn(id, fresh, turn);
          activeLive = fresh;
          return await activeLive.conn.request<any>("session/prompt", { sessionId: activeLive.providerSessionId, prompt: blocks });
        }
        throw e;
      }
    };
    sendPrompt()
      .then((res) => {
        const usage: Record<string, number> = {};
        for (const [k, v] of Object.entries(res?.usage ?? {})) if (typeof v === "number") usage[k] = v;
        // La réponse du tour, avant que sa fin ne l'efface : c'est ce qui remonte à la mère.
        const reply = this.replies.get(id) ?? "";
        const stopReason = typeof res?.stopReason === "string" ? res.stopReason : "end_turn";
        this.nameAgy(this.store.getSession(id));
        this.emitEvent(id, row.provider, "turn_complete", {
          stopReason,
          durationMs: Date.now() - (activeLive.turnStart ?? Date.now()),
          ...(Object.keys(usage).length ? { usage } : {}),
          ...(stopReason === "cancelled" && activeLive.coupePourReponse ? { reponse: true } : {}),
          ...this.compteDuTour(row.provider, activeLive.compte),
        });
        activeLive.coupePourReponse = false;
        this.dropAsks(activeLive);
        // Certains agents (Claude/Gemini) répondent par un court message de limite en fin de tour sans erreur RPC :
        // on protège la file et on classe la session comme arrêtée par quota.
        const trimmedReply = reply.trim();
        if (trimmedReply.length > 0 && trimmedReply.length < 280 && estRefusDeQuota(trimmedReply)) {
          quotaHit = true;
          if (carried) this.store.updateSession(id, { handoffPending: true });
          this.avis.rendre(id);
          this.emitEvent(id, row.provider, "error", { message: trimmedReply });
          this.requeueForQuota(id, row.provider, parts);
        }
        this.touch(id, { status: this.rest(id) });
        if (todo && !quotaHit) this.todoNotes.confirmer(id, todo.ids);
        if (consigne && !quotaHit) activeLive.consigne = consigne;
        // Sans consigne système, un compactage peut l'avoir résumée : elle repartira.
        if (isCompactTurn && row.provider !== "claude") activeLive.consigne = undefined;
        const done = this.store.getSession(id);
        if (done) this.noteEffortSeen(done);
        this.report(id, reply, null, stopReason);
        if (isCompactTurn) {
          activeLive.lastAutoCompactAt = undefined;
          activeLive.lastContextUsed = undefined;
        } else if (stopReason === "end_turn" && !this.stopped && !this.removed.has(id)) {
          const latest = this.store.getSession(id);
          if (latest && !latest.archived) {
            const pol = resolveAgentPolicy(this.contextPolicy(), latest.cwd, latest.title);
            const used = activeLive.lastContextUsed;
            if (
              pol.autoCompact &&
              pol.maxContextTokens !== null &&
              typeof used === "number" &&
              used >= pol.maxContextTokens &&
              (activeLive.lastAutoCompactAt === undefined || used > activeLive.lastAutoCompactAt)
            ) {
              activeLive.lastAutoCompactAt = used;
              autoCompactTrigger = { used, max: pol.maxContextTokens };
            } else if (pol.idleCompactMinutes !== null && typeof used === "number" && used >= 30_000) {
              idleCompactSchedule = pol.idleCompactMinutes;
            }
          }
        }
      })
      .catch((e: Error) => {
        // Le service s'arrête ou la session est supprimée : plus rien à écrire (la base est peut-être fermée).
        if (this.stopped || this.removed.has(id)) return;
        // La reprise n'est pas arrivée : elle repartira avec le message suivant.
        if (carried) this.store.updateSession(id, { handoffPending: true });
        // Une liaison rompue a déjà écrit son erreur (onClose) ; sinon on la dit ici.
        const now = this.store.getSession(id);
        if (now && this.inTurn(now)) {
          const errMsg = humanError(row.provider, e.message);
          this.emitEvent(id, row.provider, "error", { message: errMsg });
          this.dropAsks(activeLive);
          if (isQuotaLimitMessage(e.message) || isQuotaLimitMessage(errMsg)) {
            quotaHit = true;
            this.avis.rendre(id);
            this.requeueForQuota(id, row.provider, parts);
          }
          this.touch(id, { status: this.rest(id) });
          this.report(id, "", errMsg, null);
        }
      })
      .finally(() => {
        this.avis.lacher(id);
        if (!this.stopped && !this.removed.has(id)) this.finCompactage(id);
        else this.compactages.delete(id);
        const shouldRecycle = activeLive.recycleAfterTurn;
        activeLive.turnStart = null;
        this.hudTurns.delete(id);
        clearTimeout(this.turnGuards.get(id));
        this.turnGuards.delete(id);
        // Il a pu enchaîner sur un tour à lui avant que HUD ait rangé celui-ci.
        if (this.live.get(id) === activeLive && activeLive.paralleles.enTourSeul()) this.tourSeulOuvert(id, activeLive);
        if (shouldRecycle && !this.stopped && !this.removed.has(id)) {
          activeLive.recycling = true;
          if (this.live.get(id) === activeLive) this.live.delete(id);
          activeLive.conn.close();
        }
        // Une compaction attend déjà en tête de file : elle suffit.
        if (autoCompactTrigger && !this.compactEnFile(id) && !this.stopped && !this.removed.has(id)) {
          const { used, max } = autoCompactTrigger;
          this.compacterSeul(id, `Auto-compactage déclenché par HUD (${Math.round(used / 1000)} k / ${Math.round(max / 1000)} k)`);
          return;
        }
        if (idleCompactSchedule !== null && !this.stopped && !this.removed.has(id)) {
          const mins = idleCompactSchedule;
          const la = activeLive;
          const compacter = () => {
            la.idleTimer = undefined;
            if (this.stopped || this.removed.has(id) || this.live.get(id) !== la) return;
            const cur = this.store.getSession(id);
            if (!cur || cur.archived || this.inTurn(cur) || la.pending.size > 0 || la.asks.size > 0) return;
            // Ses sous-agents travaillent : elle n'est pas inactive, on repart pour un délai.
            if (this.occupee(cur)) return armer();
            if (typeof la.lastContextUsed !== "number" || la.lastContextUsed < 30_000) return;
            this.compacterSeul(id, `Auto-compactage déclenché après ${mins} min d'inactivité`);
          };
          const armer = () => {
            la.idleTimer = setTimeout(compacter, mins * 60_000);
            la.idleTimer.unref?.();
          };
          armer();
        }
        this.suivreCompte(id); // avant le message suivant, qui attend alors ce départ
        if (!quotaHit) void this.next(id);
      });
  }

  /** La réponse de l'humain à une demande d'autorisation. */
  resolvePermission(id: string, requestId: string, optionId: string): void {
    const row = this.store.getSession(id);
    const there = this.outside.get(id);
    if (row && there && requestId.startsWith("tty_")) return this.decideOutside(id, row, there, requestId, optionId);
    const live = this.live.get(id);
    const p = live?.pending.get(requestId);
    if (!row || !live || !p) throw new Error("cette demande d'autorisation n'attend plus de réponse");
    let answer = optionId;
    if (optionId === ALWAYS) {
      if (!p.always) throw new Error("« toujours autoriser » n'est pas proposé pour cette demande");
      const allowOnce = p.options.find((o) => o.kind === "allow_once");
      if (!allowOnce) throw new Error("cette demande ne peut pas être autorisée");
      answer = allowOnce.optionId;
      if (!row.always.includes(p.key)) this.store.updateSession(id, { always: [...row.always, p.key] });
    } else if (!p.options.some((o) => o.optionId === optionId)) {
      throw new Error("réponse inconnue pour cette demande");
    } else if (p.plan && PLAN_SANS_GARDE.test(optionId) && !this.agentPrefs().allowBypassMode) {
      throw new Error(CONTOURNEMENT_ETEINT); // éteint depuis que la carte est affichée
    }
    live.pending.delete(requestId);
    live.lastUpdate = Date.now(); // la réponse de l'humain relance l'horloge du silence
    p.req.respond({ outcome: { outcome: "selected", optionId: answer } });
    this.emitEvent(id, row.provider, "permission_resolved", { requestId, optionId, outcome: "selected" });
    this.touch(id, { status: this.busy(live) });
    this.watchOutside(id, live);
  }

  /**
   * Ce qui part, tant que l'agent n'a encore rien reçu : « Interrompre » l'arrête là, sans attendre qu'il ait démarré
   * (audit d'Archi, 28/12, M13 : la demande se perdait). `reveil` : la file attend l'agent, elle n'est pas encore sortie.
   */
  private departs = new Map<string, { reveil: boolean; couper: () => void }>();

  /** Attendre l'agent ou l'interruption (`null`). L'agent, lui, finit de démarrer : il servira au message suivant. */
  private preparerDepart(id: string, reveil: boolean): { coupe: () => boolean; agent: () => Promise<Live | null>; fini: () => void } {
    let coupe = false;
    let couper!: () => void;
    const arret = new Promise<null>((r) => {
      couper = () => {
        coupe = true;
        r(null);
      };
    });
    const depart = { reveil, couper };
    this.departs.set(id, depart);
    return {
      coupe: () => coupe,
      // Le réglage par défaut changé depuis le dernier tour se porte ici, avant que le message parte.
      agent: () =>
        coupe
          ? arret
          : Promise.race([
              this.connect(id).then(async (live) => {
                await this.accorderReglages(id, live);
                return live;
              }),
              arret,
            ]),
      fini: () => {
        if (this.departs.get(id) === depart) this.departs.delete(id);
      },
    };
  }

  /** Interrompt le tour en cours, ou celui qui part. */
  cancel(id: string): void {
    const depart = this.departs.get(id);
    if (depart) return depart.couper();
    const row = this.store.getSession(id);
    const there = this.outside.get(id);
    if (row && there) {
      // « Échap » n'interrompt que s'il travaille ; devant une question, elle l'écarterait.
      if (there.status === "running") void (this.terminal ??= this.opts.terminal ?? new Terminal()).interrupt(there).catch((e: Error) => this.emitEvent(id, row.provider, "error", { message: e.message }));
      return;
    }
    const live = this.live.get(id);
    if (!row || !live) return;
    live.arretA = Date.now();
    for (const [requestId, p] of live.pending) {
      p.req.respond({ outcome: { outcome: "cancelled" } });
      this.emitEvent(id, row.provider, "permission_resolved", { requestId, optionId: null, outcome: "cancelled" });
    }
    live.pending.clear();
    for (const [requestId, a] of live.asks) {
      clearTimeout(a.timer);
      a.req.respond({ action: "cancel" });
      this.emitEvent(id, row.provider, "question_resolved", { requestId, outcome: "cancelled" });
    }
    live.asks.clear();
    if (live.paralleles.enTourSeul() && !this.hudTurnInFlight(id, live)) return this.arreterToursSeuls(id, live);
    live.conn.notify("session/cancel", { sessionId: live.providerSessionId });
  }

  /** L'agent n'a pas obéi à « Interrompre » : sa liaison se ferme. La conversation reste, il repart au message suivant. */
  forcerArret(id: string): void {
    const row = this.store.getSession(id);
    const live = this.live.get(id);
    if (!row || !live || this.departs.has(id) || this.outside.has(id) || !this.inTurn(row)) return this.cancel(id);
    live.force = true;
    live.conn.close();
  }

  /**
   * Un agent ouvert ailleurs n'annonce ni ses modèles ni ses commandes : on lui prête ceux du dernier
   * Claude que HUD a lancé. Les sept premiers modèles sont la liste que montre « /model ».
   */
  private borrowCatalog(row: SessionRow): void {
    if (row.models.length && row.commands.length) return;
    const from = this.store
      .listSessions()
      .filter((s) => s.provider === "claude" && s.models.length && s.commands.length)
      .sort((a, b) => b.updatedAt - a.updatedAt)[0];
    if (!from) return;
    const effort = from.options.find((o) => o.id === "effort");
    this.store.updateSession(row.id, {
      models: from.models.slice(0, 7),
      modes: from.modes.filter((m) => m.id !== "bypassPermissions"),
      options: effort ? [{ ...effort, value: row.effortSeen ?? "default" }] : [],
      commands: from.commands,
    });
  }

  /** Les réglages lus dans le journal d'un agent ouvert ailleurs. */
  settings(id: string, s: Reglages): void {
    const row = this.store.getSession(id);
    if (!row || this.stopped) return;
    const patch: Parameters<Store["updateSession"]>[1] = {};
    if (s.mode && s.mode !== row.mode) patch.mode = s.mode;
    // Changé dans son terminal : choisi à la main.
    const change = matchChoice(s.model, row.models) ?? s.model;
    if (change && row.model && change !== row.model) this.store.poserChoix(id, { modelManuel: true, modelAvant: null });
    // Le journal dit « claude-sonnet-5-6 » ; la liste l'appelle « sonnet ».
    const model = matchChoice(s.model, row.models) ?? s.model;
    if (model && model !== row.model) patch.model = model;
    const seen = s.effort ? this.store.setEffortSeen(id, s.effort) : false;
    if (seen) patch.options = row.options.map((o) => (o.id === "effort" ? { ...o, value: s.effort! } : o));
    if (Object.keys(patch).length) this.touch(id, patch);
  }

  /** Modèle, effort ou mode d'un agent ouvert dans un terminal : pour sa session, sans toucher au défaut des autres. */
  private async tune(id: string, row: SessionRow, d: Dehors, want: { model?: string; effort?: string; mode?: string }): Promise<void> {
    if (d.status === "waiting_permission" || d.status === "waiting_question") throw new Error("cet agent attend ta réponse : réponds-y d'abord");
    const terminal = (this.terminal ??= this.opts.terminal ?? new Terminal());
    if (want.mode) {
      await terminal.mode(d, want.mode);
      this.touch(id, { mode: want.mode });
      this.emitEvent(id, row.provider, "session_info", { mode: want.mode });
      return;
    }
    if (d.status !== "idle") throw new Error("l'agent travaille : change ce réglage à la fin du tour");
    const name = want.model ? (row.models.find((m) => m.id === want.model)?.name ?? want.model) : undefined;
    await terminal.model(d, { ...(name ? { model: name } : {}), ...(want.effort ? { effort: want.effort } : {}) });
    const patch: Parameters<Store["updateSession"]>[1] = {};
    if (want.model) patch.model = want.model;
    if (want.effort) {
      patch.effort = want.effort;
      patch.options = row.options.map((o) => (o.id === "effort" ? { ...o, value: want.effort! } : o));
    }
    this.store.setEffortSeen(id, want.effort && want.effort !== "default" ? want.effort : null);
    this.touch(id, patch);
    if (want.model) this.emitEvent(id, row.provider, "session_info", { model: want.model });
  }

  async setMode(id: string, mode: string): Promise<void> {
    const row = this.store.getSession(id);
    if (!row) throw new Error("session inconnue");
    // Un autre mode pourrait laisser l'agent agir sans demander : la garde de la conversation ne verrait plus rien.
    if (row.kind === "chat") throw new Error("une conversation garde son mode : l'agent demande avant d'agir");
    this.refuseBypass(mode, row.provider);
    if (mode !== MANUEL && this.sansGardes(row)) throw new Error(CTO_EN_MANUEL);
    const there = this.outside.get(id);
    if (there) return this.tune(id, row, there, { mode });
    return this.applyMode(id, mode);
  }

  /** Le verrou du réglage, sur tous les chemins qui y mènent (audit d'Archi, 28/12, M1).
   * Le mode qui laisse l'agent tout faire sans demander ne passe qu'avec son réglage, à la création comme ensuite. */
  private refuseBypass(mode: string | null | undefined, provider?: ProviderId): void {
    // Le réglage garde Claude et OpenCode ; Antigravity part sans confirmation, sur décision de l'humain.
    if (provider !== "antigravity" && mode && CONTOURNEMENT.test(mode) && !this.agentPrefs().allowBypassMode) throw new Error(CONTOURNEMENT_ETEINT);
  }

  /** L'agent redit « auto » : c'est ce qu'on lui a demandé pour « Tout autoriser », que HUD tient à sa place. */
  private heldMode(id: string, said: string): boolean {
    const row = this.store.getSession(id);
    return row?.provider === "antigravity" && row.mode === TOUT && said === "auto";
  }

  private async applyMode(id: string, mode: string): Promise<void> {
    const row = this.store.getSession(id);
    if (!row) throw new Error("session inconnue");
    this.refuseBypass(mode, row.provider);
    if (mode !== MANUEL && this.sansGardes(row)) throw new Error(CTO_EN_MANUEL);
    const live = await this.connect(id);
    const modeId = row.provider === "antigravity" && mode === TOUT ? "auto" : mode;
    if (modeId === mode || row.modes.some((m) => m.id === modeId)) await live.conn.request("session/set_mode", { sessionId: live.providerSessionId, modeId }, 20000);
    this.touch(id, { mode });
    this.emitEvent(id, row.provider, "session_info", { mode });
  }

  /** `auto` : c'est HUD qui l'applique (reprise, réglage par défaut) ; sinon l'humain l'a choisi pour cette conversation. */
  async setModel(id: string, model: string, { auto = false }: { auto?: boolean } = {}): Promise<void> {
    const row = this.store.getSession(id);
    if (!row) throw new Error("session inconnue");
    const there = this.outside.get(id);
    if (there) {
      if (!row.models.some((m) => m.id === model)) throw new Error("modèle inconnu pour cet agent");
      await this.tune(id, row, there, { model });
      return this.store.poserChoix(id, { modelManuel: true, modelAvant: null });
    }
    const live = await this.connect(id);
    let res: any = null;
    if (live.modelOption) res = await live.conn.request<any>("session/set_config_option", { sessionId: live.providerSessionId, configId: live.modelOption, value: model }, 20000);
    else await live.conn.request("session/set_model", { sessionId: live.providerSessionId, modelId: model }, 20000);
    if (!auto) this.store.poserChoix(id, { modelManuel: true, modelAvant: null });
    this.store.setEffortSeen(id, null); // l'effort par défaut dépend du modèle : le prochain tour redira le sien
    this.contextCache.delete(id);
    this.touch(id, { model });
    this.emitEvent(id, row.provider, "session_info", { model });
    // Changer de modèle peut changer les autres réglages (les niveaux d'effort qu'il accepte).
    if (Array.isArray(res?.configOptions) && res.configOptions.length) this.applyConfig(id, live, res.configOptions);
  }

  /** Change un réglage de la session (l'effort de réflexion, le mode rapide…) parmi ceux que l'agent annonce. */
  async setOption(id: string, option: string, value: string, { auto = false }: { auto?: boolean } = {}): Promise<void> {
    if (!this.store.getSession(id)) throw new Error("session inconnue");
    const there = this.outside.get(id);
    if (there) {
      const row = this.store.getSession(id)!;
      if (option !== "effort" || !row.options.find((x) => x.id === option)?.choices.some((c) => c.id === value)) throw new Error("ce réglage se change dans l'app Claude");
      await this.tune(id, row, there, { effort: value });
      return this.store.poserChoix(id, { effortManuel: true, effortAvant: null });
    }
    const live = await this.connect(id);
    const row = this.store.getSession(id)!;
    const o = row.options.find((x) => x.id === option);
    if (!o) throw new Error("ce réglage n'existe pas dans cette session");
    if (!o.choices.some((c) => c.id === value)) throw new Error("valeur inconnue pour ce réglage");
    this.refuseBypass(value, row.provider);
    // Une bascule part en vrai ou faux. Une reprise qui ne redit pas les réglages laisse ceux d'avant :
    // on la reconnaît alors à sa forme, celle que le service lui donne en la lisant (vrai/faux, rien d'autre).
    const flag = live.booleans.has(option) || (o.choices.length === 2 && o.choices.every((c) => c.id === "true" || c.id === "false"));
    const sent = flag ? { type: "boolean", value: value === "true" } : { value };
    const res = await live.conn.request<any>("session/set_config_option", { sessionId: live.providerSessionId, configId: option, ...sent }, 20000);
    // L'agent rend la liste entière, à jour ; s'il ne rend rien, on retient ce qu'il vient d'accepter.
    if (Array.isArray(res?.configOptions) && res.configOptions.length) this.applyConfig(id, live, res.configOptions);
    else this.touch(id, { options: row.options.map((x) => (x.id === option ? { ...x, value } : x)) });
    // L'effort choisi tient d'une reprise à l'autre, comme le modèle. Celui vu au dernier tour
    // ne vaut plus : « Par défaut » attend le prochain tour pour redire le sien.
    if (option === live.effortOption) {
      if (!auto) this.store.poserChoix(id, { effortManuel: true, effortAvant: null });
      this.store.setEffortSeen(id, null);
      this.touch(id, { effort: value });
    }
  }

  /** Bascule la session vers un autre fournisseur (Claude ↔ Antigravity) en gardant le même fil et le contexte. */
  /**
   * Ferme un agent ouvert dans son terminal pour que HUD le mène. Seulement au repos et sans rien en fond :
   * la fermeture couperait ce qui tourne. Ses messages restants restent dans la file, en pause.
   */
  private async takeBack(id: string, d: Dehors, force = false): Promise<void> {
    if (d.status === "running") throw new Error("l'agent travaille encore : attends la fin du tour");
    if (d.status !== "idle") throw new Error("cet agent attend ta réponse : donne-la d'abord");
    if (!force && (d.background || this.background.get(id)?.length)) throw new Error("un programme tourne encore en fond : la bascule le couperait");
    if (!d.tmux) throw new Error("HUD ne peut pas fermer son terminal : ferme-le dans l'app Claude, puis recommence");
    await (this.terminal ??= this.opts.terminal ?? new Terminal()).exit(d);
    this.background.delete(id);
    this.setOutside(id, null);
  }

  private openedBySwap = new Set<string>();

  async switchProvider(id: string, target: ProviderId, force = false): Promise<SessionSummary> {
    const row = this.store.getSession(id);
    if (!row) throw new Error("session inconnue");
    if (row.provider === target) return this.show(row);
    const there = this.outside.get(id);
    const non = there ? null : this.raisonOccupee(row, "l'agent travaille encore : attends la fin du tour ou interromps-le");
    if (non) throw new Error(non);
    // Vérifié avant de fermer quoi que ce soit : sinon son terminal serait fermé pour rien.
    const cmd = this.command(target);
    if (!cmd.ok) throw new Error(cmd.reason);
    if (there) await this.takeBack(id, there, force);
    const live = this.live.get(id);
    if (live) {
      this.dropAsks(live);
      this.live.delete(id);
      live.conn.close();
    }
    const providerSessions: Partial<Record<ProviderId, string>> = {
      ...row.providerSessions,
      ...(row.providerSessionId ? { [row.provider]: row.providerSessionId } : {}),
    };
    const nextSid = providerSessions[target] ?? null;
    const fromLabel = PROVIDER_LABEL[row.provider];
    const toLabel = PROVIDER_LABEL[target];
    if (nextSid) this.openedBySwap.delete(id);
    else this.openedBySwap.add(id);
    this.contextCache.delete(id);
    // Les choix d'un service ne valent pas chez l'autre : la conversation y suit de nouveau les réglages.
    this.store.poserChoix(id, { modelManuel: false, effortManuel: false, modelAvant: null, effortAvant: null });
    this.touch(id, {
      provider: target,
      titleFixed: true,
      providerSessionId: nextSid,
      providerSessions,
      handoffPending: true,
      model: target === "antigravity" ? ANTIGRAVITY.model : null,
      // Une conversation garde le mode qui demande avant d'écrire.
      mode: row.kind === "chat" ? "default" : this.modeDeDepart(target),
      effort: target === "antigravity" ? ANTIGRAVITY.effort : null,
      models: [],
      modes: [],
      options: [],
      commands: [],
      always: [],
    });
    this.emitEvent(id, target, "history", {
      role: "notice",
      text: `<handoff-agent>Bascule de ${fromLabel} vers ${toLabel} — le contexte de la conversation est transmis au nouvel agent.</handoff-agent>`,
    });
    // L'ancien agent finit de se fermer APRÈS le changement : un message envoyé pendant ce temps rouvrait l'ancien.
    if (live) await Promise.race([live.conn.done, new Promise((r) => setTimeout(r, 2500))]);
    try {
      await this.connect(id);
      // Rien à reprendre dans un fil vide.
      // Un message écrit pendant le passage a déjà emporté la reprise : rien de plus.
      const la = this.store.getSession(id);
      if (la?.handoffPending && !this.inTurn(la) && !this.hudTurns.has(id) && depuisVidage(this.store.eventsSince(id, 0, target)).some((e) => e.type === "user_message" || e.type === "history" && (e.payload as any)?.role !== "notice")) {
        void this.start(id, [{ text: REPRISE, attachments: [], reprise: true }]).catch(() => {});
      }
    } catch (e) {
      this.emitEvent(id, target, "error", { message: humanError(target, (e as Error).message) });
    }
    return this.get(id)!;
  }

  /** La reprise d'un fil qui a changé de moteur : un résumé dans le message, tout le reste dans un fichier. */
  private handover(row: SessionRow, before: NormalizedEvent[]): string {
    const sids = { ...row.providerSessions, ...(row.providerSessionId ? { [row.provider]: row.providerSessionId } : {}) };
    const main = this.opts.claudeProjectsDir === undefined ? join(homedir(), ".claude", "projects") : this.opts.claudeProjectsDir;
    let claude: Turn[] = [];
    if (sids.claude && main) {
      // Un agent passé d'un compte à l'autre a une copie de sa conversation dans chacun : la plus récente est la bonne.
      const copies = [main, ...(this.opts.otherProjectsDirs?.() ?? [])].flatMap((root) => findTranscriptFile(row.cwd, sids.claude!, root) ?? []);
      for (const file of copies.sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs)) {
        claude = claudeTurns(file);
        if (claude.length) break;
      }
    }
    const brain = this.opts.antigravityBrainDir === undefined ? join(homedir(), ".gemini", "antigravity-cli", "brain") : this.opts.antigravityBrainDir;
    const agy = sids.antigravity && brain ? antigravityTurns(brain, sids.antigravity) : [];
    const journal = [...claude, ...agy].sort((a, b) => a.at.localeCompare(b.at));
    // Un journal manque : le résumé vient du fil de HUD, qui couvre les deux moteurs.
    // Une conversation que la bascule vient d'ouvrir n'a pas encore de journal : on ne lui en demande pas.
    const fresh = this.openedBySwap.has(row.id) ? row.provider : null;
    const whole = (!sids.claude || claude.length > 0 || fresh === "claude") && (!sids.antigravity || agy.length > 0 || fresh === "antigravity");
    const hud = buildHandoffContext(before, row.provider, Number.MAX_SAFE_INTEGER);
    const historyFile = this.opts.handoffDir
      ? writeHistory(this.opts.handoffDir, row.id, [
          { title: "Journaux des agents (complets)", turns: journal },
          { title: "Fil de HUD", turns: [{ role: "Fil", text: hud.replace(/<\/?reprise-conversation[^>]*>\n?/g, "") }] },
        ])
      : undefined;
    return buildHandoffContext(before, row.provider, 60_000, { journal: whole ? journal : [], historyFile });
  }

  /** Analyse détaillée (Claude via `/context` local sans appel modèle) ou synthèse (Antigravity) du contexte de la session. */
  async analyzeContext(id: string, fresh = false): Promise<ContextBreakdown> {
    const row = this.store.getSession(id);
    if (!row) throw new Error("session inconnue");
    const last = this.store.lastEvent(id, "context_usage", row.provider);
    const p = (last?.payload ?? null) as { used?: number; size?: number; limit?: number } | null;
    const used = typeof p?.used === "number" ? p.used : 0;
    const size = p?.limit ?? p?.size ?? 0;
    const canCompact = !row.archived && (row.commands.length === 0 || row.commands.some((c) => c.name === "compact") || row.provider === "claude" || row.provider === "antigravity");

    if (row.provider !== "claude") {
      return summaryContext({
        provider: row.provider,
        model: row.model,
        used,
        size,
        canCompact,
        note: `${PROVIDER_LABEL[row.provider]} donne le volume total utilisé, sans détail par catégorie.`,
      });
    }

    const cached = this.contextCache.get(id);
    if (this.inTurn(row)) {
      if (cached) {
        return { ...cached.data, canCompact, note: "Tour en cours : dernier relevé connu affiché." };
      }
      return summaryContext({
        provider: "claude",
        model: row.model,
        used,
        size,
        canCompact,
        note: "Analyse détaillée indisponible pendant un tour en cours.",
      });
    }

    if (!fresh && cached && cached.seq === row.lastSeq) return cached.data;
    const going = this.contextGoing.get(id);
    if (going) return going;

    const run = (async (): Promise<ContextBreakdown> => {
      try {
        const live = await this.connect(id);
        const current = this.store.getSession(id);
        if (!current || this.inTurn(current)) {
          return summaryContext({ provider: "claude", model: row.model, used, size, canCompact, note: "Tour en cours." });
        }
        const capture = { text: "" };
        live.silentCapture = capture;
        try {
          await live.conn.request("session/prompt", { sessionId: live.providerSessionId, prompt: [{ type: "text", text: "/context" }] }, 25_000);
        } finally {
          if (live.silentCapture === capture) delete live.silentCapture;
        }
        const parsed = parseClaudeContext(capture.text, { canCompact });
        if (parsed) {
          // La fenêtre dite ici est la bonne : une jauge d'avant qui ne la portait pas se corrige tout de suite.
          if (parsed.size > 0) {
            live.fenetres.set(current.model ?? "", parsed.size);
            if (size > 0 && size !== parsed.size) this.emitEvent(id, row.provider, "context_usage", { used, size: Math.max(p?.size ?? 0, parsed.size), limit: parsed.size });
          }
          this.contextCache.set(id, { seq: this.store.getSession(id)?.lastSeq ?? current.lastSeq, data: parsed });
          return parsed;
        }
        return summaryContext({
          provider: "claude",
          model: current.model,
          used,
          size,
          canCompact,
          note: "Claude n'a pas renvoyé de détail par catégorie pour cette session.",
        });
      } catch (e) {
        return summaryContext({
          provider: "claude",
          model: row.model,
          used,
          size,
          canCompact,
          note: "Impossible de lire le détail du contexte : " + (e as Error).message,
        });
      }
    })().finally(() => this.contextGoing.delete(id));

    this.contextGoing.set(id, run);
    return run;
  }

  private compactEnFile(id: string): boolean {
    return (this.queues.get(id) ?? []).some((q) => !q.from && COMPACT.test(q.text.trim()));
  }

  /**
   * Compacte la fenêtre de contexte de la session via `/compact` (Claude et Antigravity). Pendant un tour, l'agent ne
   * peut pas : la demande attend en tête de file, et part dès que le tour finit.
   */
  async compact(id: string): Promise<void> {
    const row = this.store.getSession(id);
    if (!row) throw new Error("session inconnue");
    if (row.archived) throw new Error("la session est archivée");
    if (this.compactEnFile(id)) return;
    this.contextCache.delete(id);
    await this.prompt(id, "/compact");
  }

  /** Ferme la session : l'agent s'arrête, l'historique reste. */
  close(id: string): void {
    const live = this.live.get(id);
    if (live) {
      this.cancel(id);
      live.conn.close();
    } else {
      this.cancel(id); // l'agent démarre encore : rien ne part, et il s'arrête dès qu'il est là, sauf nouveau message
      this.connecting.get(id)?.then(
        (l) => {
          if (this.store.getSession(id)?.status === "closed" && !this.departs.has(id)) l.conn.close();
        },
        () => {},
      );
    }
    if (this.store.getSession(id)) this.touch(id, { status: "closed" });
  }

  /** Donne un nom à la session ; il tient, quoi que l'agent propose ensuite. */
  rename(id: string, title: string): void {
    const name = title.replace(/\s+/g, " ").trim().slice(0, 120);
    if (!this.store.getSession(id)) throw new Error("session inconnue");
    if (!name) throw new Error("il faut un nom");
    this.store.setSetting("renamed", [...new Set([...this.renamed(), id])]);
    this.touch(id, { title: name, titleFixed: true });
  }

  /** Range la session à part (son agent s'éteint, son fil reste), ou la ressort. */
  /**
   * Un agent n'a qu'une conversation vivante : s'il travaille sous un autre moteur, l'ancienne ne se reprend pas,
   * sinon un second agent se mettrait à écrire dans le même dossier.
   */
  private remplacee(row: SessionRow): void {
    if (!row.archived) return;
    const autre = this.store
      .listSessions()
      .find((s) => s.id !== row.id && !s.archived && s.provider !== row.provider && s.title.toLowerCase() === row.title.toLowerCase() && memeDossier(s.cwd, row.cwd));
    if (autre) throw new Error(`« ${autre.title} » travaille maintenant sur ${PROVIDER_LABEL[autre.provider]} : reprends cette conversation-là, le bouton en haut change son moteur`);
  }

  archive(id: string, on: boolean): void {
    const row = this.store.getSession(id);
    if (!row) throw new Error("session inconnue");
    if (!on) this.remplacee(row);
    const non = on ? this.raisonOccupee(row, "l'agent travaille encore : interromps-le ou attends la fin du tour") : null;
    if (non) throw new Error(non);
    if (on) {
      const live = this.live.get(id);
      if (live) {
        this.dropAsks(live);
        this.live.delete(id);
        live.conn.close();
      }
    }
    this.touch(id, { archived: on, ...(on ? { status: "idle" as const } : {}) });
    if (!on) void this.next(id); // des informations l'attendaient peut-être
  }

  /** Garde la session en tête de la liste, ou l'y retire. */
  /** L'humain l'a lue sur un de ses écrans : les autres éteignent leur point. Elle ne remonte pas pour autant. */
  read(id: string): void {
    if (!this.store.getSession(id)) throw new Error("session inconnue");
    if (this.store.setReadSeq(id)) this.emit("session", this.show(this.store.getSession(id)!));
  }

  pin(id: string, on: boolean): void {
    if (!this.store.getSession(id)) throw new Error("session inconnue");
    this.touch(id, { pinned: on });
  }

  // ── les sections et la hiérarchie ─────────────────────────────────────

  sections(): Section[] {
    return this.store.listSections();
  }

  private sectionsChanged(): void {
    this.emit("sections", this.store.listSections());
  }

  /** Une section neuve, en bas de la liste. */
  createSection(name: string): Section {
    const clean = name.replace(/\s+/g, " ").trim().slice(0, 60);
    if (!clean) throw new Error("il faut un nom");
    const last = this.store.listSections().at(-1)?.position ?? 0;
    const s = this.store.createSection({ id: randomUUID(), name: clean, position: last + 1 });
    this.sectionsChanged();
    return s;
  }

  updateSection(id: string, patch: { name?: string; position?: number; collapsed?: boolean }): Section {
    if (!this.store.getSection(id)) throw new Error("section inconnue");
    const name = patch.name?.replace(/\s+/g, " ").trim().slice(0, 60);
    if (patch.name !== undefined && !name) throw new Error("il faut un nom");
    const s = this.store.updateSection(id, { ...(name ? { name } : {}), ...(patch.position !== undefined ? { position: patch.position } : {}), ...(patch.collapsed !== undefined ? { collapsed: patch.collapsed } : {}) })!;
    this.sectionsChanged();
    return s;
  }

  /** Supprime une section : ses sessions retournent dans « Récents », aucune n'est supprimée. */
  deleteSection(id: string): void {
    const moved = this.store.listSessions().filter((s) => s.sectionId === id);
    this.store.deleteSection(id);
    this.sectionsChanged();
    for (const s of moved) this.emit("session", this.show(this.store.getSession(s.id)!));
  }

  /**
   * Range une session : dans une section (`null` : Récents), sous une autre session
   * (`null` : à la racine). Celles rangées sous elle dans la même section la suivent. Une session ne peut pas se ranger sous elle-même ni
   * sous l'une de ses filles.
   */
  place(id: string, patch: { sectionId?: string | null; parentId?: string | null }): SessionSummary {
    if (!this.store.getSession(id)) throw new Error("session inconnue");
    if (patch.sectionId && !this.store.getSection(patch.sectionId)) throw new Error("section inconnue");
    if (patch.parentId) {
      if (!this.store.getSession(patch.parentId)) throw new Error("session mère inconnue");
      for (let p: string | null = patch.parentId, n = 0; p && n < 1000; n++) {
        if (p === id) throw new Error("une session ne peut pas se ranger sous elle-même ni sous l'une de ses filles");
        p = this.store.getSession(p)?.parentId ?? null;
      }
    }
    const suite = patch.sectionId === undefined ? [] : this.dessous(id);
    const r = this.store.placeSession(id, patch, suite)!;
    for (const x of suite) this.emit("session", this.show(this.store.getSession(x)!));
    this.emit("session", this.show(r));
    return this.show(r);
  }

  /** Les sessions que la liste montre sous celle-ci : ses filles et les leurs, tant qu'elles sont dans sa section. */
  private dessous(id: string): string[] {
    const toutes = this.store.listSessions();
    const section = toutes.find((s) => s.id === id)?.sectionId ?? null;
    const vues = new Set([id]);
    for (const mere of vues) for (const s of toutes) if (s.parentId === mere && (s.sectionId ?? null) === section) vues.add(s.id);
    vues.delete(id);
    return [...vues];
  }

  /** Combien de ces sessions d'ailleurs HUD pourrait reprendre : ni déjà ici, ni dans un dossier refusé. */
  absentesDeHud(sessions: AppLayout["sessions"]): number {
    return sessions.filter((s) => {
      if (this.store.sessionByOrigin(s.origin)) return false;
      try {
        this.checkCwd(s.cwd);
        return true;
      } catch {
        return false;
      }
    }).length;
  }

  /**
   * Reprend le rangement de l'app Claude : ses sections, et chaque session non
   * archivée là-bas, avec sa section et sa conversation (qui se rouvre quand on
   * lui écrit), jamais sa mère. Reprendre deux fois ne double rien : une session
   * déjà reprise est remise à sa section, son nom ; qui la gère ne bouge pas.
   */
  importClaudeApp(layout: AppLayout): ImportReport {
    const report: ImportReport = { sections: 0, created: 0, updated: 0, skipped: [] };
    const sectionOf = new Map<string, string>();
    let pos = (this.store.listSections().at(-1)?.position ?? 0) + 1;
    for (const g of layout.groups) {
      const have = this.store.sectionByOrigin(g.origin);
      if (have) {
        if (have.name !== g.name) this.store.updateSection(have.id, { name: g.name });
        sectionOf.set(g.origin, have.id);
      } else {
        sectionOf.set(g.origin, this.store.createSection({ id: randomUUID(), name: g.name, position: pos++, origin: g.origin }).id);
        report.sections++;
      }
    }
    const keep = layout.sessions.filter((s) => !s.archived);
    for (const s of keep) {
      let cwd: string;
      try {
        cwd = this.checkCwd(s.cwd);
      } catch (e) {
        report.skipped.push({ title: s.title, reason: (e as Error).message });
        continue;
      }
      const sectionId = s.groupOrigin ? (sectionOf.get(s.groupOrigin) ?? null) : null;
      const have = this.store.sessionByOrigin(s.origin);
      if (have) {
        // Les réglages de là-bas reviennent aussi : tout de suite si l'agent tourne, sinon à sa reprise.
        // Jamais au milieu d'un travail (un modèle changé en plein tour), jamais une
        // valeur absente là-bas, ni un modèle ou un mode que l'agent n'offre pas : la
        // reprise n'efface pas ce qui est réglé ici (relu le 10/12/2026).
        const running = this.live.has(have.id);
        const atWork = have.status === "running" || have.status === "waiting_permission" || have.status === "waiting_question";
        const known = (want: string | null, choices: Choice[]) => (want === null ? undefined : choices.length ? (matchChoice(want, choices) ?? undefined) : want);
        const neuf = atWork ? s : this.store.nouveautes(have.id, s);
        const wishes = atWork ? {} : { ...(neuf.effort !== null ? { effort: neuf.effort } : {}), ...(running ? {} : { model: known(neuf.model, have.models), mode: known(neuf.mode, have.modes) }) };
        this.store.placeSession(have.id, { sectionId, title: have.titleFixed ? have.title : s.title, ...wishes });
        if (s.pinned && !have.pinned) this.store.updateSession(have.id, { pinned: true });
        if (running && !atWork) void this.applyWishes(have.id, neuf);
        report.updated++;
      } else {
        const row = this.store.createSession({
          id: randomUUID(),
          provider: "claude",
          title: s.title,
          cwd,
          model: s.model,
          mode: s.mode,
          effort: s.effort,
          sectionId,
          origin: s.origin,
          providerSessionId: s.cliSessionId,
          titleFixed: true,
          at: s.at || undefined,
        });
        if (s.pinned) this.store.updateSession(row.id, { pinned: true });
        report.created++;
      }
    }
    // Aucune mère reprise : « lancée par » (spawnedFrom, dans l'app) n'est pas « gérée par ».
    // Le CTO avait lancé douze agents, qui lui remontaient tous leurs fins de tour (l'humain,
    // 14/12/2026 : « il n'y a aucun agent qui doit remonter automatiquement au CTO »). Qui
    // gère qui se règle ici, à la main ; une reprise n'y touche pas.
    this.sectionsChanged();
    this.emit("sessions", this.list());
    this.preloadHistory();
    return report;
  }

  /**
   * Pour chaque conversation Antigravity candidate, indique si elle est déjà dans HUD
   * (importée ou reliée via `providerSessions`) et liste les sessions HUD existantes
   * sur le même dossier pour proposer une liaison sans doublon.
   */
  antigravityImportState(convs: { id: string; cwd: string }[]): Map<
    string,
    {
      imported: boolean;
      linkedTo: { id: string; title: string; provider: ProviderId } | null;
      matches: { id: string; title: string; provider: ProviderId; alreadyLinked: boolean }[];
    }
  > {
    const norm = cleDossier;
    const sessions = this.store
      .listSessions()
      .filter((s) => !s.archived && s.kind !== "chat");
    const existingOrigins = new Set(sessions.map((s) => s.origin).filter(Boolean));
    const byDir = new Map<string, typeof sessions>();
    const linkedByAgyId = new Map<string, { id: string; title: string; provider: ProviderId }>();
    for (const s of sessions) {
      const k = norm(s.worktree?.origin ?? s.cwd);
      byDir.set(k, [...(byDir.get(k) ?? []), s]);
      const agyId = s.providerSessions?.antigravity ?? (s.provider === "antigravity" ? s.providerSessionId : null);
      for (const c of [...(agyId ? [agyId] : []), ...anciennes(this.store, s.id, "antigravity")]) linkedByAgyId.set(c, { id: s.id, title: s.title, provider: s.provider });
    }
    const out = new Map<
      string,
      {
        imported: boolean;
        linkedTo: { id: string; title: string; provider: ProviderId } | null;
        matches: { id: string; title: string; provider: ProviderId; alreadyLinked: boolean }[];
      }
    >();
    for (const c of convs) {
      const linkedTo = linkedByAgyId.get(c.id) ?? null;
      const matches = (byDir.get(norm(c.cwd)) ?? [])
        .filter((s) => s.origin !== "agy:" + c.id)
        .sort((a, b) => Number(a.provider === "antigravity") - Number(b.provider === "antigravity") || b.updatedAt - a.updatedAt)
        .map((s) => ({
          id: s.id,
          title: s.title,
          provider: s.provider,
          alreadyLinked: s.providerSessions?.antigravity === c.id,
        }));
      out.set(c.id, {
        imported: existingOrigins.has("agy:" + c.id) || linkedTo !== null,
        linkedTo,
        matches,
      });
    }
    return out;
  }

  /**
   * Importe des conversations Antigravity existantes dans HUD (sans doublon :
   * repérées par `origin = "agy:<id>"` ou reliées via `mergeInto` à une session
   * HUD existante du même dossier, pour ne pas créer deux lignes pour le même agent).
   */
  importAntigravity(
    convs: { id: string; title: string; cwd: string; updatedAt?: number; mergeInto?: string; messages?: { role: "user" | "assistant"; text: string }[] }[],
  ): ImportReport {
    const report: ImportReport = { sections: 0, created: 0, updated: 0, linked: 0, skipped: [] };
    for (const c of convs) {
      let cwd: string;
      try {
        cwd = this.checkCwd(c.cwd);
      } catch (e) {
        report.skipped.push({ title: c.title, reason: (e as Error).message });
        continue;
      }
      if (c.mergeInto) {
        const target = this.store.getSession(c.mergeInto);
        if (target && !target.archived) {
          const already = target.providerSessions?.antigravity === c.id;
          const nextMap = { ...(target.providerSessions ?? {}), antigravity: c.id };
          this.store.updateSession(target.id, { providerSessions: nextMap });
          if (!already) {
            if (!this.store.hasEvent(target.id, "history") && !this.store.aTourne(target.id) && c.messages?.length) {
              for (const m of c.messages) this.emitEvent(target.id, "antigravity", "history", m);
            } else {
              this.emitEvent(target.id, "antigravity", "history", {
                role: "notice",
                text: `Conversation Antigravity « ${c.title.slice(0, 80)} » reliée — bascule sur Antigravity pour la reprendre sans doublon.`,
              });
            }
          }
          report.linked = (report.linked ?? 0) + 1;
          report.updated++;
          continue;
        }
      }
      const origin = "agy:" + c.id;
      const have = this.store.sessionByOrigin(origin);
      if (have) {
        if (!this.store.hasEvent(have.id, "history") && !this.store.aTourne(have.id) && c.messages?.length) {
          for (const m of c.messages) this.emitEvent(have.id, "antigravity", "history", m);
        }
        report.updated++;
      } else {
        const row = this.store.createSession({
          id: randomUUID(),
          provider: "antigravity",
          title: c.title.slice(0, 120) || "Conversation Antigravity",
          cwd,
          origin,
          providerSessionId: c.id,
          titleFixed: true,
          at: c.updatedAt || undefined,
        });
        this.store.updateSession(row.id, { providerSessions: { antigravity: c.id } });
        if (c.messages?.length) {
          for (const m of c.messages) this.emitEvent(row.id, "antigravity", "history", m);
        }
        report.created++;
      }
    }
    this.emit("sessions", this.list());
    return report;
  }

  /** Les passages des conversations qui répondent à une recherche. */
  search(query: string): ReturnType<Store["search"]> {
    return this.store.search(query.slice(0, 200));
  }

  /**
   * Supprime la session. Sa copie isolée part avec elle si rien ne s'y perd ;
   * sinon elle reste sur le disque, et `kept` dit où.
   */
  async remove(id: string): Promise<{ kept: string | null }> {
    // Supprimée, elle reviendrait aussitôt : son agent est toujours là.
    if (this.outside.has(id)) throw new Error("cet agent est ouvert dans un terminal : archive-le pour ne plus le voir ici");
    const row = this.store.getSession(id);
    const live = this.live.get(id);
    this.removed.add(id);
    this.departs.get(id)?.couper();
    if (live) live.conn.close();
    clearInterval(live?.suiviJournal?.timer);
    this.garderVifs(id, null);
    // Rien d'elle ne reste en mémoire ; son agent, s'il démarrait, s'arrête de lui-même en la voyant retirée.
    clearTimeout(this.turnGuards.get(id));
    clearTimeout(this.watchdogs.get(id));
    clearTimeout(this.arretsADire.get(id)?.timer);
    for (const m of [this.arretsADire, this.live, this.queues, this.pausedQueues, this.rebonds, this.envoiSeul, this.starting, this.contextCache, this.turnFrom, this.hudTurns, this.watchdogs, this.turnGuards, this.receiving, this.notes, this.sentPrefs, this.replies, this.written, this.background, this.gestes, this.echoes]) m.delete(id);
    this.garde?.dire(id, null, null);
    if (this.opts.attachmentsDir) removeImages(this.opts.attachmentsDir, id);
    if (this.opts.opencodeDir) rmSync(join(this.opts.opencodeDir, `${id}.json`), { force: true });
    const daughters = this.store.listSessions().filter((s) => s.parentId === id);
    this.store.deleteSession(id);
    for (const d of daughters) this.emit("session", this.show(this.store.getSession(d.id)!));
    if (row?.kind === "chat") return { kept: await this.dropChatDir(row.cwd, live) };
    if (!row?.worktree) return { kept: null };
    // L'agent travaillait dans la copie : on attend qu'il soit éteint avant d'y toucher.
    if (live) await Promise.race([live.conn.done, new Promise((r) => setTimeout(r, 5000))]);
    const out = await removeWorktree(row.worktree).catch(() => "kept" as const);
    return { kept: out === "kept" ? row.worktree.dir : null };
  }

  /**
   * Le dossier d'une conversation supprimée : retiré s'il est vide ; s'il porte
   * des fichiers (ses pages), il reste sur le disque et l'on dit où.
   */
  private async dropChatDir(cwd: string, live: Live | undefined): Promise<string | null> {
    if (live) await Promise.race([live.conn.done, new Promise((r) => setTimeout(r, 5000))]);
    try {
      if (readdirSync(cwd).length) return cwd;
      rmdirSync(cwd);
    } catch {
      /* déjà parti */
    }
    return null;
  }

  /** Les pages et artefacts que les agents ont écrits, toutes sessions confondues, le plus récent d'abord. */
  pages(): { pages: PageEntry[]; partiel: boolean } {
    const { rows, partiel } = this.store.toolEvents();
    const sessions = this.store.listSessions();
    // Les artefacts d'Antigravity d'avant un vidage restent listés sous leur agent.
    const avant = sessions.flatMap((s) => anciennes(this.store, s.id, "antigravity").map((c) => ({ id: s.id, cwd: s.cwd, providerSessions: { antigravity: c } })));
    return { pages: listPages([...sessions, ...avant], rows, 200, this.opts.antigravityBrainDir), partiel };
  }

  /** Le dossier d'artefacts Antigravity d'une session, s'il existe sur le disque. `fichier` : celui qu'on cherche ; absent de la conversation courante, il se lit dans celle d'avant un vidage. */
  artifactDir(id: string, fichier?: string): string | null {
    if (this.opts.antigravityBrainDir === null) return null;
    const row = this.store.getSession(id);
    if (!row) return null;
    const root = this.opts.antigravityBrainDir ?? join(homedir(), ".gemini", "antigravity-cli", "brain");
    const dossiers = [antigravityArtifactDir(row, root), ...anciennes(this.store, id, "antigravity").map((c) => antigravityArtifactDir({ providerSessions: { antigravity: c } }, root))].filter((d): d is string => Boolean(d));
    return (fichier ? dossiers.find((d) => existsSync(join(d, fichier))) : undefined) ?? dossiers[0] ?? null;
  }

  // ── la copie isolée d'une session ─────────────────────────────────────

  private isolated(id: string, quiet = false): NonNullable<SessionRow["worktree"]> {
    const row = this.store.getSession(id);
    if (!row) throw new Error("session inconnue");
    if (!row.worktree) throw new Error("cette session ne travaille pas dans une copie isolée");
    if (!quiet && this.inTurn(row)) throw new Error("l'agent travaille encore : attends la fin du tour");
    return row.worktree;
  }

  /** Où en est la copie isolée ; `null` si la session n'en a pas. */
  async standing(id: string): Promise<Standing | null> {
    const row = this.store.getSession(id);
    return row?.worktree ? standing(row.worktree) : null;
  }

  /** Valide tout ce que l'agent a modifié dans la copie. */
  commit(id: string, message: string): Promise<string> {
    return commitAll(this.isolated(id), message);
  }

  /** Pousse la branche de la copie, et rend la page où ouvrir la demande de fusion. */
  publish(id: string): Promise<{ remote: string; url: string | null }> {
    return publish(this.isolated(id));
  }

  // ── les appareils abonnés aux notifications (le journal est le seul à les garder) ──

  devices(): { endpoint: string; p256dh: string; auth: string }[] {
    return this.store.listPush();
  }

  addDevice(sub: { endpoint: string; p256dh: string; auth: string }): void {
    this.store.savePush(sub);
  }

  dropDevice(endpoint: string): void {
    this.store.deletePush(endpoint);
  }

  /** Les détails d'un outil que l'historique n'a pas emportés : chacun se lit dans l'événement que l'écran désigne. */
  detailsOutil(id: string, ou: DetailsCoupes): { input?: unknown; output?: string; diff?: { path: string; oldText: string | null; newText: string } } {
    const lu: Record<string, unknown> = {};
    for (const k of ["input", "output", "diff"] as const) {
      const seq = ou[k];
      const p = seq ? (this.store.payloadAt(id, seq) as Record<string, unknown> | null) : null;
      if (p && p[k] !== undefined) lu[k] = p[k];
    }
    return lu;
  }

  /** L'historique à rejouer sur un écran, en lots condensés et déjà en JSON. */
  historiqueDepuis(id: string, lastSeq: number): string[] {
    const row = this.store.getSession(id);
    return row ? this.store.historiqueDepuis(id, lastSeq, row.provider) : [];
  }

  eventsSince(id: string, lastSeq: number): NormalizedEvent[] {
    const row = this.store.getSession(id);
    return row ? this.store.eventsSince(id, lastSeq, row.provider) : [];
  }

  eventsTail(id: string, tail: number): NormalizedEvent[] {
    const row = this.store.getSession(id);
    return row ? this.store.eventsTail(id, tail, row.provider) : [];
  }

  /** Arrête tous les agents ; tenue quand leurs processus sont terminés. */
  /** Note les agents Claude en route : après une relance, ils reviennent seuls dans l'app Claude. */
  private noteLive(): void {
    if (!this.opts.liveFile || this.stopped || this.liveFrozen) return;
    const ids = [...new Set([...this.live.keys(), ...this.toReopen])].filter((id) => this.store.getSession(id)?.provider === "claude");
    try {
      writeFileSync(this.opts.liveFile, JSON.stringify(ids), { mode: 0o600 });
    } catch (e) {
      console.error("agents en route non notés :", (e as Error).message);
    }
  }

  /** À l'arrêt du service : la liste ne bouge plus pendant que les agents se ferment. */
  garderActifs(): void {
    this.liveFrozen = true;
  }

  /** Rouvre, sans lancer de tour, les agents qui étaient en route avant la relance ; rend ceux qui le sont. */
  async relancerActifs(): Promise<string[]> {
    for (const s of this.store.listSessions()) if (!s.archived) this.nameAgy(s);
    let ids: unknown = [];
    try {
      if (this.opts.liveFile) ids = JSON.parse(readFileSync(this.opts.liveFile, "utf8"));
    } catch {
      /* jamais noté */
    }
    for (const id of Array.isArray(ids) ? ids : []) {
      const s = typeof id === "string" ? this.store.getSession(id) : null;
      // Ouvert dans un terminal en ce moment : jamais un deuxième Claude sur sa conversation. La marque
      // « venu d'un terminal » ne dit rien : HUD a pu le reprendre depuis.
      if (s && !s.archived && s.provider === "claude" && !this.outside.has(s.id)) this.toReopen.add(s.id);
    }
    const back: string[] = [];
    const todo = [...this.toReopen];
    const next = async (): Promise<void> => {
      for (let id = todo.shift(); id && !this.stopped && !this.liveFrozen; id = todo.shift()) {
        try {
          await this.connect(id);
          back.push(id);
        } catch (e) {
          console.error("agent non remis en route :", (e as Error).message);
        }
        this.toReopen.delete(id);
      }
    };
    // Plusieurs à la fois : une longue conversation met une demi-minute à se rouvrir, les autres ne l'attendent pas.
    await Promise.all([next(), next(), next()]);
    this.noteLive();
    return back;
  }

  /** Le nom de l'agent, posé sur sa conversation Antigravity (le côté Claude le reçoit à l'ouverture). */
  private nameAgy(row: SessionRow | null | undefined, sid?: string): void {
    if (!row || row.provider !== "antigravity" || !row.titleFixed || !row.title) return;
    const conversation = sid ?? row.providerSessionId;
    const db = this.opts.antigravitySummaries === undefined ? join(homedir(), ".gemini", "antigravity-cli", "conversation_summaries.db") : this.opts.antigravitySummaries;
    if (conversation && db) nameAntigravityConversation(db, conversation, row.title);
  }

  async shutdown(): Promise<void> {
    this.stopped = true;
    this.pose.arreter();
    this.paquet.arreter();
    for (const t of this.watchdogs.values()) clearTimeout(t);
    this.watchdogs.clear();
    for (const t of this.turnGuards.values()) clearTimeout(t);
    this.turnGuards.clear();
    const conns = [...this.live.values()].map((l) => l.conn);
    this.live.clear();
    for (const c of conns) c.close();
    await Promise.all(conns.map((c) => c.done));
    // Attendre aussi toute connexion encore en cours de démarrage : aucun processus orphelin après shutdown.
    if (this.connecting.size) {
      await Promise.allSettled([...this.connecting.values()]);
      const late = [...this.live.values()].map((l) => l.conn);
      this.live.clear();
      for (const c of late) c.close();
      await Promise.all(late.map((c) => c.done));
    }
  }
}
