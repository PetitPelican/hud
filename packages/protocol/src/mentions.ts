// Les mots à ne jamais envoyer : la liste locale que le paquet lit avant tout envoi de la sauvegarde
// (`~/.claude/harnais-sauvegarde-mentions`). Ces mots sont sensibles : ils ne vont que du service à l'écran.
import { z } from "zod";

export const MENTIONS_MAX = 64 * 1024;

/** `absente` et `vide` bloquent l'envoi ; `illisible` aussi, et HUD ne l'écrase pas. Aucun mot ici. */
export const MentionsEtat = z.object({
  etat: z.enum(["absente", "vide", "ok", "illisible"]),
  mots: z.number(),
  /** Le fichier commence par une marque invisible (BOM) : le paquet ne reconnaît pas sa première ligne. */
  marque: z.boolean(),
  raison: z.string().nullable(),
});
export type MentionsEtat = z.infer<typeof MentionsEtat>;

/** Le fichier tel qu'il est, notes comprises ; `version` : de quoi refuser d'écraser une liste changée ailleurs. */
export const MentionsTexte = z.object({ texte: z.string(), version: z.string() });
export type MentionsTexte = z.infer<typeof MentionsTexte>;

export const MentionsRequest = z.object({ texte: z.string().max(MENTIONS_MAX), version: z.string().max(80) });
export type MentionsRequest = z.infer<typeof MentionsRequest>;

// Les fins de ligne et les blancs de Python (`splitlines`, `strip`), qui lit la liste : ceux de JavaScript diffèrent.
const FIN_DE_LIGNE = /\r\n|[\n\r\v\f\x1c-\x1e\x85\u2028\u2029]/;
const BLANC = "[\\t\\n\\v\\f\\r \\x1c-\\x1f\\x85\\xa0\\u1680\\u2000-\\u200a\\u2028\\u2029\\u202f\\u205f\\u3000]";
const BORDS = new RegExp(`^${BLANC}+|${BLANC}+$`, "g");

/** Les mots comme le paquet les lit : une ligne chacun, sans les blancs autour ; ni les lignes vides ni les notes (`#`). */
export function motsDeListe(texte: string): string[] {
  return texte
    .split(FIN_DE_LIGNE)
    .map((l) => l.replace(BORDS, ""))
    .filter((l) => l !== "" && !l.startsWith("#"));
}
