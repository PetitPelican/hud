// Les alertes de consommation à l'écran. Fermée sur cet appareil, une alerte ne revient pas.
import { create } from "zustand";
import type { AlerteConso } from "../../../../packages/protocol/src/index.ts";

const CLE = "hud.alertesConsoLues";
const lues = (): string[] => {
  try {
    const l = JSON.parse(localStorage.getItem(CLE) ?? "[]");
    return Array.isArray(l) ? l : [];
  } catch {
    return []; // gardé illisible : on repart de rien, au pire une alerte se remontre
  }
};

/** Celles qui valent encore : à la remise à zéro, « a passé 70 % » n'est plus vrai. */
export const encoreVraies = (l: AlerteConso[], maintenant: number): AlerteConso[] => l.filter((a) => a.resetsAt === null || a.resetsAt > maintenant);

export const useAlertes = create<{ alertes: AlerteConso[]; ajouter: (a: AlerteConso) => void; fermer: (cle: string) => void }>((set) => ({
  alertes: [],
  // Une par compte : la neuve remplace l'ancienne.
  ajouter: (a) => set((s) => (lues().includes(a.cle) ? s : { alertes: [...s.alertes.filter((x) => x.accountId !== a.accountId), a] })),
  fermer: (cle) => {
    localStorage.setItem(CLE, JSON.stringify([...lues().filter((x) => x !== cle), cle].slice(-30)));
    set((s) => ({ alertes: s.alertes.filter((x) => x.cle !== cle) }));
  },
}));
