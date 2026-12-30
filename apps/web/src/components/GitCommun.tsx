// Ce que la ligne sous la saisie et l'onglet Git ont en commun : les pictogrammes, les fichiers à cocher,
// et les deux fenêtres « Faire un commit » et « Pousser ».
import { memo, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { DepotEcran, FichierDepot } from "../../../../packages/protocol/src/depot.ts";
import { cocher, commit, ecrireMessage, montreDe, pousser, useDepot, type Montre } from "../lib/depot.ts";
import { coche, coches, s } from "../lib/depot-vue.ts";
import { useStore } from "../lib/store.ts";
import "../git.css";

const P = {
  commit: "M1.8 8h3.4M10.8 8h3.4M5.2 8a2.8 2.8 0 1 0 5.6 0 2.8 2.8 0 1 0-5.6 0",
  pousser: "M8 12.8V4M4.4 7.4L8 3.8l3.6 3.6",
  git: "M4.8 5.4v5.2M11.4 6.6c0 2.6-6.6 1.6-6.6 4M3.2 3.8a1.6 1.6 0 1 0 3.2 0 1.6 1.6 0 1 0-3.2 0M3.2 12.2a1.6 1.6 0 1 0 3.2 0 1.6 1.6 0 1 0-3.2 0M9.8 5a1.6 1.6 0 1 0 3.2 0 1.6 1.6 0 1 0-3.2 0",
  ouvrir: "M9 3h4v4M13 3L7.5 8.5M11 9.5V13H3V5h3.5",
  ok: "M3.5 8.5l3 3 6-6.7",
  nuage: "M4.6 12.2a2.7 2.7 0 0 1-.3-5.4 3.8 3.8 0 0 1 7.3.5 2.5 2.5 0 0 1 .2 4.9z",
  prendre: "M8 3.2V12M4.4 8.6L8 12.2l3.6-3.6",
  alerte: "M8 2.8l5.8 10.4H2.2zM8 6.6v3.2M8 11.6h.01",
};

export const Picto = ({ nom, t = 16 }: { nom: keyof typeof P; t?: number }) => (
  <svg width={t} height={t} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d={P[nom]} />
  </svg>
);

const Ligne = memo(function Ligne({ id, f, pris, voir }: { id: string; f: FichierDepot; pris: boolean; voir: (path: string) => void }) {
  const i = f.path.lastIndexOf("/");
  const nom = f.path.slice(i + 1);
  return (
    <div className={`gf ${pris ? "" : "off"}`}>
      <button type="button" className="gk" role="checkbox" aria-checked={pris} aria-label={`Prendre ${f.path}`} disabled={f.etat === "conflit"} onClick={() => cocher(id, f.path, !pris)}>
        <i>
          <Picto nom="ok" t={11} />
        </i>
      </button>
      <button type="button" className={`nom ${f.etat === "supprimé" ? "sup" : ""}`} title={`Voir ce qui change dans ${f.path}${f.orig ? `, ancien nom ${f.orig}` : ""}`} onClick={() => voir(f.path)}>
        <b>{nom}</b>
        <em>{f.path.slice(0, Math.max(0, i))}</em>
        <span className="d">
          {f.etat !== "modifié" && <span className="e">{f.etat === "conflit" ? "en conflit" : f.etat}</span>}
          {f.secret && <span className="e" title="Son nom est celui d'un fichier de secrets : jamais coché d'office">secret possible</span>}
          {f.plus ? <span className="p">+{f.plus}</span> : null}
          {f.moins ? <span className="m">−{f.moins}</span> : null}
        </span>
      </button>
    </div>
  );
});

/** Le message, les fichiers à cocher et le bouton du commit. */
export function Saisie({ id, depot, voir, apres }: { id: string; depot: DepotEcran; voir: (path: string) => void; apres?: () => void }) {
  const choix = useDepot((x) => x.choix[id]);
  const message = useDepot((x) => x.messages[id] ?? "");
  const occupe = useDepot((x) => x.occupe[id]);
  const n = coches(depot.fichiers, choix).length;
  const empeche = !depot.branche
    ? "Aucune branche : un commit ne serait rattaché à rien."
    : depot.enCours
      ? `Une opération (${depot.enCours}) est en cours dans ce dépôt.`
      : !depot.identite
        ? "Ce dépôt ne dit pas qui signe : règle user.name et user.email."
        : null;
  const groupe = (titre: string, agent: boolean) => {
    const liste = depot.fichiers.filter((f) => f.agent === agent);
    return liste.length ? (
      <>
        <div className="gf-t">{titre}</div>
        {liste.map((f) => (
          <Ligne key={f.path} id={id} f={f} pris={coche(f, choix)} voir={voir} />
        ))}
      </>
    ) : null;
  };
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void commit(id).then((ok) => ok && apres?.());
      }}
    >
      <textarea className="gx" rows={2} aria-label="Message du commit" placeholder="Ce que ce travail apporte" value={message} onChange={(e) => ecrireMessage(id, e.target.value)} />
      {groupe("Écrits par cet agent", true)}
      {groupe("Modifiés par ailleurs", false)}
      <div className="gb">
        {empeche && <p className="gi mal">{empeche}</p>}
        <button type="submit" className="gd fort plein" disabled={!n || !message.trim() || depot.travail || occupe || Boolean(empeche)}>
          <Picto nom="commit" />
          {n ? `Commit de ${n} fichier${s(n)}` : "Choisis au moins un fichier"}
        </button>
      </div>
    </form>
  );
}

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
    const dehors = (e: MouseEvent) => {
      const c = e.target as Node;
      if (!boite.current?.contains(c) && !ancre.contains(c)) fermer();
    };
    window.addEventListener("keydown", touche, true);
    document.addEventListener("mousedown", dehors);
    return () => {
      window.removeEventListener("keydown", touche, true);
      document.removeEventListener("mousedown", dehors);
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
          <Saisie id={id} depot={depot} voir={(path) => (useDepot.setState({ vise: path }), set({ panel: "diff" }), fermer())} apres={fermer} />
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
