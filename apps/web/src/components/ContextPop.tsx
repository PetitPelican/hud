// Analyse détaillée de la fenêtre de contexte (inspirée de l'app Claude) :
// barre segmentée par catégorie, répartition en tokens et %, listes dépliables
// (Outils MCP, Fichiers mémoire, Skills…) et bouton « Compacter la session ».
import { useEffect, useRef, useState } from "react";
import { useStore } from "../lib/store.ts";
import { usagePercent } from "../lib/timeline.ts";
import type { AgentProfileEntry, ContextBreakdown, ContextCategory, ContextPolicyState, SessionSummary } from "../../../../packages/protocol/src/index.ts";

function findAgentPolicy(cp: ContextPolicyState | null, cwd: string): AgentProfileEntry | null {
  if (!cp || !cwd) return null;
  const norm = cwd.replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase();
  return cp.agents.find((a) => a.key.toLowerCase() === norm || a.path.replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase() === norm) ?? null;
}

/** Applique le plafond de contexte HUD (s'il est plus bas que la fenêtre native du modèle). */
function applyEffectiveUsage(liveUsage: { used: number; size: number } | null, cap: number | null): { used: number; size: number } | null {
  if (!liveUsage) return null;
  if (cap === null || cap <= 0) return liveUsage;
  return { used: liveUsage.used, size: Math.min(liveUsage.size, cap) };
}

/** Formate un nombre de tokens de façon compacte en français (« 150,9 k », « 350 k », « 982 »). */
export function formatTokens(n: number): string {
  if (!Number.isFinite(n) || n < 0) return "0";
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(n % 1_000_000 === 0 ? 0 : 1).replace(".", ",")} M`;
  if (n >= 1000) {
    const k = n / 1000;
    const rounded = Math.round(k * 10) / 10;
    return `${(Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1).replace(".", ","))} k`;
  }
  return String(Math.round(n));
}

function formatPct(p: number | null): string {
  if (p === null) return "—";
  const r = Math.round(p * 10) / 10;
  return `${Number.isInteger(r) ? r : r.toFixed(1).replace(".", ",")} %`;
}

const COLOR: Record<string, string> = {
  messages: "#3b82f6",
  system_prompt: "#f97316",
  system_tools: "#10b981",
  memory_files: "#eab308",
  skills: "#9ca3af",
  mcp_tools: "#71717a",
  mcp_instructions: "#a1a1aa",
  custom_agents: "#a855f7",
  used: "#3b82f6",
  autocompact_buffer: "#52525b",
  free_space: "#27272a",
  mcp_tools_deferred: "#52525b",
  system_tools_deferred: "#52525b",
};

const dotColor = (c: ContextCategory): string => COLOR[c.id] ?? (c.role === "free" ? "#27272a" : c.role === "buffer" || c.role === "deferred" ? "#52525b" : "#8b5cf6");

function SegmentedBar({ data, fallbackPct }: { data: ContextBreakdown | null; fallbackPct: number | null }) {
  if (data && data.size > 0 && data.categories.length > 0) {
    const segs = data.categories.filter((c) => c.role !== "deferred" && c.role !== "free" && c.tokens > 0);
    return (
      <div className="flex h-1.5 w-full overflow-hidden rounded-full bg-surface" role="progressbar" aria-label="Occupation du contexte" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(data.percent ?? 0)}>
        {segs.map((c) => {
          const w = Math.max(0.6, (c.tokens / data.size) * 100);
          return <div key={c.id} style={{ width: `${w}%`, background: dotColor(c) }} title={`${c.label} : ${formatTokens(c.tokens)}`} />;
        })}
      </div>
    );
  }
  const pct = data?.percent ?? fallbackPct ?? 0;
  return (
    <div className="h-1.5 w-full overflow-hidden rounded-full bg-surface" role="progressbar" aria-label="Occupation du contexte" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(pct)}>
      <div className={`h-full rounded-full ${pct >= 85 ? "bg-bad" : pct >= 65 ? "bg-accent" : "bg-live"}`} style={{ width: `${Math.max(pct, pct > 0 ? 2 : 0)}%` }} />
    </div>
  );
}

/** Contenu détaillé de l'analyse de contexte, partagé entre le popover et le panneau droit. */
export function ContextDetails({
  session,
  liveUsage,
  running,
  onCompactDone,
}: {
  session: SessionSummary;
  liveUsage: { used: number; size: number } | null;
  running: boolean;
  onCompactDone?: () => void;
}) {
  const { loadContext, compactSession, contextPolicy, set } = useStore();
  const [data, setData] = useState<ContextBreakdown | null>(null);
  const [loading, setLoading] = useState(true);
  const [compacting, setCompacting] = useState(false);
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const agentPol = findAgentPolicy(contextPolicy, session.cwd);
  const effectiveLive = applyEffectiveUsage(liveUsage, agentPol?.maxContextTokens ?? null);

  const refresh = async (fresh = false) => {
    setLoading(true);
    const res = await loadContext(session.id, fresh);
    setData(res);
    setLoading(false);
  };

  useEffect(() => {
    void refresh(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session.id, session.provider]);

  const rawUsed = data && data.size > 0 ? data.used : (effectiveLive?.used ?? 0);
  const rawSize = data && data.size > 0 ? data.size : (effectiveLive?.size ?? 0);
  const cap = agentPol?.maxContextTokens ?? null;
  const size = cap !== null && rawSize > 0 ? Math.min(rawSize, cap) : rawSize;
  const used = rawUsed;
  const pct = size > 0 ? Math.min(100, (used / size) * 100) : (data?.percent ?? usagePercent(effectiveLive));

  const usedCats = data?.categories.filter((c) => c.role === "used") ?? [];
  const metaCats = data?.categories.filter((c) => c.role === "buffer" || c.role === "free" || c.role === "deferred") ?? [];
  const canCompact = Boolean((data?.canCompact ?? true) && !running && !session.archived && !compacting);

  const doCompact = async () => {
    setCompacting(true);
    const err = await compactSession(session.id);
    setCompacting(false);
    if (err) set({ notice: err });
    else onCompactDone?.();
  };

  return (
    <div className="space-y-2.5 text-sm">
      <div className="flex items-center justify-between gap-2">
        <span className="font-medium text-ink">Contexte</span>
        <div className="flex items-center gap-1.5">
          {data?.model && <span className="max-w-[9rem] truncate text-2xs text-muted">{data.model}</span>}
          <button
            type="button"
            disabled={loading}
            onClick={() => void refresh(true)}
            title="Actualiser l'analyse du contexte"
            aria-label="Actualiser l'analyse du contexte"
            className="grid h-6 w-6 place-items-center rounded-md text-muted hover:bg-hover hover:text-ink disabled:opacity-40"
          >
            <svg width="13" height="13" viewBox="0 0 16 16" aria-hidden className={loading ? "animate-spin" : ""}>
              <path d="M13 8a5 5 0 1 1-1.5-3.55M13 2.5v3h-3" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </button>
        </div>
      </div>

      <div>
        <div className="mb-1.5 flex items-baseline justify-between gap-2">
          <span className="text-xs font-medium text-ink tabular-nums">{pct !== null ? `${Math.round(pct)} % utilisé` : loading ? "Analyse en cours…" : "Pas encore mesuré"}</span>
          {size > 0 && (
            <span className="text-xs text-muted tabular-nums">
              {formatTokens(used)} / {formatTokens(size)}
            </span>
          )}
        </div>
        <SegmentedBar data={cap !== null && rawSize > cap ? null : data} fallbackPct={pct} />
        {agentPol && (
          <div className="mt-1.5 flex items-center justify-between gap-2 text-2xs text-muted">
            <span>
              Profil {agentPol.profileClass === "conseiller" ? "Conseiller" : agentPol.profileClass === "executant" ? "Exécutant" : "Autre"}
              {cap !== null ? ` · plafond ${formatTokens(cap)}` : " · fenêtre native"}
            </span>
            <span>{agentPol.autoCompact ? "Auto-compact actif" : "Compact manuel"}</span>
          </div>
        )}
      </div>

      {loading && !data && <p className="py-2 text-xs text-muted">Lecture détaillée du contexte…</p>}

      {usedCats.length > 0 && (
        <div className="space-y-1 pt-0.5">
          {usedCats.map((c) => (
            <div key={c.id} className="flex items-center gap-2 text-xs">
              <span className="h-2.5 w-2.5 shrink-0 rounded-[3px]" style={{ background: dotColor(c) }} aria-hidden />
              <span className="min-w-0 flex-1 truncate text-muted">{c.label}</span>
              <span className="shrink-0 text-ink tabular-nums">{formatTokens(c.tokens)}</span>
              <span className="w-12 shrink-0 text-right text-muted tabular-nums">{formatPct(c.percent)}</span>
            </div>
          ))}
        </div>
      )}

      {metaCats.length > 0 && (
        <div className="space-y-1 border-t border-line pt-2">
          {metaCats.map((c) => (
            <div key={c.id} className="flex items-center gap-2 text-xs">
              <span className="h-2.5 w-2.5 shrink-0 rounded-[3px]" style={{ background: dotColor(c) }} aria-hidden />
              <span className="min-w-0 flex-1 truncate text-muted">{c.label}</span>
              <span className="shrink-0 text-muted tabular-nums">{formatTokens(c.tokens)}</span>
              <span className="w-12 shrink-0 text-right text-muted tabular-nums">{formatPct(c.percent)}</span>
            </div>
          ))}
        </div>
      )}

      {data && data.groups.length > 0 && (
        <div className="space-y-0.5 border-t border-line pt-2">
          {data.groups.map((g) => {
            const open = Boolean(expanded[g.id]);
            return (
              <div key={g.id}>
                <button
                  type="button"
                  aria-expanded={open}
                  onClick={() => setExpanded((e) => ({ ...e, [g.id]: !open }))}
                  className="flex w-full items-center gap-2 rounded-md px-1 py-1 text-left text-xs text-muted hover:bg-hover hover:text-ink"
                >
                  <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden className={`shrink-0 transition-transform ${open ? "rotate-90" : ""}`}>
                    <path d="M3.5 2 6.5 5 3.5 8" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
                  </svg>
                  <span className="min-w-0 flex-1 truncate">{g.label}</span>
                  <span className="shrink-0 tabular-nums">{g.count}</span>
                </button>
                {open && (
                  <ul className="mb-1 max-h-36 space-y-0.5 overflow-y-auto pl-5 pr-1 text-2xs">
                    {g.items.slice(0, 60).map((it, i) => (
                      <li key={it.name + i} className="flex items-baseline gap-2 py-0.5">
                        <span className="min-w-0 flex-1 truncate text-ink" title={it.name}>
                          {it.name}
                        </span>
                        {it.detail && <span className="max-w-[5.5rem] shrink-0 truncate text-muted">{it.detail}</span>}
                        <span className="shrink-0 text-muted tabular-nums">{formatTokens(it.tokens)}</span>
                      </li>
                    ))}
                    {g.items.length > 60 && <li className="py-0.5 text-muted">… et {g.items.length - 60} autres</li>}
                  </ul>
                )}
              </div>
            );
          })}
        </div>
      )}

      {data?.note && <p className="text-xs leading-snug text-muted">{data.note}</p>}

      <div className="flex items-center justify-between gap-2 border-t border-line pt-2.5">
        <span className="min-w-0 truncate text-xs text-muted">
          {data?.tokensBeforeCompact !== null && data?.tokensBeforeCompact !== undefined
            ? `${formatTokens(data.tokensBeforeCompact)} tokens avant compaction`
            : session.provider === "antigravity"
              ? "Compaction via /compact"
              : ""}
        </span>
        <button
          type="button"
          disabled={!canCompact}
          onClick={() => void doCompact()}
          className="shrink-0 rounded-lg border border-line bg-surface px-3 py-1.5 text-xs font-medium text-ink hover:bg-hover disabled:opacity-40"
        >
          {compacting ? "Compaction…" : "Compacter la session"}
        </button>
      </div>
    </div>
  );
}

/** Bouton + popover d'analyse du contexte, placé sous la saisie à côté de la jauge du forfait. */
export function ContextPop({ session, liveUsage, running }: { session: SessionSummary; liveUsage: { used: number; size: number } | null; running: boolean }) {
  const [at, setAt] = useState<{ bottom: number; right: number; maxHeight: number } | null>(null);
  const btn = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const contextPolicy = useStore((s) => s.contextPolicy);
  const agentPol = findAgentPolicy(contextPolicy, session.cwd);
  const effectiveLive = applyEffectiveUsage(liveUsage, agentPol?.maxContextTokens ?? null);
  const pct = usagePercent(effectiveLive);

  const close = (back = false) => {
    setAt(null);
    if (back) btn.current?.focus();
  };

  useEffect(() => {
    if (!at) return;
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (!panel.current?.contains(t) && !btn.current?.contains(t)) close();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        close(true);
      }
    };
    const onResize = () => close();
    window.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey);
    window.addEventListener("resize", onResize);
    return () => {
      window.removeEventListener("mousedown", onDown);
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("resize", onResize);
    };
  }, [at]);

  const open = () => {
    const r = btn.current!.getBoundingClientRect();
    setAt({ bottom: window.innerHeight - r.top + 6, right: Math.max(8, window.innerWidth - r.right - 4), maxHeight: Math.min(540, Math.max(220, r.top - 16)) });
  };

  const r = 6.5;
  const c = 2 * Math.PI * r;
  const tone = pct !== null && pct >= 85 ? "text-bad" : pct !== null && pct >= 65 ? "text-accent" : "text-ok";

  return (
    <>
      <button
        ref={btn}
        type="button"
        onClick={() => (at ? close() : open())}
        title={pct !== null ? `Contexte : ${pct} % utilisé — cliquer pour l'analyse détaillée` : "Analyser le contexte de la session"}
        aria-label={pct !== null ? `Contexte : ${pct} % utilisé` : "Analyser le contexte"}
        aria-haspopup="dialog"
        aria-expanded={Boolean(at)}
        className={`flex items-center gap-1 rounded-md px-1.5 py-1 text-meta text-muted whitespace-nowrap hover:bg-hover hover:text-ink pointer-coarse:min-h-11 ${at ? "bg-hover text-ink" : ""}`}
      >
        <svg width="16" height="16" viewBox="0 0 18 18" aria-hidden className="-rotate-90 shrink-0">
          <circle cx="9" cy="9" r={r} fill="none" stroke="currentColor" strokeOpacity="0.25" strokeWidth="2" className="text-muted" />
          {pct !== null && pct > 0 && <circle cx="9" cy="9" r={r} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeDasharray={`${(c * Math.min(100, pct)) / 100} ${c}`} className={tone} />}
        </svg>
        {pct !== null && <span className="tabular-nums">{pct} %</span>}
      </button>
      {at && (
        <div
          ref={panel}
          role="dialog"
          aria-label="Analyse du contexte"
          style={{ position: "fixed", bottom: at.bottom, right: at.right, maxHeight: at.maxHeight }}
          className="z-50 w-[23rem] max-w-[calc(100vw-16px)] overflow-y-auto rounded-xl border border-line bg-raised p-3.5 shadow-2xl"
        >
          <ContextDetails session={session} liveUsage={liveUsage} running={running} onCompactDone={() => close(false)} />
        </div>
      )}
    </>
  );
}
