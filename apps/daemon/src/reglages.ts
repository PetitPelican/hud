// Les réglages par défaut des agents : ce qui s'applique à chacun, et d'où cela vient. Tout est pur ici ; la garde en
// base est dans `reglages-store.ts`. Quatre niveaux, le plus précis gagne : « Par défaut », le rôle (et la ligne
// Sous-agents), l'agent réglé à part, puis le choix fait à la main dans une conversation (tenu par `sessions.ts`).
import {
  type AgentContextOverride,
  type ContextPolicy,
  type ProfileClass,
} from "../../../packages/protocol/src/index.ts";
import type { LigneRole, ModeleChoisi, Origine, OrigineSous, PatchAgent, ReglageAgent, Reglages, ReglagesPatch } from "../../../packages/protocol/src/reglages.ts";

export const CLASSES = ["conseiller", "executant", "autre"] as const satisfies readonly ProfileClass[];
const CASES = ["modele", "effort", "plafond", "autocompact", "inactivite"] as const;
type Case = (typeof CASES)[number];
/** Les cases de l'ancienne politique de contexte, sous leur nom d'ici. */
const CONTEXTE = [
  ["plafond", "maxContextTokens"],
  ["autocompact", "autoCompact"],
  ["inactivite", "idleCompactMinutes"],
] as const;

const ligneSuit = (): LigneRole => ({ modele: "suit", effort: "suit", plafond: "suit", autocompact: "suit", inactivite: "suit" });

/** La valeur que portent le plus de rôles ; à égalité, celle de « Autres ». */
function commune<T>(policy: ContextPolicy, lire: (c: ContextPolicy["categories"]["autre"]) => T): T {
  const { autre, conseiller, executant } = policy.categories;
  const v = lire(conseiller);
  return v === lire(executant) ? v : lire(autre);
}

/**
 * La première ouverture : « Par défaut » reprend ce qui s'applique aujourd'hui, un rôle ne s'en écarte que là où il
 * s'en écartait déjà, et le modèle comme l'effort restent à chaque service. Rien ne change pour aucun agent.
 */
export function depuisPolitique(policy: ContextPolicy): Reglages {
  const defaut = {
    modele: null,
    effort: null,
    plafond: commune(policy, (c) => c.maxContextTokens),
    autocompact: commune(policy, (c) => c.autoCompact),
    inactivite: commune(policy, (c) => c.idleCompactMinutes ?? null),
  };
  const r: Reglages = { defaut, roles: { conseiller: ligneSuit(), executant: ligneSuit(), autre: ligneSuit() }, sousAgents: { modele: "suit", effort: "suit" }, agents: {} };
  return avecPolitique(r, policy);
}

/** La politique de contexte à l'ancienne : la même donnée, vue rôle par rôle. */
export function politique(r: Reglages): ContextPolicy {
  const categorie = (c: ProfileClass) => {
    const l = r.roles[c];
    return {
      maxContextTokens: l.plafond === "suit" ? r.defaut.plafond : l.plafond,
      autoCompact: l.autocompact === "suit" ? r.defaut.autocompact : l.autocompact,
      idleCompactMinutes: l.inactivite === "suit" ? r.defaut.inactivite : l.inactivite,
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
 * continue de suivre « Par défaut ») ; les agents reçoivent leur contexte en entier, leur modèle et leur effort restent.
 */
export function avecPolitique(r: Reglages, policy: ContextPolicy, cle: (k: string) => string = (k) => k): Reglages {
  const avant = politique(r);
  const roles = { ...r.roles };
  for (const c of CLASSES) {
    const ligne = { ...r.roles[c] };
    for (const [ici, ancien] of CONTEXTE) {
      const v = policy.categories[c][ancien];
      if (v === avant.categories[c][ancien]) continue;
      (ligne as Record<string, unknown>)[ici] = v === r.defaut[ici] ? "suit" : v;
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

type Valeur<T> = { valeur: T; origine: Origine };
type ValeurSous<T> = { valeur: T | "agent" | null; origine: OrigineSous };

export type Resolu = {
  modele: Valeur<ModeleChoisi | null>;
  effort: Valeur<string | null>;
  plafond: Valeur<number | null>;
  autocompact: Valeur<boolean>;
  inactivite: Valeur<number | null>;
  sousModele: ValeurSous<ModeleChoisi>;
  sousEffort: ValeurSous<string>;
};

/**
 * Ce qui s'applique à un agent. `classe` : son rôle (celui choisi, sinon le détecté) ; `null` pour une conversation
 * sans dossier d'agent, qui ne suit que « Par défaut ».
 */
export function resoudre(r: Reglages, cle: string | null, classe: ProfileClass | null): Resolu {
  const agent: ReglageAgent = (cle && r.agents[cle]) || {};
  const role = classe ? r.roles[classe] : null;
  const lire = <K extends Case>(k: K): Valeur<Reglages["defaut"][K]> => {
    type V = Reglages["defaut"][K];
    if (agent[k] !== undefined) return { valeur: agent[k] as V, origine: "agent" };
    if (role && role[k] !== "suit") return { valeur: role[k] as V, origine: "role" };
    const d = r.defaut[k];
    // Modèle et effort jamais touchés : chaque service garde le sien.
    const libre = (k === "modele" || k === "effort") && d === null;
    return { valeur: d, origine: libre ? "service" : "defaut" };
  };
  const sous = <T>(a: T | "agent" | undefined, regle: T | "agent" | "suit", defaut: T | null): ValeurSous<T> => {
    if (a !== undefined) return { valeur: a, origine: "agent" };
    if (regle !== "suit") return { valeur: regle as T | "agent", origine: "regle" };
    return defaut === null ? { valeur: null, origine: "service" } : { valeur: defaut, origine: "defaut" };
  };
  return {
    modele: lire("modele"),
    effort: lire("effort"),
    plafond: lire("plafond"),
    autocompact: lire("autocompact"),
    inactivite: lire("inactivite"),
    sousModele: sous(agent.sousModele, r.sousAgents.modele, r.defaut.modele),
    sousEffort: sous(agent.sousEffort, r.sousAgents.effort, r.defaut.effort),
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

/** Une case à `"suit"` sur un agent s'efface : absente, elle suit. */
function patcherAgent(a: ReglageAgent, p: PatchAgent): ReglageAgent {
  const out: Record<string, unknown> = { ...a };
  for (const [k, v] of Object.entries(p)) {
    if (v === undefined) continue;
    if (v === "suit") delete out[k];
    else out[k] = v;
  }
  return out as ReglageAgent;
}

const definis = <T extends object>(o: T): Partial<T> => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as Partial<T>;

/** Applique un changement ; `cle` ramène un chemin à la clé de l'agent. Ne touche pas à `r`. */
export function patcher(r: Reglages, p: ReglagesPatch, cle: (k: string) => string): Reglages {
  const roles = { ...r.roles };
  for (const c of CLASSES) if (p.roles?.[c]) roles[c] = { ...roles[c], ...definis(p.roles[c]!) };
  const agents = { ...r.agents };
  for (const [k, v] of Object.entries(p.agents ?? {})) agents[cle(k)] = patcherAgent(agents[cle(k)] ?? {}, v);
  return { defaut: { ...r.defaut, ...definis(p.defaut ?? {}) }, roles, sousAgents: { ...r.sousAgents, ...definis(p.sousAgents ?? {}) }, agents: sansVides(agents) };
}
