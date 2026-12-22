// Le glisser-déposer de la barre latérale : ce qu'un dépôt change, décidé ici
// sans rien toucher (l'écran applique, le service vérifie encore).
//   une session lâchée sur une section     → elle y entre
//   lâchée sur « Récents »                 → elle sort de sa section
//   lâchée sur une autre session           → elle devient sa fille, dans sa section
//   une section lâchée sur une autre       → elles échangent leur place
import type { Section, SessionSummary } from "../../../../packages/protocol/src/index.ts";

export const DRAG_SESSION = "application/x-cockpit-session";
export const DRAG_SECTION = "application/x-cockpit-section";

export type Target = { kind: "section"; id: string } | { kind: "recents" } | { kind: "session"; id: string };
export type Patch = { sectionId?: string | null; parentId?: string | null };

/** Les descendantes d'une session (filles, petites-filles…), elle comprise. */
export function lineage(id: string, sessions: SessionSummary[]): Set<string> {
  const out = new Set([id]);
  for (let grew = true; grew; ) {
    grew = false;
    for (const s of sessions) if (s.parentId && out.has(s.parentId) && !out.has(s.id)) (out.add(s.id), (grew = true));
  }
  return out;
}

/** Ce que le dépôt change pour la session ; `null` : rien à faire, ou un dépôt qui n'a pas de sens. */
export function dropPatch(id: string, target: Target, sessions: SessionSummary[]): Patch | null {
  const s = sessions.find((x) => x.id === id);
  if (!s || s.kind === "chat") return null;
  if (target.kind === "section") return s.sectionId === target.id ? null : { sectionId: target.id };
  if (target.kind === "recents") return s.sectionId ? { sectionId: null } : null;
  const mother = sessions.find((x) => x.id === target.id);
  // Sous elle-même ou sous l'une de ses filles : une boucle, refusée.
  if (!mother || mother.kind === "chat" || lineage(id, sessions).has(mother.id)) return null;
  const patch: Patch = {};
  if (s.parentId !== mother.id) patch.parentId = mother.id;
  if ((s.sectionId ?? null) !== (mother.sectionId ?? null)) patch.sectionId = mother.sectionId ?? null;
  return Object.keys(patch).length ? patch : null;
}

/** Deux sections échangent leur place ; `null` si c'est la même. */
export function swap(a: string, b: string, sections: Section[]): [{ id: string; position: number }, { id: string; position: number }] | null {
  const x = sections.find((s) => s.id === a);
  const y = sections.find((s) => s.id === b);
  if (!x || !y || x.id === y.id) return null;
  return [
    { id: x.id, position: y.position },
    { id: y.id, position: x.position },
  ];
}
