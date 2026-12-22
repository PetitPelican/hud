// Lecteur de fichiers central multi-onglets (façon VS Code) :
// s'affiche dans la colonne principale, soit en plein centre, soit partagé Haut/Bas
// avec la conversation (fichier en haut ou en bas, redimensionnable), avec fermeture facile.
// Comme la visionneuse de Claude : clic droit sur un onglet, aperçu ou source, copier le
// contenu, sommaire, et un menu « … » (aller à un fichier, arborescence, réglages de lecture).
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Md } from "./Thread.tsx";
import { AllerAFichier } from "./AllerAFichier.tsx";
import { copier, MenuFichier } from "./MenuFichier.tsx";
import { fileSize, type FileView } from "../lib/files.ts";
import { useStore } from "../lib/store.ts";
import { indentation, lireReglages, morceaux, sommaire, type Reglages } from "../lib/visionneuse.ts";

type State = { view: FileView } | { error: string } | null;

const CLE_REGLAGES = "cockpit.visionneuse";

function lireReglagesGardes(): Reglages {
  try {
    return lireReglages(localStorage.getItem(CLE_REGLAGES));
  } catch {
    return lireReglages(null);
  }
}

const bouton = "grid h-7 w-7 place-items-center rounded-lg text-muted hover:bg-hover hover:text-ink";
const entree = "flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-ink hover:bg-hover";

/** Les blancs d'une ligne, montrés par un point (espace) ou une flèche (tabulation), sans changer leur largeur. */
function Blancs({ s }: { s: string }) {
  return (
    <>
      {[...s].map((c, i) => (
        <span key={i} className="relative">
          {c}
          <span aria-hidden className={`pointer-events-none absolute top-0 select-none text-muted/50 ${c === "\t" ? "left-0" : "inset-x-0 text-center"}`}>
            {c === "\t" ? "→" : "·"}
          </span>
        </span>
      ))}
    </>
  );
}

function LigneSource({ texte, n, r }: { texte: string; n: number; r: Reglages }) {
  const rendre = (s: string): ReactNode => (r.espaces ? morceaux(s).map((m, i) => (m.blanc ? <Blancs key={i} s={m.s} /> : m.s)) : s);
  const { fin } = r.reperes ? indentation(texte, r.tabulation) : { fin: 0 };
  return (
    <div data-ligne={n} className="flex px-3 hover:bg-surface/60">
      <span className="w-10 shrink-0 select-none pr-3 text-right text-muted/45 tabular-nums">{n}</span>
      <span className={`min-w-0 flex-1 ${r.retour ? "whitespace-pre-wrap [overflow-wrap:anywhere]" : "whitespace-pre"}`}>
        {fin > 0 && (
          // Un trait fin à chaque arrêt de tabulation, sur la largeur du retrait.
          <span style={{ backgroundImage: `repeating-linear-gradient(to right, rgb(128 128 128 / 0.28) 0 1px, transparent 1px ${r.tabulation}ch)` }}>
            {rendre(texte.slice(0, fin))}
          </span>
        )}
        {rendre(texte.slice(fin)) || (fin > 0 ? null : " ")}
      </span>
    </div>
  );
}

function Coche({ on }: { on: boolean }) {
  return (
    <span aria-hidden className="ml-auto w-3 shrink-0 text-accent-text">
      {on ? "✓" : ""}
    </span>
  );
}

export function CenterFilePane({ sessionId, tick }: { sessionId: string; tick: number }) {
  const { openFiles, activeFile, centerLayout, setCenterLayout, openFile, closeFile, closeAllFiles, file, revealFile, panel, set } = useStore();
  const [state, setState] = useState<State>(null);
  const [source, setSource] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [turn, setTurn] = useState(0);
  const [ctxMenu, setCtxMenu] = useState<{ path: string; x: number; y: number } | null>(null);
  const [menu, setMenu] = useState<"plus" | "sommaire" | null>(null);
  const [aller, setAller] = useState(false);
  const [r, setR] = useState<Reglages>(lireReglagesGardes);
  const [titresVus, setTitresVus] = useState<{ niveau: number; titre: string; el: Element }[]>([]);
  const contenu = useRef<HTMLDivElement>(null);

  const regler = (patch: Partial<Reglages>) =>
    setR((cur) => {
      const next = { ...cur, ...patch };
      try {
        localStorage.setItem(CLE_REGLAGES, JSON.stringify(next));
      } catch {
        /* navigation privée : le réglage vaut pour la visite */
      }
      return next;
    });

  useEffect(() => {
    if (!ctxMenu && !menu) return;
    const close = () => {
      setCtxMenu(null);
      setMenu(null);
    };
    window.addEventListener("click", close);
    window.addEventListener("contextmenu", close);
    return () => {
      window.removeEventListener("click", close);
      window.removeEventListener("contextmenu", close);
    };
  }, [ctxMenu, menu]);

  useEffect(() => {
    if (!activeFile) {
      setState(null);
      return;
    }
    let alive = true;
    const wait = setTimeout(
      () =>
        void file(sessionId, activeFile).then((r) => {
          if (!alive) return;
          setState(r);
          setTurn((n) => n + 1);
        }),
      state ? 350 : 0,
    );
    return () => {
      alive = false;
      clearTimeout(wait);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionId, activeFile, tick, file]);

  const view = state && "view" in state ? state.view : null;

  // Chaque fichier s'ouvre dans son mode : une page HTML en aperçu ou en source selon le réglage, le reste en aperçu.
  const kindVu = view?.path === activeFile ? view?.kind : undefined;
  useEffect(() => {
    if (kindVu) setSource(kindVu === "html" && !r.htmlApercu);
    setMenu(null);
  }, [activeFile, kindVu, r.htmlApercu]);

  const basculerArborescence = () => set({ panel: panel === "files" ? null : "files" });

  // Raccourcis : Ctrl+Maj+\ plein écran, Échap pour réduire, Ctrl+P aller à un fichier, Ctrl+Maj+Y l'arborescence.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const ctrl = e.ctrlKey || e.metaKey;
      if (ctrl && e.shiftKey && (e.key === "\\" || e.key === "|" || e.code === "Backslash")) {
        e.preventDefault();
        setExpanded((v) => !v);
      } else if (ctrl && !e.shiftKey && !e.altKey && e.code === "KeyP") {
        e.preventDefault();
        setAller(true);
      } else if (ctrl && e.shiftKey && !e.altKey && e.code === "KeyY") {
        e.preventDefault();
        set({ panel: useStore.getState().panel === "files" ? null : "files" });
      } else if (e.key === "Escape" && expanded) {
        e.preventDefault();
        setExpanded(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [expanded, set]);

  if (!activeFile || openFiles.length === 0) return null;

  const rich = view?.kind === "html" || view?.kind === "markdown";
  const lisible = view?.kind === "html" || view?.kind === "markdown" || view?.kind === "text";
  const enSource = view?.kind === "text" || (rich && source);

  const openPopout = () => {
    if (!view) return;
    window.open(view.raw, "_blank", "noopener,noreferrer,width=1200,height=840");
  };

  // Tout le contenu : le texte reçu, ou le fichier entier quand seul son début a été montré.
  const copierContenu = async () => {
    if (!view) return;
    if (!view.truncated) return copier(view.text ?? "");
    try {
      const rep = await fetch(view.raw);
      if (!rep.ok) throw new Error(rep.status === 413 ? "Fichier trop gros pour être copié en entier." : "Lecture du fichier impossible.");
      await copier(await rep.text());
    } catch (e) {
      set({ notice: (e as Error).message });
    }
  };

  const montrerDansArborescence = (path: string) => set({ panel: "files", arbo: { path, n: Date.now() } });

  // Le sommaire : en source, les titres du texte et leur ligne ; en aperçu, les titres affichés.
  const titresSource = view?.kind === "markdown" && enSource ? sommaire(view.text ?? "") : [];
  const ouvrirSommaire = () => {
    if (!enSource && contenu.current) {
      setTitresVus([...contenu.current.querySelectorAll("h1, h2, h3, h4, h5, h6")].map((el) => ({ niveau: Number(el.tagName[1]), titre: el.textContent ?? "", el })));
    }
    setMenu((m) => (m === "sommaire" ? null : "sommaire"));
  };
  const titres = enSource
    ? titresSource.map((t) => ({ niveau: t.niveau, titre: t.titre, aller: () => contenu.current?.querySelector(`[data-ligne="${t.ligne}"]`)?.scrollIntoView({ block: "start" }) }))
    : titresVus.map((t) => ({ niveau: t.niveau, titre: t.titre, aller: () => t.el.scrollIntoView({ block: "start" }) }));
  const haut = Math.min(...titres.map((t) => t.niveau), 6);

  const lines = view && enSource ? (view.text ?? "").split("\n") : null;
  const auDela = r.auDela && (lines !== null || (view?.kind === "markdown" && !source));

  return (
    <section
      aria-label="Fichier ouvert"
      className={
        expanded
          ? "fixed inset-0 z-40 flex h-full w-full flex-col bg-bg pt-[env(safe-area-inset-top)]"
          : "flex min-h-0 flex-1 flex-col bg-bg"
      }
    >
      {/* Barre d'onglets façon VS Code + contrôles de disposition Haut/Bas/Plein */}
      <div className="bar flex shrink-0 items-center gap-1 border-b border-line bg-surface/70 px-2 py-1.5">
        <div role="tablist" aria-label="Fichiers ouverts" className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto">
          {openFiles.map((p) => {
            const name = p.split(/[\\/]/).pop() ?? p;
            const on = p === activeFile;
            return (
              <div
                key={p}
                onContextMenu={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  setMenu(null);
                  setCtxMenu({ path: p, x: e.clientX, y: e.clientY });
                }}
                className={`group flex shrink-0 items-center gap-1 rounded-lg border px-2 py-1 text-xs transition-colors ${
                  on
                    ? "border-transparent bg-sel font-medium text-ink"
                    : "border-transparent text-muted hover:bg-hover hover:text-ink"
                }`}
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={on}
                  title={p}
                  onClick={() => openFile(p)}
                  className="max-w-[12rem] truncate"
                >
                  {name}
                </button>
                <button
                  type="button"
                  onClick={() => closeFile(p)}
                  aria-label={`Fermer ${name}`}
                  title="Fermer cet onglet"
                  className="grid h-4 w-4 place-items-center rounded text-muted hover:bg-surface hover:text-ink"
                >
                  ×
                </button>
              </div>
            );
          })}
        </div>

        {/* Actions : Aperçu/Source, Copier, Sommaire, « … », Disposition, Plein écran, Dossier, Popout, Fermer tout */}
        <div className="flex shrink-0 items-center gap-1">
          {rich && (
            <div role="tablist" aria-label="Mode d'affichage" className="flex rounded-lg border border-line bg-bg/70 p-0.5">
              {[false, true].map((s) => (
                <button
                  key={String(s)}
                  type="button"
                  role="tab"
                  aria-selected={source === s}
                  aria-label={s ? "Source" : "Aperçu"}
                  title={s ? "Source" : "Aperçu"}
                  onClick={() => setSource(s)}
                  className={`grid h-6 w-6 place-items-center rounded-md ${source === s ? "bg-surface text-ink" : "text-muted hover:text-ink"}`}
                >
                  {s ? (
                    <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden>
                      <path d="M5.5 4.5 2 8l3.5 3.5M10.5 4.5 14 8l-3.5 3.5" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                  ) : (
                    <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden>
                      <path d="M1.5 8S4 3.5 8 3.5 14.5 8 14.5 8 12 12.5 8 12.5 1.5 8 1.5 8Z" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round" />
                      <circle cx="8" cy="8" r="2" fill="none" stroke="currentColor" strokeWidth="1.3" />
                    </svg>
                  )}
                </button>
              ))}
            </div>
          )}

          {lisible && (
            <button type="button" onClick={() => void copierContenu()} title="Copier le contenu" aria-label="Copier le contenu" className={bouton}>
              <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden>
                <rect x="5.5" y="5.5" width="8" height="8" rx="1.5" fill="none" stroke="currentColor" strokeWidth="1.3" />
                <path d="M10.5 5.5V4A1.5 1.5 0 0 0 9 2.5H4A1.5 1.5 0 0 0 2.5 4v5A1.5 1.5 0 0 0 4 10.5h1.5" fill="none" stroke="currentColor" strokeWidth="1.3" />
              </svg>
            </button>
          )}

          {view?.kind === "markdown" && (
            <div className="relative">
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  ouvrirSommaire();
                }}
                title="Sommaire"
                aria-label="Sommaire"
                aria-expanded={menu === "sommaire"}
                className={`${bouton} ${menu === "sommaire" ? "bg-surface text-ink" : ""}`}
              >
                <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden>
                  <path d="M2.5 4h11M5 8h8.5M7.5 12h6" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
                </svg>
              </button>
              {menu === "sommaire" && (
                <div role="menu" aria-label="Sommaire" onClick={(e) => e.stopPropagation()} className="absolute right-0 top-full z-50 mt-1 max-h-[60vh] w-72 overflow-y-auto rounded-xl border border-line bg-raised p-1 text-xs shadow-xl">
                  {titres.length === 0 && <p className="px-2.5 py-1.5 text-muted">Aucun titre dans ce fichier.</p>}
                  {titres.map((t, i) => (
                    <button
                      key={i}
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        t.aller();
                        setMenu(null);
                      }}
                      style={{ paddingLeft: `${(t.niveau - haut) * 12 + 10}px` }}
                      className={`${entree} ${t.niveau === haut ? "font-medium" : "text-ink/85"}`}
                    >
                      <span className="truncate">{t.titre}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          <div className="relative">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setCtxMenu(null);
                setMenu((m) => (m === "plus" ? null : "plus"));
              }}
              title="Plus d'options"
              aria-label="Plus d'options"
              aria-expanded={menu === "plus"}
              className={`${bouton} ${menu === "plus" ? "bg-surface text-ink" : ""}`}
            >
              <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden>
                <circle cx="3.5" cy="8" r="1.2" fill="currentColor" />
                <circle cx="8" cy="8" r="1.2" fill="currentColor" />
                <circle cx="12.5" cy="8" r="1.2" fill="currentColor" />
              </svg>
            </button>
            {menu === "plus" && (
              <div role="menu" aria-label="Plus d'options" onClick={(e) => e.stopPropagation()} className="absolute right-0 top-full z-50 mt-1 w-72 rounded-xl border border-line bg-raised p-1 text-xs shadow-xl">
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMenu(null);
                    setAller(true);
                  }}
                  className={entree}
                >
                  Accéder à un fichier…<kbd className="ml-auto font-sans text-2xs text-muted">Ctrl+P</kbd>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMenu(null);
                    basculerArborescence();
                  }}
                  className={entree}
                >
                  {panel === "files" ? "Masquer l'arborescence" : "Voir l'arborescence"}
                  <kbd className="ml-auto font-sans text-2xs text-muted">Ctrl+Maj+Y</kbd>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMenu(null);
                    set({ arbo: { replier: true, n: Date.now() } });
                  }}
                  className={entree}
                >
                  Réduire tous les dossiers
                </button>
                <div className="my-1 border-t border-line/70" />
                {(
                  [
                    ["retour", "Retour à la ligne automatique"],
                    ["reperes", "Repères d'indentation"],
                    ["espaces", "Afficher les espaces"],
                    ["auDela", "Défilement au-delà de la fin"],
                    ["htmlApercu", "Ouvrir le HTML en aperçu"],
                  ] as const
                ).map(([k, label]) => (
                  <button key={k} type="button" role="menuitemcheckbox" aria-checked={r[k]} onClick={() => regler({ [k]: !r[k] })} className={entree}>
                    {label}
                    <Coche on={r[k]} />
                  </button>
                ))}
                <div role="group" aria-label="Taille de tabulation" className="flex items-center gap-2 px-2.5 py-1.5">
                  <span className="text-ink">Taille de tabulation</span>
                  <span className="ml-auto flex rounded-lg border border-line bg-bg/70 p-0.5">
                    {([2, 4, 8] as const).map((t) => (
                      <button
                        key={t}
                        type="button"
                        role="menuitemradio"
                        aria-checked={r.tabulation === t}
                        onClick={() => regler({ tabulation: t })}
                        className={`rounded-md px-2 py-0.5 tabular-nums ${r.tabulation === t ? "bg-surface text-ink" : "text-muted hover:text-ink"}`}
                      >
                        {t}
                      </button>
                    ))}
                  </span>
                </div>
              </div>
            )}
          </div>

          {/* Boutons de segmentation Haut / Bas / Plein centre */}
          {!expanded && (
            <div role="group" aria-label="Disposition fichier et conversation" className="flex items-center rounded-lg border border-line bg-bg/70 p-0.5">
              <button
                type="button"
                onClick={() => setCenterLayout("split_top")}
                title="Fichier en haut · Conversation en bas"
                aria-label="Fichier en haut, conversation en bas"
                aria-pressed={centerLayout === "split_top"}
                className={`grid h-6 w-6 place-items-center rounded-md ${centerLayout === "split_top" ? "bg-accent/18 text-accent-text" : "text-muted hover:text-ink"}`}
              >
                <svg width="13" height="13" viewBox="0 0 16 16" aria-hidden>
                  <rect x="2.5" y="2.5" width="11" height="11" rx="1.8" fill="none" stroke="currentColor" strokeWidth="1.3" />
                  <rect x="3.5" y="3.5" width="9" height="4.5" rx="0.8" fill="currentColor" fillOpacity="0.8" />
                </svg>
              </button>
              <button
                type="button"
                onClick={() => setCenterLayout("split_bottom")}
                title="Conversation en haut · Fichier en bas"
                aria-label="Conversation en haut, fichier en bas"
                aria-pressed={centerLayout === "split_bottom"}
                className={`grid h-6 w-6 place-items-center rounded-md ${centerLayout === "split_bottom" ? "bg-accent/18 text-accent-text" : "text-muted hover:text-ink"}`}
              >
                <svg width="13" height="13" viewBox="0 0 16 16" aria-hidden>
                  <rect x="2.5" y="2.5" width="11" height="11" rx="1.8" fill="none" stroke="currentColor" strokeWidth="1.3" />
                  <rect x="3.5" y="8" width="9" height="4.5" rx="0.8" fill="currentColor" fillOpacity="0.8" />
                </svg>
              </button>
              <button
                type="button"
                onClick={() => setCenterLayout("full")}
                title="Fichier plein centre"
                aria-label="Fichier plein centre"
                aria-pressed={centerLayout === "full"}
                className={`grid h-6 w-6 place-items-center rounded-md ${centerLayout === "full" ? "bg-accent/18 text-accent-text" : "text-muted hover:text-ink"}`}
              >
                <svg width="13" height="13" viewBox="0 0 16 16" aria-hidden>
                  <rect x="2.5" y="2.5" width="11" height="11" rx="1.8" fill="currentColor" fillOpacity="0.25" stroke="currentColor" strokeWidth="1.3" />
                </svg>
              </button>
            </div>
          )}

          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            title={expanded ? "Réduire (Ctrl+Maj+\\)" : "Développer plein écran (Ctrl+Maj+\\)"}
            aria-label={expanded ? "Réduire" : "Développer plein écran"}
            className={`grid h-7 w-7 place-items-center rounded-lg ${expanded ? "bg-surface text-accent-text" : "text-muted hover:bg-hover hover:text-ink"}`}
          >
            {expanded ? (
              <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden>
                <path d="M6 2.5V6H2.5M10 13.5V10h3.5M10 2.5V6h3.5M6 13.5V10H2.5" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            ) : (
              <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden>
                <path d="M9.5 2.5h4v4M13.5 2.5 9 7M6.5 13.5h-4v-4M2.5 13.5 7 9" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            )}
          </button>

          <button type="button" onClick={() => void revealFile(sessionId, activeFile)} title="Ouvrir dans le dossier source" aria-label="Ouvrir dans le dossier source" className={bouton}>
            <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden>
              <path d="M2 4.5A1.5 1.5 0 0 1 3.5 3H6l1.4 1.5h5.1A1.5 1.5 0 0 1 14 6v5.5a1.5 1.5 0 0 1-1.5 1.5h-9A1.5 1.5 0 0 1 2 11.5v-7Z" fill="none" stroke="currentColor" strokeWidth="1.35" strokeLinejoin="round" />
            </svg>
          </button>

          {view && (
            <button type="button" onClick={openPopout} title="Ouvrir dans une nouvelle fenêtre" aria-label="Ouvrir dans une nouvelle fenêtre" className={bouton}>
              <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden>
                <path d="M9 3h4v4M13 3 7.5 8.5M11 9.5V13H3V5h3.5" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </button>
          )}

          <button type="button" onClick={closeAllFiles} title="Fermer les fichiers (revenir à la conversation seule)" aria-label="Fermer tous les fichiers" className={bouton}>
            ×
          </button>
        </div>
      </div>

      {/* Fil d'Ariane discret du fichier actif */}
      {view && (
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-line/50 bg-bg px-3.5 py-1 font-mono text-[11px] text-muted">
          <span className="min-w-0 truncate">{view.path}</span>
          <span className="shrink-0">{fileSize(view.size)}</span>
        </div>
      )}

      {ctxMenu && (
        <MenuFichier sessionId={sessionId} path={ctxMenu.path} x={ctxMenu.x} y={ctxMenu.y} fermer={() => setCtxMenu(null)} dansArborescence={() => montrerDansArborescence(ctxMenu.path)}>
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              closeFile(ctxMenu.path);
              setCtxMenu(null);
            }}
            className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-muted hover:bg-hover hover:text-ink"
          >
            Fermer l'onglet
          </button>
        </MenuFichier>
      )}

      {aller && <AllerAFichier sessionId={sessionId} fermer={() => setAller(false)} />}

      {/* Contenu du fichier */}
      <div ref={contenu} className="min-h-0 flex-1 overflow-auto" style={auDela ? { containerType: "size" } : undefined}>
        {state === null && <p className="p-4 text-sm text-muted">Lecture…</p>}
        {state && "error" in state && <p className="p-4 text-sm text-bad">{state.error}</p>}
        {view && view.kind === "html" && !source && (
          <iframe key={turn} title={view.name} src={view.raw} sandbox="allow-scripts allow-forms allow-modals" referrerPolicy="no-referrer" className="h-full w-full border-0 bg-white" />
        )}
        {view && view.kind === "markdown" && !source && (
          <div className="mx-auto max-w-3xl px-6 py-4">
            <Md text={view.text ?? ""} />
          </div>
        )}
        {lines && (
          <div className={`min-h-full py-2 font-mono text-xs leading-[1.6] ${r.retour ? "" : "w-max min-w-full"}`} style={{ tabSize: r.tabulation }}>
            {lines.map((ln, idx) => (
              <LigneSource key={idx} texte={ln} n={idx + 1} r={r} />
            ))}
          </div>
        )}
        {view && view.truncated && (view.kind === "text" || source || view.kind === "markdown") && (
          <p className="border-t border-line px-4 py-2 text-meta text-muted">Le fichier est plus long : seul son début est montré ici.</p>
        )}
        {auDela && <div aria-hidden style={{ height: "calc(100cqh - 3rem)" }} />}
        {view && view.kind === "image" && (
          <div className="grid min-h-full place-items-center p-4">
            <img key={turn} src={view.raw} alt={view.name} className="max-h-full max-w-full rounded-lg border border-line bg-white" />
          </div>
        )}
        {view && (view.kind === "pdf" || view.kind === "binary") && (
          <div className="p-5 text-sm">
            <p className="text-muted">{view.kind === "pdf" ? "Un PDF ne s'affiche pas ici." : "Ce fichier binaire n'a pas d'aperçu texte."}</p>
            <button type="button" onClick={openPopout} className="hud-btn-neon mt-3 rounded-lg px-3 py-1.5 text-xs font-medium">
              Ouvrir dans une fenêtre
            </button>
          </div>
        )}
      </div>
    </section>
  );
}
