// Le « n » et son mot : au pied de la barre de gauche, en tête de la conversation quand elle est fermée, en haut au téléphone.
import { lazy, Suspense } from "react";
import { useAide, useConversation } from "../../lib/aide.ts";
import { MOT_AIDE } from "../../lib/aide-logique.ts";
import { LettreN } from "./LettreN.tsx";
import { useBlocage } from "./useBlocage.ts";
import "./bouton.css";

const Carte = lazy(async () => ({ default: (await import("./CarteAide.tsx")).CarteAide }));

/** `seul` : la lettre sans le mot, partout ou seulement à l'ordinateur, quand la place manque ; le nom reste dit. */
export function BoutonAide({ className = "", seul = false }: { className?: string; seul?: boolean | "ordinateur" }) {
  const ouverte = useAide((a) => a.ouverte);
  const attente = useConversation((a) => a.courante.attente);
  const { blocage } = useBlocage(false);
  return (
    <button type="button" data-bouton-aide aria-label={MOT_AIDE} title={seul ? MOT_AIDE : undefined} aria-expanded={ouverte} onClick={() => (ouverte ? useAide.getState().fermer() : useAide.getState().ouvrir())} className={`inline-flex shrink-0 items-center font-medium ${className}`}>
      {seul === true ? (
        <LettreN pense={attente} gris={Boolean(blocage)} />
      ) : (
        // Le « n » est une lettre : ses pieds sont sur la ligne du mot, à sa taille, et son point dépasse sans le pousser.
        <span className={`ad-mot ${seul ? "seul" : ""}`}>
          <LettreN pense={attente} gris={Boolean(blocage)} />
          <span>{MOT_AIDE}</span>
        </span>
      )}
    </button>
  );
}

/** La carte, quand elle est ouverte ; elle trouve sa place elle-même (usePlaceCarte). */
export function HoteAide() {
  const ouverte = useAide((a) => a.ouverte);
  return ouverte ? (
    <Suspense fallback={null}>
      <Carte />
    </Suspense>
  ) : null;
}
