// Ce que l'écran montre d'une interruption demandée, du clic à l'arrêt.
import { useEffect, useState } from "react";
import { useStore } from "./store.ts";

/** Au-delà, l'agent n'obéit pas : on propose de le fermer. Un arrêt ordinaire prend moins d'une seconde (31/12/2026). */
export const ARRET_LENT_MS = 8_000;

export type EtatArret = null | "demande" | "lent";
export const etatArret = (depuis: number | undefined, maintenant: number): EtatArret => (depuis === undefined ? null : maintenant - depuis < ARRET_LENT_MS ? "demande" : "lent");

/** Les arrêts encore attendus, une fois retiré celui d'une session arrêtée ou repartie. */
export function sansArret(arrets: Record<string, number>, id: string): Record<string, number> {
  if (arrets[id] === undefined) return arrets;
  const { [id]: _, ...reste } = arrets;
  return reste;
}

export function useArret(id: string | null | undefined): EtatArret {
  const depuis = useStore((s) => (id ? s.arrets[id] : undefined));
  const [, redire] = useState(0);
  useEffect(() => {
    if (depuis === undefined) return;
    const t = setTimeout(() => redire((n) => n + 1), Math.max(0, depuis + ARRET_LENT_MS - Date.now()) + 20);
    return () => clearTimeout(t);
  }, [depuis]);
  return etatArret(depuis, Date.now());
}
