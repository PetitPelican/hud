// La pile de retour du guide : la flèche en tête ramène à l'écran d'avant, partout, premier lancement compris.

export type Vue = { v: "accueil" } | { v: "reponse" } | { v: "sommaire" } | { v: "page"; id: string };
/** Ce que le premier lancement montre en grand, par-dessus ses portes. */
export type VueGrande = { v: "besoin" } | Extract<Vue, { v: "sommaire" | "page" }>;

export const ACCUEIL: Vue = { v: "accueil" };

const meme = (a: { v: string; id?: string }, b: { v: string; id?: string }): boolean => a.v === b.v && a.id === b.id;

/** Un écran de plus sur la pile ; celui qu'on lit déjà ne s'empile pas sur lui-même. */
export function aller<T extends { v: string; id?: string }>(pile: T[], vue: T): T[] {
  const ici = pile.at(-1);
  return ici && meme(ici, vue) ? pile : [...pile, vue];
}
