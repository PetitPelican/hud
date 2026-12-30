// Benchmark des modèles Claude, Gemini et OpenCode Go, tous niveaux d'effort, d'après Artificial Analysis.
// Deux vues : la carte (qualité contre prix ou vitesse, les modèles choisis y tracent leur courbe
// d'effort) et le classement (une ligne par modèle et effort). Rien que des chiffres sourcés : pas de commentaire.
import { useEffect, useMemo, useState } from "react";
import { PAGES } from "../lib/atelier.ts";
import { usePick, type BenchmarkEntry, type BenchmarksPayload } from "../lib/store.ts";
import { DISCRET, PLEIN, Tete } from "./AtelierBase.tsx";
import { AXES, Carte, Meilleurs, SERIE } from "./ModelesCarte.tsx";
import { Select } from "./Select.tsx";
import type { AxeCarte } from "../lib/carte-modeles.ts";

type ProviderFilter = "all" | "claude" | "antigravity" | "opencode";
type SortKey = "aaIndex" | "cost" | "speed" | "price";
type View = "carte" | "ranking";

const EFFORT_ORDER = ["none", "minimal", "low", "medium", "high", "xhigh", "max"];
const effortRank = (e: string | null) => {
  const i = EFFORT_ORDER.indexOf(e ?? "none");
  return i < 0 ? EFFORT_ORDER.length : i;
};
const effortLabel = (e: string | null) => (e === null ? "—" : e === "xhigh" ? "XHigh" : e.charAt(0).toUpperCase() + e.slice(1));

const couleur = (p: BenchmarkEntry["provider"]) => SERIE[p];

const fr = (v: number, d: number) => v.toFixed(d).replace(".", ",");
const fmtScore = (v: number | null) => (v === null ? "—" : fr(v, v % 1 ? 1 : 0));
const fmtUsd = (v: number | null) => (v === null ? "—" : `${fr(v, 2)} $`);
const fmtSpeed = (v: number | null) => (v === null ? "—" : `${Math.round(v)} tok/s`);
const fmtPrice = (a: number | null, b: number | null) => (a === null || b === null ? "—" : `${fr(a, 2)} $ / ${fr(b, 2)} $`);

/** Sans clé, la page ne dit que ce qui manque et où le trouver. */
function CarteCle({ onSaved }: { onSaved: (d: BenchmarksPayload) => void }) {
  const { saveBenchmarkKey } = usePick("saveBenchmarkKey");
  const [key, setKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <section className="mt-[22px] rounded-xl border border-line bg-raised p-5 max-md:p-4">
      <div className="flex items-center gap-x-5 gap-y-3 max-md:flex-col max-md:items-stretch">
        <div className="min-w-0 flex-1">
          <h2 className="text-[15px] font-semibold">Il manque une clé pour comparer les modèles</h2>
          <p className="text-[13px] text-muted">Elle est gratuite. Les notes viennent du site Artificial Analysis.</p>
        </div>
        <a href="https://artificialanalysis.ai/data-api" target="_blank" rel="noopener noreferrer" className={PLEIN + " max-md:min-h-11"}>
          Obtenir la clé
        </a>
      </div>
      <form
        className="mt-4 flex items-center gap-2.5"
        onSubmit={(e) => {
          e.preventDefault();
          setBusy(true);
          setError(null);
          void saveBenchmarkKey(key).then((r) => {
            setBusy(false);
            if (!r.ok) return setError(r.error);
            setKey("");
            onSaved(r.data);
          });
        }}
      >
        <input
          type="password"
          value={key}
          onChange={(e) => setKey(e.target.value)}
          autoComplete="off"
          spellCheck={false}
          placeholder="Colle la clé ici"
          aria-label="Clé Artificial Analysis"
          className="min-w-0 flex-1 rounded-xl border border-line bg-surface px-3.5 py-2 text-[13px] placeholder:text-muted focus:border-muted/50 focus:outline-none max-md:text-base"
        />
        <button type="submit" disabled={busy || !key.trim()} className={DISCRET}>
          {busy ? "Vérification…" : "Enregistrer"}
        </button>
      </form>
      {error && (
        <p role="alert" className="mt-2 text-[13px] text-bad">
          {error}
        </p>
      )}
    </section>
  );
}

function Ranking({ entries, models, setModels }: { entries: BenchmarkEntry[]; models: string[]; setModels: (m: string[]) => void }) {
  const [provider, setProvider] = useState<ProviderFilter>("all");
  const [effort, setEffort] = useState("all");
  const [sort, setSort] = useState<SortKey>("aaIndex");
  const [query, setQuery] = useState("");

  const allEfforts = useMemo(() => [...new Set(entries.map((e) => e.effort ?? "none"))].sort((a, b) => effortRank(a) - effortRank(b)), [entries]);
  const allModels = useMemo(() => {
    const seen = new Map<string, BenchmarkEntry["provider"]>();
    for (const e of entries) if (provider === "all" || e.provider === provider) seen.set(e.model, e.provider);
    return [...seen.entries()];
  }, [entries, provider]);
  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = entries.filter(
      (e) =>
        (provider === "all" || e.provider === provider) &&
        (models.length === 0 || models.includes(e.model)) &&
        (effort === "all" || effort === (e.effort ?? "none")) &&
        (!q || `${e.model} ${e.effort ?? ""}`.toLowerCase().includes(q)),
    );
    const inf = Number.POSITIVE_INFINITY;
    return list.sort((a, b) => {
      const s = (b.aaIndex ?? 0) - (a.aaIndex ?? 0);
      if (sort === "cost") return (a.costPerTaskUsd ?? inf) - (b.costPerTaskUsd ?? inf) || s;
      if (sort === "speed") return (b.speedTps ?? -1) - (a.speedTps ?? -1) || s;
      if (sort === "price") return (a.priceOutPerM ?? inf) - (b.priceOutPerM ?? inf) || s;
      return s;
    });
  }, [entries, provider, models, effort, sort, query]);
  const top = Math.max(1, ...entries.map((e) => e.aaIndex ?? 0));

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2 max-md:grid max-md:grid-cols-2">
        <Select
          size="md"
          aria-label="Service"
          className="min-w-[9.5rem] max-md:min-h-11 max-md:min-w-0"
          value={provider}
          onChange={(v) => (setProvider(v as ProviderFilter), setModels([]))}
          options={[
            { value: "all", label: "Tous les services" },
            { value: "claude", label: "Claude" },
            { value: "antigravity", label: "Gemini" },
            { value: "opencode", label: "OpenCode Go" },
          ]}
        />
        <Select
          size="md"
          aria-label="Modèle"
          className="min-w-[10rem] max-md:min-h-11 max-md:min-w-0"
          menuMinWidth={220}
          value={models.length === 0 ? "all" : models.length === 1 ? models[0]! : "plusieurs"}
          onChange={(v) => v !== "plusieurs" && setModels(v === "all" ? [] : [v])}
          options={[
            { value: "all", label: "Tous les modèles" },
            // Choisis sur la carte, ils se gardent ici.
            ...(models.length > 1 ? [{ value: "plusieurs", label: `${models.length} modèles choisis` }] : []),
            ...allModels.map(([m]) => ({ value: m, label: m })),
          ]}
        />
        <Select
          size="md"
          aria-label="Effort"
          className="min-w-[9rem] max-md:min-h-11 max-md:min-w-0"
          value={effort}
          onChange={setEffort}
          options={[{ value: "all", label: "Tous les efforts" }, ...allEfforts.map((e) => ({ value: e, label: e === "none" ? "Sans effort" : effortLabel(e) }))]}
        />
        <Select
          size="md"
          aria-label="Trier"
          className="min-w-[9rem] max-md:min-h-11 max-md:min-w-0"
          value={sort}
          onChange={(v) => setSort(v as SortKey)}
          options={[
            { value: "aaIndex", label: "Par score" },
            { value: "cost", label: "Par coût" },
            { value: "speed", label: "Par vitesse" },
            { value: "price", label: "Par tarif" },
          ]}
        />
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Rechercher…"
          aria-label="Filtrer les modèles"
          className="ml-auto h-10 min-w-[9rem] flex-1 rounded-xl border border-line bg-raised px-3 text-sm text-ink outline-none placeholder:text-muted focus:border-muted/50 max-md:col-span-2 max-md:ml-0 max-md:h-11 max-md:text-base md:max-w-[14rem]"
        />
      </div>

      <div className="@container overflow-hidden rounded-xl border border-line bg-bg/40">
        {rows.length === 0 && <p className="px-4 py-8 text-center text-sm text-muted">Aucun modèle pour ces filtres.</p>}
        {/* Trop étroit pour sept colonnes : une ligne par modèle, sur deux étages, sans défilement de côté. */}
        <ul className="divide-y divide-line/60 @min-[760px]:hidden">
          {rows.map((r) => (
            <li key={r.id} className="px-3.5 py-3">
              <div className="flex items-center gap-2 text-sm">
                <span className="h-3.5 w-1 shrink-0 rounded-full" style={{ background: couleur(r.provider) }} aria-hidden />
                <span className="min-w-0 truncate font-medium text-ink">{r.model}</span>
                {r.effort !== null && <span className="shrink-0 rounded border border-line bg-surface px-1.5 py-0.5 text-xs text-ink/85">{effortLabel(r.effort)}</span>}
                <span className="ml-auto shrink-0 font-medium text-ink tabular-nums">
                  <span className="sr-only">Score </span>
                  {fmtScore(r.aaIndex)}
                </span>
              </div>
              <div className="mt-1 flex flex-wrap justify-between gap-x-3 pl-3 text-xs text-muted tabular-nums">
                <span>{fmtUsd(r.costPerTaskUsd)} la tâche</span>
                <span>{fmtSpeed(r.speedTps)}</span>
                <span title="Tarif du million de tokens, entrée / sortie">{fmtPrice(r.priceInPerM, r.priceOutPerM)}</span>
              </div>
            </li>
          ))}
        </ul>
        {rows.length > 0 && (
        <table className="hidden w-full border-collapse text-left text-xs @min-[760px]:table">
          <thead>
            <tr className="border-b border-line bg-surface/80 text-[11px] text-muted">
              <th className="w-10 px-3.5 py-2.5 text-center font-medium">#</th>
              <th className="px-3.5 py-2.5 font-medium">Modèle</th>
              <th className="px-3.5 py-2.5 font-medium">Effort</th>
              <th className="px-3.5 py-2.5 font-medium">Intelligence Index</th>
              <th className="px-3.5 py-2.5 text-right font-medium">Coût / tâche</th>
              <th className="px-3.5 py-2.5 text-right font-medium">Vitesse</th>
              <th className="px-3.5 py-2.5 text-right font-medium">Tarif entrée / sortie (1M)</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line/60">
            {rows.map((r, i) => {
              const color = couleur(r.provider);
              return (
                <tr key={r.id} className="transition-colors hover:bg-hover/60">
                  <td className="px-3.5 py-2.5 text-center text-muted tabular-nums">{i + 1}</td>
                  <td className="px-3.5 py-2.5">
                    <div className="flex items-center gap-2">
                      <span className="h-3.5 w-1 shrink-0 rounded-full" style={{ background: color }} aria-hidden />
                      <span className="font-medium text-ink">{r.model}</span>
                      {r.goId && <span className="font-mono text-[10.5px] text-muted" title="Identifiant à choisir dans HUD">{r.goId}</span>}
                    </div>
                  </td>
                  <td className="px-3.5 py-2.5">
                    <span className="rounded border border-line bg-surface px-2 py-0.5 text-[11px] text-ink/85">{effortLabel(r.effort)}</span>
                  </td>
                  <td className="px-3.5 py-2.5">
                    <div className="flex items-center gap-3">
                      <span className="w-7 text-right font-medium text-ink tabular-nums">{fmtScore(r.aaIndex)}</span>
                      <div className="h-1.5 w-40 overflow-hidden rounded-full bg-surface">
                        <div className="h-full rounded-full" style={{ width: `${Math.round(((r.aaIndex ?? 0) / top) * 100)}%`, background: color }} />
                      </div>
                    </div>
                  </td>
                  <td className="px-3.5 py-2.5 text-right text-ink/85 tabular-nums">{fmtUsd(r.costPerTaskUsd)}</td>
                  <td className="px-3.5 py-2.5 text-right text-ink/85 tabular-nums">{fmtSpeed(r.speedTps)}</td>
                  <td className="px-3.5 py-2.5 text-right text-muted tabular-nums">{fmtPrice(r.priceInPerM, r.priceOutPerM)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
        )}
      </div>
    </div>
  );
}

/** La page « Modèles » du mode Atelier (l'ancienne feuille « Benchmark Modèles »). */
const VUES: readonly [View, string][] = [
  ["carte", "Carte"],
  ["ranking", "Classement"],
];

export function Modeles() {
  const { loadBenchmarks, refreshBenchmarks } = usePick("loadBenchmarks", "refreshBenchmarks");
  const [data, setData] = useState<BenchmarksPayload | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [view, setView] = useState<View>("carte");
  const [axe, setAxe] = useState<AxeCarte>("cost");
  // Les modèles choisis : ils tracent leur courbe sur la carte et filtrent le classement.
  const [choisis, setChoisis] = useState<string[]>([]);
  const basculer = (m: string) => setChoisis((l) => (l.includes(m) ? l.filter((x) => x !== m) : [...l, m]));
  const load = async () => {
    setError(null);
    const r = await loadBenchmarks();
    if (r.ok) setData(r.data);
    else setError(r.error);
  };
  useEffect(() => {
    void load();
  }, [loadBenchmarks]);

  const refresh = async () => {
    setBusy(true);
    setError(null);
    const r = await refreshBenchmarks();
    if (r.ok) setData(r.data);
    else setError(r.error);
    setBusy(false);
  };
  const entries = data?.entries ?? [];
  const sansCle = data !== null && !data.keyConfigured;
  const sansChiffres = data?.goSansChiffres ?? [];

  return (
    <div>
      <Tete
        titre={PAGES.modeles.titre}
        phrase={PAGES.modeles.phrase}
        geste={
          data?.keyConfigured && (
            <button type="button" onClick={() => void refresh()} disabled={busy} className={DISCRET}>
              {busy ? "Actualisation…" : "Actualiser"}
            </button>
          )
        }
      />
      {/* Un relevé d'avant reste lisible sans la clé : elle ne manque que pour le refaire. */}
      {sansCle && <CarteCle onSaved={setData} />}
      {error && (
        <div role="alert" className="mt-[22px] flex items-center justify-between gap-3 text-sm text-bad">
          <span className="min-w-0 flex-1">{error}</span>
          <button type="button" onClick={() => void (data ? refresh() : load())} className={DISCRET + " text-ink"}>
            Réessayer
          </button>
        </div>
      )}
      {!data && !error && <p className="py-8 text-sm text-muted">Lecture des notes…</p>}
      {data?.note && !sansCle && <p className="mt-[22px] text-[13px] text-muted">{data.note}</p>}
      {entries.length > 0 && (
        <div className="space-y-3">
          <Meilleurs entries={entries} choisir={(m) => setChoisis((l) => (l.includes(m) ? l : [...l, m]))} />
          <div className="atv-barre">
            <span className="atv-seg" role="group" aria-label="Vue">
              {VUES.map(([id, lbl]) => (
                <button key={id} type="button" aria-pressed={view === id} onClick={() => setView(id)}>
                  {lbl}
                </button>
              ))}
            </span>
            {view === "carte" && (
              <span className="atv-seg" role="group" aria-label="Comparer selon">
                {(Object.keys(AXES) as AxeCarte[]).map((k) => (
                  <button key={k} type="button" aria-pressed={axe === k} onClick={() => setAxe(k)}>
                    {AXES[k].label}
                  </button>
                ))}
              </span>
            )}
          </div>
          {view === "carte" ? <Carte entries={entries} axe={axe} choisis={choisis} basculer={basculer} /> : <Ranking entries={entries} models={choisis} setModels={setChoisis} />}
          {data?.updatedAt && (
            <p className="text-[13px] text-muted" title={data.indexVersion ?? undefined}>
              {entries.length} modèles et efforts, relevés le {new Date(data.updatedAt).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" })}
            </p>
          )}
          {sansChiffres.length > 0 && (
            <p className="text-[13px] text-muted">
              Servis par OpenCode Go, sans notes{"\u00a0"}: <span className="font-mono text-[11px]">{sansChiffres.map((id) => id.replace(/^opencode-go\//, "")).join(", ")}</span>
            </p>
          )}
          <p className="text-[13px] text-muted">
            Notes du site{" "}
            <a href="https://artificialanalysis.ai" target="_blank" rel="noopener noreferrer" className="text-ink/85 underline underline-offset-2">
              Artificial Analysis
            </a>
            .
          </p>
        </div>
      )}
    </div>
  );
}
