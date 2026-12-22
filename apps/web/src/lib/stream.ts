// Lissage de l'affichage en direct : transforme des paquets réseau irréguliers
// en une révélation fluide à 60 images/seconde, sans retard perceptible.

/**
 * Calcule la prochaine longueur visible pour une trame (~16 ms) entre `current`
 * et `target` (`text.length`). Fonction pure et déterministe.
 */
export function nextRevealLength(current: number, target: number, text: string): number {
  if (target <= current) return Math.max(0, target);
  const backlog = target - current;
  if (backlog <= 3) return target;
  // Progression proportionnelle au retard : fluide sur les petits paquets,
  // rattrapage rapide (< ~200 ms) sur les gros blocs.
  const baseStep = Math.max(2, Math.ceil(backlog * 0.22));
  let next = Math.min(target, current + baseStep);
  // Aligne légèrement sur une fin de mot proche (+1..4 caractères) pour éviter
  // de couper au milieu d'un mot ou d'un jeton Markdown.
  if (next < target) {
    const limit = Math.min(target, next + 4);
    for (let i = next; i < limit; i++) {
      const ch = text.charCodeAt(i);
      if (ch === 32 || ch === 10 || ch === 9 || ch === 46 || ch === 44) {
        next = i + 1;
        break;
      }
    }
  }
  return next;
}
