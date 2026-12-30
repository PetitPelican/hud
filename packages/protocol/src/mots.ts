// Les mots que plusieurs côtés de HUD écrivent pareil : service, écran et app de bureau.

/** « 1 règle bloquée », « 3 règles bloquées » : le nombre et son mot accordé (zéro reste au singulier). */
export const pluriel = (n: number, un: string, plusieurs = `${un}s`): string => `${n} ${n > 1 ? plusieurs : un}`;
