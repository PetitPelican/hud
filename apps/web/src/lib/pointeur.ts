// Le pointeur de la souris pendant qu'on écrit. Windows le cache à chaque touche, et l'écran le rend dès que la page
// bouge dessous (texte qui arrive, dessin animé) : les deux se répondent et le pointeur clignote. HUD tient donc la
// règle lui-même : caché dès la première lettre, rendu quand la souris bouge vraiment (demandé le 30/12/2026).

/** Une touche qui écrit ou efface ; un raccourci (Ctrl+C) laisse le pointeur en place. */
export function toucheEcrit(e: { key: string; ctrlKey: boolean; metaKey: boolean; altKey: boolean; getModifierState?: (m: string) => boolean }): boolean {
  const altGr = e.getModifierState?.("AltGraph") ?? false; // « @ » s'écrit avec AltGr, que Windows dit Ctrl+Alt
  if ((e.ctrlKey || e.metaKey || e.altKey) && !altGr) return false;
  return [...e.key].length === 1 || e.key === "Backspace" || e.key === "Delete" || e.key === "Enter" || e.key === "Dead" || e.key === "Process";
}

type Point = { x: number; y: number };
/** Un vrai geste : la place à l'écran a changé. Quand seule la page bouge, le navigateur redit la même place. */
export const aBouge = (avant: Point | null, ici: Point): boolean => !avant || avant.x !== ici.x || avant.y !== ici.y;

/** À poser une fois, au démarrage de l'écran. */
export function tenirPointeur(doc: Document): void {
  const page = doc.documentElement;
  let place: Point | null = null;
  const rendre = () => page.removeAttribute("data-ecrit");
  doc.addEventListener(
    "keydown",
    (e) => {
      const la = e.target as HTMLElement | null;
      if (la && (la.isContentEditable || la.matches?.("textarea, input")) && toucheEcrit(e)) page.setAttribute("data-ecrit", "");
    },
    true,
  );
  doc.addEventListener(
    "pointermove",
    (e) => {
      const ici = { x: e.screenX, y: e.screenY };
      if (aBouge(place, ici)) rendre();
      place = ici;
    },
    { capture: true, passive: true },
  );
  doc.addEventListener("pointerdown", rendre, true);
  doc.addEventListener("wheel", rendre, { capture: true, passive: true });
  doc.defaultView?.addEventListener("blur", rendre);
}
