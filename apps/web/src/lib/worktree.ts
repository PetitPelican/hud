// La copie isolée d'une session, côté écran : où en est son travail, dit en clair.
import type { GitState, WorktreeInfo } from "../../../../packages/protocol/src/index.ts";

export type Standing = NonNullable<GitState["worktree"]>;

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
