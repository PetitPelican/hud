// Les réglages par défaut des agents : ce qui s'applique à chacun, et d'où cela vient. Tout est pur ici ; la garde en
// base est dans `reglages-store.ts`. Quatre niveaux, le plus précis gagne, moteur par moteur : le moteur (ou « Tous les
// rôles » pour le contexte), le rôle, l'agent réglé à part, puis le choix fait à la main dans une conversation (tenu
// par `sessions.ts`).
import {
  type AgentContextOverride,
  type Choice,
  type ContextPolicy,
  type ProfileClass,
  type ProviderId,
} from "../../../packages/protocol/src/index.ts";
import { matchChoice } from "./normalize.ts";
import type { LigneMoteur, LigneRole, ModeleChoisi, Origine, PatchAgent, PatchRole, ReglageAgent, Reglages, ReglagesPatch, ReglagesV1 } from "../../../packages/protocol/src/reglages.ts";

export const MOTEURS = ["claude", "antigravity", "opencode"] as const satisfies readonly ProviderId[];
export const CLASSES = ["conseiller", "executant", "autre"] as const satisfies readonly ProfileClass[];
/** Les cases de l'ancienne politique de contexte, sous leur nom d'ici. */
const CONTEXTE = [
  ["plafond", "maxContextTokens"],
  ["autocompact", "autoCompact"],
  ["inactivite", "idleCompactMinutes"],
] as const;

const ligneMoteur = (): LigneMoteur => ({ modele: null, effort: null, sousModele: null, sousEffort: null, autorisations: null });
const ligneSuit = (): LigneRole => ({ modeles: {}, effort: "suit", plafond: "suit", autocompact: "suit", inactivite: "suit" });

/** La valeur que portent le plus de rôles ; à égalité, celle de « Autres ». */
function commune<T>(policy: ContextPolicy, lire: (c: ContextPolicy["categories"]["autre"]) => T): T {
  const { autre, conseiller, executant } = policy.categories;
  const v = lire(conseiller);
  return v === lire(executant) ? v : lire(autre);
}

/**
 * La première ouverture : « Tous les rôles » reprend ce qui s'applique aujourd'hui, un rôle ne s'en écarte que là où il
 * s'en écartait déjà, et le modèle comme l'effort restent à chaque moteur. Rien ne change pour aucun agent.
 */
export function depuisPolitique(policy: ContextPolicy): Reglages {
  const tous = {
    plafond: commune(policy, (c) => c.maxContextTokens),
    autocompact: commune(policy, (c) => c.autoCompact),
    inactivite: commune(policy, (c) => c.idleCompactMinutes ?? null),
  };
  const r: Reglages = { nouveaux: null, moteurs: { claude: ligneMoteur(), antigravity: ligneMoteur(), opencode: ligneMoteur() }, tous, roles: { conseiller: ligneSuit(), executant: ligneSuit(), autre: ligneSuit() }, agents: {} };
  return avecPolitique(r, policy);
}

/**
 * Les réglages d'avant, moteur par moteur : le modèle va au sien, l'effort valait pour tous. Des sous-agents, seul
 * Claude recevait le réglage : lui seul le reprend.
 */
export function depuisV1(v: ReglagesV1): Reglages {
  const { modele, effort, ...tous } = v.defaut;
  const moteurs = { claude: ligneMoteur(), antigravity: ligneMoteur(), opencode: ligneMoteur() };
  for (const m of MOTEURS) moteurs[m] = { ...moteurs[m], effort, modele: modele?.service === m ? modele.id : null };
  const sous = v.sousAgents.modele === "suit" ? modele : v.sousAgents.modele;
  moteurs.claude.sousModele = sous === "agent" ? sous : sous?.service === "claude" ? sous.id : null;
  moteurs.claude.sousEffort = v.sousAgents.effort === "suit" ? effort : v.sousAgents.effort;
  const role = ({ modele: m, ...reste }: ReglagesV1["roles"]["autre"]): LigneRole => ({ ...reste, modeles: m === "suit" ? {} : { [m.service]: m.id } });
  const agents = Object.fromEntries(
    Object.entries(v.agents).map(([cle, { modele: m, sousModele: s, ...reste }]): [string, ReglageAgent] => [
      cle,
      {
        ...reste,
        ...(m ? { modeles: { [m.service]: m.id } } : {}),
        ...(s ? { sousModeles: s === "agent" ? { claude: s } : { [s.service]: s.id } } : {}),
      },
    ]),
  );
  return { nouveaux: modele?.service ?? null, moteurs, tous, roles: { conseiller: role(v.roles.conseiller), executant: role(v.roles.executant), autre: role(v.roles.autre) }, agents };
}

/** La politique de contexte à l'ancienne : la même donnée, vue rôle par rôle. */
export function politique(r: Reglages): ContextPolicy {
  const categorie = (c: ProfileClass) => {
    const l = r.roles[c];
    return {
      maxContextTokens: l.plafond === "suit" ? r.tous.plafond : l.plafond,
      autoCompact: l.autocompact === "suit" ? r.tous.autocompact : l.autocompact,
      idleCompactMinutes: l.inactivite === "suit" ? r.tous.inactivite : l.inactivite,
    };
  };
  const agents: ContextPolicy["agents"] = {};
  for (const [cle, a] of Object.entries(r.agents)) {
    const o: AgentContextOverride = {
      ...(a.classe ? { profileClass: a.classe } : {}),
      ...(a.plafond !== undefined ? { maxContextTokens: a.plafond } : {}),
      ...(a.autocompact !== undefined ? { autoCompact: a.autocompact } : {}),
      ...(a.inactivite !== undefined ? { idleCompactMinutes: a.inactivite } : {}),
    };
    if (Object.keys(o).length) agents[cle] = o;
  }
  return { categories: { conseiller: categorie("conseiller"), executant: categorie("executant"), autre: categorie("autre") }, agents };
}

/**
 * Écrit une politique à l'ancienne dans les réglages. Une case de rôle qui n'a pas bougé reste comme elle est (elle
 * continue de suivre « Tous les rôles ») ; les agents reçoivent leur contexte en entier, leur modèle et leur effort restent.
 */
export function avecPolitique(r: Reglages, policy: ContextPolicy, cle: (k: string) => string = (k) => k): Reglages {
  const avant = politique(r);
  const roles = { ...r.roles };
  for (const c of CLASSES) {
    const ligne = { ...r.roles[c] };
    for (const [ici, ancien] of CONTEXTE) {
      const v = policy.categories[c][ancien];
      if (v === avant.categories[c][ancien]) continue;
      (ligne as Record<string, unknown>)[ici] = v === r.tous[ici] ? "suit" : v;
    }
    roles[c] = ligne;
  }
  const agents: Reglages["agents"] = {};
  for (const [k, a] of Object.entries(r.agents)) {
    const { classe: _c, plafond: _p, autocompact: _a, inactivite: _i, ...reste } = a;
    agents[k] = reste;
  }
  for (const [k, o] of Object.entries(policy.agents)) {
    agents[cle(k)] = {
      ...agents[cle(k)],
      ...(o.profileClass ? { classe: o.profileClass } : {}),
      ...(o.maxContextTokens !== undefined ? { plafond: o.maxContextTokens } : {}),
      ...(o.autoCompact !== undefined && o.autoCompact !== null ? { autocompact: o.autoCompact } : {}),
      ...(o.idleCompactMinutes !== undefined ? { inactivite: o.idleCompactMinutes } : {}),
    };
  }
  return { ...r, roles, agents: sansVides(agents) };
}

function sansVides(agents: Reglages["agents"]): Reglages["agents"] {
  return Object.fromEntries(Object.entries(agents).filter(([, a]) => Object.keys(a).length > 0));
}

const EFFORTS = ["none", "minimal", "low", "medium", "high", "xhigh", "max"];
/** Le niveau qui s'applique avec ces choix : celui demandé, sinon le plus proche en dessous ; `null` : aucun. */
export function effortPossible(voulu: string, choix: Choice[]): string | null {
  const exact = matchChoice(voulu, choix);
  if (exact) return exact;
  const rang = EFFORTS.indexOf(voulu.toLowerCase());
  const dessous = choix.map((c) => ({ id: c.id, r: EFFORTS.indexOf(c.id.toLowerCase()) })).filter((c) => c.r >= 0 && c.r < rang);
  return dessous.reduce<{ id: string; r: number } | null>((a, b) => (a && a.r >= b.r ? a : b), null)?.id ?? null;
}

type Valeur<T> = { valeur: T; origine: Origine };

export type Resolu = {
  service: ProviderId;
  modele: Valeur<ModeleChoisi | null>;
  effort: Valeur<string | null>;
  plafond: Valeur<number | null>;
  autocompact: Valeur<boolean>;
  inactivite: Valeur<number | null>;
  sousModele: Valeur<ModeleChoisi | "agent" | null>;
  sousEffort: Valeur<string | null>;
};

/**
 * Ce qui s'applique à un agent sur ce moteur. `classe` : son rôle (celui choisi, sinon le détecté) ; `null` pour une
 * conversation sans dossier d'agent, qui ne suit que le moteur et « Tous les rôles ».
 */
export function resoudre(r: Reglages, cle: string | null, classe: ProfileClass | null, service: ProviderId): Resolu {
  const agent: ReglageAgent = (cle && r.agents[cle]) || {};
  const role = classe ? r.roles[classe] : null;
  const moteur = r.moteurs[service];
  const contexte = <K extends keyof Reglages["tous"]>(k: K): Valeur<Reglages["tous"][K]> => {
    type V = Reglages["tous"][K];
    if (agent[k] !== undefined) return { valeur: agent[k] as V, origine: "agent" };
    if (role && role[k] !== "suit") return { valeur: role[k] as V, origine: "role" };
    return { valeur: r.tous[k], origine: "tous" };
  };
  /** Pas touchée au moteur : il garde la sienne. */
  const duMoteur = <T>(v: T | null): Valeur<T | null> => ({ valeur: v, origine: v === null ? "service" : "moteur" });
  const complet = (v: Valeur<string | null>): Valeur<ModeleChoisi | null> => ({ ...v, valeur: v.valeur === null ? null : { service, id: v.valeur } });
  const ici = agent.modeles?.[service];
  const duRole = role?.modeles[service];
  const modele: Valeur<string | null> = ici ? { valeur: ici, origine: "agent" } : duRole ? { valeur: duRole, origine: "role" } : duMoteur(moteur.modele);
  const effort: Valeur<string | null> = agent.effort ? { valeur: agent.effort, origine: "agent" } : role && role.effort !== "suit" ? { valeur: role.effort, origine: "role" } : duMoteur(moteur.effort);
  const sous: Valeur<string | null> = agent.sousModeles?.[service] ? { valeur: agent.sousModeles[service]!, origine: "agent" } : duMoteur(moteur.sousModele);
  return {
    service,
    modele: complet(modele),
    effort,
    plafond: contexte("plafond"),
    autocompact: contexte("autocompact"),
    inactivite: contexte("inactivite"),
    sousModele: sous.valeur === "agent" ? { valeur: "agent", origine: sous.origine } : complet(sous),
    sousEffort: agent.sousEffort ? { valeur: agent.sousEffort, origine: "agent" } : duMoteur(moteur.sousEffort),
  };
}

/**
 * Les variables qui portent le réglage des sous-agents à Claude Code. Mesuré avec la 2.1.355 : ce sont des défauts,
 * un sous-agent dont la fiche ou la demande nomme un modèle (ou la fiche un effort) garde le sien.
 */
export function sousAgentsEnv(v: Pick<Resolu, "sousModele" | "sousEffort">): Record<string, string> {
  const m = v.sousModele.valeur;
  const e = v.sousEffort.valeur;
  return {
    ...(m && m !== "agent" && m.service === "claude" ? { CLAUDE_CODE_SUBAGENT_MODEL: m.id } : {}),
    ...(e && e !== "agent" ? { CLAUDE_CODE_SUBAGENT_EFFORT: e } : {}),
  };
}

/** Une liste par moteur : `"suit"` retire celui du moteur, un moteur absent ne change pas. */
function parMoteur<T extends string>(avant: Partial<Record<ProviderId, T>> | undefined, patch: Partial<Record<ProviderId, T | "suit">>): Partial<Record<ProviderId, T>> {
  const out = { ...avant };
  for (const m of MOTEURS) {
    const v = patch[m];
    if (v === "suit") delete out[m];
    else if (v !== undefined) out[m] = v as T;
  }
  return out;
}

/** Une case à `"suit"` sur un agent s'efface : absente, elle suit. */
function patcherAgent(a: ReglageAgent, { modeles, sousModeles, ...cases }: PatchAgent): ReglageAgent {
  const out: Record<string, unknown> = { ...a };
  for (const [k, v] of Object.entries(cases)) {
    if (v === undefined) continue;
    if (v === "suit") delete out[k];
    else out[k] = v;
  }
  for (const [k, p] of [["modeles", modeles], ["sousModeles", sousModeles]] as const) {
    if (!p) continue;
    const l = parMoteur<string>(a[k], p);
    if (Object.keys(l).length) out[k] = l;
    else delete out[k];
  }
  return out as ReglageAgent;
}

function patcherRole(l: LigneRole, { modeles, ...cases }: PatchRole): LigneRole {
  return { ...l, ...definis(cases), modeles: modeles ? parMoteur(l.modeles, modeles) : l.modeles };
}

const definis = <T extends object>(o: T): Partial<T> => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as Partial<T>;

/** Applique un changement ; `cle` ramène un chemin à la clé de l'agent. Ne touche pas à `r`. */
export function patcher(r: Reglages, p: ReglagesPatch, cle: (k: string) => string): Reglages {
  const roles = { ...r.roles };
  for (const c of CLASSES) if (p.roles?.[c]) roles[c] = patcherRole(roles[c], p.roles[c]!);
  const moteurs = { ...r.moteurs };
  for (const m of MOTEURS) if (p.moteurs?.[m]) moteurs[m] = { ...moteurs[m], ...definis(p.moteurs[m]!) };
  const agents = { ...r.agents };
  for (const [k, v] of Object.entries(p.agents ?? {})) agents[cle(k)] = patcherAgent(agents[cle(k)] ?? {}, v);
  return { nouveaux: p.nouveaux === undefined ? r.nouveaux : p.nouveaux, moteurs, tous: { ...r.tous, ...definis(p.tous ?? {}) }, roles, agents: sansVides(agents) };
}
