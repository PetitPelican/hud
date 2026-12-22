// La carte des questions de l'agent, comme celle de l'app Claude : une pastille
// lettre par option, une flèche, et une ligne « Autre chose » pour répondre librement. Une question seule à choix unique se répond d'un seul geste ;
// dès qu'il y en a plusieurs, ou qu'on peut en cocher plusieurs, on coche puis on envoie.
import { useEffect, useMemo, useState } from "react";
import { useStore } from "../lib/store.ts";
import { ecrireReponse, lireReponse, oublierReponse } from "../lib/brouillons.ts";
import type { Ask } from "../lib/timeline.ts";
import { delaiLu, optionKey, optionLetter, toAnswers, toggle, type Draft } from "../lib/questions.ts";

export function QuestionCard({ a, more = 0 }: { a: Ask; more?: number }) {
  const store = useStore((s) => s.reply);
  const [collapsed, setCollapsed] = useState(false);
  // Ce qui est coché ou écrit se range à chaque geste : une carte qui disparaît (une autorisation
  // passe devant, on change de session) se retrouve telle qu'on l'a laissée.
  const [drafts, setDraftsState] = useState<Draft[]>(() => lireReponse(a.requestId, a.questions.length));
  const setDrafts = (f: (ds: Draft[]) => Draft[]) =>
    setDraftsState((ds) => {
      const next = f(ds);
      ecrireReponse(a.requestId, next);
      return next;
    });
  const answers = useMemo(() => toAnswers(a.questions, drafts), [a.questions, drafts]);
  // D'un seul geste : une seule question, un seul choix possible.
  const direct = a.questions.length === 1 && !a.questions[0]!.multiSelect;
  const reply = (answer: Parameters<typeof store>[1]) => {
    if (store(a.requestId, answer)) oublierReponse(a.requestId);
  };
  const send = () => answers && reply(answers);
  const pick = (i: number, label: string) => {
    const q = a.questions[i]!;
    if (direct && !drafts[0]!.other.trim()) return reply([{ selected: [label] }]);
    setDrafts((ds) => ds.map((d, j) => (j === i ? toggle(q, d, label) : d)));
  };

  // Au clavier, hors d'un champ : la lettre (ou le rang) coche une option de la question quand elle est seule, Entrée envoie.
  useEffect(() => {
    if (collapsed || a.questions.length !== 1) return;
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (el && (el.tagName === "TEXTAREA" || el.tagName === "INPUT" || el.tagName === "SELECT" || el.isContentEditable)) return;
      const o = a.questions[0]!.options[optionKey(e.key, a.questions[0]!.options.length)];
      // La touche coche sans envoyer : une frappe égarée (un mot tapé hors du champ) ne répond pas à la place de l'humain.
      if (o) {
        e.preventDefault();
        setDrafts((ds) => ds.map((d, j) => (j === 0 ? toggle(a.questions[0]!, d, o.label) : d)));
      } else if (e.key === "Enter" && answers) {
        e.preventDefault();
        send();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const heading = a.questions.length > 1 ? `L'agent te pose ${a.questions.length} questions` : "L'agent te pose une question";

  if (collapsed) {
    return (
      <div role="region" aria-label="Question repliée" className="rounded-2xl border border-line bg-raised px-3.5 py-2.5 shadow-lg">
        <button
          type="button"
          onClick={() => setCollapsed(false)}
          aria-expanded={false}
          className="flex w-full items-center gap-2.5 text-left"
        >
          <span className="h-2 w-2 shrink-0 rounded-full bg-accent" aria-hidden />
          <span className="text-sm font-medium text-ink">{heading}</span>
          <span className="min-w-0 flex-1 truncate text-xs text-muted">{a.questions[0]?.question}</span>
          <span className="shrink-0 rounded-lg border border-line bg-surface px-2.5 py-1 text-xs font-medium text-ink hover:bg-hover">
            Déplier
          </span>
        </button>
      </div>
    );
  }

  return (
    <div role="alertdialog" aria-label="Question de l'agent" className="flex max-h-[70dvh] flex-col rounded-2xl border border-line bg-raised p-4 shadow-lg">
      <div className="flex items-center justify-between gap-3">
        <div className="flex min-w-0 items-baseline gap-2">
          <div className="text-sm font-medium">{heading}</div>
          {more > 0 && <div className="shrink-0 text-xs text-muted">puis {more} autre{more > 1 ? "s" : ""}</div>}
        </div>
        <button
          type="button"
          onClick={() => setCollapsed(true)}
          aria-expanded={true}
          title="Replier pour lire la conversation au-dessus"
          className="flex shrink-0 items-center gap-1 rounded-lg border border-line px-2.5 py-1 text-xs text-muted hover:bg-hover hover:text-ink"
        >
          <span>Replier</span>
          <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden>
            <path d="M2 3.5 5 6.5 8 3.5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </button>
      </div>
      {a.deferred !== undefined && (
        <p className="mt-1.5 text-meta leading-snug text-muted">
          Mise de côté après {delaiLu(a.deferred)} sans réponse : l'agent a continué ce qui n'en dépendait pas. Ta réponse lui partira en message.
        </p>
      )}
      {/* Les questions défilent ; les boutons d'envoi restent toujours sous le pouce. */}
      <div className="-mr-2 mt-3 min-h-0 flex-1 space-y-5 overflow-y-auto pr-2">
        {a.questions.map((q, i) => {
          const d = drafts[i]!;
          return (
            <fieldset key={i} className="min-w-0">
              <legend className="mb-2 w-full">
                {q.header && <span className="mr-2 inline-block rounded-full border border-line px-2 py-0.5 align-middle text-meta font-medium text-muted">{q.header}</span>}
                <span className="align-middle leading-relaxed [overflow-wrap:anywhere]">{q.question}</span>
                {q.multiSelect && <span className="ml-2 align-middle text-xs text-muted">plusieurs choix possibles</span>}
              </legend>
              <div className="space-y-1.5">
                {q.options.map((o, j) => {
                  const on = d.selected.includes(o.label);
                  return (
                    <button
                      key={o.label}
                      type="button"
                      role={q.multiSelect ? "checkbox" : "radio"}
                      aria-checked={on}
                      onClick={() => pick(i, o.label)}
                      className={`group/opt flex min-h-11 w-full items-start gap-3 rounded-xl border px-3 py-2 text-left ${on ? "border-ink/40 bg-hover" : "border-transparent hover:bg-hover"}`}
                    >
                      <span
                        aria-hidden
                        className={`mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-md border text-2xs font-medium ${on ? "border-ink bg-ink text-raised" : "border-line bg-surface text-muted"}`}
                      >
                        {on ? "✓" : optionLetter(j)}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-sm font-medium [overflow-wrap:anywhere]">{o.label}</span>
                        {o.description && <span className="block text-meta leading-snug text-muted [overflow-wrap:anywhere]">{o.description}</span>}
                      </span>
                      <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden className="mt-1 shrink-0 text-muted opacity-50 group-hover/opt:opacity-100">
                        <path d="M3 8h10M9 4l4 4-4 4" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                      </svg>
                    </button>
                  );
                })}
                {/* « Autre chose » : la réponse libre, une ligne comme les autres, au crayon. */}
                <label className="flex min-h-11 w-full items-center gap-3 rounded-xl px-3 py-1 focus-within:bg-hover hover:bg-hover">
                  <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden className="shrink-0 text-muted">
                    <path d="M12.5 4.5l3 3-8 8H4.5v-3zM11 6l3 3" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                <input
                  type="text"
                  value={d.other}
                  onChange={(e) => setDrafts((ds) => ds.map((x, j) => (j === i ? { ...x, other: e.target.value } : x)))}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !e.nativeEvent.isComposing && answers) {
                      e.preventDefault();
                      send();
                    }
                  }}
                  placeholder={q.options.length ? "Autre chose…" : "Ta réponse…"}
                  aria-label={q.options.length ? `Autre réponse à : ${q.question}` : q.question}
                  className="sans-contour block min-h-9 w-full bg-transparent py-1 text-sm placeholder:text-muted"
                />
                </label>
              </div>
            </fieldset>
          );
        })}
      </div>
      <div className="mt-4 flex shrink-0 flex-wrap justify-end gap-2">
        {/* D'un seul geste, l'envoi ne sert qu'à la réponse libre, ou au choix coché au clavier. */}
        {(!direct || answers) && (
        <button
          type="button"
          onClick={send}
          disabled={!answers}
          className="hud-btn-neon min-h-11 rounded-xl px-4 py-2 text-sm font-medium"
        >
          Envoyer
        </button>
        )}
        <button type="button" onClick={() => reply(null)} className="order-first mr-auto min-h-11 rounded-xl px-3 py-2 text-sm text-muted hover:bg-hover hover:text-ink">
          Écarter
        </button>
      </div>
    </div>
  );
}
