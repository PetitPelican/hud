// Deux sessions côte à côte : celle où l'on écrit (la principale) et celle qu'on
// suit à côté. Fonctions pures : qui est où après chaque geste.

export type Panes = { active: string | null; split: string | null };

/** Ouvre une session à côté de la principale. Sans principale, elle le devient : il n'y a rien à mettre à côté de rien. */
export function openBeside(p: Panes, id: string): Panes {
  if (id === p.active) return p; // une session ne se met pas à côté d'elle-même
  if (!p.active) return { active: id, split: null };
  return { active: p.active, split: id };
}

/** Choisit la session où écrire. Choisir celle d'à côté échange les places : on ne perd de vue ni l'une ni l'autre. */
export function selectPane(p: Panes, id: string | null): Panes {
  if (id !== null && id === p.split) return { active: id, split: p.active };
  return { active: id, split: p.split === id ? null : p.split };
}

/** Une session disparaît : celle d'à côté prend sa place si c'était la principale. */
export function dropPane(p: Panes, id: string): Panes {
  if (p.split === id) return { active: p.active, split: null };
  if (p.active === id) return { active: p.split, split: null };
  return p;
}

/** Les sessions dont l'écran suit le fil. */
export const watched = (p: Panes): string[] => [p.active, p.split].filter((x): x is string => Boolean(x));

/** Ce qui change dans les abonnements quand on passe d'un agencement à l'autre. */
export function subscriptions(before: Panes, after: Panes): { leave: string[]; join: string[] } {
  const a = watched(before);
  const b = watched(after);
  return { leave: a.filter((x) => !b.includes(x)), join: b.filter((x) => !a.includes(x)) };
}
