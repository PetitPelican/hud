// Benchmark des modèles Claude et Gemini, tous niveaux d'effort, d'après l'API publique
// d'Artificial Analysis (https://artificialanalysis.ai/api/v2, clé gratuite, en-tête
// `x-api-key`). Aucun chiffre n'est écrit à la main : sans clé ou sans réponse, le
// benchmark le dit et reste vide. Le crédit « Données : Artificial Analysis » est
// exigé par leurs conditions, à chaque palier.
//
// Ce qui ne vient pas du palier gratuit (temps par tâche, score de chaque épreuve)
// n'est pas montré. Mesuré le 20/12/2026 dans leur documentation : 100 requêtes par
// 24 h, 200 modèles par page, une entrée par niveau d'effort, l'effort entre
// parenthèses à la fin du nom (« Claude Opus 5.5 (High) »).
import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { ProviderId } from "../../../packages/protocol/src/index.ts";

export const AA_BASE = "https://artificialanalysis.ai/api/v2";
// 5 : le relevé de la v4 lisait le créateur par un « slug » absent de la réponse, et restait vide.
const SCHEMA_VERSION = 5;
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

/** Les entrées Claude et Gemini récentes d'une liste Artificial Analysis. */
export function parseAaModels(models: unknown[]): BenchmarkEntry[] {
  const all: BenchmarkEntry[] = [];
  for (const raw of models) {
    const m = raw as AaModel;
    if (!m || typeof m.name !== "string") continue;
    const { key: creatorSlug, provider } = creatorOf(m);
    if (!provider) continue;
    const { model, effort } = splitEffort(m.name);
    const cost = m.artificial_analysis_intelligence_index_cost;
    all.push({
      id: String(m.id ?? m.slug ?? m.name),
      provider,
      creator: typeof m.model_creator?.name === "string" ? m.model_creator.name : creatorSlug,
      model,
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

type Fetch = (url: string, init: { headers: Record<string, string>; signal: AbortSignal }) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;

export class BenchmarkStore {
  private readonly file: string;
  private running: Promise<BenchmarksPayload> | null = null;
  private readonly keys: AaKeyStore;
  private readonly fetchImpl: Fetch;
  private readonly now: () => number;

  constructor(dataDir: string, keys: AaKeyStore = new AaKeyStore(dataDir), fetchImpl: Fetch = fetch as unknown as Fetch, now: () => number = Date.now) {
    this.file = join(dataDir, "benchmarks-cache.json");
    this.keys = keys;
    this.fetchImpl = fetchImpl;
    this.now = now;
  }

  private cached(): BenchmarksPayload | null {
    if (!existsSync(this.file)) return null;
    try {
      const p = JSON.parse(readFileSync(this.file, "utf8")) as Partial<BenchmarksPayload>;
      // Un cache d'un autre schéma (dont les chiffres écrits à la main d'avant) ne se lit pas.
      if (p.schemaVersion !== SCHEMA_VERSION || !Array.isArray(p.entries)) return null;
      return { ...(p as BenchmarksPayload), keyConfigured: this.keys.status().configured };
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
    const payload: BenchmarksPayload = {
      schemaVersion: SCHEMA_VERSION,
      indexVersion: indexVersion ? `Artificial Analysis Intelligence Index v${indexVersion.replace(/^v/i, "")}` : "Artificial Analysis Intelligence Index",
      updatedAt: this.now(),
      source: "aa",
      note: null,
      keyConfigured: true,
      entries: parseAaModels(models),
    };
    try {
      mkdirSync(join(this.file, ".."), { recursive: true });
      writeFileSync(this.file, JSON.stringify(payload, null, 2), "utf8");
    } catch {
      /* le cache est un confort : le relevé reste rendu */
    }
    return payload;
  }
}
