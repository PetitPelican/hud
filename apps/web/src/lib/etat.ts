import type { SessionSummary } from "../../../../packages/protocol/src/index.ts";

/** L'état d'un agent dans les listes : pendant un compactage lancé par HUD, il est au repos, il ne travaille pour personne. */
export const etatListe = (s: Pick<SessionSummary, "status" | "compactage">): SessionSummary["status"] => (s.compactage && s.status === "running" ? "idle" : s.status);

/** La limite de son forfait l'a refusé, et rien ne l'a relancé depuis : il est arrêté. */
export const arretQuota = (s: Pick<SessionSummary, "status" | "compactage" | "sousAgents" | "halted">): boolean => s.halted === "limit" && etatListe(s) === "idle" && !(s.sousAgents > 0);

/** Son tour est fini, mais ses sous-agents travaillent encore pour lui : il n'a pas rendu la main. */
export const sousAgentsSeuls = (s: Pick<SessionSummary, "status" | "compactage" | "sousAgents">): boolean => etatListe(s) === "idle" && s.sousAgents > 0;
/** Il avance sans l'humain, lui ou ses sous-agents : la section, le signe et l'état d'un groupe replié disent la même chose. */
export const auTravail = (s: Pick<SessionSummary, "status" | "compactage" | "sousAgents">): boolean => etatListe(s) === "running" || sousAgentsSeuls(s);
