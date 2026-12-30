// « Quel modèle vaut quel autre, à quel effort » (forme de Designer du 30/12) : la référence dite en une phrase,
// puis une ligne par modèle, un point par effort sur la même échelle de qualité.
import { useLayoutEffect, useRef } from "react";
import type { BenchmarkEntry } from "../lib/store.ts";
import { dollars, nomEffort, note } from "../lib/carte-modeles.ts";
import { ecartPrix, PRES, type LigneEquivalent } from "../lib/comparer-modeles.ts";
import { ditPoint, prixTache, SERIE, useBulle } from "./ModelesCarte.tsx";

/** La référence et le nombre d'équivalents, avec le moins cher quand il coûte moins. */
export function Phrase({ reference, lignes, voir, depart }: { reference: BenchmarkEntry; lignes: LigneEquivalent[]; voir?: () => void; depart?: string }) {
  const q = lignes.filter((l) => l.retenu && l.modele !== reference.model);
  const b = q[0]?.retenu;
  const moins = b && b.costPerTaskUsd !== null && reference.costPerTaskUsd !== null;
  const suite = !b
    ? `Aucun équivalent à ${PRES} points près.`
    : `${q.length} équivalent${q.length > 1 ? "s" : ""} à ${PRES} points près${
        !moins ? "." : b.costPerTaskUsd! < reference.costPerTaskUsd! ? ` ; le moins cher : ${b.model}, ${nomEffort(b.effort)}, ${dollars(b.costPerTaskUsd!)}.` : ", aucun moins cher."
      }`;
  return (
    <div className="atv-ph">
      <div className="min-w-0">
        <h2 className="text-[15px] font-semibold [overflow-wrap:anywhere]">
          {reference.model}, {nomEffort(reference.effort)}
        </h2>
        <p className="text-[13px] text-muted">
          Qualité {note(reference.aaIndex!)}, {prixTache(reference.costPerTaskUsd)}. {suite}
        </p>
        {depart && <p className="text-[13px] text-muted">{depart}</p>}
      </div>
      {voir && (
        <button type="button" onClick={voir} className="atv-vers">
          Voir les équivalents
        </button>
      )}
    </div>
  );
}

export function Equivalents({ lignes, reference, choisir, depart }: { lignes: LigneEquivalent[]; reference: BenchmarkEntry; choisir: (e: BenchmarkEntry) => void; depart?: string }) {
  const { sur, cacher, bulle } = useBulle();
  // Les lignes se réordonnent au choix : le point touché garde le focus du clavier.
  const touche = useRef<string | null>(null);
  const boite = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (touche.current) boite.current?.querySelector<HTMLElement>(`[data-point="${CSS.escape(touche.current)}"]`)?.focus();
    touche.current = null;
  }, [reference.id]);

  const q = reference.aaIndex!;
  const vus = [q - PRES, q + PRES, ...lignes.flatMap((l) => l.efforts.map((e) => e.aaIndex!))];
  const a = Math.floor((Math.min(...vus) - 2) / 10) * 10;
  const b = Math.ceil((Math.max(...vus) + 2) / 10) * 10;
  const X = (v: number) => ((v - a) / (b - a)) * 100;
  const axe = (bas: boolean) => (
    <div aria-hidden className={`atv-eql atv-ax ${bas ? "bas" : ""}`}>
      <span className="text-[13px] text-muted">{bas ? "" : "Modèle"}</span>
      <div className="atv-tr">
        {Array.from({ length: (b - a) / 10 + 1 }, (_, i) => a + i * 10).map((v) => (
          <span key={v} style={{ left: `${X(v)}%` }}>
            {v}
          </span>
        ))}
      </div>
      <span className="text-[13px] text-muted">{bas ? "" : "Effort et prix de la tâche"}</span>
    </div>
  );

  return (
    <div ref={boite}>
      <Phrase reference={reference} lignes={lignes} depart={depart} />
      <div className="atv-eq">
        {axe(false)}
        <ul>
          {lignes.map((l) => {
            const couleur = SERIE[l.efforts[0]!.provider];
            const notes = l.efforts.map((e) => e.aaIndex!);
            const choisi = l.modele === reference.model;
            const ecart = l.retenu && !choisi ? ecartPrix(l.retenu.costPerTaskUsd, reference.costPerTaskUsd) : null;
            return (
              <li key={l.modele} data-ligne={l.modele} className={`atv-eql ${l.retenu ? "" : "pa"}`}>
                <span className="atv-no" title={l.modele}>
                  {l.modele}
                </span>
                <div className="atv-tr" role="group" aria-label={`Efforts de ${l.modele}`}>
                  <span aria-hidden className="bd" style={{ left: `${X(q - PRES)}%`, width: `${X(a + PRES * 2)}%` }} />
                  <span aria-hidden className="l" style={{ left: `${X(Math.min(...notes))}%`, width: `${X(Math.max(...notes)) - X(Math.min(...notes))}%`, background: couleur }} />
                  {l.efforts.map((e, i) => {
                    // Deux efforts à la même note se superposeraient : ils s'écartent en hauteur.
                    const memes = l.efforts.filter((o) => o.aaIndex === e.aaIndex).length;
                    const rang = l.efforts.slice(0, i).filter((o) => o.aaIndex === e.aaIndex).length;
                    return (
                      <button
                        key={e.id}
                        type="button"
                        data-point={e.id}
                        aria-label={ditPoint(e)}
                        aria-pressed={e.id === reference.id}
                        className={l.retenu?.id === e.id ? "p" : ""}
                        style={{ left: `${X(e.aaIndex!)}%`, top: `${18 + (memes > 1 ? (rang - (memes - 1) / 2) * 13 : 0)}px` }}
                        {...sur(e)}
                        onClick={() => {
                          cacher();
                          touche.current = e.id;
                          choisir(e);
                        }}
                      >
                        <i aria-hidden style={{ background: couleur }} />
                      </button>
                    );
                  })}
                </div>
                <span className="atv-re">
                  {l.retenu ? (
                    <>
                      <b>
                        <span className="sr-only">{choisi ? "Référence : " : "Équivalent : "}</span>
                        {nomEffort(l.retenu.effort)}
                      </b>
                      {l.retenu.costPerTaskUsd === null ? "prix non mesuré" : dollars(l.retenu.costPerTaskUsd)}
                      <span className="ec">{choisi ? "choisi" : ecart}</span>
                    </>
                  ) : (
                    l.raison
                  )}
                </span>
              </li>
            );
          })}
        </ul>
        {axe(true)}
      </div>
      {bulle}
    </div>
  );
}
