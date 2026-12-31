// La brique d'un long collage : son titre, son nombre de lignes. Un clic l'ouvre ; dans la saisie, on l'y corrige.
import { useState } from "react";
import { createPortal } from "react-dom";
import { ditLignes, titreCollage } from "../lib/collages.ts";
import { Sheet } from "./Sheets.tsx";

export function Brique({ texte, changer, retirer, deplier }: { texte: string; changer?: (t: string) => void; retirer?: () => void; deplier?: () => void }) {
  const [ouvert, setOuvert] = useState(false);
  const titre = titreCollage(texte);
  const geste = "min-h-9 rounded-lg px-3 text-sm text-muted hover:bg-hover hover:text-ink pointer-coarse:min-h-11";
  return (
    <div data-collage className="relative w-[18rem] max-w-full">
      <button type="button" onClick={() => setOuvert(true)} title={changer ? "Ouvrir pour lire ou modifier" : "Ouvrir le texte collé"} className={`block w-full rounded-xl border border-line bg-surface py-2.5 pl-3.5 text-left hover:border-muted/50 ${retirer ? "pr-9" : "pr-3.5"}`}>
        <span className="block truncate text-sm text-ink">{titre}</span>
        <span className="block text-xs text-muted tabular-nums">{ditLignes(texte)}</span>
      </button>
      {retirer && (
        <button type="button" onClick={retirer} aria-label="Retirer le texte collé" title="Retirer" className="absolute top-1 right-1 grid h-7 w-7 place-items-center rounded-full text-muted hover:bg-hover hover:text-ink pointer-coarse:h-9 pointer-coarse:w-9">
          <svg width="11" height="11" viewBox="0 0 12 12" aria-hidden>
            <path d="M2.5 2.5l7 7M9.5 2.5l-7 7" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
          </svg>
        </button>
      )}
      {ouvert &&
        // Hors du fil : une carte qui défile ou se replie ne coupe pas la feuille.
        createPortal(
          <Sheet title="Texte collé" onClose={() => setOuvert(false)} maxWidth="md:max-w-3xl">
            {changer ? (
              <textarea autoFocus aria-label="Texte collé" value={texte} onChange={(e) => changer(e.target.value)} className="block h-[60dvh] w-full resize-none rounded-xl border border-line bg-bg px-3.5 py-3 text-sm leading-relaxed text-ink outline-none focus:border-muted/50" />
            ) : (
              <div className="text-sm leading-relaxed whitespace-pre-wrap text-ink [overflow-wrap:anywhere]">{texte}</div>
            )}
            {changer && (
              <div className="flex flex-wrap items-center gap-1">
                <span className="mr-auto text-xs text-muted">{ditLignes(texte)}</span>
                {deplier && (
                  <button type="button" onClick={() => (setOuvert(false), deplier())} className={geste}>
                    Remettre dans le message
                  </button>
                )}
                <button type="button" onClick={() => setOuvert(false)} className="hud-btn-neon ml-auto min-h-9 rounded-lg px-4 text-sm font-medium pointer-coarse:min-h-11">
                  Terminé
                </button>
              </div>
            )}
          </Sheet>,
          document.body,
        )}
    </div>
  );
}
