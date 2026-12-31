// Le menu « … » de l'app Claude : un petit bouton, une liste de gestes. Un geste
// qui ne se défait pas (supprimer) demande un second clic, dit en clair.
import { Fragment, useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { clicDehors } from "../lib/clic-dehors.ts";
import { AIR, placeMenu, placeSousMenu } from "../lib/place-menu.ts";
import { suivreBouton } from "../lib/suit-bouton.ts";
import { D, M, Trait } from "./Pictos.tsx";

export type MenuItem = {
  label: string;
  /** L'identifiant sous lequel l'aide peut éclairer cette ligne. */
  aide?: { "data-aide": string };
  /** Le pictogramme devant le texte ; sans lui, la ligne garde sa place pour rester alignée aux autres. */
  icone?: keyof typeof M;
  run?: () => void;
  /** Rouge : le geste détruit quelque chose. */
  danger?: boolean;
  /** Ce que dit la ligne au premier clic ; le second exécute. */
  confirm?: string;
  /** Éteinte : la ligne se lit et se parcourt au clavier, mais ne fait rien ; `detail` en dit la raison. */
  disabled?: boolean;
  /** Une seconde ligne sous le texte, en gris, écrite en entier. */
  detail?: string;
  /** Sous-menu latéral (s'ouvre au survol ou au clic avec une flèche ›). */
  submenu?: MenuItem[];
  /** Dans un sous-menu : le choix en place, coché. */
  coche?: boolean;
  /** Un trait sous la ligne (dans un sous-menu), ou au-dessus d'elle (dans le menu) : elle se détache du reste. */
  separe?: boolean;
  /** Une phrase au pied du sous-menu. */
  pied?: string;
  /** Action de création inline en bas du sous-menu (ex. « + Nouvelle section »). */
  createAction?: {
    label: string;
    placeholder: string;
    onCreate: (name: string) => void | Promise<void>;
  };
};

/** Un nom sur une seule ligne, coupé par « … » ; coupé, il se lit en entier au survol. */
export function Nom({ children, className = "flex-1" }: { children: ReactNode; className?: string }) {
  return (
    <span
      className={`min-w-0 truncate ${className}`}
      onMouseEnter={(e) => {
        const el = e.currentTarget;
        el.title = el.scrollWidth > el.clientWidth ? (el.textContent ?? "") : "";
      }}
    >
      {children}
    </span>
  );
}

/** Le pictogramme d'une ligne : gris, de la couleur du texte au survol et au clavier ; rouge avec un geste qui détruit. */
export const Icone = ({ nom, danger }: { nom?: keyof typeof M; danger?: boolean }) =>
  nom ? <Trait d={M[nom]} plein={nom === "favorite"} trait={nom === "epingler" ? 1.6 : undefined} className={danger ? "" : "text-muted group-hover/ligne:text-ink group-focus-visible/ligne:text-ink"} /> : <span aria-hidden className="w-4 shrink-0" />;

/** Une ligne de menu : le pictogramme à 10 px du bord, le texte 10 px après. */
export const LIGNE = "group/ligne flex w-full items-center gap-2.5 pl-2.5 text-left hover:bg-hover focus-visible:bg-hover focus-visible:outline-none";
const LISTE = "max-h-[calc(100dvh-16px)] max-w-[min(20rem,calc(100vw-16px))] overflow-x-hidden overflow-y-auto rounded-xl border border-line bg-raised p-1";

const boite = (el: Element) => el.getBoundingClientRect();
const taille = (el: HTMLElement) => ({ w: el.offsetWidth, h: el.offsetHeight });
const fenetre = () => ({ w: window.innerWidth, h: window.innerHeight });
const poser = (el: HTMLElement, p: { left: number; top: number }) => {
  el.style.left = `${p.left}px`;
  el.style.top = `${p.top}px`;
};

/** Un sous-menu, posé une fois mesuré : à côté de son menu, jamais hors de la fenêtre. `ligne` : celle qui l'ouvre. */
export function SousListe({ ligne, label, className = "", children }: { ligne: RefObject<HTMLElement | null>; label: string; className?: string; children: ReactNode }) {
  const cadre = useRef<HTMLDivElement>(null);
  // Mesuré à chaque rendu : la ligne « Nouvelle section » devient un champ, et change sa largeur.
  useLayoutEffect(() => {
    const el = cadre.current;
    const menu = ligne.current?.closest("[role=menu]");
    if (el && menu) poser(el, placeSousMenu(boite(menu), boite(ligne.current!), taille(el), fenetre()));
  });
  return (
    // L'écart avec le menu est dans le sous-menu : la souris le traverse sans en sortir.
    <div ref={cadre} onClick={(e) => e.stopPropagation()} className="fixed z-50 px-1">
      <div role="menu" aria-label={label} className={`${LISTE} shadow-xl ${className}`}>
        {children}
      </div>
    </div>
  );
}

/** Garde dans la fenêtre un menu ouvert à l'endroit du clic. */
export function useAuPoint(ref: RefObject<HTMLElement | null>, x: number, y: number): void {
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const { w, h } = taille(el);
    poser(el, { left: Math.max(AIR, Math.min(x, window.innerWidth - AIR - w)), top: Math.max(AIR, Math.min(y, window.innerHeight - AIR - h)) });
  });
}

/** La ligne d'un sous-menu et ce qu'elle ouvre. */
function Sous({ it, label, creating, setCreating, draft, setDraft, finir }: { it: MenuItem; label: RefObject<HTMLElement | null>; creating: boolean; setCreating: (c: boolean) => void; draft: string; setDraft: (d: string) => void; finir: (f?: () => void) => void }) {
  const rows = it.submenu ?? [];
  const icones = Boolean(it.createAction) || rows.some((r) => r.icone);
  return (
    <SousListe ligne={label} label={it.label} className="min-w-48">
      {rows.map((sub) => (
        <Fragment key={sub.label}>
        <button
          type="button"
          role="menuitem"
          onClick={(e) => {
            e.stopPropagation();
            finir(sub.run);
          }}
          className={`${LIGNE} rounded-md py-1.5 pr-3 text-sm pointer-coarse:min-h-11 ${sub.danger ? "text-bad" : ""}`}
        >
          {icones && <Icone nom={sub.icone} danger={sub.danger} />}
          {sub.detail ? (
            <span className="min-w-0 flex-1">
              <Nom className="block">{sub.label}</Nom>
              <span className="block text-xs text-muted [overflow-wrap:anywhere]">{sub.detail}</span>
            </span>
          ) : (
            <Nom>{sub.label}</Nom>
          )}
          {sub.coche && <Trait d={D.ok} trait={2.1} className="text-live" />}
          {sub.coche && <span className="sr-only">, choisi</span>}
        </button>
        {sub.separe && <div className="mx-2 my-1 border-t border-line/70" />}
        </Fragment>
      ))}
      {it.pied && <p className="max-w-64 px-2.5 pt-1.5 pb-1 text-xs text-muted">{it.pied}</p>}
      {it.createAction && (
        <div className={rows.length > 0 ? "mt-1 border-t border-line/70 pt-1" : ""}>
          {creating ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const val = draft.trim();
                if (!val) return;
                const fn = it.createAction!.onCreate;
                finir(() => void fn(val));
              }}
              className="flex items-center gap-1 px-1 py-0.5"
            >
              <input
                autoFocus
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                placeholder={it.createAction.placeholder}
                aria-label={it.createAction.label}
                className="min-w-0 flex-1 rounded-md border border-line bg-bg px-2 py-1 text-xs text-ink outline-none placeholder:text-muted"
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
              className={`${LIGNE} rounded-md py-1.5 pr-3 text-sm pointer-coarse:min-h-11`}
            >
              <Icone nom="plus" />
              <Nom>{it.createAction.label}</Nom>
            </button>
          )}
        </div>
      )}
    </SousListe>
  );
}

/**
 * Le menu s'ouvre en position fixe, sous le bouton (au-dessus s'il manque de
 * place en bas) : la liste défilante qui le porte ne le coupe pas. `bouton` : un autre dessin que les trois points ;
 * `aGauche` : aligné sur le bord gauche du bouton, pour un bouton à gauche de son panneau.
 */
export function MoreMenu({ items, label, className = "", bouton, aGauche = false }: { items: MenuItem[]; label: string; className?: string; bouton?: ReactNode; aGauche?: boolean }) {
  const [at, setAt] = useState(false);
  const [armed, setArmed] = useState<number | null>(null);
  const [subOpen, setSubOpen] = useState<number | null>(null);
  const [creating, setCreating] = useState(false);
  const [draft, setDraft] = useState("");
  const btn = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const ouvreuse = useRef<HTMLButtonElement>(null);
  const close = () => {
    setAt(false);
    setArmed(null);
    setSubOpen(null);
    setCreating(false);
    setDraft("");
  };
  // La main revient au bouton du menu (s'il est encore là) plutôt qu'en haut de la page.
  const finir = (f?: () => void) => {
    close();
    btn.current?.focus();
    f?.();
  };
  // Posé d'après sa vraie taille ; « Supprimer pour de bon ? » l'élargit, il se repose.
  useLayoutEffect(() => {
    if (!at || !list.current || !btn.current) return;
    const [b, t, f] = [boite(btn.current), taille(list.current), fenetre()];
    const p = placeMenu(b, t, f);
    poser(list.current, aGauche ? { ...p, left: Math.max(AIR, Math.min(b.left, f.w - AIR - t.w)) } : p);
  }, [at, armed, items.length]);
  useEffect(() => {
    if (!at) return;
    const dehors = clicDehors(() => [list.current, btn.current], close);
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
    window.addEventListener("keydown", onKey);
    window.addEventListener("resize", close);
    // La liste qui porte le bouton défile : le menu, posé en position fixe, ne la suivrait pas.
    const lacher = suivreBouton(() => btn.current, close);
    list.current?.querySelector("button")?.focus();
    return () => {
      dehors();
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("resize", close);
      lacher();
    };
  }, [at]);
  const icones = items.some((it) => it.icone);
  return (
    <>
      <button
        ref={btn}
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          if (at) close();
          else setAt(true);
        }}
        aria-label={label}
        title={label}
        aria-haspopup="menu"
        aria-expanded={at}
        className={`place-items-center rounded-md text-muted hover:bg-hover hover:text-ink pointer-coarse:min-h-11 pointer-coarse:min-w-11 ${className}`}
      >
        {bouton ?? (
          <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden>
            <circle cx="3.5" cy="8" r="1.2" fill="currentColor" />
            <circle cx="8" cy="8" r="1.2" fill="currentColor" />
            <circle cx="12.5" cy="8" r="1.2" fill="currentColor" />
          </svg>
        )}
      </button>
      {at && (
        <div ref={list} role="menu" aria-label={label} className={`fixed z-50 min-w-44 ${LISTE} shadow-lg`}>
          {items.map((it, i) => {
            const hasSub = Boolean(it.submenu || it.createAction);
            const ouvert = hasSub && subOpen === i;
            return (
              <div
                key={it.label}
                onMouseEnter={() => {
                  if (hasSub) setSubOpen(i);
                  else if (subOpen !== null) {
                    setSubOpen(null);
                    setCreating(false);
                  }
                }}
              >
                {it.separe && i > 0 && <div className="mx-2 my-1 border-t border-line/70" />}
                <button
                  ref={ouvert ? ouvreuse : undefined}
                  {...it.aide}
                  type="button"
                  role="menuitem"
                  aria-disabled={it.disabled || undefined}
                  aria-haspopup={hasSub ? "menu" : undefined}
                  aria-expanded={hasSub ? ouvert : undefined}
                  onClick={(e) => {
                    e.stopPropagation();
                    if (it.disabled) return;
                    // Le clic ouvre et ne referme jamais : le survol (ou le doigt) vient d'ouvrir juste avant.
                    if (hasSub) return setSubOpen(i);
                    if (it.confirm && armed !== i) return setArmed(i);
                    finir(it.run);
                  }}
                  className={`${LIGNE} rounded-md py-1.5 pr-3 text-sm pointer-coarse:min-h-11 ${it.danger ? "text-bad" : ""} ${it.disabled ? "cursor-default" : ""} ${armed === i ? "font-medium" : ""} ${ouvert ? "bg-hover" : ""}`}
                >
                  {icones && <Icone nom={it.icone} danger={it.danger} />}
                  {it.detail ? (
                    <span className="min-w-0 flex-1">
                      <span className={`block ${it.disabled ? "text-muted" : ""}`}>{armed === i ? it.confirm : it.label}</span>
                      <span className="block text-xs font-normal text-muted [overflow-wrap:anywhere]">{it.detail}</span>
                    </span>
                  ) : (
                    <Nom>{armed === i ? it.confirm : it.label}</Nom>
                  )}
                  {hasSub && (
                    <svg width="11" height="11" viewBox="0 0 12 12" aria-hidden className="shrink-0 text-muted">
                      <path d="M4.5 2.5 8 6 4.5 9.5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                  )}
                </button>
                {ouvert && <Sous it={it} label={ouvreuse} creating={creating} setCreating={setCreating} draft={draft} setDraft={setDraft} finir={finir} />}
              </div>
            );
          })}
        </div>
      )}
    </>
  );
}
