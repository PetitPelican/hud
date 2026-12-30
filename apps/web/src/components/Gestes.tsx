// Le détail des gestes d'un agent : une ligne par geste, dite en clair, qui se déplie ou s'ouvre (forme de Designer,
// `fil-gestes`). Sert au détail d'un sous-agent.
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { useDetails } from "../lib/details.ts";
import { commandeDe, commandeUtile, compteDiff, gestesCaches, lireGeste, resumeGestes, sorteDetail } from "../lib/gestes.ts";
import { dureeCourte } from "../lib/parallele.ts";
import { useStore } from "../lib/store.ts";
import type { Tool } from "../lib/timeline.ts";
import { Ligne } from "./Ligne.tsx";
import { D, Trait } from "./Pictos.tsx";
import { DiffView } from "./Thread.tsx";

/** « Copier », qui dit « Copié » un instant. */
export function Copier({ texte, className = "" }: { texte: string; className?: string }) {
  const [fait, setFait] = useState(false);
  return (
    <button
      type="button"
      onClick={() =>
        void navigator.clipboard?.writeText(texte).then(() => {
          setFait(true);
          setTimeout(() => setFait(false), 1500);
        })
      }
      className={`rounded-md text-xs text-muted hover:text-ink max-sm:min-h-10 ${className}`}
    >
      {fait ? "Copié" : "Copier"}
    </button>
  );
}

/** Douze lignes du dépli : 12 px sur 1,65, plus la marge du haut. */
const HAUT_DOUZE = 248;

/** Une commande et ce qu'elle a rendu, dans un même cadre. `court` : douze lignes, puis « Tout afficher ». */
export function BlocCommande({ commande, sortie, className = "bg-surface", court = false }: { commande: string; sortie?: string; className?: string; court?: boolean }) {
  const pre = "m-0 px-3 py-2.5 font-mono text-xs leading-[1.65] whitespace-pre-wrap [overflow-wrap:anywhere]";
  const ref = useRef<HTMLDivElement>(null);
  const [tout, setTout] = useState(false);
  const [depasse, setDepasse] = useState(false);
  useLayoutEffect(() => {
    if (court && !tout && ref.current) setDepasse(ref.current.scrollHeight > ref.current.clientHeight + 1);
  }, [court, tout, commande, sortie]);
  return (
    <div className={`overflow-hidden rounded-lg ${className}`}>
      <div ref={ref} className={court ? (tout ? "" : "overflow-hidden") : "max-h-96 overflow-y-auto"} style={court && !tout ? { maxHeight: HAUT_DOUZE } : undefined}>
        <pre className={`${pre} text-ink`}>{commande}</pre>
        {sortie && <pre className={`${pre} pt-0 text-muted`}>{sortie}</pre>}
      </div>
      {court && depasse && !tout && (
        <button type="button" onClick={() => setTout(true)} className="w-full border-t border-line px-3 py-1.5 text-left text-xs text-muted hover:text-ink max-sm:min-h-10">
          Tout afficher
        </button>
      )}
    </div>
  );
}

type Ou = { sid: string | null; cwd?: string; /** Fil montré à côté : on regarde sans agir. */ cote?: boolean };

/** Sous une commande : le dossier, « Copier », « Ouvrir dans le terminal » (écrite, jamais lancée). */
function PiedCommande({ commande, dossier, sid, cote }: { commande: string; dossier?: string } & Ou) {
  const code = useStore((s) => Boolean(sid && s.sessions[sid]?.kind === "code"));
  // Sur plusieurs lignes, le shell lancerait les premières en les recevant : le geste n'est pas offert.
  const terminal = code && !cote && !commande.includes("\n");
  return (
    <div className="mt-1.5 flex items-center justify-end gap-3 text-xs text-muted">
      <span className="mr-auto min-w-0 truncate">{dossier}</span>
      <Copier texte={commande} className="shrink-0" />
      {terminal && (
        <button type="button" onClick={() => void useStore.getState().runCommand(sid!, commande, true)} className="shrink-0 rounded-md hover:text-ink max-sm:min-h-10">
          Ouvrir dans le terminal
        </button>
      )}
    </div>
  );
}

function Detail({ t, sid, cwd, cote, ouvrir }: { t: Tool; ouvrir?: () => void } & Ou) {
  const d = useDetails(t, sid, true);
  const sorte = sorteDetail(t);
  if (d.etat !== "pret") return <p className="text-xs text-muted">{d.etat === "rate" ? "Le détail n'a pas pu être lu. Referme puis rouvre la ligne pour réessayer." : "Lecture du détail…"}</p>;
  // Au téléphone, pas de survol : « Ouvrir » est dans le dépli.
  const dedans = ouvrir && (
    <button type="button" onClick={ouvrir} className="mt-1.5 min-h-10 rounded-[7px] bg-sel px-3 text-xs text-ink sm:hidden">
      Ouvrir
    </button>
  );
  if (sorte === "diff" && d.diff) return <><DiffView oldText={d.diff.oldText} newText={d.diff.newText} />{dedans}</>;
  const i = d.input && typeof d.input === "object" ? (d.input as Record<string, unknown>) : {};
  if (sorte === "texte") return <p className="text-meta leading-[1.55] whitespace-pre-wrap [overflow-wrap:anywhere]">{String(i.message ?? "")}</p>;
  const commande = sorte === "commande" ? commandeUtile(commandeDe(i) ?? t.title) : t.title;
  const dossier = typeof i.cwd === "string" ? i.cwd : typeof i.Cwd === "string" ? i.Cwd : cwd;
  return (
    <>
      <BlocCommande commande={commande.replace(/ && /g, "\n&& ")} sortie={d.output} court />
      {sorte === "commande" ? <PiedCommande commande={commande} dossier={dossier} sid={sid} cote={cote} /> : <div className="mt-1.5 flex justify-end"><Copier texte={d.output ?? ""} /></div>}
      {dedans}
    </>
  );
}

/** La durée d'une commande, d'après ses événements ; elle court tant qu'elle tourne. */
function useDuree(t: Tool, enCours: boolean): string | null {
  const court = t.kind === "execute" && enCours && t.startedAt !== undefined;
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!court) return;
    setNow(Date.now());
    const i = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(i);
  }, [court]);
  if (t.kind !== "execute" || t.startedAt === undefined) return null;
  const fin = enCours ? now : t.endedAt;
  return fin === undefined ? null : dureeCourte(Math.max(1000, fin - t.startedAt));
}

function LigneGeste({ t, sid, cwd, cote }: { t: Tool } & Ou) {
  const [ouvert, setOuvert] = useState(false);
  const g = lireGeste(t, { cwd, nom: (id) => useStore.getState().sessions[id]?.title });
  const plie = sorteDetail(t);
  const enCours = t.status === "pending" || t.status === "in_progress";
  const rate = t.status === "failed";
  const c = t.kind === "edit" && t.diff && !rate ? (t.diff.compte ?? (t.coupe?.diff ? null : compteDiff(t.diff))) : null;
  const duree = useDuree(t, enCours);
  const ouvrable = cote ? undefined : g.ouvre;
  const ouvrir = () => useStore.getState().openFile(ouvrable!);
  return (
    <>
      <div className={`group relative flex items-center rounded-lg focus-within:bg-hover hover:bg-hover ${ouvert ? "bg-hover" : ""}`}>
        <button
          type="button"
          disabled={!plie && !ouvrable}
          aria-expanded={plie ? ouvert : undefined}
          onClick={() => (plie ? setOuvert(!ouvert) : ouvrir())}
          title={t.paths[0] ?? commandeDe(t.input) ?? t.title}
          className="flex h-[34px] min-w-0 flex-1 items-center gap-2.5 rounded-lg px-2.5 text-left text-meta whitespace-nowrap focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent disabled:cursor-default max-sm:h-10"
        >
          <Trait d={D[g.ic]} className={rate ? "text-bad" : "text-muted"} />
          <span className={`min-w-0 truncate ${enCours ? "shimmer-text" : "text-ink"}`}>{g.titre}</span>
          {g.detail && !(ouvert && plie === "texte") && <span className={`min-w-0 flex-[1_9_0] truncate text-muted ${g.lieu ? "max-sm:hidden" : ""}`}>{g.detail}</span>}
          {(rate || c || duree) && (
            <span className={`ml-auto shrink-0 text-xs tabular-nums ${rate ? "text-bad" : ""} ${ouvrable ? "sm:group-focus-within:hidden sm:group-hover:hidden" : ""}`}>
              {rate ? "échec" : c ? <><span className="text-ok">+{c.plus}</span><span className="ml-1.5 text-bad">−{c.moins}</span></> : duree}
            </span>
          )}
        </button>
        {ouvrable && (
          <button type="button" onClick={ouvrir} className="mr-1.5 hidden h-6 shrink-0 rounded-[7px] bg-sel px-2 text-xs text-ink group-focus-within:block group-hover:block max-sm:!hidden">
            Ouvrir
          </button>
        )}
      </div>
      {ouvert && plie && (
        <div className="mt-1 mr-1.5 mb-2 ml-9 max-sm:ml-2.5">
          <Detail t={t} sid={sid} cwd={cwd} cote={cote} ouvrir={ouvrable ? ouvrir : undefined} />
        </div>
      )}
    </>
  );
}

/** La carte des gestes : les huit derniers, le reste derrière « Voir les … précédents ». */
function CarteGestes({ gestes, sid, cwd, cote }: { gestes: Tool[] } & Ou) {
  const [tout, setTout] = useState(false);
  const caches = gestesCaches(gestes.length, tout);
  return (
    <div className="rounded-xl border border-line bg-raised p-[5px] text-meta text-muted">
      {caches > 0 && (
        <button type="button" onClick={() => setTout(true)} className="h-8 w-full rounded-lg pr-2.5 pl-9 text-left text-meta hover:bg-hover hover:text-ink max-sm:h-11">
          Voir les {caches} gestes précédents
        </button>
      )}
      {gestes.slice(caches).map((t) => (
        <LigneGeste key={t.id} t={t} sid={sid} cwd={cwd} cote={cote} />
      ))}
    </div>
  );
}

function Resume({ gestes, separateur }: { gestes: Tool[]; separateur: string }) {
  const r = resumeGestes(gestes);
  return (
    <>
      {r.parts.map((x, i) => (
        <span key={x}>
          {i > 0 && separateur}
          <span className="whitespace-nowrap">{x}</span>
        </span>
      ))}
      {r.echecs > 0 && (
        <>
          {separateur}
          <span className="whitespace-nowrap text-bad">{`${r.echecs} échec${r.echecs > 1 ? "s" : ""}`}</span>
        </>
      )}
    </>
  );
}

/** La ligne des gestes dans le fil : « 2 fichiers modifiés, 1 commande », qui se déplie sur la carte. */
export function LigneGestes({ gestes, sid, cwd, cote, detaille, avant }: { gestes: Tool[]; detaille: boolean; /** La réflexion glissée entre ces gestes. */ avant?: ReactNode } & Ou) {
  const [ouvert, setOuvert] = useState(detaille);
  useEffect(() => {
    setOuvert(detaille);
  }, [detaille]);
  const r = resumeGestes(gestes);
  const genres = gestes.map((t) => lireGeste(t).ic);
  const picto = genres.includes("edit") ? "edit" : (["read", "execute", "search", "message", "montre"] as const).find((k) => genres.includes(k)) ?? "other";
  return (
    <Ligne
      d={D[picto]}
      renvoi
      ouvert={ouvert}
      basculer={() => setOuvert(!ouvert)}
      detail={
        <>
          {avant}
          <CarteGestes gestes={gestes} sid={sid} cwd={cwd} cote={cote} />
        </>
      }
    >
      <span className={r.enCours ? "shimmer-text" : undefined}>
        <Resume gestes={gestes} separateur=", " />
      </span>
    </Ligne>
  );
}

/** Le résumé, qui se déplie sur la carte des gestes. `ouvert` : l'état de départ. */
export function Gestes({ gestes, sid, cwd, ouvert: depart }: { gestes: Tool[]; sid: string | null; cwd?: string; ouvert: boolean }) {
  const [ouvert, setOuvert] = useState(depart);
  if (!gestes.length) return null;
  return (
    <div className="text-meta text-muted">
      <button type="button" aria-expanded={ouvert} onClick={() => setOuvert(!ouvert)} className="inline-flex items-start gap-2 rounded-md px-1.5 py-[3px] text-left leading-5 hover:text-ink max-sm:min-h-10 max-sm:items-center">
        <Trait d={D.droite} taille={11} className={`mt-[5px] transition-transform max-sm:mt-0 ${ouvert ? "rotate-90" : ""}`} />
        <span>
          <Resume gestes={gestes} separateur=" · " />
        </span>
      </button>
      {ouvert && (
        <div className="mt-1.5">
          <CarteGestes gestes={gestes} sid={sid} cwd={cwd} />
        </div>
      )}
    </div>
  );
}
