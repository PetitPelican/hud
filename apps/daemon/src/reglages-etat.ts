// Ce que l'écran lit des réglages par défaut, et ses gestes : changer, appliquer en lot, reprendre les modèles de
// départ gardés sur un appareil.
import type { ProfileClass, Project, ProviderId } from "../../../packages/protocol/src/index.ts";
import type {
  AgentRegle,
  ChangementResultat,
  ContexteConnu,
  LotReglages,
  LotResultat,
  ModeleChoisi,
  PatchAgent,
  ReglagesEtat,
  ReglagesPatch,
  RepriseDeparts,
  RepriseResultat,
  RetourConversation,
  SuivreResultat,
} from "../../../packages/protocol/src/reglages.ts";
import { agentKey, detectProfileClass } from "./profiles.ts";
import { effortPossible, patcher, resoudre } from "./reglages.ts";
import { AUTORISATION_DE_DEPART, autorisations, catalogue, enService, TOUT } from "./reglages-catalogue.ts";
import { gardees, lever, ouvertes, remettre, type Ailleurs, type EnRetard } from "./reglages-conversations.ts";
import { dossierDe } from "./reglages-session.ts";
import { chargerReglages, garderReglages } from "./reglages-store.ts";
import type { SessionRow, Store } from "./store.ts";

/** Les agents dont le modèle a déjà été repris d'un appareil, ou décidé ici : la copie d'un appareil ne les change plus. */
const REPRIS = "reglages_reprises_v1";
/** Au-delà, les sessions d'un agent ne sont plus relues pour son dernier contexte. */
const SESSIONS_RELUES = 3;

export class ReglageInconnu extends Error {}

const nulPart: Ailleurs = () => false;
const aucun: EnRetard = () => false;
/** Les cases de conversation que touche un changement d'agent : le modèle, seulement sur les moteurs changés. */
type Touche = { modeles: ProviderId[]; effort: boolean };

/** Lève le choix à la main des cases touchées dans les conversations ouvertes de ces agents. */
function leverAgents(store: Store, touches: Map<string, Touche>, ailleurs: Ailleurs): RetourConversation[] {
  return ouvertes(store, ailleurs)
    .filter((s) => s.kind === "code")
    .flatMap((s) => {
      const t = touches.get(agentKey(dossierDe(s)));
      const retour = t ? lever(store, s, { modele: t.modeles.includes(s.provider), effort: t.effort }) : null;
      return retour ? [retour] : [];
    });
}

/** Les cases de conversation que ces changements d'agents touchent. */
const touchees = (patchs: [string, PatchAgent][]): Map<string, Touche> =>
  new Map(patchs.filter(([, p]) => p.modeles || p.effort !== undefined).map(([k, p]) => [k, { modeles: Object.keys(p.modeles ?? {}) as ProviderId[], effort: p.effort !== undefined }]));

/** Les valeurs d'avant des cases que `patch` écrit. */
const avantPatch = (agent: object | undefined, patch: PatchAgent): PatchAgent => {
  const lire = (o: unknown, champ: string): unknown => (o as Record<string, unknown> | undefined)?.[champ];
  return Object.fromEntries(
    Object.entries(patch).map(([champ, v]) => {
      const avant = lire(agent, champ);
      // Un choix par moteur : seuls les moteurs écrits reviennent.
      if (champ === "modeles" || champ === "sousModeles") return [champ, Object.fromEntries(Object.keys(v as object).map((m) => [m, lire(avant, m) ?? "suit"]))];
      return [champ, avant === undefined ? "suit" : avant];
    }),
  ) as PatchAgent;
};

function dernierContexte(store: Store, sessions: SessionRow[]): ContexteConnu | undefined {
  let dernier: ContexteConnu | undefined;
  for (const s of [...sessions].sort((a, b) => b.updatedAt - a.updatedAt).slice(0, SESSIONS_RELUES)) {
    const e = store.lastEvent(s.id, "context_usage", s.provider);
    if (!e || (dernier && e.timestamp <= dernier.mesureLe)) continue;
    const p = e.payload as { used: number; size: number; limit?: number };
    if (!(p.used > 0 && p.size > 0)) continue;
    dernier = { sessionId: s.id, utilises: Math.round(p.used), taille: Math.round(p.size), ...(p.limit ? { limite: Math.round(p.limit) } : {}), mesureLe: e.timestamp };
  }
  return dernier;
}

export function etatReglages(store: Store, projets: Project[], ailleurs: Ailleurs = nulPart, enRetard: EnRetard = aucun): ReglagesEtat {
  const reglages = chargerReglages(store);
  const sessions = store.listSessions().filter((s) => s.kind === "code");
  const parDossier = new Map<string, SessionRow[]>();
  for (const s of sessions) {
    if (s.archived) continue;
    const k = agentKey(dossierDe(s));
    (parDossier.get(k) ?? parDossier.set(k, []).get(k)!).push(s);
  }
  const connus = catalogue(store, sessions);
  const agents: AgentRegle[] = [];
  const vus = new Set<string>();
  for (const p of projets) {
    const cle = agentKey(p.path);
    if (vus.has(cle)) continue;
    vus.add(cle);
    const classeDetectee = detectProfileClass(p.name, p.path);
    const classe: ProfileClass = reglages.agents[cle]?.classe ?? classeDetectee;
    const siennes = [...(parDossier.get(cle) ?? [])].sort((a, b) => b.updatedAt - a.updatedAt);
    const r = resoudre(reglages, cle, classe, siennes[0]?.provider ?? reglages.nouveaux ?? "claude");
    const modele = r.modele.valeur?.id ?? siennes[0]?.model;
    const niveaux = modele ? connus[r.service]?.efforts[modele] : undefined;
    const applique = r.effort.valeur && niveaux ? effortPossible(r.effort.valeur, niveaux) : r.effort.valeur;
    const { classe: _classe, ...ecarts } = reglages.agents[cle] ?? {};
    const contexte = dernierContexte(store, siennes);
    agents.push({ cle, nom: p.name, chemin: p.path, classe, classeDetectee, ...r, effort: { ...r.effort, ...(applique !== r.effort.valeur ? { applique } : {}) }, aPart: Object.keys(ecarts).length > 0, attendRedemarrage: siennes.some((s) => enRetard(s.id)), ...(contexte ? { contexte } : {}) });
  }
  return { reglages, enService: enService(store, sessions), catalogue: connus, agents, conversationsGardees: gardees(store, ailleurs).length };
}

/** Une clé connue : un dossier de projet, ou un agent déjà réglé. */
function cles(store: Store, projets: Project[]): (k: string) => string {
  const connues = new Set([...projets.map((p) => agentKey(p.path)), ...Object.keys(chargerReglages(store).agents)]);
  return (k) => {
    const cle = agentKey(k);
    if (!connues.has(cle)) throw new ReglageInconnu(`agent inconnu : ${k}`);
    return cle;
  };
}

function noterRepris(store: Store, ajout: Iterable<string>): void {
  const deja = store.getSetting<string[]>(REPRIS) ?? [];
  const tout = new Set([...deja, ...ajout]);
  if (tout.size > deja.length) store.setSetting(REPRIS, [...tout]);
}

/**
 * Refuse une autorisation que HUD ne sait pas poser chez ce moteur, et celle qui laisse tout faire tant que son
 * réglage est éteint. Antigravity part sans confirmation, sur décision de l'humain.
 */
export function refuserAutorisation(store: Store, patch: ReglagesPatch, permis: () => boolean, refus: string): void {
  const avant = chargerReglages(store).moteurs;
  for (const [service, ligne] of Object.entries(patch.moteurs ?? {}) as [ProviderId, { autorisations?: string | null }][]) {
    const voulue = ligne.autorisations;
    if (voulue === undefined) continue;
    if (voulue !== null && !autorisations(service).includes(voulue)) throw new ReglageInconnu(`cette autorisation ne se règle pas ici : ${voulue}`);
    const effet = (v: string | null) => v ?? AUTORISATION_DE_DEPART[service];
    if (service !== "antigravity" && effet(voulue) === TOUT && effet(avant[service].autorisations) !== TOUT && !permis()) throw new ReglageInconnu(refus);
  }
}

export function changerReglages(store: Store, projets: Project[], patch: ReglagesPatch, ailleurs: Ailleurs = nulPart, enRetard: EnRetard = aucun): ChangementResultat {
  const cle = cles(store, projets);
  const avant = chargerReglages(store);
  const patchs = Object.entries(patch.agents ?? {}).map(([k, p]): [string, PatchAgent] => [cle(k), p]);
  // Une annulation (`conversations` présent) remet les choix, elle n'en lève aucun.
  const annule = patch.conversations !== undefined;
  const touches = annule ? new Map<string, Touche>() : touchees(patchs);
  const retours = store.ensemble(() => {
    garderReglages(store, patcher(avant, patch, cle));
    noterRepris(store, patchs.filter(([, a]) => a.modeles !== undefined).map(([k]) => k));
    if (patch.conversations) remettre(store, patch.conversations);
    return leverAgents(store, touches, ailleurs);
  });
  const etat = etatReglages(store, projets, ailleurs, enRetard);
  if (!touches.size) return etat;
  const annulation = { agents: Object.fromEntries(patchs.map(([k, p]) => [k, avantPatch(avant.agents[k], p)])), conversations: retours };
  return { ...etat, levees: retours.length, annulation };
}

/** « Les faire suivre » : lève tous les choix qui diffèrent des réglages. */
export function faireSuivre(store: Store, projets: Project[], ailleurs: Ailleurs = nulPart, enRetard: EnRetard = aucun): SuivreResultat {
  const retours = store.ensemble(() => gardees(store, ailleurs).flatMap(({ session, cases }) => lever(store, session, cases) ?? []));
  return { etat: etatReglages(store, projets, ailleurs, enRetard), suivies: retours.length, annulation: { conversations: retours } };
}

export function appliquerLot(store: Store, projets: Project[], lot: LotReglages, ailleurs: Ailleurs = nulPart, enRetard: EnRetard = aucun): LotResultat {
  const cle = cles(store, projets);
  const avant = chargerReglages(store);
  const connus = catalogue(store, store.listSessions());
  const services = new Map(etatReglages(store, projets, ailleurs).agents.map((a) => [a.cle, a.service]));
  const choisis = [...new Set(lot.agents.map(cle))];
  const ignores: LotResultat["ignores"] = [];
  const patchs: Record<string, PatchAgent> = {};
  const annulation: Record<string, PatchAgent> = {};
  for (const k of choisis) {
    const { modele: m, sousModele: s, effort, sousEffort } = lot.changements;
    const service = lot.moteur ?? (m && m !== "suit" ? m.service : (services.get(k) ?? "claude"));
    const patch: PatchAgent = {
      ...(m ? { modeles: m === "suit" ? { [service]: m } : { [m.service]: m.id } } : {}),
      ...(effort !== undefined ? { effort } : {}),
      ...(s ? { sousModeles: s === "suit" || s === "agent" ? { [service]: s } : { [s.service]: s.id } } : {}),
      ...(sousEffort !== undefined ? { sousEffort } : {}),
    };
    const chemin = projets.find((p) => agentKey(p.path) === k);
    const classe = avant.agents[k]?.classe ?? detectProfileClass(chemin?.name ?? k, chemin?.path ?? k);
    const apres = resoudre(patcher(avant, { agents: { [k]: patch } }, (x) => x), k, classe, service);
    // Un niveau que le modèle n'a pas prend le plus proche en dessous ; sans aucun, il ne s'écrit pas, et cela se dit.
    const propose = (modele: ModeleChoisi | null, effort: string): boolean => {
      const niveaux = modele ? connus[modele.service]?.efforts[modele.id] : undefined;
      return !niveaux || effortPossible(effort, niveaux) !== null;
    };
    const sous = apres.sousModele.valeur;
    for (const [champ, modele] of [["effort", apres.modele.valeur], ["sousEffort", sous && sous !== "agent" ? sous : apres.modele.valeur]] as const) {
      const voulu = patch[champ];
      if (voulu === undefined || voulu === "suit" || voulu === "agent" || propose(modele, voulu)) continue;
      delete patch[champ];
      ignores.push({ cle: k, champ, raison: `le modèle ${modele!.id} ne propose pas l'effort « ${voulu} »` });
    }
    if (!Object.keys(patch).length) continue;
    patchs[k] = patch;
    annulation[k] = avantPatch(avant.agents[k], patch);
  }
  const retours = store.ensemble(() => {
    garderReglages(store, patcher(avant, { agents: patchs }, (x) => x));
    if (lot.changements.modele !== undefined) noterRepris(store, Object.keys(patchs));
    return leverAgents(store, touchees(Object.entries(patchs)), ailleurs);
  });
  return { etat: etatReglages(store, projets, ailleurs, enRetard), annulation: { agents: annulation, conversations: retours }, levees: retours.length, ignores };
}

/**
 * La reprise des modèles de départ gardés sur un appareil. Ne remplace jamais ce qui est déjà réglé ici, et un agent
 * ne se reprend qu'une fois : rappeler la route est sans danger.
 */
export function reprendreDeparts(store: Store, projets: Project[], demande: RepriseDeparts): RepriseResultat {
  const reglages = chargerReglages(store);
  const connues = new Set(projets.map((p) => agentKey(p.path)));
  const deja = new Set(store.getSetting<string[]>(REPRIS) ?? []);
  const agents = { ...reglages.agents };
  const repris: string[] = [];
  const ignores: RepriseResultat["ignores"] = [];
  for (const d of demande.departs) {
    const k = agentKey(d.cwd);
    const refus = !connues.has(k)
      ? "dossier inconnu"
      : d.model === "default"
        ? "le modèle par défaut du service n'est pas un choix"
        : deja.has(k) || agents[k]?.modeles?.[d.provider]
          ? "déjà réglé ici"
          : null;
    if (refus) {
      ignores.push({ cwd: d.cwd, provider: d.provider, raison: refus });
      continue;
    }
    agents[k] = { ...agents[k], modeles: { ...agents[k]?.modeles, [d.provider]: d.model } };
    if (!repris.includes(k)) repris.push(k);
  }
  if (repris.length) garderReglages(store, { ...reglages, agents });
  noterRepris(store, repris);
  return { etat: etatReglages(store, projets), repris, ignores };
}
