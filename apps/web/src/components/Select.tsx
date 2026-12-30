// Menu déroulant sur-mesure pour HUD : remplace tous les <select> natifs
// par un menu flottant obsidienne arrondi, contrasté, avec coche ambre et navigation clavier.
// Rendu via portail dans document.body pour ne jamais être rogné par un conteneur scrollable.
// `multiple` : plusieurs choix cochés, le menu reste ouvert ; `recherche` : un champ filtre la liste.
import { Nom } from "./Menu.tsx";
import { D, Trait } from "./Pictos.tsx";
import { Fragment, useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { clicDehors } from "../lib/clic-dehors.ts";

export type SelectOption = {
  value: string;
  label: string;
  hint?: string;
  disabled?: boolean;
  /** Le titre sous lequel la liste range ce choix ; dit une fois, au premier du groupe. */
  groupe?: string;
  /** La marque devant le titre du groupe. */
  marque?: ReactNode;
  /** Caché derrière « Plus de modèles » tant qu'on ne l'ouvre pas ; le choix fait et la recherche le montrent. */
  plus?: boolean;
};

/** La ligne qui découvre les choix rangés d'un groupe. */
const PLUS = "\0plus:";

type Choix =
  | { multiple?: false; value: string; onChange: (value: string) => void }
  /** `onChange` bascule une valeur ; `plusieurs` suit le nombre quand il y en a au moins deux (« 2 gammes »). */
  | { multiple: true; values: readonly string[]; onChange: (value: string) => void; plusieurs: string };

type Props = Choix & {
  options: SelectOption[];
  /** Nom du champ qui filtre la liste, quand elle est longue. */
  recherche?: string;
  placeholder?: string;
  disabled?: boolean;
  "aria-label"?: string;
  title?: string;
  className?: string;
  menuMinWidth?: number;
  size?: "xs" | "sm" | "md";
  /** Style discret sans bordure (pour la barre de saisie). */
  variant?: "field" | "ghost";
  align?: "left" | "right";
  /** Ce que le bouton montre à la place du choix (des marques, « 2 modèles »). */
  contenu?: ReactNode;
  /** Une phrase au pied de la liste ouverte. */
  pied?: string;
};

const SIZE_CLS = {
  xs: "h-7 rounded-lg px-2.5 text-2xs gap-1.5",
  sm: "h-8 rounded-lg px-2.5 text-xs gap-1.5",
  md: "h-10 rounded-xl px-3 text-sm gap-2",
} as const;

export function Select(props: Props) {
  const {
  onChange,
  options,
  placeholder = "Choisir…",
  disabled = false,
  "aria-label": ariaLabel,
  title,
  className = "",
  menuMinWidth = 176,
  size = "sm",
  variant = "field",
  align = "left",
  recherche,
  contenu,
  pied,
  } = props;
  const coches = props.multiple ? props.values : [props.value];
  const [open, setOpen] = useState(false);
  const [cherche, setCherche] = useState("");
  const id = useId();
  const [deplies, setDeplies] = useState<readonly string[]>([]);
  /** La ligne à montrer après avoir découvert un groupe. */
  const viser = useRef<string | null>(null);
  const [activeIdx, setActiveIdx] = useState(-1);
  const [pos, setPos] = useState<{ top?: number; bottom?: number; left: number; width: number; maxH: number }>({
    top: 0,
    left: 0,
    width: menuMinWidth,
    maxH: 260,
  });
  const btnRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const champRef = useRef<HTMLInputElement>(null);

  const selected = options.find((o) => coches.includes(o.value)) ?? null;
  const dit = props.multiple && props.values.length > 1 ? `${props.values.length} ${props.plusieurs}` : (selected?.label ?? placeholder);
  const q = cherche.trim().toLowerCase();
  const range = (o: SelectOption) => Boolean(o.plus) && !coches.includes(o.value) && !deplies.includes(o.groupe ?? "");
  const vus = q
    ? options.filter((o) => `${o.label} ${o.groupe ?? ""}`.toLowerCase().includes(q))
    : options.flatMap((o, i): SelectOption[] => {
        const vu = range(o) ? [] : [o];
        // Une seule ligne pour tous ceux du groupe, au bout du sien.
        const bout = !options.some((x, j) => j > i && x.groupe === o.groupe) && options.some((x) => range(x) && x.groupe === o.groupe);
        return bout ? [...vu, { value: PLUS + (o.groupe ?? ""), label: "Plus de modèles", groupe: o.groupe, marque: o.marque }] : vu;
      });
  const actif = open && vus[activeIdx] ? `${id}-${activeIdx}` : undefined;

  const fermer = () => {
    setOpen(false);
    setCherche("");
    setDeplies([]);
  };
  const choisir = (v: string) => {
    if (v.startsWith(PLUS)) {
      const groupe = v.slice(PLUS.length);
      viser.current = options.find((o) => range(o) && (o.groupe ?? "") === groupe)?.value ?? null;
      setDeplies((d) => [...d, groupe]);
      return;
    }
    onChange(v);
    // Plusieurs choix : le menu reste ouvert jusqu'à Échap, Tab ou un clic ailleurs.
    if (props.multiple) return;
    fermer();
    btnRef.current?.focus();
  };

  const updatePos = () => {
    const el = btnRef.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const width = Math.min(vw - 16, Math.max(r.width, menuMinWidth));
    const rawLeft = align === "right" ? r.right - width : r.left;
    const left = Math.max(8, Math.min(rawLeft, vw - width - 8));
    const below = vh - r.bottom - 12;
    const above = r.top - 12;
    if (below >= 180 || below >= above) {
      setPos({ top: r.bottom + 6, left, width, maxH: Math.max(120, Math.min(280, below)) });
    } else {
      setPos({ bottom: vh - r.top + 6, left, width, maxH: Math.max(120, Math.min(280, above)) });
    }
  };

  useLayoutEffect(() => {
    if (!open) return;
    updatePos();
    const but = viser.current;
    viser.current = null;
    setActiveIdx(Math.max(0, vus.findIndex((o) => (but !== null ? o.value === but : !props.multiple && o.value === props.value))));
  }, [open, props.multiple ? "" : props.value, vus.length]);
  // Cocher change le libellé du bouton, donc sa place : le menu le suit sans perdre la ligne active.
  useLayoutEffect(() => {
    if (open) updatePos();
  }, [dit]);
  useEffect(() => {
    if (open) champRef.current?.focus();
  }, [open]);
  useEffect(() => {
    if (actif) document.getElementById(actif)?.scrollIntoView({ block: "nearest" });
  }, [actif]);

  useEffect(() => {
    if (!open) return;
    const dehors = clicDehors(() => [btnRef.current, menuRef.current], fermer);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        fermer();
        btnRef.current?.focus();
      } else if (e.key === "Tab") {
        // Le focus revient au bouton d'abord : la tabulation repart de lui, pas du bout de la page.
        fermer();
        btnRef.current?.focus();
      } else if (e.key === "ArrowDown") {
        e.preventDefault();
        setActiveIdx((i) => {
          for (let step = 1; step <= vus.length; step++) {
            const next = (i + step) % vus.length;
            if (!vus[next]?.disabled) return next;
          }
          return i;
        });
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        setActiveIdx((i) => {
          for (let step = 1; step <= vus.length; step++) {
            const next = (i - step + vus.length) % vus.length;
            if (!vus[next]?.disabled) return next;
          }
          return i;
        });
      } else if (e.key === "Enter" || (e.key === " " && !recherche)) {
        // Dans le champ de recherche, l'espace s'écrit.
        e.preventDefault();
        const opt = vus[activeIdx];
        if (opt && !opt.disabled) choisir(opt.value);
      }
    };
    const onScrollOrResize = () => updatePos();
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("resize", onScrollOrResize);
    window.addEventListener("scroll", onScrollOrResize, true);
    return () => {
      dehors();
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("resize", onScrollOrResize);
      window.removeEventListener("scroll", onScrollOrResize, true);
    };
  }, [open, activeIdx, vus, onChange]);

  const baseVariant =
    variant === "ghost"
      ? "border border-transparent bg-transparent text-muted hover:bg-hover hover:text-ink"
      : `border bg-raised text-ink hover:bg-hover ${open ? "border-muted/50" : "border-line"}`;

  return (
    <>
      <button
        ref={btnRef}
        type="button"
        role="combobox"
        aria-expanded={open}
        aria-haspopup="listbox"
        data-coches={(props.multiple && props.values.length) || undefined}
        aria-controls={open ? `${id}-liste` : undefined}
        aria-activedescendant={recherche ? undefined : actif}
        aria-label={props.multiple && ariaLabel && !contenu ? `${ariaLabel} : ${coches.length ? options.filter((o) => coches.includes(o.value)).map((o) => o.label).join(", ") : "sans filtre"}` : ariaLabel}
        title={title ?? (selected ? dit : undefined)}
        disabled={disabled}
        onClick={() => !disabled && (open ? fermer() : setOpen(true))}
        className={`inline-flex min-w-0 items-center justify-between whitespace-nowrap transition-colors focus:outline-none focus-visible:border-muted/50 disabled:cursor-not-allowed disabled:opacity-45 ${SIZE_CLS[size]} ${baseVariant} ${className}`}
      >
        <span className="min-w-0 truncate text-left">{contenu ?? dit}</span>
        <svg
          width="13"
          height="13"
          viewBox="0 0 16 16"
          aria-hidden
          className={`shrink-0 text-muted transition-transform duration-150 ${open ? "rotate-180 text-ink" : ""}`}
        >
          <path d="M4.2 6.2 8 10l3.8-3.8" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>

      {open &&
        createPortal(
          <div
            ref={menuRef}
            data-liste-flottante
            style={{
              position: "fixed",
              top: pos.top,
              bottom: pos.bottom,
              left: pos.left,
              width: pos.width,
              maxHeight: pos.maxH,
            }}
            onMouseDown={(e) => e.stopPropagation()}
            className="z-[90] flex flex-col rounded-xl border border-line bg-raised p-1 shadow-[0_14px_40px_rgba(0,0,0,0.55)] backdrop-blur-md"
          >
            {recherche && (
              <input
                ref={champRef}
                role="combobox"
                aria-expanded
                aria-controls={`${id}-liste`}
                aria-activedescendant={actif}
                aria-autocomplete="list"
                aria-label={recherche}
                placeholder={recherche}
                value={cherche}
                onChange={(e) => setCherche(e.target.value)}
                autoComplete="off"
                spellCheck={false}
                className="mb-1 w-full shrink-0 border-b border-line bg-transparent px-2.5 py-2 text-xs text-ink outline-none placeholder:text-muted max-md:text-base"
              />
            )}
            <div id={`${id}-liste`} role="listbox" aria-label={ariaLabel} aria-multiselectable={props.multiple || undefined} className="min-h-0 overflow-x-hidden overflow-y-auto">
              {vus.map((opt, idx) => {
                const isSelected = coches.includes(opt.value);
                const isActive = idx === activeIdx;
                const titre = opt.groupe && opt.groupe !== vus[idx - 1]?.groupe ? opt.groupe : null;
                const cases = props.multiple && !opt.groupe && !options.some((o) => o.groupe);
                return (
                  <Fragment key={opt.value + "::" + idx}>
                  {titre && (
                    <div role="presentation" className="mt-1 flex items-center gap-[7px] border-t border-line px-2.5 pt-2 pb-1 text-2xs text-muted">
                      {opt.marque}
                      {titre}
                    </div>
                  )}
                  <button
                    id={`${id}-${idx}`}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    disabled={opt.disabled}
                    onMouseEnter={() => setActiveIdx(idx)}
                    onClick={() => !opt.disabled && choisir(opt.value)}
                    className={`flex w-full items-center justify-between gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${props.multiple ? "max-md:min-h-11" : ""} ${
                      isSelected && !cases
                        ? "bg-sel/90 font-medium text-ink"
                        : isActive
                          ? "bg-hover text-ink"
                          : "text-ink/85 hover:bg-hover"
                    }`}
                  >
                    {cases && (
                      <span aria-hidden className={`grid h-[15px] w-[15px] shrink-0 place-items-center rounded-[5px] ${isSelected ? "bg-ink text-bg" : "shadow-[inset_0_0_0_1.5px_var(--muted)]"}`}>
                        {isSelected && <Coche taille={11} />}
                      </span>
                    )}
                    <span className="min-w-0 flex-1">
                      <Nom className="block">{opt.label}</Nom>
                      {opt.hint && !cases && <Nom className="mt-0.5 block text-2xs text-muted">{opt.hint}</Nom>}
                    </span>
                    {opt.hint && cases && <span className="shrink-0 text-2xs text-muted tabular-nums">{opt.hint}</span>}
                    {opt.value.startsWith(PLUS) && <Trait d={D.droite} taille={11} className="rotate-90 text-muted" />}
                    {isSelected && !cases && <Coche taille={14} className="shrink-0 text-accent-text" />}
                  </button>
                  </Fragment>
                );
              })}
            </div>
            {vus.length === 0 && (
              <p role="status" className="px-2.5 py-2 text-xs text-muted">
                Aucun résultat.
              </p>
            )}
            {pied && <p className="shrink-0 border-t border-line px-2.5 py-2 text-2xs text-muted">{pied}</p>}
          </div>,
          document.body,
        )}
    </>
  );
}

function Coche({ taille, className }: { taille: number; className?: string }) {
  return (
    <svg width={taille} height={taille} viewBox="0 0 16 16" aria-hidden className={className}>
      <path d="M3.5 8.5 6.5 11.5 12.5 4.5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
