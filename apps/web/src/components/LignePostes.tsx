// La ligne qui dit quel poste est affiché et en change (forme de Designer, choisie par l'humain le 30/12/2026) : elle
// remplace la barre Tous / Local / poste. Son menu porte tous les postes, « Ajouter » et « Gérer ».
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { clicDehors } from "../lib/clic-dehors.ts";
import { dansFenetre } from "../lib/place-menu.ts";
import { MOT_LIEN, TON_LIEN, type LienPoste } from "../lib/postes.ts";
import { choisirPoste, sonder, useLiens, usePostes, useSonde, useVueTous } from "../lib/postes-magasin.ts";
import { usePick } from "../lib/store.ts";
import { suivreBouton } from "../lib/suit-bouton.ts";
import { IconePoste, IconePostes } from "./MarquePoste.tsx";
import { Nom } from "./Menu.tsx";
import { D, M, Trait } from "./Pictos.tsx";

export const Point = ({ lien }: { lien: LienPoste }) => <span aria-hidden className={`h-1.5 w-1.5 shrink-0 rounded-full ${TON_LIEN[lien]}`} />;

/** `tous` : cette page sait montrer tous les postes à la fois. */
export function LignePostes({ tous: offreTous, className = "" }: { tous: boolean; className?: string }) {
  const { remoteHosts, activeHostId, set, nomIci } = usePick("remoteHosts", "activeHostId", "set", "nomIci");
  const vueTous = useVueTous() && offreTous;
  const liens = useLiens();
  const [ouvert, setOuvert] = useState(false);
  const btn = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  useSonde();
  const fermer = (rendre = false) => {
    setOuvert(false);
    if (rendre) btn.current?.focus();
  };
  useLayoutEffect(() => {
    if (!ouvert || !menu.current || !btn.current) return;
    const b = btn.current.getBoundingClientRect();
    menu.current.style.left = `${dansFenetre(b.left, menu.current.offsetWidth, window.innerWidth)}px`;
    menu.current.style.top = `${dansFenetre(b.bottom + 4, menu.current.offsetHeight, window.innerHeight)}px`;
  }, [ouvert, remoteHosts.length]);
  useEffect(() => {
    if (!ouvert) return;
    sonder();
    const partir = () => fermer();
    const dehors = clicDehors(() => [menu.current, btn.current], partir);
    const touche = (e: KeyboardEvent) => {
      const lignes = [...(menu.current?.querySelectorAll<HTMLButtonElement>("button") ?? [])];
      const i = lignes.indexOf(document.activeElement as HTMLButtonElement);
      const va: Record<string, number> = { ArrowDown: i + 1, ArrowUp: i < 0 ? -1 : i - 1, Home: 0, End: -1 };
      if (e.key in va) {
        e.preventDefault();
        lignes[(va[e.key]! + lignes.length) % lignes.length]?.focus();
      } else if (e.key === "Escape") fermer(true);
      else if (e.key === "Tab") fermer();
    };
    window.addEventListener("keydown", touche);
    window.addEventListener("resize", partir);
    const lacher = suivreBouton(() => btn.current, partir);
    (menu.current?.querySelector<HTMLButtonElement>('[aria-checked="true"]') ?? menu.current?.querySelector("button"))?.focus();
    return () => {
      dehors();
      window.removeEventListener("keydown", touche);
      window.removeEventListener("resize", partir);
      lacher();
    };
  }, [ouvert]);

  const affiche = remoteHosts.find((h) => h.id === activeHostId);
  const nom = vueTous ? "Tous les postes" : (affiche?.name ?? nomIci);
  // Sous « Tous les postes », chaque bloc dit déjà le sien.
  const muets = vueTous ? [] : remoteHosts.filter((h) => h.id !== activeHostId && liens[h.id] === "muet");
  const faire = (f: () => void) => () => {
    fermer(true);
    f();
  };
  const ligne = (cle: string, icone: ReactNode, mot: string, run: () => void, choix?: { coche: boolean; lien?: LienPoste }) => (
    <button
      key={cle}
      type="button"
      role={choix ? "menuitemradio" : "menuitem"}
      aria-checked={choix?.coche}
      onClick={faire(run)}
      className={`flex min-h-[34px] w-full items-center gap-2.5 rounded-lg px-2.5 text-left text-sm hover:bg-hover focus-visible:bg-hover focus-visible:outline-none max-md:min-h-11 max-md:text-base ${choix?.coche ? "bg-sel font-medium" : ""}`}
    >
      <span className="shrink-0 text-muted">{icone}</span>
      <Nom>{mot}</Nom>
      {choix?.lien && MOT_LIEN[choix.lien] && (
        <span className="inline-flex shrink-0 items-center gap-1.5 text-xs text-muted">
          <Point lien={choix.lien} />
          {MOT_LIEN[choix.lien]}
        </span>
      )}
      {choix?.coche && <Trait d={D.ok} taille={14} className="text-muted" />}
    </button>
  );
  return (
    <div data-ligne-postes className={`flex min-w-0 items-center gap-2 ${className}`}>
      <button
        ref={btn}
        type="button"
        onClick={() => (ouvert ? fermer() : setOuvert(true))}
        aria-haspopup="menu"
        aria-expanded={ouvert}
        aria-label={`Poste affiché : ${nom}`}
        title={nom}
        className={`flex h-[34px] min-w-0 items-center gap-2 rounded-lg px-2.5 text-sm font-semibold text-ink hover:bg-hover max-md:h-11 max-md:text-base ${ouvert ? "bg-hover" : ""}`}
      >
        {vueTous ? <IconePostes taille={15} className="text-muted" /> : <IconePoste distant={Boolean(affiche)} taille={15} className="text-muted" />}
        <span className="min-w-0 truncate">{nom}</span>
        {!vueTous && affiche && <Point lien={liens[affiche.id] ?? "inconnu"} />}
        <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden className="shrink-0 text-muted">
          <path d="M2 3.5 5 6.5 8 3.5" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>
      {muets.length > 0 && (
        // Un seul : on y va. Plusieurs : le menu les montre.
        <button type="button" onClick={() => (muets.length === 1 ? choisirPoste(muets[0]!.id) : setOuvert(true))} className="ml-auto flex h-[34px] max-w-[50%] min-w-0 shrink items-center gap-1.5 rounded-lg px-2.5 text-xs text-muted hover:bg-hover hover:text-ink max-md:h-11 max-md:text-sm">
          <Point lien="muet" />
          <span className="min-w-0 truncate">{muets.length === 1 ? `${muets[0]!.name} muet` : `${muets.length} postes muets`}</span>
        </button>
      )}
      {ouvert && (
        <div ref={menu} role="menu" aria-label="Changer de poste" className="fixed z-50 max-h-[calc(100dvh-16px)] w-[248px] max-w-[calc(100vw-16px)] overflow-y-auto rounded-xl border border-line bg-raised p-1 shadow-lg max-md:w-[280px]">
          {offreTous && remoteHosts.length > 0 && ligne("tous", <IconePostes taille={15} />, "Tous les postes", () => usePostes.getState().choisirTous(true), { coche: vueTous })}
          {ligne("local", <IconePoste distant={false} taille={15} />, nomIci, () => choisirPoste(null), { coche: !vueTous && !affiche })}
          {remoteHosts.map((h) => ligne(h.id, <IconePoste distant taille={15} />, h.name, () => choisirPoste(h.id), { coche: !vueTous && h.id === activeHostId, lien: liens[h.id] ?? "inconnu" }))}
          <div className="mx-2.5 my-1 border-t border-line/70" />
          {ligne("ajouter", <Trait d={M.plus} taille={15} />, "Ajouter un poste", () => set({ sheet: "settings_remote", ajouterPoste: true }))}
          {remoteHosts.length > 0 && ligne("gerer", <Trait d={M.reglages} taille={15} />, "Gérer les postes", () => set({ sheet: "settings_remote" }))}
        </div>
      )}
    </div>
  );
}
