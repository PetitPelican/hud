// « n » + « Aide » : en bas à droite de la colonne de conversation, en haut au téléphone. La carte suit.
import { lazy, Suspense } from "react";
import { useAide, useConversation } from "../../lib/aide.ts";
import { LettreN } from "./LettreN.tsx";
import { useBlocage } from "./useBlocage.ts";
import "./bouton.css";

const Carte = lazy(async () => ({ default: (await import("./CarteAide.tsx")).CarteAide }));

/** `seul` : la lettre sans le mot, quand la place manque ; le nom reste dit. */
export function BoutonAide({ className = "", seul = false }: { className?: string; seul?: boolean }) {
  const ouverte = useAide((a) => a.ouverte);
  const attente = useConversation((a) => a.courante.attente);
  const { blocage } = useBlocage(false);
  return (
    <button type="button" data-bouton-aide aria-label={seul ? "Aide" : undefined} aria-expanded={ouverte} onClick={() => (ouverte ? useAide.getState().fermer() : useAide.getState().ouvrir())} className={`inline-flex shrink-0 items-center gap-1.5 font-medium ${className}`}>
      <LettreN pense={attente} gris={Boolean(blocage)} />
      {!seul && <span>Aide</span>}
    </button>
  );
}

/**
 * Le coin de la colonne : le bouton flotte quand elle est large, et prend sa propre ligne quand elle est
 * étroite, pour ne couvrir ni la saisie ni les choix placés dessous.
 */
export function CoinAide() {
  const ouverte = useAide((a) => a.ouverte);
  return (
    <div className="@container relative shrink-0">
      <div className="flex justify-end px-3 pb-2 max-md:hidden @min-[1000px]:absolute @min-[1000px]:right-[18px] @min-[1000px]:bottom-4 @min-[1000px]:p-0">
        <BoutonAide className="h-[34px] rounded-[10px] border border-line bg-raised pr-3 pl-2.5 text-ink hover:bg-hover" />
      </div>
      {ouverte && (
        <Suspense fallback={null}>
          {/* La carte monte au-dessus d'une demande d'accord ; sa place vide, elle, ne doit pas en avaler les clics. */}
          <div className="pointer-events-none absolute right-[18px] bottom-full z-[46] mb-2 *:pointer-events-auto max-md:static @min-[1000px]:bottom-[62px] @min-[1000px]:mb-0">
            <Carte />
          </div>
        </Suspense>
      )}
    </div>
  );
}
