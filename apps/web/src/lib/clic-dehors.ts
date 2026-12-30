// Un clic à côté ferme ce qui flotte (demandé par l'humain, 30/12) : une seule règle pour les menus, les bulles et le guide.
import { useEffect, useRef } from "react";

type Endroit = Node | null | undefined;

/** Ferme au clic hors de `dedans` ; rend de quoi arrêter d'écouter. En capture : une feuille arrête les clics qu'elle reçoit. */
export function clicDehors(dedans: () => Endroit[], fermer: () => void): () => void {
  const clic = (e: MouseEvent) => {
    const t = e.target as Element;
    // Une liste de choix ouverte depuis ce qui flotte est posée ailleurs dans la page : elle en fait partie.
    if (dedans().some((n) => n?.contains(t)) || t.closest?.("[data-liste-flottante]")) return;
    // Une couche à la fois : le voile d'une feuille cliqué ferme ce qui flotte dessus, pas la feuille avec.
    if (t.querySelector?.(":scope > [role=dialog]")) e.stopPropagation();
    fermer();
  };
  // Une page affichée dans son cadre garde ses clics : la fenêtre sait seulement que le cadre a pris la main.
  const cadre = () =>
    setTimeout(() => {
      const actif = document.activeElement;
      if (actif?.tagName === "IFRAME" && !dedans().some((n) => n?.contains(actif))) fermer();
    });
  window.addEventListener("mousedown", clic, true);
  window.addEventListener("blur", cadre);
  return () => {
    window.removeEventListener("mousedown", clic, true);
    window.removeEventListener("blur", cadre);
  };
}

/** La même règle, tant que `ouvert`. */
export function useClicDehors(ouvert: boolean, dedans: () => Endroit[], fermer: () => void): void {
  const courant = useRef({ dedans, fermer });
  courant.current = { dedans, fermer };
  useEffect(() => (ouvert ? clicDehors(() => courant.current.dedans(), () => courant.current.fermer()) : undefined), [ouvert]);
}
