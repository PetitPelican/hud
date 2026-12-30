// Ce que l'écran dit de la liste des mots à ne jamais envoyer. Logique pure, testée telle quelle.
import { type MentionsEtat, motsDeListe } from "../../../../packages/protocol/src/mentions.ts";
import type { Entete } from "./sauvegarde.ts";

/** Sans au moins un mot lisible, le paquet refuse tout envoi. État inconnu (pas encore lu) : on ne bloque rien. */
export const envoiBloque = (m: MentionsEtat | null): boolean => m !== null && m.etat !== "ok";

/** L'en-tête de la Sauvegarde quand la liste bloque : « Envoyer » est éteint, et un état calme dit quoi faire. */
export function avecListe(t: Entete, m: MentionsEtat | null): Entete {
  if (!envoiBloque(m) || t.bouton?.geste !== "envoyer") return t;
  const bouton = { ...t.bouton, eteint: true };
  if (t.ton === "mauvais") return { ...t, bouton };
  return { ...t, ton: "attention", detail: "Rien ne peut partir sans ta liste de mots à ne jamais envoyer, ci-dessous.", bouton };
}

export function motsDits(n: number): string {
  return `${n} mot${n > 1 ? "s" : ""}`;
}

/** Sous la saisie : ce que le paquet retiendra, et les mots si courts qu'ils retiendraient trop. */
export function bilanSaisie(texte: string): { mots: number; courts: number } {
  const mots = motsDeListe(texte);
  return { mots: mots.length, courts: mots.filter((x) => [...x].length <= 2).length };
}
