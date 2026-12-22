// Benchmark des modèles Claude et Gemini, tous niveaux d'effort, d'après Artificial Analysis.
// Deux vues : le classement (une ligne par modèle et effort) et le comparateur (on choisit des
// modèles, chacun trace sa courbe d'effort). Rien que des chiffres sourcés : pas de commentaire.
import { useEffect, useMemo, useState } from "react";
import { useStore, type BenchmarkEntry, type BenchmarksPayload } from "../lib/store.ts";

type ProviderFilter = "all" | "claude" | "antigravity";
type SortKey = "aaIndex" | "cost" | "speed" | "price";
type AxisKey = "cost" | "speed" | "price";
type View = "ranking" | "compare";

const EFFORT_ORDER = ["none", "minimal", "low", "medium", "high", "xhigh", "max"];
const effortRank = (e: string | null) => {
  const i = EFFORT_ORDER.indexOf(e ?? "none");
  return i < 0 ? EFFORT_ORDER.length : i;
};
const effortLabel = (e: string | null) => (e === null ? "—" : e === "xhigh" ? "XHigh" : e.charAt(0).toUpperCase() + e.slice(1));

const CLAUDE = "var(--accent)";
const GEMINI = "#3b82f6";
const SERIES = ["#FF9B17", "#3b82f6", "#22c55e", "#e879f9", "#f43f5e", "#14b8a6", "#eab308", "#a78bfa"];

const fr = (v: number, d: number) => v.toFixed(d).replace(".", ",");
const fmtUsd = (v: number | null) => (v === null ? "—" : `${fr(v, 2)} $`);
const fmtSpeed = (v: number | null) => (v === null ? "—" : `${Math.round(v)} tok/s`);
const fmtPrice = (a: number | null, b: number | null) => (a === null || b === null ? "—" : `${fr(a, 2)} $ / ${fr(b, 2)} $`);

const AXES: Record<AxisKey, { label: string; get: (e: BenchmarkEntry) => number | null; fmt: (v: number) => string; log: boolean }> = {
  cost: { label: "Coût par tâche ($)", get: (e) => e.costPerTaskUsd, fmt: (v) => fr(v, v < 1 ? 2 : 1), log: true },
  speed: { label: "Vitesse de sortie (tok/s)", get: (e) => e.speedTps, fmt: (v) => String(Math.round(v)), log: false },
  price: { label: "Tarif de sortie ($ / 1M jetons)", get: (e) => e.priceOutPerM, fmt: (v) => fr(v, v < 1 ? 2 : 0), log: true },
};

function Chip({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-1 text-[11px] transition-colors ${
        on ? "border-transparent bg-sel text-accent-text" : "border-line/70 bg-raised text-muted hover:text-ink"
      }`}
    >
      {children}
    </button>
  );
}

function KeyForm({ onSaved }: { onSaved: (d: BenchmarksPayload) => void }) {
  const { saveBenchmarkKey } = useStore();
  const [key, setKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <form
      className="flex flex-wrap items-center gap-2 rounded-xl border border-line/70 bg-bg/50 p-3 text-xs"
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
      <span className="text-muted">Clé API Artificial Analysis</span>
      <input
        type="password"
        value={key}
        onChange={(e) => setKey(e.target.value)}
        autoComplete="off"
        spellCheck={false}
        aria-label="Clé API Artificial Analysis"
        className="min-w-[14rem] flex-1 rounded-lg border border-line bg-bg px-2.5 py-1.5 text-xs text-ink outline-none focus:border-muted/50"
      />
      <button type="submit" disabled={busy || !key.trim()} className="hud-btn-neon rounded-lg px-3 py-1.5 font-medium disabled:opacity-50">
        {busy ? "Vérification…" : "Enregistrer"}
      </button>
      <a href="https://artificialanalysis.ai/data-api" target="_blank" rel="noopener noreferrer" className="text-accent-text underline underline-offset-2">
        Obtenir une clé gratuite
      </a>
      {error && <span className="w-full text-bad">{error}</span>}
    </form>
  );
}

function Ranking({ entries }: { entries: BenchmarkEntry[] }) {
  const [provider, setProvider] = useState<ProviderFilter>("all");
  const [models, setModels] = useState<string[]>([]);
  const [efforts, setEfforts] = useState<string[]>([]);
  const [sort, setSort] = useState<SortKey>("aaIndex");
  const [query, setQuery] = useState("");

  const allEfforts = useMemo(() => [...new Set(entries.map((e) => e.effort ?? "none"))].sort((a, b) => effortRank(a) - effortRank(b)), [entries]);
  const allModels = useMemo(() => {
    const seen = new Map<string, BenchmarkEntry["provider"]>();
    for (const e of entries) if (provider === "all" || e.provider === provider) seen.set(e.model, e.provider);
    return [...seen.entries()];
  }, [entries, provider]);
  const toggle = (list: string[], set: (v: string[]) => void, v: string) => set(list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = entries.filter(
      (e) =>
        (provider === "all" || e.provider === provider) &&
        (models.length === 0 || models.includes(e.model)) &&
        (efforts.length === 0 || efforts.includes(e.effort ?? "none")) &&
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
  }, [entries, provider, models, efforts, sort, query]);
  const top = Math.max(1, ...entries.map((e) => e.aaIndex ?? 0));

  return (
    <div className="space-y-3">
      <div className="space-y-2.5 rounded-xl border border-line/70 bg-bg/50 p-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex rounded-lg border border-line bg-surface p-0.5 text-xs">
            {(
              [
                ["all", "Tous"],
                ["claude", "Claude"],
                ["antigravity", "Gemini"],
              ] as const
            ).map(([id, lbl]) => (
              <button
                key={id}
                type="button"
                onClick={() => (setProvider(id), setModels([]))}
                className={`rounded-md px-2.5 py-1 transition-colors ${provider === id ? "bg-accent/15 text-accent-text" : "text-muted hover:text-ink"}`}
              >
                {lbl}
              </button>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-1 text-xs">
            <span className="text-muted">Effort</span>
            <Chip on={efforts.length === 0} onClick={() => setEfforts([])}>
              Tous
            </Chip>
            {allEfforts.map((ef) => (
              <Chip key={ef} on={efforts.includes(ef)} onClick={() => toggle(efforts, setEfforts, ef)}>
                {effortLabel(ef === "none" ? null : ef)}
              </Chip>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-1 text-xs">
            <span className="text-muted">Tri</span>
            {(
              [
                ["aaIndex", "Score"],
                ["cost", "Coût / tâche"],
                ["speed", "Vitesse"],
                ["price", "Tarif"],
              ] as const
            ).map(([id, lbl]) => (
              <Chip key={id} on={sort === id} onClick={() => setSort(id)}>
                {lbl}
              </Chip>
            ))}
          </div>
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Rechercher…"
            aria-label="Filtrer les modèles"
            className="ml-auto min-w-[9rem] rounded-lg border border-line bg-bg px-2.5 py-1 text-xs text-ink outline-none placeholder:text-muted focus:border-muted/50"
          />
        </div>
        <div className="flex flex-wrap items-center gap-1.5 border-t border-line/50 pt-2 text-xs">
          <span className="text-muted">Modèles</span>
          <Chip on={models.length === 0} onClick={() => setModels([])}>
            Tous
          </Chip>
          {allModels.map(([m, p]) => (
            <Chip key={m} on={models.includes(m)} onClick={() => toggle(models, setModels, m)}>
              <span className="h-1.5 w-1.5 rounded-full" style={{ background: p === "claude" ? CLAUDE : GEMINI }} />
              {m}
            </Chip>
          ))}
        </div>
      </div>

      <div className="overflow-x-auto rounded-xl border border-line bg-bg/40" style={{ colorScheme: "dark" }}>
        <table className="w-full min-w-[760px] border-collapse text-left text-xs">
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
            {rows.length === 0 && (
              <tr>
                <td colSpan={7} className="px-4 py-8 text-center text-muted">
                  Aucun modèle pour ces filtres.
                </td>
              </tr>
            )}
            {rows.map((r, i) => {
              const color = r.provider === "claude" ? CLAUDE : GEMINI;
              return (
                <tr key={r.id} className="transition-colors hover:bg-hover/60">
                  <td className="px-3.5 py-2.5 text-center text-muted tabular-nums">{i + 1}</td>
                  <td className="px-3.5 py-2.5">
                    <div className="flex items-center gap-2">
                      <span className="h-3.5 w-1 shrink-0 rounded-full" style={{ background: color }} aria-hidden />
                      <span className="font-medium text-ink">{r.model}</span>
                    </div>
                  </td>
                  <td className="px-3.5 py-2.5">
                    <span className="rounded border border-line bg-surface px-2 py-0.5 text-[11px] text-ink/85">{effortLabel(r.effort)}</span>
                  </td>
                  <td className="px-3.5 py-2.5">
                    <div className="flex items-center gap-3">
                      <span className="w-7 text-right font-medium text-ink tabular-nums">{r.aaIndex === null ? "—" : fr(r.aaIndex, r.aaIndex % 1 ? 1 : 0)}</span>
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
      </div>
    </div>
  );
}

/** Le comparateur : chaque modèle choisi trace sa courbe d'effort, score en hauteur, l'axe choisi en largeur. */
function Compare({ entries }: { entries: BenchmarkEntry[] }) {
  const byModel = useMemo(() => {
    const m = new Map<string, BenchmarkEntry[]>();
    for (const e of entries) m.set(e.model, [...(m.get(e.model) ?? []), e]);
    for (const list of m.values()) list.sort((a, b) => effortRank(a.effort) - effortRank(b.effort));
    return m;
  }, [entries]);
  const modelNames = useMemo(
    () => [...byModel.keys()].sort((a, b) => Math.max(...byModel.get(b)!.map((e) => e.aaIndex ?? 0)) - Math.max(...byModel.get(a)!.map((e) => e.aaIndex ?? 0))),
    [byModel],
  );
  const [picked, setPicked] = useState<string[] | null>(null);
  const chosen = picked ?? modelNames.slice(0, 3);
  const [axis, setAxis] = useState<AxisKey>("cost");
  const ax = AXES[axis];
  const colorOf = (m: string) => SERIES[modelNames.indexOf(m) % SERIES.length]!;

  const series = chosen.map((m) => ({
    model: m,
    color: colorOf(m),
    points: (byModel.get(m) ?? []).filter((e) => e.aaIndex !== null && ax.get(e) !== null && (!ax.log || ax.get(e)! > 0)),
  }));
  const pts = series.flatMap((s) => s.points);
  const W = 760;
  const H = 360;
  const P = { l: 48, r: 24, t: 16, b: 40 };
  const xs = pts.map((e) => ax.get(e)!);
  const ys = pts.map((e) => e.aaIndex!);
  const tx = (v: number) => (ax.log ? Math.log10(v) : v);
  const x0 = xs.length ? Math.min(...xs.map(tx)) : 0;
  const x1 = xs.length ? Math.max(...xs.map(tx)) : 1;
  const xPad = (x1 - x0 || 1) * 0.08;
  const y0 = ys.length ? Math.floor(Math.min(...ys) / 5) * 5 - 5 : 0;
  const y1 = ys.length ? Math.ceil(Math.max(...ys) / 5) * 5 + 5 : 100;
  const px = (v: number) => P.l + ((tx(v) - (x0 - xPad)) / (x1 - x0 + 2 * xPad)) * (W - P.l - P.r);
  const py = (v: number) => H - P.b - ((v - y0) / (y1 - y0 || 1)) * (H - P.t - P.b);
  const yTicks = Array.from({ length: Math.floor((y1 - y0) / 5) + 1 }, (_, i) => y0 + i * 5).filter((_, i, a) => a.length <= 8 || i % 2 === 0);
  const xTicks = Array.from({ length: 5 }, (_, i) => {
    const t = x0 - xPad + ((x1 - x0 + 2 * xPad) * i) / 4;
    return ax.log ? 10 ** t : t;
  });
  const efforts = [...new Set(chosen.flatMap((m) => (byModel.get(m) ?? []).map((e) => e.effort ?? "none")))].sort((a, b) => effortRank(a) - effortRank(b));

  return (
    <div className="space-y-3">
      <div className="space-y-2.5 rounded-xl border border-line/70 bg-bg/50 p-3">
        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          <span className="text-muted">Modèles</span>
          {modelNames.map((m) => {
            const on = chosen.includes(m);
            return (
              <Chip key={m} on={on} onClick={() => setPicked(on ? chosen.filter((x) => x !== m) : [...chosen, m])}>
                <span className="h-1.5 w-1.5 rounded-full" style={{ background: colorOf(m) }} />
                {m}
              </Chip>
            );
          })}
        </div>
        <div className="flex flex-wrap items-center gap-1 border-t border-line/50 pt-2 text-xs">
          <span className="text-muted">Comparer selon</span>
          {(Object.keys(AXES) as AxisKey[]).map((k) => (
            <Chip key={k} on={axis === k} onClick={() => setAxis(k)}>
              {AXES[k].label}
            </Chip>
          ))}
        </div>
      </div>

      <div className="rounded-xl border border-line bg-bg/40 p-3">
        {pts.length === 0 ? (
          <p className="px-2 py-10 text-center text-xs text-muted">Choisis au moins un modèle qui a cette mesure.</p>
        ) : (
          <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-label={`Intelligence Index selon ${ax.label}`}>
            {yTicks.map((v) => (
              <g key={`y${v}`}>
                <line x1={P.l} x2={W - P.r} y1={py(v)} y2={py(v)} stroke="var(--line)" strokeOpacity={0.6} />
                <text x={P.l - 8} y={py(v) + 3} textAnchor="end" className="fill-[var(--muted)] text-[10px] tabular-nums">
                  {v}
                </text>
              </g>
            ))}
            {xTicks.map((v, i) => (
              <text key={`x${i}`} x={px(v)} y={H - P.b + 16} textAnchor="middle" className="fill-[var(--muted)] text-[10px] tabular-nums">
                {ax.fmt(v)}
              </text>
            ))}
            <text x={(P.l + W - P.r) / 2} y={H - 6} textAnchor="middle" className="fill-[var(--muted)] text-[10px]">
              {ax.label}
              {ax.log ? " · échelle log" : ""}
            </text>
            <text x={12} y={(P.t + H - P.b) / 2} transform={`rotate(-90 12 ${(P.t + H - P.b) / 2})`} textAnchor="middle" className="fill-[var(--muted)] text-[10px]">
              Intelligence Index
            </text>
            {series.map((s) => (
              <g key={s.model}>
                <polyline
                  points={s.points.map((e) => `${px(ax.get(e)!)},${py(e.aaIndex!)}`).join(" ")}
                  fill="none"
                  stroke={s.color}
                  strokeWidth={1.5}
                  strokeOpacity={0.85}
                />
                {s.points.map((e) => (
                  <g key={e.id}>
                    <circle cx={px(ax.get(e)!)} cy={py(e.aaIndex!)} r={3.5} fill={s.color}>
                      <title>{`${e.model} · ${effortLabel(e.effort)} · ${e.aaIndex} · ${ax.fmt(ax.get(e)!)}`}</title>
                    </circle>
                    <text x={px(ax.get(e)!) + 6} y={py(e.aaIndex!) - 6} className="fill-[var(--muted)] text-[9px]">
                      {effortLabel(e.effort)}
                    </text>
                  </g>
                ))}
              </g>
            ))}
          </svg>
        )}
      </div>

      {chosen.length > 0 && (
        <div className="overflow-x-auto rounded-xl border border-line bg-bg/40" style={{ colorScheme: "dark" }}>
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-line bg-surface/80 text-[11px] text-muted">
                <th className="px-3.5 py-2.5 font-medium">Modèle</th>
                {efforts.map((ef) => (
                  <th key={ef} className="px-3.5 py-2.5 text-right font-medium">
                    {effortLabel(ef === "none" ? null : ef)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-line/60">
              {chosen.map((m) => (
                <tr key={m}>
                  <td className="px-3.5 py-2.5">
                    <span className="inline-flex items-center gap-2 font-medium text-ink">
                      <span className="h-2 w-2 rounded-full" style={{ background: colorOf(m) }} />
                      {m}
                    </span>
                  </td>
                  {efforts.map((ef) => {
                    const e = byModel.get(m)?.find((x) => (x.effort ?? "none") === ef);
                    const v = e ? ax.get(e) : null;
                    return (
                      <td key={ef} className="px-3.5 py-2.5 text-right tabular-nums">
                        {e?.aaIndex == null ? (
                          <span className="text-muted">—</span>
                        ) : (
                          <>
                            <span className="font-medium text-ink">{e.aaIndex}</span>
                            <span className="ml-1.5 text-muted">{v === null ? "" : ax.fmt(v)}</span>
                          </>
                        )}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

export function BenchmarksSheet() {
  const { loadBenchmarks, refreshBenchmarks, set } = useStore();
  const [data, setData] = useState<BenchmarksPayload | null>(null);
  const [busy, setBusy] = useState(false);
  const [view, setView] = useState<View>("ranking");
  const close = () => set({ sheet: null });

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  useEffect(() => {
    void loadBenchmarks().then((r) => r && setData(r));
  }, [loadBenchmarks]);

  const refresh = async () => {
    setBusy(true);
    const r = await refreshBenchmarks();
    if (r) setData(r);
    setBusy(false);
  };
  const entries = data?.entries ?? [];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-3 backdrop-blur-[2px] md:p-6" onMouseDown={close}>
      <div
        role="dialog"
        aria-label="Benchmark des modèles"
        style={{ colorScheme: "dark" }}
        className="flex h-[90vh] w-[min(94vw,1360px)] flex-col overflow-hidden rounded-2xl border border-line bg-raised shadow-2xl"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <header className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-line px-5 py-3.5">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2.5">
              <h2 className="text-base font-semibold tracking-tight text-ink">Benchmark des modèles</h2>
              <div className="flex rounded-lg border border-line bg-surface p-0.5 text-xs">
                {(
                  [
                    ["ranking", "Classement"],
                    ["compare", "Comparateur"],
                  ] as const
                ).map(([id, lbl]) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setView(id)}
                    className={`rounded-md px-2.5 py-1 transition-colors ${view === id ? "bg-accent/15 text-accent-text" : "text-muted hover:text-ink"}`}
                  >
                    {lbl}
                  </button>
                ))}
              </div>
            </div>
            <div className="mt-0.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted">
              {data?.indexVersion && <span>{data.indexVersion}</span>}
              {data?.updatedAt && <span>Relevé du {new Date(data.updatedAt).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" })}</span>}
              <span className="tabular-nums">{entries.length} entrées</span>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={() => void refresh()}
              disabled={busy || !data?.keyConfigured}
              className="hud-btn-neon inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium disabled:opacity-50"
            >
              <svg width="13" height="13" viewBox="0 0 16 16" aria-hidden className={busy ? "animate-spin" : ""}>
                <path d="M13 8a5 5 0 1 1-1.5-3.55M13 2.5v3h-3" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
              {busy ? "Actualisation…" : "Actualiser"}
            </button>
            <button type="button" onClick={close} aria-label="Fermer" className="grid h-8 w-8 place-items-center rounded-lg text-muted hover:bg-hover hover:text-ink">
              <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden>
                <path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
              </svg>
            </button>
          </div>
        </header>

        <div className="min-h-0 flex-1 space-y-3 overflow-y-scroll px-5 py-4 [scrollbar-gutter:stable]">
          {data?.note && <p className="rounded-xl border border-line/70 bg-bg/60 px-3.5 py-2 text-xs text-muted">{data.note}</p>}
          {data && !data.keyConfigured && <KeyForm onSaved={setData} />}
          {!data && <p className="px-2 py-10 text-center text-xs text-muted">Chargement…</p>}
          {entries.length > 0 && (view === "ranking" ? <Ranking entries={entries} /> : <Compare entries={entries} />)}
        </div>

        <footer className="shrink-0 border-t border-line px-5 py-2 text-[11px] text-muted">
          Données :{" "}
          <a href="https://artificialanalysis.ai" target="_blank" rel="noopener noreferrer" className="text-ink/85 underline underline-offset-2">
            Artificial Analysis
          </a>
        </footer>
      </div>
    </div>
  );
}
