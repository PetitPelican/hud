// Ce que la ligne sous la saisie et l'onglet Git ont en commun : les deux fenêtres « Faire un commit » et « Pousser ».
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { DepotEcran } from "../../../../packages/protocol/src/depot.ts";
import { clicDehors } from "../lib/clic-dehors.ts";
import { montreDe, pousser, useDepot, type Montre } from "../lib/depot.ts";
import { s } from "../lib/depot-vue.ts";
import { useStore } from "../lib/store.ts";
import { Fichiers, Saisie } from "./GitChangements.tsx";
import { Picto } from "./GitPictos.tsx";
import "../git.css";

export type Ouverte = { quoi: "commit" | "pousser"; ancre: HTMLElement };

/** Les deux fenêtres, posées contre le bouton qui les ouvre. */
export function Fenetre({ id, depot, ouverte, fermer }: { id: string; depot: DepotEcran; ouverte: Ouverte; fermer: () => void }) {
  const boite = useRef<HTMLDivElement>(null);
  const set = useStore((x) => x.set);
  useEffect(() => {
    const { ancre } = ouverte;
    boite.current?.querySelector<HTMLElement>("textarea, [data-annuler]")?.focus();
    const touche = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      // La fenêtre se ferme seule : Échap n'atteint pas ce qui est dessous.
      e.stopPropagation();
      e.preventDefault();
      fermer();
      ancre.focus();
    };
    const dehors = clicDehors(() => [boite.current, ancre], fermer);
    window.addEventListener("keydown", touche, true);
    return () => {
      window.removeEventListener("keydown", touche, true);
      dehors();
    };
  }, [ouverte, fermer]);
  useLayoutEffect(() => {
    const poser = () => {
      const el = boite.current;
      if (!el) return;
      const b = ouverte.ancre.getBoundingClientRect();
      // Au-dessus du bouton ; dessous quand il n'y a pas la place ; toujours dans la fenêtre.
      const haut = b.top - el.offsetHeight - 8;
      el.style.left = `${Math.max(8, Math.min(b.left - 8, window.innerWidth - el.offsetWidth - 8))}px`;
      el.style.top = `${Math.max(8, haut >= 8 ? haut : Math.min(b.bottom + 8, window.innerHeight - el.offsetHeight - 8))}px`;
    };
    poser();
    window.addEventListener("resize", poser);
    return () => window.removeEventListener("resize", poser);
  });
  return createPortal(
    <div ref={boite} className="gm" role="dialog" aria-label={ouverte.quoi === "commit" ? "Faire un commit" : "Pousser"}>
      {ouverte.quoi === "commit" ? (
        <>
          <h2>Faire un commit</h2>
          <p className="ss">{depot.branche ? `Sur la branche ${depot.branche}. ` : ""}Rien ne quitte ce poste.</p>
          <Refus id={id} geste="commit" />
          <Saisie id={id} depot={depot} apres={fermer} />
          <div className="gfs">
            <Fichiers id={id} depot={depot} voir={(path) => (useDepot.setState({ vise: path }), set({ panel: "diff" }), fermer())} />
          </div>
        </>
      ) : (
        <Envoi id={id} depot={depot} fermer={fermer} />
      )}
    </div>,
    document.body,
  );
}

const Refus = ({ id, geste }: { id: string; geste: "commit" | "pousser" }) => {
  const refus = useDepot((x) => x.refus[id]);
  return refus?.geste === geste ? (
    <p role="alert" className="gi mal">
      {refus.texte}
    </p>
  ) : null;
};

/** Ce qui va partir, figé à l'ouverture : le service refuse tout envoi qui n'y correspond plus, et la liste est remontrée. */
function Envoi({ id, depot, fermer }: { id: string; depot: DepotEcran; fermer: () => void }) {
  const occupe = useDepot((x) => x.occupe[id]);
  const [vu, setVu] = useState(depot);
  const montre: Montre | null = montreDe(vu);
  const envoi = vu.envoi;
  const lecture = useDepot((x) => x.lecture[id]);
  const envoyer = async () => {
    if (!montre) return;
    if (await pousser(id, montre)) return fermer();
    const neuf = useDepot.getState().depots[id];
    // En retard : c'est dans l'onglet que cela se règle.
    if (neuf?.retard) useStore.getState().set({ panel: "git" });
    if (!neuf || neuf.retard || !neuf.envoi?.total) return fermer();
    setVu(neuf);
  };
  return (
    <>
      <h2>
        Pousser {envoi?.total} commit{s(envoi?.total ?? 0)} sur {vu.distant?.hote}
      </h2>
      <p className="ss">
        {vu.nom}, branche {vu.branche}
        {vu.principale ? ". C'est la branche principale." : ""}
        {envoi?.base === null ? ". La branche y sera créée." : ""}
      </p>
      <Refus id={id} geste="pousser" />
      <ul>
        {envoi?.commits.map((c) => (
          <li key={c.sha}>
            <i />
            <span title={c.sujet}>{c.sujet}</span>
          </li>
        ))}
        {envoi && envoi.total > envoi.commits.length && <li>et {envoi.total - envoi.commits.length} autres</li>}
      </ul>
      <div className="gmf">
        <button type="button" data-annuler className="gd" onClick={fermer}>
          Annuler
        </button>
        <button type="button" className="gd fort" disabled={!montre || !envoi?.total || occupe || depot.travail || lecture} onClick={() => void envoyer()}>
          <Picto nom="pousser" t={14} />
          {lecture ? "Lecture du dépôt…" : "Pousser"}
        </button>
      </div>
    </>
  );
}
