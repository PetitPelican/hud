// Une réponse arrive par rafales : quelques mots d'un coup, puis plus rien pendant un tiers de seconde. Montrée telle
// quelle, elle avance par bonds. Ici elle s'écrit à un débit régulier, qui suit celui de l'agent avec un léger retard.

/** Le retard gardé pour enjamber les silences entre deux rafales. */
const RETARD_MS = 420;
/** Le temps que met le débit à changer : il ne saute pas d'une rafale à l'autre. */
const INERTIE_MS = 180;
/** Au moins ce débit (caractères par ms) tant qu'il reste à montrer : la fin d'une réponse ne s'étire pas. */
const PLANCHER = 0.05;
/** Au-delà, l'agent est trop en avance pour que le retard serve encore : on rattrape. */
const TROP = 900;

export type Ecriture = { /** Caractères montrés, fraction comprise. */ len: number; /** Débit, en caractères par ms. */ v: number };

/** L'écriture `dt` ms plus tard, sur un texte de `cible` caractères. Fonction pure. */
export function avance(e: Ecriture, cible: number, dt: number): Ecriture {
  const reste = cible - e.len;
  if (reste <= 0) return { len: cible, v: e.v * Math.exp(-dt / INERTIE_MS) };
  const voulu = Math.max(PLANCHER, reste / (reste > TROP ? RETARD_MS / 3 : RETARD_MS));
  // Vers le plus lent, il change deux fois plus doucement : c'est le freinage brusque qui se voit.
  const v = e.v + (voulu - e.v) * (1 - Math.exp(-dt / (voulu > e.v ? INERTIE_MS : INERTIE_MS * 2)));
  return { len: Math.min(cible, e.len + Math.max(PLANCHER, v) * dt), v };
}
