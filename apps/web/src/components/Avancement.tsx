// Sous l'en-tête : où en est l'agent ouvert, en points reliés. Un clic ouvre ce que la ligne résume, le plan ou la todo.
import { useEffect, useMemo, useState } from "react";
import type { PlanEntry, SessionSummary } from "../../../../packages/protocol/src/index.ts";
import type { TodoVue } from "../../../../packages/protocol/src/todo.ts";
import { avancement, type Jalon } from "../lib/parcours.ts";
import { usePlan } from "../lib/plan-projet.ts";
import { useRelecture } from "../lib/relecture.ts";
import { api, keep, pref, useStore } from "../lib/store.ts";
import { avecListe } from "../lib/todo.ts";

const DIT: Record<Jalon["etat"], string> = { fait: "fait", livre: "fait, à vérifier", ici: "en cours", suite: "à faire" };
// Bleu : fait. Orange : ce qui reste. Plein ou en contour : vérifié ou pas encore, en cours ou pas commencé.
const ROND: Record<Jalon["etat"], string> = { fait: "bg-live", livre: "border border-live", ici: "bg-accent", suite: "border border-accent" };
const TRAIT: Record<Jalon["etat"], string> = { fait: "bg-live", livre: "bg-live", ici: "bg-accent/40", suite: "bg-accent/40" };

const CLE = "etapesRepliees";
/** Au-delà, des points illisibles : une seule ligne, bleue pour le fait, orange pour le reste. */
const POINTS_MAX = 12;

export function Avancement({ session, tick, liste, panneau }: { session: SessionSummary; tick: unknown; liste: PlanEntry[] | null; panneau: string | null }) {
  const vue = usePlan(session.id, null, 15_000);
  const [repliee, setRepliee] = useState(() => pref(CLE, false));
  const [todo, setTodo] = useState<TodoVue | null>(null);
  useEffect(() => setTodo(null), [session.id]); // celle d'un autre agent ne reste pas affichée le temps de la lecture
  // Une todo illisible se dit dans Suivi, avec sa raison : ici, il n'y a seulement rien à résumer.
  useRelecture(session.id, tick, () => api<TodoVue>(`/api/sessions/${session.id}/todo`).catch((): TodoVue => ({ presente: false })), setTodo, 400);
  const a = useMemo(() => avancement(vue?.suite ?? (vue?.plan ? [vue.plan] : []), avecListe(todo?.presente ? todo.lignes : [], liste)), [vue, todo, liste]);
  // Tant que le plan n'est pas lu, la todo ne prend pas sa place pour un instant.
  if (!a || !vue || panneau === (a.de === "plan" ? "plan" : "rail")) return null;
  const n = a.jalons.length;
  const ici = a.jalons.find((j) => j.etat === "ici");
  const replier = (oui: boolean) => (setRepliee(oui), keep(CLE, oui));
  // Repliée, il en reste un trait : la part faite, et de quoi la rouvrir.
  if (repliee)
    return (
      <button type="button" data-etapes="repliees" onClick={() => replier(false)} aria-expanded={false} aria-label={`Afficher les étapes, ${a.fait} sur ${n}`} title={`Afficher les étapes (${a.fait}/${n})`} className="group flex h-2.5 w-full shrink-0 items-start pointer-coarse:h-6">
        <Trait part={a.fait / n} className="h-0.5 w-full group-hover:h-1 group-focus-visible:h-1" />
      </button>
    );
  return (
    <div className="mx-3 flex h-7 shrink-0 items-center gap-1 pointer-coarse:h-11">
      <button
        type="button"
        data-avancement={a.de}
        onClick={() => (a.de === "plan" ? useStore.getState().set({ panel: "plan" }) : useStore.getState().voirParallele(null))}
        aria-label={`${a.titre} : ${a.fait} étape${a.fait > 1 ? "s" : ""} sur ${n}${ici ? `, en cours : ${ici.titre}` : ""}`}
        title={a.titre}
        className="flex h-full min-w-0 flex-1 items-center gap-3 rounded-lg px-3 text-left text-xs text-muted hover:text-ink focus-visible:outline-2 focus-visible:outline-accent"
      >
        {n > POINTS_MAX ? (
          <Trait part={a.fait / n} className="h-0.5 min-w-16 flex-1 rounded-full" />
        ) : (
          <span className="flex min-w-0 flex-1 items-center" aria-hidden>
            {a.jalons.map((j, i) => (
              <span key={i} data-jalon={j.etat} title={`${j.titre} : ${DIT[j.etat]}`} className={`flex items-center ${i > 0 ? "flex-1" : ""}`}>
                {i > 0 && <span className={`h-px min-w-1 flex-1 ${TRAIT[a.jalons[i - 1]!.etat]}`} />}
                <span className={`h-[7px] w-[7px] shrink-0 rounded-full ${ROND[j.etat]}`} />
              </span>
            ))}
          </span>
        )}
        {ici && <span className="max-w-[45%] shrink-0 truncate">{ici.titre}</span>}
        <span className="shrink-0 tabular-nums">
          {a.fait}/{n}
        </span>
      </button>
      <button type="button" onClick={() => replier(true)} aria-expanded aria-label="Replier les étapes" title="Replier les étapes" className="grid h-7 w-9 shrink-0 place-items-center rounded-lg text-muted hover:text-ink pointer-coarse:h-11">
        <svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <path d="M3 7.5 6 4.5l3 3" />
        </svg>
      </button>
    </div>
  );
}

function Trait({ part, className }: { part: number; className: string }) {
  return (
    <span aria-hidden className={`flex overflow-hidden ${className}`}>
      <span className="bg-live" style={{ width: `${part * 100}%` }} />
      <span className="flex-1 bg-accent/40" />
    </span>
  );
}
