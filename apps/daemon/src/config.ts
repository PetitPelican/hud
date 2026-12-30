// Les réglages du service : où il range, où il écoute, comment il lance les agents.
// Tout se règle par variable d'environnement ; rien n'est écrit en dur d'une machine.
import { randomBytes } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { homedir } from "node:os";
import { delimiter, dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import type { AgentCommand } from "./acp.ts";
import { AccountProfileStore } from "./accountProfiles.ts";
import type { ProviderId } from "../../../packages/protocol/src/index.ts";
import { cheminReel } from "./dossier.ts";

export type Config = {
  dataDir: string;
  host: string;
  port: number;
  token: string;
  roots: string[];
  webDir: string | null;
  /** Noms d'hôte admis en plus des adresses IP, de localhost et du tunnel privé (COCKPIT_ALLOWED_HOSTS). */
  allowedHosts?: string[];
};

export function dataDir(): string {
  return process.env.COCKPIT_HOME || join(homedir(), ".agent-cockpit");
}

/** Le jeton d'accès : celui de l'environnement, sinon un jeton tiré une fois et gardé hors du dépôt. */
export function loadToken(dir: string): string {
  const env = process.env.COCKPIT_TOKEN;
  if (env && env.length >= 16) return env;
  const file = join(dir, "token");
  if (existsSync(file)) {
    const t = readFileSync(file, "utf8").trim();
    if (t.length >= 16) return t;
  }
  mkdirSync(dir, { recursive: true });
  const t = randomBytes(32).toString("hex");
  writeFileSync(file, t + "\n", { mode: 0o600 });
  try {
    chmodSync(file, 0o600);
  } catch {
    /* Windows : les droits du dossier de l'utilisateur suffisent */
  }
  return t;
}

/**
 * Les dossiers où l'on a le droit d'ouvrir une session : COCKPIT_ROOTS, sinon le fichier `racines` du dossier de
 * données (un chemin par ligne, `~` pour le dossier personnel, `#` pour un commentaire), sinon `~/Projects` s'il
 * existe, sinon le dossier personnel. Les dossiers d'un poste ne s'écrivent pas dans le code (audit d'Archi, 22/12).
 */
export function projectRoots(dir: string = dataDir(), home: string = homedir()): string[] {
  const env = process.env.COCKPIT_ROOTS;
  if (env) return env.split(delimiter).map((s) => s.trim()).filter(Boolean);
  const file = join(dir, "racines");
  if (existsSync(file)) {
    const lues = readFileSync(file, "utf8")
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l && !l.startsWith("#"))
      .map((l) => (l === "~" ? home : l.startsWith("~/") || l.startsWith("~\\") ? join(home, l.slice(2)) : resolve(l)));
    if (lues.length) return lues;
  }
  const projets = join(home, "Projects");
  return existsSync(projets) ? [projets] : [home];
}

/**
 * Le port où tourne le service de ce dossier de données. L'app de bureau en prend un autre quand 4400 est tenu par
 * autre chose : le service écrit donc le sien dans `service.port`, que lisent l'installation et le lanceur, pour que la
 * garde du repos parle au bon service (audit du 22/12). COCKPIT_PORT, s'il est posé, passe avant.
 */
export const fichierPort = (dir: string = dataDir()) => join(dir, "service.port");

export function portDuService(dir: string = dataDir()): number {
  const env = Number(process.env.COCKPIT_PORT);
  if (Number.isInteger(env) && env > 0) return env;
  const f = fichierPort(dir);
  if (existsSync(f)) {
    const lu = Number(readFileSync(f, "utf8").trim());
    if (Number.isInteger(lu) && lu > 0 && lu < 65536) return lu;
  }
  return 4400;
}

export function loadConfig(): Config {
  const dir = dataDir();
  mkdirSync(dir, { recursive: true });
  const web = process.env.COCKPIT_WEB || join(import.meta.dirname, "..", "..", "web", "dist");
  return {
    dataDir: dir,
    host: process.env.COCKPIT_HOST || "127.0.0.1",
    port: Number(process.env.COCKPIT_PORT || 4400),
    token: loadToken(dir),
    roots: projectRoots().map(cheminReel), // comme le dossier de chaque conversation : l'écran les compare
    webDir: existsSync(web) ? web : null,
    allowedHosts: (process.env.COCKPIT_ALLOWED_HOSTS ?? "").split(",").map((h) => h.trim()).filter(Boolean),
  };
}

// ── les agents ──────────────────────────────────────────────────────────

/** L'environnement d'un agent : celui du service, sans ce qui trahirait une session Claude ou Antigravity parente. */
export function agentEnv(): Record<string, string | undefined> {
  const out: Record<string, string | undefined> = {};
  for (const [k, v] of Object.entries(process.env)) {
    if (/^(CLAUDECODE$|CLAUDE_CODE_|CLAUDE_AGENT_SDK_|CLAUDE_PID$|CLAUDE_EFFORT$|CLAUDE_PREVIEW_|HARNAIS_|ANTIGRAVITY_|AGY_(?!ACCOUNT$)|PLUGIN_ROOT$|PLUGIN_DATA$)/.test(k)) continue;
    // Réglage propre à l'application de bureau : un agent qui serait lui-même bâti sur Electron en serait détraqué.
    if (k === "ELECTRON_RUN_AS_NODE") continue;
    // Le jeton du service : avec lui, un agent pourrait approuver ses propres demandes (audit du CTO, 22/12).
    if (k === "COCKPIT_TOKEN") continue;
    out[k] = v;
  }
  return out;
}

/**
 * L'environnement d'un Claude lancé sur un compte précis. Le dossier de compte hérité du lancement ne compte pas : relancé
 * par un agent d'un autre compte, HUD relevait cet autre compte sous le nom du principal (30/12/2026).
 */
function claudeEnv(compte: Record<string, string>): Record<string, string | undefined> {
  const { CLAUDE_CONFIG_DIR: _, ...reste } = agentEnv();
  return { ...reste, ...compte };
}

/**
 * Sous l'application de bureau, « node » est le programme de l'application : il
 * ne se comporte en Node que si on le lui demande. Ce réglage n'accompagne que
 * les agents qu'on lance avec ce programme-là, jamais les autres.
 */
export function asNode(command: string, self: { execPath: string; electron?: string | undefined } = { execPath: process.execPath, electron: process.versions.electron }): Record<string, string> {
  return self.electron && samePath(command, self.execPath) ? { ELECTRON_RUN_AS_NODE: "1" } : {};
}

/** Deux écritures du même chemin : sens des barres, et casse sous Windows. */
function samePath(a: string, b: string): boolean {
  const norm = (p: string) => (process.platform === "win32" ? resolve(p).toLowerCase() : resolve(p));
  return norm(a) === norm(b);
}

function onPath(name: string): string | null {
  const exts = process.platform === "win32" ? [".exe", ".cmd", ""] : [""];
  for (const dir of (process.env.PATH || "").split(delimiter)) {
    for (const e of exts) {
      const p = join(dir, name + e);
      if (dir && existsSync(p)) return p;
    }
  }
  return null;
}

/**
 * Le programme d'OpenCode (l'humain, 28/12 : « OpenCode Go, intégration complète »). Lancé directement :
 * sous Windows, un `.cmd` ne se lance pas sans interpréteur de commandes, on ne prend donc que le
 * programme lui-même. `COCKPIT_OPENCODE` le désigne s'il est ailleurs.
 *
 * Installé par `npm install -g @opencode/cli` (mesuré le 28/12), le programme reste dans le paquet, au
 * dossier global de Node, qui n'est pas toujours sur le PATH : on le cherche donc aussi là, à partir du
 * Node qui fait tourner le service, de `npm_config_prefix` et, sous Windows, du dossier npm par défaut.
 */
export function opencodeExe(env: NodeJS.ProcessEnv = process.env, exists: (p: string) => boolean = existsSync, nodeExe: string = process.execPath): string | null {
  if (env.COCKPIT_OPENCODE) return exists(env.COCKPIT_OPENCODE) ? env.COCKPIT_OPENCODE : null;
  const win = process.platform === "win32";
  const exe = win ? "opencode.exe" : "opencode";
  const dirs = [...(env.PATH || "").split(delimiter).filter(Boolean), join(homedir(), ".opencode", "bin")];
  const prefixes = [env.npm_config_prefix, win ? dirname(nodeExe) : dirname(dirname(nodeExe)), win && env.APPDATA ? join(env.APPDATA, "npm") : undefined];
  const paquets = prefixes.filter((p): p is string => !!p).map((p) => join(p, ...(win ? [] : ["lib"]), "node_modules", "@opencode", "cli", "bin"));
  return [...dirs, ...paquets].map((d) => join(d, exe)).find(exists) ?? null;
}

export type ProviderCommand = { ok: true; cmd: AgentCommand } | { ok: false; reason: string };

/**
 * La commande de Claude Code elle-même, pour `auth status`, `--version`, `auth
 * login`, `auth logout` : lancée DIRECTEMENT, cachée, plutôt que par `--cli` de
 * l'adaptateur. Celui-ci la relance sans la cacher (entrée et sorties héritées,
 * sans windowsHide) ; lancé lui-même sans console, il lui fait naître une console
 * neuve que Windows 11 ouvre dans le Terminal : une fenêtre qui s'ouvre et se
 * referme à chaque ouverture des réglages (mesuré le 10/12/2026, connecteur 0.115.0).
 * `null` quand la commande n'est pas l'adaptateur (le faux agent des essais) ou
 * que la CLI est introuvable : on garde alors le détour par `--cli`.
 */
export async function claudeCli(agent: AgentCommand): Promise<AgentCommand | null> {
  const entry = agent.args[0];
  if (!entry || !/claude-agent-acp[\\/]dist[\\/]index\.js$/.test(entry)) return null;
  try {
    // Le paquet n'exporte pas ce module : on le charge par son chemin, à côté de son programme.
    const mod = (await import(pathToFileURL(join(dirname(entry), "claude-cli.js")).href)) as { claudeCliPath?: () => Promise<string> | string };
    const path = await mod.claudeCliPath?.();
    if (typeof path !== "string" || !existsSync(path)) return null;
    const { ELECTRON_RUN_AS_NODE: _node, ...env } = agent.env ?? {};
    return { command: path, args: [], env };
  } catch {
    return null;
  }
}

/** La commande qui lance l'agent d'un fournisseur en mode protocole, ou pourquoi on ne peut pas. */
export function providerCommand(id: ProviderId, extraEnv?: Record<string, string>): ProviderCommand {
  const profileEnv = extraEnv ?? new AccountProfileStore(dataDir()).envFor(id);
  const override = process.env["COCKPIT_AGENT_" + id.toUpperCase()];
  if (override) {
    try {
      const a = JSON.parse(override);
      if (Array.isArray(a) && a.length && a.every((x) => typeof x === "string")) {
        return { ok: true, cmd: { command: a[0] as string, args: a.slice(1) as string[], env: { ...(id === "claude" ? claudeEnv(profileEnv) : { ...agentEnv(), ...profileEnv }), ...asNode(a[0] as string) } } };
      }
    } catch {
      /* dit plus bas */
    }
    return { ok: false, reason: `COCKPIT_AGENT_${id.toUpperCase()} doit être un tableau JSON de chaînes` };
  }
  if (id === "claude") {
    try {
      // Le paquet n'expose que sa bibliothèque et sa fiche : le programme à lancer se lit dans la fiche.
      const fiche = createRequire(import.meta.url).resolve("@agentclientprotocol/claude-agent-acp/package.json");
      const bin = JSON.parse(readFileSync(fiche, "utf8")).bin;
      const rel = typeof bin === "string" ? bin : bin?.["claude-agent-acp"];
      const entry = typeof rel === "string" ? join(dirname(fiche), rel) : "";
      if (!entry || !existsSync(entry)) return { ok: false, reason: "l'adaptateur de Claude est installé mais son programme est introuvable" };
      return { ok: true, cmd: { command: process.execPath, args: [entry], env: { ...claudeEnv(profileEnv), ...asNode(process.execPath) } } };
    } catch {
      return { ok: false, reason: "l'adaptateur de Claude n'est pas installé (npm install)" };
    }
  }
  if (id === "opencode") {
    const oc = opencodeExe();
    if (!oc) return { ok: false, reason: "la commande d'OpenCode (opencode) est introuvable" };
    return { ok: true, cmd: { command: oc, args: ["acp"], env: { ...agentEnv(), ...profileEnv } } };
  }
  const exe = process.platform === "win32" ? "agy.exe" : "agy";
  // Désigné exprès, comme OpenCode : introuvable là, il est absent, on ne va pas en chercher un autre.
  const voulu = process.env.COCKPIT_AGY;
  const agy = voulu ? (existsSync(voulu) ? voulu : null) : onPath("agy") || [join(homedir(), ".gemini", "bin", exe)].find((p) => existsSync(p));
  if (!agy) return { ok: false, reason: "la commande d'Antigravity (agy) est introuvable" };
  return { ok: true, cmd: { command: agy, args: ["acp"], env: { ...agentEnv(), ...profileEnv } } };
}
