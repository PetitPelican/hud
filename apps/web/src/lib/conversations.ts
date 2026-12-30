// Les conversations, à part des onglets de travail : ce que dit leur ligne en bas de la barre, et où « Retour aux agents » ramène.
import type { SessionSummary } from "../../../../packages/protocol/src/index.ts";
import type { Tab } from "./store.ts";

/** Les onglets de travail, ceux de la pastille ; les conversations n'en sont pas. */
export const ONGLETS_TRAVAIL = ["code", "pages", "atelier"] as const satisfies readonly Tab[];
export type OngletTravail = (typeof ONGLETS_TRAVAIL)[number];

export const estTravail = (t: unknown): t is OngletTravail => (ONGLETS_TRAVAIL as readonly unknown[]).includes(t);

/** Combien de conversations, et combien attendent l'humain (une autorisation, une question). Les archivées ne comptent pas. */
export function resumeConversations(sessions: Record<string, SessionSummary>): { total: number; attente: number } {
  const vivantes = Object.values(sessions).filter((s) => s.kind === "chat" && !s.archived);
  return { total: vivantes.length, attente: vivantes.filter((s) => s.status === "waiting_permission" || s.status === "waiting_question").length };
}

export function phraseAttente(n: number): string {
  return n === 1 ? "Une conversation t'attend" : `${n} conversations t'attendent`;
}
