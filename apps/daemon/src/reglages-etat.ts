// Ce que l'écran lit des réglages par défaut, et ses gestes : changer, appliquer en lot, reprendre les modèles de
// départ gardés sur un appareil.
import type { ProfileClass, Project } from "../../../packages/protocol/src/index.ts";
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
import { patcher, resoudre } from "./reglages.ts";
import { catalogue, enService } from "./reglages-catalogue.ts";
import { gardees, lever, ouvertes, remettre, type Ailleurs, type Cases } from "./reglages-conversations.ts";
import { dossierDe } from "./reglages-session.ts";
import { chargerReglages, garderReglages } from "./reglages-store.ts";
import type { SessionRow, Store } from "./store.ts";

/** Les agents dont le modèle a déjà été repris d'un appareil, ou décidé ici : la copie d'un appareil ne les change plus. */
const REPRIS = "reglages_reprises_v1";
/** Au-delà, les sessions d'un agent ne sont plus relues pour son dernier contexte. */
const SESSIONS_RELUES = 3;

export class ReglageInconnu extends Error {}

const nulPart: Ailleurs = () => false;

/** Lève le choix à la main des cases touchées dans les conversations ouvertes de ces agents. */
function leverAgents(store: Store, touches: Map<string, Cases>, ailleurs: Ailleurs): RetourConversation[] {
  return ouvertes(store, ailleurs)
    .filter((s) => s.kind === "code")
    .flatMap((s) => {
      const cases = touches.get(agentKey(dossierDe(s)));
      const retour = cases ? lever(store, s, cases) : null;
      return retour ? [retour] : [];
    });
}

/** Les cases de conversation que ces changements d'agents touchent. */
const touchees = (patchs: [string, PatchAgent][]): Map<string, Cases> =>
  new Map(patchs.filter(([, p]) => p.modele !== undefined || p.effort !== undefined).map(([k, p]) => [k, { modele: p.modele !== undefined, effort: p.effort !== undefined }]));

/** Les valeurs d'avant des cases que `patch` écrit. */
const avantPatch = (agent: object | undefined, patch: PatchAgent): PatchAgent =>
  Object.fromEntries(Object.keys(patch).map((champ) => [champ, (agent as Record<string, unknown> | undefined)?.[champ] ?? "suit"])) as PatchAgent;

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

export function etatReglages(store: Store, projets: Project[], ailleurs: Ailleurs = nulPart): ReglagesEtat {
  const reglages = chargerReglages(store);
  const sessions = store.listSessions().filter((s) => s.kind === "code");
  const parDossier = new Map<string, SessionRow[]>();
  for (const s of sessions) {
    if (s.archived) continue;
    const k = agentKey(dossierDe(s));
    (parDossier.get(k) ?? parDossier.set(k, []).get(k)!).push(s);
  }
  const agents: AgentRegle[] = [];
  const vus = new Set<string>();
  for (const p of projets) {
    const cle = agentKey(p.path);
    if (vus.has(cle)) continue;
    vus.add(cle);
    const classeDetectee = detectProfileClass(p.name, p.path);
    const classe: ProfileClass = reglages.agents[cle]?.classe ?? classeDetectee;
    const r = resoudre(reglages, cle, classe);
    const { classe: _classe, ...ecarts } = reglages.agents[cle] ?? {};
    const contexte = dernierContexte(store, parDossier.get(cle) ?? []);
    agents.push({ cle, nom: p.name, chemin: p.path, classe, classeDetectee, ...r, aPart: Object.keys(ecarts).length > 0, ...(contexte ? { contexte } : {}) });
  }
  return { reglages, enService: enService(store, sessions), catalogue: catalogue(store, sessions), agents, conversationsGardees: gardees(store, ailleurs).length };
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

export function changerReglages(store: Store, projets: Project[], patch: ReglagesPatch, ailleurs: Ailleurs = nulPart): ChangementResultat {
  const cle = cles(store, projets);
  const avant = chargerReglages(store);
  const patchs = Object.entries(patch.agents ?? {}).map(([k, p]): [string, PatchAgent] => [cle(k), p]);
  // Une annulation (`conversations` présent) remet les choix, elle n'en lève aucun.
  const annule = patch.conversations !== undefined;
  const touches = annule ? new Map<string, Cases>() : touchees(patchs);
  const retours = store.ensemble(() => {
    garderReglages(store, patcher(avant, patch, cle));
    noterRepris(store, patchs.filter(([, a]) => a.modele !== undefined).map(([k]) => k));
    if (patch.conversations) remettre(store, patch.conversations);
    return leverAgents(store, touches, ailleurs);
  });
  const etat = etatReglages(store, projets, ailleurs);
  if (!touches.size) return etat;
  const annulation = { agents: Object.fromEntries(patchs.map(([k, p]) => [k, avantPatch(avant.agents[k], p)])), conversations: retours };
  return { ...etat, levees: retours.length, annulation };
}

/** « Les faire suivre » : lève tous les choix qui diffèrent des réglages. */
export function faireSuivre(store: Store, projets: Project[], ailleurs: Ailleurs = nulPart): SuivreResultat {
  const retours = store.ensemble(() => gardees(store, ailleurs).flatMap(({ session, cases }) => lever(store, session, cases) ?? []));
  return { etat: etatReglages(store, projets, ailleurs), suivies: retours.length, annulation: { conversations: retours } };
}

export function appliquerLot(store: Store, projets: Project[], lot: LotReglages, ailleurs: Ailleurs = nulPart): LotResultat {
  const cle = cles(store, projets);
  const avant = chargerReglages(store);
  const connus = catalogue(store, store.listSessions());
  const choisis = [...new Set(lot.agents.map(cle))];
  const ignores: LotResultat["ignores"] = [];
  const patchs: Record<string, PatchAgent> = {};
  const annulation: Record<string, PatchAgent> = {};
  for (const k of choisis) {
    const patch: PatchAgent = Object.fromEntries(Object.entries(lot.changements).filter(([, v]) => v !== undefined));
    const chemin = projets.find((p) => agentKey(p.path) === k);
    const classe = avant.agents[k]?.classe ?? detectProfileClass(chemin?.name ?? k, chemin?.path ?? k);
    const apres = resoudre(patcher(avant, { agents: { [k]: patch } }, (x) => x), k, classe);
    // Un effort que le modèle de cet agent ne propose pas ne s'écrit pas, et cela se dit.
    const propose = (modele: ModeleChoisi | null, effort: string): boolean => {
      const niveaux = modele ? connus[modele.service]?.efforts[modele.id] : undefined;
      return !niveaux || niveaux.some((n) => n.id === effort);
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
  return { etat: etatReglages(store, projets, ailleurs), annulation: { agents: annulation, conversations: retours }, levees: retours.length, ignores };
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
        : repris.includes(k)
          ? "un autre service a déjà donné le modèle de cet agent"
          : deja.has(k) || agents[k]?.modele
            ? "déjà réglé ici"
            : null;
    if (refus) {
      ignores.push({ cwd: d.cwd, provider: d.provider, raison: refus });
      continue;
    }
    agents[k] = { ...agents[k], modele: { service: d.provider, id: d.model } };
    repris.push(k);
  }
  if (repris.length) garderReglages(store, { ...reglages, agents });
  noterRepris(store, repris);
  return { etat: etatReglages(store, projets), repris, ignores };
}
