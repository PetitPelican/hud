// Barre d'onglets commune en tête du panneau de droite :
// bascule en un clic entre Suivi, Fichiers (arborescence), Modifications (diff),
// Git et Terminal, plus Plan quand l'agent en tient un. Des pictogrammes : le nom paraît au survol et au clavier.
import { useState } from "react";
import { D, Trait } from "./Pictos.tsx";
import "../git.css";
import { bornePanneau, CLE_LARGEUR, lisLargeur, VAR_LARGEUR } from "../lib/largeur.ts";
import { usePick, useStore, type Panel } from "../lib/store.ts";
import { pastille } from "../lib/questions.ts";
import { usePlan } from "../lib/plan-projet.ts";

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

/** `aide` : l'identifiant que l'aide de l'app sait montrer. */
const RIGHT_TABS: { id: Exclude<Panel, null | "file">; label: string; trace: string; aide?: string }[] = [
  { id: "rail", label: "Suivi", aide: "suivi", trace: "M2.6 4.2l1.1 1.1 1.9-2.2M8 4.3h5.4M2.6 10.4l1.1 1.1 1.9-2.2M8 10.5h5.4" },
  { id: "plan", label: "Plan", trace: "M3 14V2.6M3 3.2h8.4l-1.8 2.7 1.8 2.7H3" },
  { id: "files", label: "Fichiers", aide: "fichiers", trace: "M2.2 12.8V3.4h4l1.5 1.8h6.1v7.6z" },
  { id: "diff", label: "Fichiers modifiés", aide: "modifications", trace: "M4 2.4h5.2L12.4 5.6v8H4zM8.2 6v3.4M6.5 7.7h3.4M6.5 11.3h3.4" },
  { id: "git", label: "Git", aide: "git", trace: "M4.8 5.4v5.2M11.4 6.6c0 2.6-6.6 1.6-6.6 4M3.2 3.8a1.6 1.6 0 1 0 3.2 0 1.6 1.6 0 1 0-3.2 0M3.2 12.2a1.6 1.6 0 1 0 3.2 0 1.6 1.6 0 1 0-3.2 0M9.8 5a1.6 1.6 0 1 0 3.2 0 1.6 1.6 0 1 0-3.2 0" },
  { id: "terminal", label: "Terminal", aide: "terminal", trace: "M2 3h12v10H2zM4.8 6l2 2-2 2M8.4 10.2h2.8" },
];

/** L'onglet qu'on vient de cliquer tait son nom jusqu'à ce que la souris le quitte. Hors du composant : le panneau change, la barre est remontée sous la souris. */
let cliqueSous: string | null = null;

export function RightPanelBar({ active, onClose }: { active: Exclude<Panel, null | "file">; onClose: () => void }) {
  const { set, voirParallele, activeId, openTerminal, terminals } = usePick("set", "voirParallele", "activeId", "openTerminal", "terminals");

  // Le point de l'onglet Suivi, où sont les questions : ambre tant que l'agent attend, gris quand tout est de côté.
  const point = useStore((s) => pastille((activeId && s.timelines[activeId]?.asks) || [], s.sentAsks));

  // L'onglet n'existe que si un plan existe : on le redemande de loin en loin.
  const aPlan = Boolean(usePlan(activeId, null, 15_000)?.plans.length);

  const [efface, setEfface] = useState(cliqueSous);
  const taire = (id: string | null) => setEfface((cliqueSous = id));

  const pick = (id: Exclude<Panel, null | "file">) => {
    taire(id);
    if (id === "terminal" && activeId) {
      const list = terminals[activeId] ?? [];
      if (list.length === 0) {
        void openTerminal(activeId);
        return;
      }
    }
    // « Suivi », sur le détail d'un sous-agent : retour au suivi.
    if (id === "rail") voirParallele(null);
    else set({ panel: id });
  };

  return (
    <div className="bar flex h-14 shrink-0 items-center gap-0.5 border-b border-line pr-2 pl-2.5">
      <div role="tablist" aria-label="Panneaux de droite" className="go">
        {RIGHT_TABS.filter((t) => t.id !== "plan" || aPlan || active === "plan").map((t) => (
          <button key={t.id} type="button" role="tab" aria-selected={active === t.id} aria-label={t.id === "rail" && point ? `Suivi : ${point === "attend" ? "une question attend ta réponse" : "des questions mises de côté"}` : t.label} data-n={t.label} data-aide={t.aide} data-efface={efface === t.id || undefined} onClick={() => pick(t.id)} onPointerEnter={() => efface !== t.id && taire(null)} onPointerLeave={() => taire(null)} onBlur={() => taire(null)}>
            <svg width="18" height="18" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth={1.4} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
              <path d={t.trace} />
            </svg>
            {t.id === "rail" && point && <i aria-hidden className={`absolute right-1.5 top-1 h-2 w-2 rounded-full ${point === "attend" ? "bg-accent" : "bg-muted"}`} />}
          </button>
        ))}
      </div>
      <button type="button" onClick={onClose} aria-label="Fermer la barre" title="Fermer" className="grid h-[30px] w-[30px] shrink-0 place-items-center rounded-lg text-muted hover:bg-hover hover:text-ink max-sm:h-9 max-sm:w-9 pointer-coarse:h-11 pointer-coarse:w-11">
        <Trait d={D.non} />
      </button>
    </div>
  );
}
