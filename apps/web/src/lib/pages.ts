// Regroupement des pages HTML de l'onglet « Pages » : un groupe par agent.
import type { PageEntry, Project, SessionSummary } from "../../../../packages/protocol/src/index.ts";
import { rowLabel } from "./groups.ts";

export type PageGroup = {
  id: string;
  label: string;
  latest: number;
  pages: PageEntry[];
};

/**
 * Regroupe les pages par agent, triées par date de mise à jour
 * décroissante (groupes et pages dans chaque groupe).
 */
export function groupPages(
  pages: PageEntry[],
  sessions: Record<string, SessionSummary>,
  projects: Project[],
): PageGroup[] {
  const map = new Map<string, PageGroup>();
  for (const p of pages) {
    const s = sessions[p.sessionId];
    const label = s ? rowLabel(s, projects) : "Autres";
    const id = label.toLowerCase();
    let g = map.get(id);
    if (!g) {
      g = { id, label, latest: p.updatedAt, pages: [] };
      map.set(id, g);
    }
    g.pages.push(p);
    if (p.updatedAt > g.latest) g.latest = p.updatedAt;
  }
  for (const g of map.values()) {
    g.pages.sort((a, b) => b.updatedAt - a.updatedAt);
  }
  return [...map.values()].sort((a, b) => b.latest - a.latest || a.label.localeCompare(b.label));
}
