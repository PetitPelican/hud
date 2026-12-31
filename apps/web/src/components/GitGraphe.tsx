// La moitié basse de l'onglet Git : l'historique dessiné, une couleur par ligne de travail, et ce que chaque commit change.
import { memo, useMemo } from "react";
import type { DepotEcran, LigneCommit } from "../../../../packages/protocol/src/depot.ts";
import { detail, montrerHistorique, PAGE, useDepot, vueDe } from "../lib/depot.ts";
import { age, graphe, type Rangee } from "../lib/depot-vue.ts";
import { clicDroit, DetailFichiers, Menu, useDetail } from "./GitChangements.tsx";
import { menuHistorique, type Contexte } from "./GitMenus.tsx";
import { Picto } from "./GitPictos.tsx";

const HAUT = 32;
/** La branche courante garde la couleur de l'app ; deux teintes tournent pour les autres, qui se distinguent même pour un daltonien. */
const TEINTES = ["--compte-1", "--compte-2"];
const teinte = (n: number) => `var(${n === 0 ? "--accent" : TEINTES[(n - 1) % TEINTES.length]})`;

/** Au-delà de cinq lignes de travail, les colonnes se serrent plutôt que de prendre la place du texte. */
const abscisse = (c: number, colonnes: number) => 12 + (colonnes > 5 ? 56 / (colonnes - 1) : 12) * c;

function Dessin({ r, tete, attente, colonnes }: { r: Rangee; tete: boolean; attente: boolean; colonnes: number }) {
  const x = (c: number) => abscisse(c, colonnes);
  const largeur = x(colonnes - 1) + 12;
  const m = HAUT / 2;
  const c = teinte(r.teinte);
  return (
    <svg className="g" width={largeur} viewBox={`0 0 ${largeur} ${HAUT}`} preserveAspectRatio="none" fill="none" aria-hidden>
      {r.traits.map((t, i) => {
        const [de, a, y] = [x(t.de), x(t.a), t.haut ? 0 : m];
        const d = de === a ? `M${de} ${y}V${y + m}` : t.haut ? `M${de} 0C${de} 11 ${a} 5 ${a} ${m}` : `M${de} ${m}C${de} ${m + 11} ${a} ${m + 5} ${a} ${HAUT}`;
        return <path key={i} d={d} stroke={teinte(t.teinte)} strokeWidth="1.6" vectorEffect="non-scaling-stroke" />;
      })}
      {tete && <circle cx={x(r.colonne)} cy={m} r="6" fill="var(--bg)" stroke={c} strokeWidth="1.6" />}
      <circle cx={x(r.colonne)} cy={m} r={tete ? 2.6 : 4} fill={attente && !tete ? "var(--bg)" : c} stroke={c} strokeWidth="1.6" />
    </svg>
  );
}

/** Les noms posés sur un commit : la branche courante d'abord ; une branche au même point que le serveur porte son nuage. */
function noms(c: LigneCommit, d: DepotEcran): { nom: string; ici: boolean; nuage: boolean; etiquette: boolean }[] {
  const loin = new Set(c.distantes ?? []);
  const locales = c.branches.map((nom) => ({ nom, ici: nom === d.branche, nuage: loin.delete(`${d.distant?.nom}/${nom}`), etiquette: false }));
  return [...locales, ...[...loin].map((nom) => ({ nom, ici: false, nuage: true, etiquette: false })), ...(c.etiquettes ?? []).map((nom) => ({ nom, ici: false, nuage: false, etiquette: true }))];
}

const Rang = memo(function Rang({ c, r, colonnes, depot, ouvert, voir, ctx }: { c: LigneCommit; r: Rangee; colonnes: number; depot: DepotEcran; ouvert: boolean; voir: (sha: string) => void; ctx: React.RefObject<Contexte> }) {
  const tete = c.sha === depot.head;
  const n = noms(c, depot);
  const etat = c.entrant ? "à récupérer" : c.attente ? "pas encore envoyé" : "";
  return (
    <div className={`glr ${tete ? "tete" : ""}`} data-sha={c.sha} onContextMenu={clicDroit}>
      <button type="button" className={`gl ${c.ici ? "" : "autre"}`} aria-expanded={ouvert} title={`${c.sujet}\n${c.par}, ${new Date(c.quand).toLocaleString("fr-FR", { dateStyle: "medium", timeStyle: "short" })}\n${c.sha.slice(0, 7)}${etat ? `, ${etat}` : ""}`} onClick={() => voir(c.sha)}>
        <Dessin r={r} tete={tete} attente={c.attente} colonnes={colonnes} />
        <b>{c.sujet}</b>
        {n.slice(0, 2).map((x) => (
          <span key={x.nom} className={`r ${x.ici ? "ici" : ""}`} title={n.map((y) => y.nom).join(", ")}>
            {x.etiquette && <Picto nom="etiquette" t={12} />}
            <span>{x.nom}</span>
            {x.nuage && <Picto nom="nuage" t={13} />}
          </span>
        ))}
        {n.length > 2 && <span className="r">+{n.length - 2}</span>}
        {etat && depot.distant && (
          <span className={`gsens ${c.entrant ? "entre" : ""}`} title={etat}>
            {c.entrant ? "↓" : "↑"}
            <span className="sr-only">{etat}</span>
          </span>
        )}
        <span className="q">{age(c.quand)}</span>
      </button>
      <span className="ga">
        <Menu label={`Gestes sur le commit ${c.sujet}`} items={() => menuHistorique(ctx.current!, c)} />
      </span>
    </div>
  );
});

export function Graphe({ depot, ctx, ouvert, avec, voir }: { depot: DepotEcran; ctx: React.RefObject<Contexte>; ouvert: string | null; avec: string | null; voir: (sha: string) => void }) {
  const { id } = ctx.current!;
  const { rangees, colonnes } = useMemo(() => graphe(depot.historique, depot.head), [depot.historique, depot.head]);
  const combien = useDepot((x) => x.vue[id]?.combien ?? PAGE);
  if (!depot.historique.length) return <p className="gi vide">Pas encore de commit.</p>;
  return (
    <>
      {depot.historique.map((c, i) => (
        <div key={c.sha}>
          <Rang c={c} r={rangees[i]!} colonnes={colonnes} depot={depot} ouvert={ouvert === c.sha} voir={voir} ctx={ctx} />
          {ouvert === c.sha && <Detail key={avec ?? ""} id={id} c={c} avec={avec} r={rangees[i]!} colonnes={colonnes} />}
        </div>
      ))}
      {depot.suite && (
        <button type="button" className="gplus" onClick={() => void montrerHistorique(id, { combien: vueDe(id).combien + PAGE * 2 })}>
          {depot.historique.length < combien ? "Lecture…" : "Voir les commits plus anciens"}
        </button>
      )}
    </>
  );
}

function Detail({ id, c, avec, r, colonnes }: { id: string; c: LigneCommit; avec: string | null; r: Rangee; colonnes: number }) {
  const lu = useDetail(`${id} ${c.sha} ${avec}`, () => detail(id, c.sha, avec ?? undefined));
  const dit = avec === "ici" ? "Ce qui a changé depuis, jusqu'au dernier commit d'ici" : avec === "serveur" ? "Ce qu'il a de plus que le serveur" : avec ? `Tout ce qui a changé depuis le départ de ${avec}` : null;
  return (
    <div className="gv" style={{ paddingLeft: abscisse(colonnes - 1, colonnes) + 12 }}>
      {/* Les lignes de travail continuent derrière ce qui est déplié. */}
      {r.traits.filter((t) => !t.haut).map((t) => (
        <i key={t.a} className="gfil" style={{ left: abscisse(t.a, colonnes) - 0.8, background: teinte(t.teinte) }} />
      ))}
      <p>
        {dit ?? `${c.par}, ${c.sha.slice(0, 7)}`}
        {!dit && c.entrant ? ", à récupérer" : !dit && c.attente ? ", pas encore envoyé" : ""}
      </p>
      <DetailFichiers lu={lu} />
    </div>
  );
}
