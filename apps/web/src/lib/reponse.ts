// La réponse en cours d'une question : la carte au-dessus de la saisie et le Backlog écrivent la même.
import { useCallback, useMemo, useState } from "react";
import { ecrireReponse, lireReponse } from "./brouillons.ts";
import { MAX_IMAGES } from "./compose.ts";
import { prepareImage, type Draft as Image } from "./images.ts";
import { aMontrer, commencee, dUnGeste, obstacleImages, toAnswers, toggle, type Draft } from "./questions.ts";
import { motiver, useBrouillons, useImages, useMotifs } from "./reponse-pieces.ts";
import { useStore } from "./store.ts";
import type { Ask } from "./timeline.ts";

/** La question que montre la carte au-dessus de la saisie ; le panneau de droite marque la même. */
export function useQuestionMontree(asks: Ask[]): Ask | undefined {
  const choisie = useStore((s) => s.askFocus);
  const vifs = useBrouillons();
  const images = useImages();
  return useMemo(() => {
    const parId = new Map(asks.map((a) => [a.requestId, a]));
    return aMontrer(asks, choisie, (id) => commencee(vifs[id] ?? lireReponse(id, parId.get(id)!.questions.length), images[id]));
  }, [asks, choisie, vifs, images]);
}

export function useReponse(a: Ask) {
  // Ce qui est coché ou écrit se range à chaque geste : une carte qui disparaît (une autorisation
  // passe devant, on change de session) se retrouve telle qu'on l'a laissée.
  const vif = useBrouillons((s) => s[a.requestId]);
  const range = useMemo(() => lireReponse(a.requestId, a.questions.length), [a.requestId, a.questions.length]);
  const drafts = vif ?? range;
  const images = useImages((s) => s[a.requestId]);
  const motif = useMotifs((s) => s[a.requestId]);
  // Une image se lit et se réduit : tant qu'elle n'est pas prête, rien ne part sans elle.
  const [enPreparation, setEnPreparation] = useState(0);
  const setDrafts = useCallback(
    (f: (ds: Draft[]) => Draft[]) => {
      const next = f(useBrouillons.getState()[a.requestId] ?? lireReponse(a.requestId, a.questions.length));
      ecrireReponse(a.requestId, next);
      useBrouillons.setState({ [a.requestId]: next });
    },
    [a.requestId, a.questions.length],
  );
  const liste = () => useImages.getState()[a.requestId] ?? a.questions.map(() => []);
  const joindre = async (i: number, files: File[]) => {
    const obstacle = obstacleImages(a.images);
    if (obstacle) return motiver(a.requestId, obstacle);
    motiver(a.requestId, null);
    setEnPreparation((n) => n + 1);
    try {
      for (const file of files) {
        const image = await prepareImage(file, liste().flat().length);
        // Deux collages de suite se préparent en même temps : la limite se revérifie à l'arrivée.
        if (liste().flat().length >= MAX_IMAGES) {
          URL.revokeObjectURL(image.url);
          throw new Error(`${MAX_IMAGES} images au plus par réponse.`);
        }
        useImages.setState({ [a.requestId]: liste().map((l, j) => (j === i ? [...l, image] : l)) });
      }
    } catch (e) {
      motiver(a.requestId, (e as Error).message);
    } finally {
      setEnPreparation((n) => n - 1);
    }
  };
  const retirer = (i: number, image: Image) => {
    URL.revokeObjectURL(image.url);
    motiver(a.requestId, null);
    useImages.setState({ [a.requestId]: liste().map((l, j) => (j === i ? l.filter((x) => x.key !== image.key) : l)) });
  };
  const answers = useMemo(() => (enPreparation ? null : toAnswers(a.questions, drafts, images)), [a.questions, drafts, images, enPreparation]);
  const repondre = useStore((s) => s.reply);
  /** `null` : la question est écartée. Rien ne s'oublie ici : seulement quand le service la dit résolue. */
  const reply = (reponses: Parameters<typeof repondre>[1]) => {
    motiver(a.requestId, null);
    repondre(a.requestId, reponses);
  };
  // D'un seul geste, sauf si une réponse libre est écrite ou une image jointe : le clic coche alors, sans l'emporter.
  const direct = dUnGeste(a.questions) && !enPreparation && !images?.flat().length;
  const pick = (i: number, label: string) => {
    if (direct && !drafts[0]!.other.trim()) return reply([{ selected: [label] }]);
    setDrafts((ds) => ds.map((d, j) => (j === i ? toggle(a.questions[i]!, d, label) : d)));
  };
  return { drafts, setDrafts, images, joindre, retirer, motif, answers, reply, direct, pick };
}
