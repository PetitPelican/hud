// Un poste distant qui ne s'ouvre pas : son état, et les mots de l'écran (forme de Designer, 29/12/2026).
import { CAUSES_POSTE, type CausePoste, type EtatReseau } from "../../../../packages/protocol/src/reseau.ts";

export type { CausePoste };
/** `null` : le poste choisi est ouvert, ou c'est celui-ci. */
export type EtatPoste = { etat: "connexion" } | { etat: "refus"; cause: CausePoste; detail: string } | null;

/** Une panne qui peut passer seule ; un jeton ou un accès refusé, un réseau éteint demandent un geste. */
export const passagere = (cause: CausePoste): boolean => ["injoignable", "autre", "hors-ligne", "non-publie", "muet"].includes(cause);

/** Le code donné par le service ; sans lui (un service d'avant, une panne ici), on ne prétend pas savoir. */
export const lireCause = (v: unknown): CausePoste => (CAUSES_POSTE.includes(v as CausePoste) ? (v as CausePoste) : "autre");

/** La commande qui publie un HUD sur le réseau privé, à taper sur le poste distant. */
export const PUBLIER = "tailscale serve --bg 4400";

export function direPoste(cause: CausePoste, nom: string, detail = ""): { titre: string; texte: string } {
  if (cause === "jeton") return { titre: `${nom} refuse le jeton enregistré`, texte: `Colle le jeton actuel de ce poste. Il se trouve sur ${nom}, dans le dossier de données de HUD.` };
  if (cause === "injoignable") return { titre: `${nom} ne répond pas`, texte: "Il est peut-être éteint, en veille ou hors réseau." };
  if (cause === "acces") return { titre: `L'accès protégé de ${nom} refuse HUD`, texte: "Le poste est derrière un accès protégé. Vérifie son identifiant et son secret." };
  if (cause === "reseau-eteint") return { titre: `Le réseau privé n'est pas connecté`, texte: `${nom} se joint par ce réseau.` };
  if (cause === "hors-ligne") return { titre: `${nom} est hors ligne sur le réseau privé`, texte: "Allume ce poste et vérifie qu'il est connecté au même réseau privé." };
  if (cause === "non-publie") return { titre: `HUD n'est pas publié sur ${nom}`, texte: `${nom} répond sur le réseau privé. Sur ce poste, lance HUD, puis dans un terminal : ${PUBLIER}` };
  if (cause === "muet") return { titre: `HUD ne répond pas sur ${nom}`, texte: `${nom} est en ligne sur le réseau privé, mais rien ne revient. Il est peut-être en veille, ou une règle du réseau ou un pare-feu bloque HUD.` };
  return { titre: `${nom} ne s'ouvre pas`, texte: detail || "Sa réponse n'est pas celle attendue." };
}

export const ETAPES_RESEAU = ["Téléchargement", "Vérification", "Connexion", "Relié"] as const;
export const RANG_RESEAU: Partial<Record<EtatReseau["phase"], number>> = { telechargement: 0, verification: 1, demarrage: 2, lien: 2, approbation: 2, relie: 3 };

const phrase = (m: string) => m.charAt(0).toUpperCase() + m.slice(1) + (/[.!?…]$/.test(m) ? "" : ".");

/** La page d'un poste du réseau privé, au fil de la connexion : le titre dit l'état du moment (forme de Designer, 30/12/2026). */
export function direReseau(e: EtatReseau, nom: string): { titre: string; texte: string; geste: "relier" | "reessayer" | "annuler" | null } {
  switch (e.phase) {
    case "eteint":
      return { titre: `${nom} est sur ton réseau privé`, texte: "HUD télécharge le programme officiel, sans rien installer sur ce PC. Le poste s'ouvrira ensuite tout seul.", geste: "relier" };
    case "erreur":
      return { titre: "Le réseau privé ne s'est pas relié", texte: phrase(e.message ?? "La connexion s'est arrêtée."), geste: "reessayer" };
    case "telechargement":
      return { titre: "Connexion au réseau privé", texte: e.progres === undefined ? "Téléchargement du programme officiel…" : `Téléchargement du programme officiel, ${Math.floor(e.progres * 100)} %.`, geste: "annuler" };
    case "verification":
      return { titre: "Connexion au réseau privé", texte: "Vérification de l'empreinte et de la signature du programme.", geste: "annuler" };
    case "demarrage":
      return { titre: "Connexion au réseau privé", texte: "Démarrage…", geste: "annuler" };
    case "lien":
      return { titre: "Connecte ce PC avec ton compte", texte: "La connexion se fait dans ton navigateur. Le poste s'ouvrira ensuite ici.", geste: "annuler" };
    case "approbation":
      return { titre: "Ce PC attend ton approbation", texte: "Approuve-le dans la console d'administration de ton réseau. Le poste s'ouvrira ensuite ici.", geste: "annuler" };
    case "arret":
      return { titre: "Extinction du réseau privé", texte: "Un instant…", geste: null };
    case "installe":
    case "relie":
      return { titre: "Réseau privé relié", texte: `Ouverture de ${nom}.`, geste: null };
  }
}

/** Le point d'un poste pas encore ouvert : gris éteint, ambre pendant la connexion, rouge après un échec. */
export type PointPoste = "eteint" | "connexion" | "ouverture" | "echec";
export function pointPoste(poste: NonNullable<EtatPoste>, reseau: EtatReseau["phase"] | null): PointPoste {
  if (poste.etat === "connexion") return "ouverture";
  // Relié et pourtant pas ouvert : la page l'a déjà rouvert une fois, c'est un échec.
  if (poste.cause !== "reseau-eteint" || reseau === "erreur" || reseau === "relie" || reseau === "installe") return "echec";
  return reseau === null || reseau === "eteint" || reseau === "arret" ? "eteint" : "connexion";
}
