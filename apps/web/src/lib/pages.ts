// Regroupement des pages HTML de l'onglet « Pages » par projet / sous-projet.
import type { PageEntry, Project, SessionSummary } from "../../../../packages/protocol/src/index.ts";
import { rowLabel } from "./groups.ts";

export type PageGroup = {
  id: string;
  label: string;
  latest: number;
  pages: PageEntry[];
};

const SUB_PROJECT_RE = /^(?:livrables|ateliers|docs\/maquettes|maquettes|projets|projects)\/([^/]+)\//i;

/** Extrait un sous-projet lisible depuis le chemin d'une page (ex. `livrables/vitrine/...` → `vitrine`). */
export function subProjectOf(path: string): string | null {
  const norm = path.replace(/\\/g, "/").replace(/^\/+/, "");
  const m = SUB_PROJECT_RE.exec(norm);
  return m?.[1] ?? null;
}

/**
 * Regroupe les pages par projet / sous-projet, triées par date de mise à jour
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
    const base = s ? rowLabel(s, projects) : "Autres";
    const sub = subProjectOf(p.path);
    const label = sub ? `${base} · ${sub}` : base;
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
