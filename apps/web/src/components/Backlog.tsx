// Le Backlog, un espace de Suivi : les questions de la session restées sans réponse, celles que l'agent attend
// puis celles mises de côté. On y répond sur place. Il se plie ; sans question, il n'existe pas.
import { useEffect, useState } from "react";
import type { SessionSummary } from "../../../../packages/protocol/src/index.ts";
import { attend, enAttente, ilYa, parUrgence } from "../lib/questions.ts";
import { useReponse } from "../lib/reponse.ts";
import { keep, pref, usePick, useStore } from "../lib/store.ts";
import type { Ask } from "../lib/timeline.ts";
import { Decompte, useHeure } from "./Decompte.tsx";
import { D, Trait } from "./Pictos.tsx";
import { Champs, depot } from "./Question.tsx";

const FOCUS = "focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent";

export function Backlog({ session }: { session: SessionSummary }) {
  const { set, sentAsks } = usePick("set", "sentAsks");
  const asks = useStore((s) => s.timelines[session.id]?.asks);
  const [plie, setPlie] = useState(() => pref("backlogPlie", false));
  const plier = (oui: boolean) => {
    setPlie(oui);
    keep("backlogPlie", oui);
  };
  const [ouverte, setOuverte] = useState<string | null>(null);
  // Venue d'une tâche de Suivi, la question s'ouvre.
  const visee = useStore((s) => s.backlogVise);
  useEffect(() => {
    if (!visee) return;
    setPlie(false);
    setOuverte(visee);
    set({ backlogVise: null });
  }, [visee, set]);
  // Envoyée, la question quitte la liste.
  const restent = parUrgence(asks ?? []).filter((a) => !sentAsks.includes(a.requestId));
  const heure = useHeure(restent.length > 0);
  if (!restent.length) return null;
  const attendent = restent.filter(attend);
  const groupe = (titre: string, liste: Ask[], aide?: string) =>
    liste.length > 0 && (
      <div role="group" aria-label={titre}>
        <h3 className="px-2.5 pt-2 pb-1 text-xs text-muted" title={aide}>
          {titre}
        </h3>
        <ul>
          {liste.map((a) => (
            <Question key={a.requestId} a={a} heure={heure} ouverte={ouverte === a.requestId} basculer={() => setOuverte(ouverte === a.requestId ? null : a.requestId)} />
          ))}
        </ul>
      </div>
    );
  return (
    <section aria-label="Backlog" data-aide="backlog">
      <button type="button" aria-expanded={!plie} onClick={() => plier(!plie)} className={`mb-1.5 flex min-h-8 w-full items-center gap-2 rounded-lg px-1.5 text-left text-meta text-muted hover:bg-hover hover:text-ink doigt:min-h-11 ${FOCUS}`}>
        <Trait d={D.droite} taille={12} className={`shrink-0 transition-transform ${plie ? "" : "rotate-90"}`} />
        <h2 className="shrink-0 font-medium">Backlog</h2>
        {/* Plié, il dit encore la première question. */}
        <span className="min-w-0 flex-1 truncate text-xs">{plie && enAttente(restent)[0]!.titre}</span>
        {attendent.length > 0 && <span aria-hidden className="h-2 w-2 shrink-0 rounded-full bg-accent" />}
        <span className="shrink-0 text-xs tabular-nums">{restent.length}</span>
      </button>
      {!plie && (
        <div className="rounded-xl border border-line bg-raised p-[5px]">
          {groupe("L'agent attend", attendent)}
          {groupe("Mises de côté", restent.filter((a) => !attend(a)), "L'agent a continué sans elles. Ta réponse lui part en message.")}
        </div>
      )}
    </section>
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
