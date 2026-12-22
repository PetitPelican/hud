// Préférences comportementales d'agents persistées dans HUD et appliquées
// de façon unifiée à Claude Code et Antigravity sans modifier les fichiers des projets.
import { AgentPrefs, type OutputStyle } from "../../../packages/protocol/src/index.ts";
import type { Store } from "./store.ts";

const SETTING_KEY = "agent_prefs_v1";

export const DEFAULT_AGENT_PREFS: AgentPrefs = {
  outputStyle: "default",
  transcriptView: "normal",
  branchPrefix: "hud/",
  statusBadges: true,
  dynamicWorkflows: true,
  promptSuggestions: true,
  turnSummary: false,
  autoOpenFiles: false,
  allowBypassMode: false,
  autoArchiveDays: null,
};

const STYLE_LINES: Record<OutputStyle, string | null> = {
  default: null,
  concise: "Style de réponse : CONCIS — va droit au but, réponses courtes et factuelles, zéro blabla ni répétitions inutiles.",
  explanatory: "Style de réponse : EXPLICATIF — explique clairement le pourquoi, les mécanismes et les compromis de chaque choix.",
  learning: "Style de réponse : APPRENTISSAGE — guide pas à pas et aide l'utilisateur à comprendre chaque concept technique.",
  proactive: "Style de réponse : PROACTIF — anticipe les risques, signale les angles morts et propose la suite la plus utile.",
};

export function loadAgentPrefs(store: Store): AgentPrefs {
  const raw = store.getSetting<unknown>(SETTING_KEY);
  const parsed = AgentPrefs.safeParse(raw);
  return parsed.success ? parsed.data : { ...DEFAULT_AGENT_PREFS };
}

export function saveAgentPrefs(store: Store, prefs: AgentPrefs): AgentPrefs {
  const clean = AgentPrefs.parse(prefs);
  store.setSetting(SETTING_KEY, clean);
  return clean;
}

/** Normalise un préfixe de branche Git saisi par l'utilisateur (ex. `claude` → `claude/`). */
export function normalizeBranchPrefix(raw: string | null | undefined, fallback = "hud/"): string {
  const cleaned = (raw ?? "")
    .trim()
    .replace(/[^A-Za-z0-9/_-]/g, "")
    .replace(/^\/+/, "")
    .replace(/\/{2,}/g, "/");
  if (!cleaned) return fallback;
  return cleaned.endsWith("/") ? cleaned : `${cleaned}/`;
}

/**
 * Construit la consigne légère injectée au démarrage d'une session (ou lors d'un changement)
 * pour appliquer le style de sortie et les préférences sur Claude comme sur Antigravity.
 * Renvoie `null` si tout est aux valeurs neutres par défaut.
 */
export function buildPrefsDirective(prefs: AgentPrefs): string | null {
  const lines: string[] = [];
  const style = STYLE_LINES[prefs.outputStyle];
  if (style) lines.push(style);
  if (prefs.turnSummary) {
    lines.push("Résumé et prochaines étapes : termine chaque réponse substantielle par un bref récapitulatif et 1 à 2 prochaines étapes concrètes.");
  }
  if (!prefs.dynamicWorkflows) {
    lines.push("Flux dynamiques désactivés : évite de lancer des sous-agents en parallèle sauf demande explicite de l'utilisateur (économie de quota).");
  }
  if (!lines.length) return null;
  return `<hud-preferences>\n${lines.join("\n")}\n</hud-preferences>`;
}
