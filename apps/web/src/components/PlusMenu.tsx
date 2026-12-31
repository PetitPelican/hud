// Le menu « + » de la saisie : réunit les actions de Claude Desktop et d'Antigravity
// (fichiers/photos Ctrl+U, dossiers, @ mentions, commandes slash, connecteurs MCP,
// plug-ins avec bascule directe, et mode d'autorisation) avec sous-menus latéraux au survol.
import { Nom } from "./Menu.tsx";
import { useEffect, useMemo, useRef, useState } from "react";
import { clicDehors } from "../lib/clic-dehors.ts";
import { completeCommand, shortDescription } from "../lib/commands.ts";
import { modeLabel, modesDuMenu } from "../lib/reglages.ts";
import { ModeMasque } from "./ModeMasque.tsx";
import { usePick, useStore } from "../lib/store.ts";
import type { ExtrasInfo, ProviderId, SessionSummary } from "../../../../packages/protocol/src/index.ts";
import { useSorteOutils } from "../lib/outils-onglet.ts";
import { HORS_HUD } from "../lib/atelier.ts";

type Sub = null | "folder" | "commands" | "connectors" | "plugins" | "mode";

const ROW = "flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm text-ink hover:bg-hover focus-visible:bg-hover focus-visible:outline-none disabled:opacity-45";

const Chevron = () => (
  <svg width="11" height="11" viewBox="0 0 10 10" aria-hidden className="shrink-0 text-muted">
    <path d="M3.5 2 6.5 5 3.5 8" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
  </svg>
);

const Check = () => (
  <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden className="shrink-0 text-live">
    <path d="M2.5 7.4 5.6 10.3 11.5 3.8" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

export function PlusMenu({
  session,
  provider,
  cwd,
  running,
  onPickFiles,
  onInsertText,
  onStartMention,
}: {
  session: SessionSummary | null;
  provider: ProviderId;
  cwd: string | null;
  running: boolean;
  onPickFiles: () => void;
  onInsertText: (snippet: string, replaceAll?: boolean) => void;
  onStartMention: () => void;
}) {
  const { dirs, loadExtras, togglePlugin, setMode, projects, set } = usePick("dirs", "loadExtras", "togglePlugin", "setMode", "projects", "set");
  const [at, setAt] = useState<{ bottom: number; left: number; maxHeight: number } | null>(null);
  const [sub, setSub] = useState<Sub>(null);
  const [query, setQuery] = useState("");
  const [folderList, setFolderList] = useState<string[]>([]);
  const [extras, setExtras] = useState<ExtrasInfo | null>(null);
  const [busyPlug, setBusyPlug] = useState<string | null>(null);
  const btn = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const flyout = useRef<HTMLDivElement>(null);
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const cancelHoverClose = () => {
    if (closeTimer.current) {
      clearTimeout(closeTimer.current);
      closeTimer.current = null;
    }
  };

  const openSub = (next: Sub) => {
    cancelHoverClose();
    if (next !== sub) {
      setSub(next);
      setQuery("");
    }
  };

  const scheduleSubClose = () => {
    cancelHoverClose();
    closeTimer.current = setTimeout(() => {
      setSub(null);
      setQuery("");
    }, 180);
  };

  const close = (back = false) => {
    cancelHoverClose();
    setAt(null);
    setSub(null);
    setQuery("");
    if (back) btn.current?.focus();
  };

  const open = () => {
    const r = btn.current!.getBoundingClientRect();
    setSub(null);
    setQuery("");
    setAt({
      bottom: window.innerHeight - r.top + 8,
      left: Math.max(8, Math.min(r.left, window.innerWidth - 320)),
      maxHeight: Math.min(460, Math.max(220, r.top - 16)),
    });
    void loadExtras(cwd).then(setExtras);
  };

  useEffect(() => () => cancelHoverClose(), []);

  useEffect(() => {
    if (!at) return;
    const dehors = clicDehors(() => [panel.current, flyout.current, btn.current], close);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        if (sub) {
          setSub(null);
          setQuery("");
        } else {
          close(true);
        }
      }
    };
    const onResize = () => close();
    window.addEventListener("keydown", onKey);
    window.addEventListener("resize", onResize);
    return () => {
      dehors();
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("resize", onResize);
    };
  }, [at, sub]);

  useEffect(() => {
    if (sub !== "folder" || !cwd) return;
    let alive = true;
    const t = setTimeout(() => void dirs(cwd, query).then((r) => alive && setFolderList(r)), 90);
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, [sub, cwd, query, dirs]);

  const commands = useMemo(() => {
    const list = session?.commands ?? [];
    const q = query.trim().toLowerCase();
    if (!q) return list;
    return list.filter((c) => c.name.toLowerCase().includes(q) || (c.description ?? "").toLowerCase().includes(q));
  }, [session?.commands, query]);

  const activeConnectors = useMemo(() => {
    if (!extras) return [];
    const base = extras.connectors.filter((c) => c.provider === "shared" || c.provider === provider);
    const q = query.trim().toLowerCase();
    return q ? base.filter((c) => c.name.toLowerCase().includes(q)) : base;
  }, [extras, provider, query]);

  const activePlugins = useMemo(() => {
    if (!extras) return [];
    const base = extras.plugins.filter((p) => p.provider === provider);
    const q = query.trim().toLowerCase();
    return q ? base.filter((p) => p.name.toLowerCase().includes(q) || (p.description ?? "").toLowerCase().includes(q)) : base;
  }, [extras, provider, query]);

  const totalConnectors = extras ? extras.connectors.filter((c) => c.provider === "shared" || c.provider === provider).length : null;
  const totalPlugins = extras ? extras.plugins.filter((p) => p.provider === provider).length : null;

  const curMode = session?.modes.find((m) => m.id === session.mode);
  const curModeName = curMode ? modeLabel(curMode).name : null;

  const flipPlugin = async (id: string, enabled: boolean) => {
    setBusyPlug(id);
    const r = await togglePlugin(provider, id, enabled, cwd);
    setBusyPlug(null);
    if (r.ok) setExtras(r.extras);
    else set({ notice: r.error });
  };

  // Position du sous-menu latéral à droite du menu principal (ou par-dessus sur écran étroit).
  const flyoutStyle = (): React.CSSProperties => {
    if (!at) return {};
    const mainW = 304;
    const flyW = 304;
    const rightPos = at.left + mainW + 6;
    const fitsRight = typeof window !== "undefined" && rightPos + flyW <= window.innerWidth - 8;
    return {
      position: "fixed",
      bottom: at.bottom,
      left: fitsRight ? rightPos : Math.max(8, Math.min(at.left + 12, (typeof window !== "undefined" ? window.innerWidth : 800) - flyW - 8)),
      maxHeight: at.maxHeight,
    };
  };

  return (
    <>
      <button
        ref={btn}
        type="button"
        onClick={() => (at ? close() : open())}
        data-aide="joindre"
        aria-label="Ajouter du contexte ou une action"
        aria-haspopup="menu"
        aria-expanded={Boolean(at)}
        title="Ajouter fichiers, dossier, @ mention, commandes, services branchés… (Ctrl+U pour fichiers)"
        className={`grid h-9 w-9 shrink-0 place-items-center rounded-full text-ink hover:bg-hover ${at ? "bg-hover" : ""}`}
      >
        <svg width="18" height="18" viewBox="0 0 16 16" aria-hidden className={`transition-transform ${at ? "rotate-45" : ""}`}>
          <path d="M8 2.8v10.4M2.8 8h10.4" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
        </svg>
      </button>

      {at && (
        <>
          <div
            ref={panel}
            role="menu"
            aria-label="Ajouter au message"
            onMouseEnter={cancelHoverClose}
            onMouseLeave={scheduleSubClose}
            style={{ position: "fixed", bottom: at.bottom, left: at.left, maxHeight: at.maxHeight }}
            className="z-50 w-[19rem] max-w-[calc(100vw-16px)] overflow-x-hidden overflow-y-auto rounded-2xl border border-line bg-raised p-1.5 shadow-2xl"
          >
            <button
              type="button"
              role="menuitem"
              onMouseEnter={() => openSub(null)}
              onClick={() => {
                close();
                onPickFiles();
              }}
              className={ROW}
            >
              <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden className="shrink-0 text-muted">
                <path d="M12.2 6.8 6.9 12.1a3 3 0 0 1-4.2-4.2l5.7-5.7a2 2 0 0 1 2.8 2.8L5.9 10.3a1 1 0 0 1-1.4-1.4l4.8-4.8" fill="none" stroke="currentColor" strokeWidth="1.35" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
              <span className="min-w-0 flex-1 truncate">Ajouter des fichiers ou photos</span>
              <kbd className="shrink-0 font-mono text-2xs text-muted">Ctrl+U</kbd>
            </button>

            {cwd && (
              <button
                type="button"
                role="menuitem"
                aria-expanded={sub === "folder"}
                onMouseEnter={() => openSub("folder")}
                onClick={() => openSub(sub === "folder" ? null : "folder")}
                className={`${ROW} ${sub === "folder" ? "bg-hover" : ""}`}
              >
                <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden className="shrink-0 text-muted">
                  <path d="M2 4.5h4l1.5 1.5H14v6.5H2z" fill="none" stroke="currentColor" strokeWidth="1.35" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
                <span className="min-w-0 flex-1 truncate">Ajouter un dossier</span>
                <Chevron />
              </button>
            )}

            {cwd && (
              <button
                type="button"
                role="menuitem"
                onMouseEnter={() => openSub(null)}
                onClick={() => {
                  close();
                  onStartMention();
                }}
                className={ROW}
              >
                <span className="grid h-4 w-4 shrink-0 place-items-center font-mono text-sm text-muted">@</span>
                <span className="min-w-0 flex-1 truncate">Mentionner un fichier</span>
                <kbd className="shrink-0 font-mono text-2xs text-muted">@</kbd>
              </button>
            )}

            {session && (
              <button
                type="button"
                role="menuitem"
                aria-expanded={sub === "commands"}
                onMouseEnter={() => openSub("commands")}
                onClick={() => openSub(sub === "commands" ? null : "commands")}
                className={`${ROW} ${sub === "commands" ? "bg-hover" : ""}`}
              >
                <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden className="shrink-0 text-muted">
                  <rect x="2.2" y="2.2" width="11.6" height="11.6" rx="2.5" fill="none" stroke="currentColor" strokeWidth="1.35" />
                  <path d="M6.4 11.2 9.6 4.8" fill="none" stroke="currentColor" strokeWidth="1.35" strokeLinecap="round" />
                </svg>
                <span className="min-w-0 flex-1 truncate">Commandes</span>
                {session.commands.length > 0 && <span className="shrink-0 text-2xs text-muted tabular-nums">{session.commands.length}</span>}
                <Chevron />
              </button>
            )}

            <div className="my-1 h-px bg-line" />

            <button
              type="button"
              role="menuitem"
              aria-expanded={sub === "connectors"}
              onMouseEnter={() => openSub("connectors")}
              onClick={() => openSub(sub === "connectors" ? null : "connectors")}
              className={`${ROW} ${sub === "connectors" ? "bg-hover" : ""}`}
            >
              <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden className="shrink-0 text-muted">
                <rect x="2.2" y="2.2" width="4.8" height="4.8" rx="1.2" fill="none" stroke="currentColor" strokeWidth="1.3" />
                <rect x="9" y="9" width="4.8" height="4.8" rx="1.2" fill="none" stroke="currentColor" strokeWidth="1.3" />
                <path d="M7 4.6h2.2a2.2 2.2 0 0 1 2.2 2.2V9M4.6 7v2.2a2.2 2.2 0 0 0 2.2 2.2H9" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
              </svg>
              <span className="min-w-0 flex-1 truncate">Services branchés</span>
              {totalConnectors !== null && <span className="shrink-0 text-2xs text-muted tabular-nums">{totalConnectors}</span>}
              <Chevron />
            </button>

            <button
              type="button"
              role="menuitem"
              aria-expanded={sub === "plugins"}
              onMouseEnter={() => openSub("plugins")}
              onClick={() => openSub(sub === "plugins" ? null : "plugins")}
              className={`${ROW} ${sub === "plugins" ? "bg-hover" : ""}`}
            >
              <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden className="shrink-0 text-muted">
                <path d="M6 2.5v3M10 2.5v3M4.5 5.5h7v2.2a3.5 3.5 0 0 1-7 0zM8 11.2v2.3" fill="none" stroke="currentColor" strokeWidth="1.35" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
              <span className="min-w-0 flex-1 truncate">Extensions</span>
              {totalPlugins !== null && provider !== "opencode" && <span className="shrink-0 text-2xs text-muted tabular-nums">{totalPlugins}</span>}
              <Chevron />
            </button>

            {session && session.modes.length > 1 && session.kind !== "chat" && (
              <button
                type="button"
                role="menuitem"
                disabled={running}
                aria-expanded={sub === "mode"}
                onMouseEnter={() => !running && openSub("mode")}
                onClick={() => !running && openSub(sub === "mode" ? null : "mode")}
                className={`${ROW} ${sub === "mode" ? "bg-hover" : ""}`}
              >
                <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden className="shrink-0 text-muted">
                  <path d="M8 2 13 4v4c0 3-2 5.2-5 6-3-.8-5-3-5-6V4z" fill="none" stroke="currentColor" strokeWidth="1.35" strokeLinejoin="round" />
                </svg>
                <span className="min-w-0 flex-1 truncate">Permission mode</span>
                {curModeName && <span className="max-w-[5.5rem] shrink-0 truncate text-xs text-muted">{curModeName}</span>}
                <Chevron />
              </button>
            )}
          </div>

          {sub !== null && (
            <div
              ref={flyout}
              role="menu"
              aria-label="Sous-menu"
              onMouseEnter={cancelHoverClose}
              onMouseLeave={scheduleSubClose}
              style={flyoutStyle()}
              className="z-50 flex w-[19rem] max-w-[calc(100vw-16px)] flex-col overflow-hidden rounded-2xl border border-line bg-raised p-1.5 shadow-2xl"
            >
              {sub === "folder" && (
                <div className="flex min-h-0 flex-col">
                  <input
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="Rechercher un dossier…"
                    aria-label="Rechercher un dossier"
                    className="mb-1.5 w-full shrink-0 rounded-lg border border-line bg-surface px-2.5 py-1.5 text-xs text-ink placeholder:text-muted focus:border-muted/50 focus:outline-none"
                  />
                  <div className="min-h-0 overflow-x-hidden overflow-y-auto">
                    {folderList.length === 0 ? (
                      <p className="px-2.5 py-2 text-xs text-muted">Aucun sous-dossier trouvé.</p>
                    ) : (
                      folderList.map((d) => (
                        <button
                          key={d}
                          type="button"
                          onClick={() => {
                            onInsertText(`@${d}/ `);
                            close();
                          }}
                          className={ROW + " py-1.5"}
                        >
                          <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden className="shrink-0 text-muted">
                            <path d="M2 4.5h4l1.5 1.5H14v6.5H2z" fill="none" stroke="currentColor" strokeWidth="1.35" strokeLinecap="round" strokeLinejoin="round" />
                          </svg>
                          <Nom className="flex-1 font-mono text-xs">{d}/</Nom>
                        </button>
                      ))
                    )}
                    {projects.length > 1 && !query.trim() && (
                      <>
                        <div className="my-1 px-2.5 pt-1 text-2xs font-medium text-muted">Autres projets autorisés</div>
                        {projects
                          .filter((p) => p.path !== cwd)
                          .slice(0, 8)
                          .map((p) => (
                            <button
                              key={p.path}
                              type="button"
                              title={p.path}
                              onClick={() => {
                                onInsertText(`@${p.path} `);
                                close();
                              }}
                              className={ROW + " py-1.5"}
                            >
                              <span className="min-w-0 flex-1 truncate text-xs">{p.name}</span>
                            </button>
                          ))}
                      </>
                    )}
                  </div>
                </div>
              )}

              {sub === "commands" && (
                <div className="flex min-h-0 flex-col">
                  <input
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="Rechercher une commande…"
                    aria-label="Rechercher une commande"
                    className="mb-1.5 w-full shrink-0 rounded-lg border border-line bg-surface px-2.5 py-1.5 text-xs text-ink placeholder:text-muted focus:border-muted/50 focus:outline-none"
                  />
                  <div className="min-h-0 overflow-x-hidden overflow-y-auto">
                    {commands.length === 0 ? (
                      <p className="px-2.5 py-2 text-xs text-muted">Aucune commande disponible.</p>
                    ) : (
                      commands.map((c) => {
                        const desc = shortDescription(c);
                        return (
                          <button
                            key={c.name}
                            type="button"
                            onClick={() => {
                              onInsertText(completeCommand(c), true);
                              close();
                            }}
                            className="flex w-full flex-col rounded-lg px-2.5 py-1.5 text-left hover:bg-hover"
                          >
                            <Nom className="w-full font-mono text-xs text-ink">/{c.name}</Nom>
                            {desc && <span className="mt-0.5 line-clamp-2 text-2xs text-muted [overflow-wrap:anywhere]">{desc}</span>}
                          </button>
                        );
                      })
                    )}
                  </div>
                </div>
              )}

              {sub === "connectors" && (
                <div className="flex min-h-0 flex-col">
                  <input
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="Rechercher un service branché…"
                    aria-label="Rechercher un service branché"
                    className="mb-1.5 w-full shrink-0 rounded-lg border border-line bg-surface px-2.5 py-1.5 text-xs text-ink placeholder:text-muted focus:border-muted/50 focus:outline-none"
                  />
                  <div className="min-h-0 overflow-x-hidden overflow-y-auto">
                    {!extras ? (
                      <p className="px-2.5 py-2 text-xs text-muted">Lecture des services branchés…</p>
                    ) : activeConnectors.length === 0 ? (
                      // Pour OpenCode, « aucun » serait faux : HUD ne les lit pas, la phrase dessous le dit.
                      provider !== "opencode" && <p className="px-2.5 py-2 text-xs text-muted">Aucun serveur MCP configuré.</p>
                    ) : (
                      activeConnectors.map((c) => (
                        <button
                          key={c.provider + c.scope + c.name}
                          type="button"
                          onClick={() => {
                            onInsertText(`Utilise le service branché ${c.name} : `);
                            close();
                          }}
                          className={ROW + " py-1.5"}
                        >
                          <span className="h-2 w-2 shrink-0 rounded-full bg-ok" aria-hidden />
                          <Nom className="flex-1 text-xs">{c.name}</Nom>
                          <span className="shrink-0 rounded bg-surface px-1.5 py-0.5 text-2xs text-muted">{c.scope === "project" ? "projet" : c.transport}</span>
                        </button>
                      ))
                    )}
                  </div>
                  {provider === "opencode" && <p className="shrink-0 px-2.5 py-2 text-xs text-muted">{HORS_HUD.services}</p>}
                  <div className="mt-1 shrink-0 border-t border-line pt-1">
                    {session?.commands.some((c) => c.name === "mcp") && (
                      <button
                        type="button"
                        onClick={() => {
                          onInsertText("/mcp", true);
                          close();
                        }}
                        className={ROW + " py-1.5 text-xs text-muted"}
                      >
                        Inspecter l'état MCP (/mcp)
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        close();
                        useSorteOutils.getState().montrer("services");
                        set({ tab: "atelier", atelierEntree: "outils" });
                      }}
                      className={ROW + " py-1.5 text-xs text-muted"}
                    >
                      <span className="flex-1">Gérer les services branchés</span>
                      <span aria-hidden>↗</span>
                    </button>
                  </div>
                </div>
              )}

              {sub === "plugins" && (
                <div className="flex min-h-0 flex-col">
                  <input
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="Rechercher des extensions…"
                    aria-label="Rechercher des extensions"
                    className="mb-1.5 w-full shrink-0 rounded-lg border border-line bg-surface px-2.5 py-1.5 text-xs text-ink placeholder:text-muted focus:border-muted/50 focus:outline-none"
                  />
                  <div className="min-h-0 overflow-x-hidden overflow-y-auto">
                    {!extras ? (
                      <p className="px-2.5 py-2 text-xs text-muted">Lecture des extensions…</p>
                    ) : activePlugins.length === 0 ? (
                      <p className="px-2.5 py-2 text-xs text-muted">Aucune extension détectée.</p>
                    ) : (
                      activePlugins.map((p) => (
                        <div key={p.provider + p.id} className="flex items-center gap-2 rounded-lg px-2.5 py-1.5 hover:bg-hover">
                          <div className="min-w-0 flex-1">
                            <div className="flex items-baseline gap-1.5">
                              <Nom className="text-xs font-medium text-ink">{p.name}</Nom>
                              {p.version && <span className="shrink-0 font-mono text-2xs text-muted">v{p.version}</span>}
                            </div>
                            {p.description && <p className="mt-0.5 line-clamp-1 text-2xs text-muted [overflow-wrap:anywhere]" title={p.description}>{p.description}</p>}
                          </div>
                          <button
                            type="button"
                            role="switch"
                            aria-checked={p.enabled}
                            aria-label={`Activer ${p.name}`}
                            disabled={busyPlug === p.id}
                            onClick={() => void flipPlugin(p.id, !p.enabled)}
                            className={`relative h-5 w-9 shrink-0 rounded-full transition-colors disabled:opacity-40 ${p.enabled ? "bg-accent" : "bg-muted/45"}`}
                          >
                            <span className={`absolute top-0.5 h-4 w-4 rounded-full bg-white shadow transition-[left] ${p.enabled ? "left-[1.125rem]" : "left-0.5"}`} />
                          </button>
                        </div>
                      ))
                    )}
                  </div>
                  <div className="mt-1 shrink-0 border-t border-line pt-1">
                    <button
                      type="button"
                      onClick={() => {
                        close();
                        useSorteOutils.getState().montrer("extensions");
                        set({ tab: "atelier", atelierEntree: "outils" });
                      }}
                      className={ROW + " py-1.5 text-xs text-muted"}
                    >
                      <span className="flex-1">Gérer les extensions</span>
                      <span aria-hidden>↗</span>
                    </button>
                  </div>
                </div>
              )}

              {sub === "mode" && session && (
                <div className="min-h-0 space-y-0.5 overflow-x-hidden overflow-y-auto">
                  {modesDuMenu(session.modes, session.mode, useStore.getState().agentPrefs.allowBypassMode).montres.map((m) => {
                      const l = modeLabel(m);
                    const checked = m.id === session.mode;
                    return (
                      <button
                        key={m.id}
                        type="button"
                        role="menuitemradio"
                        aria-checked={checked}
                        onClick={() => {
                          if (!checked) setMode(m.id);
                          close();
                        }}
                        className="flex w-full items-start gap-2.5 rounded-lg px-2.5 py-2 text-left hover:bg-hover"
                      >
                        <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
                          <span className={`block text-sm font-medium ${l.danger ? "text-bad" : "text-ink"}`}>{l.name}</span>
                          {l.description && <span className="mt-0.5 block text-xs leading-snug text-muted">{l.description}</span>}
                        </span>
                        {checked && (
                          <span className="mt-0.5">
                            <Check />
                          </span>
                        )}
                      </button>
                    );
                  })}
                  <ModeMasque noms={modesDuMenu(session.modes, session.mode, useStore.getState().agentPrefs.allowBypassMode).masques} close={close} />
                </div>
              )}
            </div>
          )}
        </>
      )}
    </>
  );
}
