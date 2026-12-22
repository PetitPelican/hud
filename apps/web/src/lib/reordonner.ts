// Réordonner une liste en glissant une ligne par sa poignée : où elle tombe, et comment les autres s'écartent.

/**
 * La place finale de la ligne `depart` lâchée à la hauteur `y` : le nombre des AUTRES lignes
 * dont le milieu est au-dessus. `milieux` : le milieu de chaque ligne, dans l'ordre affiché
 * avant le geste. Le rang rendu est celui de la liste une fois la ligne retirée puis remise.
 */
export function placeAuLacher(milieux: number[], depart: number, y: number): number {
  let rang = 0;
  milieux.forEach((m, i) => {
    if (i !== depart && m < y) rang++;
  });
  return rang;
}

/**
 * Le décalage d'une ligne pendant le geste, pour faire la place de celle qu'on glisse :
 * `-1` remonte d'un cran, `1` descend d'un cran, `0` ne bouge pas.
 */
export function ecart(i: number, depart: number, arrivee: number): -1 | 0 | 1 {
  if (i === depart) return 0;
  if (depart < arrivee && i > depart && i <= arrivee) return -1;
  if (arrivee < depart && i >= arrivee && i < depart) return 1;
  return 0;
}
