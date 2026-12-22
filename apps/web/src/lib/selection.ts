// Plusieurs sessions choisies à la fois dans la liste, comme dans l'Explorateur :
// Ctrl (ou Cmd) ajoute ou retire une ligne, Maj prend toutes les lignes entre la
// dernière cliquée et celle-ci. Un clic simple vide la sélection et ouvre la
// session. Ensuite, un seul réglage s'applique à toutes. Fonctions pures.

export type Pick = { sel: string[]; anchor: string | null };
export type How = "one" | "toggle" | "range";

/** Comment un clic se lit : Ctrl ou Cmd ajoute, Maj étend, sinon un clic simple. */
export function how(e: { ctrlKey?: boolean; metaKey?: boolean; shiftKey?: boolean }): How {
  return e.shiftKey ? "range" : e.ctrlKey || e.metaKey ? "toggle" : "one";
}

/**
 * La sélection après un clic. `order` : les lignes dans l'ordre où la liste les
 * montre. `open` : la session ouverte, qui compte comme déjà choisie au premier
 * Ctrl ou Maj (on part de ce qu'on regarde, comme l'Explorateur part de l'élément actif).
 */
export function pick(p: Pick, id: string, h: How, order: string[], open: string | null): Pick {
  if (h === "one") return { sel: [], anchor: id };
  const base = p.sel.length ? p.sel : open && open !== id ? [open] : [];
  if (h === "toggle") {
    const sel = base.includes(id) ? base.filter((x) => x !== id) : [...base, id];
    return { sel, anchor: id };
  }
  const from = p.anchor ?? open ?? id;
  const a = order.indexOf(from);
  const b = order.indexOf(id);
  if (a < 0 || b < 0) return { sel: [...new Set([...base, id])], anchor: p.anchor ?? id };
  const range = order.slice(Math.min(a, b), Math.max(a, b) + 1);
  // Maj garde ce qui était pris à Ctrl hors de la plage, comme l'Explorateur avec Ctrl+Maj.
  return { sel: [...new Set([...base.filter((x) => !range.includes(x) && p.sel.includes(x)), ...range])], anchor: from };
}

/** La valeur commune à toutes les sessions choisies, ou « mixed » si elles diffèrent. */
export function common<T>(values: T[]): T | "mixed" | undefined {
  if (!values.length) return undefined;
  return values.every((v) => v === values[0]) ? values[0] : "mixed";
}

/**
 * Les mères possibles pour toutes les sessions choisies : aucune d'elles, ni
 * aucune de leurs filles (une session ne se range pas sous sa propre descendance).
 */
export function mothersFor<S extends { id: string; parentId: string | null }>(all: S[], chosen: string[]): S[] {
  const below = new Set(chosen);
  for (let grew = true; grew; ) {
    grew = false;
    for (const s of all) if (s.parentId && below.has(s.parentId) && !below.has(s.id)) (below.add(s.id), (grew = true));
  }
  return all.filter((s) => !below.has(s.id));
}
