// L'ordre des limites d'un forfait, le même pour chaque moteur et partout (demandé par l'humain, 30/12) : la session,
// la semaine, le mois, puis le reste (la limite d'un modèle : Fable).
type Limite = { name: string; window: "session" | "week" | "other" };

/** La semaine de tout le forfait, par opposition à celle d'un seul modèle. */
export const semaineEntiere = (l: Limite): boolean => l.window === "week" && /tous les mod|all models/i.test(l.name);

export function rangerLimites<L extends Limite>(limites: readonly L[]): L[] {
  // Un moteur qui ne nomme pas de semaine entière (Antigravity) : ses semaines en tiennent lieu.
  const nommee = limites.some(semaineEntiere);
  const rang = (l: L): number => (l.window === "session" ? 0 : l.window === "week" && (!nommee || semaineEntiere(l)) ? 1 : l.window === "other" && /mois|month/i.test(l.name) ? 2 : 3);
  return [...limites].sort((a, b) => rang(a) - rang(b));
}
