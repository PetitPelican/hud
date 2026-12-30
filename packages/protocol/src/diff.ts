/** Les lignes ajoutées et retirées d'un diff, bouts communs du début et de la fin mis à part. */
export function compteDiff(d: { oldText: string | null; newText: string }): { plus: number; moins: number } {
  const a = d.oldText ? d.oldText.split("\n") : [];
  const b = d.newText ? d.newText.split("\n") : [];
  let tete = 0;
  while (tete < a.length && tete < b.length && a[tete] === b[tete]) tete++;
  let queue = 0;
  while (queue < a.length - tete && queue < b.length - tete && a[a.length - 1 - queue] === b[b.length - 1 - queue]) queue++;
  return { plus: b.length - tete - queue, moins: a.length - tete - queue };
}
