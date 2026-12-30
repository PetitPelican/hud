// Le geste affiché d'un agent : ils s'enchaînent parfois plusieurs fois par seconde, l'écran, lui, reste calme.
import { useEffect, useRef, useState } from "react";

/** Un geste plus bref ne se montre pas. */
export const BREF_MS = 1000;
/** Un geste montré le reste au moins ce temps. */
export const TENUE_MS = 5000;

/** Dans combien de temps le geste voulu remplace celui affiché, s'il dure jusque-là. */
export const attendre = (afficheDepuis: number): number => Math.max(BREF_MS, TENUE_MS - afficheDepuis);

/** Le mot et le signe suivent la même valeur : ils changent ensemble. */
export function useGesteCalme<T>(voulu: T): T {
  const [affiche, setAffiche] = useState(voulu);
  const depuis = useRef(Date.now());
  useEffect(() => {
    if (Object.is(voulu, affiche)) return;
    const t = setTimeout(() => {
      depuis.current = Date.now();
      setAffiche(voulu);
    }, attendre(Date.now() - depuis.current));
    return () => clearTimeout(t);
  }, [voulu, affiche]);
  return affiche;
}
