// Les comptes des agents : savoir si Claude et Antigravity sont connectés sur la
// machine du service, et les connecter depuis l'écran, sans terminal.
//
// Claude : son connecteur embarque la commande de Claude Code (`--cli`). Mesuré le
// 10/12/2026 (connecteur 0.115.0) : `--cli auth status` rend un JSON (`loggedIn`,
// `authMethod`) ; `--cli auth login --claudeai`, sans terminal, ouvre le navigateur
// de la machine, écrit l'adresse de la page de connexion et accepte sur son entrée
// le code que cette page donne quand le retour automatique n'aboutit pas (au
// téléphone, loin de la machine).
// Antigravity : son serveur ACP annonce ses façons de se connecter (`oauth-personal`,
// Google) ; une session qui s'ouvre dit qu'il est connecté. Pas mesuré : la
// connexion elle-même (le poste l'était déjà).
// OpenCode (mesuré le 28/12/2026, version 2.6.7) : `auth list --format json` rend les comptes connectés (nom et
// adresse, jamais le jeton) ; `auth login opencode --method device`, sans terminal, écrit une page et un code, puis
// attend qu'on les valide, depuis n'importe quel appareil. Jamais `auth export`, qui imprime les identifiants.
//
// Le cockpit ne lit ni ne garde aucun jeton : le code collé passe à la commande
// et nulle part ailleurs.
import { tuerArbre } from "./arbre.ts";
import { spawn, type ChildProcess } from "node:child_process";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { AcpConnection, type AgentCommand } from "./acp.ts";
import { claudeCli } from "./config.ts";
import type { AccountState, LoginState, ProviderId } from "../../../packages/protocol/src/index.ts";

type Command = () => { ok: true; cmd: AgentCommand } | { ok: false; reason: string };

export type AccountsOptions = {
  claude: Command;
  antigravity: Command;
  /** Absent : OpenCode ne se montre pas. */
  opencode?: Command;
  /** Où Antigravity ouvre sa session de contrôle. */
  dir: string;
  timeoutMs?: number;
  /** Combien de temps une connexion en cours attend avant d'abandonner. */
  loginMs?: number;
  now?: () => number;
};

const NAMES: Record<ProviderId, string> = { claude: "Claude", antigravity: "Antigravity", opencode: "OpenCode" };
// « claude.ai » : ce que la commande dit d'un compte de forfait (mesuré le 10/12/2026, forfait Team).
const METHODS: Record<string, string> = { claudeai: "forfait Claude", "claude.ai": "forfait Claude", console: "console Anthropic (facturée à l'usage)", oauth_token: "jeton de compte", api_key: "clé d'API", none: "" };

/** Lance une commande sans fenêtre, rend sa sortie et son code ; coupe au bout du délai. */
function run(cmd: AgentCommand, args: string[], timeoutMs: number, parti: (child: ChildProcess) => void): Promise<{ code: number | null; out: string }> {
  return new Promise((resolve) => {
    const child = spawn(cmd.command, [...cmd.args, ...args], { env: cmd.env ?? process.env, stdio: ["ignore", "pipe", "pipe"], windowsHide: true });
    parti(child);
    let out = "";
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (out += d));
    const t = setTimeout(() => void tuerArbre(child), timeoutMs);
    child.on("error", (e) => {
      clearTimeout(t);
      resolve({ code: null, out: e.message });
    });
    child.on("close", (code) => {
      clearTimeout(t);
      resolve({ code, out });
    });
  });
}

/** Lit l'état rendu par `auth status`. */
export function readClaudeStatus(out: string): { connected: boolean; method: string | null; email: string | null; organization: string | null } | null {
  const i = out.indexOf("{");
  if (i < 0) return null;
  try {
    const j = JSON.parse(out.slice(i, out.lastIndexOf("}") + 1));
    if (typeof j.loggedIn !== "boolean") return null;
    const m = typeof j.authMethod === "string" ? j.authMethod : null;
    const email = typeof j.email === "string" && j.email.includes("@") ? j.email.trim() : null;
    const organization = typeof j.orgName === "string" && j.orgName.trim() ? j.orgName.trim() : null;
    return { connected: j.loggedIn, method: j.loggedIn && m ? (METHODS[m] ?? m) : null, email, organization };
  } catch {
    return null;
  }
}

/**
 * Lit uniquement l'adresse e-mail et l'organisation du compte Claude connecté
 * dans `.claude.json` (jamais aucun jeton ni clé).
 */
export function readClaudeAccountMeta(configDir?: string | null): { email: string | null; organization: string | null } {
  const candidates = configDir ? [join(configDir, ".claude.json")] : [join(homedir(), ".claude.json")];
  for (const file of candidates) {
    if (!existsSync(file)) continue;
    try {
      const j = JSON.parse(readFileSync(file, "utf8")) as {
        oauthAccount?: { emailAddress?: unknown; email?: unknown; organizationName?: unknown };
      };
      const oa = j?.oauthAccount;
      if (!oa || typeof oa !== "object") continue;
      const rawEmail = typeof oa.emailAddress === "string" ? oa.emailAddress : typeof oa.email === "string" ? oa.email : null;
      const email = rawEmail && rawEmail.includes("@") ? rawEmail.trim() : null;
      const organization = typeof oa.organizationName === "string" && oa.organizationName.trim() ? oa.organizationName.trim() : null;
      if (email || organization) return { email, organization };
    } catch {
      /* ignore */
    }
  }
  return { email: null, organization: null };
}

/** Lit la sortie de `agy login --status` (ex. « Signed in as user@gmail.com (Google OAuth). »). */
export function readAntigravityLoginStatus(out: string): { connected: boolean; email: string | null } | null {
  const m = /signed in as\s+([^\s()]+@[^\s()]+)/i.exec(out);
  if (m?.[1]) return { connected: true, email: m[1].trim() };
  if (/not signed in|not logged in|unauthenticated/i.test(out)) return { connected: false, email: null };
  return null;
}

/** Les couleurs, le curseur et les filets que la commande d'OpenCode dessine, même sans terminal. */
const sansDecor = (s: string): string => s.replace(/\u001b\[[0-9;?]*[A-Za-z]/g, "").replace(/^[\s┌│└◇◒◐◓◑●■▲]+/gm, "");

/** Lit `opencode auth list --format json` : les comptes OpenCode connectés ; `null` si la sortie ne se lit pas. */
export function readOpencodeAccounts(out: string): { id: string; label: string | null; method: string | null }[] | null {
  const i = out.indexOf("[");
  if (i < 0) return null;
  try {
    const l = JSON.parse(out.slice(i, out.lastIndexOf("]") + 1)) as { id?: unknown; connections?: unknown }[];
    if (!Array.isArray(l)) return null;
    const c = l.find((x) => x?.id === "opencode")?.connections;
    return (Array.isArray(c) ? (c as { id?: unknown; label?: unknown; method?: unknown }[]) : []).map((x) => ({
      id: typeof x.id === "string" ? x.id : "",
      label: typeof x.label === "string" && x.label.trim() ? x.label.trim() : null,
      method: x.method === "oauth" ? "compte OpenCode" : x.method === "key" ? "clé d'API" : null,
    }));
  } catch {
    return null;
  }
}

/** La page et le code que `auth login --method device` écrit. */
export function readOpencodeDevice(out: string): { url: string; code: string | null } | null {
  const t = sansDecor(out);
  const url = /https:\/\/\S+(?=\s)/.exec(t)?.[0];
  return url ? { url, code: /Enter code:\s*(\S+)/i.exec(t)?.[1] ?? null } : null;
}

/** Ce que lit l'humain ; la réponse brute va au journal, sans adresse ni longue suite qui pourrait être un secret. */
function etatIllisible(nom: string, brut: string): string {
  const sur = brut.replace(/\S+@\S+/g, "[adresse]").replace(/[\w-]{20,}/g, "[masqué]").slice(0, 200);
  console.error(`état de ${nom} illisible : ${sur || "pas de réponse"}`);
  return `HUD n'a pas pu lire l'état ${nom === "OpenCode" ? "d'" : "de "}${nom}.`;
}

/** La dernière ligne lisible d'une sortie : ce qu'on montre quand ça échoue. */
function lastLine(out: string): string {
  const lines = out.split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !/^https?:\/\//.test(l));
  return lines.at(-1) ?? "";
}

type Login = { state: LoginState; child?: ChildProcess; conn?: AcpConnection; timer?: NodeJS.Timeout };

export class Accounts {
  private opts: AccountsOptions;
  private states = new Map<ProviderId, AccountState>();
  private logins = new Map<ProviderId, Login>();
  private checking = new Map<ProviderId, Promise<AccountState>>();
  /** Ce qu'un relevé ou une déconnexion a lancé et qui tourne encore : arrêté avec le service, sinon il lui survit. */
  private lances = new Set<() => Promise<unknown>>();
  private fermee = false;

  constructor(opts: AccountsOptions) {
    this.opts = opts;
  }

  private run(cmd: AgentCommand, args: string[], timeoutMs: number): Promise<{ code: number | null; out: string }> {
    if (this.fermee) return Promise.resolve({ code: null, out: "le service s'arrête" });
    let arreter: (() => Promise<unknown>) | undefined;
    const fini = run(cmd, args, timeoutMs, (child) => this.lances.add((arreter = () => tuerArbre(child).then(() => fini))));
    return fini.finally(() => arreter && this.lances.delete(arreter));
  }

  /** Un agent ouvert le temps d'un relevé ou d'un geste. */
  private ouvrir(cmd: AgentCommand): AcpConnection {
    if (this.fermee) throw new Error("le service s'arrête");
    mkdirSync(this.opts.dir, { recursive: true });
    const conn = new AcpConnection(cmd, this.opts.dir);
    const arreter = () => conn.couper();
    this.lances.add(arreter);
    void conn.done.then(() => this.lances.delete(arreter));
    return conn;
  }

  private now(): number {
    return (this.opts.now ?? Date.now)();
  }

  private t(): number {
    return this.opts.timeoutMs ?? 45_000;
  }

  /**
   * L'état des agents ; `fresh` refait la vérification, sinon on garde le
   * dernier relevé cinq minutes (vérifier Antigravity ouvre une session chez lui).
   */
  async list(fresh = false): Promise<AccountState[]> {
    const old = (p: ProviderId) => this.now() - this.states.get(p)!.checkedAt > 5 * 60_000;
    return Promise.all((["claude", "antigravity", ...(this.opts.opencode ? (["opencode"] as const) : [])] as ProviderId[]).map((p) => (fresh || !this.states.has(p) || old(p) ? this.check(p) : Promise.resolve(this.view(p)))));
  }

  /**
   * Ce qu'on sait déjà, sans faire attendre celui qui demande : le dernier relevé, même ancien, se refait
   * derrière. Un agent jamais relevé a `attente` pour répondre ; passé ce délai, il manque à la liste.
   */
  async connus(attente = 1500): Promise<AccountState[]> {
    const releve = this.list().catch((e: unknown) => console.warn("comptes : relevé manqué :", e));
    const attendus = 2 + (this.opts.opencode ? 1 : 0);
    if (this.states.size < attendus) {
      let t: NodeJS.Timeout | undefined;
      await Promise.race([releve, new Promise((ok) => (t = setTimeout(ok, attente)))]);
      clearTimeout(t);
    }
    return [...this.states.keys()].map((p) => this.view(p));
  }

  /** L'état d'un seul agent, avec la même règle des cinq minutes que `list`. */
  async one(p: ProviderId, fresh = false): Promise<AccountState> {
    const s = this.states.get(p);
    return fresh || !s || this.now() - s.checkedAt > 5 * 60_000 ? this.check(p) : this.view(p);
  }

  private view(p: ProviderId): AccountState {
    const s = this.states.get(p)!;
    return { ...s, login: this.logins.get(p)?.state ?? null };
  }

  check(p: ProviderId): Promise<AccountState> {
    let c = this.checking.get(p);
    if (!c) {
      c = (p === "claude" ? this.checkClaude() : p === "opencode" ? this.checkOpencode() : this.checkAntigravity())
        .then((s) => {
          this.states.set(p, s);
          return this.view(p);
        })
        .finally(() => this.checking.delete(p));
      this.checking.set(p, c);
    }
    return c;
  }

  /** Un relevé parti après cet instant : celui qui était déjà en route a pu lire le compte d'avant la connexion. */
  private async releveNeuf(p: ProviderId): Promise<AccountState> {
    await this.checking.get(p);
    return this.check(p);
  }

  private base(p: ProviderId, installed: boolean, detail: string | null): AccountState {
    return { provider: p, name: NAMES[p], installed, connected: null, method: null, email: null, organization: null, version: null, detail, checkedAt: this.now(), login: null };
  }

  /** Claude Code avec ces arguments : directement et caché quand on le peut, sinon par `--cli` de l'adaptateur. */
  private async claudeArgs(agent: AgentCommand, args: string[]): Promise<{ cmd: AgentCommand; args: string[] }> {
    const direct = await claudeCli(agent);
    return direct ? { cmd: direct, args } : { cmd: agent, args: ["--cli", ...args] };
  }

  private async checkClaude(): Promise<AccountState> {
    const c = this.opts.claude();
    if (!c.ok) return this.base("claude", false, c.reason);
    const st = await this.claudeArgs(c.cmd, ["auth", "status"]);
    const r = await this.run(st.cmd, st.args, this.t());
    const s = readClaudeStatus(r.out);
    if (!s) return this.base("claude", true, etatIllisible("Claude", lastLine(r.out)));
    const ver = await this.claudeArgs(c.cmd, ["--version"]);
    const v = await this.run(ver.cmd, ver.args, this.t());
    const version = /\d+\.\d+\.\d+/.exec(v.out)?.[0] ?? null;
    const meta = s.connected ? readClaudeAccountMeta(c.cmd.env?.CLAUDE_CONFIG_DIR) : { email: null, organization: null };
    return {
      ...this.base("claude", true, null),
      connected: s.connected,
      method: s.method,
      email: s.connected ? (s.email ?? meta.email) : null,
      organization: s.connected ? (s.organization ?? meta.organization) : null,
      version,
    };
  }

  /** La commande d'OpenCode sans son mode protocole, pour ses gestes de compte. */
  private opencode(): ReturnType<Command> {
    const c = this.opts.opencode?.() ?? { ok: false as const, reason: "OpenCode n'est pas géré ici" };
    return c.ok ? { ok: true, cmd: { ...c.cmd, args: c.cmd.args.filter((a) => a !== "acp") } } : c;
  }

  private async checkOpencode(): Promise<AccountState> {
    const c = this.opencode();
    if (!c.ok) return this.base("opencode", false, c.reason);
    const [r, v] = await Promise.all([this.run(c.cmd, ["auth", "list", "--format", "json"], this.t()), this.run(c.cmd, ["--version"], this.t())]);
    const version = /\d+\.\d+\.\d+/.exec(v.out)?.[0] ?? null;
    const comptes = r.code === 0 ? readOpencodeAccounts(r.out) : null;
    if (!comptes) return { ...this.base("opencode", true, etatIllisible("OpenCode", lastLine(sansDecor(r.out)))), version };
    const noms = comptes.map((x) => x.label).filter((x): x is string => Boolean(x));
    return { ...this.base("opencode", true, null), connected: comptes.length > 0, method: comptes[0]?.method ?? null, email: noms.join(", ") || null, version };
  }

  private async checkAntigravity(): Promise<AccountState> {
    const c = this.opts.antigravity();
    if (!c.ok) return this.base("antigravity", false, c.reason);
    // Relevé rapide de l'adresse Google via `agy login --status` (sans session lourde).
    let email: string | null = null;
    const acpIdx = c.cmd.args.indexOf("acp");
    if (acpIdx >= 0) {
      const loginCmd: AgentCommand = { ...c.cmd, args: [...c.cmd.args.slice(0, acpIdx), "login", "--status"] };
      const lr = await this.run(loginCmd, [], Math.min(this.t(), 8_000));
      const parsed = readAntigravityLoginStatus(lr.out);
      if (parsed?.email) email = parsed.email;
    }
    if (this.fermee) return this.base("antigravity", true, "le service s'arrête");
    const conn = this.ouvrir(c.cmd);
    conn.on("request", (req: { reject: (e: { code: number; message: string }) => void }) => req.reject({ code: -32601, message: "le contrôle ne répond à rien" }));
    try {
      const init = await conn.request<any>("initialize", { protocolVersion: 1, clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false }, clientInfo: { name: "agent-cockpit", version: "0.1.0" } }, this.t());
      const version = typeof init?.agentInfo?.version === "string" ? init.agentInfo.version : null;
      try {
        await conn.request("session/new", { cwd: this.opts.dir, mcpServers: [] }, this.t());
        return { ...this.base("antigravity", true, null), connected: true, method: "compte Google", email, version };
      } catch (e) {
        const code = (e as { code?: number }).code;
        const msg = (e as Error).message;
        if (code === -32000 || /auth/i.test(msg)) return { ...this.base("antigravity", true, null), connected: false, version };
        return { ...this.base("antigravity", true, "Antigravity n'a pas ouvert de session : " + msg), version };
      }
    } catch (e) {
      return this.base("antigravity", true, "Antigravity ne répond pas : " + (e as Error).message);
    } finally {
      conn.close();
      await Promise.race([conn.done, new Promise((r) => setTimeout(r, 2500))]);
    }
  }

  /** Lance la connexion d'un agent. Une seule à la fois par agent : relancer remplace la précédente. */
  async login(p: ProviderId): Promise<AccountState> {
    this.cancel(p);
    if (!this.states.has(p)) await this.check(p);
    const login: Login = { state: { status: "waiting", url: null, message: null, startedAt: this.now(), acceptsCode: p === "claude" } };
    this.logins.set(p, login);
    login.timer = setTimeout(() => this.end(p, login, "failed", "La connexion n'a pas abouti à temps : relance-la."), this.opts.loginMs ?? 10 * 60_000);
    if (p === "claude") this.loginClaude(login);
    else if (p === "opencode") this.loginOpencode(login);
    else this.loginAntigravity(login);
    return this.view(p);
  }

  private end(p: ProviderId, login: Login, status: "done" | "failed", message: string | null): void {
    if (this.logins.get(p) !== login || login.state.status !== "waiting") return;
    clearTimeout(login.timer);
    login.state = { ...login.state, status, message, acceptsCode: false };
    if (login.child) void tuerArbre(login.child);
    login.conn?.close();
    void this.releveNeuf(p);
  }

  private loginClaude(login: Login): void {
    const c = this.opts.claude();
    if (!c.ok) return this.end("claude", login, "failed", c.reason);
    void this.claudeArgs(c.cmd, ["auth", "login", "--claudeai"]).then((a) => this.startClaudeLogin(login, a));
  }

  private startClaudeLogin(login: Login, a: { cmd: AgentCommand; args: string[] }): void {
    if (this.logins.get("claude") !== login) return; // annulée pendant qu'on cherchait la commande
    const child = spawn(a.cmd.command, [...a.cmd.args, ...a.args], { env: a.cmd.env ?? process.env, stdio: ["pipe", "pipe", "pipe"], windowsHide: true });
    login.child = child;
    // La commande finie pendant qu'on lui donne le code : sa fin le dit, l'écriture ratée n'arrête pas le service.
    child.stdin!.on("error", () => {});
    let out = "";
    const read = (d: Buffer) => {
      out += d;
      const url = /https:\/\/\S+/.exec(out)?.[0];
      if (url && !login.state.url) login.state = { ...login.state, url };
    };
    child.stdout!.on("data", read);
    child.stderr!.on("data", read);
    child.on("error", (e) => this.end("claude", login, "failed", "La connexion n'a pas pu démarrer : " + e.message));
    child.on("close", (code) => this.end("claude", login, code === 0 ? "done" : "failed", code === 0 ? null : lastLine(out) || "La connexion s'est arrêtée sans aboutir."));
  }

  private loginOpencode(login: Login): void {
    const c = this.opencode();
    if (!c.ok) return this.end("opencode", login, "failed", c.reason);
    login.state = { ...login.state, message: "OpenCode prépare sa page de connexion…" };
    const child = spawn(c.cmd.command, [...c.cmd.args, "auth", "login", "opencode", "--method", "device"], { env: c.cmd.env ?? process.env, stdio: ["ignore", "pipe", "pipe"], windowsHide: true });
    login.child = child;
    let out = "";
    const read = (d: Buffer) => {
      out += d;
      const page = login.state.url ? null : readOpencodeDevice(out);
      if (page) login.state = { ...login.state, url: page.url, code: page.code, message: "Ouvre la page de connexion, sur l'appareil que tu veux" + (page.code ? `, et vérifie qu'elle montre le code ${page.code}.` : ".") };
    };
    child.stdout!.on("data", read);
    child.stderr!.on("data", read);
    child.on("error", (e) => this.end("opencode", login, "failed", "La connexion n'a pas pu démarrer : " + e.message));
    child.on("close", (code) => this.end("opencode", login, code === 0 ? "done" : "failed", code === 0 ? null : "La connexion n'a pas abouti : " + (lastLine(sansDecor(out)) || "OpenCode s'est arrêté.")));
  }

  private loginAntigravity(login: Login): void {
    const c = this.opts.antigravity();
    if (!c.ok) return this.end("antigravity", login, "failed", c.reason);
    const conn = this.ouvrir(c.cmd);
    login.conn = conn;
    conn.on("request", (req: { reject: (e: { code: number; message: string }) => void }) => req.reject({ code: -32601, message: "la connexion ne répond à rien" }));
    const wait = this.opts.loginMs ?? 10 * 60_000;
    void (async () => {
      try {
        const init = await conn.request<any>("initialize", { protocolVersion: 1, clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false }, clientInfo: { name: "agent-cockpit", version: "0.1.0" } }, this.t());
        const methods = Array.isArray(init?.authMethods) ? init.authMethods.map((m: any) => m?.id).filter((id: unknown): id is string => typeof id === "string") : [];
        const methodId = methods.includes("oauth-personal") ? "oauth-personal" : (methods[0] ?? "oauth-personal");
        login.state = { ...login.state, message: "Une page de connexion Google s'ouvre dans le navigateur de la machine du service." };
        await conn.request("authenticate", { methodId }, wait);
        this.end("antigravity", login, "done", null);
      } catch (e) {
        this.end("antigravity", login, "failed", "La connexion n'a pas abouti : " + (e as Error).message);
      }
    })();
  }

  /** Le code que la page de connexion de Claude donne, collé dans l'écran. */
  code(p: ProviderId, code: string): AccountState {
    const login = this.logins.get(p);
    const clean = code.trim();
    if (!login || login.state.status !== "waiting" || !login.state.acceptsCode || !login.child?.stdin) throw new Error("aucune connexion n'attend de code");
    if (!clean || clean.length > 2000 || /\s/.test(clean)) throw new Error("ce code ne se lit pas : colle-le tel que la page le donne");
    login.child.stdin.write(clean + "\n");
    login.state = { ...login.state, message: "Code transmis, vérification en cours…" };
    return this.view(p);
  }

  cancel(p: ProviderId): void {
    const login = this.logins.get(p);
    if (!login) return;
    clearTimeout(login.timer);
    if (login.child) void tuerArbre(login.child);
    login.conn?.close();
    this.logins.delete(p);
  }

  /** Déconnecte un agent de la machine du service (terminal compris). */
  async logout(p: ProviderId): Promise<AccountState> {
    this.cancel(p);
    if (p === "antigravity") {
      const c = this.opts.antigravity();
      if (!c.ok) throw new Error(c.reason);
      const conn = this.ouvrir(c.cmd);
      conn.on("request", (req: { reject: (e: { code: number; message: string }) => void }) => req.reject({ code: -32601, message: "la déconnexion ne répond à rien" }));
      try {
        const init = await conn.request<any>("initialize", { protocolVersion: 1, clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false }, clientInfo: { name: "agent-cockpit", version: "0.1.0" } }, this.t());
        // Mesuré le 17/12/2026 sur agy 1.5.27 : `agentCapabilities.auth.logout` annonce la méthode ACP `logout`.
        if (!init?.agentCapabilities?.auth?.logout) throw new Error("Antigravity se déconnecte depuis Antigravity lui-même");
        await conn.request("logout", {}, this.t());
      } finally {
        conn.close();
        await Promise.race([conn.done, new Promise((r) => setTimeout(r, 2500))]);
      }
      return this.releveNeuf(p);
    }
    if (p === "opencode") {
      const c = this.opencode();
      if (!c.ok) throw new Error(c.reason);
      const l = await this.run(c.cmd, ["auth", "list", "--format", "json"], this.t());
      const comptes = readOpencodeAccounts(l.out);
      if (!comptes) throw new Error("La déconnexion a échoué : OpenCode n'a pas dit quels comptes sont connectés");
      // L'identifiant de chaque compte est donné : sans lui, la commande ouvre un choix dans un terminal.
      for (const x of comptes) {
        const r = await this.run(c.cmd, ["auth", "logout", "opencode", x.id], this.t());
        if (r.code !== 0) throw new Error("La déconnexion a échoué : " + (lastLine(sansDecor(r.out)) || "sans message"));
      }
      return this.releveNeuf(p);
    }
    const c = this.opts.claude();
    if (!c.ok) throw new Error(c.reason);
    const out = await this.claudeArgs(c.cmd, ["auth", "logout"]);
    const r = await this.run(out.cmd, out.args, this.t());
    if (r.code !== 0) throw new Error("La déconnexion a échoué : " + (lastLine(r.out) || "sans message"));
    return this.releveNeuf(p);
  }

  /** Rend la main quand plus rien de ce qu'il a lancé ne tourne. */
  async close(): Promise<void> {
    this.fermee = true;
    for (const p of [...this.logins.keys()]) this.cancel(p);
    await Promise.all([...this.lances].map((arreter) => arreter()));
  }
}
