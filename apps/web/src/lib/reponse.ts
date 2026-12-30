// La réponse en cours d'une question : la carte au-dessus de la saisie et le Backlog écrivent la même.
import { useCallback, useMemo } from "react";
import { create } from "zustand";
import { ecrireReponse, lireReponse, oublierReponse } from "./brouillons.ts";
import { aMontrer, commencee, dUnGeste, toAnswers, toggle, type Draft } from "./questions.ts";
import { useStore } from "./store.ts";
import type { Ask } from "./timeline.ts";

const useBrouillons = create<Record<string, Draft[]>>(() => ({}));

/** La question que montre la carte au-dessus de la saisie ; le panneau de droite marque la même. */
export function useQuestionMontree(asks: Ask[]): Ask | undefined {
  const choisie = useStore((s) => s.askFocus);
  const vifs = useBrouillons();
  return useMemo(() => {
    const parId = new Map(asks.map((a) => [a.requestId, a]));
    return aMontrer(asks, choisie, (id) => commencee(vifs[id] ?? lireReponse(id, parId.get(id)!.questions.length)));
  }, [asks, choisie, vifs]);
}

export function useReponse(a: Ask) {
  // Ce qui est coché ou écrit se range à chaque geste : une carte qui disparaît (une autorisation
  // passe devant, on change de session) se retrouve telle qu'on l'a laissée.
  const vif = useBrouillons((s) => s[a.requestId]);
  const range = useMemo(() => lireReponse(a.requestId, a.questions.length), [a.requestId, a.questions.length]);
  const drafts = vif ?? range;
  const setDrafts = useCallback(
    (f: (ds: Draft[]) => Draft[]) => {
      const next = f(useBrouillons.getState()[a.requestId] ?? lireReponse(a.requestId, a.questions.length));
      ecrireReponse(a.requestId, next);
      useBrouillons.setState({ [a.requestId]: next });
    },
    [a.requestId, a.questions.length],
  );
  const answers = useMemo(() => toAnswers(a.questions, drafts), [a.questions, drafts]);
  const repondre = useStore((s) => s.reply);
  /** `null` : la question est écartée. */
  const reply = (reponses: Parameters<typeof repondre>[1]) => {
    if (repondre(a.requestId, reponses)) oublierReponse(a.requestId);
  };
  // D'un seul geste, sauf si une réponse libre est déjà écrite : le clic coche alors, sans l'emporter.
  const direct = dUnGeste(a.questions);
  const pick = (i: number, label: string) => {
    if (direct && !drafts[0]!.other.trim()) return reply([{ selected: [label] }]);
    setDrafts((ds) => ds.map((d, j) => (j === i ? toggle(a.questions[i]!, d, label) : d)));
  };
  return { drafts, setDrafts, answers, reply, direct, pick };
}
