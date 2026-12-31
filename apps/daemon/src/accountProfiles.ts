// Gestion multi-comptes (Claude Code via CLAUDE_CONFIG_DIR, Antigravity via AGY_ACCOUNT).
// Chaque compte garde son identifiant et sa configuration isolée sans jamais lire ni stocker
// de jeton OAuth : seuls les répertoires/noms de profils sont persistés dans account-profiles.json.
import { randomBytes } from "node:crypto";
import { copyFileSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, realpathSync, statSync } from "node:fs";
import { ecrirePrive, lireReglages } from "./atomique.ts";
import { homedir } from "node:os";
import { join } from "node:path";
import type { ProviderId, Usage } from "../../../packages/protocol/src/index.ts";

export type AccountProfile = {
  id: string;
  provider: ProviderId;
  label: string;
  /** Pour Claude : null = ~/.claude par défaut ; sinon dossier isolé passé dans CLAUDE_CONFIG_DIR. */
  configDir: string | null;
  /** Pour Antigravity : null = compte par défaut ; sinon nom/email passé dans AGY_ACCOUNT. */
  agyAccount: string | null;
  createdAt: number;
  /** Profil trouvé tout seul sur la machine (dossier Claude déjà connecté, ex. ~/.claude-pro). */
  discovered?: boolean;
  /** L'adresse connectée, quand la machine la dit. */
  email?: string;
  /** Le nom que l'humain lui a donné : c'est lui qu'on montre, court, à côté de chaque agent. */
  nom?: string;
  /** La couleur qu'il lui a choisie (1 à 6) ; sans elle, celle de sa place dans la liste. */
  teinte?: number;
};

export type AccountProfilesState = {
  active: Record<ProviderId, string>;
  profiles: AccountProfile[];
  /** Profils découverts que l'humain a retirés : on ne les remontre pas. */
  hidden?: string[];
  /** Les noms donnés par l'humain, par compte ; à part, pour valoir aussi pour un compte trouvé sur la machine. */
  noms?: Record<string, string>;
  /** Les couleurs choisies, par compte, à part pour la même raison. */
  teintes?: Record<string, number>;
};

/** Le compte connecté dans un dossier de configuration Claude Code (lu dans `.claude.json`, jamais de jeton). */
function claudeAccountIn(dir: string): { email: string; org: string | null; uuid: string | null } | null {
  try {
    const j = JSON.parse(readFileSync(join(dir, ".claude.json"), "utf8"));
    const a = j?.oauthAccount;
    const email = typeof a?.emailAddress === "string" && a.emailAddress ? a.emailAddress : null;
    if (!email) return null;
    return { email, org: typeof a?.organizationName === "string" && a.organizationName ? a.organizationName : null, uuid: typeof a?.accountUuid === "string" ? a.accountUuid : null };
  } catch {
    return null;
  }
}

/**
 * Les autres comptes Claude Code déjà connectés sur la machine : dossiers `~/.claude-*` (le profil
 * qu'on lance avec `CLAUDE_CONFIG_DIR=~/.claude-pro claude`) dont `.claude.json` porte un compte
 * différent de celui de `~/.claude`. Un dossier par adresse, le plus récemment utilisé.
 */
export function discoverClaudeConfigDirs(home: string = homedir()): AccountProfile[] {
  const main = claudeAccountIn(home) ?? claudeAccountIn(join(home, ".claude"));
  let names: string[];
  try {
    names = readdirSync(home);
  } catch {
    return [];
  }
  const found = new Map<string, { dir: string; at: number; acct: { email: string; org: string | null } }>();
  for (const name of names) {
    if (!/^\.claude-[\w.-]+$/.test(name)) continue;
    const dir = join(home, name);
    try {
      if (lstatSync(dir).isSymbolicLink() || !statSync(dir).isDirectory()) continue;
    } catch {
      continue;
    }
    const acct = claudeAccountIn(dir);
    if (!acct) continue;
    if (main && acct.email.toLowerCase() === main.email.toLowerCase() && acct.org === main.org) continue;
    let at = 0;
    try {
      at = statSync(join(dir, ".claude.json")).mtimeMs;
    } catch {
      /* garde 0 */
    }
    const key = `${acct.email.toLowerCase()}|${acct.org ?? ""}`;
    const prev = found.get(key);
    if (!prev || at > prev.at) found.set(key, { dir, at, acct });
  }
  return [...found.values()]
    .sort((a, b) => a.dir.localeCompare(b.dir))
    .map(({ dir, acct }) => ({
      id: `claude-dir-${dir.split(/[\\/]/).pop()!.replace(/^\.claude-/, "").replace(/[^\w-]/g, "-")}`,
      provider: "claude" as const,
      label: acct.org ? `${acct.org} · ${acct.email}` : acct.email,
      configDir: dir,
      agyAccount: null,
      createdAt: 0,
      discovered: true,
      email: acct.email,
    }));
}

/** Le nom du compte principal : « Perso », ou son organisation quand c'est une vraie (Claude en donne une à chacun, « … 's Organization »). */
export function mainClaudeAccount(home: string = homedir()): { label: string; email: string } | null {
  const a = claudeAccountIn(home) ?? claudeAccountIn(join(home, ".claude"));
  if (!a) return null;
  return { label: `${!a.org || /['’]s Organization$/i.test(a.org) ? "Perso" : a.org} · ${a.email}`, email: a.email };
}

const DEFAULT_CLAUDE: AccountProfile = {
  id: "claude-default",
  provider: "claude",
  label: "Compte principal",
  configDir: null,
  agyAccount: null,
  createdAt: 0,
};

const DEFAULT_AGY: AccountProfile = {
  id: "antigravity-default",
  provider: "antigravity",
  label: "Compte principal",
  configDir: null,
  agyAccount: null,
  createdAt: 0,
};

/** OpenCode : un seul compte pour l'instant, celui que `opencode auth login` a connecté sur le poste. */
const DEFAULT_OPENCODE: AccountProfile = {
  id: "opencode-default",
  provider: "opencode",
  label: "Compte principal",
  configDir: null,
  agyAccount: null,
  createdAt: 0,
};

const estTeinte = (t: unknown): t is number => Number.isInteger(t) && (t as number) >= 1 && (t as number) <= 6;

export class AccountProfileStore {
  private readonly file: string;
  private readonly baseDir: string;
  private readonly usageCache = new Map<string, Usage>();
  private readonly discover: () => AccountProfile[];

  private readonly main: () => { label: string; email: string } | null;

  constructor(dataDir: string, discover: () => AccountProfile[] = () => discoverClaudeConfigDirs(), main = () => mainClaudeAccount()) {
    this.main = main;
    this.baseDir = dataDir;
    this.file = join(dataDir, "account-profiles.json");
    this.discover = discover;
  }

  /** Ajoute les comptes Claude déjà connectés sur la machine que la liste ne connaît pas encore. */
  private withDiscovered(state: AccountProfilesState): AccountProfilesState {
    const hidden = new Set(state.hidden ?? []);
    const real = (p: string) => {
      try {
        return realpathSync(p);
      } catch {
        return p;
      }
    };
    const knownDirs = new Set(state.profiles.map((p) => p.configDir).filter((d): d is string => Boolean(d)).map(real));
    let found: AccountProfile[] = [];
    try {
      found = this.discover();
    } catch {
      found = [];
    }
    const extra = found.filter((p) => !hidden.has(p.id) && !state.profiles.some((q) => q.id === p.id) && !knownDirs.has(real(p.configDir ?? "")));
    return extra.length ? { ...state, profiles: [...state.profiles, ...extra] } : state;
  }

  /** Avant d'écrire : un fichier qui ne se lit pas n'est pas vide, l'écraser perdrait les comptes ajoutés. */
  private lirePourEcrire(): AccountProfilesState {
    lireReglages(this.file);
    return this.readState();
  }

  private readState(): AccountProfilesState {
    const fallback: AccountProfilesState = {
      active: { claude: DEFAULT_CLAUDE.id, antigravity: DEFAULT_AGY.id, opencode: DEFAULT_OPENCODE.id },
      profiles: [DEFAULT_CLAUDE, DEFAULT_AGY, DEFAULT_OPENCODE],
    };
    if (!existsSync(this.file)) return this.withDiscovered(fallback);
    try {
      const parsed = JSON.parse(readFileSync(this.file, "utf8")) as Partial<AccountProfilesState>;
      const hidden = Array.isArray(parsed.hidden) ? parsed.hidden.filter((h): h is string => typeof h === "string") : [];
      // Les profils découverts ne sont pas gardés dans le fichier : on les retrouve à chaque lecture.
      const list = Array.isArray(parsed.profiles) ? parsed.profiles.filter((p): p is AccountProfile => Boolean(p && p.id && p.provider && p.label && !p.discovered)) : [];
      if (!list.some((p) => p.id === DEFAULT_CLAUDE.id)) list.unshift(DEFAULT_CLAUDE);
      if (!list.some((p) => p.id === DEFAULT_AGY.id)) list.push(DEFAULT_AGY);
      if (!list.some((p) => p.id === DEFAULT_OPENCODE.id)) list.push(DEFAULT_OPENCODE);
      const merged = this.withDiscovered({ active: { claude: DEFAULT_CLAUDE.id, antigravity: DEFAULT_AGY.id, opencode: DEFAULT_OPENCODE.id }, profiles: list, hidden });
      list.splice(0, list.length, ...merged.profiles);
      const claudeActive =
        typeof parsed.active?.claude === "string" && list.some((p) => p.id === parsed.active!.claude && p.provider === "claude")
          ? parsed.active.claude
          : DEFAULT_CLAUDE.id;
      const agyActive =
        typeof parsed.active?.antigravity === "string" && list.some((p) => p.id === parsed.active!.antigravity && p.provider === "antigravity")
          ? parsed.active.antigravity
          : DEFAULT_AGY.id;
      const noms = Object.fromEntries(Object.entries(parsed.noms ?? {}).filter((x): x is [string, string] => typeof x[1] === "string" && x[1].trim() !== ""));
      const teintes = Object.fromEntries(Object.entries(parsed.teintes ?? {}).filter((x): x is [string, number] => estTeinte(x[1])));
      const profiles = list.map(({ nom: _, teinte: __, ...p }) => ({ ...p, ...(noms[p.id] ? { nom: noms[p.id]! } : {}), ...(teintes[p.id] ? { teinte: teintes[p.id]! } : {}) }));
      return { active: { claude: claudeActive, antigravity: agyActive, opencode: DEFAULT_OPENCODE.id }, profiles, ...(hidden.length ? { hidden } : {}), ...(Object.keys(noms).length ? { noms } : {}), ...(Object.keys(teintes).length ? { teintes } : {}) };
    } catch {
      return this.withDiscovered(fallback);
    }
  }

  private writeState(state: AccountProfilesState): void {
    const toSave: AccountProfilesState = { ...state, profiles: state.profiles.filter((p) => !p.discovered).map(({ nom: _, teinte: __, ...p }) => p) };
    ecrirePrive(this.file, JSON.stringify(toSave, null, 2) + "\n");
  }

  /**
   * De quoi reconnaître une liste réécrite, par ici ou par une autre instance. L'heure seule ne suffit pas : deux
   * écritures de suite ont la même, et l'ancien nom restait une minute (30/12/2026) ; chaque écriture est un fichier neuf.
   */
  ecriture(): string {
    const s = statSync(this.file, { throwIfNoEntry: false, bigint: true });
    return s ? `${s.mtimeNs}:${s.ino}` : "";
  }

  state(): AccountProfilesState {
    const st = this.readState();
    const main = this.main();
    if (!main) return st;
    // « Compte principal » ne dit pas lequel : son vrai nom, sauf si l'humain lui en a donné un.
    return { ...st, profiles: st.profiles.map((p) => (p.id === DEFAULT_CLAUDE.id ? { ...p, label: p.label === DEFAULT_CLAUDE.label ? main.label : p.label, email: main.email } : p)) };
  }

  get(id: string): AccountProfile | null {
    return this.readState().profiles.find((p) => p.id === id) ?? null;
  }

  activeProfile(provider: ProviderId): AccountProfile {
    const st = this.readState();
    const id = st.active[provider];
    return st.profiles.find((p) => p.id === id && p.provider === provider) ?? (provider === "claude" ? DEFAULT_CLAUDE : DEFAULT_AGY);
  }

  /** Variables d'environnement à injecter pour cibler un profil donné (ou le profil actif du fournisseur). */
  envFor(provider: ProviderId, profileId?: string): Record<string, string> {
    const p = profileId ? this.get(profileId) : this.activeProfile(provider);
    if (!p || p.provider !== provider) return {};
    if (provider === "claude" && p.configDir) return { CLAUDE_CONFIG_DIR: p.configDir };
    if (provider === "antigravity" && p.agyAccount) return { AGY_ACCOUNT: p.agyAccount };
    return {};
  }

  add(input: { provider: ProviderId; label: string; agyAccount?: string | null }): AccountProfile {
    const label = input.label.trim().slice(0, 60);
    if (!label) throw new Error("donne un nom au compte (ex. Claude Pro #2)");
    const st = this.lirePourEcrire();
    const id = `${input.provider}-${randomBytes(4).toString("hex")}`;
    let configDir: string | null = null;
    let agyAccount: string | null = null;
    if (input.provider === "claude") {
      configDir = join(this.baseDir, "account-profiles", "claude", id);
      mkdirSync(configDir, { recursive: true });
      // Hérite des réglages/consignes de base (sans jamais copier de credentials).
      const srcDir = join(homedir(), ".claude");
      for (const name of ["settings.json", "CLAUDE.md"]) {
        const src = join(srcDir, name);
        const dst = join(configDir, name);
        if (existsSync(src) && !existsSync(dst)) {
          try {
            copyFileSync(src, dst);
          } catch {
            /* non bloquant */
          }
        }
      }
    } else {
      agyAccount = (input.agyAccount?.trim() || label).slice(0, 120);
    }
    const profile: AccountProfile = {
      id,
      provider: input.provider,
      label,
      configDir,
      agyAccount,
      createdAt: Date.now(),
    };
    st.profiles.push(profile);
    this.writeState(st);
    return profile;
  }

  activate(id: string): AccountProfile {
    const st = this.lirePourEcrire();
    const found = st.profiles.find((p) => p.id === id);
    if (!found) throw new Error("compte inconnu");
    st.active[found.provider] = found.id;
    this.writeState(st);
    return found;
  }

  /** Un compte ajouté prend l'adresse connectée pour nom ; le principal garde le sien. */
  nommer(id: string, label: string): void {
    if (id.endsWith("-default") || !label.trim()) return;
    const st = this.lirePourEcrire();
    const p = st.profiles.find((x) => x.id === id);
    if (!p || p.label === label) return;
    p.label = label.trim().slice(0, 120);
    this.writeState(st);
  }

  /** Le nom que l'humain donne à un compte, le principal compris ; vide, il reprend celui de son adresse. */
  renommer(id: string, nom: string): AccountProfile {
    const st = this.lirePourEcrire();
    if (!st.profiles.some((p) => p.id === id)) throw new Error("compte inconnu");
    const { [id]: _, ...autres } = st.noms ?? {};
    const net = nom.replace(/\s+/g, " ").trim().slice(0, 40);
    this.writeState({ ...st, noms: net ? { ...autres, [id]: net } : autres });
    return this.get(id)!;
  }

  /** La couleur que l'humain donne à un compte ; `null` : il reprend celle de sa place. */
  colorer(id: string, teinte: number | null): void {
    if (teinte !== null && !estTeinte(teinte)) throw new Error("couleur inconnue");
    const st = this.lirePourEcrire();
    if (!st.profiles.some((p) => p.id === id)) throw new Error("compte inconnu");
    const { [id]: _, ...autres } = st.teintes ?? {};
    this.writeState({ ...st, teintes: teinte === null ? autres : { ...autres, [id]: teinte } });
  }

  remove(id: string): boolean {
    if (id === DEFAULT_CLAUDE.id || id === DEFAULT_AGY.id) {
      throw new Error("le compte principal ne peut pas être supprimé");
    }
    const st = this.lirePourEcrire();
    const found = st.profiles.find((p) => p.id === id);
    if (!found) return false;
    st.profiles = st.profiles.filter((p) => p.id !== id);
    if (st.noms) delete st.noms[id];
    if (st.teintes) delete st.teintes[id];
    // Un compte découvert sur la machine n'est jamais effacé du disque : on cesse seulement de le montrer.
    if (found.discovered) st.hidden = [...new Set([...(st.hidden ?? []), id])];
    if (st.active[found.provider] === id) {
      st.active[found.provider] = found.provider === "claude" ? DEFAULT_CLAUDE.id : DEFAULT_AGY.id;
    }
    this.usageCache.delete(id);
    this.writeState(st);
    return true;
  }

  setCachedUsage(id: string, usage: Usage): void {
    this.usageCache.set(id, usage);
  }

  cachedUsages(): Record<string, Usage> {
    return Object.fromEntries(this.usageCache.entries());
  }
}

/**
 * L'abonnement d'un agent : son compte et son nom court. `dir` : le compte Claude relevé sur lui (« » : celui de la
 * machine) ; sans relevé, le compte actif. Gardé une minute : la liste des agents le demande sans arrêt.
 */
export function accountsOf(store: AccountProfileStore, home: string = homedir(), now: () => number = Date.now) {
  const kept = new Map<string, { at: number; ecrit: string; compte: { id: string; nom: string } | undefined }>();
  const real = (p: string) => {
    try {
      return realpathSync(p);
    } catch {
      return p;
    }
  };
  const read = (provider: ProviderId, dir: string | undefined) => {
    const main = join(home, ".claude");
    const profile =
      provider === "claude" && dir !== undefined
        ? store.state().profiles.find((p) => p.provider === "claude" && real(p.configDir ?? main) === real(dir || main))
        : store.state().profiles.find((p) => p.id === store.activeProfile(provider).id);
    return profile && { id: profile.id, nom: profile.nom ?? profile.label.split(" · ")[0]! };
  };
  return (provider: ProviderId, dir: string | undefined): { id: string; nom: string } | undefined => {
    const key = `${provider}|${dir ?? "?"}`;
    const hit = kept.get(key);
    const ecrit = store.ecriture(); // un compte choisi se voit tout de suite, même choisi par une autre instance
    if (hit && hit.ecrit === ecrit && now() - hit.at < 60_000) return hit.compte;
    const compte = read(provider, dir);
    kept.set(key, { at: now(), ecrit, compte });
    return compte;
  };
}
