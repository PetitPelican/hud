// Sous l'en-tête : où en est l'agent ouvert, en points reliés. Un clic ouvre ce que la ligne résume, le plan ou la todo.
import { useEffect, useMemo, useState } from "react";
import type { PlanEntry, SessionSummary } from "../../../../packages/protocol/src/index.ts";
import type { TodoVue } from "../../../../packages/protocol/src/todo.ts";
import { avancement, type Jalon } from "../lib/parcours.ts";
import { usePlan } from "../lib/plan-projet.ts";
import { useRelecture } from "../lib/relecture.ts";
import { api, useStore } from "../lib/store.ts";
import { avecListe } from "../lib/todo.ts";

const DIT: Record<Jalon["etat"], string> = { fait: "fait", livre: "fait, à vérifier", ici: "en cours", suite: "à faire" };
// Bleu : fait. Orange : ce qui reste. Plein ou en contour : vérifié ou pas encore, en cours ou pas commencé.
const ROND: Record<Jalon["etat"], string> = { fait: "bg-live text-bg", livre: "border border-live text-live", ici: "bg-accent", suite: "border border-accent" };
const TRAIT: Record<Jalon["etat"], string> = { fait: "bg-live", livre: "bg-live", ici: "bg-accent/40", suite: "bg-accent/40" };

/** Les noms sous les points quand ils tiennent ; sinon les points seuls, et le nom de l'étape en cours devant eux. */
const place = (n: number) =>
  n <= 4
    ? { nom: "hidden @min-[520px]:block", ici: "@min-[520px]:hidden", bout: "last:flex-none @min-[520px]:last:flex-1", liste: "" }
    : n <= 7
      ? { nom: "hidden @min-[860px]:block", ici: "@min-[860px]:hidden", bout: "last:flex-none @min-[860px]:last:flex-1", liste: "" }
      : { nom: "hidden", ici: "", bout: "last:flex-none", liste: n > 12 ? "hidden @min-[520px]:flex" : "" };

export function Avancement({ session, tick, liste, panneau }: { session: SessionSummary; tick: unknown; liste: PlanEntry[] | null; panneau: string | null }) {
  const vue = usePlan(session.id, null, 15_000);
  const [todo, setTodo] = useState<TodoVue | null>(null);
  useEffect(() => setTodo(null), [session.id]); // celle d'un autre agent ne reste pas affichée le temps de la lecture
  // Une todo illisible se dit dans Suivi, avec sa raison : ici, il n'y a seulement rien à résumer.
  useRelecture(session.id, tick, () => api<TodoVue>(`/api/sessions/${session.id}/todo`).catch((): TodoVue => ({ presente: false })), setTodo, 400);
  const a = useMemo(() => avancement(vue?.suite ?? (vue?.plan ? [vue.plan] : []), avecListe(todo?.presente ? todo.lignes : [], liste)), [vue, todo, liste]);
  // Tant que le plan n'est pas lu, la todo ne prend pas sa place pour un instant.
  if (!a || !vue || panneau === (a.de === "plan" ? "plan" : "rail")) return null;
  const n = a.jalons.length;
  const ici = a.jalons.find((j) => j.etat === "ici");
  const c = place(n);
  return (
    <div className="@container mx-3 mb-1 shrink-0">
      <button
        type="button"
        data-avancement={a.de}
        onClick={() => (a.de === "plan" ? useStore.getState().set({ panel: "plan" }) : useStore.getState().voirParallele(null))}
        aria-label={`${a.titre} : ${a.fait} étape${a.fait > 1 ? "s" : ""} sur ${n}${ici ? `, en cours : ${ici.titre}` : ""}`}
        className="flex min-h-9 w-full items-start gap-4 rounded-lg px-3 py-2 text-left text-xs hover:bg-hover focus-visible:outline-2 focus-visible:outline-accent pointer-coarse:min-h-11 pointer-coarse:items-center"
      >
        {ici && <span className={`max-w-[50%] shrink truncate text-ink ${c.ici}`}>{ici.titre}</span>}
        <span className={`flex min-w-0 flex-1 ${c.liste}`} aria-hidden>
          {a.jalons.map((j, i) => (
            <span key={i} data-jalon={j.etat} title={`${j.titre} : ${DIT[j.etat]}`} className={`min-w-0 flex-1 ${c.bout}`}>
              <span className="flex h-4 items-center">
                <span className={`grid h-3.5 w-3.5 shrink-0 place-items-center rounded-full ${ROND[j.etat]}`}>
                  {(j.etat === "fait" || j.etat === "livre") && (
                    <svg width="8" height="8" viewBox="0 0 8 8" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M1.5 4.2 3.2 5.9 6.5 2.3" />
                    </svg>
                  )}
                </span>
                {i < n - 1 && <span className={`mx-1 h-px min-w-1 flex-1 ${TRAIT[j.etat]}`} />}
              </span>
              <span className={`mt-1 truncate pr-3 ${c.nom} ${j.etat === "ici" ? "font-medium text-ink" : "text-muted"}`}>{j.titre}</span>
            </span>
          ))}
        </span>
        <span className="ml-auto shrink-0 leading-4 text-muted tabular-nums">
          {a.fait}/{n}
        </span>
      </button>
    </div>
  );
}
