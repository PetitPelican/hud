// Le terminal à droite du fil, comme dans l'app Claude : des onglets, un vrai
// terminal dans le dossier de la session, qui survit à la fermeture du panneau.
import { useEffect, useRef, useState } from "react";
import { LARGEUR_PANNEAU, PoigneePanneau, RightPanelBar } from "./RightPanelBar.tsx";
import { FitAddon } from "@xterm/addon-fit";
import { Terminal } from "@xterm/xterm";
import "@xterm/xterm/css/xterm.css";
import { attachTerminal, termInput, termResize, usePick } from "../lib/store.ts";
import { ansiPalette } from "../lib/term.ts";
import type { SessionSummary, TermInfo } from "../../../../packages/protocol/src/index.ts";

/** Les couleurs du terminal, prises au thème de l'écran (clair ou sombre), et ses seize couleurs douces. */
function palette() {
  const css = getComputedStyle(document.documentElement);
  const v = (name: string, fallback: string) => css.getPropertyValue(name).trim() || fallback;
  const dark = css.colorScheme.includes("dark");
  const ansi = ansiPalette(dark);
  // Comme l'app Claude : le terminal sur le fond de la page, un curseur bleu, le texte de sa couleur blanche.
  const bg = v("--bg", "#191918");
  return { ...ansi, background: bg, foreground: dark ? ansi.white : v("--ink", "#141413"), cursor: ansi.blue, cursorAccent: bg, selectionBackground: v("--line", "#555555") };
}

/** Un terminal montré : branché au service tant qu'il est à l'écran, à la taille du panneau. */
function Screen({ term }: { term: TermInfo }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const css = getComputedStyle(document.documentElement);
    const x = new Terminal({
      fontFamily: css.getPropertyValue("--font-mono").trim() || "Consolas, monospace",
      fontSize: 12.5,
      lineHeight: 1.2,
      cursorBlink: true,
      scrollback: 5000,
      convertEol: false,
      theme: palette(),
    });
    const fit = new FitAddon();
    x.loadAddon(fit);
    x.open(el);
    const size = () => {
      try {
        fit.fit();
        termResize(term.id, x.cols, x.rows);
      } catch {
        /* panneau caché : pas de taille à prendre */
      }
    };
    size();
    const detach = attachTerminal(term.id, (data, reset) => {
      if (reset) x.reset();
      x.write(data);
    });
    const typed = x.onData((d) => termInput(term.id, d));
    const ro = new ResizeObserver(() => size());
    ro.observe(el);
    // Le thème de l'écran change : le terminal suit.
    const mo = new MutationObserver(() => (x.options.theme = palette()));
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ["class", "data-theme", "style"] });
    // …et quand le système passe du clair au sombre.
    const mq = matchMedia("(prefers-color-scheme: dark)");
    const onScheme = () => (x.options.theme = palette());
    mq.addEventListener("change", onScheme);
    x.focus();
    return () => {
      ro.disconnect();
      mo.disconnect();
      mq.removeEventListener("change", onScheme);
      typed.dispose();
      detach();
      x.dispose();
    };
  }, [term.id]);
  return <div ref={box} className="min-h-0 flex-1 overflow-hidden bg-bg px-3 pt-2" />;
}

export function TerminalPanel({ session }: { session: SessionSummary }) {
  const { terminals, termActive, loadTerminals, openTerminal, closeTerminal, pickTerminal, set } = usePick("terminals", "termActive", "loadTerminals", "openTerminal", "closeTerminal", "pickTerminal", "set");
  const list = terminals[session.id] ?? [];
  const active = list.find((t) => t.id === termActive[session.id]) ?? list.at(-1) ?? null;
  useEffect(() => void loadTerminals(session.id), [session.id, loadTerminals]);
  // Agrandi : le terminal prend la moitié de la fenêtre, comme le bouton d'agrandissement de l'app Claude.
  const [wide, setWide] = useState(false);
  return (
    <aside aria-label="Terminal" className={`relative flex h-full w-full flex-col border-l border-line bg-bg pt-[env(safe-area-inset-top)] lg:shrink-0 ${wide ? "lg:w-[min(50vw,60rem)]" : LARGEUR_PANNEAU}`}>
      {!wide && <PoigneePanneau />}
      <RightPanelBar active="terminal" onClose={() => set({ panel: null })} />
      <div className="flex h-11 shrink-0 items-center gap-1 border-b border-line/60 px-3">
        <div role="tablist" aria-label="Terminaux" className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto">
          {list.map((t) => (
            <div key={t.id} className={`flex shrink-0 items-center rounded-lg border text-sm ${t.id === active?.id ? "border-muted/40 bg-raised text-ink" : "border-transparent text-muted hover:bg-hover hover:text-ink"}`}>
              <button role="tab" aria-selected={t.id === active?.id} onClick={() => pickTerminal(session.id, t.id)} className="flex items-center gap-2 py-1.5 pr-1 pl-3">
                <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden className="shrink-0">
                  <path d="M2.5 3.5 6 7l-3.5 3.5M7.5 11h4" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
                <span>{t.title}</span>
                {!t.alive && <span className="text-xs text-muted">(fini{t.exitCode !== null ? ` · ${t.exitCode}` : ""})</span>}
              </button>
              <button onClick={() => void closeTerminal(t.id)} aria-label={`Fermer ${t.title}`} title="Fermer ce terminal" className="mr-1 grid h-6 w-6 place-items-center rounded hover:bg-hover">
                <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden>
                  <path d="M2 2l6 6M8 2 2 8" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
                </svg>
              </button>
            </div>
          ))}
          <button onClick={() => void openTerminal(session.id)} aria-label="Nouveau terminal" title="Nouveau terminal" className="grid h-8 w-8 shrink-0 place-items-center rounded-lg text-muted hover:bg-surface hover:text-ink">
            <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden>
              <path d="M7 2v10M2 7h10" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
            </svg>
          </button>
        </div>
        <button onClick={() => setWide(!wide)} aria-pressed={wide} aria-label={wide ? "Réduire le terminal" : "Agrandir le terminal"} title={wide ? "Réduire" : "Agrandir"} className="hidden h-8 w-8 shrink-0 place-items-center rounded-lg text-muted hover:bg-hover hover:text-ink lg:grid">
          <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden>
            <path d={wide ? "M6 8H2.5M6 8v3.5M6 8l-4 4M8 6h3.5M8 6V2.5M8 6l4-4" : "M8.5 2h3.5v3.5M12 2 8 6M5.5 12H2V8.5M2 12l4-4"} fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </button>
        <button onClick={() => set({ panel: null })} aria-label="Fermer le panneau du terminal" title="Fermer le panneau (les terminaux continuent)" className="grid h-8 w-8 shrink-0 place-items-center rounded-lg text-muted hover:bg-surface hover:text-ink">
          <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden>
            <path d="M3 3l8 8M11 3l-8 8" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
          </svg>
        </button>
      </div>
      {active ? (
        <Screen key={active.id} term={active} />
      ) : (
        <div className="grid flex-1 place-items-center px-6 text-center text-sm text-muted">
          <div>
            <p>Aucun terminal ouvert pour cette session.</p>
            <button onClick={() => void openTerminal(session.id)} className="mt-3 rounded-lg border border-line px-3 py-1.5 text-ink hover:bg-surface">
              Ouvrir un terminal
            </button>
          </div>
        </div>
      )}
      <p className="shrink-0 truncate border-t border-line px-3 py-1.5 font-mono text-xs text-muted" title={session.cwd}>
        {session.cwd}
      </p>
    </aside>
  );
}
