// Le menu « … » de l'app Claude : un petit bouton, une liste de gestes. Un geste
// qui ne se défait pas (supprimer) demande un second clic, dit en clair.
import { useEffect, useRef, useState } from "react";

export type MenuItem = {
  label: string;
  run?: () => void;
  /** Rouge : le geste détruit quelque chose. */
  danger?: boolean;
  /** Ce que dit la ligne au premier clic ; le second exécute. */
  confirm?: string;
  /** Sous-menu latéral (s'ouvre au survol ou au clic avec une flèche ›). */
  submenu?: MenuItem[];
  /** Action de création inline en bas du sous-menu (ex. « + Nouvelle section »). */
  createAction?: {
    label: string;
    placeholder: string;
    onCreate: (name: string) => void | Promise<void>;
  };
};

/**
 * Le menu s'ouvre en position fixe, sous le bouton (au-dessus s'il manque de
 * place en bas) : la liste défilante qui le porte ne le coupe pas.
 */
export function MoreMenu({ items, label, className = "" }: { items: MenuItem[]; label: string; className?: string }) {
  const [at, setAt] = useState<{ top?: number; bottom?: number; right: number } | null>(null);
  const [armed, setArmed] = useState<number | null>(null);
  const [subOpen, setSubOpen] = useState<number | null>(null);
  const [creating, setCreating] = useState(false);
  const [draft, setDraft] = useState("");
  const btn = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const close = () => {
    setAt(null);
    setArmed(null);
    setSubOpen(null);
    setCreating(false);
    setDraft("");
  };
  useEffect(() => {
    if (!at) return;
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (!list.current?.contains(t) && !btn.current?.contains(t)) close();
    };
    // Au clavier comme un menu : flèches, Début, Fin ; Échap le ferme et rend la main au bouton, Tab le ferme et passe.
    const onKey = (e: KeyboardEvent) => {
      if (document.activeElement instanceof HTMLInputElement) {
        if (e.key === "Escape") {
          e.preventDefault();
          setCreating(false);
          setDraft("");
        }
        return;
      }
      const rows = [...(list.current?.querySelectorAll<HTMLButtonElement>("[role=menuitem]") ?? [])];
      const i = rows.indexOf(document.activeElement as HTMLButtonElement);
      const go = (j: number) => {
        e.preventDefault();
        rows[(j + rows.length) % rows.length]?.focus();
      };
      if (e.key === "Escape") {
        close();
        btn.current?.focus();
      } else if (e.key === "Tab") close();
      else if (e.key === "ArrowDown") go(i + 1);
      else if (e.key === "ArrowUp") go(i < 0 ? -1 : i - 1);
      else if (e.key === "Home") go(0);
      else if (e.key === "End") go(-1);
    };
    // La liste qui porte le bouton défile : le menu, posé en position fixe, ne la suivrait pas.
    const onScroll = (e: Event) => {
      if (!list.current?.contains(e.target as Node)) close();
    };
    window.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey);
    window.addEventListener("resize", close);
    window.addEventListener("scroll", onScroll, true);
    list.current?.querySelector("button")?.focus();
    return () => {
      window.removeEventListener("mousedown", onDown);
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("resize", close);
      window.removeEventListener("scroll", onScroll, true);
    };
  }, [at]);
  const open = () => {
    const r = btn.current!.getBoundingClientRect();
    const right = Math.max(8, window.innerWidth - r.right);
    setAt(r.bottom + 40 * items.length + 16 > window.innerHeight ? { bottom: window.innerHeight - r.top + 4, right } : { top: r.bottom + 4, right });
  };
  return (
    <>
      <button
        ref={btn}
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          if (at) close();
          else open();
        }}
        aria-label={label}
        title={label}
        aria-haspopup="menu"
        aria-expanded={Boolean(at)}
        className={`place-items-center rounded-md text-muted hover:bg-hover hover:text-ink pointer-coarse:min-h-11 pointer-coarse:min-w-11 ${className}`}
      >
        <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden>
          <circle cx="3.5" cy="8" r="1.2" fill="currentColor" />
          <circle cx="8" cy="8" r="1.2" fill="currentColor" />
          <circle cx="12.5" cy="8" r="1.2" fill="currentColor" />
        </svg>
      </button>
      {at && (
        <div ref={list} role="menu" aria-label={label} style={{ position: "fixed", top: at.top, bottom: at.bottom, right: at.right }} className="z-50 min-w-44 rounded-xl border border-line bg-raised p-1 shadow-lg">
          {items.map((it, i) => {
            const hasSub = Boolean(it.submenu || it.createAction);
            return (
              <div
                key={it.label}
                className="relative"
                onMouseEnter={() => {
                  if (hasSub) setSubOpen(i);
                  else if (subOpen !== null) {
                    setSubOpen(null);
                    setCreating(false);
                  }
                }}
              >
                <button
                  type="button"
                  role="menuitem"
                  aria-haspopup={hasSub ? "menu" : undefined}
                  aria-expanded={hasSub ? subOpen === i : undefined}
                  onClick={(e) => {
                    e.stopPropagation();
                    if (hasSub) {
                      setSubOpen((cur) => (cur === i ? null : i));
                      return;
                    }
                    if (it.confirm && armed !== i) return setArmed(i);
                    close();
                    // La main revient au bouton du menu (s'il est encore là) plutôt qu'en haut de la page.
                    btn.current?.focus();
                    it.run?.();
                  }}
                  className={`flex w-full items-center justify-between gap-3 rounded-md px-3 py-1.5 text-left text-sm pointer-coarse:min-h-11 hover:bg-hover focus-visible:bg-hover ${it.danger ? "text-bad" : ""} ${armed === i ? "font-medium" : ""} ${subOpen === i ? "bg-hover" : ""}`}
                >
                  <span className="truncate">{armed === i ? it.confirm : it.label}</span>
                  {hasSub && (
                    <svg width="11" height="11" viewBox="0 0 12 12" aria-hidden className="shrink-0 text-muted">
                      <path d="M4.5 2.5 8 6 4.5 9.5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                  )}
                </button>
                {hasSub && subOpen === i && (
                  <div
                    role="menu"
                    onClick={(e) => e.stopPropagation()}
                    className="absolute top-0 left-full z-50 pl-1"
                  >
                    <div className="min-w-48 rounded-xl border border-line bg-raised p-1 shadow-xl">
                    {(it.submenu ?? []).map((sub) => (
                      <button
                        key={sub.label}
                        type="button"
                        role="menuitem"
                        onClick={(e) => {
                          e.stopPropagation();
                          close();
                          btn.current?.focus();
                          sub.run?.();
                        }}
                        className={`flex w-full items-center rounded-md px-3 py-1.5 text-left text-sm hover:bg-hover focus-visible:bg-hover ${sub.danger ? "text-bad" : ""}`}
                      >
                        <span className="truncate">{sub.label}</span>
                      </button>
                    ))}
                    {it.createAction && (
                      <div className={(it.submenu?.length ?? 0) > 0 ? "mt-1 border-t border-line/70 pt-1" : ""}>
                        {creating ? (
                          <form
                            onSubmit={(e) => {
                              e.preventDefault();
                              const val = draft.trim();
                              if (!val) return;
                              const fn = it.createAction!.onCreate;
                              close();
                              void fn(val);
                            }}
                            className="flex items-center gap-1 px-1 py-0.5"
                          >
                            <input
                              autoFocus
                              value={draft}
                              onChange={(e) => setDraft(e.target.value)}
                              placeholder={it.createAction.placeholder}
                              aria-label={it.createAction.label}
                              className="w-36 rounded-md border border-line bg-bg px-2 py-1 text-xs text-ink outline-none placeholder:text-muted"
                            />
                            <button type="submit" disabled={!draft.trim()} className="hud-btn-neon rounded-md px-2 py-1 text-xs disabled:opacity-40">
                              OK
                            </button>
                          </form>
                        ) : (
                          <button
                            type="button"
                            role="menuitem"
                            onClick={(e) => {
                              e.stopPropagation();
                              setCreating(true);
                            }}
                            className="flex w-full items-center gap-1.5 rounded-md px-3 py-1.5 text-left text-sm text-accent-text hover:bg-hover"
                          >
                            <svg width="12" height="12" viewBox="0 0 16 16" aria-hidden className="shrink-0">
                              <path d="M8 3.5v9M3.5 8h9" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
                            </svg>
                            <span className="truncate">{it.createAction.label}</span>
                          </button>
                        )}
                      </div>
                    )}
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </>
  );
}
