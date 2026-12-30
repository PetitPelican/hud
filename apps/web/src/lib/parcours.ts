// Ce que HUD dit du parcours d'un agent : l'étape en cours, ou qu'il n'y a plus rien en cours.
import type { HarnaisParcours } from "../../../../packages/protocol/src/index.ts";

/**
 * Un parcours dont toutes les étapes sont faites, sans étape marquée en cours, est fini :
 * on le dit, au lieu de le montrer comme le chantier actif.
 */
export function etatParcours(p: HarnaisParcours): { fini: boolean; etiquette: string; texte: string } {
  const fini = !p.current && p.total > 0 && p.done >= p.total;
  return fini
    ? { fini, etiquette: `Parcours fini ${p.done}/${p.total}`, texte: `${p.title} — plus rien en cours : à fermer, ou ouvrir le chantier suivant` }
    : { fini, etiquette: `Étape ${Math.min(p.done + 1, p.total)} sur ${p.total}`, texte: p.current ?? p.title };
}
