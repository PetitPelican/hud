// Barre d'onglets commune en tête du panneau de droite :
// bascule en un clic entre Détails (suivi/parcours), Fichiers (arborescence),
// Modifications (diff Git) et Terminal — façon barre droite Claude Desktop.
import { useState } from "react";
import { bornePanneau, CLE_LARGEUR, lisLargeur, VAR_LARGEUR } from "../lib/largeur.ts";
import { useStore, type Panel } from "../lib/store.ts";

/** La largeur du panneau de droite sur grand écran : la même pour Suivi, Fichiers, Diff et Terminal, pour qu'il ne bouge pas quand on change de section. Réglée à la souris (variable CSS posée sur la page), sinon celle d'origine. */
export const LARGEUR_PANNEAU = "lg:w-[var(--panneau-w,min(26rem,36vw))] lg:max-w-[70vw]";

/** Pose la largeur gardée sur la page, avant le premier affichage : les quatre sections la lisent. */
export function appliqueLargeurGardee(): void {
  try {
    const n = lisLargeur(localStorage.getItem(CLE_LARGEUR));
    if (n !== null) document.documentElement.style.setProperty(VAR_LARGEUR, `${bornePanneau(n, window.innerWidth)}px`);
  } catch {
    /* stockage fermé : largeur d'origine */
  }
}

/** La poignée du bord gauche du panneau : glisser règle la largeur des quatre sections à la fois ; double-clic la remet d'origine. */
export function PoigneePanneau() {
  const [glisse, setGlisse] = useState(false);
  const pose = (x: number): number => {
    const w = bornePanneau(window.innerWidth - x, window.innerWidth);
    document.documentElement.style.setProperty(VAR_LARGEUR, `${w}px`);
    return w;
  };
  const debut = (e: React.MouseEvent) => {
    e.preventDefault();
    setGlisse(true);
    const bouge = (ev: MouseEvent) => void pose(ev.clientX);
    const fin = (ev: MouseEvent) => {
      const w = pose(ev.clientX);
      try {
        localStorage.setItem(CLE_LARGEUR, String(w));
      } catch {
        /* stockage fermé : la largeur vaut pour cette ouverture seulement */
      }
      setGlisse(false);
      window.removeEventListener("mousemove", bouge);
      window.removeEventListener("mouseup", fin);
    };
    window.addEventListener("mousemove", bouge);
    window.addEventListener("mouseup", fin);
  };
  const origine = () => {
    document.documentElement.style.removeProperty(VAR_LARGEUR);
    try {
      localStorage.removeItem(CLE_LARGEUR);
    } catch {
      /* rien à oublier */
    }
  };
  return (
    <>
      {glisse && <div className="fixed inset-0 z-50 cursor-col-resize" />}
      <div
        role="separator"
        aria-orientation="vertical"
        aria-label="Ajuster la largeur du panneau de droite"
        title="Glisser pour ajuster la largeur (double-clic pour la largeur d'origine)"
        onMouseDown={debut}
        onDoubleClick={origine}
        className="absolute inset-y-0 left-0 z-10 hidden w-1.5 -translate-x-1/2 cursor-col-resize transition-colors hover:bg-accent/50 lg:block"
      />
    </>
  );
}

const RIGHT_TABS: { id: Exclude<Panel, null | "file">; label: string; title: string; icon: string }[] = [
  {
    id: "rail",
    label: "Suivi",
    title: "Suivi, parcours, contexte et résultats",
    icon: "M3 4.5h10M3 8h7M3 11.5h5",
  },
  {
    id: "files",
    label: "Fichiers",
    title: "Explorateur de fichiers (Ctrl+Maj+F)",
    icon: "M2.5 4h4l1.4 1.6h5.6v6.9h-11V4z",
  },
  {
    id: "diff",
    label: "Diff",
    title: "Modifications Git (Ctrl+Maj+D)",
    icon: "M4.5 3.5v9M2.5 6h4M9.5 6h4M9.5 10h4",
  },
  {
    id: "terminal",
    label: "Terminal",
    title: "Terminal intégré (Ctrl+`)",
    icon: "M3 4.5 6.5 8 3 11.5M8 11.5h5",
  },
];

export function RightPanelBar({ active, onClose }: { active: Exclude<Panel, null | "file">; onClose: () => void }) {
  const { set, activeId, openTerminal, terminals } = useStore();

  const pick = (id: Exclude<Panel, null | "file">) => {
    if (id === "terminal" && activeId) {
      const list = terminals[activeId] ?? [];
      if (list.length === 0) {
        void openTerminal(activeId);
        return;
      }
    }
    set({ panel: id });
  };

  return (
    <div className="bar flex shrink-0 items-center gap-1 border-b border-line px-2 py-2">
      <div role="tablist" aria-label="Panneaux de droite" className="flex min-w-0 flex-1 items-center gap-0.5">
        {RIGHT_TABS.map((t) => {
          const on = active === t.id;
          return (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={on}
              title={t.title}
              onClick={() => pick(t.id)}
              className={`inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-2xs font-medium transition-all ${
                on
                  ? "border border-transparent bg-sel text-accent-text"
                  : "border border-transparent text-muted hover:bg-hover hover:text-ink"
              }`}
            >
              <svg width="13" height="13" viewBox="0 0 16 16" aria-hidden className="shrink-0">
                <path d={t.icon} fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
              <span className="truncate">{t.label}</span>
            </button>
          );
        })}
      </div>
      <button
        type="button"
        onClick={onClose}
        aria-label="Fermer le panneau de droite"
        title="Fermer"
        className="grid h-7 w-7 shrink-0 place-items-center rounded-lg text-muted hover:bg-hover hover:text-ink"
      >
        ×
      </button>
    </div>
  );
}
