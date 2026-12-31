// Le serveur : l'API, le fil WebSocket et l'écran, sur un seul port.
// Rien ne répond sans le jeton — ce service ouvre des agents qui écrivent et
// exécutent sur la machine : y accéder, c'est avoir la main sur elle.
import { spawn } from "node:child_process";
import { createHash, timingSafeEqual } from "node:crypto";
import { createReadStream, existsSync, readFileSync, statSync } from "node:fs";
import { homedir, hostname } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import fastifyStatic from "@fastify/static";
import fastifyWebsocket from "@fastify/websocket";
import Fastify, { type FastifyInstance, type FastifyRequest, type FastifyReply } from "fastify";
import type { WebSocket } from "ws";
import { Ailleurs } from "./ailleurs.ts";
import { monterAide } from "./aide-routes.ts";
import { monterCto } from "./cto-routes.ts";
import type { Sondes } from "./prerequis.ts";
import { Envoi } from "./envoi.ts";
import { claudeCli, providerCommand, type Config } from "./config.ts";
import { AccountProfileStore } from "./accountProfiles.ts";
import { estLogo, garderLogo, logoGarde } from "./apparence.ts";
import { AaKeyStore, BenchmarkStore, catalogueGo } from "./benchmarks.ts";
import { HostStore } from "./hosts.ts";
import { causeDe, monterRelais } from "./relais-distant.ts";
import { monterReseauPrive } from "./reseau-routes.ts";
import { ReseauPrive } from "./reseau-prive.ts";

import { listDirs, listFiles, listTree } from "./filelist.ts";
import { readExtras, togglePlugin } from "./extras.ts";
import { listAgentProfiles } from "./profiles.ts";
import { profilALaCreation, routesProfil } from "./profil.ts";
import { ecrisChoix, etatAvecFenetre, inventaireSauvegarde, ouvrirEnvoi, preparerSauvegarde } from "./sauvegarde.ts";
import { routesMentions } from "./mentions.ts";
import { createAgentWithHarnais, findHarnaisRoot, inspectAgentHarnais, isInsideRoots, readAgentMemory, readHarnaisDoc, readHarnaisVersion, readInstalledPlugins, runHarnaisTool, runHealthReport, runRepetitionsReport, updateAgentTools } from "./harnais.ts";
import { RemoteController, tunnelHostname } from "./remote.ts";
import { avecRedemarrages, mettreAJourAgent } from "./maj-agents.ts";
import { cibleEcart, EnvoisVerif, envoyerEcart, lancerVerification, lireMonitoring, resultatCourant } from "./verifications.ts";
import { declaredHosts, hostAllowed } from "./host-guard.ts";
import { cibleOuvrable, describe, locate, MAX_RAW, mimeOf, ecranPolicy, fenetreApercu, previewPolicy, Previews } from "./files.ts";
import { ARTIFACT_PREFIX, artifactSubpath } from "./pages.ts";
import { montrerSurDisque, trouverVsCode } from "./ouvrir.ts";
import { listProjects } from "./git.ts";
import { type Corbeille, corbeilleDuService } from "./corbeille.ts";
import { CLE_DOSSIERS, lireGarde, marquerAgents } from "./dossiers.ts";
import { monterDossiers } from "./dossiers-routes.ts";
import { routesDepot } from "./depot-routes.ts";
import { monterReglages } from "./reglages-routes.ts";
import { brancherConso } from "./conso-routes.ts";
import { checkSubscription, knownPushService, loadVapid, sendPush, worthTelling, type PushMessage, type SendDeps, type Vapid } from "./push.ts";
import { apnsJwt, checkDevice, http2Transport, loadApns, seal, type ApnsTransport } from "./apns.ts";
import { CONTOURNEMENT_ETEINT, type SessionManager } from "./sessions.ts";
import { routesTodo } from "./todo-routes.ts";
import { memeDossier } from "./dossier.ts";
import { routesAvis } from "./avis-routes.ts";
import { AntigravityUsageProbe, OpencodeUsageProbe, readAllUsage, UsageProbe } from "./usage.ts";
import { Accounts } from "./accounts.ts";
import { monterModeles } from "./modeles.ts";
import { findAntigravityDb, readAntigravityConversations, readAntigravityTranscript } from "./antigravityapp.ts";
import { findClaudeAppDir, mergeClaudeCliSessions, readClaudeApp, readClaudeCliSessions } from "./claudeapp.ts";
import { PAS_D_INFORMATION, relayTokenOk } from "./relay.ts";

// Lue au démarrage : c'est la version du service qui tourne, pas celle des fichiers posés depuis.
const VERSION = (JSON.parse(readFileSync(new URL("../../../package.json", import.meta.url), "utf8")) as { version: string }).version;
import { Connexions } from "./connexions.ts";
import { Terminals } from "./terminal.ts";
import { ChangerPoste, CompteAgent, SuiteCompte,
  AgentPrefs,
  SauvegardeChoixRequest,
  SauvegardePreparerRequest,
  PageShelf,
  ClientMessage,
  ContextPolicy,
  CreateAgentRequest,
  CreateSession,
  type HarnaisAgentStatus,
  HarnaisToolRunRequest,
  MajAgentRequest,
  BrancherGardesRequest,
  GesteOpencodeRequest,
  ImageInput,
  AnswerInput,
  ProviderId,
  type Usage,
  UpdateAgentToolsRequest,
  type NormalizedEvent,
  type ProviderInfo,
  type ServerMessage,
  type Section,
  type SessionSummary,
  type DetailsCoupes,
} from "../../../packages/protocol/src/index.ts";

const COOKIE = "cockpit_token";
const NAMES = { claude: "Claude", antigravity: "Antigravity", opencode: "OpenCode" } as const;

function same(a: string, b: string): boolean {
  const ha = createHash("sha256").update(a).digest();
  const hb = createHash("sha256").update(b).digest();
  return timingSafeEqual(ha, hb);
}

function cookie(req: FastifyRequest, name: string): string | null {
  const raw = req.headers.cookie;
  if (!raw) return null;
  for (const part of raw.split(";")) {
    const i = part.indexOf("=");
    if (i <= 0 || part.slice(0, i).trim() !== name) continue;
    try {
      return decodeURIComponent(part.slice(i + 1).trim());
    } catch {
      return null; // un témoin mal écrit n'en est pas un
    }
  }
  return null;
}

export function providers(): ProviderInfo[] {
  return (["claude", "antigravity", "opencode"] as const).map((id) => {
    const c = providerCommand(id);
    return { id, name: NAMES[id], available: c.ok, ...(c.ok ? {} : { reason: c.reason }) };
  });
}

/** L'hôte d'une origine ; `null` pour une origine illisible ou opaque (« null », celle d'une page isolée dans son cadre). */
function originHost(origin: string): string | null {
  try {
    return new URL(origin).host;
  } catch {
    return null;
  }
}

export type ServerDeps = {
  /** Ce qui regarde Python et Git sur le poste (essais). */
  sondes?: Sondes;
  config: Config;
  manager: SessionManager;
  providers?: () => ProviderInfo[];
  /** Pour les essais : la paire de clés, et par où partent les notifications. */
  push?: SendDeps & { vapid?: Vapid; apns?: ApnsTransport };
  /** Pour les essais : le relevé de consommation. */
  usage?: UsageProbe;
  /** Pour les essais : le relevé de consommation Antigravity. */
  antigravityUsage?: AntigravityUsageProbe;
  /** Pour les essais : le relevé de consommation d'OpenCode. */
  opencodeUsage?: OpencodeUsageProbe;
  /** Pour les essais : les comptes des agents. */
  accounts?: Accounts;
  /** Pour les essais : où lire l'app Claude. */
  claudeAppDir?: () => string | null;
  /** Pour les essais : où lire la base Antigravity. */
  antigravityDb?: () => string | null;
  /** Pour les essais : les terminaux de l'humain. */
  terminals?: Terminals;
  /** Pour les essais : le contrôleur d'accès distant. */
  remote?: RemoteController;
  /** Pour les essais : la Corbeille. */
  corbeille?: Corbeille;
  /** Pour les essais : le répertoire home pour les réglages Claude/Antigravity. */
  homeDir?: string;
  /** L'arrêt du service, demandé par son lanceur quand il n'a pas de canal vers lui. */
  onStop?: () => void;
  /** Pour les essais : les connexions des navigateurs. */
  connexions?: Connexions;
  /** Le réseau privé ; les essais en donnent un faux. */
  reseauPrive?: ReseauPrive;
};

export async function buildServer({ config, manager, providers: listProviders = providers, push = {}, usage, antigravityUsage, opencodeUsage, accounts, claudeAppDir = findClaudeAppDir, antigravityDb = findAntigravityDb, terminals = new Terminals(), remote, homeDir, onStop, connexions = new Connexions(join(config.dataDir, "connexions")), reseauPrive, sondes, corbeille = corbeilleDuService() }: ServerDeps): Promise<FastifyInstance> {
  const app = Fastify({ logger: false, bodyLimit: 1024 * 1024 });
  // Un message peut porter quatre images de cinq mégaoctets, écrites en texte : d'où la taille admise sur le fil.
  await app.register(fastifyWebsocket, { options: { maxPayload: 32 * 1024 * 1024 } });

  const bearerOf = (req: FastifyRequest): string | null => {
    const h = req.headers.authorization;
    return h && h.startsWith("Bearer ") ? h.slice(7) : null;
  };
  /** Le jeton maître dans l'en-tête : le lanceur, l'installation, un outil du poste. Jamais un témoin de page. */
  const maitre = (req: FastifyRequest): boolean => {
    const b = bearerOf(req);
    return b !== null && b.length > 0 && same(b, config.token);
  };
  const temoin = (req: FastifyRequest, valeur: string, maxAge: number): string => {
    const secure = req.protocol === "https" || req.headers["x-forwarded-proto"] === "https";
    return `${COOKIE}=${encodeURIComponent(valeur)}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${secure ? "; Secure" : ""}`;
  };
  /**
   * Qui parle : le jeton maître (en-tête), ou une connexion d'appareil (témoin, ou en-tête pour l'app de bureau
   * branchée sur un poste distant). `reposer` : le témoin à renvoyer — prolongé, ou un ancien témoin qui portait
   * encore le jeton maître, échangé dès sa première visite contre une connexion.
   */
  const acces = (req: FastifyRequest): { ok: boolean; reposer?: string } => {
    const b = bearerOf(req);
    if (b !== null) return { ok: b.length > 0 && (same(b, config.token) || connexions.verifier(b).ok) };
    const c = cookie(req, COOKIE);
    if (!c) return { ok: false };
    if (same(c, config.token)) {
      const n = connexions.ouvrir();
      return { ok: true, reposer: temoin(req, n.id, n.maxAge) };
    }
    const v = connexions.verifier(c);
    if (!v.ok) return { ok: false };
    return v.prolongee ? { ok: true, reposer: temoin(req, c, connexions.maxAge) } : { ok: true };
  };

  // Tout est fermé par défaut ; seules ces routes s'ouvrent sans le jeton. La décision porte sur la route que le
  // routeur a CHOISIE (son motif, après décodage du chemin), jamais sur l'adresse brute : « /%61pi/… » mène à
  // « /api/… » et doit être gardé pareil (audit du CTO, 21/12).
  const PUBLIC = new Set([
    "/api/login",
    "/api/health",
    "/preview/:token/*", // le jeton de l'adresse suffit, et ne vaut que pour son dossier
    "/fenetre/*", // un cadre vide autour d'une adresse d'aperçu : il ne lit rien, le jeton reste dans l'adresse
    "/*", // l'écran lui-même (fichiers construits) : il ne contient rien
    "/", // l'avis « écran pas construit »
  ]);
  // Le nom d'hôte d'abord, pour toutes les routes, publiques comprises : contre le rebinding DNS.
  const hotes = declaredHosts(config.allowedHosts, tunnelHostname(config.port, homeDir));
  app.addHook("onRequest", async (req, reply) => {
    if (!hostAllowed(req.headers.host, hotes)) {
      return reply.code(403).send({ error: `nom d'hôte refusé : ajoute-le à COCKPIT_ALLOWED_HOSTS s'il mène bien à ce poste` });
    }
    const route = req.routeOptions.url;
    if (route === undefined || PUBLIC.has(route)) return; // aucune route : la page « absent » ou l'écran
    // Le relais des agents : le jeton d'une session ne vaut que pour elle, et que pour le relais.
    if (route.startsWith("/api/relay/")) {
      const h = req.headers.authorization;
      const sid = req.headers["x-cockpit-session"];
      if (typeof sid !== "string" || !h?.startsWith("Bearer ") || !relayTokenOk(config.token, sid, h.slice(7)) || !manager.get(sid)) {
        return reply.code(401).send({ error: "jeton de relais manquant ou faux" });
      }
      return;
    }
    const a = acces(req);
    if (!a.ok) return reply.code(401).send({ error: "jeton manquant ou faux" });
    if (a.reposer) reply.header("set-cookie", a.reposer);
    // Une page d'un autre site ne doit pas pouvoir agir avec le témoin de connexion.
    const origin = req.headers.origin;
    if (origin && req.headers.host && originHost(origin) !== req.headers.host) {
      return reply.code(403).send({ error: "origine refusée" });
    }
  });

  app.get("/api/health", async () => ({ ok: true, name: "agent-cockpit", version: VERSION }));

  // Les sessions qu'un arrêt couperait, jugées par le service (une question mise de côté n'en est pas une).
  app.get("/api/service/repos", async (req, reply) => {
    if (!maitre(req)) return reply.code(403).send({ error: "réservé au lanceur" });
    return { actives: manager.nonAuRepos() };
  });

  // Arrêter le service : pour son lanceur, jeton dans l'en-tête seulement (jamais par le témoin d'une page).
  app.post("/api/service/stop", async (req, reply) => {
    if (!maitre(req)) return reply.code(403).send({ error: "arrêt réservé au lanceur" });
    if (!onStop) return reply.code(501).send({ error: "ce service ne s'arrête pas par ici" });
    // `siRepos` (l'installation) : le service juge lui-même, sans délai entre le contrôle et la fermeture aux
    // nouveaux tours ; une session au travail ou qui attend l'humain refuse l'arrêt (audit du CTO, 22/12).
    if ((req.body as { siRepos?: unknown } | null)?.siRepos === true) {
      const actives = manager.fermerSiRepos();
      if (actives.length) return reply.code(409).send({ error: "des sessions ne sont pas au repos", actives });
    }
    // `maj` (l'installation) : l'arrêt est voulu et HUD revient ; les écrans l'apprennent avant que leur fil se ferme.
    if ((req.body as { maj?: unknown } | null)?.maj === true) annoncerMaj();
    // La réponse part d'abord ; l'arrêt ferme ensuite les agents, puis le service.
    reply.raw.once("finish", () => setTimeout(onStop, 50));
    return { ok: true };
  });

  app.post("/api/login", async (req, reply) => {
    const token = (req.body as any)?.token;
    if (typeof token !== "string" || !same(token, config.token)) {
      await new Promise((r) => setTimeout(r, 400)); // ralentit un essai de jetons en série
      return reply.code(401).send({ error: "jeton faux" });
    }
    // Le témoin porte une connexion tirée pour cet appareil, jamais le jeton lui-même.
    const n = connexions.ouvrir();
    reply.header("set-cookie", temoin(req, n.id, n.maxAge));
    return { ok: true };
  });

  // Une connexion tient-elle encore ? (l'app de bureau garde la sienne d'un lancement à l'autre)
  app.get("/api/connexion", async (req) => {
    const v = bearerOf(req) ?? cookie(req, COOKIE);
    return { ok: true, reste: v && !same(v, config.token) ? connexions.reste(v) : null };
  });

  // Un fil ouvert vit de la connexion qui l'a ouvert : fermée ou expirée, il se ferme aussi. Il continuait sinon de
  // tout recevoir après une déconnexion (audit d'Archi, 28/12, M3). Le jeton maître (l'app du poste) n'expire pas.
  const fils = new Map<WebSocket, string>();
  /** Tous les écrans branchés, ceux d'ici comme ceux relayés vers un autre poste, quel que soit leur jeton. */
  const ecrans = new Set<WebSocket>();
  const suivreFil = (ws: WebSocket, req: FastifyRequest) => {
    ecrans.add(ws);
    ws.on("close", () => ecrans.delete(ws));
    const cle = bearerOf(req) ?? cookie(req, COOKIE);
    if (!cle || same(cle, config.token)) return;
    fils.set(ws, cle);
    ws.on("close", () => fils.delete(ws));
  };
  const fermerFilsFinis = () => {
    for (const [ws, cle] of fils) if (connexions.reste(cle) === null) ws.close(4401, "connexion fermée");
  };
  const ronde = setInterval(fermerFilsFinis, 60_000);
  ronde.unref();
  app.addHook("onClose", async () => clearInterval(ronde));

  app.post("/api/logout", async (req, reply) => {
    const c = cookie(req, COOKIE);
    const b = bearerOf(req);
    if (c) connexions.fermer(c);
    if (b && !same(b, config.token)) connexions.fermer(b);
    fermerFilsFinis();
    reply.header("set-cookie", `${COOKIE}=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0`);
    return { ok: true };
  });

  routesTodo(app, manager, config.roots, corbeille);
  routesAvis(app, manager);

  // Deux fils : l'état git d'un fil ne doit pas attendre le parcours de tout l'atelier.
  const atelier = new Ailleurs();
  const depots = new Ailleurs();
  app.addHook("onClose", async () => void (await Promise.all([atelier.fermer(), depots.fermer()])));

  routesDepot(app, manager, depots, corbeille);

  const contextPolicyState = () => {
    const policy = manager.contextPolicy();
    const projects = listProjects(config.roots);
    return { policy, agents: listAgentProfiles(policy, projects) };
  };

  app.get("/api/bootstrap", async () => ({
    providers: listProviders(),
    projects: listProjects(config.roots),
    sessions: manager.list(),
    sections: manager.sections(),
    contextPolicy: contextPolicyState(),
    agentPrefs: manager.agentPrefs(),
    /** Le nom de la machine où tournent les agents : l'écran le montre dans « Environnement ». */
    machine: hostname(),
  }));

  monterModeles(app, manager.modeles);

  app.get("/api/agent-prefs", async () => manager.agentPrefs());

  app.put("/api/agent-prefs", async (req, reply) => {
    const parsed = AgentPrefs.safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: "préférences d'agents invalides" });
    return manager.setAgentPrefs(parsed.data);
  });

  // Le logo choisi : la page le garde ici pour que la fenêtre, la barre des tâches et les raccourcis le suivent.
  app.get("/api/apparence", async () => ({ logo: logoGarde(config.dataDir) }));

  app.put("/api/apparence", async (req, reply) => {
    const { logo, choisi } = (req.body ?? {}) as { logo?: unknown; choisi?: unknown };
    if (!estLogo(logo)) return reply.code(400).send({ error: "logo inconnu" });
    // Une page d'avant le 29/12, encore ouverte, envoie son ancien défaut sans dire que c'est un choix : on ne le garde pas.
    if (logo === "large" && choisi !== true) return { logo: logoGarde(config.dataDir) };
    garderLogo(config.dataDir, logo);
    return { logo };
  });

  monterReglages(app, manager.base(), () => listProjects(config.roots), (id) => manager.get(id)?.outside === true, (id) => manager.reglagesEnRetard(id), { permis: () => manager.agentPrefs().allowBypassMode, refus: CONTOURNEMENT_ETEINT });

  app.get("/api/context-policy", async () => contextPolicyState());

  app.put("/api/context-policy", async (req, reply) => {
    const parsed = ContextPolicy.safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: "politique de contexte invalide" });
    manager.setContextPolicy(parsed.data);
    return contextPolicyState();
  });

  /** Ce qui est un agent : décidé ici, pour tous les écrans. */
  const marques = (agents: HarnaisAgentStatus[]) =>
    marquerAgents(agents, manager.list().filter((s) => s.kind !== "chat").map((s) => s.worktree?.origin ?? s.cwd), lireGarde(manager.lireReglage(CLE_DOSSIERS)));

  app.get("/api/harnais", async () => {
    const h = await atelier.lire("harnais", config.roots, manager.compteClaude());
    return { ...h, agents: marques(avecRedemarrages(manager.avecGardes(h.agents), manager.versionsChargees(), h.version)), opencode: manager.gardesOpencode() };
  });

  app.get<{ Querystring: { cwd?: string } }>("/api/harnais/agent", async (req, reply) => {
    const cwd = req.query.cwd?.trim();
    if (!cwd) return reply.code(400).send({ error: "dossier manquant" });
    if (!isInsideRoots(cwd, config.roots)) return reply.code(403).send({ error: "ce dossier est hors des dossiers autorisés de HUD" });
    // La version seule, pas la vue d'ensemble : l'écran relit cette fiche au fil du travail, et 300 ms de parcours de
    // dossiers par lecture figeaient le service (mesuré le 28/12 : jusqu'à 30 s).
    const compte = manager.compteClaude();
    const harnais = findHarnaisRoot(config.roots, undefined, compte);
    const latest = harnais ? readHarnaisVersion(harnais) : null;
    return marques(manager.avecGardes([inspectAgentHarnais(cwd, basename(cwd), latest, readInstalledPlugins(compte))]))[0];
  });

  app.get<{ Querystring: { cwd?: string; days?: string } }>("/api/harnais/repetitions", async (req) => {
    const days = req.query.days ? Number(req.query.days) : 30;
    return runRepetitionsReport(config.roots, {
      cwd: req.query.cwd?.trim() || undefined,
      days: Number.isFinite(days) ? days : 30,
    });
  });

  // Santé du parc : toujours un 200 avec un `etat` explicite (ok, absent, ancien, erreur),
  // comme le veilleur — l'écran dit pourquoi il n'y a pas de mesure.
  app.get("/api/harnais/sante", async () => runHealthReport(config.roots));
  // Sauvegarde de l'atelier, lot 1 : l'inventaire à blanc (lecture seule).
  app.get("/api/harnais/sauvegarde", async (req) => inventaireSauvegarde(config.roots, config.dataDir, (req.query as { frais?: string }).frais === "1"));
  // Lot 2 : les agents cochés (rien par défaut) et la préparation dans le dépôt local, à blanc ou écrite.
  // AUCUNE route n'envoie (avis d'Archi, garde d.1) : les agents joignent ce service. `ouvrir` n'ouvre qu'une
  // fenêtre, sans rien lui dire ; rien n'en part sans un code que l'humain tape sur GitHub.
  app.post("/api/sauvegarde/ouvrir", async (_req, reply) => {
    const r = await ouvrirEnvoi(config.dataDir);
    return r.ok ? r : reply.code(501).send(r);
  });
  app.get("/api/sauvegarde/etat", async () => etatAvecFenetre(config.dataDir));
  app.put("/api/sauvegarde/choix", async (req, reply) => {
    const parsed = SauvegardeChoixRequest.safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: "choix d'agents invalide" });
    try {
      ecrisChoix(config.dataDir, parsed.data.choix);
    } catch (e) {
      return reply.code(400).send({ error: (e as Error).message });
    }
    return etatAvecFenetre(config.dataDir);
  });
  app.post("/api/sauvegarde/preparer", async (req, reply) => {
    const parsed = SauvegardePreparerRequest.safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: "demande de préparation invalide" });
    return preparerSauvegarde(config.roots, config.dataDir, parsed.data.go);
  });
  routesMentions(app, homeDir);

  // Monitoring du harnais : lire ne lance rien ; « lancer » ne vaut que pour la liste FERMÉE du paquet ; un écart
  // ne part vers un agent que sur le clic de l'humain, une fois par résultat (décision de l'humain, 22/12).
  const envoisVerif = new EnvoisVerif(join(config.dataDir, "verifications-envois.json"));
  app.get("/api/harnais/verifications", async () => lireMonitoring(config.roots, { envois: envoisVerif, sessions: manager.list() }));
  app.post<{ Params: { nom: string } }>("/api/harnais/verifications/:nom/lancer", async (req, reply) => {
    const r = await lancerVerification(config.roots, req.params.nom);
    if (!r.ok) return reply.code(r.code).send({ error: r.error });
    return r;
  });
  app.post<{ Params: { nom: string; i: string }; Body: { quand?: unknown } }>("/api/harnais/verifications/:nom/ecarts/:i/envoyer", async (req, reply) => {
    const i = Number(req.params.i);
    const quand = req.body?.quand;
    if (!Number.isInteger(i) || i < 0 || typeof quand !== "string") return reply.code(400).send({ error: "écart ou résultat manquant" });
    // Le résultat est relu sur disque, jamais pris de l'écran.
    const r = await resultatCourant(config.roots, req.params.nom);
    if (!r) return reply.code(404).send({ error: "aucun résultat pour cette vérification" });
    const e = r.ecarts[i];
    if (!e) return reply.code(400).send({ error: "écart inconnu" });
    const res = await envoyerEcart({ envois: envoisVerif, prompt: (id, text) => manager.prompt(id, text) }, r, i, quand, cibleEcart(e, manager.list()));
    if (!res.ok) return reply.code(res.code).send({ error: res.error });
    return res;
  });

  app.get<{ Querystring: { period?: string; provider?: string } }>("/api/harnais/token-stats", async (req) => {
    const p = req.query.period;
    const period = p === "1h" || p === "24h" || p === "7d" || p === "30d" ? p : "24h";
    const prov = ProviderId.safeParse(req.query.provider);
    return manager.tokenStats(period, prov.success ? prov.data : "all");
  });

  app.get<{ Querystring: { path?: string } }>("/api/harnais/doc", async (req, reply) => {
    const p = req.query.path?.trim();
    if (!p) return reply.code(400).send({ ok: false, error: "chemin manquant" });
    const res = readHarnaisDoc(config.roots, p);
    if (!res.ok) return reply.code(403).send(res);
    return res;
  });

  app.get<{ Querystring: { cwd?: string } }>("/api/harnais/agent-memory", async (req, reply) => {
    const cwd = req.query.cwd?.trim();
    if (!cwd) return reply.code(400).send({ ok: false, error: "dossier manquant" });
    const res = readAgentMemory(config.roots, cwd);
    if (!res.ok) return reply.code(400).send(res);
    return res;
  });

  app.post("/api/harnais/agents", async (req, reply) => {
    const parsed = CreateAgentRequest.safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: "paramètres d'agent invalides" });
    const compte = manager.compteClaude();
    const result = await createAgentWithHarnais(config.roots, parsed.data, compte);
    if (!result.ok) return reply.code(400).send(result);
    const profilManque = await profilALaCreation(manager, config.roots, parsed.data, result, compte);
    // Paquet absent : l'écran a déjà dit que l'agent naît sans garde. Présent mais en échec : ça se dit ici.
    const gardesManquent = result.dryRun ? null : result.harnaisRaison ? `Le harnais n'a pas pu être posé : ${result.harnaisRaison}` : result.harnaisApplied ? await manager.inscrireHarnais(result.createdAgents) : null;
    return { ...result, profilManque, gardesManquent: gardesManquent && `${gardesManquent.replace(/\.$/, "")}. Pour les brancher : la page de l'agent, « Brancher les gardes ».` };
  });

  // Sur le clic de l'humain, pour un dossier que HUD montre déjà.
  app.post("/api/harnais/agent/gardes", async (req, reply) => {
    const parsed = BrancherGardesRequest.safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: "demande de branchement invalide" });
    const cwd = resolve(parsed.data.cwd);
    if (!listProjects(config.roots).some((p) => resolve(p.path) === cwd)) return reply.code(403).send({ error: "ce dossier n'est pas un agent de HUD" });
    return manager.brancherGardes(cwd);
  });

  // Sur le clic de l'humain : la pose vaut pour tous les agents OpenCode du poste.
  app.post("/api/harnais/opencode", async (req, reply) => {
    const parsed = GesteOpencodeRequest.safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: "geste inconnu" });
    return manager.gesteOpencode(parsed.data.geste);
  });

  routesProfil(app, config.roots, manager);

  monterDossiers(app, {
    roots: config.roots,
    donnees: config.dataDir,
    maison: homeDir ?? homedir(),
    manager,
    corbeille,
    lacher: async (ids) => {
      for (const id of ids) previews.revoke(id);
      await Promise.all(ids.map((id) => terminals.closeAll(id)));
    },
    dire: () => broadcast({ type: "sessions", sessions: manager.list() }),
  });

  app.post("/api/harnais/run", async (req, reply) => {
    const parsed = HarnaisToolRunRequest.safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: "paramètres d'outil invalides" });
    const result = await runHarnaisTool(config.roots, parsed.data);
    if (!result.ok) return reply.code(400).send(result);
    return result;
  });

  app.put("/api/harnais/agent/tools", async (req, reply) => {
    const parsed = UpdateAgentToolsRequest.safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: "paramètres d'outils invalides" });
    const result = updateAgentTools(config.roots, parsed.data);
    if (!result.ok) return reply.code(400).send(result);
    return result;
  });

  // Sur le clic de l'humain : la version montrée, pour un dossier que HUD montre déjà. Rien ne redémarre.
  app.post("/api/harnais/agent/maj", async (req, reply) => {
    const parsed = MajAgentRequest.safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: "demande de mise à jour invalide" });
    const cwd = resolve(parsed.data.cwd);
    if (!listProjects(config.roots).some((p) => resolve(p.path) === cwd)) return reply.code(403).send({ error: "ce dossier n'est pas un agent de HUD" });
    return mettreAJourAgent(config.roots, { ...parsed.data, cwd }, async () => {
      const c = providerCommand("claude");
      return c.ok ? ((await claudeCli(c.cmd))?.command ?? null) : null;
    });
  });

  app.get("/api/sessions", async () => manager.list());

  app.post<{ Params: { id: string } }>("/api/sessions/:id/redemarrer", async (req, reply) => {
    try {
      return await manager.redemarrer(req.params.id);
    } catch (e) {
      return reply.code(400).send({ error: (e as Error).message });
    }
  });

  app.post("/api/sessions/resume-quota", async (req, reply) => {
    const body = (req.body ?? {}) as { ids?: unknown };
    const ids = Array.isArray(body.ids) ? body.ids.filter((x): x is string => typeof x === "string") : undefined;
    try {
      return await manager.resumeQuotaStopped(ids);
    } catch (e) {
      return reply.code(400).send({ error: (e as Error).message });
    }
  });

  app.post("/api/sessions", async (req, reply) => {
    const parsed = CreateSession.safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: "demande mal formée" });
    try {
      return await manager.create(parsed.data);
    } catch (e) {
      return reply.code(400).send({ error: (e as Error).message });
    }
  });

  // Renommer une session, la ranger (section, session mère, archives) ou l'en ressortir.
  app.patch("/api/sessions/:id", async (req, reply) => {
    const id = (req.params as any).id as string;
    const body = (req.body ?? {}) as { title?: unknown; archived?: unknown; pinned?: unknown; sectionId?: unknown; parentId?: unknown };
    const idOrNull = (v: unknown) => (v === null || typeof v === "string" ? (v as string | null) : undefined);
    try {
      if (typeof body.title === "string") manager.rename(id, body.title);
      if (typeof body.pinned === "boolean") manager.pin(id, body.pinned);
      if ((body as { read?: unknown }).read === true) manager.read(id);
      const sectionId = idOrNull(body.sectionId);
      const parentId = idOrNull(body.parentId);
      if (sectionId !== undefined || parentId !== undefined) manager.place(id, { ...(sectionId !== undefined ? { sectionId } : {}), ...(parentId !== undefined ? { parentId } : {}) });
      if (typeof body.archived === "boolean") manager.archive(id, body.archived);
      const s = manager.get(id);
      if (!s) throw new Error("session inconnue");
      if (body.archived === true) previews.revoke(id);
      return s;
    } catch (e) {
      return reply.code(400).send({ error: (e as Error).message });
    }
  });

  // Le compte Claude d'un seul agent ; `null` : il suit le compte choisi.
  app.post("/api/sessions/:id/compte", async (req, reply) => {
    const lu = CompteAgent.safeParse(req.body);
    if (!lu.success) return reply.code(400).send({ error: "compte requis" });
    const p = lu.data.compte === null ? null : profileStore.get(lu.data.compte);
    if (lu.data.compte !== null && p?.provider !== "claude") return reply.code(404).send({ error: "compte Claude inconnu" });
    try {
      return manager.choisirCompte((req.params as { id: string }).id, p ? (p.configDir ?? "") : null);
    } catch (e) {
      return reply.code(400).send({ error: (e as Error).message });
    }
  });

  // Bascule d'agent (Claude ↔ Antigravity) en gardant la même session et le fil.
  app.post("/api/sessions/:id/provider", async (req, reply) => {
    const id = (req.params as any).id as string;
    const body = req.body as { provider?: unknown; force?: unknown } | null;
    const p = ProviderId.safeParse(body?.provider);
    if (!p.success) return reply.code(400).send({ error: `agent inconnu : ${ProviderId.options.join(" ou ")}` });
    try {
      return await manager.switchProvider(id, p.data, body?.force === true);
    } catch (e) {
      return reply.code(400).send({ error: (e as Error).message });
    }
  });

  // Analyse détaillée (Claude) ou synthèse (Antigravity) de la fenêtre de contexte + compaction `/compact`.
  app.get("/api/sessions/:id/context", async (req, reply) => {
    const id = (req.params as any).id as string;
    const fresh = (req.query as { fresh?: string } | undefined)?.fresh === "1";
    try {
      return await manager.analyzeContext(id, fresh);
    } catch (e) {
      return reply.code(400).send({ error: (e as Error).message });
    }
  });

  // Vider la conversation : la même fiche, une session neuve du moteur. Le fil garde tout.
  app.post("/api/sessions/:id/vider", async (req, reply) => {
    const id = (req.params as any).id as string;
    try {
      return await manager.vider(id);
    } catch (e) {
      return reply.code(400).send({ error: (e as Error).message });
    }
  });

  app.post("/api/sessions/:id/compact", async (req, reply) => {
    const id = (req.params as any).id as string;
    try {
      await manager.compact(id);
      return { ok: true };
    } catch (e) {
      return reply.code(400).send({ error: (e as Error).message });
    }
  });

  // Multi-comptes (profils Claude / Antigravity) : une sonde dédiée par profil pour éviter tout mélange de cache/session.
  const profileStore = new AccountProfileStore(config.dataDir);
  const claudeProbes = new Map<string, UsageProbe>();
  const agyProbes = new Map<string, AntigravityUsageProbe>();
  const claudeProbeFor = (profileId: string): UsageProbe => {
    if (usage && profileId === "claude-default") return usage;
    let p = claudeProbes.get(profileId);
    if (!p) {
      const dir = profileId === "claude-default" ? join(config.dataDir, "usage") : join(config.dataDir, "usage", profileId);
      p = new UsageProbe({ command: () => providerCommand("claude", profileStore.envFor("claude", profileId)), dir, vivant: () => manager.quotaVivant("claude", profileStore.get(profileId)?.configDir ?? "") });
      claudeProbes.set(profileId, p);
    }
    return p;
  };
  const agyProbeFor = (profileId: string): AntigravityUsageProbe | null => {
    if (antigravityUsage && profileId === "antigravity-default") return antigravityUsage;
    if (usage && !antigravityUsage && profileId === "antigravity-default") return null;
    let p = agyProbes.get(profileId);
    if (!p) {
      p = new AntigravityUsageProbe({ command: () => providerCommand("antigravity", profileStore.envFor("antigravity", profileId)) });
      agyProbes.set(profileId, p);
    }
    return p;
  };

  // OpenCode n'a qu'un compte à la fois : une seule sonde. Un essai qui donne la sonde de Claude n'en lance pas d'autre.
  const ocProbe = opencodeUsage ?? (usage ? null : new OpencodeUsageProbe({ command: () => providerCommand("opencode") }));

  /** Le compte Claude qui a ce dossier (« » : celui de la machine) ; `null` si aucun n'est connu là. */
  const compteDuDossier = (dir: string): string | null => {
    const principal = join(homedir(), ".claude");
    return profileStore.state().profiles.find((p) => p.provider === "claude" && memeDossier(p.configDir || principal, dir || principal))?.id ?? null;
  };

  /** Un relevé se range sous son compte, puis va aux écrans : celui du compte actif d'un côté, les autres à part. */
  const rangerUsage = (accountId: string, provider: ProviderId, lu: Usage): Usage => {
    const u: Usage = { ...lu, provider, accountId };
    // Retiré pendant son relevé : ses chiffres ne reviennent pas.
    if (!profileStore.get(accountId)) return u;
    profileStore.setCachedUsage(accountId, u);
    const dit = conso.releve(accountId, u);
    // L'actif se lit maintenant, pas au départ du relevé : il a pu changer entre les deux.
    broadcast({ type: profileStore.activeProfile(provider).id === accountId ? "usage" : "usage_compte", provider, usage: dit });
    return dit;
  };

  // La consommation des forfaits : « fresh » refait le relevé.
  app.get("/api/usage", async (req) => {
    const q = (req.query ?? {}) as { fresh?: string; session?: string };
    // Un agent dépense sur le compte où il tourne, dans HUD ou ailleurs, pas sur celui que HUD a d'actif.
    const dir = q.session ? manager.compteReel(q.session) : null;
    const cId = (dir !== null ? compteDuDossier(dir) : null) ?? profileStore.activeProfile("claude").id;
    const aId = profileStore.activeProfile("antigravity").id;
    const comptes: Record<ProviderId, string> = { claude: cId, antigravity: aId, opencode: profileStore.activeProfile("opencode").id };
    // Chacun va aux écrans dès qu'il est lu : un service lent ne retient pas les autres.
    return readAllUsage(claudeProbeFor(cId), agyProbeFor(aId), ocProbe, q.fresh === "1", (provider, u) => rangerUsage(comptes[provider], provider, u));
  });

  // Le relais : ce qu'un agent demande au cockpit par ses outils « cockpit ».
  const caller = (req: FastifyRequest) => req.headers["x-cockpit-session"] as string;
  app.get("/api/relay/sessions", async (req) => ({
    // L'agent de chacune : une famille peut mêler Claude et Antigravity.
    toi: (({ id, title, cwd, status, provider }) => ({ id, title, agent: provider, cwd, status }))(manager.get(caller(req))!),
    sessions: manager.family(caller(req)).map((s) => ({ id: s.id, title: s.title, agent: s.provider, relation: s.relation, cwd: s.cwd, status: s.status, archived: s.archived })),
  }));
  app.post("/api/relay/start", async (req, reply) => {
    const b = (req.body ?? {}) as { title?: unknown; prompt?: unknown; cwd?: unknown; agent?: unknown };
    if (typeof b.title !== "string" || typeof b.prompt !== "string" || (b.cwd !== undefined && typeof b.cwd !== "string")) return reply.code(400).send({ error: "il faut un nom (title) et un premier message (prompt)" });
    const agent = b.agent === undefined ? undefined : ProviderId.safeParse(b.agent);
    if (agent && !agent.success) return reply.code(400).send({ error: `agent inconnu : ${ProviderId.options.join(" ou ")}` });
    try {
      const s = await manager.spawn(caller(req), { title: b.title.slice(0, 120), prompt: b.prompt, ...(b.cwd ? { cwd: b.cwd } : {}), ...(agent?.success ? { provider: agent.data } : {}) });
      return { id: s.id, title: s.title };
    } catch (e) {
      return reply.code(400).send({ error: (e as Error).message });
    }
  });
  app.post("/api/relay/show", async (req, reply) => {
    const b = (req.body ?? {}) as { path?: unknown; title?: unknown };
    if (typeof b.path !== "string" || !b.path.trim()) return reply.code(400).send({ error: "il faut le chemin du fichier à montrer (path)" });
    try {
      return manager.showArtifact(caller(req), b.path, typeof b.title === "string" ? b.title : undefined);
    } catch (e) {
      return reply.code(400).send({ error: (e as Error).message });
    }
  });
  app.post("/api/relay/send", async (req, reply) => {
    const b = (req.body ?? {}) as { to?: unknown; message?: unknown; information?: unknown };
    if (typeof b.to !== "string" || typeof b.message !== "string") return reply.code(400).send({ error: "il faut un destinataire (to) et un message" });
    if (b.information === true) return reply.code(400).send({ error: PAS_D_INFORMATION });
    try {
      return await manager.tell(caller(req), b.to, b.message.slice(0, 200_000));
    } catch (e) {
      return reply.code(400).send({ error: (e as Error).message });
    }
  });

  // Les sections de la liste.
  app.get("/api/sections", async () => ({ sections: manager.sections() }));
  app.post("/api/sections", async (req, reply) => {
    const name = (req.body as { name?: unknown } | undefined)?.name;
    if (typeof name !== "string") return reply.code(400).send({ error: "il faut un nom" });
    try {
      return manager.createSection(name);
    } catch (e) {
      return reply.code(400).send({ error: (e as Error).message });
    }
  });
  app.patch("/api/sections/:id", async (req, reply) => {
    const b = (req.body ?? {}) as { name?: unknown; position?: unknown; collapsed?: unknown };
    try {
      return manager.updateSection((req.params as { id: string }).id, {
        ...(typeof b.name === "string" ? { name: b.name } : {}),
        ...(typeof b.position === "number" && Number.isFinite(b.position) ? { position: b.position } : {}),
        ...(typeof b.collapsed === "boolean" ? { collapsed: b.collapsed } : {}),
      });
    } catch (e) {
      return reply.code(400).send({ error: (e as Error).message });
    }
  });
  app.delete("/api/sections/:id", async (req) => {
    manager.deleteSection((req.params as { id: string }).id);
    return { ok: true };
  });

  // Reprendre le rangement de l'app Claude (+ sessions CLI tmux/cmux sur demande ou si l'app est absente).
  app.post("/api/import/claude-app", async (req, reply) => {
    const body = (req.body as { look?: unknown; includeCli?: unknown } | undefined) ?? {};
    const dir = claudeAppDir();
    let base: ReturnType<typeof readClaudeApp> = { groups: [], sessions: [] };
    if (dir) {
      try {
        base = readClaudeApp(dir);
      } catch (e) {
        return reply.code(500).send({ error: "le rangement de l'app Claude ne se lit pas : " + (e as Error).message });
      }
    }
    const wantCli = body.includeCli === true || base.sessions.length === 0;
    const cli = wantCli
      ? readClaudeCliSessions().filter((s) => {
          try {
            manager.checkCwd(s.cwd);
            return true;
          } catch {
            return false;
          }
        })
      : [];
    const { layout, addedCli } = mergeClaudeCliSessions(base, cli);
    if (!dir && layout.sessions.length === 0) {
      return reply.code(404).send({ error: "aucune session Claude (app ou CLI/tmux) trouvée sur la machine du service" });
    }
    if (body.look === true) {
      const keep = layout.sessions.filter((s) => !s.archived);
      return {
        sections: layout.groups.map((g) => g.name),
        sessions: keep.length,
        linked: keep.filter((s) => s.parentOrigin).length,
        nouvelles: manager.absentesDeHud(keep),
        ...(addedCli > 0 ? { cliSessions: addedCli } : {}),
      };
    }
    return manager.importClaudeApp(layout);
  });

  // Lister et importer les conversations Antigravity locales (App + CLI) dans les dossiers autorisés.
  app.get("/api/import/antigravity", async () => {
    const db = antigravityDb();
    if (!db) return { available: false, conversations: [] };
    const allowed = readAntigravityConversations(db).filter((c) => {
      try {
        manager.checkCwd(c.cwd);
        return true;
      } catch {
        return false;
      }
    });
    const state = manager.antigravityImportState(allowed);
    const list = allowed.map((c) => ({
      ...c,
      ...(state.get(c.id) ?? { imported: false, linkedTo: null, matches: [] }),
    }));
    return { available: true, conversations: list };
  });

  app.post("/api/import/antigravity", async (req, reply) => {
    const db = antigravityDb();
    if (!db) return reply.code(404).send({ error: "aucune base de conversations Antigravity trouvée sur cette machine" });
    const body = (req.body as { ids?: unknown; mergeInto?: unknown } | null) ?? {};
    const wanted = body.ids;
    const filter = Array.isArray(wanted) ? new Set(wanted.filter((x): x is string => typeof x === "string")) : null;
    const mergeMap: Record<string, string> = {};
    if (body.mergeInto && typeof body.mergeInto === "object" && !Array.isArray(body.mergeInto)) {
      for (const [k, v] of Object.entries(body.mergeInto as Record<string, unknown>)) {
        if (typeof v === "string" && v.trim()) mergeMap[k] = v.trim();
      }
    }
    const all = readAntigravityConversations(db).filter((c) => {
      if (filter && !filter.has(c.id)) return false;
      try {
        manager.checkCwd(c.cwd);
        return true;
      } catch {
        return false;
      }
    });
    const payload = all.map((c) => ({ ...c, mergeInto: mergeMap[c.id], messages: readAntigravityTranscript(db, c.id) }));
    return manager.importAntigravity(payload);
  });

  // Les comptes des agents : leur état, et la connexion depuis l'écran.
  const acc =
    accounts ??
    new Accounts({
      claude: () => providerCommand("claude", profileStore.envFor("claude")),
      antigravity: () => providerCommand("antigravity", profileStore.envFor("antigravity")),
      opencode: () => providerCommand("opencode"),
      dir: join(config.dataDir, "comptes"),
    });
  app.addHook("onClose", async () => acc.close());
  // Chaque compte ajouté se connecte et se lit pour lui-même, sans devenir le compte actif.
  const profileAccs = new Map<string, Accounts>();
  const accFor = (pid: string): Accounts => {
    let a = profileAccs.get(pid);
    if (!a) {
      a = new Accounts({
        claude: () => providerCommand("claude", profileStore.envFor("claude", pid)),
        antigravity: () => providerCommand("antigravity", profileStore.envFor("antigravity", pid)),
        opencode: () => providerCommand("opencode"),
        dir: join(config.dataDir, "comptes", pid),
      });
      profileAccs.set(pid, a);
    }
    return a;
  };
  app.addHook("onClose", async () => {
    await Promise.all([...profileAccs.values()].map((a) => a.close()));
  });
  const who = (req: FastifyRequest): ProviderId | null => {
    const p = ProviderId.safeParse((req.params as { provider?: unknown }).provider);
    return p.success ? p.data : null;
  };
  // La conversation d'aide : hors des sessions de HUD, sans outil (aide.ts).
  monterCto(app, manager, config.roots, sondes);
  monterAide(app, { poste: { lire: () => manager.lirePoste(sondes), installer: () => manager.installerPaquet(sondes) }, dataDir: config.dataDir, roots: config.roots, version: VERSION, sessions: () => manager.list(), comptes: () => acc.connus(), command: () => providerCommand("claude", profileStore.envFor("claude")) });
  app.get("/api/accounts", async (req) => ({ accounts: await acc.list((req.query as { fresh?: string } | undefined)?.fresh === "1") }));

  // Multi-comptes (profils Claude / Antigravity) + relevé de consommation par compte (fonctionne aussi en Remote Control).
  app.get("/api/account-profiles", async () => ({
    ...profileStore.state(),
    usages: conso.tous(),
  }));
  app.post("/api/account-profiles", async (req, reply) => {
    const b = (req.body ?? {}) as { provider?: unknown; label?: unknown; agyAccount?: unknown; activate?: unknown };
    const p = ProviderId.safeParse(b.provider);
    if (!p.success || typeof b.label !== "string") return reply.code(400).send({ error: "fournisseur et nom du compte requis" });
    if (p.data === "opencode") return reply.code(400).send({ error: "OpenCode garde ses comptes lui-même : un seul se connecte ici" });
    // Mesuré le 28/12/2026 : `AGY_ACCOUNT` choisit un compte de plug-in, pas le compte Google. Un « deuxième compte »
    // répondait comme le principal, et le connecter aurait touché le principal.
    if (p.data === "antigravity") return reply.code(400).send({ error: "Antigravity ne garde qu'un compte à la fois : déconnecte-le pour en changer" });
    try {
      const created = profileStore.add({
        provider: p.data,
        label: b.label,
        ...(typeof b.agyAccount === "string" ? { agyAccount: b.agyAccount } : {}),
      });
      // Ajouter n'est pas basculer : le compte reste inactif tant qu'on ne clique pas « Basculer ».
      if (b.activate === true) profileStore.activate(created.id);
      return { profile: created, ...profileStore.state(), usages: conso.tous() };
    } catch (e) {
      return reply.code(400).send({ error: (e as Error).message });
    }
  });
  // L'état de connexion d'un compte précis, actif ou non, et sa connexion depuis l'écran.
  const profileOf = (req: FastifyRequest) => profileStore.get((req.params as { pid: string }).pid);
  app.get("/api/account-profiles/:pid/account", async (req, reply) => {
    const prof = profileOf(req);
    if (!prof) return reply.code(404).send({ error: "compte inconnu" });
    const fresh = (req.query as { fresh?: string } | undefined)?.fresh === "1";
    const etat = await accFor(prof.id).one(prof.provider, fresh);
    if (etat.connected && etat.email) profileStore.nommer(prof.id, etat.email);
    return etat;
  });
  // Se déconnecter d'un compte précis, actif ou non. Un compte ajouté part de la liste avec sa connexion ; s'il servait,
  // le principal reprend.
  app.post("/api/account-profiles/:pid/logout", async (req, reply) => {
    const prof = profileOf(req);
    if (!prof) return reply.code(404).send({ error: "compte inconnu" });
    try {
      const etat = await accFor(prof.id).logout(prof.provider);
      if (!prof.id.endsWith("-default") && etat.connected === false) {
        profileStore.remove(prof.id);
        await profileAccs.get(prof.id)?.close();
        profileAccs.delete(prof.id);
      }
      return etat;
    } catch (e) {
      return reply.code(502).send({ error: (e as Error).message });
    }
  });
  app.post("/api/account-profiles/:pid/login", async (req, reply) => {
    const prof = profileOf(req);
    if (!prof) return reply.code(404).send({ error: "compte inconnu" });
    return accFor(prof.id).login(prof.provider);
  });
  app.post("/api/account-profiles/:pid/code", async (req, reply) => {
    const prof = profileOf(req);
    const code = (req.body as { code?: unknown } | undefined)?.code;
    if (!prof || typeof code !== "string") return reply.code(400).send({ error: "demande mal formée" });
    try {
      return accFor(prof.id).code(prof.provider, code);
    } catch (e) {
      return reply.code(400).send({ error: (e as Error).message });
    }
  });
  app.post("/api/account-profiles/:pid/cancel", async (req, reply) => {
    const prof = profileOf(req);
    if (!prof) return reply.code(404).send({ error: "compte inconnu" });
    const a = accFor(prof.id);
    a.cancel(prof.provider);
    return a.one(prof.provider);
  });
  app.post("/api/account-profiles/:pid/activate", async (req, reply) => {
    const pid = (req.params as { pid: string }).pid;
    // Sans ce choix (un écran d'avant), comme avant : seuls les agents sans compte à eux suivent.
    const agents = SuiteCompte.optional().safeParse((req.body as { agents?: unknown } | null)?.agents);
    if (!agents.success) return reply.code(400).send({ error: "agents : « tous » ou « nouveaux »" });
    try {
      const avant = profileStore.activeProfile("claude").configDir ?? "";
      const activated = profileStore.activate(pid);
      const suite = agents.data && activated.provider === "claude" ? manager.changerComptes(agents.data, avant) : undefined;
      return { profile: activated, ...(suite ? { agents: suite } : {}), ...profileStore.state(), usages: conso.tous() };
    } catch (e) {
      return reply.code(404).send({ error: (e as Error).message });
    }
  });
  app.post("/api/account-profiles/:pid/nom", async (req, reply) => {
    const nom = (req.body as { nom?: unknown } | null)?.nom;
    if (typeof nom !== "string") return reply.code(400).send({ error: "nom requis" });
    try {
      profileStore.renommer((req.params as { pid: string }).pid, nom);
      manager.redire("claude"); // le nom suit chaque agent, sur tous les écrans
      return { ...profileStore.state(), usages: conso.tous() };
    } catch (e) {
      return reply.code(404).send({ error: (e as Error).message });
    }
  });
  app.post("/api/account-profiles/:pid/teinte", async (req, reply) => {
    const teinte = (req.body as { teinte?: unknown } | null)?.teinte;
    if (teinte !== null && typeof teinte !== "number") return reply.code(400).send({ error: "couleur requise" });
    try {
      profileStore.colorer((req.params as { pid: string }).pid, teinte);
      return { ...profileStore.state(), usages: conso.tous() };
    } catch (e) {
      return reply.code(400).send({ error: (e as Error).message });
    }
  });
  app.post("/api/account-profiles/:pid/usage", async (req, reply) => {
    const pid = (req.params as { pid: string }).pid;
    const prof = profileStore.get(pid);
    if (!prof) return reply.code(404).send({ error: "compte inconnu" });
    const u =
      prof.provider === "opencode"
        ? await (ocProbe ?? new OpencodeUsageProbe({ command: () => providerCommand("opencode") })).read(true)
        : prof.provider === "claude"
          ? await claudeProbeFor(prof.id).read(true)
          : await (agyProbeFor(prof.id) ?? new AntigravityUsageProbe({ command: () => providerCommand("antigravity", profileStore.envFor("antigravity", prof.id)) })).read(true);
    return { profileId: prof.id, usage: rangerUsage(prof.id, prof.provider, u), usages: conso.tous() };
  });
  app.delete("/api/account-profiles/:pid", async (req, reply) => {
    const pid = (req.params as { pid: string }).pid;
    try {
      const dossier = profileStore.get(pid)?.configDir;
      if (profileStore.remove(pid) && dossier) manager.detacherDe(dossier);
      await profileAccs.get(pid)?.close();
      profileAccs.delete(pid);
      return { ok: true, ...profileStore.state(), usages: conso.tous() };
    } catch (e) {
      return reply.code(400).send({ error: (e as Error).message });
    }
  });
  app.post("/api/accounts/:provider/login", async (req, reply) => {
    const p = who(req);
    if (!p) return reply.code(404).send({ error: "agent inconnu" });
    return acc.login(p);
  });
  app.post("/api/accounts/:provider/code", async (req, reply) => {
    const p = who(req);
    const code = (req.body as { code?: unknown } | undefined)?.code;
    if (!p || typeof code !== "string") return reply.code(400).send({ error: "demande mal formée" });
    try {
      return acc.code(p, code);
    } catch (e) {
      return reply.code(400).send({ error: (e as Error).message });
    }
  });
  app.post("/api/accounts/:provider/cancel", async (req, reply) => {
    const p = who(req);
    if (!p) return reply.code(404).send({ error: "agent inconnu" });
    acc.cancel(p);
    return (await acc.list()).find((a) => a.provider === p);
  });
  app.post("/api/accounts/:provider/logout", async (req, reply) => {
    const p = who(req);
    if (!p) return reply.code(404).send({ error: "agent inconnu" });
    try {
      return await acc.logout(p);
    } catch (e) {
      return reply.code(400).send({ error: (e as Error).message });
    }
  });

  // Les pages que les agents ont écrites, toutes sessions confondues : l'onglet « Pages ».
  app.get("/api/pages", async () => manager.pages());

  app.get("/api/page-shelf", async () => manager.pageShelf());

  app.put("/api/page-shelf", async (req, reply) => {
    const parsed = PageShelf.safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: "rangement des pages invalide" });
    return manager.setPageShelf(parsed.data);
  });

  // Chercher dans ce qui s'est dit, toutes sessions confondues.
  app.get("/api/search", async (req) => {
    const q = ((req.query ?? {}) as { q?: unknown }).q;
    return typeof q === "string" ? manager.search(q) : { hits: [], partiel: false };
  });

  app.post("/api/sessions/:id/close", async (req) => {
    manager.close((req.params as any).id);
    return { ok: true };
  });

  // Une image jointe à un message, pour l'écran connecté.
  app.get("/api/sessions/:id/attachments/:name", async (req, reply) => {
    const { id, name } = req.params as { id: string; name: string };
    const p = manager.attachmentPath(id, name);
    if (!p) return reply.code(404).send({ error: "image introuvable" });
    return reply.header("content-type", mimeOf(p)).header("x-content-type-options", "nosniff").header("cache-control", "private, max-age=31536000, immutable").send(createReadStream(p));
  });

  // Une image que l'agent a regardée pendant un geste, pour la mosaïque du fil.
  app.get("/api/sessions/:id/tool-image/:call", async (req, reply) => {
    const { id, call } = req.params as { id: string; call: string };
    const image = await manager.toolImage(id, call);
    if (!image) return reply.code(404).send({ error: "image introuvable" });
    return reply.header("content-type", image.type).header("x-content-type-options", "nosniff").header("cache-control", "private, max-age=31536000, immutable").send(image.data);
  });

  // Les fichiers d'un projet qui répondent à une recherche, pour les citer dans un message (« @ »).
  app.get("/api/files", async (req, reply) => {
    const { cwd, q } = (req.query ?? {}) as { cwd?: string; q?: string };
    if (typeof cwd !== "string") return reply.code(400).send({ error: "dossier manquant" });
    try {
      return { files: await listFiles(manager.checkCwd(cwd), typeof q === "string" ? q : "") };
    } catch (e) {
      return reply.code(400).send({ error: (e as Error).message });
    }
  });

  // Les sous-dossiers d'un projet, pour « Ajouter un dossier » depuis le menu `+`.
  app.get("/api/dirs", async (req, reply) => {
    const { cwd, q } = (req.query ?? {}) as { cwd?: string; q?: string };
    if (typeof cwd !== "string") return reply.code(400).send({ error: "dossier manquant" });
    try {
      return { dirs: listDirs(manager.checkCwd(cwd), typeof q === "string" ? q : "") };
    } catch (e) {
      return reply.code(400).send({ error: (e as Error).message });
    }
  });

  // Les connecteurs MCP et plug-ins installés (métadonnées seules, zéro secret).
  app.get("/api/extras", async (req) => {
    const { cwd } = (req.query ?? {}) as { cwd?: string };
    let safeCwd: string | null = null;
    if (typeof cwd === "string" && cwd.trim()) {
      try {
        safeCwd = manager.checkCwd(cwd);
      } catch {
        safeCwd = null;
      }
    }
    return readExtras({ ...(homeDir ? { homeDir } : {}), cwd: safeCwd });
  });

  // Activer ou désactiver un plug-in (Claude settings.json ou Antigravity CLI) ; un autre moteur est refusé.
  app.post("/api/extras/plugin", async (req, reply) => {
    const b = (req.body ?? {}) as { provider?: unknown; id?: unknown; enabled?: unknown; cwd?: unknown };
    const p = ProviderId.safeParse(b.provider);
    if (!p.success || typeof b.id !== "string" || typeof b.enabled !== "boolean") {
      return reply.code(400).send({ error: "paramètres invalides (provider, id, enabled)" });
    }
    try {
      await togglePlugin({
        provider: p.data,
        id: b.id,
        enabled: b.enabled,
        ...(homeDir ? { homeDir } : {}),
        agyCommand: () => providerCommand("antigravity"),
      });
      let safeCwd: string | null = null;
      if (typeof b.cwd === "string" && b.cwd.trim()) {
        try {
          safeCwd = manager.checkCwd(b.cwd);
        } catch {
          safeCwd = null;
        }
      }
      return readExtras({ ...(homeDir ? { homeDir } : {}), cwd: safeCwd });
    } catch (e) {
      return reply.code(400).send({ error: (e as Error).message });
    }
  });

  // Contrôle à distance unifié : accès réseau HUD, daemon Antigravity Remote Control et réglage Claude.
  const rc =
    remote ??
    new RemoteController({
      host: config.host,
      port: config.port,
      ...(homeDir ? { homeDir } : {}),
      claudeCommand: () => providerCommand("claude"),
      agyCommand: () => providerCommand("antigravity"),
    });

  app.get("/api/remote", async () => rc.status());

  app.post("/api/remote/antigravity", async (req, reply) => {
    const b = (req.body ?? {}) as { action?: unknown; name?: unknown; sessionOnly?: unknown };
    if (b.action !== "start" && b.action !== "stop" && b.action !== "pair") {
      return reply.code(400).send({ error: "action attendue : start, stop ou pair" });
    }
    try {
      return await rc.antigravityAction(b.action, {
        ...(typeof b.name === "string" ? { name: b.name } : {}),
        ...(typeof b.sessionOnly === "boolean" ? { sessionOnly: b.sessionOnly } : {}),
      });
    } catch (e) {
      return reply.code(400).send({ error: (e as Error).message });
    }
  });

  app.post("/api/remote/claude", async (req, reply) => {
    const b = (req.body ?? {}) as { autoEnable?: unknown };
    if (typeof b.autoEnable !== "boolean") return reply.code(400).send({ error: "autoEnable (booléen) attendu" });
    try {
      return { state: await rc.setClaudeAuto(b.autoEnable) };
    } catch (e) {
      return reply.code(400).send({ error: (e as Error).message });
    }
  });

  // ── postes HUD distants (ex. Poste distant en Remote Control complet) ──────
  const hostStore = new HostStore(config.dataDir);
  app.get("/api/hosts", async () => ({ hosts: hostStore.list(), ici: hostStore.nomIci() }));
  app.patch("/api/hosts/ici", async (req, reply) => {
    const nom = (req.body as { name?: unknown } | null)?.name;
    if (typeof nom !== "string") return reply.code(400).send({ error: "nom requis" });
    hostStore.nommerIci(nom);
    return { ici: hostStore.nomIci() };
  });
  app.post("/api/hosts", async (req, reply) => {
    const b = (req.body ?? {}) as { name?: unknown; url?: unknown; token?: unknown; cfClientId?: unknown; cfClientSecret?: unknown };
    if (typeof b.name !== "string" || typeof b.url !== "string" || typeof b.token !== "string") {
      return reply.code(400).send({ error: "nom, adresse et jeton requis" });
    }
    try {
      return {
        host: hostStore.add({
          name: b.name,
          url: b.url,
          token: b.token,
          ...(typeof b.cfClientId === "string" ? { cfClientId: b.cfClientId } : {}),
          ...(typeof b.cfClientSecret === "string" ? { cfClientSecret: b.cfClientSecret } : {}),
          reseauPrive: (b as { reseauPrive?: unknown }).reseauPrive === true,
        }),
        hosts: hostStore.list(),
      };
    } catch (e) {
      return reply.code(400).send({ error: (e as Error).message });
    }
  });
  app.delete("/api/hosts/:hid", async (req) => {
    const h = hostStore.get((req.params as { hid: string }).hid);
    if (h) {
      hostStore.remove(h.id);
      void distants.fermer(h); // là-bas aussi, la connexion ouverte pour ce poste se ferme
    }
    return { ok: true, hosts: hostStore.list() };
  });
  // Un autre nom, un autre jeton, un autre accès protégé, ou le passage par le réseau privé. L'accès n'est gardé que si le poste
  // l'accepte ; le nom ou le passage seul se change sans le joindre.
  app.patch("/api/hosts/:hid", async (req, reply) => {
    const h = hostStore.get((req.params as { hid: string }).hid);
    if (!h) return reply.code(404).send({ error: "poste distant inconnu" });
    const lu = ChangerPoste.safeParse(req.body);
    if (!lu.success) {
      const adresse = typeof req.body === "object" && req.body !== null && "url" in req.body;
      return reply.code(400).send({ error: adresse ? "l'adresse d'un poste ne se change pas : retire-le et ajoute-le" : "un nom, un jeton, un accès protégé ou le choix du réseau privé est requis, et rien d'autre" });
    }
    const [token, cfClientId, cfClientSecret] = [lu.data.token, lu.data.cfClientId, lu.data.cfClientSecret].map((v) => v?.trim() || undefined);
    if (Boolean(cfClientId) !== Boolean(cfClientSecret)) return reply.code(400).send({ error: "l'accès protégé demande son identifiant et son secret" });
    const passage = cfClientId && cfClientSecret ? { cfClientId, cfClientSecret } : {};
    const reseauPrive = lu.data.reseauPrive === undefined ? {} : { reseauPrive: lu.data.reseauPrive };
    if (token || cfClientId) {
      try {
        await distants.essayer({ ...h, ...passage, ...reseauPrive, ...(token ? { token } : {}) });
      } catch (e) {
        const cause = causeDe(e);
        // Le poste a lu le jeton : l'accès protégé, lui, est passé. Il se garde, seul le jeton reste à redonner.
        if (cause === "jeton" && cfClientId) hostStore.changer(h.id, { ...passage, ...reseauPrive });
        return { ok: false, cause, error: (e as Error).message };
      }
    }
    hostStore.changer(h.id, { ...passage, ...reseauPrive, ...(token ? { token } : {}), ...(lu.data.name ? { name: lu.data.name } : {}) });
    return { ok: true, hosts: hostStore.list() };
  });
  app.post("/api/hosts/:hid/test", async (req, reply) => {
    const h = hostStore.get((req.params as { hid: string }).hid);
    if (!h) return reply.code(404).send({ ok: false, error: "poste distant inconnu" });
    try {
      const r = await distants.demander(h, "/api/bootstrap", { delai: 8000 });
      const json = (r.headers.get("content-type") ?? "").startsWith("application/json");
      if (!r.ok || !json) {
        const body = json ? ((await r.json().catch(() => null)) as { error?: string } | null) : null;
        return { ok: false, error: body?.error || `HTTP ${r.status}`, cause: await distants.causeDeReponse(h, r.status, json) };
      }
      const data = (await r.json()) as { machine?: string; sessions?: unknown[] };
      return {
        ok: true,
        machine: typeof data.machine === "string" ? data.machine : h.name,
        sessionsCount: Array.isArray(data.sessions) ? data.sessions.length : 0,
      };
    } catch (e) {
      return { ok: false, error: (e as Error).message, cause: causeDe(e) };
    }
  });

  // Tout ce qui va vers un poste distant, HTTP, aperçus et fil en direct (voir `relais-distant.ts`).
  const reseau = reseauPrive ?? new ReseauPrive({ dossier: join(config.dataDir, "reseau-prive"), portHud: () => (app.server.address() as { port: number } | null)?.port ?? config.port });
  monterReseauPrive(app, reseau);
  const distants = monterRelais(app, hostStore, suivreFil, reseau);

  // Un aperçu dans sa propre fenêtre, tenu dans un cadre (voir `fenetreApercu`).
  app.get("/fenetre/*", async (req, reply) => {
    const f = fenetreApercu(req.url.slice("/fenetre/".length));
    if (!f) return reply.code(404).type("text/plain; charset=utf-8").send("absent");
    return reply.type("text/html; charset=utf-8").header("content-security-policy", f.policy).header("x-content-type-options", "nosniff").header("cache-control", "no-store").header("referrer-policy", "no-referrer").send(f.html);
  });

  // ── les fichiers d'une session ────────────────────────────────────────
  const previews = new Previews();

  // Arborescence d'un dossier de la session (ou recherche rapide si `q` est fourni), pour l'explorateur Fichiers.
  app.get("/api/sessions/:id/tree", async (req, reply) => {
    const s = manager.get((req.params as any).id);
    if (!s) return reply.code(404).send({ error: "session inconnue" });
    const q = typeof (req.query as any)?.q === "string" ? (req.query as any).q.trim() : "";
    if (q) {
      const files = await listFiles(s.cwd, q, 60);
      return {
        entries: files.map((p) => ({
          name: p.split("/").pop() ?? p,
          path: p,
          kind: "file" as const,
        })),
      };
    }
    const sub = typeof (req.query as any)?.path === "string" ? (req.query as any).path : "";
    try {
      return { entries: listTree(s.cwd, sub) };
    } catch (e) {
      return reply.code(400).send({ error: (e as Error).message });
    }
  });

  // La fiche d'un fichier, pour l'écran connecté : son genre, son texte, et l'adresse d'où il se charge tel quel.
  app.get("/api/sessions/:id/file", async (req, reply) => {
    const s = manager.get((req.params as any).id);
    if (!s) return reply.code(404).send({ error: "session inconnue" });
    const path = (req.query as any)?.path;
    if (typeof path !== "string") return reply.code(400).send({ error: "chemin manquant" });
    try {
      if (path.startsWith(ARTIFACT_PREFIX)) {
        const sub = artifactSubpath(path);
        const artDir = manager.artifactDir(s.id, sub ?? undefined);
        if (!sub || !artDir) return reply.code(400).send({ error: "artefact introuvable" });
        const view = describe(artDir, sub, previews.grant(s.id, s.cwd) + ARTIFACT_PREFIX);
        return { ...view, path: ARTIFACT_PREFIX + view.path };
      }
      const view = describe(s.cwd, path, previews.grant(s.id, s.cwd), manager.writtenFiles(s.id));
      previews.ouvre(s.id, view.path);
      return view;
    } catch (e) {
      return reply.code(400).send({ error: (e as Error).message });
    }
  });

  // Le fichier ou dossier visé par l'écran, sur le disque : dans le dossier de la session, écrit par
  // elle, ou dans le cerveau d'Antigravity ; jamais un secret ni un voisin au nom proche ; `null` sinon.
  const cibleSurDisque = (s: { id: string; cwd: string }, raw: string): string | null => {
    if (raw.startsWith(ARTIFACT_PREFIX)) {
      const sub = artifactSubpath(raw);
      const artDir = manager.artifactDir(s.id, sub ?? undefined);
      if (!sub || !artDir) return null;
      try {
        return locate(artDir, sub).abs;
      } catch {
        return null;
      }
    }
    return cibleOuvrable(s.cwd, raw, manager.writtenFiles(s.id), [resolve(homedir(), ".gemini", "antigravity-cli", "brain")]);
  };

  /** Lance un programme du poste qui vit sa vie, fenêtre visible ; `false` s'il n'a pas démarré (dit, jamais avalé). */
  const lancerDetache = (cmd: string, args: string[], options: { windowsVerbatimArguments?: true } = {}): Promise<boolean> =>
    new Promise((fini) => {
      const p = spawn(cmd, args, { detached: true, stdio: "ignore", ...options });
      p.once("spawn", () => (p.unref(), fini(true)));
      p.once("error", () => fini(false));
    });

  // Ouvre le fichier dans VS Code, sur le poste qui fait tourner le service.
  app.post("/api/sessions/:id/open-in", async (req, reply) => {
    const s = manager.get((req.params as any).id);
    if (!s) return reply.code(404).send({ error: "session inconnue" });
    const raw = (req.body as any)?.path;
    const editeur = (req.body as any)?.app;
    if (typeof raw !== "string" || !raw.trim()) return reply.code(400).send({ error: "chemin manquant" });
    if (editeur !== "vscode") return reply.code(400).send({ error: "éditeur inconnu" });
    const target = cibleSurDisque(s, raw);
    if (!target) return reply.code(404).send({ error: "fichier introuvable" });
    const lanceur = trouverVsCode(process.platform, process.env, existsSync);
    if (!lanceur) return reply.code(404).send({ error: "VS Code n'est pas installé sur ce poste" });
    if (!(await lancerDetache(lanceur.cmd, [...lanceur.args, target]))) return reply.code(500).send({ error: "VS Code n'a pas pu s'ouvrir" });
    return { ok: true, path: target };
  });

  // Ouvre le gestionnaire de fichiers du système sur le fichier ou dossier source.
  app.post("/api/sessions/:id/reveal", async (req, reply) => {
    const s = manager.get((req.params as any).id);
    if (!s) return reply.code(404).send({ error: "session inconnue" });
    const raw = (req.body as any)?.path;
    if (typeof raw !== "string" || !raw.trim()) return reply.code(400).send({ error: "chemin manquant" });
    const target = cibleSurDisque(s, raw);
    if (!target) return reply.code(404).send({ error: "fichier introuvable" });
    const l = montrerSurDisque(process.platform, target, statSync(target).isDirectory());
    if (!(await lancerDetache(l.cmd, l.args, l.options))) return reply.code(500).send({ error: "le gestionnaire de fichiers du poste n'a pas pu s'ouvrir" });
    return { ok: true, path: target };
  });

  // Le fichier tel quel, par son adresse à jeton : c'est par là qu'une page écrite par l'agent charge ses
  // propres fichiers. Pas de témoin de connexion ici — le jeton de l'adresse suffit, et ne vaut que pour ce
  // dossier. Tout ce qui sort d'ici est isolé : jamais l'origine du cockpit, jamais un fichier caché.
  app.get("/preview/:token/*", async (req, reply) => {
    const absent = () => reply.code(404).type("text/plain; charset=utf-8").send("absent");
    const grant = previews.resolve(String((req.params as any).token ?? ""));
    const rel = String((req.params as any)["*"] ?? "");
    if (!grant || !rel) return absent();
    let found: ReturnType<typeof locate>;
    try {
      if (rel.startsWith(ARTIFACT_PREFIX)) {
        const sub = artifactSubpath(rel);
        const artDir = manager.artifactDir(grant.sessionId, sub ?? undefined);
        if (!sub || !artDir) return absent();
        found = locate(artDir, sub);
      } else {
        // Hors du dossier, seuls les fichiers que la session a écrits : une page posée ailleurs garde ses feuilles et scripts.
        found = locate(grant.cwd, rel, manager.writtenFiles(grant.sessionId));
        if (!previews.sert(grant.sessionId, found.rel)) return absent();
      }
    } catch {
      return absent();
    }
    if (found.size > MAX_RAW) return reply.code(413).type("text/plain; charset=utf-8").send("fichier trop gros pour un aperçu");
    const secure = req.protocol === "https" || req.headers["x-forwarded-proto"] === "https";
    const type = mimeOf(found.rel);
    reply
      .header("content-type", type)
      .header("content-length", found.size)
      .header("x-content-type-options", "nosniff")
      .header("cache-control", "no-store")
      .header("referrer-policy", "no-referrer")
      // Une page isolée n'a pas d'origine : sans cette ligne elle ne pourrait pas lire ses propres fichiers.
      .header("access-control-allow-origin", "*");
    // Un PDF s'ouvre dans la visionneuse du navigateur, qu'une page isolée n'a pas ; il n'exécute rien chez nous.
    if (type !== "application/pdf") reply.header("content-security-policy", previewPolicy(`${secure ? "https" : "http"}://${req.headers.host}`));
    return reply.send(createReadStream(found.abs));
  });

  // ── les terminaux de l'humain, dans le dossier d'une session ───────────
  const termList = (sessionId: string) => broadcast({ type: "terminals", sessionId, terminals: terminals.list(sessionId) });
  app.get("/api/sessions/:id/details-outil", async (req, reply) => {
    const id = (req.params as { id: string }).id;
    if (!manager.get(id)) return reply.code(404).send({ error: "session inconnue" });
    const q = req.query as Record<string, string | undefined>;
    const ou: DetailsCoupes = {};
    for (const k of ["input", "output", "diff"] as const) {
      const n = Number(q[k]);
      if (Number.isSafeInteger(n) && n > 0) ou[k] = n;
    }
    return manager.detailsOutil(id, ou);
  });
  /** Ce qu'une commande en arrière-plan a écrit : l'écran la nomme, il ne donne jamais de chemin. */
  app.get("/api/sessions/:id/commandes/:commande", async (req, reply) => {
    const { id, commande } = req.params as { id: string; commande: string };
    if (!manager.get(id)) return reply.code(404).send({ error: "session inconnue" });
    return manager.sortieCommande(id, commande) ?? reply.code(404).send({ error: "la sortie de cette commande n'est plus là" });
  });
  app.get("/api/sessions/:id/terminals", async (req, reply) => {
    const id = (req.params as { id: string }).id;
    if (!manager.get(id)) return reply.code(404).send({ error: "session inconnue" });
    return { terminals: terminals.list(id), shell: terminals.family() };
  });
  app.post("/api/sessions/:id/terminals", async (req, reply) => {
    const id = (req.params as { id: string }).id;
    const s = manager.get(id);
    if (!s) return reply.code(404).send({ error: "session inconnue" });
    // Une conversation n'agit pas sur la machine : pas de terminal non plus.
    if (s.kind === "chat") return reply.code(400).send({ error: "une conversation n'a pas de terminal" });
    const b = (req.body ?? {}) as { cols?: unknown; rows?: unknown };
    try {
      const t = terminals.open(id, s.cwd, { cols: typeof b.cols === "number" ? b.cols : undefined, rows: typeof b.rows === "number" ? b.rows : undefined });
      termList(id);
      return t;
    } catch (e) {
      return reply.code(400).send({ error: (e as Error).message });
    }
  });
  app.delete("/api/terminals/:tid", async (req, reply) => {
    const t = terminals.get((req.params as { tid: string }).tid);
    if (!t) return reply.code(404).send({ error: "terminal inconnu" });
    terminals.close(t.id);
    termList(t.sessionId);
    return { ok: true };
  });

  app.delete("/api/sessions/:id", async (req) => {
    previews.revoke((req.params as any).id);
    void terminals.closeAll((req.params as any).id);
    const { kept } = await manager.remove((req.params as any).id);
    broadcast({ type: "sessions", sessions: manager.list() });
    // `kept` : la copie isolée est restée sur le disque, elle portait du travail non validé.
    return { ok: true, kept };
  });

  // Valider ce que l'agent a fait dans sa copie isolée, puis pousser sa branche : deux gestes de l'humain.
  app.post("/api/sessions/:id/commit", async (req, reply) => {
    const message = (req.body as { message?: unknown } | null)?.message;
    try {
      return { commit: await manager.commit((req.params as any).id, typeof message === "string" ? message.slice(0, 2000) : "") };
    } catch (e) {
      return reply.code(400).send({ error: (e as Error).message });
    }
  });
  app.post("/api/sessions/:id/publish", async (req, reply) => {
    try {
      return await manager.publish((req.params as any).id);
    } catch (e) {
      return reply.code(400).send({ error: (e as Error).message });
    }
  });

  // Benchmark & comparateur Claude / Gemini, d'après l'API d'Artificial Analysis (clé de l'utilisateur).
  const aaKeys = new AaKeyStore(config.dataDir);
  const benchmarkStore = new BenchmarkStore(config.dataDir, aaKeys, undefined, undefined, catalogueGo);
  app.get("/api/benchmarks", async () => benchmarkStore.read());
  app.post("/api/benchmarks/refresh", async () => benchmarkStore.refresh());
  app.get("/api/benchmarks/key", async () => aaKeys.status());
  app.put("/api/benchmarks/key", async (req, reply) => {
    const key = (req.body as { key?: unknown } | undefined)?.key;
    if (typeof key !== "string") return reply.code(400).send({ error: "clé requise" });
    try {
      aaKeys.set(key);
    } catch (e) {
      return reply.code(400).send({ error: (e as Error).message });
    }
    return benchmarkStore.refresh();
  });
  app.delete("/api/benchmarks/key", async () => {
    aaKeys.clear();
    return aaKeys.status();
  });

  app.get("/api/git-repos", async () => ({ repos: await atelier.lire("depots", config.roots, manager.list()) }));

  app.get("/api/sessions/:id/git", async (req, reply) => {
    const s = manager.get((req.params as any).id);
    if (!s) return reply.code(404).send({ error: "session inconnue" });
    const [state, worktree] = await Promise.all([depots.lire("git", s.cwd), manager.standing(s.id)]);
    return { ...state, worktree };
  });

  // ── les notifications poussées ────────────────────────────────────────
  // La paire de clés n'est tirée qu'au premier besoin : un service où personne ne s'abonne n'écrit rien.
  let vapid: Vapid | null = push.vapid ?? null;
  const keys = (): Vapid => (vapid ??= loadVapid(config.dataDir));
  const allowPush = push.allow ?? knownPushService;
  /** Prévient tous les appareils abonnés ; un abonnement qui n'existe plus est oublié. */
  const tell = async (msg: PushMessage, only?: string): Promise<number> => {
    let sent = 0;
    for (const sub of manager.devices()) {
      if (sub.endpoint.startsWith("apns:") || (only && sub.endpoint !== only)) continue;
      const r = await sendPush(sub, msg, keys(), push);
      if (r === "gone") manager.dropDevice(sub.endpoint);
      else if (r === "ok") sent++;
    }
    return sent;
  };

  app.get("/api/push", async () => ({ key: keys().publicKey, devices: manager.devices().length }));

  app.post("/api/push/subscribe", async (req, reply) => {
    try {
      manager.addDevice(checkSubscription(req.body, allowPush));
      return { ok: true };
    } catch (e) {
      return reply.code(400).send({ error: (e as Error).message });
    }
  });

  app.post("/api/push/unsubscribe", async (req) => {
    const endpoint = (req.body as any)?.endpoint;
    if (typeof endpoint === "string") manager.dropDevice(endpoint);
    return { ok: true };
  });

  // Une notification d'essai, pour l'appareil qui vient de s'abonner : il voit tout de suite que ça marche.
  app.post("/api/push/test", async (req, reply) => {
    const endpoint = (req.body as any)?.endpoint;
    if (typeof endpoint !== "string" || !manager.devices().some((d) => d.endpoint === endpoint)) return reply.code(400).send({ error: "cet appareil n'est pas abonné" });
    const sent = await tell({ title: "HUD", body: "Les notifications sont activées sur cet appareil.", tag: "cockpit-essai" }, endpoint);
    return sent ? { ok: true } : reply.code(502).send({ error: "le service de notification n'a pas accepté le message" });
  });

  // ── l'app iPhone : ses alertes, et ses réponses sans fil ouvert ────────
  const apnsSend = push.apns ?? http2Transport();
  // Le jeton présenté à Apple se réutilise : en changer trop souvent est refusé.
  let jwt: { value: string; at: number } | null = null;
  /** La dernière demande restée ouverte de chaque session : de quoi répondre depuis la notification. */
  const asked = new Map<string, { category: string; requestId: string; body: string; allow?: string; reject?: string; choices?: string[] }>();
  const onAsk = (e: NormalizedEvent) => {
    const p = e.payload as any;
    if (e.type === "permission_request" && !p.refused) {
      const id = (kind: string) => p.options.find((o: any) => o.kind === kind)?.optionId as string | undefined;
      asked.set(e.sessionId, { category: "HUD_PERMISSION", requestId: p.requestId, body: [p.title, p.detail].filter(Boolean).join("\n"), allow: id("allow_once"), reject: id("reject_once") });
    } else if (e.type === "question_request") {
      // Plusieurs questions d'un coup ne se répondent pas d'une ligne : l'app s'ouvre.
      // Une seule question à une seule réponse : ses choix deviennent les boutons de l'alerte (quatre au plus).
      const q = p.questions.length === 1 ? p.questions[0] : undefined;
      const choices = q && !q.multiSelect ? (q.options ?? []).slice(0, 4).map((o: any) => String(o.label).slice(0, 80)) : [];
      asked.set(e.sessionId, { category: q ? "HUD_QUESTION" : "HUD_OPEN", requestId: p.requestId, body: p.questions.map((x: any) => x.question).join("\n"), ...(choices.length ? { choices } : {}) });
    } else if ((e.type === "permission_resolved" || e.type === "question_resolved") && asked.get(e.sessionId)?.requestId === p.requestId) asked.delete(e.sessionId);
  };
  /** Une alerte sur les iPhone abonnés : son contenu scellé, et en clair seulement `clair`. */
  const versTelephones = async (content: { title: string; body: string; sessionId: string } & Record<string, unknown>, category: string, collapseId: string, clair: string) => {
    const phones = manager.devices().filter((d) => d.endpoint.startsWith("apns:"));
    const apns = phones.length ? loadApns(config.dataDir) : null;
    if (!apns) return;
    if (!jwt || Date.now() - jwt.at > 45 * 60_000) jwt = { value: apnsJwt(apns), at: Date.now() };
    for (const d of phones) {
      const r = await apnsSend({
        deviceToken: d.endpoint.slice(5),
        sandbox: d.auth === "sandbox",
        topic: apns.topic,
        collapseId,
        jwt: jwt.value,
        payload: { aps: { alert: { title: "HUD", body: clair }, sound: "default", category, "thread-id": content.sessionId, "mutable-content": 1 }, hud: seal(content, d.p256dh) },
      });
      if (r === "gone") manager.dropDevice(d.endpoint);
    }
  };
  const tellPhones = async (s: SessionSummary, what: string) => {
    const waiting = s.status === "waiting_permission" || s.status === "waiting_question" ? asked.get(s.id) : undefined;
    const category = waiting?.category ?? (s.status === "idle" ? "HUD_DONE" : "HUD_OPEN");
    const content = {
      title: s.title,
      body: (waiting?.body || s.preview || `${NAMES[s.provider]} ${what}`).slice(0, 700),
      sessionId: s.id,
      ...(waiting ? { requestId: waiting.requestId, allow: waiting.allow, reject: waiting.reject, choices: waiting.choices } : {}),
    };
    await versTelephones(content, category, s.id, `Un agent ${what}`);
  };

  app.post("/api/push/apns", async (req, reply) => {
    try {
      manager.addDevice(checkDevice(req.body));
      return { ok: true, ready: loadApns(config.dataDir) !== null };
    } catch (e) {
      return reply.code(400).send({ error: (e as Error).message });
    }
  });
  app.post("/api/push/apns/remove", async (req) => {
    const token = (req.body as any)?.token;
    if (typeof token === "string") manager.dropDevice("apns:" + token.toLowerCase());
    return { ok: true };
  });

  /** Un geste sur une session : 404 si elle n'existe pas, 409 si ce qu'on répond n'attend plus. */
  const act = (id: string, reply: FastifyReply, f: () => void) => {
    if (!manager.get(id)) return reply.code(404).send({ error: "session inconnue" });
    try {
      f();
      return { ok: true };
    } catch (e) {
      return reply.code(409).send({ error: (e as Error).message });
    }
  };
  app.post<{ Params: { id: string } }>("/api/sessions/:id/permission", async (req, reply) => {
    const { requestId, optionId } = (req.body ?? {}) as { requestId?: unknown; optionId?: unknown };
    if (typeof requestId !== "string" || typeof optionId !== "string") return reply.code(400).send({ error: "demande incomplète" });
    return act(req.params.id, reply, () => manager.resolvePermission(req.params.id, requestId, optionId));
  });
  app.post<{ Params: { id: string } }>("/api/sessions/:id/answer", { bodyLimit: 32 * 1024 * 1024 }, async (req, reply) => {
    const { requestId, answers } = (req.body ?? {}) as { requestId?: unknown; answers?: unknown };
    const parsed = answers === null ? { success: true as const, data: null } : AnswerInput.array().max(12).safeParse(answers);
    if (typeof requestId !== "string" || !parsed.success) return reply.code(400).send({ error: "réponse illisible" });
    return act(req.params.id, reply, () => manager.resolveQuestion(req.params.id, requestId, parsed.data));
  });
  // Une réponse gardée mais jamais partie : la même repart, sans rien ressaisir.
  app.post<{ Params: { id: string } }>("/api/sessions/:id/answer/resend", async (req, reply) => {
    const { requestId } = (req.body ?? {}) as { requestId?: unknown };
    if (typeof requestId !== "string") return reply.code(400).send({ error: "réponse illisible" });
    return act(req.params.id, reply, () => manager.renvoyerReponse(req.params.id, requestId));
  });
  // Un message envoyé sans fil ouvert (notification, menu Partager) : ses images pèsent plus que la limite commune.
  app.post<{ Params: { id: string } }>("/api/sessions/:id/prompt", { bodyLimit: 32 * 1024 * 1024 }, async (req, reply) => {
    const { text, images = [], clientId } = (req.body ?? {}) as { text?: unknown; images?: unknown; clientId?: unknown };
    const pics = ImageInput.array().max(6).safeParse(images);
    if (typeof text !== "string" || text.length > 400_000 || !pics.success || (!text.trim() && !pics.data.length)) return reply.code(400).send({ error: "message illisible" });
    return act(req.params.id, reply, () => {
      void manager.prompt(req.params.id, text, pics.data, undefined, typeof clientId === "string" ? clientId : undefined).catch(() => {
        /* dit au fil de la session par un événement d'erreur */
      });
    });
  });

  // L'état d'avant, par session : on ne prévient qu'à un changement qui le mérite.
  const lastStatus = new Map<string, string>(manager.list().map((s) => [s.id, s.status]));
  const onStatus = (s: SessionSummary) => {
    const etat = s.compactage ? "idle" : s.status; // un compactage de HUD n'est pas un travail : sa fin ne s'annonce pas
    const what = worthTelling(lastStatus.get(s.id), etat);
    lastStatus.set(s.id, etat);
    if (!what || !manager.devices().length) return;
    void tell({ title: s.title, body: `${NAMES[s.provider]} ${what}`, tag: s.id, sessionId: s.id });
    void tellPhones(s, what).catch(() => {
      /* une alerte manquée ne doit rien casser d'autre */
    });
  };

  // ── le fil ────────────────────────────────────────────────────────────
  const sockets = new Map<WebSocket, Set<string>>();
  const envois = new WeakMap<WebSocket, Envoi>();
  const envoi = (ws: WebSocket): Envoi => {
    let e = envois.get(ws);
    if (!e) envois.set(ws, (e = new Envoi(ws)));
    return e;
  };
  const send = (ws: WebSocket, msg: ServerMessage) => envoi(ws).message(msg);
  const broadcast = (msg: ServerMessage) => {
    for (const ws of sockets.keys()) send(ws, msg);
  };
  function annoncerMaj(): void {
    for (const ws of ecrans) {
      if (sockets.has(ws)) send(ws, { type: "arret", motif: "maj" });
      // Un fil relayé vient d'un autre poste : sans la marque, l'écran croirait que c'est lui qui se met à jour.
      else if (ws.readyState === 1) ws.send(JSON.stringify({ type: "arret", motif: "maj", relais: true } satisfies ServerMessage));
    }
  }
  // Les comptes bloqués, les alertes à 70 % et 90 %, et qui consomme.
  const conso = brancherConso({
    app,
    manager,
    profils: () => profileStore.state().profiles,
    compteDuDossier,
    releves: () => profileStore.cachedUsages(),
    redire: (id, u) => broadcast({ type: profileStore.activeProfile("claude").id === id ? "usage" : "usage_compte", provider: "claude", usage: u }),
    broadcast,
    prevenir: async ({ titre, corps, tag, sessionId }) => {
      if (!manager.devices().length) return;
      await tell({ title: titre, body: corps, tag, ...(sessionId ? { sessionId } : {}) });
      if (sessionId) await versTelephones({ title: titre, body: corps, sessionId }, "HUD_OPEN", tag, "Un compte approche de sa limite");
    },
  });
  const onEvent = (event: NormalizedEvent) => {
    for (const [ws, subs] of sockets) if (subs.has(event.sessionId)) envoi(ws).evenement(event);
  };
  const onSession = (session: SessionSummary) => broadcast({ type: "session", session });
  const onSessions = (sessions: SessionSummary[]) => broadcast({ type: "sessions", sessions });
  const onSections = (sections: Section[]) => broadcast({ type: "sections", sections });
  manager.on("event", onEvent);
  manager.on("session", onSession);
  manager.on("sessions", onSessions);
  manager.on("sections", onSections);
  manager.on("session", onStatus);
  // Une session dit la consommation de son compte à chaque tour : les écrans suivent sans relevé. `dir` : le dossier du
  // compte sur lequel elle est partie. Toutes étaient versées au compte principal, et sa jauge sautait d'un compte à
  // l'autre à chaque tour (l'humain, 30/12/2026).
  const onQuota = (provider: ProviderId, status: unknown, dir: string | undefined) => {
    const compte = provider === "claude" && dir !== undefined ? compteDuDossier(dir) : null;
    const u = compte && claudeProbeFor(compte).note(status);
    if (u) rangerUsage(compte, provider, u);
  };
  manager.on("quota", onQuota);
  manager.on("event", onAsk);
  // La sortie d'un terminal va aux écrans qui s'y sont branchés ; sa fin se dit à tous.
  const attached = new Map<WebSocket, Set<string>>();
  const onTermData = (termId: string, data: string) => {
    for (const [ws, set] of attached) if (set.has(termId)) send(ws, { type: "term_data", termId, data });
  };
  const onTermExit = (termId: string) => {
    const t = terminals.get(termId);
    if (t) termList(t.sessionId);
  };
  terminals.on("data", onTermData);
  terminals.on("exit", onTermExit);
  app.addHook("onClose", async () => {
    terminals.off("data", onTermData);
    terminals.off("exit", onTermExit);
    await terminals.closeAll(undefined, 2000);
    manager.off("event", onEvent);
    manager.off("session", onSession);
    manager.off("sessions", onSessions);
    manager.off("sections", onSections);
    manager.off("session", onStatus);
    manager.off("quota", onQuota);
    conso.arreter();
    manager.off("event", onAsk);
    for (const ws of sockets.keys()) ws.close();
  });

  app.get("/ws", { websocket: true }, (ws: WebSocket, req) => {
    suivreFil(ws, req);
    const subs = new Set<string>();
    sockets.set(ws, subs);
    send(ws, { type: "sessions", sessions: manager.list() });
    send(ws, { type: "sections", sections: manager.sections() });
    const terms = new Set<string>();
    attached.set(ws, terms);
    ws.on("close", () => {
      sockets.delete(ws);
      attached.delete(ws);
      envoi(ws).fin();
    });
    ws.on("message", (raw) => {
      let msg: ClientMessage;
      try {
        msg = ClientMessage.parse(JSON.parse(String(raw)));
      } catch {
        return send(ws, { type: "error", message: "message mal formé" });
      }
      const fail = (e: unknown, sessionId?: string, clientId?: string) =>
        send(ws, { type: "error", message: (e as Error).message, ...(sessionId ? { sessionId } : {}), ...(clientId ? { clientId } : {}) });
      try {
        switch (msg.type) {
          case "ping":
            return send(ws, { type: "pong" });
          case "subscribe": {
            // Si la session reprise a son transcript sur le disque, on l'hydrate d'abord dans SQLite :
            // tout part ensuite en un seul lot sans doublon.
            manager.hydrate(msg.sessionId);
            // S'abonner d'abord, rejouer ensuite : tout est synchrone, aucun événement ne peut se glisser entre les deux.
            subs.add(msg.sessionId);
            if (msg.batch) envoi(ws).parLots = true;
            if (msg.lastSeq === 0 && msg.tail) {
              // La fin du fil seulement : ce que demandent l'iPhone et l'iPad.
              const fin = manager.eventsTail(msg.sessionId, msg.tail);
              const CHUNK = 1000;
              if (msg.batch) for (let i = 0; i < fin.length; i += CHUNK) send(ws, { type: "events", sessionId: msg.sessionId, events: fin.slice(i, i + CHUNK) });
              else for (const event of fin) send(ws, { type: "event", event });
            }
            // Un long fil pèse 90 Mo, presque tout en états intermédiaires et en détails repliés : seul l'utile part.
            else if (msg.batch) for (const lot of manager.historiqueDepuis(msg.sessionId, msg.lastSeq)) envoi(ws).rejeu(msg.sessionId, lot);
            else for (const event of manager.eventsSince(msg.sessionId, msg.lastSeq)) send(ws, { type: "event", event });
            const s = manager.get(msg.sessionId);
            send(ws, { type: "replay_done", sessionId: msg.sessionId, lastSeq: s?.lastSeq ?? msg.lastSeq });
            // Si le fichier disque n'était pas disponible, on retombe sur la reprise asynchrone via l'agent.
            return manager.warm(msg.sessionId);
          }
          case "unsubscribe":
            return void subs.delete(msg.sessionId);
          case "prompt":
            // L'accusé part dès la réception : l'écran cesse de renvoyer ; un échec plus loin se dit par une erreur au même identifiant.
            if (msg.clientId) send(ws, { type: "ack", sessionId: msg.sessionId, clientId: msg.clientId });
            return void manager.prompt(msg.sessionId, msg.text, msg.images, undefined, msg.clientId, false, msg.now).catch((e) => fail(e, msg.sessionId, msg.clientId));
          case "unqueue":
            return manager.unqueue(msg.sessionId, msg.queueId);
          case "queue_edit":
            return manager.editQueued(msg.sessionId, msg.queueId, msg.text, msg.keep, msg.images, msg.drop);
          case "queue_move":
            return manager.moveQueued(msg.sessionId, msg.queueId, msg.toIndex);
          case "queue_send_now":
            return manager.sendQueuedNow(msg.sessionId, msg.queueId);
          case "queue_pause":
            return manager.pauseQueue(msg.sessionId, msg.paused);
          case "queue_together":
            return manager.setQueuedTogether(msg.sessionId, msg.queueId, msg.ensemble);
          case "queue_clear":
            return manager.clearQueue(msg.sessionId);
          case "permission":
            return manager.resolvePermission(msg.sessionId, msg.requestId, msg.optionId);
          case "answer":
            try {
              return manager.resolveQuestion(msg.sessionId, msg.requestId, msg.answers);
            } catch (e) {
              // Le refus dit de quelle question il parle : sa carte revient avec ce motif, images comprises.
              return send(ws, { type: "error", message: (e as Error).message, sessionId: msg.sessionId, requestId: msg.requestId });
            }
          case "dismiss":
            return manager.resolveQuestion(msg.sessionId, msg.requestId, null);
          case "cancel":
            return msg.force ? manager.forcerArret(msg.sessionId) : manager.cancel(msg.sessionId);
          case "cancel_subagent":
            return void manager.cancelSubagent(msg.sessionId, msg.id)?.catch((e) => fail(e, msg.sessionId));
          case "set_mode":
            return void manager.setMode(msg.sessionId, msg.mode).catch((e) => fail(e, msg.sessionId));
          case "set_model":
            return void manager.setModel(msg.sessionId, msg.model).catch((e) => fail(e, msg.sessionId));
          case "set_option":
            return void manager.setOption(msg.sessionId, msg.option, msg.value).catch((e) => fail(e, msg.sessionId));
          case "term_attach":
            if (!terminals.get(msg.termId)) return send(ws, { type: "error", message: "terminal inconnu" });
            terms.add(msg.termId);
            return send(ws, { type: "term_data", termId: msg.termId, data: terminals.output(msg.termId), reset: true });
          case "term_detach":
            return void terms.delete(msg.termId);
          case "term_input":
            return terminals.write(msg.termId, msg.data);
          case "term_resize":
            return terminals.resize(msg.termId, msg.cols, msg.rows);
        }
      } catch (e) {
        fail(e, "sessionId" in msg ? msg.sessionId : undefined);
      }
    });
  });

  // ── l'écran ───────────────────────────────────────────────────────────
  if (config.webDir && existsSync(join(config.webDir, "index.html"))) {
    // Les fichiers se lisent à la demande : un écran reconstruit est servi sans relancer le service.
    // Toute page de l'écran porte sa politique de contenu, d'où qu'elle soit servie (adresse nue, `index.html`, lien profond).
    app.addHook("onSend", async (req, reply) => {
      if (reply.hasHeader("content-security-policy") || !String(reply.getHeader("content-type") ?? "").startsWith("text/html")) return;
      reply.header("content-security-policy", ecranPolicy(req.headers.host ?? "")).header("x-content-type-options", "nosniff").header("referrer-policy", "no-referrer");
    });
    await app.register(fastifyStatic, {
      root: config.webDir,
      preCompressed: true, // les versions compressées sont faites au build
      cacheControl: false,
      // Le nom d'un fichier de `/assets/` porte son contenu : il ne change jamais. Le reste se revérifie.
      setHeaders: (res, chemin) => void res.header("cache-control", /[\\/]assets[\\/]/.test(chemin.slice(config.webDir!.length)) ? "public, max-age=31536000, immutable" : "no-cache"),
    });
    app.setNotFoundHandler((req, reply) => {
      if (req.url.startsWith("/api/") || req.url === "/ws") return reply.code(404).send({ error: "inconnu" });
      // Un fichier absent reste absent : jamais la page d'accueil à la place d'un script.
      if (req.url.startsWith("/assets/")) return reply.code(404).type("text/plain; charset=utf-8").send("absent");
      return reply.sendFile("index.html"); // l'écran gère ses propres adresses
    });
  } else {
    app.get("/", async (_req, reply) =>
      reply.type("text/plain; charset=utf-8").send("agent-cockpit : le service tourne, l'écran n'est pas construit (npm run build)."),
    );
  }

  return app;
}
