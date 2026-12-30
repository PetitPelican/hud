// Palette néon HUD et icônes SVG partagées pour tous les outils, workflows,
// capacités, compétences, hooks et niveaux de consignes CLAUDE.md.

export type NeonVisual = { color: string; icon: string; badge?: string };

export const WORKFLOW_VISUALS: Record<string, NeonVisual> = {
  pbi: {
    color: "#06b6d4",
    badge: "Rapports",
    icon: "M3 13V8.5M6.5 13V5.5M10 13V7M13.5 13V3.5M2 13h12.5",
  },
  ecart: {
    color: "#ec4899",
    badge: "Visuel",
    icon: "M2.5 5h2.2l1.1-1.5h4.4L11.3 5h2.2v8h-11V5zM8 11a2.2 2.2 0 1 0 0-4.4A2.2 2.2 0 0 0 8 11z",
  },
  parcours: {
    color: "#f59e0b",
    badge: "Pilotage",
    icon: "M3 4.5h1.5M7 4.5h6M3 8h1.5M7 8h6M3 11.5h1.5M7 11.5h4",
  },
  repetitions: {
    color: "#a78bfa",
    badge: "Veilleur",
    icon: "M8 2.5a5.5 5.5 0 1 0 5.5 5.5M8 5a3 3 0 1 0 3 3M8 8l3.8-3.8",
  },
  maj: {
    color: "#38bdf8",
    badge: "Parc",
    icon: "M3 7.5A5 5 0 0 1 12 4.8M12 2.5v2.5H9.5M13 8.5A5 5 0 0 1 4 11.2M4 13.5V11h2.5",
  },
  adopte: {
    color: "#10b981",
    badge: "Installation",
    icon: "M8 2.2 3 4.2v3.6c0 3 2.1 5.2 5 6 2.9-.8 5-3 5-6V4.2zM5.8 8.2 7.3 9.7 10.5 6.5",
  },
  demenage: {
    color: "#818cf8",
    badge: "Équipe",
    icon: "M8 3.5a2 2 0 1 0 0 4 2 2 0 0 0 0-4zM3.5 12.5a2 2 0 1 1 4 0M8.5 12.5a2 2 0 1 1 4 0M8 7.5v2",
  },
  menage: {
    color: "#14b8a6",
    badge: "Disque",
    icon: "M4 6h8l-.8 7.5H4.8L4 6zM6.2 6V4h3.6v2M2.8 6h10.4",
  },
  curateur: {
    color: "#f97316",
    badge: "Mémoire",
    icon: "M3 4.5 8 2.5l5 2-5 2-5-2zM3 8l5 2 5-2M3 11.5l5 2 5-2",
  },
  outils: {
    color: "#22c55e",
    badge: "Contexte",
    icon: "M3 5h10M6 3.5v3M3 11h10M10 9.5v3",
  },
  publish_docs: {
    color: "#ec4899",
    badge: "Documentation",
    icon: "M3.5 3h9v10h-9zM5.8 6h4.4M5.8 8.5h4.4M5.8 11h2.6",
  },
};

export const TOOL_TYPE_VISUALS: Record<string, NeonVisual> = {
  navigateur: {
    color: "#38bdf8",
    icon: "M8 2.2a5.8 5.8 0 1 0 0 11.6A5.8 5.8 0 0 0 8 2.2zM2.5 8h11M8 2.2c1.6 1.7 2.3 3.7 2.3 5.8S9.6 12.1 8 13.8C6.4 12.1 5.7 10.1 5.7 8S6.4 3.9 8 2.2z",
  },
  "recherche web": {
    color: "#10b981",
    icon: "M7.2 2.8a4.4 4.4 0 1 0 0 8.8 4.4 4.4 0 0 0 0-8.8zM10.5 10.5 13.5 13.5",
  },
  "sous-agents": {
    color: "#a78bfa",
    icon: "M8 2.5a1.6 1.6 0 1 0 0 3.2 1.6 1.6 0 0 0 0-3.2zM3.8 10.5a1.6 1.6 0 1 0 0 3.2 1.6 1.6 0 0 0 0-3.2zM12.2 10.5a1.6 1.6 0 1 0 0 3.2 1.6 1.6 0 0 0 0-3.2zM8 5.7v2.3M8 8 3.8 10.5M8 8l4.2 2.5",
  },
  "sessions:ouvrir": {
    color: "#f59e0b",
    icon: "M5 3.5 12.5 8 5 12.5V3.5z",
  },
  "sessions:gérer": {
    color: "#f97316",
    icon: "M2.5 3.5h5v4h-5zM8.5 3.5h5v4h-5zM2.5 9.5h5v3.5h-5zM8.5 9.5h5v3.5h-5z",
  },
  "envoi de fichiers": {
    color: "#ec4899",
    icon: "M8 11V3.5M5 6.2 8 3.2l3 3M3 12.5h10",
  },
  "tâches programmées": {
    color: "#06b6d4",
    icon: "M8 2.5a5.5 5.5 0 1 0 0 11 5.5 5.5 0 0 0 0-11zM8 5.2v3l2.2 1.3",
  },
  connecteurs: {
    color: "#818cf8",
    icon: "M6.5 9.5 9.5 6.5M5.5 6.5 3.8 8.2a2.5 2.5 0 0 0 3.5 3.5L9 10M10.5 9.5l1.7-1.7a2.5 2.5 0 0 0-3.5-3.5L7 6",
  },
  artefacts: {
    color: "#eab308",
    icon: "M3 3h10v10H3zM3 6.5h10M7.5 6.5V13",
  },
  "fichiers avancés": {
    color: "#14b8a6",
    icon: "M4 2.5h5.5L12.5 5.5V13.5H4V2.5zM9.5 2.5v3h3",
  },
  "navigateur de l'utilisateur": {
    color: "#38bdf8",
    icon: "M2.5 3.5h11v9h-11zM2.5 6h11M8.5 8l3.5 1.4-1.5.6-.6 1.5z",
  },
  "pages publiées": {
    color: "#eab308",
    icon: "M3 3h10v10H3zM3 6.5h10M7.5 6.5V13",
  },
  terminal: {
    color: "#14b8a6",
    icon: "M2.5 3.5h11v9h-11zM4.8 6.5 6.8 8l-2 1.5M8 10h3",
  },
  "schémas": {
    color: "#818cf8",
    icon: "M3 3.5h4v3H3zM9 9.5h4v3H9zM5 6.5v4.5h4",
  },
  "shell du système": {
    color: "#14b8a6",
    icon: "M3.5 5 7 8l-3.5 3M8.5 11.5h4",
  },
  "flux multi-agents": {
    color: "#a78bfa",
    icon: "M3 4h3v3H3zM10 9h3v3h-3zM6 5.5h2.5v5H10",
  },
  "réveil programmé": {
    color: "#06b6d4",
    icon: "M8 2.5a5.5 5.5 0 1 0 0 11 5.5 5.5 0 0 0 0-11zM8 5.2v3l2.2 1.3",
  },
  suggestions: {
    color: "#f59e0b",
    icon: "M8 2.5a3.8 3.8 0 0 0-2.2 6.9V11h4.4V9.4A3.8 3.8 0 0 0 8 2.5zM6.3 13h3.4",
  },
  "guide d'accueil": {
    color: "#22c55e",
    icon: "M4 2.5v11M4 3h7.5L10 5.5 11.5 8H4",
  },
  "rapport de revue": {
    color: "#ec4899",
    icon: "M4 2.5h8v11H4zM6 8.2l1.4 1.4L10 7",
  },
  "equipe-vue": {
    color: "#10b981",
    icon: "M2 8.5h3l1.5-3 2.5 6 1.5-3H14",
  },
  antigravity: {
    color: "#38bdf8",
    icon: "M2 11.5h12M3.5 11.5V8M12.5 11.5V8M2.5 8c2-2.5 9-2.5 11 0M8 6.2v5.3",
  },
};

/** Repli neutre : un point, jamais un « + » qui se lirait « ajouter ». */
const POINT_NEUTRE = "M8 6.5a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3z";

/** Noms lisibles des compétences ; l'identifiant reste dans la commande. */
const SKILL_LABELS: Record<string, string> = {
  parcours: "Parcours",
  "powerbi-pilote": "Rapport BI de A à Z",
  "agentic-adopte": "Mettre un projet au harnais",
  "agentic-agents": "Former une équipe d'agents",
  "agentic-clean": "Ménage d'un projet",
  "agentic-init": "Monter un atelier",
  "agentic-team": "Vue d'équipe",
  equipe: "Équipe",
  caveman: "Réponses compressées",
  "project-init": "Remplir la mémoire d'un projet",
  "publish-docs": "Publier la documentation",
};

export function skillLabel(id: string): string {
  const nu = id.replace(/^[^:]+:/, "");
  if (SKILL_LABELS[nu]) return SKILL_LABELS[nu]!;
  const texte = nu.replace(/[-_]+/g, " ").trim();
  return texte.charAt(0).toUpperCase() + texte.slice(1);
}

export const SKILL_VISUALS: Record<string, NeonVisual> = {
  "agentic-adopte": { color: "#10b981", icon: WORKFLOW_VISUALS.adopte!.icon },
  "agentic-agents": { color: "#818cf8", icon: WORKFLOW_VISUALS.demenage!.icon },
  "agentic-clean": { color: "#14b8a6", icon: WORKFLOW_VISUALS.menage!.icon },
  "agentic-init": { color: "#38bdf8", icon: "M8 2.5v11M2.5 8h11M4.5 4.5l7 7M11.5 4.5l-7 7" },
  "agentic-team": { color: "#a78bfa", icon: "M3 13V9M6.5 13V6M10 13V7.5M13.5 13V4" },
  caveman: { color: "#f97316", icon: "M8.8 2.2 3.5 9h4.2l-.7 4.8L12.5 7H8.2l.6-4.8z" },
  parcours: { color: "#f59e0b", icon: WORKFLOW_VISUALS.parcours!.icon },
  "powerbi-pilote": { color: "#06b6d4", icon: WORKFLOW_VISUALS.pbi!.icon },
  "project-init": { color: "#22c55e", icon: "M3 4h4l1.5 1.8H13v7.2H3V4z" },
  "publish-docs": { color: "#ec4899", icon: "M3.5 3h9v10h-9zM5.8 6h4.4M5.8 8.5h4.4M5.8 11h2.6" },
};

export const HOOK_KIND_VISUAL: Record<
  "block" | "inject" | "audit" | "notify",
  { label: string; color: string; icon: string }
> = {
  block: {
    label: "Peut bloquer",
    color: "#ef4444",
    icon: "M8 2.2 3 4.2v3.6c0 3 2.1 5.2 5 6 2.9-.8 5-3 5-6V4.2zM8 5.8v2.7M8 10.6h.01",
  },
  inject: {
    label: "Informe",
    color: "#f59e0b",
    icon: "M8.8 2.2 3.5 9h4.2l-.7 4.8L12.5 7H8.2l.6-4.8z",
  },
  audit: {
    label: "Contrôle",
    color: "#38bdf8",
    icon: "M3 8.2 6.2 11.4 13 4.6",
  },
  notify: {
    label: "Alerte",
    color: "#a78bfa",
    icon: "M8 2.5a3.5 3.5 0 0 0-3.5 3.5v2.8L3.2 11h9.6l-1.3-2.2V6A3.5 3.5 0 0 0 8 2.5zM6.7 12.5a1.5 1.5 0 0 0 2.6 0",
  },
};

export function toolVisual(id: string): NeonVisual {
  return (
    WORKFLOW_VISUALS[id] ??
    TOOL_TYPE_VISUALS[id] ??
    TOOL_TYPE_VISUALS[id.toLowerCase()] ?? {
      color: "#8b8b93",
      icon: POINT_NEUTRE,
    }
  );
}

export function skillVisual(id: string): NeonVisual {
  return (
    SKILL_VISUALS[id] ?? {
      color: "#f59e0b",
      icon: "M5 3.5 11.5 8 5 12.5V3.5z",
    }
  );
}
