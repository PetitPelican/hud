// Un poste distant qui ne s'ouvre pas : son état, et les mots de l'écran (forme de Designer, 29/12/2026).
import { CAUSES_POSTE, type CausePoste } from "../../../../packages/protocol/src/reseau.ts";

export type { CausePoste };
/** `null` : le poste choisi est ouvert, ou c'est celui-ci. */
export type EtatPoste = { etat: "connexion" } | { etat: "refus"; cause: CausePoste; detail: string } | null;

/** Le code donné par le service ; sans lui (un service d'avant, une panne ici), on ne prétend pas savoir. */
export const lireCause = (v: unknown): CausePoste => (CAUSES_POSTE.includes(v as CausePoste) ? (v as CausePoste) : "autre");

/** La commande qui publie un HUD sur le réseau privé, à taper sur le poste distant. */
export const PUBLIER = "tailscale serve --bg 4400";

export function direPoste(cause: CausePoste, nom: string, detail = ""): { titre: string; texte: string } {
  if (cause === "jeton") return { titre: `${nom} refuse le jeton enregistré`, texte: `Colle le jeton actuel de ce poste. Il se trouve sur ${nom}, dans le dossier de données de HUD.` };
  if (cause === "injoignable") return { titre: `${nom} ne répond pas`, texte: "Il est peut-être éteint, en veille ou hors réseau." };
  if (cause === "acces") return { titre: `L'accès protégé de ${nom} refuse HUD`, texte: "Le poste est derrière un accès protégé. Vérifie son identifiant et son secret." };
  if (cause === "reseau-eteint") return { titre: `Le réseau privé n'est pas connecté`, texte: `${nom} se joint par le réseau privé : allume-le dans Réglages, Accès distant.` };
  if (cause === "hors-ligne") return { titre: `${nom} est hors ligne sur le réseau privé`, texte: "Allume ce poste et vérifie qu'il est connecté au même réseau privé." };
  if (cause === "non-publie") return { titre: `HUD n'est pas publié sur ${nom}`, texte: `${nom} répond sur le réseau privé. Sur ce poste, lance HUD, puis dans un terminal : ${PUBLIER}` };
  return { titre: `${nom} ne s'ouvre pas`, texte: detail || "Sa réponse n'est pas celle attendue." };
}
