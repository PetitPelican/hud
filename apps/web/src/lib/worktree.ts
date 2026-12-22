// La copie isolée d'une session, côté écran : ce qu'il reste à faire de son
// travail (valider, pousser, proposer la fusion), dit en clair.
import type { GitState, WorktreeInfo } from "../../../../packages/protocol/src/index.ts";

export type Standing = NonNullable<GitState["worktree"]>;

/**
 * Le geste suivant : valider ce qui est modifié ; puis pousser la branche ;
 * puis plus rien, la branche est chez l'hébergeur. « local » : des commits, mais
 * aucun dépôt distant où les pousser. « rien » : la copie n'a encore rien de plus que sa base.
 */
export type Step = "commit" | "publish" | "published" | "local" | "nothing";

export function nextStep(s: Standing): Step {
  if (s.dirty > 0) return "commit";
  // Sans base connue on ne sait pas compter l'avance : on laisse pousser, git dira s'il n'y a rien.
  if (s.ahead === 0) return "nothing";
  if (!s.remote) return "local";
  return s.unpushed === 0 ? "published" : "publish";
}

const plural = (n: number, one: string, many: string) => `${n} ${n > 1 ? many : one}`;

/** Où en est la copie, en une ligne. */
export function standingText(w: Pick<WorktreeInfo, "base">, s: Standing): string {
  const parts: string[] = [];
  if (s.dirty > 0) parts.push(plural(s.dirty, "fichier à valider", "fichiers à valider"));
  if (s.ahead !== null && s.ahead > 0) parts.push(plural(s.ahead, "commit", "commits") + " de plus que " + (w.base ?? "le départ"));
  if (s.ahead === 0 && s.dirty === 0) parts.push("rien de plus que " + (w.base ?? "le départ"));
  if (s.remote && s.ahead !== 0) parts.push(s.unpushed === null ? "jamais poussée" : s.unpushed === 0 ? "poussée" : plural(s.unpushed, "commit à pousser", "commits à pousser"));
  return parts.join(" · ");
}

/** Le message proposé pour valider : le titre de la session, sur une ligne. */
export function commitHint(title: string): string {
  return title.replace(/\s+/g, " ").trim().slice(0, 72);
}
