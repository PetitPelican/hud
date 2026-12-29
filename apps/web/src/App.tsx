// L'assemblage : barre latérale, conversation, barre de saisie, panneau latéral.
import { useEffect, useMemo, useRef, useState } from "react";
import { BoutonBascule } from "./components/Bascule.tsx";
import { GitPanel, Login, Palette, Sidebar } from "./components/Chrome.tsx";
import { CenterFilePane } from "./components/CenterFilePane.tsx";
import { Composer, PROVIDER } from "./components/Composer.tsx";
import { FilePanel } from "./components/FilePanel.tsx";
import { FilesPanel } from "./components/FilesPanel.tsx";
import { MoreMenu } from "./components/Menu.tsx";
import { AtelierSheet } from "./components/AtelierSheet.tsx";
import { AgentsMemorySheet } from "./components/AgentsMemorySheet.tsx";
import { BenchmarksSheet } from "./components/BenchmarksSheet.tsx";
import { CreateAgentSheet } from "./components/CreateAgentSheet.tsx";
import { ImportSheet, SettingsSheet, UsageGauge, UsageSheet } from "./components/Sheets.tsx";
import { Rail } from "./components/Rail.tsx";
import { TerminalPanel } from "./components/TerminalPanel.tsx";
import { Beside, Thread } from "./components/Thread.tsx";
import { announceBackground, fileName, toMarkdown } from "./lib/comfort.ts";
import { railByDefault, useStore } from "./lib/store.ts";
import { emptyTimeline, subagentsAtWork } from "./lib/timeline.ts";
import type { HarnaisParcours } from "../../../packages/protocol/src/index.ts";
import { etatParcours } from "./lib/parcours.ts";

const EMPTY = emptyTimeline();

export function App() {
  const { rename, archive, pin, step } = useStore();
  const [naming, setNaming] = useState<string | null>(null);
  const { authed, boot, activeId, splitId, sessions, timelines, panel, viewing, openFiles, activeFile, centerLayout, sidebar, theme, compact, notice, set, providers, draftProvider, draftChat, toggleRail, connected, sheet } = useStore();
  const [splitPct, setSplitPct] = useState<number>(() => {
    try {
      const n = Number(localStorage.getItem("hud.splitPct"));
      return Number.isFinite(n) && n >= 20 && n <= 80 ? n : 48;
    } catch {
      return 48;
    }
  });
  const [splitDragging, setSplitDragging] = useState(false);
  const centerRef = useRef<HTMLDivElement | null>(null);
  const [palette, setPalette] = useState(false);
  // Une coupure d'un instant ne se dit pas : le fil se rebranche seul. Au-delà, on le dit.
  const [lost, setLost] = useState(false);
  useEffect(() => {
    if (connected || !authed) return setLost(false);
    const t = setTimeout(() => setLost(true), 2500);
    return () => clearTimeout(t);
  }, [connected, authed]);

  useEffect(() => void boot(), [boot]);
  useEffect(() => {
    if (theme === "auto") document.documentElement.removeAttribute("data-theme");
    else document.documentElement.setAttribute("data-theme", theme);
    // Le fond réellement affiché est dit au système : barre d'état du téléphone, boutons de fenêtre de l'application.
    const system = window.matchMedia("(prefers-color-scheme: dark)");
    const tell = () => announceBackground(document, getComputedStyle(document.documentElement).getPropertyValue("--bg"));
    tell();
    system.addEventListener("change", tell);
    return () => system.removeEventListener("change", tell);
  }, [theme]);
  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => set({ notice: null }), 6000);
    return () => clearTimeout(t);
  }, [notice, set]);

  // Les raccourcis de la spec : Ctrl K (palette), Ctrl J (panneau), Ctrl Maj M (fournisseur).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // Alt + flèche : la session d'au-dessus ou d'en dessous dans la barre latérale.
      if (e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey && (e.key === "ArrowUp" || e.key === "ArrowDown")) {
        e.preventDefault();
        return step(e.key === "ArrowDown" ? 1 : -1);
      }
      if (!(e.ctrlKey || e.metaKey)) return;
      const k = e.key.toLowerCase();
      if (k === "k") (e.preventDefault(), setPalette((p) => !p));
      else if (k === ",") (e.preventDefault(), set({ sheet: useStore.getState().sheet === "settings" ? null : "settings" }));
      // Ctrl + accent grave, comme l'app Claude : le terminal de la session.
      else if (e.code === "Backquote") (e.preventDefault(), useStore.getState().toggleTerminal());
      else if (k === "j") (e.preventDefault(), set({ panel: useStore.getState().panel === "diff" ? railByDefault() : "diff" }));
      else if (k === "f" && e.shiftKey) (e.preventDefault(), set({ panel: useStore.getState().panel === "files" ? null : "files" }));
      else if (k === "d" && e.shiftKey) (e.preventDefault(), set({ panel: useStore.getState().panel === "diff" ? null : "diff" }));
      else if (k === "m" && e.shiftKey) {
        e.preventDefault();
        const ok = providers.filter((p) => p.available);
        const i = ok.findIndex((p) => p.id === draftProvider);
        const next = ok[(i + 1) % Math.max(1, ok.length)];
        if (next) set({ draftProvider: next.id });
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [providers, draftProvider, set, step]);
  // La session change : un renommage commencé ailleurs ne la suit pas.
  useEffect(() => setNaming(null), [activeId]);

  const session = activeId ? (sessions[activeId] ?? null) : null;
  const tl = (activeId && timelines[activeId]) || EMPTY;
  const other = splitId && splitId !== activeId ? (sessions[splitId] ?? null) : null;
  const running = tl.running || session?.status === "running" || session?.status === "waiting_permission";
  // Le panneau des modifications se relit à chaque outil fini et à chaque fin de tour.
  const tick = useMemo(() => tl.items.reduce((n, it) => n + (it.kind === "tools" ? it.tools.filter((t) => t.status === "completed").length : it.kind === "turn_end" ? 1 : 0), 0), [tl]);
  // Étape de parcours en cours pour la session active (bandeau discret sous l'en-tête).
  const [parcours, setParcours] = useState<HarnaisParcours | null>(null);
  const loadHarnaisAgent = useStore((s) => s.loadHarnaisAgent);
  useEffect(() => {
    if (!session || session.kind === "chat") return setParcours(null);
    let live = true;
    void loadHarnaisAgent(session.cwd).then((info) => live && setParcours(info?.parcours ?? null));
    return () => {
      live = false;
    };
  }, [session?.id, session?.cwd, session?.kind, tick, loadHarnaisAgent]);

  if (authed === null) return <div className="grid h-full place-items-center text-muted">…</div>;
  if (!authed) return <Login />;

  return (
    <div className={`app-root flex h-dvh overflow-hidden ${compact ? "compact" : ""}`}>
      {sidebar && (
        <>
          <div className="fixed inset-0 z-30 bg-black/30 md:hidden" onClick={() => set({ sidebar: false })} aria-hidden />
          <div className="fixed inset-0 z-40 md:static md:inset-auto md:z-auto">
            <Sidebar onSearch={() => setPalette(true)} />
          </div>
        </>
      )}
      <main className={`flex min-w-0 flex-1 flex-col ${panel ? "hidden lg:flex" : ""}`}>
        <header className="bar flex shrink-0 items-center gap-2 px-3 pt-[max(0.5rem,env(safe-area-inset-top))] pb-2">
          <button onClick={() => set({ sidebar: !sidebar })} aria-label="Afficher ou masquer les sessions" aria-expanded={sidebar} className="grid h-9 w-9 shrink-0 place-items-center rounded-lg text-muted hover:bg-surface hover:text-ink max-md:h-11 max-md:w-11 max-md:text-ink">
            {/* Au téléphone, la liste est l'accueil : on y retourne. */}
            <svg width="22" height="22" viewBox="0 0 18 18" aria-hidden className="md:hidden">
              <path d="M11 3.5 5.5 9l5.5 5.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden className="max-md:hidden">
              <path d="M3 5h12M3 9h12M3 13h12" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
            </svg>
          </button>
          {session && (
            <>
              <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: PROVIDER[session.provider].dot }} />
              {naming === null ? (
                <h1 onDoubleClick={() => setNaming(session.title)} title="Double-clic pour renommer" className="min-w-0 truncate text-sm font-medium">
                  {session.title}
                </h1>
              ) : (
                <form
                  className="min-w-0 flex-1"
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (naming.trim() && naming.trim() !== session.title) void rename(session.id, naming);
                    setNaming(null);
                  }}
                >
                  <input autoFocus value={naming} maxLength={120} onChange={(e) => setNaming(e.target.value)} onBlur={() => setNaming(null)} onKeyDown={(e) => e.key === "Escape" && setNaming(null)} aria-label="Nom de la session" className="w-full max-w-md rounded-lg border border-line bg-raised px-2 py-1 text-sm font-medium" />
                </form>
              )}
              {session.archived && <span className="shrink-0 rounded-full border border-line px-2 py-0.5 text-xs text-muted">archivée</span>}
              {/* Le « … » à côté du nom, comme dans l'app Claude : les gestes sur la session. */}
              {naming === null && (
                <MoreMenu
                  label="Actions sur la session"
                  className="grid h-8 w-8 shrink-0"
                  items={[
                    { label: "Renommer", run: () => setNaming(session.title) },
                    { label: tl.queuePaused ? "Reprendre la file d'attente" : "Mettre la file d'attente en pause", run: () => useStore.getState().pauseQueue(!tl.queuePaused) },
                    ...(session.provider === "claude"
                      ? [
                          { label: "Activer Remote Control (Claude)", run: () => void useStore.getState().send("/remote-control") },
                          { label: "Couper Remote Control (Claude)", run: () => void useStore.getState().send("/remote-control off") },
                        ]
                      : []),
                    { label: session.pinned ? "Désépingler" : "Épingler en tête de la liste", run: () => void pin(session.id, !session.pinned) },
                    { label: session.archived ? "Ressortir des archives" : "Archiver", run: () => void archive(session.id, !session.archived) },
                    {
                      label: "Exporter la conversation",
                      run: () => {
                        const a = document.createElement("a");
                        a.href = URL.createObjectURL(new Blob([toMarkdown(session, tl)], { type: "text/markdown;charset=utf-8" }));
                        a.download = fileName(session.title);
                        a.click();
                        setTimeout(() => URL.revokeObjectURL(a.href), 2000);
                      },
                    },
                  ]}
                />
              )}
              <span className="ml-auto flex shrink-0 items-center">
                <BoutonBascule session={session} />
                {/* Au téléphone, la consommation reste à portée dans une session aussi. */}
                <UsageGauge className="md:hidden" />
              </span>
              {session.kind !== "chat" && (
                <>
                  <button
                    onClick={() => set({ panel: panel === "files" ? null : "files" })}
                    aria-pressed={panel === "files"}
                    aria-label="Explorateur de fichiers"
                    title="Fichiers (Ctrl+Maj+F)"
                    className={`grid h-9 w-9 shrink-0 place-items-center rounded-lg hover:bg-surface hover:text-ink ${panel === "files" ? "bg-surface text-accent-text" : "text-muted"}`}
                  >
                    <svg width="17" height="17" viewBox="0 0 18 18" aria-hidden>
                      <path d="M2.5 4.5h4.5l1.6 1.8h6.9v7.7h-13V4.5z" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                  </button>
                  <button
                    onClick={() => set({ panel: panel === "diff" ? null : "diff" })}
                    aria-pressed={panel === "diff"}
                    aria-label="Modifications Git"
                    title="Modifications Git (Ctrl+Maj+D)"
                    className={`grid h-9 w-9 shrink-0 place-items-center rounded-lg hover:bg-surface hover:text-ink ${panel === "diff" ? "bg-surface text-accent-text" : "text-muted"}`}
                  >
                    <svg width="17" height="17" viewBox="0 0 18 18" aria-hidden>
                      <path d="M5 4v10M2.8 6.8h4.4M10.5 6.8h4.5M10.5 11.2h4.5" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                  </button>
                  <button
                    onClick={() => useStore.getState().toggleTerminal()}
                    aria-pressed={panel === "terminal"}
                    aria-label="Afficher ou masquer le terminal"
                    title="Terminal (Ctrl+², la touche sous Échap)"
                    className={`grid h-9 w-9 shrink-0 place-items-center rounded-lg hover:bg-surface hover:text-ink ${panel === "terminal" ? "bg-surface text-accent-text" : "text-muted"}`}
                  >
                    <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden>
                      <path d="M2.5 3.5h13v11h-13zM5.5 7l2.5 2-2.5 2M9.5 11.5h3" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                  </button>
                </>
              )}
              <button
                onClick={toggleRail}
                aria-pressed={panel === "rail"}
                aria-label="Afficher ou masquer les détails de la session"
                title="Suivi et détails de la session"
                className={`grid h-9 w-9 shrink-0 place-items-center rounded-lg hover:bg-surface hover:text-ink ${panel === "rail" ? "bg-surface text-accent-text" : "text-muted"}`}
              >
                <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden>
                  <path d="M2.5 3.5h13v11h-13zM11.5 3.5v11" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" />
                </svg>
              </button>
            </>
          )}
        </header>
        {parcours && session && panel !== "rail" && (
          <div className="mx-3 mb-1 flex shrink-0 items-center gap-2.5 rounded-lg border border-line/70 bg-surface/70 px-3 py-1 text-2xs">
            <span className={`shrink-0 font-medium tabular-nums ${etatParcours(parcours).fini ? "text-ok" : "text-accent-text"}`}>{etatParcours(parcours).etiquette}</span>
            <span className="min-w-0 flex-1 truncate text-muted" title={etatParcours(parcours).texte}>
              {etatParcours(parcours).texte}
            </span>
            <div className="hidden h-1 w-16 shrink-0 overflow-hidden rounded-full bg-line sm:block" aria-hidden>
              <div
                className={`h-full rounded-full ${etatParcours(parcours).fini ? "bg-ok" : "bg-accent"}`}
                style={{ width: `${Math.round((parcours.done / Math.max(1, parcours.total)) * 100)}%` }}
              />
            </div>
            <button type="button" onClick={() => set({ panel: "rail" })} className="shrink-0 text-muted hover:text-ink">
              Détails
            </button>
          </div>
        )}
        {lost && (
          <div role="status" className="mx-3 mb-1 shrink-0 rounded-xl border border-bad/40 bg-raised px-4 py-2 text-sm">
            <span className="mr-2 inline-block h-2 w-2 rounded-full bg-bad dot-live" aria-hidden />
            Le service ne répond plus. L'écran se rebranche dès qu'il revient.
          </div>
        )}
        {(() => {
          const hasCenterFile = Boolean(session && activeFile && openFiles.length > 0);
          const startSplitDrag = (e: React.MouseEvent) => {
            e.preventDefault();
            setSplitDragging(true);
            const calc = (clientY: number) => {
              const box = centerRef.current?.getBoundingClientRect();
              if (!box || box.height <= 0) return splitPct;
              const raw = ((clientY - box.top) / box.height) * 100;
              const pct = centerLayout === "split_bottom" ? 100 - raw : raw;
              return Math.min(80, Math.max(20, Math.round(pct)));
            };
            const onMove = (ev: MouseEvent) => setSplitPct(calc(ev.clientY));
            const onUp = (ev: MouseEvent) => {
              const next = calc(ev.clientY);
              setSplitPct(next);
              try {
                localStorage.setItem("hud.splitPct", String(next));
              } catch {
                /* ignore */
              }
              setSplitDragging(false);
              window.removeEventListener("mousemove", onMove);
              window.removeEventListener("mouseup", onUp);
            };
            window.addEventListener("mousemove", onMove);
            window.addEventListener("mouseup", onUp);
          };

          const chatBlock = (
            <div className="flex min-h-0 flex-1 flex-col">
              {session || tl.items.length ? (
                <Thread tl={tl} sessionId={activeId} />
              ) : (
                <div className="grid min-h-0 flex-1 place-items-center px-6">
                  <div className="max-w-md text-center">
                    <h2 className="text-3xl font-semibold tracking-tight">Bonjour.</h2>
                    <p className="mt-3 leading-relaxed text-muted">
                      {draftChat
                        ? "Pose ta question. L'agent répond sans toucher à tes projets : il n'exécute rien, et n'écrit que dans le dossier de la conversation — ses pages se retrouvent dans l'onglet Pages."
                        : "Choisis un fournisseur et un dossier dans la barre ci-dessous, puis écris ce que tu veux faire. L'agent travaille sur la machine du service ; tu le suis d'ici."}
                    </p>
                    {!draftChat && (
                      <button
                        type="button"
                        onClick={() => set({ sheet: "import" })}
                        className="mt-5 inline-flex items-center gap-2 rounded-full border border-line bg-surface px-4 py-2 text-sm text-ink hover:bg-hover"
                      >
                        Importer des sessions Claude ou Antigravity
                      </button>
                    )}
                  </div>
                </div>
              )}
              <Composer session={session} running={Boolean(running)} pending={tl.pending} asks={tl.asks} agents={subagentsAtWork(tl)} suggestion={tl.suggestion} queued={tl.queued} queuePaused={tl.queuePaused} liveUsage={tl.usage} />
            </div>
          );

          if (!hasCenterFile || !session) return chatBlock;
          if (centerLayout === "full") {
            return (
              <div ref={centerRef} className="relative flex min-h-0 flex-1 flex-col">
                <CenterFilePane sessionId={session.id} tick={tick} />
              </div>
            );
          }

          const filePane = (
            <div style={{ height: `${splitPct}%` }} className="flex min-h-0 shrink-0 flex-col">
              <CenterFilePane sessionId={session.id} tick={tick} />
            </div>
          );
          const divider = (
            <div
              role="separator"
              aria-orientation="horizontal"
              aria-label="Ajuster la hauteur entre le fichier et la conversation"
              title="Glisser pour ajuster la hauteur (double-clic pour 50/50)"
              onMouseDown={startSplitDrag}
              onDoubleClick={() => {
                setSplitPct(48);
                try {
                  localStorage.removeItem("hud.splitPct");
                } catch {
                  /* ignore */
                }
              }}
              className="group relative h-1.5 shrink-0 cursor-row-resize border-y border-line bg-surface/80 transition-colors hover:bg-accent/40"
            >
              <span className="absolute top-1/2 left-1/2 h-0.5 w-10 -translate-x-1/2 -translate-y-1/2 rounded-full bg-muted/40 group-hover:bg-accent" />
            </div>
          );

          return (
            <div ref={centerRef} className="relative flex min-h-0 flex-1 flex-col">
              {splitDragging && <div className="fixed inset-0 z-50 cursor-row-resize" />}
              {centerLayout === "split_top" ? (
                <>
                  {filePane}
                  {divider}
                  {chatBlock}
                </>
              ) : (
                <>
                  {chatBlock}
                  {divider}
                  {filePane}
                </>
              )}
            </div>
          );
        })()}
      </main>
      {other && !panel && <Beside key={other.id} session={other} tl={timelines[other.id] ?? EMPTY} />}
      {panel === "files" && session && <FilesPanel key={session.id} sessionId={session.id} tick={tick} />}
      {panel === "diff" && session && <GitPanel key={session.id} sessionId={session.id} tick={tick} />}
      {panel === "rail" && session && <Rail key={session.id} session={session} tl={tl} tick={tick} />}
      {panel === "terminal" && session && <TerminalPanel key={session.id} session={session} />}
      {panel === "file" && session && viewing && <FilePanel key={session.id + viewing} sessionId={session.id} path={viewing} tick={tick} />}
      {palette && <Palette onClose={() => setPalette(false)} />}
      {sheet === "usage" && <UsageSheet />}
      {(sheet === "settings" || sheet === "settings_remote") && <SettingsSheet initialTab={sheet === "settings_remote" ? "remote" : undefined} />}
      {sheet === "import" && <ImportSheet />}
      {sheet === "atelier" && <AtelierSheet />}
      {sheet === "agents_memory" && <AgentsMemorySheet />}
      {sheet === "benchmarks" && <BenchmarksSheet />}
      {sheet === "create_agent" && <CreateAgentSheet />}
      {notice && (
        <div role="status" className="fixed top-3 left-1/2 z-50 max-w-[90vw] -translate-x-1/2 rounded-xl border border-line bg-raised px-4 py-2 text-sm shadow-lg">
          {notice}
        </div>
      )}
    </div>
  );
}
