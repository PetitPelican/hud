// « Redémarrer » un agent : quand le geste est offert, ce qu'il arrête, et ce qu'on en dit après.
import type { SessionSummary } from "../../../../packages/protocol/src/index.ts";

type Vue = Pick<SessionSummary, "status" | "sousAgents" | "outside" | "tasks">;

/** Pourquoi l'entrée est éteinte ; `null` : on peut redémarrer. */
export function raisonSansRedemarrage(sessions: Vue[]): string | null {
  if (sessions.some((s) => s.status === "waiting_question" || s.status === "waiting_permission")) return "Il attend ta réponse : réponds d'abord.";
  if (sessions.some((s) => s.status === "running")) return "Il travaille : attends la fin de son tour.";
  if (sessions.some((s) => s.sousAgents > 0)) return "Ses sous-agents travaillent encore.";
  if (sessions.some((s) => s.outside)) return "Il est ouvert dans un terminal : redémarre-le là-bas.";
  return null;
}

/** Ce que le redémarrage arrête en arrière-plan ; `null` : rien de connu. */
export function ceQuiSArrete(sessions: Vue[]): string | null {
  const titres = sessions.flatMap((s) => s.tasks ?? []).map((t) => t.title);
  if (!titres.length) return null;
  const reste = titres.length - 2;
  return `Arrête ce qui tourne en arrière-plan : ${titres.slice(0, 2).join(", ")}${reste > 0 ? ` et ${reste} autre${reste > 1 ? "s" : ""}` : ""}.`;
}

/** Ce que le service a répondu pour une session, ou pourquoi il a refusé. */
export type ReponseRedemarrage = { reprise: boolean; eteint?: true } | { erreur: string };

export function ditRedemarrage(nom: string, reponses: ReponseRedemarrage[]): string {
  const rates = reponses.flatMap((r) => ("erreur" in r ? [r.erreur] : []));
  if (rates.length) return `Redémarrage de ${nom} impossible : ${rates[0]}`;
  const faits = reponses.flatMap((r) => ("erreur" in r || r.eteint ? [] : [r]));
  if (!faits.length) return `${nom} est éteint : il prendra tout à son prochain message.`;
  if (faits.some((r) => !r.reprise)) return `${nom} a redémarré, mais sa conversation n'a pas pu être rouverte : il repart d'une neuve.`;
  return `${nom} a redémarré, sa conversation reprend.`;
}
