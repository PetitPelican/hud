// L'état du réseau privé de HUD, tel que l'écran le montre. Le lien de connexion ne vit qu'en mémoire.
export type EtatReseau = {
  plateforme: "windows" | "autre";
  /** Le port du service : de quoi dire comment publier HUD. */
  portHud: number;
  /** La version du programme officiel que HUD télécharge (Windows). */
  version?: string;
  phase: "eteint" | "installe" | "telechargement" | "verification" | "demarrage" | "lien" | "approbation" | "relie" | "arret" | "erreur";
  /** Part téléchargée, de 0 à 1 ; absente tant qu'elle n'est pas connue. */
  progres?: number;
  lien?: string;
  nom?: string;
  port?: number;
  message?: string;
};

/** Le seul lien que HUD propose d'ouvrir : la page de connexion de Tailscale, hôte exact ; sinon `null`. */
export function lienDeConnexion(lien: string | undefined): string | null {
  if (!lien || !URL.canParse(lien)) return null;
  const u = new URL(lien);
  return u.protocol === "https:" && u.host === "login.tailscale.com" && !u.username && !u.password ? u.href : null;
}

/** Pourquoi un poste distant ne s'ouvre pas : un code, le même au service et à l'écran, qui a ses mots. */
export const CAUSES_POSTE = ["jeton", "injoignable", "acces", "autre", "reseau-eteint", "hors-ligne", "non-publie", "muet"] as const;
export type CausePoste = (typeof CAUSES_POSTE)[number];
/** Celles que seul un poste du réseau privé peut donner. */
export type CauseReseau = Extract<CausePoste, "reseau-eteint" | "hors-ligne" | "non-publie" | "muet">;

/** Le fil d'un poste qui refuse son jeton se ferme avec ce code : inutile de réessayer, il faut un autre jeton. */
export const JETON_REFUSE = 4403;
