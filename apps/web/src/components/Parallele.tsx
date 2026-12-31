// Ce qui travaille à côté du fil : la rubrique « Process en cours » de la barre, le détail d'un sous-agent ou d'une
// commande, et la ligne au-dessus de la saisie quand la barre est fermée (forme de Designer, 29/12/2026).
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { SessionSummary } from "../../../../packages/protocol/src/index.ts";
import { dureeCourte, etatDit, lignesParallele, rangeParallele, type LigneParallele } from "../lib/parallele.ts";
import { sortieCommande, usePick, useStore } from "../lib/store.ts";
import type { CommandeVue, SousAgentVu, Timeline } from "../lib/timeline.ts";
import { BlocCommande, Copier, Gestes } from "./Gestes.tsx";
import { Nom } from "./Menu.tsx";
import { Arc, D, Trait } from "./Pictos.tsx";
import { Md } from "./Thread.tsx";

const FOCUS = "focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent";

/** Une rubrique de la barre : son titre gris, son compte ou son geste à droite, puis son contenu. */
export function Rubrique({ titre, cote, children }: { titre: string; cote?: ReactNode; children: ReactNode }) {
  return (
    <section>
      <div className="flex items-baseline gap-2 px-1.5 pb-2 text-meta text-muted">
        <h2 className="mr-auto font-medium">{titre}</h2>
        {cote}
      </div>
      {children}
    </section>
  );
}
export const Carte = ({ children }: { children: ReactNode }) => <div className="rounded-xl border border-line bg-raised p-[5px]">{children}</div>;
export const Compte = ({ children }: { children: ReactNode }) => <span className="shrink-0 text-xs text-muted tabular-nums">{children}</span>;
export const VoirPlus = ({ onClick, children }: { onClick: () => void; children: ReactNode }) => (
  <button type="button" onClick={onClick} className={`h-8 w-full rounded-lg pr-2.5 pl-9 text-left text-meta text-muted hover:bg-hover hover:text-ink max-sm:h-11 ${FOCUS}`}>
    {children}
  </button>
);
/** Une ligne cliquable de la barre : un repère, un nom, une seconde ligne, une mesure. */
export function LigneBarre({ repere, nom, dessous, ton, mesure, onClick, title, actif, children }: { repere: ReactNode; nom: ReactNode; dessous?: string; ton?: "bad" | "accent"; mesure?: ReactNode; onClick?: () => void; title?: string; actif?: boolean; children?: ReactNode }) {
  return (
    <div className={`group relative flex items-center rounded-lg focus-within:bg-hover hover:bg-hover ${actif ? "bg-hover" : ""}`}>
      <button type="button" onClick={onClick} disabled={!onClick} title={title} aria-current={actif || undefined} className={`flex min-w-0 flex-1 items-center gap-2.5 rounded-lg px-2.5 text-left text-sm disabled:cursor-default ${dessous !== undefined ? "min-h-[50px] max-sm:min-h-14" : "min-h-9 max-sm:min-h-11"} ${FOCUS}`}>
        <span className="grid h-4 w-4 shrink-0 place-items-center text-muted">{repere}</span>
        <span className="min-w-0 flex-1">
          <span className="block truncate">{nom}</span>
          {dessous !== undefined && <span className={`block truncate text-xs leading-[17px] ${ton === "bad" ? "text-bad" : ton === "accent" ? "text-accent-text" : "text-muted"}`}>{dessous}</span>}
        </span>
        {mesure !== undefined && <span className="shrink-0 text-xs text-muted tabular-nums">{mesure}</span>}
      </button>
      {children}
    </div>
  );
}

const Repere = ({ x }: { x: LigneParallele }) =>
  x.etat === "travail" ? <Arc /> : x.etat === "fini" ? <Trait d={D.ok} /> : x.etat === "inconnu" ? <Trait d={D.execute} /> : <Trait d={D.non} className={x.etat === "echec" ? "text-bad" : ""} />;

/** Le modèle qui répond, puis son effort en gris ; rien tant qu'on ne les connaît pas. */
const Modele = ({ x }: { x: LigneParallele }) =>
  x.modele || x.effort ? (
    <span className="shrink-0 text-xs whitespace-nowrap text-muted">
      {x.modele && <span className="text-ink/82">{x.modele}</span>} {x.effort}
    </span>
  ) : null;

/** L'heure, relue chaque seconde tant qu'une durée court. */
function useHeure(court: boolean): number {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!court) return;
    setNow(Date.now());
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [court]);
  return now;
}

export function EnParallele({ tl, cwd }: { tl: Timeline; cwd: string }) {
  const voir = useStore((s) => s.voirParallele);
  const lignes = useMemo(() => lignesParallele({ agents: tl.agents, commandes: tl.commandes }, cwd), [tl.agents, tl.commandes, cwd]);
  const now = useHeure(lignes.some((x) => x.fin === null));
  const [finisVus, setFinisVus] = useState(false);
  if (!lignes.length) return null;
  const { devant, finis, auTravail } = rangeParallele(lignes);
  const ligne = (x: LigneParallele) => (
    <LigneBarre
      key={x.id}
      repere={<Repere x={x} />}
      nom={
        <span className="flex items-baseline gap-2">
          <Nom className="">{x.nom}</Nom>
          <Modele x={x} />
        </span>
      }
      dessous={x.etat === "inconnu" ? `${x.dit}, lancée il y a ${dureeCourte(now - x.debut)}` : x.dit}
      ton={x.ton}
      mesure={x.etat === "inconnu" ? undefined : dureeCourte((x.fin ?? now) - x.debut)}
      onClick={() => voir(x.id)}
    >
      {x.arretable && (
        <button type="button" onClick={() => voir(x.id, true)} title={`Arrêter seulement ${x.nom}`} aria-label={`Arrêter seulement ${x.nom}`} className={`-ml-1 mr-1.5 grid h-7 w-7 shrink-0 place-items-center rounded-[7px] text-muted hover:bg-sel hover:text-bad max-sm:mr-0 max-sm:h-11 max-sm:w-11 ${FOCUS}`}>
          <span className="h-2.5 w-2.5 rounded-[2px] bg-current" aria-hidden />
        </button>
      )}
    </LigneBarre>
  );
  // Ce qui tourne et les échecs devant ; le terminé reste replié, pour relire un résultat.
  return (
    <Rubrique titre="Process en cours" cote={auTravail > 0 && <Compte>{auTravail} en cours</Compte>}>
      <Carte>
        {devant.map(ligne)}
        {finis.length > 0 && (
          <VoirPlus onClick={() => setFinisVus(!finisVus)}>
            {finisVus ? "Masquer les terminés" : finis.length > 1 ? `Voir les ${finis.length} terminés` : "Voir celui qui est terminé"}
          </VoirPlus>
        )}
        {finisVus && finis.map(ligne)}
      </Carte>
    </Rubrique>
  );
}

/** Le sous-agent ou la commande que la barre montre à la place du suivi ; `null` s'il n'est pas dans ce fil. */
export function vuParallele(tl: Timeline, vu: { sid: string; id: string } | null, sid: string): { agent?: SousAgentVu; commande?: CommandeVue } | null {
  if (!vu || vu.sid !== sid) return null;
  const agent = tl.agents.find((a) => a.id === vu.id);
  const commande = agent ? undefined : tl.commandes.find((c) => c.id === vu.id);
  return agent ? { agent } : commande ? { commande } : null;
}

/** Ce qu'on lui a demandé : trois lignes, « Tout lire » seulement si elles ne suffisent pas. */
function Demande({ texte }: { texte: string }) {
  const boite = useRef<HTMLDivElement>(null);
  const [tout, setTout] = useState(false);
  const [coupe, setCoupe] = useState(false);
  useLayoutEffect(() => {
    const el = boite.current;
    if (!el || tout) return;
    const mesure = () => setCoupe(el.scrollHeight > el.clientHeight + 1);
    mesure();
    const o = new ResizeObserver(mesure);
    o.observe(el);
    return () => o.disconnect();
  }, [texte, tout]);
  return (
    <Rubrique
      titre="Ce qu'on lui a demandé"
      cote={
        (coupe || tout) && (
          <button type="button" onClick={() => setTout(!tout)} className="rounded-md text-xs text-muted hover:text-ink max-sm:min-h-10">
            {tout ? "Réduire" : "Tout lire"}
          </button>
        )
      }
    >
      <div ref={boite} className={`px-1.5 text-sm whitespace-pre-wrap text-muted [overflow-wrap:anywhere] ${tout ? "" : "line-clamp-3"}`}>
        {texte}
      </div>
    </Rubrique>
  );
}

function SortieCommande({ c, sid }: { c: CommandeVue; sid: string }) {
  const [lu, setLu] = useState<{ texte: string; coupee: boolean } | null | "lecture">("lecture");
  const court = c.endedAt === undefined;
  useEffect(() => {
    let vivant = true;
    const lire = () => void sortieCommande(sid, c.id).then((r) => vivant && setLu(r));
    lire();
    // Tant qu'elle peut écrire, sa sortie se relit ; finie, une dernière fois.
    const t = court ? setInterval(lire, 3000) : undefined;
    return () => {
      vivant = false;
      clearInterval(t);
    };
  }, [sid, c.id, court]);
  const texte = lu && lu !== "lecture" ? lu.texte.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, "").trimEnd() : "";
  return (
    <Rubrique titre="Commande" cote={<Copier texte={c.command} />}>
      <BlocCommande commande={c.command} sortie={texte || undefined} className="border border-line bg-raised" />
      {lu !== "lecture" && !texte && <p className="px-1.5 pt-2 text-xs text-muted">{court ? "Pas encore de sortie à lire." : lu ? "Elle n'a rien écrit." : "Sa sortie n'est plus sur le poste."}</p>}
      {lu !== "lecture" && lu?.coupee && <p className="px-1.5 pt-2 text-xs text-muted">Seule la fin de la sortie est montrée.</p>}
    </Rubrique>
  );
}

export function DetailParallele({ vu, session, arret }: { vu: { agent?: SousAgentVu; commande?: CommandeVue }; session: SessionSummary; arret: boolean }) {
  const { voirParallele, arreterSousAgent } = usePick("voirParallele", "arreterSousAgent");
  const { agent, commande } = vu;
  const x = lignesParallele({ agents: agent ? [{ ...agent, efface: undefined }] : [], commandes: commande ? [{ ...commande, efface: undefined }] : [] }, session.cwd)[0]!;
  const now = useHeure(x.fin === null);
  const [envoye, setEnvoye] = useState(false);
  // Toujours au travail après coup : l'arrêt n'a pas pris (le service a dit pourquoi), on peut le redemander.
  useEffect(() => {
    if (!envoye) return;
    const t = setTimeout(() => setEnvoye(false), 10_000);
    return () => clearTimeout(t);
  }, [envoye]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (e.key !== "Escape" || e.defaultPrevented || useStore.getState().sheet || el?.closest("input, textarea, [contenteditable=true], [role=dialog], [role=menu], [role=listbox]")) return;
      e.preventDefault();
      voirParallele(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [voirParallele]);
  const fini = x.etat !== "travail" && x.etat !== "inconnu";
  const arreter = () => {
    if (!arret) return voirParallele(x.id, true);
    arreterSousAgent(x.id);
    setEnvoye(true);
  };
  return (
    <>
      <button type="button" onClick={() => voirParallele(null)} className={`-mt-1.5 -ml-0.5 inline-flex h-[30px] items-center gap-1.5 self-start rounded-lg pr-2 pl-1 text-meta text-muted hover:bg-hover hover:text-ink max-sm:h-10 ${FOCUS}`}>
        <Trait d={D.gauche} taille={14} />
        Suivi
      </button>
      <div className="-mt-3.5 flex items-start gap-3 px-1.5">
        <div className="min-w-0 flex-1">
          <h1 className="text-[16px] leading-[22px] font-semibold text-balance [overflow-wrap:anywhere]">{x.nom}</h1>
          <div className="mt-1.5 flex flex-wrap items-center gap-x-2 text-meta text-muted">
            <span className="grid h-4 w-4 shrink-0 place-items-center">
              <Repere x={x} />
            </span>
            <span className="tabular-nums">{etatDit(x, now, agent?.kind)}</span>
            <Modele x={x} />
          </div>
          {x.etat === "echec" && <p className="mt-1.5 text-meta text-bad [overflow-wrap:anywhere]">{agent?.error ?? x.dit}</p>}
          {x.ton === "accent" && <p className="mt-1.5 text-meta text-accent-text">{x.dit}</p>}
        </div>
        {x.arretable && (
          <button type="button" disabled={envoye} onClick={arreter} className={`h-8 shrink-0 rounded-[9px] border border-line px-3 text-meta whitespace-nowrap hover:bg-hover disabled:opacity-50 max-sm:h-10 ${arret && !envoye ? "text-bad" : ""} ${FOCUS}`}>
            {envoye ? "Arrêt demandé" : arret ? "Confirmer l'arrêt" : "Arrêter"}
          </button>
        )}
      </div>
      {agent?.result && (
        <Rubrique titre="Ce qu'il a rendu" cote={<Copier texte={agent.result} />}>
          <div className="px-1.5 text-sm [&_.prose-msg]:text-sm">
            <Md text={agent.result} />
          </div>
        </Rubrique>
      )}
      {agent?.request && <Demande texte={agent.request} />}
      {/* Au travail, ses gestes en direct ; fini, repliés derrière leur résumé. */}
      {agent && <Gestes key={fini ? "fini" : "cours"} gestes={agent.gestes} sid={session.id} cwd={session.cwd} ouvert={!fini} />}
      {commande && <SortieCommande c={commande} sid={session.id} />}
    </>
  );
}

/** Barre fermée : qui travaille en parallèle, d'un coup d'œil. Un clic ouvre la barre, sur son détail s'il est seul. */
export function LigneSaisie({ agents, commandes, cwd }: Pick<Timeline, "agents" | "commandes"> & { cwd: string }) {
  const voir = useStore((s) => s.voirParallele);
  const actifs = useMemo(() => lignesParallele({ agents, commandes }, cwd).filter((x) => x.etat === "travail"), [agents, commandes, cwd]);
  const now = useHeure(actifs.length === 1);
  const seul = actifs.length === 1 ? actifs[0]! : null;
  if (!actifs.length) return null;
  return (
    <button type="button" onClick={() => voir(seul?.id ?? null)} className={`flex h-10 w-full items-center gap-2.5 rounded-xl border border-line bg-raised px-3.5 text-left text-meta hover:bg-sel max-sm:h-11 ${FOCUS}`}>
      <span className="text-muted">
        <Arc />
      </span>
      <b className="max-w-[60%] min-w-0 shrink-0 truncate font-medium">{seul ? seul.nom : `${actifs.length} process en cours`}</b>
      <span className={`min-w-0 flex-1 truncate ${seul?.ton === "accent" ? "text-accent-text" : "text-muted"}`}>{seul ? seul.dit : actifs.map((x) => x.nom).join(", ")}</span>
      {seul && <span className="shrink-0 text-xs text-muted tabular-nums">{dureeCourte(now - seul.debut)}</span>}
      <Trait d={D.droite} taille={12} className="text-muted" />
    </button>
  );
}

/** Dans le fil, à l'endroit où il est parti : son nom, qui ouvre son détail. */
export function LigneLancement({ id, titre, sid, cote }: { id: string; titre: string; sid: string | null; cote: boolean }) {
  const a = useStore((s) => (sid ? s.timelines[sid]?.agents.find((x) => x.id === id) : undefined));
  const voir = useStore((s) => s.voirParallele);
  if (!a) return <div className="min-h-7 text-[14px] leading-7 text-muted max-md:text-[15px]">{titre}</div>;
  const x = lignesParallele({ agents: [{ ...a, efface: undefined }], commandes: [] })[0]!;
  return (
    <button type="button" disabled={cote} onClick={() => voir(id)} className={`flex min-h-7 max-w-full items-center gap-2.5 rounded-md text-left text-[14px] leading-5 text-muted enabled:hover:text-ink disabled:cursor-default max-md:min-h-10 max-md:text-[15px] ${FOCUS}`}>
      <span className="grid h-4 w-4 shrink-0 place-items-center">
        <Repere x={x} />
      </span>
      <span className="min-w-0 truncate">
        <span className="font-medium text-ink">{titre}</span>
        {x.fin !== null && <span className="ml-2">{dureeCourte(x.fin - x.debut)}</span>}
      </span>
      {!cote && <Trait d={D.droite} taille={11} trait={1.8} className="opacity-70" />}
    </button>
  );
}
