// L'en-tête d'une conversation se resserre selon sa propre largeur, pas celle de la fenêtre : un aperçu ouvert à côté
// lui prend la moitié de la place sans que la fenêtre change.
import { useLayoutEffect, useState } from "react";
import { degreEntete } from "./largeur.ts";

/** Ce que chaque degré ajoute : la bascule sans son nom, puis les trois panneaux au menu, puis l'en-tête sans le logo du moteur. */
const DEGRES = ["data-serre", "data-menu", "data-nu"];

export function useEntete(): { entete: (el: HTMLElement | null) => void; panneauxAuMenu: boolean } {
  // En état plutôt qu'en référence : l'en-tête n'existe qu'une fois la porte passée.
  const [el, entete] = useState<HTMLElement | null>(null);
  const [panneauxAuMenu, setPanneauxAuMenu] = useState(false);
  useLayoutEffect(() => {
    if (!el) return;
    // Au téléphone, l'en-tête a déjà sa forme courte.
    const large = window.matchMedia("(width >= 768px)");
    const poser = (degre: number) => DEGRES.forEach((a, i) => el.toggleAttribute(a, i < degre));
    const mesurer = () => {
      const degre = large.matches
        ? degreEntete(DEGRES.length, (d) => {
            poser(d);
            // Le nom du compte se lit en entier ou laisse son rond seul : jamais « C… ».
            el.removeAttribute("data-point");
            const compte = el.querySelector("[data-compte-agent]");
            el.toggleAttribute("data-point", Boolean(compte && compte.scrollWidth > compte.clientWidth));
            const nom = el.querySelector("h1");
            return { deborde: el.scrollWidth > el.clientWidth, nom: nom?.clientWidth ?? 0, voulu: nom?.scrollWidth ?? 0 };
          })
        : 0;
      poser(degre);
      if (!large.matches) el.removeAttribute("data-point");
      setPanneauxAuMenu(degre >= 2);
    };
    mesurer();
    const taille = new ResizeObserver(mesurer);
    taille.observe(el);
    // Un nom, un compte ou un état qui change prend une autre place, à largeur égale.
    const contenu = new MutationObserver(mesurer);
    contenu.observe(el, { childList: true, characterData: true, subtree: true });
    return () => {
      taille.disconnect();
      contenu.disconnect();
    };
  }, [el]);
  return { entete, panneauxAuMenu };
}
