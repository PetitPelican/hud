// Menu déroulant sur-mesure pour HUD : remplace tous les <select> natifs
// par un menu flottant obsidienne arrondi, contrasté, avec coche ambre et navigation clavier.
// Rendu via portail dans document.body pour ne jamais être rogné par un conteneur scrollable.
import { Nom } from "./Menu.tsx";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

export type SelectOption = {
  value: string;
  label: string;
  hint?: string;
  disabled?: boolean;
};

type Props = {
  value: string;
  onChange: (value: string) => void;
  options: SelectOption[];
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
};

const SIZE_CLS = {
  xs: "h-7 rounded-lg px-2.5 text-2xs gap-1.5",
  sm: "h-8 rounded-lg px-2.5 text-xs gap-1.5",
  md: "h-10 rounded-xl px-3 text-sm gap-2",
} as const;

export function Select({
  value,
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
}: Props) {
  const [open, setOpen] = useState(false);
  const [activeIdx, setActiveIdx] = useState(-1);
  const [pos, setPos] = useState<{ top?: number; bottom?: number; left: number; width: number; maxH: number }>({
    top: 0,
    left: 0,
    width: menuMinWidth,
    maxH: 260,
  });
  const btnRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const selected = options.find((o) => o.value === value) ?? null;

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
    const idx = Math.max(0, options.findIndex((o) => o.value === value));
    setActiveIdx(idx);
  }, [open, value, options.length]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (btnRef.current?.contains(target) || menuRef.current?.contains(target)) return;
      setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        setOpen(false);
        btnRef.current?.focus();
      } else if (e.key === "ArrowDown") {
        e.preventDefault();
        setActiveIdx((i) => {
          for (let step = 1; step <= options.length; step++) {
            const next = (i + step) % options.length;
            if (!options[next]?.disabled) return next;
          }
          return i;
        });
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        setActiveIdx((i) => {
          for (let step = 1; step <= options.length; step++) {
            const next = (i - step + options.length) % options.length;
            if (!options[next]?.disabled) return next;
          }
          return i;
        });
      } else if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        const opt = options[activeIdx];
        if (opt && !opt.disabled) {
          onChange(opt.value);
          setOpen(false);
          btnRef.current?.focus();
        }
      }
    };
    const onScrollOrResize = () => updatePos();
    window.addEventListener("mousedown", onDown, true);
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("resize", onScrollOrResize);
    window.addEventListener("scroll", onScrollOrResize, true);
    return () => {
      window.removeEventListener("mousedown", onDown, true);
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("resize", onScrollOrResize);
      window.removeEventListener("scroll", onScrollOrResize, true);
    };
  }, [open, activeIdx, options, onChange]);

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
        aria-label={ariaLabel}
        title={title ?? selected?.label}
        disabled={disabled}
        onClick={() => !disabled && setOpen((v) => !v)}
        className={`inline-flex min-w-0 items-center justify-between whitespace-nowrap transition-colors focus:outline-none focus-visible:border-muted/50 disabled:cursor-not-allowed disabled:opacity-45 ${SIZE_CLS[size]} ${baseVariant} ${className}`}
      >
        <span className="min-w-0 truncate text-left">{selected ? selected.label : placeholder}</span>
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
            role="listbox"
            aria-label={ariaLabel}
            style={{
              position: "fixed",
              top: pos.top,
              bottom: pos.bottom,
              left: pos.left,
              width: pos.width,
              maxHeight: pos.maxH,
            }}
            onMouseDown={(e) => e.stopPropagation()}
            className="z-[90] overflow-x-hidden overflow-y-auto rounded-xl border border-line bg-raised p-1 shadow-[0_14px_40px_rgba(0,0,0,0.55)] backdrop-blur-md"
          >
            {options.map((opt, idx) => {
              const isSelected = opt.value === value;
              const isActive = idx === activeIdx;
              return (
                <button
                  key={opt.value + "::" + idx}
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  disabled={opt.disabled}
                  onMouseEnter={() => setActiveIdx(idx)}
                  onClick={() => {
                    if (opt.disabled) return;
                    onChange(opt.value);
                    setOpen(false);
                  }}
                  className={`flex w-full items-center justify-between gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${
                    isSelected
                      ? "bg-sel/90 font-medium text-ink"
                      : isActive
                        ? "bg-hover text-ink"
                        : "text-ink/85 hover:bg-hover"
                  }`}
                >
                  <span className="min-w-0 flex-1">
                    <Nom className="block">{opt.label}</Nom>
                    {opt.hint && <Nom className="mt-0.5 block text-2xs text-muted">{opt.hint}</Nom>}
                  </span>
                  {isSelected && (
                    <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden className="shrink-0 text-accent-text">
                      <path d="M3.5 8.5 6.5 11.5 12.5 4.5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                  )}
                </button>
              );
            })}
          </div>,
          document.body,
        )}
    </>
  );
}
