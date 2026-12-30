// La place de la carte d'aide : au-dessus du pied de la barre de gauche, sous le « n » de l'en-tête quand la barre est
// fermée, et au-dessus d'une autorisation qu'elle couvrirait ; en bas de l'écran au téléphone, toujours.
import { useLayoutEffect, type RefObject } from "react";

const AIR = 8;
/** Sous cette hauteur la carte ne se lit plus : elle mord alors sur le haut de la demande, jamais sur ses boutons. */
const MINIMUM = 220;
/** Ce que la carte laisse toujours libre de la hauteur de la fenêtre. */
const LIBRE = 140;

type Cadre = { left: number; right: number; top: number; bottom: number };
export type Place = { left?: number; top?: number; bottom?: number; hauteur: number };

/**
 * `pied` : la carte se pose dessus ; `tete` : elle pend dessous ; ni l'un ni l'autre : la feuille du téléphone, à sa
 * place naturelle (`null`) ; une demande qu'elle couvre s'y dit d'une ligne.
 */
export function placeCarte(o: { pied?: Cadre; tete?: Cadre; demande?: Cadre; largeur: number; fenetre: { l: number; h: number } }): Place | null {
  const { pied, tete, demande, largeur, fenetre } = o;
  const plafond = Math.max(MINIMUM, fenetre.h - LIBRE);
  if (!pied && !tete) return null;
  const left = Math.max(AIR, Math.min(pied ? pied.left + AIR : tete!.right - largeur, fenetre.l - largeur - AIR));
  const couvre = demande && demande.left < left + largeur && demande.right > left ? demande : undefined;
  if (pied) {
    const bas = couvre ? Math.min(pied.top, Math.max(couvre.top, AIR + MINIMUM + AIR)) - AIR : pied.top - AIR;
    return { left, bottom: Math.ceil(fenetre.h - bas), hauteur: Math.min(plafond, Math.max(MINIMUM, Math.floor(bas - AIR))) };
  }
  const top = tete!.bottom + AIR;
  return { left, top, hauteur: Math.min(plafond, Math.max(MINIMUM, Math.floor((couvre ? couvre.top : fenetre.h) - AIR - top))) };
}

const px = (v: number | undefined): string => (v === undefined ? "" : `${v}px`);

/** Relue à chaque image : la demande bouge avec la saisie, la barre s'ouvre et se ferme, le clavier du téléphone monte. */
export function usePlaceCarte(boite: RefObject<HTMLElement | null>): void {
  useLayoutEffect(() => {
    const el = boite.current;
    if (!el) return;
    let image = 0;
    const suivre = () => {
      image = requestAnimationFrame(suivre);
      const d = document.querySelector('[data-aide="demande"]')?.getBoundingClientRect();
      const large = window.innerWidth >= 768;
      const bouton = large ? [...document.querySelectorAll<HTMLElement>("[data-bouton-aide]")].find((b) => b.getClientRects().length) : undefined;
      const pied = bouton?.closest("[data-pied]")?.getBoundingClientRect();
      const p = placeCarte({
        pied,
        tete: pied ? undefined : bouton?.getBoundingClientRect(),
        demande: d?.height ? d : undefined,
        largeur: el.offsetWidth,
        fenetre: { l: document.documentElement.clientWidth, h: document.documentElement.clientHeight },
      });
      const voulu = { left: px(p?.left), top: px(p?.top), bottom: px(p?.bottom), maxHeight: px(p?.hauteur) };
      for (const k of ["left", "top", "bottom", "maxHeight"] as const) if (el.style[k] !== voulu[k]) el.style[k] = voulu[k];
    };
    suivre();
    return () => cancelAnimationFrame(image);
  }, []);
}
