// Ce qui est un agent, et les dossiers d'un agent. Un seul endroit en décide : l'écran ne fait que suivre.
// Rien n'est écrit dans le dossier d'un agent : « pas un agent » et les rattachements sont des réglages de HUD.
import { existsSync, readdirSync, statSync } from "node:fs";
import { basename, dirname, isAbsolute, join } from "node:path";
import type { GesteDossierRequest, HarnaisAgentStatus, Project } from "../../../packages/protocol/src/index.ts";
import { cheminReel, cleDossier, memeDossier } from "./dossier.ts";
import { isInsideRoots } from "./harnais.ts";

export const CLE_DOSSIERS = "dossiers_agents";

/** `rattaches` : le dossier rattaché, puis le dossier principal de l'agent à qui il appartient. */
export type GardeDossiers = { cotes: string[]; rattaches: Record<string, string> };

export function lireGarde(v: unknown): GardeDossiers {
  const g = (v ?? {}) as Partial<GardeDossiers>;
  const cotes = Array.isArray(g.cotes) ? g.cotes.filter((x): x is string => typeof x === "string") : [];
  const rattaches = g.rattaches && typeof g.rattaches === "object" ? Object.entries(g.rattaches).filter((e): e is [string, string] => typeof e[1] === "string") : [];
  return { cotes, rattaches: Object.fromEntries(rattaches) };
}

const estDossier = (p: string): boolean => {
  try {
    return statSync(p).isDirectory();
  } catch {
    return false;
  }
};

/** Des consignes à sa racine, et une mémoire. */
export const aMemoire = (dossier: string): boolean => ["brain", "fact", "mind"].some((n) => estDossier(join(dossier, n)));
export const estMembreDEquipe = (dossier: string): boolean => basename(dirname(dossier)).toLowerCase() === "agents";

/** La racine d'une équipe : elle porte `agents/<nom>` avec ses consignes. */
export function estRacineDEquipe(dossier: string): boolean {
  try {
    return readdirSync(join(dossier, "agents")).some((n) => existsSync(join(dossier, "agents", n, "CLAUDE.md")));
  } catch {
    return false;
  }
}

/** Le dossier principal de l'agent à qui celui-ci est rattaché. */
const principalDe = (dossier: string, garde: GardeDossiers): string | null => Object.entries(garde.rattaches).find(([d]) => memeDossier(d, dossier))?.[1] ?? null;

/** Les dossiers rattachés à l'agent de `principal` qui existent encore. */
export const rattachesDe = (principal: string, garde: GardeDossiers): string[] =>
  Object.entries(garde.rattaches)
    .filter(([d, p]) => memeDossier(p, principal) && estDossier(d))
    .map(([d]) => d)
    .sort((a, b) => a.localeCompare(b, "fr"));

/** Ce qu'on passe à l'agent à l'ouverture : absolus, présents, et sous les dossiers autorisés. */
export const dossiersEnPlus = (principal: string, garde: GardeDossiers, roots: string[]): string[] =>
  rattachesDe(principal, garde).filter((d) => isAbsolute(d) && isInsideRoots(d, roots));

/**
 * Pose sur chaque dossier ce que l'écran en montre. `conversations` : les dossiers où HUD tient ou a tenu une
 * conversation. Un rattachement à un dossier disparu ne compte plus : le rattaché redevient ce qu'il est.
 */
export function marquerAgents(agents: HarnaisAgentStatus[], conversations: string[], garde: GardeDossiers): HarnaisAgentStatus[] {
  const parle = new Set([...new Set(conversations)].map(cleDossier));
  const cotes = new Set(garde.cotes.map(cleDossier));
  return agents.map((a) => {
    const principal = principalDe(a.cwd, garde);
    const rattache = principal !== null && estDossier(principal);
    const misDeCote = cotes.has(cleDossier(a.cwd));
    const dossiers = rattachesDe(a.cwd, garde);
    const agent = a.hasClaudeMd && !estRacineDEquipe(a.cwd) && (aMemoire(a.cwd) || estMembreDEquipe(a.cwd) || parle.has(cleDossier(a.cwd)));
    return { ...a, estAgent: agent && !misDeCote && !rattache, ...(misDeCote ? { misDeCote } : {}), ...(dossiers.length ? { dossiers } : {}) };
  });
}

export class GesteRefuse extends Error {}

/** Un geste de l'humain sur ses dossiers ; rend le réglage à garder. Seuls les dossiers que HUD montre sont pris. */
export function faireGeste(garde: GardeDossiers, demande: GesteDossierRequest, projets: Project[], roots: string[]): GardeDossiers {
  const connu = (chemin: string): string => {
    const p = projets.find((x) => memeDossier(x.path, chemin));
    if (!p || !isInsideRoots(p.path, roots)) throw new GesteRefuse("HUD ne montre pas ce dossier.");
    return cheminReel(p.path);
  };
  const sans = (l: string[], d: string) => l.filter((x) => !memeDossier(x, d));
  const libre = (d: string) => Object.fromEntries(Object.entries(garde.rattaches).filter(([x]) => !memeDossier(x, d)));
  // Remettre et détacher défont : ils marchent même pour un dossier que HUD ne montre plus.
  if (demande.geste === "remettre") return { ...garde, cotes: sans(garde.cotes, demande.cwd) };
  if (demande.geste === "detacher") return { ...garde, rattaches: libre(demande.cwd) };
  const dossier = connu(demande.cwd);
  if (demande.geste === "ecarter") return { ...garde, cotes: [...sans(garde.cotes, dossier), dossier] };
  if (!demande.agent) throw new GesteRefuse("Choisis l'agent.");
  const agent = connu(demande.agent);
  if (memeDossier(agent, dossier)) throw new GesteRefuse("Un dossier ne se rattache pas à lui-même.");
  if (principalDe(agent, garde)) throw new GesteRefuse("Cet agent est lui-même rattaché à un autre : choisis celui-là.");
  // C'est un seul agent : les dossiers déjà rattachés à celui qui rejoint le suivent.
  const suivis = Object.fromEntries(Object.entries(libre(dossier)).map(([d, p]) => [d, memeDossier(p, dossier) ? agent : p]));
  return { cotes: sans(garde.cotes, dossier), rattaches: { ...suivis, [dossier]: agent } };
}

/** Après la Corbeille : ce dossier ne laisse ni mise de côté ni rattachement derrière lui. */
export function oublierDossier(garde: GardeDossiers, dossier: string): GardeDossiers {
  const autre = (x: string) => !memeDossier(x, dossier);
  return { cotes: garde.cotes.filter(autre), rattaches: Object.fromEntries(Object.entries(garde.rattaches).filter(([d, p]) => autre(d) && autre(p))) };
}
