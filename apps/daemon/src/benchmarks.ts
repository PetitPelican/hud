// Benchmark des modèles Claude, Gemini et OpenCode Go, tous niveaux d'effort, d'après l'API publique
// d'Artificial Analysis (https://artificialanalysis.ai/api/v2, clé gratuite, en-tête
// `x-api-key`). Aucun chiffre n'est écrit à la main : sans clé ou sans réponse, le
// benchmark le dit et reste vide. Le crédit « Données : Artificial Analysis » est
// exigé par leurs conditions, à chaque palier.
//
// Ce qui ne vient pas du palier gratuit (temps par tâche, score de chaque épreuve)
// n'est pas montré. Mesuré le 20/12/2026 dans leur documentation : 100 requêtes par
// 24 h, 200 modèles par page, une entrée par niveau d'effort, l'effort entre
// parenthèses à la fin du nom (« Claude Opus 5.5 (High) »).
import { execFile } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { ProviderId } from "../../../packages/protocol/src/index.ts";
import { opencodeExe } from "./config.ts";
import { comparerVersions, lireVersion } from "../../../packages/protocol/src/familles.ts";

export const AA_BASE = "https://artificialanalysis.ai/api/v2";
// 5 : le relevé de la v4 lisait le créateur par un « slug » absent de la réponse, et restait vide.
// 6 : les modèles d'OpenCode Go (l'humain, 28/12, relayé par Harness).
export const SCHEMA_VERSION = 6;
/** Au-delà, le relevé est refait à l'ouverture (si une clé est là). */
const STALE_MS = 12 * 60 * 60_000;
/** Garde-fou : jamais plus de pages par relevé (le palier gratuit compte 100 requêtes par jour). */
const MAX_PAGES = 5;
/** Un modèle est « récent » s'il sort moins de 180 jours avant le plus récent de son créateur. */
const RECENT_DAYS = 180;

/** Créateurs suivis : ceux des deux agents de HUD. */
const CREATORS: Record<string, ProviderId> = { anthropic: "claude", google: "antigravity" };

export type BenchmarkEntry = {
  /** Identifiant Artificial Analysis de l'entrée (un modèle à un niveau d'effort). */
  id: string;
  provider: ProviderId;
  creator: string;
  /** Le modèle sans son effort (« Claude Opus 5.5 »). */
  model: string;
  /** Pour un modèle d'OpenCode Go : son identifiant dans le catalogue (« opencode-go/minimax-m4 »). */
  goId?: string;
  /** L'effort tel qu'Artificial Analysis le nomme, en minuscules ; null s'il n'en donne pas. */
  effort: string | null;
  releaseDate: string | null;
  /** Artificial Analysis Intelligence Index (sur 100). */
  aaIndex: number | null;
  /** Coût moyen par tâche de l'index ($). */
  costPerTaskUsd: number | null;
  priceInPerM: number | null;
  priceOutPerM: number | null;
  /** Vitesse de sortie (jetons par seconde). */
  speedTps: number | null;
  /** Délai avant le premier jeton (secondes). */
  ttftS: number | null;
};

export type BenchmarksPayload = {
  schemaVersion: number;
  indexVersion: string | null;
  updatedAt: number | null;
  source: "aa" | "none";
  /** Ce qui empêche d'avoir des données à jour, dit en clair ; null si tout va bien. */
  note: string | null;
  keyConfigured: boolean;
  entries: BenchmarkEntry[];
  /** Les modèles du catalogue Go sans chiffres chez Artificial Analysis : dits, au lieu de disparaître. */
  goSansChiffres?: string[];
};

const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);

/** « Claude Opus 5.5 (High) » → { model: « Claude Opus 5.5 », effort: « high » } ; « (Max, Default Fallback) » → « max ». */
export function splitEffort(name: string): { model: string; effort: string | null } {
  const m = /^(.*\S)\s*\(([^()]+)\)\s*$/.exec(name.trim());
  if (!m) return { model: name.trim(), effort: null };
  const effort = m[2]!.split(",")[0]!.trim().toLowerCase().replace(/[\s-]+/g, "");
  return { model: m[1]!, effort: effort || null };
}

type AaModel = {
  id?: unknown;
  name?: unknown;
  slug?: unknown;
  release_date?: unknown;
  model_creator?: { name?: unknown; slug?: unknown } | null;
  evaluations?: { artificial_analysis_intelligence_index?: unknown } | null;
  artificial_analysis_intelligence_index_cost?: { total_cost?: unknown; cost_per_task?: { total_cost?: unknown } | null } | null;
  pricing?: { price_1m_input_tokens?: unknown; price_1m_output_tokens?: unknown } | null;
  performance?: { median_output_tokens_per_second?: unknown; median_time_to_first_token_seconds?: unknown } | null;
  performance_v3?: { mean_output_tokens_per_second?: unknown; mean_time_to_first_token_seconds?: unknown } | null;
};

/** Le créateur suivi d'une entrée : par son « slug » s'il est donné, sinon par son nom (la liste gratuite ne donne que le nom). */
function creatorOf(m: AaModel): { key: string; provider: ProviderId | undefined } {
  const slug = typeof m.model_creator?.slug === "string" ? m.model_creator.slug : typeof m.model_creator?.name === "string" ? m.model_creator.name : "";
  const key = slug.trim().toLowerCase();
  return { key, provider: CREATORS[key] };
}

/** Un nom de modèle réduit à ses lettres et chiffres : « DeepSeek V4.1 Flash » et « deepseek-v4.1-flash » se rejoignent. */
const nomCourt = (s: string): string => s.toLowerCase().replace(/[^a-z0-9]/g, "");

/**
 * Les entrées Claude et Gemini récentes d'une liste Artificial Analysis, et celles des modèles servis par
 * OpenCode Go. Un modèle Go se reconnaît à son nom, comparé au catalogue que rend `opencode models` (`goIds`) :
 * aucun créateur n'est deviné, et le catalogue dit ce que Go sert aujourd'hui. Un modèle d'Anthropic ou de
 * Google servi aussi par Go reste chez Claude ou Gemini.
 */
export function parseAaModels(models: unknown[], goIds: readonly string[] = []): BenchmarkEntry[] {
  return dernieresVersions(entreesNotees(models, goIds));
}

/**
 * Une famille, une seule version : la dernière sortie parmi celles qui ont une note, avec tous ses efforts. Une version
 * neuve pas encore notée ne fait donc pas disparaître la famille.
 */
export function dernieresVersions(entries: BenchmarkEntry[]): BenchmarkEntry[] {
  const cle = (e: BenchmarkEntry) => `${e.provider}|${e.creator}|${lireVersion(e.model).famille}`;
  const date = (e: BenchmarkEntry) => (e.releaseDate && Date.parse(e.releaseDate)) || 0;
  const gardee = new Map<string, BenchmarkEntry>();
  for (const e of entries) {
    if (e.aaIndex === null) continue;
    const g = gardee.get(cle(e));
    if (!g || date(e) > date(g) || (date(e) === date(g) && comparerVersions(lireVersion(e.model).version, lireVersion(g.model).version) > 0)) gardee.set(cle(e), e);
  }
  return entries.filter((e) => gardee.get(cle(e))?.model === e.model);
}

/** Toutes les entrées notées, anciennes versions comprises. */
function entreesNotees(models: unknown[], goIds: readonly string[]): BenchmarkEntry[] {
  const go = new Map<string, string>();
  for (const id of goIds) if (id.startsWith("opencode-go/")) go.set(nomCourt(id.slice("opencode-go/".length)), id);
  const all: BenchmarkEntry[] = [];
  for (const raw of models) {
    const m = raw as AaModel;
    if (!m || typeof m.name !== "string") continue;
    const { key: creatorSlug, provider: suivi } = creatorOf(m);
    const { model, effort } = splitEffort(m.name);
    const goId = suivi ? undefined : go.get(nomCourt(model));
    const provider: ProviderId | undefined = suivi ?? (goId ? "opencode" : undefined);
    if (!provider) continue;
    const cost = m.artificial_analysis_intelligence_index_cost;
    all.push({
      id: String(m.id ?? m.slug ?? m.name),
      provider,
      creator: typeof m.model_creator?.name === "string" ? m.model_creator.name : creatorSlug,
      model,
      ...(goId ? { goId } : {}),
      effort,
      releaseDate: typeof m.release_date === "string" ? m.release_date : null,
      aaIndex: num(m.evaluations?.artificial_analysis_intelligence_index),
      costPerTaskUsd: num(cost?.cost_per_task?.total_cost) ?? null,
      priceInPerM: num(m.pricing?.price_1m_input_tokens),
      priceOutPerM: num(m.pricing?.price_1m_output_tokens),
      // La mesure moyenne (v3) d'abord ; la médiane quand elle manque.
      speedTps: num(m.performance_v3?.mean_output_tokens_per_second) ?? num(m.performance?.median_output_tokens_per_second),
      ttftS: num(m.performance_v3?.mean_time_to_first_token_seconds) ?? num(m.performance?.median_time_to_first_token_seconds),
    });
  }
  // Les derniers modèles de chaque créateur : sortis dans les 180 jours de son plus récent.
  const newest = new Map<ProviderId, number>();
  for (const e of all) {
    const t = e.releaseDate ? Date.parse(e.releaseDate) : NaN;
    if (Number.isFinite(t)) newest.set(e.provider, Math.max(newest.get(e.provider) ?? 0, t));
  }
  return all.filter((e) => {
    if (e.aaIndex === null) return false;
    if (e.goId) return true; // servi par Go aujourd'hui, d'après son catalogue : jamais écarté pour son âge
    const t = e.releaseDate ? Date.parse(e.releaseDate) : NaN;
    const top = newest.get(e.provider);
    return Number.isFinite(t) && top !== undefined && top - t <= RECENT_DAYS * 86_400_000;
  });
}

/** La clé Artificial Analysis : `AA_API_KEY` d'abord, sinon le fichier du service (0600). Jamais rendue à l'écran. */
export class AaKeyStore {
  private readonly file: string;
  constructor(dataDir: string) {
    this.file = join(dataDir, "artificial-analysis.key");
  }
  get(): string | null {
    const env = process.env.AA_API_KEY?.trim();
    if (env) return env;
    if (!existsSync(this.file)) return null;
    const k = readFileSync(this.file, "utf8").trim();
    return k || null;
  }
  status(): { configured: boolean; fromEnv: boolean } {
    return { configured: this.get() !== null, fromEnv: Boolean(process.env.AA_API_KEY?.trim()) };
  }
  set(key: string): void {
    const k = key.trim();
    if (!k || k.length > 200 || /\s/.test(k)) throw new Error("cette clé ne se lit pas : colle-la telle qu'Artificial Analysis la donne");
    mkdirSync(join(this.file, ".."), { recursive: true });
    writeFileSync(this.file, k + "\n", { mode: 0o600 });
    try {
      chmodSync(this.file, 0o600);
    } catch {
      /* Windows : le fichier reste dans le dossier de l'utilisateur */
    }
  }
  clear(): void {
    rmSync(this.file, { force: true });
  }
}

/** Les modèles d'OpenCode Go dans la sortie de `opencode models` : un identifiant par ligne (mesuré le 28/12/2026). */
export function lireCatalogueGo(sortie: string): string[] {
  return sortie
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.startsWith("opencode-go/"));
}

/**
 * Le catalogue d'OpenCode Go, lu au relevé : la liste bouge, elle n'est jamais figée ici. `--standalone` : un
 * serveur privé, le temps de la lecture, sans dépendre du service d'arrière-plan d'OpenCode. Sans OpenCode sur
 * le poste : aucun modèle Go, et ce n'est pas une erreur. Lire le catalogue ne demande pas de compte.
 */
export function catalogueGo(): Promise<string[]> {
  const exe = opencodeExe();
  if (!exe) return Promise.resolve([]);
  return new Promise((resolve, reject) => {
    execFile(exe, ["models", "--standalone"], { timeout: 60_000, windowsHide: true, maxBuffer: 1024 * 1024 }, (err, stdout) => {
      if (err) reject(new Error(err.killed ? "délai dépassé" : err.message.split("\n")[0]!));
      else resolve(lireCatalogueGo(stdout));
    });
  });
}

type Fetch = (url: string, init: { headers: Record<string, string>; signal: AbortSignal }) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;

export class BenchmarkStore {
  private readonly file: string;
  private running: Promise<BenchmarksPayload> | null = null;
  private readonly keys: AaKeyStore;
  private readonly fetchImpl: Fetch;
  private readonly now: () => number;
  private readonly goCatalog: () => Promise<string[]>;

  /** `goCatalog` : le catalogue d'OpenCode Go (le service passe `catalogueGo`) ; aucun par défaut. */
  constructor(dataDir: string, keys: AaKeyStore = new AaKeyStore(dataDir), fetchImpl: Fetch = fetch as unknown as Fetch, now: () => number = Date.now, goCatalog: () => Promise<string[]> = async () => []) {
    this.file = join(dataDir, "benchmarks-cache.json");
    this.keys = keys;
    this.fetchImpl = fetchImpl;
    this.now = now;
    this.goCatalog = goCatalog;
  }

  private cached(): BenchmarksPayload | null {
    if (!existsSync(this.file)) return null;
    try {
      const p = JSON.parse(readFileSync(this.file, "utf8")) as Partial<BenchmarksPayload>;
      // Un cache d'un autre schéma (dont les chiffres écrits à la main d'avant) ne se lit pas.
      if (p.schemaVersion !== SCHEMA_VERSION || !Array.isArray(p.entries)) return null;
      // Un relevé d'avant ce tri porte encore les anciennes versions.
      return { ...(p as BenchmarksPayload), entries: dernieresVersions(p.entries), keyConfigured: this.keys.status().configured };
    } catch {
      return null;
    }
  }

  private empty(note: string): BenchmarksPayload {
    return { schemaVersion: SCHEMA_VERSION, indexVersion: null, updatedAt: null, source: "none", note, keyConfigured: this.keys.status().configured, entries: [] };
  }

  /** Le dernier relevé ; refait s'il a plus de 12 h et qu'une clé est là. */
  async read(): Promise<BenchmarksPayload> {
    const c = this.cached();
    const stale = !c || c.updatedAt === null || this.now() - c.updatedAt > STALE_MS;
    if (stale && this.keys.get()) return this.refresh();
    return c ?? this.empty("Clé Artificial Analysis manquante : ajoute-la ci-dessous pour afficher le benchmark.");
  }

  /** Relève la liste gratuite d'Artificial Analysis. Un seul relevé à la fois. */
  refresh(): Promise<BenchmarksPayload> {
    this.running ??= this.doRefresh().finally(() => (this.running = null));
    return this.running;
  }

  private async doRefresh(): Promise<BenchmarksPayload> {
    const key = this.keys.get();
    if (!key) return this.empty("Clé Artificial Analysis manquante : ajoute-la ci-dessous pour afficher le benchmark.");
    const models: unknown[] = [];
    let indexVersion: string | null = null;
    try {
      for (let page = 1; page <= MAX_PAGES; page++) {
        const r = await this.fetchImpl(`${AA_BASE}/language/models/free?page=${page}`, {
          headers: { "x-api-key": key, accept: "application/json" },
          signal: AbortSignal.timeout(15_000),
        });
        if (r.status === 401 || r.status === 403) throw new Error("clé refusée par Artificial Analysis");
        if (r.status === 429) throw new Error("quota du jour atteint chez Artificial Analysis");
        if (!r.ok) throw new Error(`Artificial Analysis répond HTTP ${r.status}`);
        const body = (await r.json()) as { data?: unknown[]; intelligence_index_version?: unknown; pagination?: { page_size?: unknown; total_pages?: unknown; has_more?: unknown } } | unknown[];
        const list = Array.isArray(body) ? body : Array.isArray(body.data) ? body.data : [];
        if (!Array.isArray(body)) {
          if (body.intelligence_index_version !== undefined && body.intelligence_index_version !== null) indexVersion = String(body.intelligence_index_version);
        }
        models.push(...list);
        const pg = Array.isArray(body) ? undefined : body.pagination;
        const size = num(pg?.page_size) ?? 200;
        const total = num(pg?.total_pages);
        const more = typeof pg?.has_more === "boolean" ? pg.has_more : total !== null ? page < total : list.length >= size;
        if (!more) break;
      }
    } catch (e) {
      const old = this.cached();
      const note = `Relevé impossible : ${(e as Error).message}.` + (old ? " Dernier relevé affiché." : "");
      return old ? { ...old, note } : this.empty(note);
    }
    // Le catalogue Go illisible n'arrête pas le relevé : Claude et Gemini restent, et l'écran dit ce qui manque.
    let goIds: string[] = [];
    let note: string | null = null;
    try {
      goIds = await this.goCatalog();
    } catch (e) {
      note = `Catalogue d'OpenCode Go illisible (${(e as Error).message}) : ses modèles manquent.`;
    }
    const notees = entreesNotees(models, goIds);
    const payload: BenchmarksPayload = {
      schemaVersion: SCHEMA_VERSION,
      indexVersion: indexVersion ? `Artificial Analysis Intelligence Index v${indexVersion.replace(/^v/i, "")}` : "Artificial Analysis Intelligence Index",
      updatedAt: this.now(),
      source: "aa",
      note,
      keyConfigured: true,
      entries: dernieresVersions(notees),
    };
    const vus = new Set(notees.map((e) => e.goId));
    const sans = goIds.filter((id) => !vus.has(id));
    if (sans.length) payload.goSansChiffres = sans;
    try {
      mkdirSync(join(this.file, ".."), { recursive: true });
      writeFileSync(this.file, JSON.stringify(payload, null, 2), "utf8");
    } catch {
      /* le cache est un confort : le relevé reste rendu */
    }
    return payload;
  }
}
