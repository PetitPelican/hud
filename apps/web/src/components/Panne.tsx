// Ce qui se montre à la place d'une pièce tombée en panne (forme de Designer) : une phrase, « Recharger », et l'erreur
// qui se copie sans jamais se lire à l'écran.
import { useState, type ReactNode } from "react";
import type { Panel } from "../lib/store.ts";
import { Garde } from "./ALaDemande.tsx";
import { copier } from "./MenuFichier.tsx";
import { LARGEUR_PANNEAU, PoigneePanneau, RightPanelBar } from "./RightPanelBar.tsx";

const BOUTON = "h-9 shrink-0 rounded-[10px] border border-line px-4 text-sm font-medium hover:bg-hover max-md:h-11";

/** « Copier le détail », discret, qui dit « Copié » un instant. */
export function CopierDetail({ texte }: { texte: string }) {
  const [fait, setFait] = useState(false);
  return (
    <button
      type="button"
      data-copier-detail
      onClick={() => void copier(texte).then((ok) => ok && (setFait(true), setTimeout(() => setFait(false), 1500)))}
      className="h-[34px] shrink-0 rounded-[9px] px-2.5 text-center text-sm font-normal text-muted hover:bg-hover hover:text-ink max-md:h-11"
    >
      {fait ? "Copié" : "Copier le détail"}
    </button>
  );
}

const Recharger = () => (
  <button type="button" onClick={() => location.reload()} className={BOUTON}>
    Recharger
  </button>
);

/** Une ligne, pour une page ou un détail. */
export const LignePanne = ({ dit, detail }: { dit: string; detail: string }) => (
  <div role="alert" className="m-3 flex flex-wrap items-center gap-2 rounded-xl border border-line bg-raised px-4 py-3 text-sm">
    <span className="min-w-0 flex-1 basis-40">{dit}</span>
    <CopierDetail texte={detail} />
    <Recharger />
  </div>
);

const Corps = ({ detail, fermer }: { detail: string; fermer?: () => void }) => (
  <div role="alert" data-panneau-casse className="flex flex-1 flex-col items-center overflow-y-auto px-8 py-[88px] text-center">
    <b className="text-[15px] leading-[22px] font-medium">Ce panneau n'a pas pu s'afficher</b>
    <p className="mt-1 max-w-[34ch] text-sm leading-[21px] text-balance text-muted">Le reste de HUD marche. Recharger ne coupe pas tes agents.</p>
    <div className="mt-[18px] flex flex-wrap items-center justify-center gap-2">
      {fermer && (
        <button type="button" onClick={fermer} className={BOUTON}>
          Fermer
        </button>
      )}
      <Recharger />
      <CopierDetail texte={detail} />
    </div>
  </div>
);

const Cadre = ({ children }: { children: ReactNode }) => (
  <aside aria-label="Panneau en panne" className={`relative flex h-full w-full min-w-0 flex-col border-l border-line bg-bg pt-[env(safe-area-inset-top)] lg:shrink-0 ${LARGEUR_PANNEAU}`}>{children}</aside>
);

/**
 * Un panneau de droite en panne. Sa barre d'onglets reste et sa croix ferme ; un fichier ouvert n'en a pas, et la barre
 * peut tomber elle aussi : « Fermer » la remplace.
 */
export function PanneauCasse({ onglet, detail, fermer }: { onglet: Exclude<Panel, null | "file"> | null; detail: string; fermer: () => void }) {
  const sansBarre = (
    <Cadre>
      <Corps detail={detail} fermer={fermer} />
    </Cadre>
  );
  if (!onglet) return sansBarre;
  return (
    <Garde panne={() => sansBarre}>
      <Cadre>
        <PoigneePanneau />
        <RightPanelBar active={onglet} onClose={fermer} />
        <Corps detail={detail} />
      </Cadre>
    </Garde>
  );
}
