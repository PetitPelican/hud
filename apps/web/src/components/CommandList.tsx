// Liste de commandes de l'Atelier (épure validée) : une recherche (Ctrl K), des groupes, une ligne par
// commande. La ligne choisie se marque par son fond seul (aucun liseré) et son pictogramme ambre ;
// c'est elle qui porte ses actions. ↑↓ choisir, ↵ lancer, Ctrl C copier.
import { type KeyboardEvent as ReactKeyboardEvent, type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { type CommandeGroupe, commandeDeBase, deplacer, filtrerGroupes } from "../lib/commandes.ts";

/** Touche en pastille, en gris : le bleu ne sert qu'à marquer Antigravity. */
const KBD = "mr-1 rounded bg-raised px-1.5 py-0.5 font-mono text-2xs text-muted";

export interface CommandItem {
  key: string;
  name: string;
  description: string;
  command: string;
  icon: string;
  /** Action principale (↵) : son libellé et son geste ; absente, ↵ ne fait rien. */
  run?: { label: string; onRun: () => void; disabled?: boolean };
}

export function CommandList({
  groups,
  copied,
  onCopy,
  extra,
}: {
  groups: CommandeGroupe<CommandItem>[];
  copied: string | null;
  onCopy: (text: string) => void;
  /** Panneaux posés entre la recherche et la liste (explorateur, résultat d'un outil). */
  extra?: ReactNode;
}) {
  const [query, setQuery] = useState("");
  const [picked, setPicked] = useState(0);
  const search = useRef<HTMLInputElement>(null);
  const shown = useMemo(() => filtrerGroupes(groups, query), [groups, query]);
  const flat = useMemo(() => shown.flatMap((g) => g.items), [shown]);
  const total = groups.reduce((n, g) => n + g.items.length, 0);
  const current = flat[Math.min(picked, Math.max(0, flat.length - 1))];

  useEffect(() => setPicked(0), [query]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        search.current?.focus();
        search.current?.select();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    if (current) document.getElementById(`cmd-${current.key}`)?.scrollIntoView({ block: "nearest" });
  }, [current]);

  const onKeyDown = (e: ReactKeyboardEvent) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      setPicked((p) => deplacer(Math.min(p, flat.length - 1), e.key === "ArrowDown" ? 1 : -1, flat.length));
    } else if (e.key === "Enter" && current?.run && !current.run.disabled) {
      e.preventDefault();
      current.run.onRun();
    } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "c" && current) {
      // Un texte sélectionné (dans la recherche ou la page) garde la copie normale.
      const input = search.current;
      const inInput = input && document.activeElement === input && input.selectionStart !== input.selectionEnd;
      if (inInput || (window.getSelection()?.toString() ?? "") !== "") return;
      e.preventDefault();
      onCopy(current.command);
    }
  };

  return (
    <div className="flex min-h-full flex-col gap-4" onKeyDown={onKeyDown}>
      {/* La recherche reste en haut du panneau quand la liste défile. */}
      <div className="sticky -top-4 z-10 -mx-4 -mt-4 bg-surface px-4 pt-4 pb-1 md:-top-5 md:-mx-5 md:-mt-5 md:px-5 md:pt-5">
      <label className="flex items-center gap-2.5 rounded-xl border border-line bg-raised px-3.5 py-2">
        <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden className="shrink-0 text-muted">
          <path d="M7 12.5a5.5 5.5 0 1 0 0-11 5.5 5.5 0 0 0 0 11zM11 11l3.5 3.5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
        </svg>
        <input
          ref={search}
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Chercher un outil, une compétence, une commande…"
          aria-label="Chercher une commande"
          className="min-w-0 flex-1 bg-transparent text-sm placeholder:text-muted focus:outline-none"
        />
        <kbd className="shrink-0 rounded-md bg-surface px-1.5 py-0.5 font-mono text-2xs text-muted">Ctrl K</kbd>
      </label>
      </div>

      {extra}

      <div role="listbox" aria-label="Commandes" tabIndex={0} className="flex-1 space-y-5 focus:outline-none">
        {shown.length === 0 && <p className="py-6 text-center text-xs text-muted">Aucune commande ne correspond.</p>}
        {shown.map((g) => (
          <section key={g.title} className="space-y-1">
            <h3 className="px-2.5 pb-1 text-meta font-medium text-muted">
              {g.title}
              {g.note && <span className="font-normal"> — {g.note}</span>}
            </h3>
            {g.items.map((it) => {
              const on = it === current;
              return (
                <div
                  key={it.key}
                  id={`cmd-${it.key}`}
                  role="option"
                  aria-selected={on}
                  onMouseDown={() => setPicked(flat.indexOf(it))}
                  className={`flex items-center gap-3 rounded-lg px-2.5 py-2 transition-colors ${on ? "bg-sel" : "hover:bg-hover"}`}
                >
                  <span className={`grid h-6 w-6 shrink-0 place-items-center ${on ? "text-accent-text" : "text-muted"}`}>
                    <svg width="15" height="15" viewBox="0 0 16 16" aria-hidden>
                      <path d={it.icon} fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm text-ink">{it.name}</div>
                    <div className="truncate text-xs text-muted">{it.description}</div>
                  </div>
                  {on ? (
                    <div className="flex shrink-0 items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => onCopy(it.command)}
                        className="rounded-md bg-surface px-2 py-1 text-2xs text-muted hover:text-ink"
                      >
                        {copied === it.command ? "Copié ✓" : "Copier"} <span className="font-mono opacity-70">Ctrl C</span>
                      </button>
                      {it.run && (
                        <button
                          type="button"
                          disabled={it.run.disabled}
                          onClick={it.run.onRun}
                          className="hud-btn-neon rounded-md px-2 py-1 text-2xs font-medium disabled:opacity-40"
                        >
                          {it.run.label} <span className="font-mono opacity-70">↵</span>
                        </button>
                      )}
                    </div>
                  ) : (
                    <code title={it.command} className="hidden max-w-[240px] shrink-0 truncate font-mono text-2xs text-muted sm:block">{commandeDeBase(it.command)}</code>
                  )}
                </div>
              );
            })}
          </section>
        ))}
      </div>

      {/* Collé au bord bas du panneau (sous son rembourrage), pour qu'aucune ligne ne passe dessous. */}
      <div className="sticky -bottom-4 z-10 -mx-4 -mb-4 flex md:-bottom-5 items-center gap-4 border-t border-line bg-surface px-5 py-2 text-2xs text-muted md:-mx-5 md:-mb-5">
        <span><kbd className={KBD}>↑↓</kbd> choisir</span>
        <span><kbd className={KBD}>↵</kbd> lancer</span>
        <span><kbd className={KBD}>Ctrl C</kbd> copier</span>
        <span className="ml-auto tabular-nums">{total} outils</span>
      </div>
    </div>
  );
}
