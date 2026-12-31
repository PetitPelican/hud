// La fenêtre d'un geste git qui demande un nom, un choix ou une confirmation. Refusé, le geste laisse la fenêtre
// ouverte avec la raison : on corrige sans tout reprendre.
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { oublierRefus, useDepot } from "../lib/depot.ts";

export type Reponse = { champs: string[]; choix: string };
export type Question = {
  titre: string;
  texte?: string;
  champs?: { label: string; valeur?: string; exemple?: string; facultatif?: boolean }[];
  /** Un choix à faire, avec sa recherche dès qu'il y a de quoi chercher. */
  liste?: { valeur: string; nom: string; detail?: string }[];
  bouton: string;
  danger?: boolean;
  /** Rend `null` (ou `false`) quand le service a refusé. */
  faire: (r: Reponse) => unknown;
};

const CHERCHER = 8;

export function FenetreQuestion({ id, q, fermer }: { id: string; q: Question; fermer: () => void }) {
  const [champs, setChamps] = useState(() => (q.champs ?? []).map((c) => c.valeur ?? ""));
  const [choix, setChoix] = useState(q.liste?.[0]?.valeur ?? "");
  const [cherche, setCherche] = useState("");
  const boite = useRef<HTMLDivElement>(null);
  const occupe = useDepot((s) => s.occupe[id]);
  const refus = useDepot((s) => s.refus[id]);
  // Un refus d'avant ne concerne pas cette question ; celui qu'elle reçoit reste affiché.
  useEffect(() => oublierRefus(id), [id]);
  useEffect(() => {
    const avant = document.activeElement as HTMLElement | null;
    (boite.current?.querySelector<HTMLElement>("input:not([type=radio])") ?? boite.current?.querySelector<HTMLElement>("input:checked, [data-annuler]"))?.focus();
    const touche = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      e.preventDefault();
      fermer();
    };
    window.addEventListener("keydown", touche, true);
    return () => {
      window.removeEventListener("keydown", touche, true);
      avant?.focus?.();
    };
  }, [fermer]);
  const mots = cherche.trim().toLowerCase();
  const visibles = q.liste?.filter((l) => !mots || l.nom.toLowerCase().includes(mots) || l.valeur === choix) ?? [];
  const complet = champs.every((c, i) => c.trim() || q.champs![i]!.facultatif) && (!q.liste || choix);
  return createPortal(
    <div className="gq" onMouseDown={(e) => (e.stopPropagation(), e.target === e.currentTarget && fermer())}>
      <div ref={boite} className="gm" role="dialog" aria-modal="true" aria-label={q.titre}>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void Promise.resolve(q.faire({ champs: champs.map((c) => c.trim()), choix })).then((r) => r !== null && r !== false && fermer());
          }}
        >
          <h2>{q.titre}</h2>
          {q.texte && <p className="ss">{q.texte}</p>}
          {(q.liste?.length ?? 0) > CHERCHER && <input className="gx1" type="search" aria-label="Chercher dans la liste" placeholder="Chercher" value={cherche} onChange={(e) => setCherche(e.target.value)} />}
          {q.liste && (
            <div className="gql" role="radiogroup" aria-label={q.titre}>
              {visibles.map((l) => (
                <label key={l.valeur}>
                  <input type="radio" name="gq" checked={choix === l.valeur} onChange={() => setChoix(l.valeur)} />
                  <span title={l.nom}>{l.nom}</span>
                  {l.detail && <small>{l.detail}</small>}
                </label>
              ))}
            </div>
          )}
          {q.champs?.map((c, i) => (
            <label key={c.label} className="gqc">
              {c.label}
              <input className="gx1" value={champs[i]} placeholder={c.exemple} spellCheck={false} autoComplete="off" onChange={(e) => setChamps(champs.map((x, j) => (j === i ? e.target.value : x)))} />
            </label>
          ))}
          {refus && (
            <p role="alert" className="gi mal">
              {refus.texte}
            </p>
          )}
          <div className="gmf">
            <button type="button" data-annuler className="gd" onClick={fermer}>
              Annuler
            </button>
            <button type="submit" className={`gd ${q.danger ? "ko" : "fort"}`} disabled={!complet || occupe}>
              {q.bouton}
            </button>
          </div>
        </form>
      </div>
    </div>,
    document.body,
  );
}
