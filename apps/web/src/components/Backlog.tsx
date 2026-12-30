// L'onglet Backlog : les questions de la session ouverte restées sans réponse, celles que l'agent attend
// puis celles mises de côté (forme de Designer). On y répond sur place.
import { useEffect, useState } from "react";
import type { SessionSummary } from "../../../../packages/protocol/src/index.ts";
import { attend, ilYa, parUrgence } from "../lib/questions.ts";
import { useReponse } from "../lib/reponse.ts";
import { usePick, useStore } from "../lib/store.ts";
import type { Ask } from "../lib/timeline.ts";
import { Decompte, useHeure } from "./Decompte.tsx";
import { Champs, depot } from "./Question.tsx";
import { LARGEUR_PANNEAU, PoigneePanneau, RightPanelBar } from "./RightPanelBar.tsx";

const FOCUS = "focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent";

export function Backlog({ session }: { session: SessionSummary }) {
  const { set, sentAsks } = usePick("set", "sentAsks");
  const asks = useStore((s) => s.timelines[session.id]?.asks);
  // Un fil qui a des événements et pas encore arrivé ne dit pas « aucune question ».
  const lu = useStore((s) => Boolean(s.timelines[session.id]) || session.lastSeq === 0);
  const [ouverte, setOuverte] = useState<string | null>(null);
  // Venue d'une tâche de Suivi, la question s'ouvre.
  const visee = useStore((s) => s.backlogVise);
  useEffect(() => {
    if (!visee) return;
    setOuverte(visee);
    set({ backlogVise: null });
  }, [visee, set]);
  // Envoyée, la question quitte la liste.
  const restent = parUrgence(asks ?? []).filter((a) => !sentAsks.includes(a.requestId));
  const heure = useHeure(restent.length > 0);
  const groupe = (titre: string, liste: Ask[], aide?: string) =>
    liste.length > 0 && (
      <section aria-label={titre} className="mb-[18px]">
        <h3 className="flex items-baseline gap-2 px-2 pb-1.5 text-meta font-medium text-muted">
          {titre} <span className="tabular-nums">{liste.length}</span>
        </h3>
        {aide && <p className="px-2 pb-2 text-xs text-muted">{aide}</p>}
        <ul>
          {liste.map((a) => (
            <Question key={a.requestId} a={a} heure={heure} ouverte={ouverte === a.requestId} basculer={() => setOuverte(ouverte === a.requestId ? null : a.requestId)} />
          ))}
        </ul>
      </section>
    );
  return (
    <aside aria-label="Backlog" className={`relative flex h-full w-full min-w-0 flex-col border-l border-line bg-bg pt-[env(safe-area-inset-top)] lg:shrink-0 ${LARGEUR_PANNEAU}`}>
      <PoigneePanneau />
      <RightPanelBar active="backlog" onClose={() => set({ panel: null })} />
      <div className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto px-2.5 pt-3.5 pb-[max(1rem,env(safe-area-inset-bottom))]">
        {!restent.length ? (
          <div className="px-7 py-14 text-center">
            <p className="text-sm text-ink">{lu ? "Aucune question en attente" : "Lecture…"}</p>
            {lu && <p className="mt-1 text-meta leading-normal text-muted">Les questions de l'agent restent ici tant que tu n'y as pas répondu.</p>}
          </div>
        ) : (
          <>
            {groupe("L'agent attend", restent.filter(attend))}
            {groupe("Mises de côté", restent.filter((a) => !attend(a)), "L'agent a continué sans elles. Ta réponse lui part en message.")}
          </>
        )}
      </div>
    </aside>
  );
}

function Question({ a, heure, ouverte, basculer }: { a: Ask; heure: number; ouverte: boolean; basculer: () => void }) {
  const autres = a.questions.length - 1;
  const meta = [
    a.deferredAt !== undefined ? `mise de côté ${ilYa(a.deferredAt, heure)}` : a.askedAt !== undefined ? ilYa(a.askedAt, heure) : null,
    autres > 0 ? `+${autres} question${autres > 1 ? "s" : ""}` : null,
  ].filter(Boolean);
  return (
    <li className={`rounded-[10px] ${ouverte ? "bg-sel" : "hover:bg-hover"}`}>
      <button type="button" aria-expanded={ouverte} onClick={basculer} className={`block w-full rounded-[10px] p-2.5 text-left ${FOCUS}`}>
        <span className="flex items-start gap-2.5">
          <span className={`min-w-0 flex-1 text-sm leading-[1.42] text-ink [overflow-wrap:anywhere] ${ouverte ? "" : "line-clamp-2"}`}>{a.questions[0]?.question}</span>
          <Decompte a={a} />
        </span>
        {meta.length > 0 && <span className="mt-1 block text-xs text-muted">{meta.join(" · ")}</span>}
      </button>
      {ouverte && <Reponse a={a} />}
    </li>
  );
}

/** La réponse sur place, avec les gestes de la carte du fil. Le brouillon est celui de la carte du fil. */
function Reponse({ a }: { a: Ask }) {
  const { set } = usePick("set");
  const reponse = useReponse(a);
  const { joindre, answers, reply, direct } = reponse;
  const envoyer = () => void (answers && reply(answers));
  // « Voir dans le fil » : la question passe sur la carte au-dessus de la saisie ; sur un écran étroit, le panneau la couvre et se ferme.
  const voir = () => set({ askFocus: a.requestId, ...(window.innerWidth < 1024 ? { panel: null } : {}) });
  return (
    <div {...depot(joindre)} className="space-y-4 px-2.5 pb-2.5">
      <Champs a={a} reponse={reponse} envoyer={envoyer} sansTitre />
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" onClick={voir} className={`mr-auto min-h-9 rounded-lg px-1.5 text-xs text-muted hover:text-ink doigt:min-h-11 ${FOCUS}`}>
          Voir dans le fil
        </button>
        <button type="button" onClick={() => reply(null)} className={`min-h-9 rounded-[9px] px-3 text-meta font-medium text-muted hover:bg-hover hover:text-ink doigt:min-h-11 ${FOCUS}`}>
          Écarter
        </button>
        {(!direct || answers) && (
          <button type="button" onClick={envoyer} disabled={!answers} className={`min-h-9 rounded-[9px] border border-ink bg-ink px-3 text-meta font-medium text-bg disabled:opacity-50 doigt:min-h-11 ${FOCUS}`}>
            Envoyer
          </button>
        )}
      </div>
    </div>
  );
}
