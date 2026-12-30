// Gestion des profils d'agents (Conseillers / Exécutants / Autres), de leurs
// plafonds de contexte et de l'auto-compactage — appliqués par HUD à Claude et Antigravity.
import { existsSync, readFileSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { type ContextPolicy, type AgentContextOverride, type AgentProfileEntry, type ProfileClass, type Project } from "../../../packages/protocol/src/index.ts";
import { lireFichePosee } from "./fiche-posee.ts";

export const DEFAULT_CONTEXT_POLICY: ContextPolicy = {
  categories: {
    conseiller: { maxContextTokens: 300_000, autoCompact: true, idleCompactMinutes: null },
    executant: { maxContextTokens: 300_000, autoCompact: true, idleCompactMinutes: null },
    autre: { maxContextTokens: 300_000, autoCompact: true, idleCompactMinutes: null },
  },
  agents: {},
};

const CONSEILLER_ROLES = new Set([
  "cto",
  "archi",
  "architect",
  "architecte",
  "designer",
  "po",
  "qa",
  "viz",
  "harness",
  "conseiller",
  "jugement",
  "pilotage",
  "cadrage",
]);

const EXECUTANT_ROLES = new Set([
  "ops",
  "pbi",
  "nxt",
  "dev",
  "executant",
  "exécutant",
  "fab",
  "build",
  "worker",
  "code",
  "front",
  "back",
  "data",
]);

/** Clé stable d'un dossier d'agent (insensible à la casse sous Windows, barres droites). */
export function agentKey(cwd: string): string {
  const abs = resolve(cwd).replace(/\\/g, "/").replace(/\/+$/, "");
  return process.platform === "win32" ? abs.toLowerCase() : abs;
}

function tokenOf(name: string, cwd: string): string {
  const parts = name.split("·").map((s) => s.trim()).filter(Boolean);
  const last = parts.length ? parts[parts.length - 1]! : basename(cwd);
  return last.toLowerCase().replace(/[^a-z0-9àâéèêëîïôùûüç_-]/g, "");
}

/** Détecte la catégorie d'un agent (Conseiller / Exécutant / Autre) depuis son CLAUDE.md ou son rôle. */
export function detectProfileClass(name: string, cwd: string): ProfileClass {
  try {
    // La fiche posée par `harnais profil` l'emporte sur ce que disent les consignes.
    const posee = lireFichePosee(cwd);
    if (posee) {
      if (posee.classe?.startsWith("conseil") || (!posee.classe && CONSEILLER_ROLES.has(posee.profil))) return "conseiller";
      if (posee.classe?.startsWith("ex") || (!posee.classe && EXECUTANT_ROLES.has(posee.profil))) return "executant";
    }
    const claudeMd = join(cwd, "CLAUDE.md");
    if (existsSync(claudeMd)) {
      const head = readFileSync(claudeMd, "utf8").slice(0, 4000);
      if (/\b(?:classe|type|profil)\s*[:=]\s*conseiller\b/i.test(head)) return "conseiller";
      if (/\b(?:classe|type|profil)\s*[:=]\s*ex[ée]cutant\b/i.test(head)) return "executant";
      const ref = /claude-profils[\\/]([a-z0-9_-]+)\.md/i.exec(head)?.[1]?.toLowerCase();
      if (ref) {
        if (CONSEILLER_ROLES.has(ref)) return "conseiller";
        if (EXECUTANT_ROLES.has(ref)) return "executant";
      }
    }
  } catch {
    /* dossier inaccessible : on passe au nom */
  }
  const tok = tokenOf(name, cwd);
  if (CONSEILLER_ROLES.has(tok)) return "conseiller";
  if (EXECUTANT_ROLES.has(tok)) return "executant";
  return "autre";
}

// La politique est gardée avec les réglages par défaut (`reglages-store.ts`) : une seule source.
export { loadContextPolicy, saveContextPolicy } from "./reglages-store.ts";

export type ResolvedAgentPolicy = {
  key: string;
  detectedClass: ProfileClass;
  profileClass: ProfileClass;
  maxContextTokens: number | null;
  autoCompact: boolean;
  idleCompactMinutes: number | null;
  override: AgentContextOverride | null;
};

export function resolveAgentPolicy(policy: ContextPolicy, cwd: string, name?: string): ResolvedAgentPolicy {
  const key = agentKey(cwd);
  const detectedClass = detectProfileClass(name ?? basename(cwd), cwd);
  const override = policy.agents[key] ?? null;
  const profileClass: ProfileClass = override?.profileClass ?? detectedClass;
  const cat = policy.categories[profileClass];
  const maxContextTokens = override && override.maxContextTokens !== undefined ? override.maxContextTokens : cat.maxContextTokens;
  const autoCompact = override && override.autoCompact !== undefined && override.autoCompact !== null ? override.autoCompact : cat.autoCompact;
  const idleCompactMinutes = override && override.idleCompactMinutes !== undefined ? override.idleCompactMinutes : (cat.idleCompactMinutes ?? null);
  return { key, detectedClass, profileClass, maxContextTokens, autoCompact, idleCompactMinutes, override };
}

export function listAgentProfiles(policy: ContextPolicy, projects: Project[]): AgentProfileEntry[] {
  const seen = new Set<string>();
  const out: AgentProfileEntry[] = [];
  for (const p of projects) {
    const r = resolveAgentPolicy(policy, p.path, p.name);
    if (seen.has(r.key)) continue;
    seen.add(r.key);
    out.push({
      name: p.name,
      path: p.path,
      key: r.key,
      detectedClass: r.detectedClass,
      profileClass: r.profileClass,
      maxContextTokens: r.maxContextTokens,
      autoCompact: r.autoCompact,
      idleCompactMinutes: r.idleCompactMinutes,
      override: r.override,
    });
  }
  return out;
}

/** Variables d'environnement à appliquer au processus Claude Code (sans toucher aux fichiers du projet). */
export function claudeContextEnv(resolved: Pick<ResolvedAgentPolicy, "maxContextTokens" | "autoCompact">, model?: string | null): Record<string, string | undefined> {
  const clear = { CLAUDE_AUTOCOMPACT_PCT_OVERRIDE: undefined };
  if (!resolved.autoCompact) return { ...clear, DISABLE_AUTO_COMPACT: "1", CLAUDE_CODE_AUTO_COMPACT_WINDOW: undefined };
  // La fenêtre seule : un pourcentage en plus s'y appliquerait encore (30 % de 300 k, mesuré le 29/12).
  const window = resolved.maxContextTokens === null ? undefined : String(Math.max(100_000, resolved.maxContextTokens));
  return { ...clear, DISABLE_AUTO_COMPACT: undefined, CLAUDE_CODE_AUTO_COMPACT_WINDOW: window };
}

/** Variables d'environnement à appliquer au processus Antigravity (`agy acp`). */
export function antigravityContextEnv(resolved: Pick<ResolvedAgentPolicy, "maxContextTokens" | "autoCompact">): Record<string, string | undefined> {
  if (!resolved.autoCompact || resolved.maxContextTokens === null) {
    return { AGY_CLI_AUTO_COMPACT_OVERRIDE: undefined };
  }
  return { AGY_CLI_AUTO_COMPACT_OVERRIDE: String(resolved.maxContextTokens) };
}
