// Où en est l'agent ouvert, en étapes : les vagues du plan qu'il suit, sinon les étapes de la tâche en cours (l'humain, 31/12).
import type { Plan, PlanPoint } from "../../../../packages/protocol/src/plan.ts";
import type { TodoLigne } from "../../../../packages/protocol/src/todo.ts";
import { planEnCours, points } from "./plan-projet.ts";

/** `livre` : fait, il reste à le vérifier. */
export type Jalon = { titre: string; etat: "fait" | "livre" | "ici" | "suite" };
/** `fait` compte aussi ce qui reste à vérifier : le point le dit par sa couleur. */
export type Avancement = { de: "plan" | "todo"; titre: string; jalons: Jalon[]; fait: number };

const comptes = (l: readonly PlanPoint[]) => l.filter((p) => p.etat !== "abandonne");

function jalon(titre: string, l: readonly PlanPoint[]): Jalon {
  if (l.every((p) => p.etat === "verifie")) return { titre, etat: "fait" };
  if (l.every((p) => p.etat === "verifie" || p.etat === "livre")) return { titre, etat: "livre" };
  return { titre, etat: l.some((p) => p.etat === "en-cours") ? "ici" : "suite" };
}

const fini = (j: Jalon) => j.etat === "fait" || j.etat === "livre";

function rendre(de: Avancement["de"], titre: string, jalons: Jalon[]): Avancement {
  // Rien d'annoncé en cours : on en est à la première étape qui reste.
  const k = jalons.some((j) => j.etat === "ici") ? -1 : jalons.findIndex((j) => j.etat === "suite");
  return { de, titre, jalons: jalons.map((j, i) => (i === k ? { ...j, etat: "ici" } : j)), fait: jalons.filter(fini).length };
}

/** `null` : rien en cours, ou rien qui se compte en étapes. */
export function avancement(suite: readonly Plan[], lignes: readonly TodoLigne[]): Avancement | null {
  const plan = suite[planEnCours(suite)];
  if (plan && points(plan).length) {
    const vagues = plan.vagues.filter((v) => comptes(v.points).length);
    // Une seule vague : ses points sont les étapes.
    const jalons = vagues.length > 1 ? vagues.map((v) => jalon(v.titre.replace(/^(vague|étape|phase|lot)\s*\d+\s*[—–:-]\s*/i, "") || v.titre, comptes(v.points))) : comptes(points(plan)).map((p) => jalon(p.titre, [p]));
    return rendre("plan", plan.titre || "Plan", jalons);
  }
  const l = lignes.find((x) => x.s === "cours");
  if (!l?.etapes?.length || l.etapes.every((e) => e.etat === "fait")) return null;
  return rendre("todo", l.t, l.etapes.map((e) => ({ titre: e.titre, etat: e.etat === "a-faire" ? "suite" : e.etat })));
}
