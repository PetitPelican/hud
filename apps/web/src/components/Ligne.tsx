// La ligne discrète du fil : tout ce qui n'est ni une parole ni un livrable (Designer, `fil-pro`, section 2).
import { useState, type ReactNode } from "react";
import { D, Trait } from "./Pictos.tsx";

const LIGNE = "flex w-fit min-h-7 max-w-full gap-2.5 rounded-md text-left text-[14px] leading-5 text-muted max-md:min-h-10 max-md:text-[15px]";
/** Sur une ligne coupée ou à la ligne : à plusieurs lignes, les pictogrammes restent face à la première. */
const FORME = { coupee: "items-center", renvoi: "items-start py-1 max-md:py-2.5" };

export function Ligne({ d, children, detail, ouvert, basculer, ton = "", renvoi = false }: {
  /** Le tracé du pictogramme. */
  d: string;
  children: ReactNode;
  /** Ce qui se déplie ; rien : ni chevron ni geste. */
  detail?: ReactNode;
  /** Tenu par l'appelant quand un réglage l'ouvre d'office. */
  ouvert?: boolean;
  basculer?: () => void;
  ton?: string;
  /** Le texte va à la ligne au lieu de se couper : une question et sa réponse, les comptes des gestes (un échec ne se perd pas). */
  renvoi?: boolean;
}) {
  const [libre, setLibre] = useState(false);
  const on = ouvert ?? libre;
  const contenu = (
    <>
      <Trait d={d} className={`${ton} ${renvoi ? "mt-0.5" : ""}`} />
      <span className={`min-w-0 ${renvoi ? "[overflow-wrap:anywhere]" : "truncate"}`}>{children}</span>
      {detail !== undefined && <Trait d={D.droite} taille={11} trait={1.8} className={`opacity-70 transition-transform motion-reduce:transition-none ${renvoi ? "mt-[5px]" : ""} ${on ? "rotate-90" : ""}`} />}
    </>
  );
  return (
    <>
      {detail !== undefined ? (
        <button type="button" aria-expanded={on} onClick={() => (basculer ? basculer() : setLibre(!on))} className={`${LIGNE} ${FORME[renvoi ? "renvoi" : "coupee"]} hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent`}>
          {contenu}
        </button>
      ) : (
        <div className={`${LIGNE} ${FORME[renvoi ? "renvoi" : "coupee"]}`}>{contenu}</div>
      )}
      {detail !== undefined && on && <div className="mt-1.5 mb-1 w-full min-w-0">{detail}</div>}
    </>
  );
}
