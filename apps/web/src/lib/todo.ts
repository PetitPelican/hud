// « À faire » côté écran : ce qui se montre à partir des lignes du service, et où tombe une tâche déplacée.
import type { TodoLigne } from "../../../../packages/protocol/src/todo.ts";
import type { PlanEntry } from "../../../../packages/protocol/src/index.ts";

/** La tâche en cours synthétisée depuis la liste de la session, quand la todo n'en désigne aucune. */
export const DE_SESSION = "session";

/**
 * La liste que l'agent tient dans la session, tant qu'il lui reste une ligne, donne les étapes de « Maintenant » ;
 * sinon elles viennent du parcours.
 */
export function avecListe(lignes: TodoLigne[], plan: PlanEntry[] | null): TodoLigne[] {
  if (!plan?.some((p) => p.status !== "completed")) return lignes;
  let k = plan.findIndex((p) => p.status === "in_progress");
  if (k < 0) k = plan.findIndex((p) => p.status !== "completed");
  const etapes = plan.map((p, i) => ({ titre: p.title, etat: p.status === "completed" ? ("fait" as const) : i === k ? ("ici" as const) : ("a-faire" as const) }));
  if (lignes.some((l) => l.s === "cours")) return lignes.map((l) => (l.s === "cours" ? { ...l, etapes, n: k + 1 } : l));
  return [...lignes, { cle: DE_SESSION, s: "cours", c: ">", t: plan[k]!.title, d: "", fin: "", etapes, n: k + 1 }];
}

/** Les lignes par état, dans l'ordre du fichier. */
export function parEtat(lignes: TodoLigne[]): Record<TodoLigne["s"], TodoLigne[]> {
  const out: Record<TodoLigne["s"], TodoLigne[]> = { attend: [], cours: [], suite: [], comm: [], fini: [] };
  for (const l of lignes) out[l.s].push(l);
  return out;
}

/**
 * Devant quelle tâche poser la `depart`-ième d'« Ensuite » pour qu'elle arrive au rang `arrivee` des `montrees`
 * premières : la clé de celle qui la suivra, `null` pour la fin de la suite. `undefined` : elle ne bouge pas.
 */
export function avantDe(suite: string[], depart: number, arrivee: number): string | null | undefined {
  if (arrivee === depart || arrivee < 0 || arrivee >= suite.length) return undefined;
  const autres = suite.filter((_, i) => i !== depart);
  return autres[arrivee] ?? null;
}
