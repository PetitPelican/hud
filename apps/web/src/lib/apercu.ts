// L'ouverture d'office d'un artefact (forme de Designer, 28/12) : quand l'agent montre un fichier, le panneau
// d'aperçu s'ouvre de lui-même, comme dans l'app Claude, mais seulement si rien n'est dérangé. Fonction pure.

export type Ouverture = "ouvrir" | "onglet" | null;

export type Contexte = {
  /** L'humain regarde cette session, fenêtre visible. */
  regarde: boolean;
  /** Ce qu'il est en train d'écrire dans cette session. */
  saisie: string;
  /** Les fichiers ouverts dans le panneau (vide : panneau fermé). */
  ouverts: readonly string[];
  /** Une ouverture d'office a déjà eu lieu pendant ce tour. */
  dejaCeTour: boolean;
  /** Il a fermé le panneau depuis son dernier message. */
  fermeDepuis: boolean;
};

/**
 * Ce qu'on fait d'un artefact qui arrive :
 * - « ouvrir » : panneau fermé, on l'ouvre dessus ;
 * - « onglet » : le panneau montre déjà un autre fichier, on ajoute un onglet sans y basculer ;
 * - rien : session hors écran, message en cours de saisie, déjà une ouverture ce tour-ci, panneau fermé par
 *   l'humain depuis son dernier message, ou fichier déjà ouvert. La carte dans le fil suffit.
 */
export function ouvertureArtefact(path: string, c: Contexte): Ouverture {
  if (!c.regarde || c.saisie.trim() || c.dejaCeTour || c.fermeDepuis) return null;
  if (!c.ouverts.length) return "ouvrir";
  return c.ouverts.includes(path) ? null : "onglet";
}
