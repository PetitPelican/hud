// Où poser un menu ou un sous-menu pour qu'il ne sorte jamais de la fenêtre : il lui reste toujours 8 px d'air.
export const AIR = 8;
export type Boite = { left: number; top: number; right: number; bottom: number };
export type Taille = { w: number; h: number };

/** Le début le plus proche de `debut` qui tient entre les deux bords ; trop grand pour tenir, il part du premier. */
export const dansFenetre = (debut: number, taille: number, fenetre: number): number => Math.max(AIR, Math.min(debut, fenetre - AIR - taille));

/** Un menu ouvert au-dessus de son bouton, aligné sur son bord droit : d'où il part pour ne sortir d'aucun côté. */
export const departAuDessus = (bord: number, largeur: number, fenetre: number): number => dansFenetre(bord - largeur, largeur, fenetre);

/** Un menu sous son bouton, aligné à sa droite ; au-dessus quand le bas manque. */
export function placeMenu(bouton: Boite, menu: Taille, fenetre: Taille): { left: number; top: number } {
  const dessous = bouton.bottom + 4;
  const dessus = bouton.top - 4 - menu.h;
  const top = dessous + menu.h <= fenetre.h - AIR || dessus < AIR ? dessous : dessus;
  return { left: dansFenetre(bouton.right - menu.w, menu.w, fenetre.w), top: dansFenetre(top, menu.h, fenetre.h) };
}

/** Un sous-menu à droite de son menu, sinon à sa gauche ; sans place d'aucun côté (téléphone), sous la ligne qui l'ouvre. */
export function placeSousMenu(menu: Boite, ligne: Boite, sous: Taille, fenetre: Taille): { left: number; top: number } {
  const droite = menu.right + sous.w <= fenetre.w - AIR;
  const gauche = menu.left - sous.w >= AIR;
  if (!droite && !gauche) return { left: dansFenetre(menu.right - sous.w, sous.w, fenetre.w), top: dansFenetre(ligne.bottom, sous.h, fenetre.h) };
  return { left: droite ? menu.right : menu.left - sous.w, top: dansFenetre(ligne.top, sous.h, fenetre.h) };
}
