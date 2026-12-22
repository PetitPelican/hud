// Gestion multi-comptes (Claude Code via CLAUDE_CONFIG_DIR, Antigravity via AGY_ACCOUNT).
// Chaque compte garde son identifiant et sa configuration isolée sans jamais lire ni stocker
// de jeton OAuth : seuls les répertoires/noms de profils sont persistés dans account-profiles.json.
import { randomBytes } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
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
};

export type AccountProfilesState = {
  active: Record<ProviderId, string>;
  profiles: AccountProfile[];
};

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

export class AccountProfileStore {
  private readonly file: string;
  private readonly baseDir: string;
  private readonly usageCache = new Map<string, Usage>();

  constructor(dataDir: string) {
    this.baseDir = dataDir;
    this.file = join(dataDir, "account-profiles.json");
  }

  private readState(): AccountProfilesState {
    const fallback: AccountProfilesState = {
      active: { claude: DEFAULT_CLAUDE.id, antigravity: DEFAULT_AGY.id },
      profiles: [DEFAULT_CLAUDE, DEFAULT_AGY],
    };
    if (!existsSync(this.file)) return fallback;
    try {
      const parsed = JSON.parse(readFileSync(this.file, "utf8")) as Partial<AccountProfilesState>;
      const list = Array.isArray(parsed.profiles) ? parsed.profiles.filter((p): p is AccountProfile => Boolean(p && p.id && p.provider && p.label)) : [];
      if (!list.some((p) => p.id === DEFAULT_CLAUDE.id)) list.unshift(DEFAULT_CLAUDE);
      if (!list.some((p) => p.id === DEFAULT_AGY.id)) list.push(DEFAULT_AGY);
      const claudeActive =
        typeof parsed.active?.claude === "string" && list.some((p) => p.id === parsed.active!.claude && p.provider === "claude")
          ? parsed.active.claude
          : DEFAULT_CLAUDE.id;
      const agyActive =
        typeof parsed.active?.antigravity === "string" && list.some((p) => p.id === parsed.active!.antigravity && p.provider === "antigravity")
          ? parsed.active.antigravity
          : DEFAULT_AGY.id;
      return { active: { claude: claudeActive, antigravity: agyActive }, profiles: list };
    } catch {
      return fallback;
    }
  }

  private writeState(state: AccountProfilesState): void {
    mkdirSync(this.baseDir, { recursive: true });
    writeFileSync(this.file, JSON.stringify(state, null, 2) + "\n", "utf8");
  }

  state(): AccountProfilesState {
    return this.readState();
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
    const st = this.readState();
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
    const st = this.readState();
    const found = st.profiles.find((p) => p.id === id);
    if (!found) throw new Error("compte inconnu");
    st.active[found.provider] = found.id;
    this.writeState(st);
    return found;
  }

  remove(id: string): boolean {
    if (id === DEFAULT_CLAUDE.id || id === DEFAULT_AGY.id) {
      throw new Error("le compte principal ne peut pas être supprimé");
    }
    const st = this.readState();
    const found = st.profiles.find((p) => p.id === id);
    if (!found) return false;
    st.profiles = st.profiles.filter((p) => p.id !== id);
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
