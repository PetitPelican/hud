// Un arrêt voulu pour une mise à jour n'est pas une panne. Le service l'annonce sur le fil avant de le fermer
// (`arret`, motif `maj`) ; l'écran s'en souvient jusqu'au retour du fil. Sans annonce, une coupure reste une panne.
import { create } from "zustand";
import { passagere, type CausePoste } from "./poste.ts";
import { ICI } from "./postes.ts";

export const DIT_MAJ = "HUD se met à jour, il revient tout seul";
/** Passé ce délai sans retour, la mise à jour a échoué : la panne se dit. */
export const MAJ_MS = 10 * 60_000;

/** Les postes dont le service a annoncé sa mise à jour, par leur clé. */
export const useMaj = create<{ maj: Record<string, true> }>(() => ({ maj: {} }));

const delais = new Map<string, ReturnType<typeof setTimeout>>();

function oublier(cle: string): void {
  clearTimeout(delais.get(cle));
  delais.delete(cle);
  if (!useMaj.getState().maj[cle]) return;
  const { [cle]: _fini, ...maj } = useMaj.getState().maj;
  useMaj.setState({ maj });
}

/** Le service du poste `cle` annonce qu'il s'arrête pour se mettre à jour. */
export function annoncerMaj(cle: string): void {
  clearTimeout(delais.get(cle));
  delais.set(cle, setTimeout(() => oublier(cle), MAJ_MS));
  useMaj.setState((s) => ({ maj: { ...s.maj, [cle]: true } }));
}

/** Le fil du poste `cle` est revenu : lui répond, et le service d'ici qui y mène aussi. */
export function revenuDeMaj(cle: string): void {
  oublier(cle);
  oublier(ICI);
}

/** Le poste `cle` est-il en mise à jour ? Celle du service d'ici coupe aussi le chemin vers tous les autres. */
export const enMaj = (maj: Record<string, true>, cle: string): boolean => Boolean(maj[ICI] || maj[cle]);
export const useEnMaj = (cle: string | null): boolean => useMaj((s) => enMaj(s.maj, cle ?? ICI));

/** Les causes qu'un service arrêté explique ; un jeton ou un accès refusé, un réseau éteint restent ce qu'ils sont. */
export const coupureDeMaj = (cause: CausePoste | null): boolean => cause === null || passagere(cause);
