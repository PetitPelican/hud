// Pont entre HUD et le paquet `harnais@atelier` :
// découverte du paquet, lecture des outils/compétences/profils/parcours,
// veilleur de répétitions et santé du parc en lecture seule, création guidée d'agents.
import { tuerArbre } from "./arbre.ts";
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join, relative, resolve } from "node:path";
import { ecrireReglages, lireReglages } from "./atomique.ts";
import { lireFichePosee } from "./fiche-posee.ts";
import { detectProfileClass } from "./profiles.ts";
import type {
  AgentMemoryFile,
  AgentMemoryResponse,
  CreateAgentRequest,
  CreateAgentResult,
  HarnaisAgentStatus,
  HarnaisHealthReport,
  HarnaisHookEntry,
  HarnaisInstructionFile,
  HarnaisOverview,
  HarnaisParcours,
  HarnaisProfileSheet,
  HarnaisRepetitionItem,
  HarnaisRepetitionsReport,
  HarnaisSkill,
  HarnaisTool,
  HarnaisToolRunRequest,
  HarnaisToolRunResult,
  HarnaisToolType,
  HarnaisWorkflow,
  Project,
  UpdateAgentToolsRequest,
  UpdateAgentToolsResult,
} from "../../../packages/protocol/src/index.ts";
import { HarnaisMesure, SauvegardeInventaire, type SauvegardeReport } from "../../../packages/protocol/src/index.ts";
import { pluriel } from "../../../packages/protocol/src/mots.ts";

/** Catalogue des outils fournis par le paquet harnais (lecture et organisation). */
const HARNAIS_TOOLS: HarnaisTool[] = [
  {
    id: "ecart",
    name: "Écart visuel de captures",
    category: "metier",
    command: "harnais ecart AVANT.png APRES.png",
    summary: "Compare deux captures d'écran en texte et ne recadre que les zones qui changent pour économiser des jetons.",
    version: "0.20.7",
    readOnly: true,
  },
  {
    id: "pbi",
    name: "Rapport BI (carte, recherche, connexion)",
    category: "metier",
    command: "harnais pbi carte | cherche | connexion",
    summary: "Lit un rapport BI en texte, retrouve où sert une mesure et rappelle sa connexion.",
    version: "0.20.10",
    readOnly: true,
  },
  {
    id: "repetitions",
    name: "Veilleur de tâches répétitives",
    category: "diagnostic",
    command: "harnais repetitions --tous --jours 30",
    summary: "Analyse les historiques en lecture seule pour repérer les scripts et gestes refaits d'une session à l'autre.",
    version: "0.20.6",
    readOnly: true,
  },
  {
    id: "parcours",
    name: "Parcours de tâches",
    category: "organisation",
    command: "harnais parcours [range --go]",
    summary: "Lit l'étape en cours de la todo et range automatiquement les tâches finies dans todo-fait.md.",
    version: "0.20.12",
    readOnly: false,
  },
  {
    id: "outils",
    name: "Filtrage d'outils par profil",
    category: "organisation",
    command: "harnais outils [--go]",
    summary: "N'expose à chaque agent que les outils de son métier pour alléger le contexte de chaque tour.",
    version: "0.19.27",
    readOnly: false,
  },
  {
    id: "adopte",
    name: "Adoption & création d'agent",
    category: "organisation",
    command: "harnais adopte [--equipe A,B] --go",
    summary: "Pose la mémoire structurée (brain/fact, brain/mind), CLAUDE.md et les réglages du harnais sans rien écraser.",
    version: "0.19.0",
    readOnly: false,
  },
  {
    id: "equipe-vue",
    name: "Santé de l'atelier",
    category: "diagnostic",
    command: "harnais equipe-vue --html",
    summary: "Diagnostique chaque projet et chaque agent (mémoire, paquet déclaré, inscrit, servi) en terminal ou page HTML.",
    version: "0.19.0",
    readOnly: true,
  },
  {
    id: "curateur",
    name: "Curateur de mémoire auto",
    category: "maintenance",
    command: "harnais curateur [--appliquer]",
    summary: "Repère les notes de mémoire utiles, dormantes ou démenties pour garder une mémoire sobre.",
    version: "0.19.0",
    readOnly: false,
  },
  {
    id: "menage",
    name: "Ménage des caches",
    category: "maintenance",
    command: "harnais menage [--apply]",
    summary: "Nettoie les caches régénérables (node_modules, .next, dist…) et signale les documents trop volumineux.",
    version: "0.19.0",
    readOnly: false,
  },
  {
    id: "antigravity",
    name: "Pont Antigravity (gardes + consignes)",
    category: "garde",
    command: "harnais antigravity-manifeste --go",
    summary: "Traduit les gardes du harnais et injecte automatiquement la hiérarchie CLAUDE.md dans Antigravity.",
    version: "0.20.13",
    readOnly: false,
  },
];

/** Super-outils & workflows du harnais : 0 jeton fixe, économisent énormément de travail manuel. */
export const HARNAIS_WORKFLOWS: HarnaisWorkflow[] = [
  {
    id: "parcours",
    name: "Parcours de tâches guidé",
    tagline: "Découpe chaque chantier en étapes claires avec critère de sortie vérifiable dans todo.md.",
    saves: "Évite les listes interminables et garde l'agent focalisé étape par étape.",
    command: "/parcours · harnais parcours range",
    defaultEnabled: true,
  },
  {
    id: "ecart",
    name: "Comparateur visuel de captures",
    tagline: "Compare deux captures d'écran hors contexte et ne montre à l'agent que les zones modifiées.",
    saves: "~10× moins de jetons visuels qu'ouvrir deux captures entières.",
    command: "harnais ecart AVANT.png APRES.png",
    defaultEnabled: false,
  },
  {
    id: "pbi",
    name: "Rapport BI (carte, recherche, connexion)",
    tagline: "Lit un rapport en texte, trace l'usage d'une mesure et rappelle sa connexion.",
    saves: "Évite des centaines d'ouvertures manuelles de fichiers visual.json et les erreurs de connexion.",
    command: "harnais pbi carte | cherche | connexion · /powerbi-pilote",
    defaultEnabled: false,
  },
  {
    id: "publish_docs",
    name: "Publication de documentation",
    tagline: "Génère automatiquement un site de documentation propre (HTML/Word/PDF) depuis la mémoire publique.",
    saves: "Supprime la rédaction en double de la documentation projet.",
    command: "/publish-docs",
    defaultEnabled: false,
  },
];

const WORKFLOW_DIRECTIVES: Record<string, string> = {
  parcours: "- **Parcours de tâches** : tiens le chantier en cours en tête de `todo.md` sous `## Parcours — <chantier>` (une étape `[>]` à la fois, critère `— sortie :`) et range avec `harnais parcours range --go`.",
  ecart: "- **Comparateur visuel de captures** : pour comparer deux rendus visuels avant/après, utilise `harnais ecart AVANT.png APRES.png` plutôt que d'ouvrir deux captures entières dans le contexte.",
  pbi: "- **Rapports BI** : utilise `harnais pbi carte`, `harnais pbi cherche <mesure>` et `harnais pbi connexion` (et la compétence `/powerbi-pilote`) avant d'ouvrir à la main les fichiers du rapport.",
  publish_docs: "- **Documentation publiée** : utilise `/publish-docs` pour rafraîchir et publier la documentation directement depuis `brain/fact/`.",
};

/** Types de capacités de l'app (coûtent des jetons de contexte à chaque message — aligné avec `outils.py`). */
export const HARNAIS_TOOL_TYPES: HarnaisToolType[] = [
  { id: "recherche web", label: "Recherche web", description: "Chercher des infos et lire des pages web publiques.", tools: ["WebSearch", "WebFetch"], estimatedTokens: 400, stackDependent: false, defaultEnabled: true },
  { id: "sous-agents", label: "Sous-agents", description: "Déléguer une recherche ou sous-tâche en parallèle.", tools: ["Agent", "Task"], estimatedTokens: 1500, stackDependent: false, defaultEnabled: true },
  { id: "envoi de fichiers", label: "Envoi de fichiers", description: "Te remettre directement un fichier téléchargeable.", tools: ["SendUserFile"], estimatedTokens: 1000, stackDependent: false, defaultEnabled: true },
  { id: "navigateur", label: "Navigateur intégré", description: "Ouvrir et tester un site web dans un navigateur piloté.", tools: ["mcp__Claude_Browser"], estimatedTokens: 6800, stackDependent: false, defaultEnabled: false },
  { id: "navigateur de l'utilisateur", label: "Ton navigateur Chrome", description: "Piloter le navigateur où tu es connecté.", tools: ["mcp__claude-in-chrome"], estimatedTokens: 4800, stackDependent: false, defaultEnabled: false },
  { id: "pages publiées", label: "Pages & artefacts", description: "Créer et publier des pages.", tools: ["Artifact", "ArtifactData", "ArtifactComments"], estimatedTokens: 15000, stackDependent: false, defaultEnabled: false },
  { id: "sessions:ouvrir", label: "Ouvrir d'autres agents", description: "Démarrer d'autres sessions.", tools: ["mcp__ccd_session"], estimatedTokens: 2900, stackDependent: false, defaultEnabled: false },
  { id: "sessions:gérer", label: "Piloter d'autres agents", description: "Écrire à d'autres sessions ouvertes dans HUD.", tools: ["mcp__ccd_session_mgmt"], estimatedTokens: 2400, stackDependent: false, defaultEnabled: false },
  { id: "terminal", label: "Terminal supplémentaire", description: "Utile seulement si le terminal habituel manque.", tools: ["mcp__terminal"], estimatedTokens: 1100, stackDependent: false, defaultEnabled: false },
  { id: "schémas", label: "Schémas visuels", description: "Dessiner des schémas interactifs.", tools: ["mcp__visualize"], estimatedTokens: 1200, stackDependent: false, defaultEnabled: false },
  { id: "shell du système", label: "PowerShell", description: "En plus du terminal habituel.", tools: ["PowerShell"], estimatedTokens: 2700, stackDependent: false, defaultEnabled: false },
  { id: "flux multi-agents", label: "Flux multi-agents", description: "Orchestrateur de scripts Workflow multi-agents.", tools: ["Workflow"], estimatedTokens: 1700, stackDependent: false, defaultEnabled: false },
  { id: "réveil programmé", label: "Réveil programmé", description: "Programmer des rappels ou vérifications périodiques.", tools: ["ScheduleWakeup"], estimatedTokens: 1400, stackDependent: false, defaultEnabled: false },
  { id: "suggestions", label: "Suggestions d'extensions", description: "Rechercher et suggérer des extensions du marché.", tools: ["SuggestPluginInstall", "SearchPlugins", "SuggestSkills"], estimatedTokens: 1800, stackDependent: false, defaultEnabled: false },
  { id: "guide d'accueil", label: "Guide d'accueil", description: "Afficher le guide d'accueil intégré.", tools: ["ShareOnboardingGuide"], estimatedTokens: 400, stackDependent: false, defaultEnabled: false },
  { id: "rapport de revue", label: "Rapport de revue", description: "Publier un rapport structuré de revue de code.", tools: ["ReportFindings"], estimatedTokens: 700, stackDependent: false, defaultEnabled: false },
];

const TOOL_WEIGHTS: Record<string, number> = {
  Artifact: 11200,
  ArtifactData: 3800,
  mcp__Claude_Browser: 6800,
  "mcp__claude-in-chrome": 4800,
  mcp__ccd_session: 2900,
  mcp__ccd_session_mgmt: 2400,
  PowerShell: 2700,
  Workflow: 1700,
  Agent: 1500,
  ScheduleWakeup: 1400,
  mcp__visualize: 1200,
  mcp__terminal: 1100,
  SendUserFile: 1000,
  SuggestPluginInstall: 800,
  ReportFindings: 700,
  SearchPlugins: 500,
  SuggestSkills: 500,
  WebSearch: 400,
  ShareOnboardingGuide: 400,
};

/** Gabarits de profils intégrés si `claude-profils/` n'est pas lisible. */
const BUILTIN_PROFILES: HarnaisProfileSheet[] = [
  {
    id: "dev",
    name: "Dev",
    tagline: "Un produit construit seul, de la base aux écrans",
    path: null,
    summary: "Conçoit, développe et vérifie une application complète avec tests et mémoire structurée.",
    profileClass: "executant",
    harnaisProfil: "developpeur",
    contextWindow: 300_000,
    skillsCount: 9,
    recommendedTools: ["navigateur", "recherche web", "sous-agents", "envoi de fichiers"],
  },
  {
    id: "expert",
    name: "Expert métier",
    tagline: "Conseiller spécialisé à fiches libres",
    path: null,
    summary: "Conseiller transverse (juridique, finance, stratégie, CTO) avec fiches métier libres et garde de mémorisation.",
    profileClass: "conseiller",
    harnaisProfil: "expert",
    contextWindow: 300_000,
    skillsCount: 3,
    recommendedTools: ["recherche web", "envoi de fichiers"],
  },
  {
    id: "qa",
    name: "QA",
    tagline: "Qualité, audits, plans et pilotage de l'équipe",
    path: null,
    summary: "Vérifie les livrables, audite les risques et centralise les questions pour éviter le bruit.",
    profileClass: "conseiller",
    harnaisProfil: "developpeur",
    contextWindow: 300_000,
    skillsCount: 7,
    recommendedTools: ["recherche web", "navigateur", "sous-agents", "envoi de fichiers"],
  },
  {
    id: "ops",
    name: "OPS",
    tagline: "DevOps : backend, infrastructure, mise en Production",
    path: null,
    summary: "Gère le code serveur, la CI/CD et les déploiements encadrés par la garde de Production.",
    profileClass: "executant",
    harnaisProfil: "developpeur",
    contextWindow: 300_000,
    skillsCount: 9,
    recommendedTools: ["recherche web", "sous-agents"],
  },
  {
    id: "bi",
    name: "BI",
    tagline: "Tableaux de bord et chemin des données",
    path: null,
    summary: "Construit les rapports décisionnels, valide les données et documente chaque chiffre.",
    profileClass: "executant",
    harnaisProfil: "developpeur",
    contextWindow: 300_000,
    skillsCount: 3,
    recommendedTools: ["recherche web", "envoi de fichiers"],
  },
];

/** Compare deux versions « 1.0.10 » partie par partie, en nombres (pas en texte : « 1.0.10 » > « 1.0.9 »). */
export function compareVersions(a: string, b: string): number {
  const pa = a.split(".").map((x) => Number.parseInt(x, 10) || 0);
  const pb = b.split(".").map((x) => Number.parseInt(x, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d !== 0) return d;
  }
  return 0;
}

function isHarnaisDir(dir: string): boolean {
  return existsSync(join(dir, "py", "main.py")) && existsSync(join(dir, ".claude-plugin", "plugin.json"));
}

/**
 * Cherche le dossier du paquet `harnais@atelier` sur la machine : sa version sert de référence au parc.
 * Ordre : `HUD_HARNAIS_ROOT` (désigné exprès), le clone du marché (ce que Claude Code sert), la plus haute
 * version du cache, le paquet d'Antigravity, puis seulement une copie de travail `claude-harnais` près des
 * racines. Une copie de travail passait avant le marché : restée en 0.20.16, elle montrait le parc entier
 * en retard alors qu'il était en 1.0.0 (22/12). `compte` : le dossier d'un compte Claude à part, dont le clone du
 * marché passe devant : c'est là que HUD télécharge le paquet pour lui.
 */
export function findHarnaisRoot(roots: string[], home: string = homedir(), compte?: string): string | null {
  const candidates: string[] = [];
  if (process.env.HUD_HARNAIS_ROOT) candidates.push(process.env.HUD_HARNAIS_ROOT);
  if (compte) candidates.push(join(compte, "plugins", "marketplaces", "atelier"));
  candidates.push(join(home, ".claude", "plugins", "marketplaces", "atelier"));
  const cacheBase = join(home, ".claude", "plugins", "cache", "atelier", "harnais");
  if (existsSync(cacheBase)) {
    try {
      const vers = readdirSync(cacheBase)
        .filter((v) => !v.startsWith("."))
        .sort((a, b) => b.localeCompare(a, undefined, { numeric: true }));
      for (const v of vers) candidates.push(join(cacheBase, v));
    } catch {
      /* cache illisible */
    }
  }
  candidates.push(join(home, ".gemini", "config", "plugins", "harnais"));
  for (const r of roots) {
    const abs = resolve(r);
    candidates.push(join(abs, "claude-harnais"));
    candidates.push(join(dirname(abs), "claude-harnais"));
  }
  for (const c of candidates) {
    if (c && isHarnaisDir(c)) return resolve(c);
  }
  return null;
}

/** Les dossiers de `parent` qui portent un Python 3.9 au moins, le plus récent d'abord ; `motif` capture le mineur. */
function dossiersPython(parent: string, motif: RegExp): string[] {
  if (!existsSync(parent)) return [];
  try {
    return readdirSync(parent)
      .filter((d) => Number(motif.exec(d)?.[1] ?? 0) >= 9)
      .sort((a, b) => b.localeCompare(a, undefined, { numeric: true }))
      .map((d) => join(parent, d));
  } catch {
    return []; // dossier illisible : les autres emplacements restent cherchés
  }
}

/** Les interpréteurs Python 3 du poste, le préféré d'abord (jamais le faux relais Microsoft Store). */
export function candidatsPython(env: NodeJS.ProcessEnv = process.env, platform: NodeJS.Platform = process.platform): string[] {
  const ok = (p: string) => Boolean(p) && !/WindowsApps/i.test(p) && existsSync(p);
  const win = platform === "win32";
  const local = win ? env.LOCALAPPDATA : undefined;
  const out: string[] = [];
  if (env.HARNAIS_PYTHON) out.push(env.HARNAIS_PYTHON);
  if (local) out.push(...dossiersPython(join(local, "Python"), /^pythoncore-3\.(\d+)/i).map((d) => join(d, "python.exe")));
  const names = win ? ["python3.exe", "python.exe"] : ["python3", "python"];
  for (const dir of (env.PATH ?? env.Path ?? "").split(win ? ";" : ":")) {
    if (!dir || /WindowsApps/i.test(dir)) continue;
    out.push(...names.map((n) => join(dir, n)));
  }
  // Là où winget et python.org le posent pour un utilisateur, même sans l'inscrire au PATH.
  if (local) out.push(...dossiersPython(join(local, "Programs", "Python"), /^Python3(\d+)(?:-\w+)?$/i).map((d) => join(d, "python.exe")));
  return [...new Set(out)].filter(ok);
}

/** Le Python 3 que HUD lance. Cherché à chaque fois : installé depuis le démarrage, il se trouve. */
export function findPython(): string | null {
  return candidatsPython()[0] ?? null;
}

/** Cherche le dossier `claude-profils/` dans l'atelier. */
export function findProfilsDir(roots: string[]): string | null {
  const candidates: string[] = [];
  if (process.env.HUD_PROFILS_DIR) candidates.push(process.env.HUD_PROFILS_DIR);
  for (const r of roots) {
    const abs = resolve(r);
    candidates.push(join(abs, "claude-profils"));
    candidates.push(join(dirname(abs), "claude-profils"));
  }
  for (const c of candidates) {
    try {
      if (c && existsSync(c) && statSync(c).isDirectory()) {
        // Vérifier qu'il est lisible dans cet environnement.
        readdirSync(c);
        return resolve(c);
      }
    } catch {
      /* inaccessible */
    }
  }
  return null;
}

/** Exécute une sous-commande du harnais sans jamais ouvrir de fenêtre de terminal. */
export function runHarnais(
  harnaisRoot: string,
  args: string[],
  opts: { cwd?: string; timeoutMs?: number; env?: Record<string, string> } = {},
): Promise<{ ok: boolean; code: number | null; stdout: string; stderr: string }> {
  const python = findPython();
  if (!python) {
    return Promise.resolve({ ok: false, code: 1, stdout: "", stderr: "Aucun Python 3 utilisable trouvé sur la machine." });
  }
  const mainPy = join(harnaisRoot, "py", "main.py");
  return new Promise((done) => {
    const child = spawn(python, ["-S", "-E", mainPy, ...args], {
      cwd: opts.cwd ?? harnaisRoot,
      windowsHide: true,
      stdio: ["ignore", "pipe", "pipe"],
      env: {
        ...process.env,
        ...(opts.cwd ? { CLAUDE_PROJECT_DIR: opts.cwd } : {}),
        PYTHONIOENCODING: "utf-8",
        PYTHONUTF8: "1",
        ...opts.env,
      },
    });
    let stdout = "";
    let stderr = "";
    let finished = false;
    const timer = setTimeout(() => {
      if (!finished) {
        finished = true;
        void tuerArbre(child);
        done({ ok: false, code: null, stdout, stderr: stderr || "Délai dépassé." });
      }
    }, opts.timeoutMs ?? 20_000);
    child.stdout.on("data", (d: Buffer) => (stdout += d.toString("utf8")));
    child.stderr.on("data", (d: Buffer) => (stderr += d.toString("utf8")));
    child.on("error", (err) => {
      if (!finished) {
        finished = true;
        clearTimeout(timer);
        done({ ok: false, code: 1, stdout, stderr: err.message });
      }
    });
    child.on("close", (code) => {
      if (!finished) {
        finished = true;
        clearTimeout(timer);
        done({ ok: code === 0, code, stdout, stderr });
      }
    });
  });
}

function parseFrontmatter(text: string): Record<string, string> {
  const m = /^\s*---\s*\r?\n([\s\S]*?)\r?\n---/.exec(text);
  if (!m) return {};
  const out: Record<string, string> = {};
  const lines = m[1]!.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    const kv = /^([a-zA-Z0-9_-]+)\s*:\s*(.*)$/.exec(line);
    if (!kv) continue;
    const key = kv[1]!.toLowerCase();
    const rawVal = kv[2]!.trim();
    // Blocs YAML multi-lignes (`>`, `>-`, `|`, `|-`, ou valeur vide suivie de lignes indentées).
    if (/^[>|][-+]?$/.test(rawVal) || rawVal === "") {
      const block: string[] = [];
      let j = i + 1;
      while (j < lines.length) {
        const next = lines[j]!;
        if (/^\s+\S/.test(next)) {
          block.push(next.trim());
          j++;
        } else if (next.trim() === "" && block.length > 0 && j + 1 < lines.length && /^\s+\S/.test(lines[j + 1]!)) {
          block.push("");
          j++;
        } else {
          break;
        }
      }
      if (block.length > 0) {
        out[key] = block.join(" ").replace(/\s+/g, " ").trim();
        i = j - 1;
        continue;
      }
      if (/^[>|][-+]?$/.test(rawVal)) {
        out[key] = "";
        continue;
      }
    }
    out[key] = rawVal.replace(/^["']|["']$/g, "");
  }
  return out;
}

export function readHarnaisVersion(harnaisRoot: string): string | null {
  try {
    const raw = JSON.parse(readFileSync(join(harnaisRoot, ".claude-plugin", "plugin.json"), "utf8")) as { version?: string };
    return typeof raw.version === "string" ? raw.version : null;
  } catch {
    return null;
  }
}

function readSkills(harnaisRoot: string): HarnaisSkill[] {
  const skillsDir = join(harnaisRoot, "skills");
  if (!existsSync(skillsDir)) return [];
  const out: HarnaisSkill[] = [];
  try {
    for (const dir of readdirSync(skillsDir)) {
      const skillFile = join(skillsDir, dir, "SKILL.md");
      if (!existsSync(skillFile)) continue;
      const content = readFileSync(skillFile, "utf8").slice(0, 6000);
      const fm = parseFrontmatter(content);
      const name = fm.name || dir;
      const rawDesc = (fm.description || "")
        .replace(/\s*Trigger\s*:[\s\S]*$/i, "")
        .replace(/\s+/g, " ")
        .trim();
      const desc = rawDesc && !/^[>|][-+]?$/.test(rawDesc) ? rawDesc : `Compétence ${name}`;
      out.push({
        id: dir,
        name,
        command: `/${name}`,
        description: desc,
      });
    }
  } catch {
    /* ignore */
  }
  return out.sort((a, b) => a.name.localeCompare(b.name, "fr"));
}

function parseOutilsFromFrontmatter(text: string): string[] {
  const m = /^\s*---\s*\r?\n([\s\S]*?)\r?\n---/.exec(text);
  if (!m) return [];
  const lines = m[1]!.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    if (!/^outils\s*:/i.test(lines[i]!)) continue;
    const rest = lines[i]!.split(":").slice(1).join(":").split(" #")[0]!.trim();
    const rawItems: string[] = [];
    if (rest.startsWith("[")) {
      rawItems.push(...rest.replace(/^\[|\]$/g, "").split(",").map((s) => s.trim()).filter(Boolean));
    } else if (rest) {
      rawItems.push(...rest.split(",").map((s) => s.trim()).filter(Boolean));
    } else {
      for (let j = i + 1; j < lines.length; j++) {
        if (!/^\s+-\s/.test(lines[j]!)) break;
        rawItems.push(lines[j]!.replace(/^\s+-\s/, "").split(" #")[0]!.trim());
      }
    }
    const expanded: string[] = [];
    for (const item of rawItems) {
      const clean = item.replace(/^["']|["']$/g, "");
      const sm = /^sessions\s*\(([^)]+)\)$/i.exec(clean);
      if (sm) {
        for (const sub of sm[1]!.split(",").map((s) => s.trim().toLowerCase())) {
          if (sub === "ouvrir" || sub === "gérer") expanded.push(`sessions:${sub}`);
        }
      } else {
        const base = clean.replace(/\s*\([^)]*\)\s*$/, "").trim();
        if (base) expanded.push(base);
      }
    }
    return expanded;
  }
  return [];
}

function cleanSummary(raw: string): string {
  const plain = raw
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/[*_`>#]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  if (plain.length <= 190) return plain;
  const cut = plain.slice(0, 190);
  const lastSpace = cut.lastIndexOf(" ");
  return (lastSpace > 120 ? cut.slice(0, lastSpace) : cut).replace(/[,;:\-–—]+$/, "") + "…";
}

export function readProfileSheets(profilsDir: string | null): HarnaisProfileSheet[] {
  if (!profilsDir) return BUILTIN_PROFILES;
  const out: HarnaisProfileSheet[] = [];
  try {
    for (const f of readdirSync(profilsDir).sort((a, b) => a.localeCompare(b, "fr"))) {
      if (!f.endsWith(".md") || /^(readme|methode|socle)\.md$/i.test(f)) continue;
      const full = join(profilsDir, f);
      const text = readFileSync(full, "utf8").slice(0, 8000);
      const fmMatch = /^\s*---\s*\r?\n([\s\S]*?)\r?\n---/.exec(text);
      if (!fmMatch) continue;
      const fmRaw = fmMatch[1]!;
      const fm = parseFrontmatter(text);
      // Seules les vraies fiches métiers (qui ont `profil` ET `titre`) sont proposées.
      if (!fm.profil || !fm.titre) continue;
      const id = f.replace(/\.md$/i, "");
      const rawTitle = fm.titre.split(" #")[0]!.trim();
      const parts = rawTitle.split(/\s+[—–-]\s+/);
      const name = (parts[0] ?? rawTitle).trim();
      const tagline = parts.slice(1).join(" — ").trim();
      const body = text
        .slice(fmMatch[0].length)
        .replace(/<!--[\s\S]*?-->/g, "")
        .replace(/^\s*#[^\r\n]*\r?\n/, "")
        .trim();
      const paras = body
        .split(/\r?\n\s*\r?\n/)
        .map((p) => p.trim())
        .filter((p) => p && !p.startsWith("#") && !p.startsWith(">") && !p.startsWith("```"));
      const summary = cleanSummary(paras[0] ?? tagline ?? `Fiche métier ${name}.`);
      const harnaisProfil: "developpeur" | "expert" =
        /HARNAIS_PROFIL\s*:\s*expert/i.test(fmRaw) || fm.profil.toLowerCase() === "expert" ? "expert" : "developpeur";
      const rawClasse = (fm.classe ?? "").split(" #")[0]!.trim().toLowerCase();
      const profileClass =
        rawClasse.startsWith("conseil")
          ? "conseiller"
          : rawClasse.startsWith("ex")
            ? "executant"
            : harnaisProfil === "expert"
              ? "conseiller"
              : detectProfileClass(id, profilsDir);
      const winRaw = (fm["fenetre-compactage"] ?? "").split(" #")[0]!.trim();
      const winNum = Number(winRaw);
      const contextWindow = Number.isFinite(winNum) && winNum > 0 ? winNum : 300_000;
      const skillsMatches = fmRaw.match(/^\s+-\s+\S+/gm);
      const skillsCount = skillsMatches ? skillsMatches.length : 0;
      const tools = parseOutilsFromFrontmatter(text);
      out.push({
        id,
        name,
        tagline,
        path: `claude-profils/${f}`,
        summary,
        profileClass,
        harnaisProfil,
        contextWindow,
        skillsCount,
        recommendedTools: tools.length ? tools : ["recherche web", "sous-agents"],
      });
    }
  } catch {
    return BUILTIN_PROFILES;
  }
  return out.length ? out : BUILTIN_PROFILES;
}

/** Une étape telle qu'on la montre : sans son numéro ni les deux-points qui ouvrent ses détails. */
const nomEtape = (t: string): string => t.replace(/^\d+[.)]\s+/, "").replace(/^\*\*(.+?)\*\*/, "$1").replace(/\s*:\s*$/, "").trim();

/**
 * Lit la section `## Parcours — ...` dans la todo d'un agent. L'étape en cours est celle marquée `[>]`, sinon la
 * première `[~]` : le harnais écrit les deux, et ne lire que la première laissait le bandeau sur le titre du chantier.
 */
export function readParcours(cwd: string): HarnaisParcours | null {
  const candidates = [
    join(cwd, "brain", "mind", "todo.md"),
    join(cwd, "todo.md"),
  ];
  // En équipe (`agents/<nom>`), la todo peut vivre dans `../../brain/mind/<nom>/todo.md`.
  const agentDirName = basename(cwd);
  const parentName = basename(dirname(cwd)).toLowerCase();
  if (parentName === "agents") {
    candidates.unshift(join(dirname(dirname(cwd)), "brain", "mind", agentDirName, "todo.md"));
  }
  for (const p of candidates) {
    if (!existsSync(p)) continue;
    try {
      const lines = readFileSync(p, "utf8").split(/\r?\n/);
      let title: string | null = null;
      let level = 0;
      let current: string | null = null;
      let entamee: string | null = null;
      let done = 0;
      let total = 0;
      for (const line of lines) {
        if (title === null) {
          const hm = /^(#{1,6})\s+Parcours(?:\s*[—–-]\s*(.*))?$/i.exec(line.trim());
          if (hm) {
            level = hm[1]!.length;
            title = (hm[2] ?? "").trim() || "Parcours en cours";
          }
          continue;
        }
        const nextH = /^(#{1,6})\s+/.exec(line.trim());
        if (nextH && nextH[1]!.length <= level) break;
        const item = /^\s*[-*]\s*\[( |x|X|>|~)\]\s+(.+)$/.exec(line);
        if (!item) continue;
        total++;
        const mark = item[1]!;
        const text = item[2]!.split(/\s+—\s+sortie\s*:/i)[0]!.trim();
        if (mark === "x" || mark === "X") done++;
        else if (mark === ">") current ??= nomEtape(text);
        else if (mark === "~") entamee ??= nomEtape(text);
      }
      if (title !== null && total > 0) {
        return { title, current: current ?? entamee, done, total };
      }
    } catch {
      /* ignore */
    }
  }
  return null;
}

/** Le registre d'un compte Claude ; `compte` vide : celui de la machine. */
export function readInstalledPlugins(compte?: string): Map<string, string> {
  const out = new Map<string, string>();
  const f = join(compte || join(homedir(), ".claude"), "plugins", "installed_plugins.json");
  if (!existsSync(f)) return out;
  try {
    const raw = JSON.parse(readFileSync(f, "utf8")) as { plugins?: Record<string, Array<{ projectPath?: string; version?: string }>> };
    const entries = raw.plugins?.["harnais@atelier"] ?? [];
    for (const e of entries) {
      if (e.projectPath && e.version) {
        const key = resolve(e.projectPath).replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase();
        out.set(key, e.version);
      }
    }
  } catch {
    /* ignore */
  }
  return out;
}

/** Calcule l'état harnais d'un dossier d'agent (synchrone, lecture seule). */
export function inspectAgentHarnais(
  cwd: string,
  name: string,
  latestVersion: string | null,
  installedMap?: Map<string, string>,
): HarnaisAgentStatus {
  const abs = resolve(cwd);
  const hasMemory =
    existsSync(join(abs, "brain", "fact")) ||
    existsSync(join(abs, "fact")) ||
    (basename(dirname(abs)).toLowerCase() === "agents" &&
      (existsSync(join(dirname(dirname(abs)), "brain", "fact")) || existsSync(join(dirname(dirname(abs)), "fact"))));
  const hasClaudeMd = existsSync(join(abs, "CLAUDE.md"));
  const hasAgentsMd = existsSync(join(abs, "AGENTS.md"));
  let harnaisDeclared = false;
  let harnaisProfil: "developpeur" | "expert" = "developpeur";
  let deniedTools: string[] = [];
  const settingsPath = join(abs, ".claude", "settings.json");
  if (existsSync(settingsPath)) {
    try {
      const cfg = JSON.parse(readFileSync(settingsPath, "utf8")) as {
        enabledPlugins?: Record<string, boolean>;
        env?: Record<string, string>;
        permissions?: { deny?: string[] };
      };
      harnaisDeclared = Boolean(cfg.enabledPlugins?.["harnais@atelier"]);
      if (cfg.env?.HARNAIS_PROFIL?.toLowerCase() === "expert") harnaisProfil = "expert";
      if (Array.isArray(cfg.permissions?.deny)) {
        deniedTools = cfg.permissions.deny.filter((d): d is string => typeof d === "string" && !d.includes("("));
      }
    } catch {
      /* ignore */
    }
  }
  // Le réglage local d'un dossier l'emporte sur le partagé, comme pour Claude Code et pour la mise à jour du paquet.
  const localPath = join(abs, ".claude", "settings.local.json");
  if (existsSync(localPath)) {
    try {
      const local = (JSON.parse(readFileSync(localPath, "utf8")) as { enabledPlugins?: Record<string, boolean> }).enabledPlugins?.["harnais@atelier"];
      if (typeof local === "boolean") harnaisDeclared = local;
    } catch {
      /* illisible : seul le réglage partagé compte */
    }
  }
  let profileName: string | null = null;
  if (hasClaudeMd) {
    try {
      const head = readFileSync(join(abs, "CLAUDE.md"), "utf8").slice(0, 4000);
      const m = /claude-profils[\\/]([a-z0-9_-]+)\.md/i.exec(head);
      if (m) profileName = m[1]!;
    } catch {
      /* ignore */
    }
  }
  profileName = lireFichePosee(abs)?.profil ?? profileName;
  const key = abs.replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase();
  const map = installedMap ?? readInstalledPlugins();
  const harnaisVersion = map.get(key) ?? null;
  // En avance sur la référence (une version d'essai posée) n'est pas « en retard ».
  const upToDate = harnaisVersion && latestVersion ? compareVersions(harnaisVersion, latestVersion) >= 0 : null;
  const savedTokensEstimate = deniedTools.reduce((sum, t) => sum + (TOOL_WEIGHTS[t] ?? 0), 0);
  return {
    name,
    cwd: abs,
    hasMemory,
    hasClaudeMd,
    hasAgentsMd,
    harnaisDeclared,
    harnaisVersion,
    upToDate,
    profileName,
    profileClass: detectProfileClass(name, abs),
    harnaisProfil,
    parcours: readParcours(abs),
    deniedTools,
    savedTokensEstimate,
  };
}

const SKIP_SCAN_DIRS = new Set([
  "node_modules",
  ".git",
  ".next",
  ".turbo",
  ".venv",
  "venv",
  "dist",
  "build",
  "out",
  "target",
  ".cache",
  "coverage",
  "tmp",
  ".tmp",
  "__pycache__",
]);

const HARNAIS_HOOK_META: Record<string, { name: string; kind: HarnaisHookEntry["kind"]; summary: string }> = {
  briefing: {
    name: "Briefing d'entrée",
    kind: "inject",
    summary: "Injecte l'état du projet, la todo, le parcours actif et les rappels avant chaque tour.",
  },
  projets: {
    name: "Mémoire projet (Expert)",
    kind: "inject",
    summary: "Charge automatiquement la fiche et le carnet du projet mentionné dans ta question.",
  },
  "garde-commande": {
    name: "Garde des commandes",
    kind: "block",
    summary: "Protège la Production (laissez-passer exigé), bloque git push/merge main sans accord et protège les secrets.",
  },
  coffre: {
    name: "Garde du coffre (.env)",
    kind: "block",
    summary: "Empêche la lecture directe de fichiers de secrets (.env, clés privées, jetons).",
  },
  consignes: {
    name: "Verrou des consignes",
    kind: "block",
    summary: "Empêche un agent de modifier seul ses propres règles (CLAUDE.md, réglages, automatismes).",
  },
  contournement: {
    name: "Garde anti-contournement",
    kind: "block",
    summary: "Bloque tout affaiblissement de test, contournement de sécurité ou maquillage d'un résultat.",
  },
  ouverture: {
    name: "Garde d'ouverture de session",
    kind: "audit",
    summary: "Contrôle l'ouverture ou le passage de relais vers une autre session d'agent.",
  },
  questions: {
    name: "Garde des questions",
    kind: "audit",
    summary: "Vérifie que chaque question posée à l'humain porte son motif et des choix fermés.",
  },
  "sous-agent": {
    name: "Garde des sous-agents",
    kind: "block",
    summary: "Sélectionne le bon modèle de sous-agent selon le forfait et évite les délégations abusives.",
  },
  artefacts: {
    name: "Garde des artefacts",
    kind: "audit",
    summary: "Vérifie la cohérence avec les artefacts existants avant d'en publier un nouveau.",
  },
  journal: {
    name: "Journal automatique des commits",
    kind: "audit",
    summary: "Consigne chaque commit dans le journal mémoire du projet après exécution.",
  },
  usage: {
    name: "Suivi d'usage mémoire",
    kind: "audit",
    summary: "Compte quelles fiches mémoire sont réellement relues par l'agent (alimente le curateur).",
  },
  "coffre-temoin": {
    name: "Témoin anti-fuite de secret",
    kind: "notify",
    summary: "Signale immédiatement si une clé API ou un secret apparaît en clair dans une sortie.",
  },
  "artefacts-releve": {
    name: "Registre des artefacts",
    kind: "audit",
    summary: "Inscrit chaque artefact publié au registre de l'agent pour le retrouver plus tard.",
  },
  attente: {
    name: "Garde de fin de tour",
    kind: "audit",
    summary: "Vérifie la todo, les preuves de vérification et les questions en attente avant de rendre la main.",
  },
  taches: {
    name: "Vérification des tâches",
    kind: "audit",
    summary: "Contrôle la cohérence des tâches et suivis ouverts en fin de tour.",
  },
  "refus-auto": {
    name: "Rappel des refus auto",
    kind: "notify",
    summary: "Note une permission refusée automatiquement pour la signaler clairement en fin de tour.",
  },
  blocage: {
    name: "Alerte de blocage",
    kind: "notify",
    summary: "Signale qu'un agent attend une validation ou une réponse humaine.",
  },
};

function extractHarnaisSubcmd(cmd: string): string | null {
  const m = /exec\s+sh\s+"\$b"\s+([a-z0-9_-]+)/i.exec(cmd) ?? /harnais(?:\.py)?\s+([a-z0-9_-]+)/i.exec(cmd);
  return m ? m[1]!.toLowerCase() : null;
}

function summarizeScriptHeader(filePath: string): string {
  try {
    const head = readFileSync(filePath, "utf8").slice(0, 1200);
    const pyDoc = /"""([\s\S]*?)"""/.exec(head) ?? /'''([\s\S]*?)'''/.exec(head);
    if (pyDoc) {
      const line = pyDoc[1]!.split(/\r?\n/).map((l) => l.trim()).find((l) => l.length > 6);
      if (line) return line.slice(0, 160);
    }
    for (const raw of head.split(/\r?\n/).slice(0, 15)) {
      const line = raw.trim();
      if (!line || line.startsWith("#!") || line.startsWith("# -*-")) continue;
      if (line.startsWith("#") || line.startsWith("//")) {
        const clean = line.replace(/^[#/!\s]+/, "").trim();
        if (clean.length > 6) return clean.slice(0, 160);
      }
    }
  } catch {
    /* ignore */
  }
  return "Script local exécuté automatiquement sur ce dossier.";
}

function parseSettingsHooks(
  filePath: string,
  source: HarnaisHookEntry["source"],
  scope: string,
  engines: HarnaisHookEntry["engines"],
): HarnaisHookEntry[] {
  if (!existsSync(filePath)) return [];
  try {
    const parsed = JSON.parse(readFileSync(filePath, "utf8")) as {
      hooks?: Record<string, Array<{ matcher?: string; hooks?: Array<{ command?: string; type?: string }> }>>;
    };
    const hooksObj = parsed.hooks;
    if (!hooksObj || typeof hooksObj !== "object") return [];
    const out: HarnaisHookEntry[] = [];
    const seen = new Set<string>();
    for (const [event, groups] of Object.entries(hooksObj)) {
      if (!Array.isArray(groups)) continue;
      for (const g of groups) {
        const matcher = typeof g.matcher === "string" && g.matcher.trim() ? g.matcher.trim() : null;
        const list = Array.isArray(g.hooks) ? g.hooks : [];
        for (const h of list) {
          const cmd = typeof h.command === "string" ? h.command.trim() : "";
          if (!cmd) continue;
          const sub = source === "harnais" ? extractHarnaisSubcmd(cmd) : null;
          const meta = sub ? HARNAIS_HOOK_META[sub] : null;
          const key = `${source}:${scope}:${event}:${sub ?? cmd}`;
          if (seen.has(key)) {
            // Fusionne le matcher (ex. `usage` sur Read + Bash → `Read|Bash`).
            const existing = out.find((e) => e.id === key);
            if (existing && matcher && existing.matcher && !existing.matcher.includes(matcher)) {
              existing.matcher = `${existing.matcher}|${matcher}`;
            }
            continue;
          }
          seen.add(key);
          out.push({
            id: key,
            name: meta?.name ?? (sub ? `Harnais · ${sub}` : basename(cmd.split(/\s+/)[0] ?? event)),
            event,
            matcher,
            source,
            scope,
            engines,
            kind: meta?.kind ?? (event === "PreToolUse" ? "block" : event === "Notification" ? "notify" : "audit"),
            summary: meta?.summary ?? `Exécute : ${cmd.slice(0, 120)}`,
            command: sub ? `harnais ${sub}` : cmd.slice(0, 120),
            path: source === "harnais" ? null : filePath,
          });
        }
      }
    }
    return out;
  } catch {
    return [];
  }
}

function readHooksCatalog(harnaisRoot: string | null, roots: string[]): HarnaisHookEntry[] {
  const out: HarnaisHookEntry[] = [];
  if (harnaisRoot) {
    out.push(
      ...parseSettingsHooks(
        join(harnaisRoot, "hooks", "hooks.json"),
        "harnais",
        "Harnais · tous les agents",
        "both",
      ),
    );
  }
  const home = homedir();
  out.push(
    ...parseSettingsHooks(
      join(home, ".claude", "settings.json"),
      "user",
      "Global utilisateur (Claude)",
      "claude",
    ),
  );
  out.push(
    ...parseSettingsHooks(
      join(home, ".gemini", "settings.json"),
      "user",
      "Global utilisateur (Antigravity)",
      "antigravity",
    ),
  );

  // Scanne les hooks locaux dans les projets/agents de l'atelier (profondeur <= 4).
  const seenFiles = new Set<string>();
  const walkHooks = (dir: string, rootBase: string, depth: number) => {
    if (depth > 4) return;
    let entries;
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const ent of entries) {
      if (!ent.isDirectory()) continue;
      if (ent.name === ".claude") {
        const claudeDir = join(dir, ".claude");
        const relScope = relative(rootBase, dir).replace(/\\/g, "/") || basename(rootBase);
        const hooksDir = join(claudeDir, "hooks");
        const scriptByName = new Map<string, string>();
        if (existsSync(hooksDir)) {
          try {
            for (const f of readdirSync(hooksDir)) {
              if (!/\.(py|sh|ps1|mjs|js|ts)$/i.test(f) || f.startsWith("test_")) continue;
              const full = resolve(join(hooksDir, f));
              if (seenFiles.has(full.toLowerCase())) continue;
              seenFiles.add(full.toLowerCase());
              scriptByName.set(f.toLowerCase(), full);
            }
          } catch {
            /* ignore */
          }
        }
        const linkedScripts = new Set<string>();
        for (const sf of ["settings.json", "settings.local.json"]) {
          const sp = join(claudeDir, sf);
          if (!existsSync(sp)) continue;
          for (const h of parseSettingsHooks(sp, "project", relScope, "claude")) {
            // Si le hook appelle un script de `.claude/hooks/`, fusionne nom, résumé et chemin lisible.
            const ref = /[/\\]\.claude[/\\]hooks[/\\]([a-zA-Z0-9._-]+\.(?:py|sh|ps1|mjs|js|ts))/i.exec(h.command);
            if (ref) {
              const fname = ref[1]!.toLowerCase();
              const full = scriptByName.get(fname);
              if (full) {
                linkedScripts.add(fname);
                h.name = ref[1]!.replace(/\.[^.]+$/, "").replace(/[-_]+/g, " ");
                h.summary = summarizeScriptHeader(full);
                h.path = full;
              }
            }
            out.push(h);
          }
        }
        for (const [fname, full] of scriptByName) {
          if (linkedScripts.has(fname)) continue;
          const base = basename(full);
          out.push({
            id: `script:${full.toLowerCase()}`,
            name: base.replace(/\.[^.]+$/, "").replace(/[-_]+/g, " "),
            event: "Script local",
            matcher: null,
            source: "project",
            scope: relScope,
            engines: "claude",
            kind: "audit",
            summary: summarizeScriptHeader(full),
            command: base,
            path: full,
          });
        }
        continue;
      }
      if (ent.name.startsWith(".") || SKIP_SCAN_DIRS.has(ent.name)) continue;
      walkHooks(join(dir, ent.name), rootBase, depth + 1);
    }
  };
  for (const r of roots) {
    const abs = resolve(r);
    if (existsSync(abs)) walkHooks(abs, abs, 0);
  }
  return out;
}

function inspectInstructionFile(
  fullPath: string,
  level: HarnaisInstructionFile["level"],
  label: string,
  appliesTo: string,
  parentProject: string | null,
): HarnaisInstructionFile | null {
  try {
    const st = statSync(fullPath);
    if (!st.isFile()) return null;
    const raw = readFileSync(fullPath, "utf8");
    const lines = raw.split(/\r?\n/).length;
    const headings: string[] = [];
    for (const line of raw.split(/\r?\n/)) {
      const hm = /^##\s+(.+)$/.exec(line.trim());
      if (hm) {
        headings.push(hm[1]!.replace(/[*_`]/g, "").trim());
        if (headings.length >= 6) break;
      }
    }
    const cleaned = raw
      .replace(/^\s*---\s*\r?\n[\s\S]*?\r?\n---/, "")
      .replace(/<!--[\s\S]*?-->/g, "")
      .replace(/^\s*#[^\r\n]*\r?\n/, "")
      .trim();
    const paras = cleaned
      .split(/\r?\n\s*\r?\n/)
      .map((p) => p.trim())
      .filter((p) => p && !p.startsWith("#") && !p.startsWith("```") && !p.startsWith("|"));
    const summary = cleanSummary(paras[0] ?? headings.join(" · ") ?? "Consignes actives.");
    return {
      id: fullPath.toLowerCase(),
      level,
      label,
      appliesTo,
      path: fullPath,
      lines,
      sizeBytes: st.size,
      estimatedTokens: Math.max(1, Math.round(raw.length / 4)),
      headings,
      summary,
      parentProject,
    };
  } catch {
    return null;
  }
}

function readInstructionFiles(roots: string[]): HarnaisInstructionFile[] {
  const out: HarnaisInstructionFile[] = [];
  const seen = new Set<string>();
  const push = (entry: HarnaisInstructionFile | null) => {
    if (!entry) return;
    const key = entry.path.replace(/\\/g, "/").toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    out.push(entry);
  };

  const home = homedir();
  const userClaude = resolve(join(home, ".claude", "CLAUDE.md"));
  if (existsSync(userClaude)) {
    push(inspectInstructionFile(userClaude, "global_user", "Personnel global (~/.claude)", "Tous les projets Claude du PC", null));
  }
  const userGemini = resolve(join(home, ".gemini", "GEMINI.md"));
  if (existsSync(userGemini)) {
    push(inspectInstructionFile(userGemini, "global_user", "Global Antigravity (~/.gemini)", "Tous les projets Antigravity du PC", null));
  }

  for (const r of roots) {
    const absRoot = resolve(r);
    if (!existsSync(absRoot)) continue;
    const rootDoc = join(absRoot, "CLAUDE.md");
    if (existsSync(rootDoc)) {
      push(
        inspectInstructionFile(
          rootDoc,
          "global_atelier",
          `Méthode de l'atelier (${basename(absRoot)})`,
          `Hérité par tous les agents sous ${basename(absRoot)}`,
          null,
        ),
      );
    }

    const walkDocs = (dir: string, depth: number) => {
      if (depth > 4) return;
      let entries;
      try {
        entries = readdirSync(dir, { withFileTypes: true });
      } catch {
        return;
      }
      for (const ent of entries) {
        if (!ent.isDirectory()) continue;
        if (ent.name.startsWith(".") || SKIP_SCAN_DIRS.has(ent.name)) continue;
        const sub = join(dir, ent.name);
        const doc = join(sub, "CLAUDE.md");
        if (existsSync(doc)) {
          const rel = relative(absRoot, sub).replace(/\\/g, "/");
          const parts = rel.split("/").filter(Boolean);
          if (parts.length === 1) {
            push(inspectInstructionFile(doc, "project", parts[0]!, `Projet / agent ${parts[0]!}`, null));
          } else if (parts.length === 3 && parts[1]!.toLowerCase() === "agents") {
            push(
              inspectInstructionFile(
                doc,
                "agent",
                `${parts[0]!} · ${parts[2]!}`,
                `Agent ${parts[2]!} (équipe ${parts[0]!})`,
                parts[0]!,
              ),
            );
          } else {
            const subLabel = parts.slice(1).join("/");
            push(
              inspectInstructionFile(
                doc,
                "agent",
                `${parts[0]!} · ${subLabel}`,
                `Sous-dossier ${subLabel} (${parts[0]!})`,
                parts[0]!,
              ),
            );
          }
        }
        walkDocs(sub, depth + 1);
      }
    };
    walkDocs(absRoot, 1);
  }

  const order: Record<HarnaisInstructionFile["level"], number> = {
    global_user: 0,
    global_atelier: 1,
    project: 2,
    agent: 3,
  };
  return out.sort((a, b) => order[a.level] - order[b.level] || a.label.localeCompare(b.label, "fr"));
}

/** Lecture seule sécurisée d'un fichier CLAUDE.md / GEMINI.md ou script de hook local. */
export function readHarnaisDoc(
  roots: string[],
  targetPath: string,
): { ok: boolean; path: string; content: string; truncated: boolean; error?: string } {
  const abs = resolve(targetPath);
  const name = basename(abs);
  const lower = abs.replace(/\\/g, "/").toLowerCase();
  const home = homedir().replace(/\\/g, "/").toLowerCase();
  const isGlobalDoc =
    lower === `${home}/.claude/claude.md` ||
    lower === `${home}/.gemini/gemini.md` ||
    lower === `${home}/.claude/agents.md`;
  const isRootDoc = isInsideRoots(abs, roots) && /\.md$/i.test(name);
  const isLocalHookScript =
    isInsideRoots(abs, roots) &&
    lower.includes("/.claude/hooks/") &&
    /\.(py|sh|ps1|mjs|js|ts)$/i.test(name);
  if (!isGlobalDoc && !isRootDoc && !isLocalHookScript) {
    return { ok: false, path: abs, content: "", truncated: false, error: "Fichier non autorisé en lecture ici." };
  }
  if (!existsSync(abs)) {
    return { ok: false, path: abs, content: "", truncated: false, error: "Fichier introuvable." };
  }
  try {
    const raw = readFileSync(abs, "utf8");
    const MAX = 65_536;
    const truncated = raw.length > MAX;
    return { ok: true, path: abs, content: truncated ? raw.slice(0, MAX) : raw, truncated };
  } catch {
    return { ok: false, path: abs, content: "", truncated: false, error: "Impossible de lire le fichier." };
  }
}

function summarizeMarkdownFile(fullPath: string): { lines: number; sizeBytes: number; updatedAt: number; summary: string } | null {
  try {
    const st = statSync(fullPath);
    if (!st.isFile()) return null;
    const raw = readFileSync(fullPath, "utf8");
    const lines = raw.split(/\r?\n/).length;
    const cleaned = raw
      .replace(/^\s*---\s*\r?\n[\s\S]*?\r?\n---/, "")
      .replace(/<!--[\s\S]*?-->/g, "")
      .replace(/^\s*#[^\r\n]*\r?\n/, "")
      .trim();
    const firstPara = cleaned
      .split(/\r?\n\s*\r?\n/)
      .map((p) => p.trim())
      .find((p) => p && !p.startsWith("#") && !p.startsWith("```") && !p.startsWith("|"));
    const firstHeading = /^##?\s+(.+)$/m.exec(raw)?.[1]?.replace(/[*_`]/g, "").trim();
    const summary = cleanSummary(firstPara ?? firstHeading ?? "Fichier Markdown.");
    return { lines, sizeBytes: st.size, updatedAt: Math.round(st.mtimeMs), summary };
  } catch {
    return null;
  }
}

/** Inventorie tous les fichiers Markdown d'un agent (consignes, brain/fact, brain/mind, docs). */
export function readAgentMemory(roots: string[], targetCwd: string): AgentMemoryResponse {
  const empty = (error: string): AgentMemoryResponse => ({
    ok: false,
    cwd: targetCwd,
    teamRoot: null,
    files: [],
    counts: { identity: 0, fact: 0, mind: 0, docs: 0 },
    error,
  });
  const abs = resolve(targetCwd);
  if (!isInsideRoots(abs, roots)) return empty("Dossier hors des racines autorisées.");
  if (!existsSync(abs)) return empty("Dossier d'agent introuvable.");

  const parentDir = dirname(abs);
  const grandParent = dirname(parentDir);
  const isTeamMember = basename(parentDir).toLowerCase() === "agents" && isInsideRoots(grandParent, roots);
  const teamRoot = isTeamMember ? grandParent : null;
  const agentName = basename(abs);

  const files: AgentMemoryFile[] = [];
  const seen = new Set<string>();
  const addFile = (fullPath: string, relPath: string, group: AgentMemoryFile["group"], shared = false) => {
    const key = resolve(fullPath).replace(/\\/g, "/").toLowerCase();
    if (seen.has(key)) return;
    const meta = summarizeMarkdownFile(fullPath);
    if (!meta) return;
    seen.add(key);
    files.push({
      path: resolve(fullPath),
      relPath,
      name: basename(fullPath),
      group,
      shared,
      ...meta,
    });
  };

  const scanMdDir = (dir: string, prefix: string, group: AgentMemoryFile["group"], shared: boolean, maxDepth: number, depth = 0) => {
    if (depth > maxDepth || !existsSync(dir)) return;
    let entries;
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    entries.sort((a, b) => a.name.localeCompare(b.name, "fr"));
    for (const ent of entries) {
      if (files.length >= 120) return;
      if (ent.name.startsWith(".") || SKIP_SCAN_DIRS.has(ent.name)) continue;
      const full = join(dir, ent.name);
      const rel = prefix ? `${prefix}/${ent.name}` : ent.name;
      if (ent.isDirectory()) {
        scanMdDir(full, rel, group, shared, maxDepth, depth + 1);
      } else if (ent.isFile() && /\.md$/i.test(ent.name)) {
        addFile(full, rel, group, shared);
      }
    }
  };

  // 1. Identité & consignes
  for (const name of ["CLAUDE.md", "CLAUDE.local.md", "AGENTS.md", "GEMINI.md"]) {
    const p = join(abs, name);
    if (existsSync(p)) addFile(p, name, "identity", false);
  }
  if (teamRoot) {
    for (const name of ["CLAUDE.md", "AGENTS.md"]) {
      const p = join(teamRoot, name);
      if (existsSync(p)) addFile(p, `équipe · ${name}`, "identity", true);
    }
  }

  // 2. Mémoire durable (brain/fact, ou fact/ en forme équipe déménagée)
  const localFact = existsSync(join(abs, "brain", "fact"))
    ? join(abs, "brain", "fact")
    : existsSync(join(abs, "fact"))
      ? join(abs, "fact")
      : null;
  if (localFact) {
    const label = localFact === join(abs, "fact") ? "fact" : "brain/fact";
    scanMdDir(localFact, label, "fact", false, 3);
  }
  if (teamRoot) {
    const sharedBrainFact = join(teamRoot, "brain", "fact");
    const sharedRootFact = join(teamRoot, "fact");
    if (existsSync(sharedBrainFact)) scanMdDir(sharedBrainFact, "équipe · brain/fact", "fact", true, 3);
    else if (existsSync(sharedRootFact)) scanMdDir(sharedRootFact, "équipe · fact", "fact", true, 3);
  }

  // 3. Mémoire de travail (brain/mind, ou fichiers de travail directs d'un agent d'équipe)
  if (teamRoot) {
    const agentMind = join(teamRoot, "brain", "mind", agentName);
    if (existsSync(agentMind)) scanMdDir(agentMind, `brain/mind/${agentName}`, "mind", false, 3);
  }
  const localMind = join(abs, "brain", "mind");
  if (existsSync(localMind)) scanMdDir(localMind, "brain/mind", "mind", false, 3);
  for (const name of ["todo.md", "etat.md", "operations.md", "notes.md", "memoire.md"]) {
    const p = join(abs, name);
    if (existsSync(p)) addFile(p, name, "mind", false);
  }

  // 4. Autres fichiers .md du dossier (racine + docs/)
  try {
    const rootEntries = readdirSync(abs, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name, "fr"));
    for (const ent of rootEntries) {
      if (files.length >= 120) break;
      if (ent.isFile() && /\.md$/i.test(ent.name)) {
        addFile(join(abs, ent.name), ent.name, "docs", false);
      }
    }
  } catch {
    /* ignore */
  }
  if (existsSync(join(abs, "docs"))) scanMdDir(join(abs, "docs"), "docs", "docs", false, 2);
  if (teamRoot && existsSync(join(teamRoot, "docs"))) scanMdDir(join(teamRoot, "docs"), "équipe · docs", "docs", true, 2);

  const counts = {
    identity: files.filter((f) => f.group === "identity").length,
    fact: files.filter((f) => f.group === "fact").length,
    mind: files.filter((f) => f.group === "mind").length,
    docs: files.filter((f) => f.group === "docs").length,
  };
  return { ok: true, cwd: abs, teamRoot, files, counts };
}

/** Construit la vue complète Outils & Atelier pour HUD. */
export function getHarnaisOverview(roots: string[], projects: Project[], compte?: string): HarnaisOverview {
  const harnaisRoot = findHarnaisRoot(roots, homedir(), compte);
  const version = harnaisRoot ? readHarnaisVersion(harnaisRoot) : null;
  const pythonAvailable = Boolean(findPython());
  const profilsDir = findProfilsDir(roots);
  const atelierRoot = roots.length ? resolve(roots[0]!) : null;
  const installed = readInstalledPlugins(compte);
  const agents = projects.map((p) => inspectAgentHarnais(p.path, p.name, version, installed));
  const hooks = readHooksCatalog(harnaisRoot, roots);
  const instructions = readInstructionFiles(roots);
  return {
    available: Boolean(harnaisRoot),
    version,
    root: harnaisRoot,
    pythonAvailable,
    profilsDir,
    atelierRoot,
    tools: HARNAIS_TOOLS,
    skills: harnaisRoot ? readSkills(harnaisRoot) : [],
    toolTypes: HARNAIS_TOOL_TYPES,
    workflows: HARNAIS_WORKFLOWS,
    profiles: readProfileSheets(profilsDir),
    agents,
    hooks,
    instructions,
    guardsCount: hooks.filter((h) => h.source === "harnais").length,
  };
}

/** Exécute le veilleur de répétitions en lecture seule (`harnais repetitions --json`). */
export async function runRepetitionsReport(
  roots: string[],
  opts: { cwd?: string; days?: number } = {},
): Promise<HarnaisRepetitionsReport> {
  const days = Math.max(1, Math.min(90, opts.days ?? 30));
  const scope = opts.cwd ? basename(opts.cwd) : "Tout le poste";
  const harnaisRoot = findHarnaisRoot(roots);
  if (!harnaisRoot) {
    return { available: false, days, scope, items: [], rawSummary: null, error: "Paquet harnais introuvable sur cette machine." };
  }
  const args = ["repetitions"];
  if (opts.cwd) args.push(opts.cwd);
  else args.push("--tous");
  args.push("--jours", String(days), "--max", "25", "--json");
  const res = await runHarnais(harnaisRoot, args, { timeoutMs: 30_000 });
  if (!res.ok) {
    return { available: true, days, scope, items: [], rawSummary: null, error: res.stderr.trim() || "Impossible d'exécuter le veilleur." };
  }
  try {
    const parsed = JSON.parse(res.stdout) as {
      dossiers?: number;
      candidats?: Array<{
        famille?: string;
        categorie?: string;
        forme?: string;
        fois?: number;
        sessions?: number;
        jetons_reecrits?: number;
        jetons_lus?: number;
        agents?: string[];
      }>;
    };
    const items: HarnaisRepetitionItem[] = (parsed.candidats ?? []).map((c) => ({
      family: c.famille ?? "geste",
      target: c.categorie ?? "",
      label: c.forme ?? c.categorie ?? "Geste répétitif",
      count: c.fois ?? 0,
      sessions: c.sessions ?? 0,
      estimatedTokens: Math.round((c.jetons_reecrits ?? 0) + (c.jetons_lus ?? 0)),
      folder: c.agents?.length ? c.agents.slice(0, 4).join(", ") : null,
    }));
    const rawSummary = `${pluriel(parsed.dossiers ?? 0, "dossier analysé", "dossiers analysés")} sur ${days} jours · ${pluriel(items.length, "piste")} d'outillage.`;
    return { available: true, days, scope, items, rawSummary, error: null };
  } catch {
    return { available: true, days, scope, items: [], rawSummary: null, error: "Sortie JSON du veilleur illisible." };
  }
}

/** Délai de la mesure : elle lit tout l'atelier (une trentaine de secondes sur un parc de 36 agents). */
export const HEALTH_TIMEOUT_MS = 120_000;

const ANCIEN_PAQUET = "Le paquet installé ne sait pas encore mesurer (publier la 0.21).";

// Une seule mesure à la fois par racine : un second « relever » attend la première au lieu d'en lancer une autre.
const healthInFlight = new Map<string, Promise<HarnaisHealthReport>>();

/**
 * Relève la santé du parc (`harnais mesure --json --racine <atelier>`), en lecture seule.
 * Ne rend jamais une liste vide sans dire pourquoi : paquet absent, paquet trop ancien
 * pour mesurer, ou commande en échec ont chacun leur `etat`.
 */
export function runHealthReport(roots: string[], opts: { timeoutMs?: number } = {}): Promise<HarnaisHealthReport> {
  // La racine de l'atelier est celle que HUD montre déjà pour ses agents (voir `getHarnaisOverview`).
  const racine = roots.length ? resolve(roots[0]!) : null;
  const key = racine ?? "";
  const pending = healthInFlight.get(key);
  if (pending) return pending;
  const run = measureHealth(roots, racine, opts.timeoutMs ?? HEALTH_TIMEOUT_MS).finally(() => healthInFlight.delete(key));
  healthInFlight.set(key, run);
  return run;
}

async function measureHealth(roots: string[], racine: string | null, timeoutMs: number): Promise<HarnaisHealthReport> {
  const harnaisRoot = findHarnaisRoot(roots);
  if (!harnaisRoot) {
    return { etat: "absent", version: null, racine, mesure: null, error: "Paquet harnais introuvable sur cette machine." };
  }
  const version = readHarnaisVersion(harnaisRoot);
  if (!racine) {
    return { etat: "erreur", version, racine, mesure: null, error: "Aucune racine d'atelier configurée." };
  }
  const res = await runHarnais(harnaisRoot, ["mesure", "--json", "--racine", racine], { cwd: racine, timeoutMs });
  const stderr = stripAnsi(res.stderr);
  // Le paquet ne bloque pas sur une sous-commande inconnue : il le dit sur stderr et sort en 0.
  if (/sous-commande inconnue/i.test(stderr)) {
    return { etat: "ancien", version, racine, mesure: null, error: ANCIEN_PAQUET };
  }
  if (res.code === null) {
    return { etat: "erreur", version, racine, mesure: null, error: `Mesure interrompue : délai de ${Math.round(timeoutMs / 1000)} s dépassé.` };
  }
  if (!res.ok) {
    return { etat: "erreur", version, racine, mesure: null, error: stderr || `La mesure a échoué (code ${res.code}).` };
  }
  let raw: unknown;
  try {
    raw = JSON.parse(res.stdout);
  } catch {
    // Sortie vide ou en texte : ce paquet ne connaît pas `mesure --json`.
    return { etat: "ancien", version, racine, mesure: null, error: ANCIEN_PAQUET };
  }
  const parsed = HarnaisMesure.safeParse(raw);
  if (!parsed.success) {
    const format = raw && typeof raw === "object" && "format" in raw ? String((raw as { format: unknown }).format) : "absent";
    const first = parsed.error.issues[0];
    const where = first ? ` (${first.path.join(".") || "racine"} : ${first.message})` : "";
    return { etat: "erreur", version, racine, mesure: null, error: `Sortie de mesure illisible, format ${format}${where}.` };
  }
  return { etat: "ok", version, racine, mesure: parsed.data, error: null };
}

const ANCIEN_SAUVEGARDE = "Le paquet installé ne sait pas encore faire l'inventaire de la sauvegarde (publier la 1.1).";

/**
 * L'inventaire à blanc de la sauvegarde de l'atelier (`harnais sauvegarde inventaire --json --racine <atelier>`) :
 * ce qui partirait, agent par agent, et ce qui reste sur le poste avec sa raison. Rien n'est écrit ni envoyé.
 * Comme la santé, jamais une liste vide sans dire pourquoi.
 */
export async function runBackupInventory(roots: string[], opts: { timeoutMs?: number } = {}): Promise<SauvegardeReport> {
  const racine = roots.length ? resolve(roots[0]!) : null;
  const harnaisRoot = findHarnaisRoot(roots);
  if (!harnaisRoot) {
    return { etat: "absent", version: null, racine, inventaire: null, error: "Paquet harnais introuvable sur cette machine." };
  }
  const version = readHarnaisVersion(harnaisRoot);
  if (!racine) return { etat: "erreur", version, racine, inventaire: null, error: "Aucune racine d'atelier configurée." };
  const timeoutMs = opts.timeoutMs ?? HEALTH_TIMEOUT_MS;
  const res = await runHarnais(harnaisRoot, ["sauvegarde", "inventaire", "--json", "--racine", racine], { cwd: racine, timeoutMs });
  const stderr = stripAnsi(res.stderr);
  if (/sous-commande inconnue/i.test(stderr)) return { etat: "ancien", version, racine, inventaire: null, error: ANCIEN_SAUVEGARDE };
  if (res.code === null) {
    return { etat: "erreur", version, racine, inventaire: null, error: `Inventaire interrompu : délai de ${Math.round(timeoutMs / 1000)} s dépassé.` };
  }
  if (!res.ok) return { etat: "erreur", version, racine, inventaire: null, error: stderr || `L'inventaire a échoué (code ${res.code}).` };
  let raw: unknown;
  try {
    raw = JSON.parse(res.stdout);
  } catch {
    return { etat: "ancien", version, racine, inventaire: null, error: ANCIEN_SAUVEGARDE };
  }
  const parsed = SauvegardeInventaire.safeParse(raw);
  if (!parsed.success) {
    const first = parsed.error.issues[0];
    const where = first ? ` (${first.path.join(".") || "racine"} : ${first.message})` : "";
    return { etat: "erreur", version, racine, inventaire: null, error: `Sortie d'inventaire illisible${where}.` };
  }
  return { etat: "ok", version, racine, inventaire: parsed.data, error: null };
}

/**
 * Vérifie qu'un chemin reste bien à l'intérieur des dossiers autorisés (`config.roots`). Le chemin réel quand il
 * existe : une jonction ou un lien posé sous une racine ne mène pas ailleurs.
 */
export function isInsideRoots(target: string, roots: string[]): boolean {
  const reel = (p: string) => {
    const abs = resolve(p);
    try {
      return realpathSync.native(abs);
    } catch {
      return abs;
    }
  };
  const abs = reel(target);
  return roots.some((r) => {
    const base = reel(r);
    const rel = relative(base, abs);
    return rel === "" || (!rel.startsWith("..") && !rel.startsWith("/") && !/^[a-zA-Z]:/.test(rel));
  });
}

function sanitizeAgentName(raw: string): string {
  return raw
    .trim()
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, "")
    .replace(/\s+/g, "-")
    .replace(/^\.+/, "")
    .slice(0, 64);
}

/** Calcule les outils à refuser et l'économie de jetons d'après les types cochés. */
export function computeDeniedTools(enabledTypes: string[]): { deniedTools: string[]; savedTokensEstimate: number } {
  const wanted = new Set(enabledTypes);
  const denied: string[] = [];
  for (const t of HARNAIS_TOOL_TYPES) {
    if (wanted.has(t.id)) continue;
    for (const tool of t.tools) {
      if (!denied.includes(tool)) denied.push(tool);
    }
  }
  const savedTokensEstimate = denied.reduce((sum, tool) => sum + (TOOL_WEIGHTS[tool] ?? 0), 0);
  return { deniedTools: denied, savedTokensEstimate };
}

function workflowsMarkdownSection(enabledWorkflows: string[]): string {
  const lines = enabledWorkflows
    .map((id) => WORKFLOW_DIRECTIVES[id])
    .filter((l): l is string => Boolean(l));
  if (!lines.length) return "";
  return `\n## Outils métier imposés\n\n${lines.join("\n")}\n`;
}

/** Ce qui empêcherait de compléter des réglages existants, dit avant d'avoir rien créé ; `null` si tout se lit. */
export function reglagesIllisibles(files: string[]): string | null {
  for (const f of files) {
    try {
      lireReglages(f);
    } catch (e) {
      return (e as Error).message;
    }
  }
  return null;
}

function mergeSettingsFile(
  settingsPath: string,
  opts: { expert?: boolean; deniedTools: string[] },
): void {
  const settings = lireReglages(settingsPath);
  settings.enabledPlugins = { ...((settings.enabledPlugins as Record<string, boolean>) ?? {}), "harnais@atelier": true };
  if (opts.expert) {
    settings.env = { ...((settings.env as Record<string, string>) ?? {}), HARNAIS_PROFIL: "expert" };
  }
  if (opts.deniedTools.length > 0) {
    const perms = (settings.permissions as { allow?: string[]; deny?: string[]; ask?: string[] }) ?? {};
    const existingDeny = Array.isArray(perms.deny) ? perms.deny : [];
    const merged = Array.from(new Set([...existingDeny, ...opts.deniedTools]));
    settings.permissions = { ...perms, deny: merged };
  }
  ecrireReglages(settingsPath, JSON.stringify(settings, null, 2) + "\n");
}

/** Le but, là où le paquet l'attend : l'en-tête de `base.md`, qu'il pose « À REMPLIR ». Un but déjà écrit reste. */
function poserCap(base: string, cap: string | undefined): void {
  if (!cap || !existsSync(base)) return;
  const cur = readFileSync(base, "utf8");
  const next = cur.replace(/^cap: À REMPLIR.*$/m, () => `cap: ${cap.replace(/\s+/g, " ")}`);
  if (next !== cur) writeFileSync(base, next, "utf8");
}

/** Prévisualise (à blanc) ou crée un nouvel agent ou une équipe triptyque au harnais. */
export async function createAgentWithHarnais(
  roots: string[],
  req: CreateAgentRequest,
  compte?: string,
): Promise<CreateAgentResult> {
  const cleanName = sanitizeAgentName(req.name);
  if (!cleanName) {
    return { ok: false, dryRun: req.dryRun, cwd: "", alreadyExists: false, files: [], deniedTools: [], savedTokensEstimate: 0, harnaisApplied: false, createdAgents: [], error: "Nom d'agent ou de projet invalide." };
  }
  const parentAbs = resolve(req.parentDir);
  if (!isInsideRoots(parentAbs, roots)) {
    return { ok: false, dryRun: req.dryRun, cwd: parentAbs, alreadyExists: false, files: [], deniedTools: [], savedTokensEstimate: 0, harnaisApplied: false, createdAgents: [], error: "Le dossier cible doit être dans un dossier autorisé de HUD." };
  }

  const { deniedTools, savedTokensEstimate } = computeDeniedTools(req.enabledToolTypes);
  const workflowsBlock = workflowsMarkdownSection(req.enabledWorkflows ?? []);
  const harnaisRoot = findHarnaisRoot(roots, homedir(), compte);

  // ── Mode Équipe projet (triptyque PO · QA · OPS + optionnel NXT) ──────────
  if (req.mode === "team_project") {
    const targetDir = join(parentAbs, cleanName);
    const alreadyExists = existsSync(targetDir);
    const members = (req.teamMembers?.length ? req.teamMembers : [
      { name: "PO", role: "po" as const },
      { name: "QA", role: "qa" as const },
      { name: "OPS", role: "ops" as const },
    ]).map((m) => ({ name: sanitizeAgentName(m.name) || m.role.toUpperCase(), role: m.role }));

    // Le paquet range la mémoire d'une équipe neuve à la racine, dans `fact/` ; `brain/` n'est que le repli sans lui.
    const faits = harnaisRoot ? "fact" : "brain/fact";
    const plannedPaths = [
      "CLAUDE.md",
      ...(req.createAgentsMd ? ["AGENTS.md"] : []),
      `${faits}/base.md`,
      `${faits}/roles.md`,
      ...(harnaisRoot ? ["fact/rules.md"] : ["brain/fact/workflow.md"]),
      ...members.flatMap((m) => [
        `agents/${m.name}/CLAUDE.md`,
        `agents/${m.name}/.claude/settings.json`,
      ]),
    ];
    const files = plannedPaths.map((p) => {
      const full = join(targetDir, p);
      const exists = existsSync(full);
      const action: "create" | "keep" | "update" = !exists ? "create" : p.endsWith(".claude/settings.json") ? "update" : "keep";
      return { path: p, action };
    });
    const createdAgents = members.map((m) => ({
      name: `${cleanName} · ${m.name}`,
      cwd: join(targetDir, "agents", m.name),
      role: m.role,
    }));
    const illisible = reglagesIllisibles(members.map((m) => join(targetDir, "agents", m.name, ".claude", "settings.json")));
    if (illisible) return { ok: false, dryRun: req.dryRun, cwd: targetDir, alreadyExists, files: [], deniedTools: [], savedTokensEstimate: 0, harnaisApplied: false, createdAgents: [], error: illisible };

    if (req.dryRun) {
      return {
        ok: true,
        dryRun: true,
        cwd: targetDir,
        alreadyExists,
        files,
        deniedTools,
        savedTokensEstimate,
        harnaisApplied: Boolean(harnaisRoot),
        createdAgents,
      };
    }

    mkdirSync(targetDir, { recursive: true });
    let harnaisApplied = false;
    let harnaisRaison: string | null = null;
    if (harnaisRoot) {
      const namesArg = members.map((m) => m.name).join(",");
      const rolesArg = members.map((m) => m.role).join(",");
      const res = await runHarnais(
        harnaisRoot,
        ["adopte", targetDir, "--equipe", namesArg, "--modeles", rolesArg, "--go"],
        { cwd: targetDir, timeoutMs: 60_000 },
      );
      harnaisApplied = res.ok;
      if (!res.ok) harnaisRaison = raisonDe(res);
    }

    const ensureTeamFile = (relPath: string, content: string) => {
      const full = join(targetDir, relPath);
      mkdirSync(dirname(full), { recursive: true });
      if (!existsSync(full)) writeFileSync(full, content, "utf8");
    };
    const capLine = req.cap?.trim() || `Projet équipe ${cleanName} (${members.map((m) => m.name).join(" · ")}).`;

    // Une seconde mémoire masquerait la première : le harnais lirait `brain/` et plus `fact/rules.md`, qui ferme la
    // Production (mesuré par Harness le 30/12 : un clic suffisait à PO au lieu d'un refus).
    if (existsSync(join(targetDir, "fact"))) poserCap(join(targetDir, "fact", "base.md"), req.cap?.trim());
    else {
      ensureTeamFile("brain/fact/base.md", `---\ncap: ${capLine}\n---\n\n# ${cleanName}\n\n## Nature\n\n${capLine}\n`);
      ensureTeamFile(
        "brain/fact/roles.md",
        `# Rôles — ${cleanName}\n\n${members.map((m) => `- **${m.name}** (${m.role.toUpperCase()})`).join("\n")}\n`,
      );
      ensureTeamFile("brain/fact/workflow.md", `# Comment procéder — ${cleanName}\n\nÀ REMPLIR.\n`);
    }

    // Enrichir le CLAUDE.md racine (hérité par tous les membres) avec le cap et les super-outils activés.
    const rootClaude = join(targetDir, "CLAUDE.md");
    if (!existsSync(rootClaude)) {
      writeFileSync(rootClaude, `# ${cleanName}\n\n${capLine}\n${workflowsBlock}`, "utf8");
    } else {
      const cur = readFileSync(rootClaude, "utf8");
      let next = cur;
      if (req.cap?.trim() && !next.includes(req.cap.trim()) && (/À REMPLIR|A REMPLIR/i.test(cur) || cur.trim().length < 400)) {
        next = `${next.trimEnd()}\n\n${req.cap.trim()}\n`;
      }
      if (workflowsBlock && !next.includes("## Outils métier imposés")) {
        next = `${next.trimEnd()}\n${workflowsBlock}`;
      }
      if (next !== cur) writeFileSync(rootClaude, next, "utf8");
    }

    if (req.createAgentsMd) {
      ensureTeamFile(
        "AGENTS.md",
        `# ${cleanName}\n\nLes consignes communes de cette équipe vivent dans \`CLAUDE.md\` et celles de chaque agent dans \`agents/<nom>/CLAUDE.md\`.\n`,
      );
    }

    // Pour chaque agent de l'équipe : créer le dossier de repli si nécessaire et fusionner les outils choisis
    // en préservant les règles d'isolation d'équipe posées par `harnais adopte --equipe`.
    for (const m of members) {
      const mDir = join(targetDir, "agents", m.name);
      mkdirSync(mDir, { recursive: true });
      ensureTeamFile(`agents/${m.name}/CLAUDE.md`, `# ${cleanName} — ${m.name}\n\nRôle : ${m.role.toUpperCase()}.\n`);
      mergeSettingsFile(join(mDir, ".claude", "settings.json"), { deniedTools });
    }

    return {
      ok: true,
      dryRun: false,
      cwd: targetDir,
      alreadyExists,
      files,
      deniedTools,
      savedTokensEstimate,
      harnaisApplied,
      harnaisRaison,
      createdAgents,
    };
  }

  // ── Mode Agent seul ou ajout dans une équipe existante ────────────────────
  const targetDir = req.mode === "team_member" ? join(parentAbs, "agents", cleanName) : join(parentAbs, cleanName);
  const alreadyExists = existsSync(targetDir);
  // Dans une équipe, les faits sont ceux du projet et l'état de chacun est à la place que l'équipe lui donne.
  const equipe = req.mode === "team_member" && existsSync(join(parentAbs, "agents"));
  const formeRacine = equipe && existsSync(join(parentAbs, "fact"));
  const dansEquipe = formeRacine || (equipe && existsSync(join(parentAbs, "brain", "fact")));

  const plannedPaths = [
    "CLAUDE.md",
    ...(req.createAgentsMd ? ["AGENTS.md"] : []),
    ...(dansEquipe
      ? formeRacine ? ["state.md", "todo.md"] : [`../../brain/mind/${cleanName}/state.md`, `../../brain/mind/${cleanName}/todo.md`]
      : ["brain/fact/base.md", "brain/fact/stack.md", "brain/fact/architecture.md", "brain/fact/rules.md", "brain/fact/workflow.md", "brain/mind/state.md", "brain/mind/todo.md"]),
    ".claude/settings.json",
  ];
  const files = plannedPaths.map((p) => {
    const full = join(targetDir, p);
    const exists = existsSync(full);
    const action: "create" | "keep" | "update" = !exists ? "create" : p === ".claude/settings.json" ? "update" : "keep";
    return { path: p, action };
  });
  const createdAgents = [{ name: cleanName, cwd: targetDir, role: req.harnaisProfil }];
  const illisible = reglagesIllisibles([join(targetDir, ".claude", "settings.json")]);
  if (illisible) return { ok: false, dryRun: req.dryRun, cwd: targetDir, alreadyExists, files: [], deniedTools: [], savedTokensEstimate: 0, harnaisApplied: false, createdAgents: [], error: illisible };

  if (req.dryRun) {
    return {
      ok: true,
      dryRun: true,
      cwd: targetDir,
      alreadyExists,
      files,
      deniedTools,
      savedTokensEstimate,
      harnaisApplied: Boolean(harnaisRoot),
      createdAgents,
    };
  }

  // Exécution réelle : purement additive, ne détruit jamais de fichier existant.
  const esprit = !dansEquipe ? "brain/mind" : formeRacine ? "." : `../../brain/mind/${cleanName}`;
  const todoPath = join(targetDir, esprit, "todo.md");
  const todoExistedBefore = existsSync(todoPath);
  mkdirSync(targetDir, { recursive: true });
  let harnaisApplied = false;
  let harnaisRaison: string | null = null;
  if (harnaisRoot) {
    const geste = dansEquipe ? ["equipe", "--project-root", parentAbs, "--agents", cleanName, "--go"] : ["adopte", targetDir, "--go"];
    const res = await runHarnais(harnaisRoot, geste, { cwd: dansEquipe ? parentAbs : targetDir, timeoutMs: 60_000 });
    harnaisApplied = res.ok;
    if (!res.ok) harnaisRaison = raisonDe(res);
  }

  // Complément additif si le harnais n'est pas installé ou n'a pas créé certains fichiers.
  const ensureFile = (relPath: string, content: string) => {
    const full = join(targetDir, relPath);
    mkdirSync(dirname(full), { recursive: true });
    if (!existsSync(full)) writeFileSync(full, content, "utf8");
  };

  const capLine = req.cap?.trim() || `Mission de l'agent ${cleanName} (à préciser).`;
  const profileLine = req.profileSheet ? `\nTon métier : \`${req.profileSheet}\`.\n` : "";

  if (!dansEquipe) {
    ensureFile(
      "brain/fact/base.md",
      `---\ncap: ${capLine}\n---\n\n# ${cleanName}\n\n## Nature\n\n${capLine}\n`,
    );
    ensureFile("brain/fact/stack.md", `# Stack — ${cleanName}\n\n## Les outils\n\nÀ REMPLIR.\n`);
    ensureFile("brain/fact/architecture.md", `# Architecture — ${cleanName}\n\n## Comment c'est agencé\n\nÀ REMPLIR.\n`);
    ensureFile("brain/fact/rules.md", `# Règles — ${cleanName}\n\nÀ REMPLIR.\n`);
    ensureFile("brain/fact/workflow.md", `# Comment procéder — ${cleanName}\n\nÀ REMPLIR.\n`);
    poserCap(join(targetDir, "brain", "fact", "base.md"), req.cap?.trim());
  }
  ensureFile(`${esprit}/state.md`, `# État — ${cleanName}\n\nAgent initialisé depuis HUD.\n`);
  const starterParcours = `## Parcours — Démarrage\n- [>] Cadrer le cap et vérifier les faits de base — sortie : base.md et rules.md renseignés\n- [ ] Réaliser la première tâche demandée — sortie : livrable vérifié\n`;
  if (!existsSync(todoPath)) {
    mkdirSync(dirname(todoPath), { recursive: true });
    writeFileSync(todoPath, `# Todo — ${cleanName}\n\n${starterParcours}`, "utf8");
  } else if (!todoExistedBefore) {
    const curTodo = readFileSync(todoPath, "utf8");
    if (!/^##\s+Parcours\b/im.test(curTodo)) {
      writeFileSync(todoPath, `${curTodo.trimEnd()}\n\n${starterParcours}`, "utf8");
    }
  }

  // CLAUDE.md : créé s'il est absent, ou enrichi si c'est encore le gabarit vierge posé par adopte.
  const claudeMdPath = join(targetDir, "CLAUDE.md");
  const claudeContent = `# ${cleanName}\n\n${capLine}\n${profileLine}${workflowsBlock}`;
  if (!existsSync(claudeMdPath)) {
    writeFileSync(claudeMdPath, claudeContent, "utf8");
  } else {
    const cur = readFileSync(claudeMdPath, "utf8");
    const isTemplate = /À REMPLIR|A REMPLIR/i.test(cur) || cur.trim().length < 220 || (dansEquipe && !alreadyExists);
    if (isTemplate) {
      let next = cur;
      if (req.cap?.trim() && !next.includes(req.cap.trim())) {
        next = `${next.trimEnd()}\n\n${req.cap.trim()}\n`;
      }
      if (req.profileSheet && !next.includes(req.profileSheet)) {
        next = `${next.trimEnd()}\n\nTon métier : \`${req.profileSheet}\`.\n`;
      }
      if (workflowsBlock && !next.includes("## Outils métier imposés")) {
        next = `${next.trimEnd()}\n${workflowsBlock}`;
      }
      if (next !== cur) writeFileSync(claudeMdPath, next, "utf8");
    }
  }

  if (req.createAgentsMd) {
    ensureFile(
      "AGENTS.md",
      `# ${cleanName}\n\nLes consignes de cet agent vivent dans \`CLAUDE.md\` (source unique partagée entre Claude Code, Antigravity et les autres moteurs).\n\nLis \`CLAUDE.md\` et \`brain/fact/base.md\` avant d'agir.\n`,
    );
  }

  mergeSettingsFile(join(targetDir, ".claude", "settings.json"), {
    expert: req.harnaisProfil === "expert",
    deniedTools,
  });

  return {
    ok: true,
    dryRun: false,
    cwd: targetDir,
    alreadyExists,
    files,
    deniedTools,
    savedTokensEstimate,
    harnaisApplied,
    harnaisRaison,
    createdAgents,
  };
}

/** Ce que le paquet a répondu quand il n'a pas pu monter la mémoire, pour l'humain. */
const raisonDe = (s: { stdout: string; stderr: string }): string => stripAnsi(s.stderr.trim() || s.stdout.trim()).slice(-300) || "le paquet n'a pas dit pourquoi";

const ANSI_RE = /\x1b\[[0-9;]*[a-zA-Z]/g;
export function stripAnsi(text: string): string {
  return text.replace(ANSI_RE, "").trim();
}

export function findTodoPath(cwd: string): string | null {
  const candidates = [
    join(cwd, "brain", "mind", "todo.md"),
    join(cwd, "todo.md"),
  ];
  const agentDirName = basename(cwd);
  if (basename(dirname(cwd)).toLowerCase() === "agents") {
    candidates.unshift(join(dirname(dirname(cwd)), "brain", "mind", agentDirName, "todo.md"));
  }
  return candidates.find((p) => existsSync(p)) ?? null;
}

/** Exécute un outil du harnais (rapports BI, Parcours, Ménage, Curateur, Aligne) de façon encadrée. */
export async function runHarnaisTool(
  roots: string[],
  req: HarnaisToolRunRequest,
): Promise<HarnaisToolRunResult> {
  // Un texte qui commence par « - » serait lu comme une option du programme (audit d'Archi, 22/12).
  if (req.query?.trim().startsWith("-")) {
    return { ok: false, tool: req.tool, dryRun: !req.apply, output: "", error: "Une recherche ne peut pas commencer par un tiret." };
  }
  const harnaisRoot = findHarnaisRoot(roots);
  if (!harnaisRoot) {
    return { ok: false, tool: req.tool, dryRun: !req.apply, output: "", error: "Paquet harnais introuvable sur cette machine." };
  }
  const targetCwd = req.cwd?.trim() ? resolve(req.cwd.trim()) : undefined;
  if (targetCwd && !isInsideRoots(targetCwd, roots)) {
    return { ok: false, tool: req.tool, dryRun: !req.apply, output: "", error: "Dossier hors des racines autorisées." };
  }

  let args: string[] = [];
  let dryRun = !req.apply;
  let runCwd = targetCwd ?? roots[0] ?? harnaisRoot;

  switch (req.tool) {
    case "pbi_carte":
      dryRun = true;
      args = ["pbi", "carte", ...(targetCwd ? [targetCwd] : [])];
      break;
    case "pbi_cherche": {
      dryRun = true;
      const q = req.query?.trim();
      if (!q) return { ok: false, tool: req.tool, dryRun: true, output: "", error: "Indique le nom d'une mesure ou colonne à chercher." };
      args = ["pbi", "cherche", q, ...(targetCwd ? [targetCwd] : [])];
      break;
    }
    case "pbi_connexion":
      dryRun = true;
      args = ["pbi", "connexion"];
      break;
    case "parcours_range": {
      const todo = targetCwd ? findTodoPath(targetCwd) : null;
      if (targetCwd && !todo) {
        return { ok: false, tool: req.tool, dryRun, output: "", error: "Aucun fichier todo.md trouvé pour cet agent." };
      }
      args = ["parcours", "range", ...(todo ? [todo] : []), ...(req.apply ? ["--go"] : [])];
      break;
    }
    case "menage":
      // Toujours en diagnostic à blanc depuis HUD (aucune suppression silencieuse).
      dryRun = true;
      args = ["menage", ...(targetCwd ? [targetCwd] : [])];
      break;
    case "curateur":
      args = ["curateur", ...(req.apply ? ["--appliquer"] : [])];
      break;
    case "aligne":
      args = ["aligne", ...(req.apply ? ["--go"] : [])];
      runCwd = harnaisRoot;
      break;
  }

  const timeoutMs = req.tool === "pbi_connexion" ? 45_000 : 25_000;
  const res = await runHarnais(harnaisRoot, args, { cwd: runCwd, timeoutMs });
  const output = stripAnsi(res.stdout || res.stderr);
  return {
    ok: res.ok,
    tool: req.tool,
    dryRun,
    output,
    error: res.ok ? null : stripAnsi(res.stderr) || "L'outil a renvoyé une erreur.",
  };
}

/** Met à jour les outils autorisés d'un agent existant dans `.claude/settings.json` sans toucher au reste. */
export function updateAgentTools(roots: string[], req: UpdateAgentToolsRequest): UpdateAgentToolsResult {
  const abs = resolve(req.cwd);
  if (!isInsideRoots(abs, roots)) {
    return { ok: false, cwd: abs, deniedTools: [], savedTokensEstimate: 0, error: "Dossier hors des racines autorisées." };
  }
  const { deniedTools, savedTokensEstimate } = computeDeniedTools(req.enabledToolTypes);
  const catalogTools = new Set(HARNAIS_TOOL_TYPES.flatMap((t) => t.tools));
  const settingsPath = join(abs, ".claude", "settings.json");
  let settings: Record<string, unknown>;
  try {
    settings = lireReglages(settingsPath);
  } catch (e) {
    return { ok: false, cwd: abs, deniedTools: [], savedTokensEstimate: 0, error: (e as Error).message };
  }
  const perms = (settings.permissions as { allow?: string[]; deny?: string[]; ask?: string[] }) ?? {};
  const existingDeny = Array.isArray(perms.deny) ? perms.deny : [];
  // Conserver les refus hors catalogue (ex. `Bash(rm *)` ou connecteurs spécifiques projet).
  const preserved = existingDeny.filter((d) => typeof d === "string" && !catalogTools.has(d));
  const merged = Array.from(new Set([...preserved, ...deniedTools]));
  settings.permissions = { ...perms, deny: merged };
  ecrireReglages(settingsPath, JSON.stringify(settings, null, 2) + "\n");
  return { ok: true, cwd: abs, deniedTools, savedTokensEstimate };
}
