// La carte d'aide et une autorisation ouverte : l'aide sert à la comprendre, elle se pose au-dessus d'elle.
import { useLayoutEffect, type RefObject } from "react";

const AIR = 8;
/** Sous cette hauteur la carte ne se lit plus : elle mord alors sur le haut de la demande, jamais sur ses boutons. */
const MINIMUM = 220;

/** La place de la carte : de combien la monter depuis son bas naturel, et sa hauteur au plus. */
export function placeAuDessus(o: { bas: number; demande: number; haut: number }): { monter: number; hauteur: number } {
  const hauteur = Math.max(MINIMUM, Math.floor(o.demande - AIR - o.haut));
  return { monter: Math.max(0, Math.ceil(o.bas - (o.haut + hauteur))), hauteur };
}

/** Relue à chaque image : la demande bouge avec la saisie, la fenêtre et le clavier du téléphone. */
export function useAuDessus(boite: RefObject<HTMLElement | null>, actif: boolean): void {
  useLayoutEffect(() => {
    const el = boite.current;
    if (!el || !actif) return;
    let image = 0;
    let monte = 0;
    const suivre = () => {
      image = requestAnimationFrame(suivre);
      const d = document.querySelector('[data-aide="demande"]')?.getBoundingClientRect();
      if (!d?.height) return;
      const haut = (document.querySelector("main > header")?.getBoundingClientRect().bottom ?? 0) + AIR;
      const p = placeAuDessus({ bas: el.getBoundingClientRect().bottom + monte, demande: d.top, haut });
      if (p.monter !== monte) el.style.transform = `translateY(${-(monte = p.monter)}px)`;
      if (el.style.maxHeight !== `${p.hauteur}px`) el.style.maxHeight = `${p.hauteur}px`;
    };
    suivre();
    return () => {
      cancelAnimationFrame(image);
      el.style.transform = "";
      el.style.maxHeight = "";
    };
  }, [actif]);
}
