// Un changement d'écran dans le guide : il se lit du haut, et le clavier ou le lecteur d'écran ne sont pas perdus.
import { useEffect, type RefObject } from "react";

/** `repli` : où mettre le foyer quand ce qui l'avait a disparu avec l'écran d'avant. */
export function useEcranNeuf(ecran: string, corps: RefObject<HTMLElement | null>, repli: RefObject<HTMLElement | null>): void {
  useEffect(() => {
    const el = corps.current;
    if (el) {
      el.scrollTop = 0;
      // Une réponse dont le titre serait sous les questions d'avant : on l'amène en haut.
      const titre = el.querySelector<HTMLElement>(".ad-qu");
      if (titre) {
        const bas = titre.getBoundingClientRect().top - el.getBoundingClientRect().top;
        if (bas > el.clientHeight / 3) el.scrollTop = bas - 16;
      }
    }
    if (!document.activeElement || document.activeElement === document.body) repli.current?.focus();
  }, [ecran]);
}
