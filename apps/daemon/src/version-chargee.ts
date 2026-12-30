// La version du paquet d'outils que Claude charge VRAIMENT. L'inscription d'un dossier ne suffit pas : une
// inscription générale (portée « user ») restée en retard peut passer devant elle (vu le 29/12/2026).
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";

const PAQUET = "harnais@atelier";

/** Demandé à l'adaptateur de Claude : qu'il redise le message d'initialisation, où Claude nomme ce qu'il a chargé. */
export const ECOUTE_INIT = [{ type: "system", subtype: "init" }];

const cle = (p: string) => resolve(p).replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase();

/**
 * La version que Claude prendra en démarrant dans ce dossier : la PREMIÈRE inscription du registre qui vaut pour lui
 * (générale, ou de ce dossier), dans l'ordre du fichier, quelle que soit sa portée. Règle mesurée le 29/12/2026 sur
 * Claude Code 2.1.355, paquet venu de GitHub ; l'annonce de l'agent (`versionAnnoncee`) la remplace dès son premier
 * tour. `null` : pas inscrit, ou registre illisible. HUD ne l'écrit jamais.
 */
export function versionPrise(cwd: string, dossierClaude: string | undefined = process.env.CLAUDE_CONFIG_DIR): string | null {
  let brut: { plugins?: Record<string, { projectPath?: string; version?: string }[]> };
  try {
    brut = JSON.parse(readFileSync(join(dossierClaude || join(homedir(), ".claude"), "plugins", "installed_plugins.json"), "utf8"));
  } catch {
    return null;
  }
  const ici = cle(cwd);
  return brut?.plugins?.[PAQUET]?.find((e) => !e.projectPath || cle(e.projectPath) === ici)?.version ?? null;
}

type Init = { type?: string; subtype?: string; plugins?: { name?: string; source?: string; version?: unknown }[] };

/** Ce que dit un message d'initialisation : la version chargée, `null` si le paquet ne l'est pas, `undefined` si ce message n'en dit rien. */
export function versionAnnoncee(message: unknown): string | null | undefined {
  const m = message as Init | null | undefined;
  if (m?.type !== "system" || m.subtype !== "init" || !Array.isArray(m.plugins)) return undefined;
  const p = m.plugins.find((x) => (x.source ? x.source === PAQUET : x.name === "harnais"));
  return typeof p?.version === "string" && /^\d+\.\d+\.\d+/.test(p.version) ? p.version : null;
}
