// Analyse détaillée de la fenêtre de contexte (inspirée de l'app Claude) :
// barre par catégorie, répartition en tokens et %, listes dépliables
// (Outils MCP, Fichiers mémoire, Skills…) et bouton « Compacter la session ».
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { departAuDessus } from "../lib/place-menu.ts";
import { usePick, useStore } from "../lib/store.ts";
import { couleurContexte, vueContexte, type Jauge, type VueContexte } from "../lib/contexte.ts";
import { Garde } from "./ALaDemande.tsx";
import { couper } from "../lib/modeles.ts";
import type { AgentProfileEntry, ContextCategory, ContextPolicyState, SessionSummary } from "../../../../packages/protocol/src/index.ts";

function findAgentPolicy(cp: ContextPolicyState | null, cwd: string): AgentProfileEntry | null {
  if (!cp || !cwd) return null;
  const norm = cwd.replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase();
  return cp.agents.find((a) => a.key.toLowerCase() === norm || a.path.replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase() === norm) ?? null;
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

/** Les messages, seuls à grandir, portent la couleur du contexte ; ce qui pèse d'avance reste en gris, du plus clair au plus éteint. */
const GRIS: Record<string, number> = { system_prompt: 62, system_tools: 50, memory_files: 40, skills: 31, mcp_tools: 24, mcp_instructions: 19, custom_agents: 45, autocompact_buffer: 11 };
const gris = (part: number) => `color-mix(in srgb, var(--ink) ${part}%, var(--raised))`;
const teinte = (c: ContextCategory, pct: number): string => (c.id === "messages" ? couleurContexte(pct) : gris(GRIS[c.id] ?? (c.role === "free" ? 6 : c.role === "used" ? 35 : 11)));

function BarreContexte({ vue }: { vue: VueContexte }) {
  const pct = vue.pct ?? 0;
  const parts = vue.categories.filter((c) => (c.role === "used" || c.role === "buffer") && c.tokens > 0);
  // La marge gardée pour résumer est au bout de la fenêtre, pas à la suite de ce qui est pris.
  const prises = parts.filter((c) => c.role === "used");
  const marge = parts.find((c) => c.role === "buffer");
  const large = (n: number) => `${Math.max(0.6, (n / vue.size) * 100)}%`;
  return (
    <div className="flex h-1.5 w-full overflow-hidden rounded-full" style={{ background: gris(6) }} role="progressbar" aria-label="Occupation du contexte" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}>
      {prises.length ? prises.map((c) => <div key={c.id} style={{ width: large(c.tokens), background: teinte(c, pct) }} title={`${c.label} : ${formatTokens(c.tokens)}`} />) : pct > 0 && <div className="rounded-full" style={{ width: `${Math.max(pct, 2)}%`, background: couleurContexte(pct) }} />}
      {marge && <div className="ml-auto" style={{ width: large(marge.tokens), background: teinte(marge, pct) }} title={`${marge.label} : ${formatTokens(marge.tokens)}`} />}
    </div>
  );
}

/** Le relevé gardé pour cette session ; celui d'un autre moteur, après une bascule, ne vaut plus. */
const useReleve = (id: string, provider: SessionSummary["provider"]) => useStore((s) => (s.releves[id]?.provider === provider ? s.releves[id]! : null));

type Details = Parameters<typeof Analyse>[0];
/** Contenu détaillé de l'analyse de contexte, partagé entre le popover et le panneau droit : sa panne reste chez lui. */
export function ContextDetails(p: Details) {
  return (
    <Garde dit="Le détail du contexte n'a pas pu s'afficher.">
      <Analyse {...p} />
    </Garde>
  );
}

function Analyse({
  session,
  liveUsage,
  running,
  compactEnFile,
  onCompactDone,
  titre = true,
}: {
  session: SessionSummary;
  liveUsage: Jauge | null;
  running: boolean;
  /** Une compaction attend déjà en tête de file. */
  compactEnFile: boolean;
  onCompactDone?: () => void;
  /** Faux : l'endroit qui l'accueille porte déjà le mot « Contexte ». */
  titre?: boolean;
}) {
  const { loadContext, compactSession, viderConversation, contextPolicy, set } = usePick("loadContext", "compactSession", "viderConversation", "contextPolicy", "set");
  const [vidage, setVidage] = useState(false);
  const data = useReleve(session.id, session.provider);
  const [erreur, setErreur] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [compacting, setCompacting] = useState(false);
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const agentPol = findAgentPolicy(contextPolicy, session.cwd);

  const refresh = async (fresh = false) => {
    setLoading(true);
    setErreur(await loadContext(session.id, fresh));
    setLoading(false);
  };

  useEffect(() => {
    void refresh(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
    // Une jauge revenue à zéro (conversation vidée, d'ici ou d'ailleurs) périme le détail affiché.
  }, [session.id, session.provider, liveUsage?.used === 0]);

  const cap = agentPol?.maxContextTokens ?? null;
  const vue = vueContexte(data, liveUsage, cap);
  const { used, size, pct } = vue;
  const usedCats = vue.categories.filter((c) => c.role === "used");
  const metaCats = vue.categories.filter((c) => c.role !== "used");
  const canCompact = Boolean((data?.canCompact ?? true) && !compactEnFile && !session.archived && !compacting);

  const doCompact = async () => {
    setCompacting(true);
    const err = await compactSession(session.id);
    setCompacting(false);
    if (err) set({ notice: err });
    else onCompactDone?.();
  };

  const doVider = async () => {
    setVidage(true);
    const err = await viderConversation(session.id);
    setVidage(false);
    if (err) set({ notice: err });
    else onCompactDone?.();
  };

  return (
    <div className="space-y-2.5 text-sm">
      <div className="flex items-center justify-between gap-2">
        {titre && <span className="font-medium text-ink">Contexte</span>}
        <div className={`flex items-center gap-1.5 ${titre ? "" : "min-w-0 flex-1 justify-between"}`}>
          {data?.model && <span className="max-w-[9rem] truncate text-2xs text-muted">{couper(session.models.find((m) => m.id === data.model)?.name ?? data.model).nom}</span>}
          <button
            type="button"
            disabled={loading}
            onClick={() => void refresh(true)}
            title="Actualiser l'analyse du contexte"
            aria-label="Actualiser l'analyse du contexte"
            className="grid h-6 w-6 place-items-center rounded-md text-muted hover:bg-hover hover:text-ink disabled:opacity-40 pointer-coarse:h-11 pointer-coarse:w-11"
          >
            <svg width="13" height="13" viewBox="0 0 16 16" aria-hidden className={loading ? "animate-spin" : ""}>
              <path d="M13 8a5 5 0 1 1-1.5-3.55M13 2.5v3h-3" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </button>
        </div>
      </div>

      <div>
        <div className="mb-1.5 flex items-baseline justify-between gap-2">
          <span className="text-xs font-medium text-ink tabular-nums">{pct !== null ? `${pct} % utilisé` : loading ? "Analyse en cours…" : "Pas encore mesuré"}</span>
          {size > 0 && (
            <span className="text-xs text-muted tabular-nums">
              {formatTokens(used)} / {formatTokens(size)}
            </span>
          )}
        </div>
        <BarreContexte vue={vue} />
        {agentPol && (
          <div className="mt-1.5 flex items-center justify-between gap-2 text-2xs text-muted">
            <span>
              Profil {agentPol.profileClass === "conseiller" ? "Conseiller" : agentPol.profileClass === "executant" ? "Exécutant" : "Autre"}
              
            </span>
            <span>{!agentPol.autoCompact ? "Compact manuel" : vue.resumeA !== null ? `Résumé automatique vers ${formatTokens(vue.resumeA)}` : "Résumé automatique"}</span>
          </div>
        )}
      </div>

      {erreur && (
        <p role="alert" className="text-xs leading-snug text-bad">
          {erreur}
        </p>
      )}

      {loading && !data && <p className="py-2 text-xs text-muted">Lecture détaillée du contexte…</p>}

      {usedCats.length > 0 && (
        <div className="space-y-1 pt-0.5">
          {usedCats.map((c) => (
            <div key={c.id} className="flex items-center gap-2 text-xs">
              <span className="h-2.5 w-2.5 shrink-0 rounded-[3px]" style={{ background: teinte(c, pct ?? 0) }} aria-hidden />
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
              <span className="h-2.5 w-2.5 shrink-0 rounded-[3px]" style={{ background: teinte(c, pct ?? 0) }} aria-hidden />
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
                  className="flex min-h-6 w-full items-center gap-2 rounded-md px-1 py-1 text-left text-xs text-muted hover:bg-hover hover:text-ink pointer-coarse:min-h-11"
                >
                  <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden className={`shrink-0 transition-transform ${open ? "rotate-90" : ""}`}>
                    <path d="M3.5 2 6.5 5 3.5 8" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
                  </svg>
                  <span className="min-w-0 flex-1 truncate">{g.label}</span>
                  <span className="shrink-0 tabular-nums">{g.count}</span>
                </button>
                {open && (
                  <ul className="mb-1 max-h-36 space-y-0.5 overflow-x-hidden overflow-y-auto pl-5 pr-1 text-2xs">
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

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-2.5">
        <span className="text-xs text-muted">
          {vue.avantResume !== null
            ? `${formatTokens(vue.avantResume)} avant le résumé`
            : session.provider === "antigravity"
              ? "Compaction via /compact"
              : ""}
        </span>
        <div className="ml-auto flex flex-wrap justify-end gap-1.5">
          <button
            type="button"
            data-aide="vider-conversation"
            disabled={vidage || session.archived}
            onClick={() => void doVider()}
            className="shrink-0 rounded-lg border border-line bg-surface px-3 py-1.5 text-xs font-medium text-ink hover:bg-hover disabled:opacity-40 pointer-coarse:min-h-11"
          >
            {vidage ? "Vidage…" : "Vider la conversation"}
          </button>
          <button
            type="button"
            disabled={!canCompact}
            onClick={() => void doCompact()}
            className="shrink-0 rounded-lg border border-line bg-surface px-3 py-1.5 text-xs font-medium text-ink hover:bg-hover disabled:opacity-40 pointer-coarse:min-h-11"
          >
            {compactEnFile ? "Compaction en attente" : compacting ? "Compaction…" : running ? "Compacter dès la fin du tour" : "Compacter la session"}
          </button>
        </div>
        <p className="w-full text-2xs leading-snug text-muted">Vider : l'agent repart de zéro. L'ancienne conversation reste dans ce fil.</p>
      </div>
    </div>
  );
}

/** Le contexte de cette session en pour cent, sur le plafond de l'agent quand il en a un : c'est lui qui déclenche le résumé. Un seul calcul pour l'anneau et le panneau. */
export function useContextePct(session: Pick<SessionSummary, "id" | "provider" | "cwd">, usage: Jauge | null): number | null {
  const cp = useStore((s) => s.contextPolicy);
  const releve = useReleve(session.id, session.provider);
  return vueContexte(releve, usage, findAgentPolicy(cp, session.cwd)?.maxContextTokens ?? null).pct;
}

/** Bouton + popover d'analyse du contexte, placé sous la saisie à côté de la jauge du forfait. */
export function ContextPop({ session, liveUsage, running, compactEnFile }: { session: SessionSummary; liveUsage: Jauge | null; running: boolean; compactEnFile: boolean }) {
  const [at, setAt] = useState<{ bottom: number; bord: number; maxHeight: number } | null>(null);
  const btn = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const pct = useContextePct(session, liveUsage);

  const close = (back = false) => {
    setAt(null);
    if (back) btn.current?.focus();
  };

  useLayoutEffect(() => {
    const el = panel.current;
    if (at && el) el.style.left = `${departAuDessus(at.bord, el.offsetWidth, window.innerWidth)}px`;
  });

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
    setAt({ bottom: window.innerHeight - r.top + 6, bord: r.right + 4, maxHeight: Math.min(540, Math.max(220, r.top - 16)) });
  };

  const r = 6.5;
  const c = 2 * Math.PI * r;

  return (
    <>
      <button
        data-aide="jauge-contexte"
        ref={btn}
        type="button"
        onClick={() => (at ? close() : open())}
        title={pct !== null ? `Contexte : ${pct} % utilisé — cliquer pour l'analyse détaillée` : "Analyser le contexte de la session"}
        aria-label={pct !== null ? `Contexte : ${pct} % utilisé` : "Analyser le contexte"}
        aria-haspopup="dialog"
        aria-expanded={Boolean(at)}
        className={`flex min-h-6 items-center justify-center gap-1 rounded-md px-1.5 py-1 pointer-coarse:min-w-11 text-meta text-muted whitespace-nowrap hover:bg-hover hover:text-ink pointer-coarse:min-h-11 ${at ? "bg-hover text-ink" : ""}`}
      >
        <svg width="16" height="16" viewBox="0 0 18 18" aria-hidden className="-rotate-90 shrink-0">
          <circle cx="9" cy="9" r={r} fill="none" stroke="currentColor" strokeOpacity="0.25" strokeWidth="2" className="text-muted" />
          {pct !== null && pct > 0 && <circle cx="9" cy="9" r={r} fill="none" stroke={couleurContexte(pct)} strokeWidth="2" strokeLinecap="round" strokeDasharray={`${(c * Math.min(100, pct)) / 100} ${c}`} />}
        </svg>
        {pct !== null && <span className="tabular-nums group-data-etroit/pied:hidden">{pct} %</span>}
      </button>
      {at && (
        <div
          ref={panel}
          role="dialog"
          aria-label="Analyse du contexte"
          style={{ position: "fixed", bottom: at.bottom, maxHeight: at.maxHeight }}
          className="z-50 w-[23rem] max-w-[calc(100vw-16px)] overflow-x-hidden overflow-y-auto rounded-xl border border-line bg-raised p-3.5 shadow-2xl"
        >
          <ContextDetails session={session} liveUsage={liveUsage} running={running} compactEnFile={compactEnFile} onCompactDone={() => close(false)} />
        </div>
      )}
    </>
  );
}
