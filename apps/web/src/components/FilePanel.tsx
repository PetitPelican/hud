// Un fichier de la session, montré à côté du fil : une page écrite par l'agent
// s'y affiche pour de vrai (dans un cadre isolé), un texte mis en forme s'y lit,
// une image s'y voit. Redimensionnable, développable en plein écran (Ctrl+Maj+\)
// ou détachable dans une nouvelle fenêtre — comme les artefacts de l'app Claude.
import { useEffect, useState } from "react";
import { Md } from "./Thread.tsx";
import { fileSize, type FileView } from "../lib/files.ts";
import { adresseFenetre } from "../lib/liens.ts";
import { railByDefault, usePick } from "../lib/store.ts";

type State = { view: FileView } | { error: string } | null;

const WIDTH_KEY = "hud_filepanel_w";
const DEFAULT_W = 672; // 42rem
const MIN_W = 360;

function readSavedWidth(): number {
  try {
    const n = Number(localStorage.getItem(WIDTH_KEY));
    return Number.isFinite(n) && n >= MIN_W ? n : DEFAULT_W;
  } catch {
    return DEFAULT_W;
  }
}

export function FilePanel({ sessionId, path, tick }: { sessionId: string; path: string; tick: number }) {
  const { file, set } = usePick("file", "set");
  const [state, setState] = useState<State>(null);
  // « Aperçu » montre la page ou le texte mis en forme ; « Source » montre ce que l'agent a écrit.
  const [source, setSource] = useState(false);
  // Plein écran dans HUD (sans recharger le cadre iframe).
  const [expanded, setExpanded] = useState(false);
  // Largeur personnalisée en mode panneau latéral (glisser le bord gauche).
  const [width, setWidth] = useState<number>(readSavedWidth);
  const [dragging, setDragging] = useState(false);
  // Chaque relecture recharge aussi le cadre : la page affichée est celle du disque, pas une copie d'avant.
  const [turn, setTurn] = useState(0);

  useEffect(() => {
    let alive = true;
    const wait = setTimeout(
      () =>
        void file(sessionId, path).then((r) => {
          if (!alive) return;
          setState(r);
          setTurn((n) => n + 1);
        }),
      state ? 400 : 0,
    );
    return () => {
      alive = false;
      clearTimeout(wait);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionId, path, tick, file]);

  // Raccourcis : Ctrl+Maj+\ pour développer/réduire, Échap pour réduire depuis le plein écran.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && (e.key === "\\" || e.key === "|" || e.code === "Backslash")) {
        e.preventDefault();
        setExpanded((v) => !v);
      } else if (e.key === "Escape" && expanded) {
        e.preventDefault();
        setExpanded(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [expanded]);

  const startResize = (e: React.MouseEvent) => {
    if (expanded) return;
    e.preventDefault();
    setDragging(true);
    const maxW = () => Math.max(MIN_W, Math.round(window.innerWidth * 0.85));
    const onMove = (ev: MouseEvent) => {
      const next = Math.min(maxW(), Math.max(MIN_W, Math.round(window.innerWidth - ev.clientX)));
      setWidth(next);
    };
    const onUp = (ev: MouseEvent) => {
      const next = Math.min(maxW(), Math.max(MIN_W, Math.round(window.innerWidth - ev.clientX)));
      setWidth(next);
      try {
        localStorage.setItem(WIDTH_KEY, String(next));
      } catch {
        /* ignore */
      }
      setDragging(false);
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  };

  const view = state && "view" in state ? state.view : null;
  const rich = view?.kind === "html" || view?.kind === "markdown";
  const close = () => set({ panel: railByDefault() });

  const openPopout = () => {
    if (!view) return;
    window.open(adresseFenetre(view.raw, view.kind), "_blank", "noopener,noreferrer,width=1200,height=840");
  };

  return (
    <aside
      aria-label="Fichier"
      style={!expanded ? ({ "--fp-w": `${width}px` } as React.CSSProperties) : undefined}
      className={
        expanded
          ? "fixed inset-0 z-40 flex h-full w-full flex-col bg-bg pt-[env(safe-area-inset-top)]"
          : "relative flex h-full w-full flex-col border-l border-line bg-bg pt-[env(safe-area-inset-top)] lg:w-[var(--fp-w)] lg:max-w-[85vw] lg:shrink-0"
      }
    >
      {/* Poignée de redimensionnement sur le bord gauche (mode panneau latéral) */}
      {!expanded && (
        <div
          role="separator"
          aria-orientation="vertical"
          aria-label="Redimensionner le panneau d'aperçu"
          title="Glisser pour ajuster la largeur (double-clic pour réinitialiser)"
          onMouseDown={startResize}
          onDoubleClick={() => {
            setWidth(DEFAULT_W);
            try {
              localStorage.removeItem(WIDTH_KEY);
            } catch {
              /* ignore */
            }
          }}
          className="absolute inset-y-0 left-0 z-10 hidden w-1.5 -translate-x-1/2 cursor-col-resize transition-colors hover:bg-accent/50 lg:block"
        />
      )}

      <div className="bar flex items-center gap-2 border-b border-line px-4 py-2.5">
        <div className="min-w-0">
          <div className="truncate text-sm font-medium">{view?.name ?? path.split(/[\\/]/).pop()}</div>
          {view && (
            <div className="truncate font-mono text-2xs text-muted">
              {view.path} · {fileSize(view.size)}
            </div>
          )}
        </div>
        <div className="ml-auto flex shrink-0 items-center gap-1">
          {rich && (
            <div role="tablist" aria-label="Façon de montrer le fichier" className="flex rounded-lg border border-line p-0.5 text-meta">
              {[false, true].map((s) => (
                <button key={String(s)} role="tab" aria-selected={source === s} onClick={() => setSource(s)} className={`rounded-md px-2.5 py-1 ${source === s ? "bg-surface text-ink" : "text-muted hover:text-ink"}`}>
                  {s ? "Source" : "Aperçu"}
                </button>
              ))}
            </div>
          )}
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            title={expanded ? "Réduire le panneau (Ctrl+Maj+\\)" : "Développer en plein écran (Ctrl+Maj+\\)"}
            aria-label={expanded ? "Réduire le panneau" : "Développer en plein écran"}
            aria-pressed={expanded}
            className={`grid h-8 w-8 place-items-center rounded-lg ${expanded ? "bg-surface text-ink" : "text-muted hover:bg-surface hover:text-ink"}`}
          >
            {expanded ? (
              <svg width="15" height="15" viewBox="0 0 16 16" aria-hidden>
                <path d="M6 2.5V6H2.5M10 13.5V10h3.5M10 2.5V6h3.5M6 13.5V10H2.5" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            ) : (
              <svg width="15" height="15" viewBox="0 0 16 16" aria-hidden>
                <path d="M9.5 2.5h4v4M13.5 2.5 9 7M6.5 13.5h-4v-4M2.5 13.5 7 9" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            )}
          </button>
          {view && (
            <button
              type="button"
              onClick={openPopout}
              title="Ouvrir dans une nouvelle fenêtre"
              aria-label="Ouvrir dans une nouvelle fenêtre"
              className="grid h-8 w-8 place-items-center rounded-lg text-muted hover:bg-surface hover:text-ink"
            >
              <svg width="15" height="15" viewBox="0 0 16 16" aria-hidden>
                <path d="M9 3h4v4M13 3 7.5 8.5M11 9.5V13H3V5h3.5" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </button>
          )}
          <button onClick={close} aria-label="Fermer le fichier" title="Fermer" className="grid h-8 w-8 place-items-center rounded-lg text-muted hover:bg-surface hover:text-ink">
            ×
          </button>
        </div>
      </div>
      <div className="relative min-h-0 flex-1 overflow-auto">
        {/* Bouclier invisible pendant le redimensionnement pour que l'iframe ne capture pas la souris */}
        {dragging && <div className="fixed inset-0 z-50 cursor-col-resize" />}
        {state === null && <p className="p-4 text-sm text-muted">Lecture…</p>}
        {state && "error" in state && <p className="p-4 text-sm text-bad">{state.error}</p>}
        {view && view.kind === "html" && !source && (
          // Isolé : la page n'a ni l'origine du cockpit ni son témoin de connexion. Fond blanc, comme dans un navigateur.
          <iframe key={turn} title={view.name} src={view.raw} sandbox="allow-scripts allow-forms allow-modals" referrerPolicy="no-referrer" className="h-full w-full border-0 bg-white" />
        )}
        {view && view.kind === "markdown" && !source && (
          <div className="px-5 py-4">
            <Md text={view.text ?? ""} />
          </div>
        )}
        {view && (view.kind === "text" || (rich && source)) && <pre className="min-h-full px-4 py-3 font-mono text-xs leading-[1.55] whitespace-pre-wrap [overflow-wrap:anywhere]">{view.text}</pre>}
        {view && view.truncated && (view.kind === "text" || source || view.kind === "markdown") && <p className="border-t border-line px-4 py-2 text-meta text-muted">Le fichier est plus long : seul son début est montré ici.</p>}
        {view && view.kind === "image" && (
          <div className="grid min-h-full place-items-center p-4">
            <img key={turn} src={view.raw} alt={view.name} className="max-h-full max-w-full rounded-lg border border-line bg-white" />
          </div>
        )}
        {view && (view.kind === "pdf" || view.kind === "binary") && (
          <div className="p-4 text-sm">
            <p className="text-muted">{view.kind === "pdf" ? "Un PDF ne s'affiche pas ici." : "Ce fichier ne se lit pas comme du texte : pas d'aperçu."}</p>
            <a href={view.raw} target="_blank" rel="noreferrer noopener" className="mt-3 inline-flex min-h-9 items-center rounded-lg border border-line px-3 text-meta hover:bg-surface">
              Ouvrir dans un onglet
            </a>
          </div>
        )}
      </div>
    </aside>
  );
}
