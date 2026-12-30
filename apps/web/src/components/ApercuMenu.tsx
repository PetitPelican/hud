// Les menus du panneau d'aperçu (titre et « … ») : des gestes, des coches, des sous-menus et, en bas, ce qu'on
// consulte sans cliquer. Au clavier : flèches, Début, Fin, droite et gauche pour les sous-menus, Échap.
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { placeMenu } from "../lib/place-menu.ts";
import { LIGNE, Nom, SousListe } from "./Menu.tsx";
import { D, Trait } from "./Pictos.tsx";

export type Entree =
  | { sep: string; seulTelephone?: boolean }
  | { note: ReactNode }
  | {
      label: string;
      /** Le tracé du pictogramme ; sans lui, la ligne garde sa place pour rester alignée. */
      icone?: string;
      kbd?: string;
      run?: () => void;
      /** Une case (ou un choix parmi d'autres avec `choix`). */
      coche?: boolean;
      choix?: boolean;
      /** Le menu reste ouvert après le geste. */
      reste?: boolean;
      sub?: Entree[];
      /** Appelé à l'ouverture du sous-menu (lire les titres affichés). */
      ouvrir?: () => void;
      contexte?: (e: React.MouseEvent) => void;
      retrait?: number;
      seulTelephone?: boolean;
    };

const ligne = `${LIGNE} min-h-[34px] rounded-lg py-1.5 pr-2.5 pointer-coarse:min-h-11`;

export function ApercuMenu({ label, ancre, entrees, fermer }: { label: string; ancre: RefObject<HTMLButtonElement | null>; entrees: Entree[]; fermer: () => void }) {
  const [sous, setSous] = useState<string | null>(null);
  const cadre = useRef<HTMLDivElement>(null);
  const ouvreuse = useRef<HTMLButtonElement>(null);
  const viser = useRef(false);

  useLayoutEffect(() => {
    const el = cadre.current;
    if (!el || !ancre.current) return;
    const p = placeMenu(ancre.current.getBoundingClientRect(), { w: el.offsetWidth, h: el.offsetHeight }, { w: window.innerWidth, h: window.innerHeight });
    el.style.left = `${p.left}px`;
    el.style.top = `${p.top}px`;
  });

  useEffect(() => {
    // La première ligne montrée : « Copier » n'existe qu'au téléphone.
    [...(cadre.current?.querySelectorAll<HTMLButtonElement>("[role^=menuitem]") ?? [])].find((l) => l.offsetParent !== null)?.focus();
  }, []);

  // Ouvert au clavier : la main va sur la première ligne du sous-menu.
  useEffect(() => {
    if (!sous || !viser.current) return;
    viser.current = false;
    cadre.current?.querySelector<HTMLButtonElement>("[role=menu] [role^=menuitem]")?.focus();
  }, [sous]);

  useEffect(() => {
    const dehors = (e: MouseEvent) => {
      const t = e.target as Node;
      if (!cadre.current?.contains(t) && !ancre.current?.contains(t)) fermer();
    };
    // En capture : Échap ferme le menu avant que le panneau ne le voie.
    const touche = (e: KeyboardEvent) => {
      const racine = cadre.current;
      if (!racine) return;
      const actif = document.activeElement as HTMLElement | null;
      const menu = (actif && racine.contains(actif) ? actif.closest("[role=menu]") : null) ?? racine;
      const lignes = [...menu.querySelectorAll<HTMLButtonElement>("[role^=menuitem]")].filter((l) => l.closest("[role=menu]") === menu && l.offsetParent !== null);
      const i = lignes.indexOf(actif as HTMLButtonElement);
      const aller = (j: number) => {
        e.preventDefault();
        lignes[(j + lignes.length) % lignes.length]?.focus();
      };
      const replier = () => {
        e.preventDefault();
        setSous(null);
        ouvreuse.current?.focus();
      };
      if (e.key === "Escape") {
        if (sous) return replier();
        e.preventDefault();
        fermer();
        ancre.current?.focus();
      } else if (e.key === "Tab") fermer();
      else if (e.key === "ArrowDown") aller(i + 1);
      else if (e.key === "ArrowUp") aller(i < 0 ? -1 : i - 1);
      else if (e.key === "Home") aller(0);
      else if (e.key === "End") aller(-1);
      else if (e.key === "ArrowRight" && actif?.getAttribute("aria-haspopup") === "menu") {
        e.preventDefault();
        viser.current = true;
        actif.click();
      } else if (e.key === "ArrowLeft" && menu !== racine) replier();
    };
    // La page cliquée dans son cadre isolé ne dit rien à la fenêtre, sinon qu'elle perd la main.
    window.addEventListener("blur", fermer);
    window.addEventListener("resize", fermer);
    window.addEventListener("mousedown", dehors);
    window.addEventListener("keydown", touche, true);
    return () => {
      window.removeEventListener("blur", fermer);
      window.removeEventListener("resize", fermer);
      window.removeEventListener("mousedown", dehors);
      window.removeEventListener("keydown", touche, true);
    };
  }, [sous, fermer, ancre]);

  const rendre = (liste: Entree[]) =>
    liste.map((x, i) => {
      if ("sep" in x) return <div key={x.sep} className={`my-1 border-t border-line ${x.seulTelephone ? "md:hidden" : ""}`} />;
      if ("note" in x) return <div key="note" className="px-2.5 pt-1.5 pb-[7px] text-xs break-all text-muted">{x.note}</div>;
      const ouvert = Boolean(x.sub) && sous === x.label;
      const coche = x.coche !== undefined;
      return (
        <div key={`${i} ${x.label}`} className={x.seulTelephone ? "md:hidden" : ""} onMouseEnter={x.sub ? () => (x.ouvrir?.(), setSous(x.label)) : undefined}>
          <button
            ref={ouvert ? ouvreuse : undefined}
            type="button"
            role={coche ? (x.choix ? "menuitemradio" : "menuitemcheckbox") : "menuitem"}
            aria-checked={coche ? x.coche : undefined}
            aria-haspopup={x.sub ? "menu" : undefined}
            aria-expanded={x.sub ? ouvert : undefined}
            onContextMenu={x.contexte}
            onClick={(e) => {
              e.stopPropagation();
              if (x.sub) {
                x.ouvrir?.();
                return setSous(x.label);
              }
              x.run?.();
              // Un réglage se coche sans refermer : on en change souvent plusieurs.
              if (!x.reste) {
                fermer();
                ancre.current?.focus();
              }
            }}
            style={x.retrait ? { paddingLeft: `${x.retrait + 10}px` } : undefined}
            className={`${ligne} ${ouvert ? "bg-hover" : ""}`}
          >
            {x.icone ? <Trait d={x.icone} className="text-muted" trait={x.icone === POINTS ? 2.4 : undefined} /> : <span aria-hidden className="w-4 shrink-0" />}
            <Nom>{x.label}</Nom>
            {x.kbd && <kbd className="shrink-0 font-sans text-2xs text-muted">{x.kbd}</kbd>}
            {coche && <span className="grid w-4 shrink-0 place-items-center">{x.coche && <Trait d={D.ok} />}</span>}
            {x.sub && <Trait d={D.droite} taille={12} className="text-muted" />}
          </button>
          {ouvert && (
            <SousListe ligne={ouvreuse} label={x.label} className="min-w-48 text-[13px]">
              {rendre(x.sub!)}
            </SousListe>
          )}
        </div>
      );
    });

  return (
    <div ref={cadre} role="menu" aria-label={label} className="fixed z-50 max-h-[calc(100dvh-16px)] w-max min-w-[236px] max-w-[min(20rem,calc(100vw-16px))] overflow-x-hidden overflow-y-auto rounded-xl border border-line bg-raised p-[5px] text-[13px] text-ink shadow-[0_12px_32px_rgb(0_0_0/0.28)]">
      {rendre(entrees)}
    </div>
  );
}

/** Le pictogramme « … » se trace plus épais que les autres. */
export const POINTS = "M3.5 8h.01M8 8h.01M12.5 8h.01";
