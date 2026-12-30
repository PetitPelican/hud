// Relire ce qui change pendant que l'agent travaille : l'état git, le parcours, les dossiers ouverts.
// Une lecture dure parfois plus longtemps que le temps entre deux gestes (git, 1,3 à 2,3 s sur un poste chargé, le
// 29/12/2026) : jeter celle qui est en route à chaque geste, c'était ne jamais rien montrer d'un agent actif.
import { useEffect, useRef } from "react";

export type Reglage = { calme: number; auPlus?: number };

/**
 * Une lecture à la fois. Demandée en rafale, elle attend le calme (`calme`), mais jamais plus de `auPlus` ; demandée
 * pendant qu'une autre est en route, elle repart après elle, et le résultat de la première s'affiche quand même.
 */
export function relecteur<T>(lire: () => Promise<T>, poser: (v: T) => void, { calme, auPlus = 2000 }: Reglage): { demander: () => void; fermer: () => void } {
  let minuterie: ReturnType<typeof setTimeout> | undefined;
  let depuis: number | null = null;
  let enRoute = false;
  let encore = false;
  let ferme = false;
  const lancer = async () => {
    depuis = null;
    enRoute = true;
    try {
      const v = await lire();
      if (!ferme) poser(v);
    } finally {
      enRoute = false;
      if (encore && !ferme) {
        encore = false;
        demander();
      }
    }
  };
  const demander = () => {
    if (ferme) return;
    if (enRoute) return void (encore = true);
    depuis ??= Date.now();
    clearTimeout(minuterie);
    minuterie = setTimeout(() => void lancer(), Math.max(0, Math.min(calme, depuis + auPlus - Date.now())));
  };
  return {
    demander,
    fermer: () => {
      ferme = true;
      clearTimeout(minuterie);
    },
  };
}

/** Relit `lire` à chaque `tick`. `cle` dit ce qu'on lit : quand elle change, la lecture en route ne vaut plus rien. `null` : rien à lire. */
export function useRelecture<T>(cle: string | null, tick: unknown, lire: () => Promise<T>, poser: (v: T) => void, calme = 300): void {
  const dernier = useRef({ lire, poser });
  dernier.current = { lire, poser };
  const r = useRef<ReturnType<typeof relecteur> | null>(null);
  useEffect(() => {
    if (cle === null) return;
    const { lire: l } = dernier.current;
    r.current = relecteur(l, (v) => dernier.current.poser(v), { calme });
    return () => {
      r.current?.fermer();
      r.current = null;
    };
  }, [cle, calme]);
  useEffect(() => r.current?.demander(), [cle, tick, calme]);
}
