// La consommation du forfait Claude : la limite de cinq heures et celles de la
// semaine, comme la feuille « Usage » de l'app Claude.
//
// Le cockpit ne touche à aucun jeton de compte : il demande `/usage` au
// connecteur de Claude, dans une session à part (dossier `usage/` du service).
// Cette commande est locale : elle n'appelle pas le modèle (mesuré le 09/12/2026,
// connecteur 0.115.0 : coût 0,00 $, zéro unité). Le connecteur rend un texte mis en
// forme ; on en relit les limites.
import { tuerArbre } from "./arbre.ts";
import { spawn } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { AcpConnection, type AgentCommand } from "./acp.ts";
import type { MultiUsage, ProviderId, Usage, UsageLimit } from "../../../packages/protocol/src/index.ts";
import { rangerLimites } from "../../../packages/protocol/src/limites.ts";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** L'écart, en minutes, d'un fuseau nommé (« Europe/Paris ») avec l'heure universelle à un instant ; `null` si le nom est inconnu. */
function zoneOffset(zone: string, at: number): number | null {
  try {
    const f = new Intl.DateTimeFormat("en-US", { timeZone: zone, hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric" });
    const p = Object.fromEntries(f.formatToParts(at).map((x) => [x.type, Number(x.value)]));
    return (Date.UTC(p.year!, p.month! - 1, p.day!, p.hour!, p.minute!) - Math.floor(at / 60000) * 60000) / 60000;
  } catch {
    return null;
  }
}

/**
 * Le moment d'une remise à zéro tel que le connecteur l'écrit (« Dec 9, 9:00 PM
 * GMT+1 »), ou Claude Code lui-même (« Dec 11, 2:19pm (Europe/Paris) », « Dec 27, 6am » pour une heure ronde, « Dec 29 at 11am » depuis la 2.1.355) : en
 * anglais, sans année ; `null` s'il ne se lit pas. L'année est celle qui met ce
 * moment dans les jours qui viennent. Sans fuseau lisible : l'heure de la machine.
 */
export function readReset(text: string, now = Date.now()): number | null {
  const m = /^([A-Z][a-z]{2}) (\d{1,2})(?:,| at) (\d{1,2})(?::(\d{2}))?\s?(AM|PM|am|pm)(?:\s+(?:GMT|UTC)(?:([+-])(\d{1,2})(?::?(\d{2}))?)?)?/.exec(text.trim());
  if (!m) return null;
  const month = MONTHS.indexOf(m[1]!);
  if (month < 0) return null;
  let hour = Number(m[3]) % 12;
  if (/pm/i.test(m[5]!)) hour += 12;
  const tz = /GMT|UTC/.test(text);
  const zone = /\(([A-Za-z_]+(?:\/[A-Za-z0-9_+-]+)+)\)/.exec(text)?.[1];
  const offset = m[6] ? (m[6] === "-" ? -1 : 1) * (Number(m[7]) * 60 + Number(m[8] ?? 0)) : 0;
  const minute = Number(m[4] ?? 0); // « 6am » : une heure ronde, sans minutes
  const at = (year: number) => {
    const wall = Date.UTC(year, month, Number(m[2]), hour, minute);
    if (zone) {
      // L'écart se lit à l'instant visé : deux passes, pour tomber juste près d'un changement d'heure.
      const first = zoneOffset(zone, wall);
      if (first !== null) {
        const second = zoneOffset(zone, wall - first * 60000) ?? first;
        return wall - second * 60000;
      }
    }
    return tz ? wall - offset * 60000 : new Date(year, month, Number(m[2]), hour, minute).getTime();
  };
  const year = new Date(now).getFullYear();
  // Fin décembre, une remise « Jan 2 » est l'an prochain ; début janvier, « Dec 30 » est l'an passé.
  const candidates = [year - 1, year, year + 1].map(at);
  return candidates.reduce((best, t) => (Math.abs(t - now) < Math.abs(best - now) ? t : best));
}

const unescape = (s: string) => s.replace(/\\(.)/g, "$1");

/**
 * Relit le texte de `/usage` : le forfait, et chaque limite avec sa part utilisée
 * et sa remise à zéro. Deux écritures : celle du connecteur (Markdown, son relevé
 * structuré), et celle de Claude Code qu'il passe telle quelle quand ce relevé lui
 * manque (« Current session: 27% used · 16m of 5h · resets … »).
 */
export function parseUsage(markdown: string, now = Date.now()): { plan: string | null; limits: UsageLimit[] } {
  const plan = /^> Claude (.+?) subscription usage\s*$/m.exec(markdown)?.[1];
  const limits: UsageLimit[] = [];
  for (const line of markdown.split(/\r?\n/)) {
    // Entre la part et la remise, Claude Code peut glisser d'autres segments (« 4h 43m of 5h », « day 3 of 7 ») : sautés.
    const brut = /^Current (session|week \((.+)\)): (\d+(?:\.\d+)?)% used(?: · (?!resets )[^·]*)*(?: · resets (.+))?$/.exec(line.trim());
    if (brut) {
      const week = brut[2];
      limits.push({
        name: week ? (/^all models$/i.test(week) ? "Tous les modèles" : week) : "Session en cours",
        window: week ? "week" : "session",
        used: Number(brut[3]),
        resetsAt: brut[4] ? readReset(brut[4], now) : null,
      });
      continue;
    }
    const m = /^\*\*(.+?)\*\* — \*\*(\d+(?:\.\d+)?)%\*\*(?: · Resets (.+))?\s*$/.exec(line.trim());
    if (!m) continue;
    const label = unescape(m[1]!);
    const week = /^Weekly · (.+)$/.exec(label);
    const name = /^5-hour/.test(label) ? "Session en cours" : week ? (/^all models$/i.test(week[1]!) ? "Tous les modèles" : week[1]!) : label;
    limits.push({ name, window: week ? "week" : /^5-hour/.test(label) ? "session" : "other", used: Number(m[2]), resetsAt: m[3] ? readReset(unescape(m[3]), now) : null });
  }
  return { plan: plan ? unescape(plan) : null, limits };
}

export type UsageOptions = {
  /** La commande du connecteur de Claude, ou pourquoi il n'est pas là. */
  command: () => { ok: true; cmd: AgentCommand } | { ok: false; reason: string };
  /** Le dossier où tourne la session de relevé. */
  dir: string;
  /** Combien de temps un relevé vaut avant d'être refait. */
  ttlMs?: number;
  timeoutMs?: number;
  now?: () => number;
  /** La réponse d'une session de Claude déjà ouverte sur ce compte ; `null` s'il n'y en a pas. */
  vivant?: () => Promise<unknown>;
};

/** Une consommation relevée ; `passager` : le relevé a raté sans rien dire du compte (délai, processus arrêté). */
type Essai = Usage & { passager?: true };

/** Les limites dont la période court encore : passée sa remise à zéro, un chiffre ne vaut plus rien. */
const enCours = (limits: UsageLimit[], now: number): UsageLimit[] => limits.filter((l) => l.resetsAt === null || l.resetsAt > now);

/**
 * Ce que les relevés ont en commun : un à la fois, gardé un moment, et un raté n'efface pas le dernier bon. Il
 * l'effaçait : un seul relevé trop lent vidait la jauge jusqu'au suivant (29/12/2026).
 */
abstract class Releve {
  private last: Usage | null = null;
  private going: Promise<Usage> | null = null;
  /** Le dernier essai, réussi ou non : un raté ne se relance pas non plus à chaque demande. */
  private essaye = 0;
  private reglages: { ttlMs?: number; now?: () => number };

  constructor(reglages: { ttlMs?: number; now?: () => number }) {
    this.reglages = reglages;
  }

  protected abstract probe(): Promise<Essai>;

  protected now(): number {
    return (this.reglages.now ?? Date.now)();
  }

  protected get dernier(): Usage | null {
    return this.last;
  }

  protected poser(u: Usage): Usage {
    this.essaye = this.now();
    // Chaque moteur annonce ses limites dans son ordre à lui : tout ce qui sort d'ici suit le même.
    return (this.last = { ...u, limits: rangerLimites(u.limits) });
  }

  read(fresh = false): Promise<Usage> {
    if (!fresh && this.last && this.now() - this.essaye < (this.reglages.ttlMs ?? 120_000)) return Promise.resolve(this.last);
    this.going ??= this.probe()
      .then((u) => this.garder(u))
      .finally(() => (this.going = null));
    return this.going;
  }

  private garder({ passager, ...u }: Essai): Usage {
    const bon = this.last?.available ? this.last : null;
    // Une session ouverte a parlé pendant le relevé : son chiffre est plus récent, le forfait vient du relevé.
    if (bon && u.available && bon.checkedAt > u.checkedAt) return this.poser({ ...bon, plan: u.plan ?? bon.plan });
    if (bon && passager) {
      const limits = enCours(bon.limits, this.now());
      // L'heure du bon relevé reste la sienne : l'écran dit son âge, et pourquoi il n'est pas plus frais.
      if (limits.length) return this.poser({ ...bon, limits, reason: u.reason });
    }
    return this.poser(u);
  }
}

const SEMAINE = "Tous les modèles";

/**
 * Les limites annoncées par une session de Claude ouverte (`quota/status` et `quota/status_update`, connecteur
 * 0.120.1), nommées comme celles de `/usage`. L'usage payé en plus n'y est pas : ce n'est pas une limite du forfait.
 */
export function parseQuotaStatus(status: unknown): UsageLimit[] {
  const pools = (status as { pools?: unknown } | null)?.pools;
  if (!Array.isArray(pools)) return [];
  const limits: UsageLimit[] = [];
  for (const pool of pools) {
    if (typeof pool?.poolId !== "string" || !Array.isArray(pool.meters)) continue;
    for (const m of pool.meters) {
      if (typeof m?.usedPercent !== "number" || !Number.isFinite(m.usedPercent)) continue;
      const modele = /^seven_day_/.test(pool.poolId) && typeof pool.label === "string" ? pool.label.replace(/ weekly$/i, "") : null;
      const nom = pool.poolId === "plan" ? (m.meterId === "five_hour" ? "Session en cours" : m.meterId === "seven_day" ? SEMAINE : null) : modele;
      if (!nom) continue;
      const at = typeof m.resetsAt === "string" ? Date.parse(m.resetsAt) : NaN;
      limits.push({ name: nom, window: m.meterId === "five_hour" ? "session" : "week", used: m.usedPercent, resetsAt: Number.isFinite(at) ? at : null });
    }
  }
  return limits;
}

/**
 * Le relevé de consommation : un à la fois, gardé un moment (le relevé lance un
 * agent, on ne le relance pas à chaque ouverture de la feuille). Quand une session
 * de Claude est ouverte, c'est elle qui répond, en quelques secondes ; lancer un
 * agent pour ça prend près d'une minute (58 s mesurées le 29/12/2026). La session de
 * relevé est reprise d'une fois sur l'autre : elle ne s'ajoute pas à l'historique
 * de Claude à chaque relevé.
 */
export class UsageProbe extends Releve {
  private opts: UsageOptions;

  constructor(opts: UsageOptions) {
    super(opts);
    this.opts = opts;
  }

  /** Ce qu'une session ouverte annonce de son compte : montré tout de suite, sans lancer de relevé. `null` : rien d'utile. */
  note(status: unknown): Usage | null {
    const limits = this.completer(parseQuotaStatus(status));
    return limits.length ? this.poser({ available: true, reason: null, plan: this.dernier?.plan ?? this.forfait(), limits, checkedAt: this.now() }) : null;
  }

  /** L'annonce ne porte que les fenêtres mesurées : les autres gardent leur dernier chiffre, tant que leur période court. */
  private completer(lues: UsageLimit[]): UsageLimit[] {
    if (!lues.length) return [];
    const dites = new Set(lues.map((l) => l.window + l.name));
    return [...lues, ...enCours(this.dernier?.limits ?? [], this.now()).filter((l) => !dites.has(l.window + l.name))];
  }

  private get memoire(): string {
    return join(this.opts.dir, "session.json");
  }

  private souvenir(): { sessionId?: string; plan?: string } {
    try {
      return JSON.parse(readFileSync(this.memoire, "utf8")) ?? {};
    } catch {
      return {}; // premier relevé
    }
  }

  /** Le nom du forfait, dit par le dernier relevé complet : les sessions ouvertes ne le donnent pas. */
  private forfait(): string | null {
    return this.souvenir().plan ?? null;
  }

  protected async probe(): Promise<Essai> {
    const checkedAt = this.now();
    // Une session ouverte qui ne répond pas (occupée, arrêtée entre-temps) : on passe au relevé complet.
    const limites = this.completer(parseQuotaStatus(await this.opts.vivant?.().catch(() => null)));
    if (limites.length) return { available: true, reason: null, plan: this.dernier?.plan ?? this.forfait(), limits: limites, checkedAt };
    const cmd = this.opts.command();
    if (!cmd.ok) return { available: false, reason: cmd.reason, plan: null, limits: [], checkedAt };
    mkdirSync(this.opts.dir, { recursive: true });
    const conn = new AcpConnection(cmd.cmd, this.opts.dir);
    const t = this.opts.timeoutMs ?? 60_000;
    let text = "";
    let loggedOut = false;
    conn.on("notification", (method: string, params: any) => {
      const u = params?.update;
      if (method === "session/update" && u?.sessionUpdate === "agent_message_chunk" && typeof u.content?.text === "string") text += u.content.text;
      if (/auth\/status_update$/.test(method) && (params?.state === "unauthenticated" || params?.authStatus?.kind === "none")) loggedOut = true;
    });
    conn.on("request", (req: { reject: (e: { code: number; message: string }) => void }) => req.reject({ code: -32601, message: "le relevé ne répond à rien" }));
    try {
      const init = await conn.request<any>("initialize", { protocolVersion: 1, clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false }, clientInfo: { name: "agent-cockpit", version: "0.1.0" } }, t);
      let sid = this.souvenir().sessionId ?? null;
      if (sid && init?.agentCapabilities?.loadSession) {
        await conn.request("session/load", { sessionId: sid, cwd: this.opts.dir, mcpServers: [] }, t).catch(() => (sid = null));
      } else sid = null;
      if (!sid) {
        sid = (await conn.request<any>("session/new", { cwd: this.opts.dir, mcpServers: [] }, t))?.sessionId ?? null;
        if (!sid) throw new Error("l'agent n'a pas donné d'identifiant de session");
        writeFileSync(this.memoire, JSON.stringify({ ...this.souvenir(), sessionId: sid }));
      }
      // La session ouverte répond en moins d'une seconde, la commande en trente (29/12/2026) ; elle seule dit le forfait.
      const connu = this.forfait();
      if (connu && init?.agentCapabilities?.quota) {
        const vues = parseQuotaStatus(await conn.request("quota/status", {}, 10_000).catch(() => null));
        if (vues.length) return { available: true, reason: null, plan: connu, limits: vues, checkedAt };
      }
      text = ""; // ce que la reprise a pu redire ne compte pas
      await conn.request("session/prompt", { sessionId: sid, prompt: [{ type: "text", text: "/usage" }] }, t);
      const { plan, limits } = parseUsage(text, this.now());
      if (limits.length) {
        if (plan) writeFileSync(this.memoire, JSON.stringify({ sessionId: sid, plan }));
        return { available: true, reason: null, plan, limits, checkedAt };
      }
      return {
        available: false,
        reason: loggedOut
          ? "Claude n'est connecté à aucun compte sur la machine du service : connecte-le dans Réglages, Comptes."
          : "Claude n'a pas donné de limites : ce compte n'en a peut-être pas (clé d'API, et non forfait).",
        plan,
        limits: [],
        checkedAt,
      };
    } catch (e) {
      return { available: false, reason: "Le relevé n'a pas abouti : " + (e as Error).message, plan: null, limits: [], checkedAt, passager: true };
    } finally {
      conn.close();
      await Promise.race([conn.done, new Promise((r) => setTimeout(r, 2500))]);
    }
  }
}

// ── consommation Antigravity (`agy usage --json`) ────────────────────────
// `agy 1.5.27+` expose `agy usage --json` (sans lancer de modèle ni session ACP).
// Le format exact pouvant varier selon le forfait (personnel, Workspace, Team),
// l'analyseur accepte les formes JSON courantes et un repli texte.

function toResetMs(v: unknown, now: number): number | null {
  if (typeof v === "number" && Number.isFinite(v)) return v > 1e12 ? v : v * 1000;
  if (typeof v !== "string" || !v.trim()) return null;
  const parsed = Date.parse(v);
  if (Number.isFinite(parsed)) return parsed;
  return readReset(v, now);
}

function toUsedPct(obj: Record<string, unknown>): number | null {
  for (const k of ["usedPercent", "used_percent", "percentUsed", "percent_used", "utilization", "usedPct", "used"]) {
    const v = obj[k];
    if (typeof v === "number" && Number.isFinite(v)) {
      // Une fraction 0..1 (hors 0 et 1 exacts si champ « utilization ») devient un pourcentage.
      const pct = k === "utilization" && v > 0 && v <= 1 ? v * 100 : v;
      if (pct >= 0 && pct <= 100) return Math.round(pct * 10) / 10;
    }
  }
  for (const k of ["remainingPercent", "remaining_percent", "remainingFraction", "remaining_fraction"]) {
    const v = obj[k];
    if (typeof v === "number" && Number.isFinite(v)) {
      const rem = /fraction/i.test(k) || (v > 0 && v <= 1 && !/percent/i.test(k)) ? v * 100 : v;
      if (rem >= 0 && rem <= 100) return Math.round((100 - rem) * 10) / 10;
    }
  }
  return null;
}

function windowOf(label: string): UsageLimit["window"] {
  if (/week|semaine|7\s*d/i.test(label)) return "week";
  if (/5[- ]?h|five\s*hour|session|hour|heure/i.test(label)) return "session";
  return "other";
}

function agyGroupLabel(name: string): string {
  const s = name.trim();
  if (/^gemini\b/i.test(s)) return "Gemini";
  if (/claude\s+and\s+gpt/i.test(s)) return "Claude & GPT";
  return s.replace(/\s+models?$/i, "").trim() || "Antigravity";
}

function agyBucketName(groupLabel: string | null, o: Record<string, unknown>, win: UsageLimit["window"]): string {
  const raw = String(o.name ?? o.label ?? o.model ?? o.modelId ?? o.window ?? "").trim();
  if (groupLabel) {
    if (win === "session") return `${groupLabel} · Session 5 h`;
    if (win === "week") return `${groupLabel} · Semaine`;
    return raw ? `${groupLabel} · ${raw}` : groupLabel;
  }
  return raw || "Quota";
}

/** Relit la sortie JSON (ou texte) de `agy usage --json`. */
export function parseAntigravityUsage(raw: string, now = Date.now()): { plan: string | null; limits: UsageLimit[]; signedOut: boolean } {
  if (/please sign in|not logged in|authentication required|unauthenticated/i.test(raw)) {
    return { plan: null, limits: [], signedOut: true };
  }
  const limits: UsageLimit[] = [];
  let plan: string | null = null;
  const i = raw.indexOf("{");
  const j = raw.lastIndexOf("}");
  if (i >= 0 && j > i) {
    try {
      const root = JSON.parse(raw.slice(i, j + 1)) as Record<string, unknown>;
      // `agy 1.5.27+` enveloppe la réponse dans `{ status, command: { name: "usage", data: { groups: [...] } } }`.
      const cmd = root.command && typeof root.command === "object" ? (root.command as Record<string, unknown>) : null;
      const payload =
        cmd?.data && typeof cmd.data === "object"
          ? (cmd.data as Record<string, unknown>)
          : root.data && typeof root.data === "object"
            ? (root.data as Record<string, unknown>)
            : root;
      for (const src of [payload, root]) {
        for (const k of ["plan", "tier", "planName", "plan_name", "subscription"]) {
          if (!plan && typeof src[k] === "string" && src[k]) {
            plan = src[k] as string;
            break;
          }
        }
      }
      const pushBucket = (item: unknown, groupLabel: string | null) => {
        if (!item || typeof item !== "object") return;
        const o = item as Record<string, unknown>;
        const used = toUsedPct(o);
        if (used === null) return;
        const win = windowOf(String(o.window ?? o.name ?? o.label ?? ""));
        const name = agyBucketName(groupLabel, o, win);
        const resetsAt = toResetMs(o.resetsAt ?? o.resets_at ?? o.resetAt ?? o.reset_at ?? o.resetTime ?? o.reset_time, now);
        limits.push({ name, window: win, used, resetsAt });
      };
      if (Array.isArray(payload.groups)) {
        for (const g of payload.groups) {
          if (!g || typeof g !== "object") continue;
          const go = g as Record<string, unknown>;
          const gLabel = typeof go.name === "string" && go.name.trim() ? agyGroupLabel(go.name) : null;
          // Sous Antigravity, seuls les quotas Google / Gemini comptent (26/12) : Claude & GPT écarté.
          if (gLabel === "Claude & GPT") continue;
          const buckets = Array.isArray(go.buckets) ? go.buckets : Array.isArray(go.limits) ? go.limits : [];
          for (const b of buckets) {
            if (b && typeof b === "object") pushBucket(b, gLabel);
          }
        }
      }
      if (!limits.length) {
        const list = Array.isArray(payload.limits)
          ? payload.limits
          : Array.isArray(payload.quotas)
            ? payload.quotas
            : Array.isArray(payload.windows)
              ? payload.windows
              : Array.isArray(payload.buckets)
                ? payload.buckets
                : null;
        if (list) {
          for (const item of list) {
            if (item && typeof item === "object") pushBucket(item, null);
          }
        }
      }
    } catch {
      /* repli texte plus bas */
    }
  }
  if (!limits.length) {
    for (const line of raw.split(/\r?\n/)) {
      const m = /^\s*([A-Za-zÀ-ÿ0-9 ._-]{2,48}?)\s*[:—-]\s*(\d+(?:\.\d+)?)\s*%\s*(?:used|utilisé)?(?:.*?(?:resets?|réinitialise)\s+(.+))?$/i.exec(line);
      if (!m) continue;
      const name = m[1]!.trim();
      limits.push({ name, window: windowOf(name), used: Number(m[2]), resetsAt: m[3] ? toResetMs(m[3], now) : null });
    }
  }
  return { plan, limits, signedOut: false };
}

export type AntigravityUsageOptions = {
  command: () => { ok: true; cmd: AgentCommand } | { ok: false; reason: string };
  ttlMs?: number;
  timeoutMs?: number;
  now?: () => number;
};

/** Relevé de consommation Antigravity via `agy usage --json` (local, sans appel modèle). */
export class AntigravityUsageProbe extends Releve {
  private opts: AntigravityUsageOptions;

  constructor(opts: AntigravityUsageOptions) {
    super(opts);
    this.opts = opts;
  }

  protected async probe(): Promise<Essai> {
    const checkedAt = this.now();
    const c = this.opts.command();
    if (!c.ok) return { provider: "antigravity", available: false, reason: c.reason, plan: null, limits: [], checkedAt };
    const timeoutMs = this.opts.timeoutMs ?? 20_000;
    // Remplace l'argument « acp » par « usage --json » sur la même commande `agy`.
    const baseArgs = c.cmd.args.filter((a) => a !== "acp");
    const out = await new Promise<{ code: number | null; text: string }>((resolve) => {
      const child = spawn(c.cmd.command, [...baseArgs, "usage", "--json"], { env: c.cmd.env ?? process.env, stdio: ["ignore", "pipe", "pipe"], windowsHide: true });
      let text = "";
      child.stdout.on("data", (d) => (text += d));
      child.stderr.on("data", (d) => (text += d));
      const t = setTimeout(() => void tuerArbre(child), timeoutMs);
      child.on("error", (e) => {
        clearTimeout(t);
        resolve({ code: null, text: e.message });
      });
      child.on("close", (code) => {
        clearTimeout(t);
        resolve({ code, text });
      });
    });
    const parsed = parseAntigravityUsage(out.text, this.now());
    if (parsed.signedOut) {
      return {
        provider: "antigravity",
        available: false,
        reason: "Antigravity n'est pas connecté à son compte sur la machine du service : connecte-le dans Réglages, Comptes.",
        plan: null,
        limits: [],
        checkedAt,
      };
    }
    if (parsed.limits.length) {
      return { provider: "antigravity", available: true, reason: null, plan: parsed.plan, limits: parsed.limits, checkedAt };
    }
    return {
      provider: "antigravity",
      available: false,
      reason: out.code === 0 ? "Antigravity n'a annoncé aucune limite chiffrée pour ce forfait." : `Relevé Antigravity indisponible : ${out.text.trim().split(/\r?\n/).at(-1) || "sans réponse"}`,
      plan: parsed.plan,
      limits: [],
      checkedAt,
      ...(out.code === 0 ? {} : { passager: true as const }),
    };
  }
}

const SANS_OPENCODE = "OpenCode n'est pas connecté à son compte sur la machine du service : connecte-le dans Réglages, Comptes.";
const FENETRES_GO = [
  ["rolling", "Session 5 h", "session"],
  ["weekly", "Semaine", "week"],
  ["monthly", "Mois", "other"],
] as const;

/**
 * Les limites d'OpenCode Go, dans la réponse de `opencode api experimental.usage.limits` (2.6.7, mesuré le
 * 28/12/2026). La réponse porte aussi l'espace de travail et son adresse : rien n'en sort d'ici, erreur comprise.
 */
export function parseOpencodeUsage(raw: string): { limits: UsageLimit[]; reason: string | null } {
  let r: any;
  try {
    r = JSON.parse(raw.slice(raw.indexOf("{")));
  } catch {
    return { limits: [], reason: "OpenCode n'a pas rendu sa consommation (réponse illisible)." };
  }
  if (!r || typeof r !== "object" || !("data" in r)) return { limits: [], reason: "OpenCode n'a pas rendu sa consommation (réponse inattendue)." };
  if (r.data === null) return { limits: [], reason: SANS_OPENCODE };
  const limits: UsageLimit[] = [];
  for (const [cle, name, window] of FENETRES_GO) {
    const f = r.data?.go?.[cle];
    if (typeof f?.percent !== "number" || !Number.isFinite(f.percent)) continue;
    limits.push({ name, window, used: f.limited === true ? 100 : Math.max(0, Math.min(100, f.percent)), resetsAt: typeof f.resetsAt === "number" ? f.resetsAt : null });
  }
  return { limits, reason: limits.length ? null : "Ce compte OpenCode n'a pas de forfait Go : aucune limite à suivre." };
}

/** Relevé d'OpenCode par sa propre commande : elle lit son compte elle-même, le cockpit ne voit aucun jeton. */
export class OpencodeUsageProbe extends Releve {
  private opts: AntigravityUsageOptions;

  constructor(opts: AntigravityUsageOptions) {
    super(opts);
    this.opts = opts;
  }

  protected async probe(): Promise<Essai> {
    const checkedAt = this.now();
    const rien = (reason: string): Usage => ({ provider: "opencode", available: false, reason, plan: null, limits: [], checkedAt });
    const c = this.opts.command();
    if (!c.ok) return rien(c.reason);
    const args = [...c.cmd.args.filter((a) => a !== "acp"), "api", "--standalone", "experimental.usage.limits"];
    const out = await new Promise<{ code: number | null; text: string; tard: boolean }>((resolve) => {
      const child = spawn(c.cmd.command, args, { env: c.cmd.env ?? process.env, stdio: ["ignore", "pipe", "ignore"], windowsHide: true });
      let text = "";
      let tard = false;
      child.stdout.setEncoding("utf8");
      child.stdout.on("data", (d) => (text += d));
      const t = setTimeout(() => ((tard = true), void tuerArbre(child)), this.opts.timeoutMs ?? 25_000);
      const fin = (code: number | null) => (clearTimeout(t), resolve({ code, text, tard }));
      child.on("error", () => fin(null));
      child.on("close", fin);
    });
    if (out.tard) return { ...rien("OpenCode n'a pas répondu à temps : relève de nouveau."), passager: true };
    if (out.code !== 0) return { ...rien("OpenCode n'a pas pu lire sa consommation (sa commande s'est arrêtée en erreur)."), passager: true };
    const { limits, reason } = parseOpencodeUsage(out.text);
    return limits.length ? { provider: "opencode", available: true, reason: null, plan: "Go", limits, checkedAt } : rien(reason!);
  }
}

/**
 * Agrège les forfaits dans la forme attendue par `/api/usage` (rétro-compatible). `arrive` : chacun dès qu'il est lu,
 * sans attendre les autres.
 */
export async function readAllUsage(claude: UsageProbe, antigravity: AntigravityUsageProbe | null, opencode: OpencodeUsageProbe | null, fresh = false, arrive: (provider: ProviderId, u: Usage) => Usage | void = () => {}): Promise<MultiUsage> {
  const lire = async (provider: ProviderId, p: { read(fresh: boolean): Promise<Usage> } | null): Promise<Usage | undefined> => {
    if (!p) return undefined;
    const u: Usage = { ...(await p.read(fresh)), provider };
    return arrive(provider, u) ?? u;
  };
  const [c, a, o] = await Promise.all([lire("claude", claude), lire("antigravity", antigravity), lire("opencode", opencode)]);
  const cu = c!;
  return { ...cu, providers: { claude: cu, ...(a ? { antigravity: a } : {}), ...(o ? { opencode: o } : {}) } };
}
