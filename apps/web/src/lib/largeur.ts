// La largeur du panneau de droite (Suivi, Fichiers, Diff, Terminal) : une seule,
// partagée par les quatre sections, réglable à la souris et gardée d'une ouverture
// à l'autre. Fonctions pures : la borne et la lecture de ce qui est gardé.

/** La clé du réglage gardé dans le navigateur. */
export const CLE_LARGEUR = "hud.panneauW";
/** La variable CSS que lisent les quatre panneaux. */
export const VAR_LARGEUR = "--panneau-w";
/** Plus étroit, les cartes du Suivi se tassent. */
export const LARGEUR_MIN = 280;
/** Ce que la conversation garde toujours, quelle que soit la largeur du panneau. */
export const RESTE_CONVERSATION = 420;

/** La largeur permise pour une fenêtre donnée : jamais sous le minimum, jamais au point d'écraser la conversation. */
export function bornePanneau(px: number, fenetre: number): number {
  const max = Math.max(LARGEUR_MIN, Math.min(Math.round(fenetre * 0.7), fenetre - RESTE_CONVERSATION));
  return Math.min(max, Math.max(LARGEUR_MIN, Math.round(px)));
}

/** La largeur gardée, ou rien : une valeur absente, illisible ou sous le minimum laisse la largeur par défaut. */
export function lisLargeur(gardee: string | null): number | null {
  if (gardee === null || gardee.trim() === "") return null;
  const n = Number(gardee);
  return Number.isFinite(n) && n >= LARGEUR_MIN ? Math.round(n) : null;
}

/** Ce que le nom garde dans l'en-tête, avant de se couper (Designer, 30/12). */
export const NOM_MIN = 80;
/**
 * Le premier degré de resserrement où l'en-tête tient et où le nom garde sa place. `essai` pose un degré et rend ce qui
 * se mesure alors ; le dernier degré est pris faute de mieux.
 */
export function degreEntete(dernier: number, essai: (degre: number) => { deborde: boolean; nom: number; voulu: number }): number {
  for (let d = 0; d < dernier; d++) {
    const m = essai(d);
    if (!m.deborde && m.nom >= Math.min(NOM_MIN, m.voulu)) return d;
  }
  essai(dernier);
  return dernier;
}

/** Des éléments d'une rangée qui passe à la ligne : vrai quand l'un commence sous la fin d'un autre. Un élément masqué ne compte pas. */
export function surPlusieursRangs(elements: Iterable<{ getBoundingClientRect: () => { top: number; bottom: number; height: number } }>): boolean {
  const boites = Array.from(elements, (e) => e.getBoundingClientRect()).filter((b) => b.height > 0);
  return boites.length > 1 && Math.max(...boites.map((b) => b.top)) >= Math.min(...boites.map((b) => b.bottom));
}
