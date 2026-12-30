// L'état des services pour l'accueil, le choix du service et la barre du téléphone : qui peut travailler, tout de suite.
import { useEffect } from "react";
import type { ProviderId } from "../../../../packages/protocol/src/index.ts";
import { aucunService, compteDe, etatService, serviceDeRepli, type EtatService } from "./comptes.ts";
import { useStore } from "./store.ts";

/** Ce que le dernier relevé dit de chaque service ; ne demande rien au service de HUD. */
export function useServices(): { etat: (p: ProviderId) => EtatService; aucun: boolean; utilisables: string } {
  const providers = useStore((s) => s.providers);
  const actifs = useStore((s) => s.accountProfiles?.active);
  const comptes = useStore((s) => s.profileAccounts);
  const etat = (p: ProviderId): EtatService =>
    etatService(providers.find((x) => x.id === p)?.available ?? false, comptes[compteDe(p, actifs)]);
  return {
    etat,
    aucun: aucunService(providers.map((p) => etat(p.id))),
    /** Ceux entre lesquels le raccourci tourne, séparés d'un blanc : un texte, pour ne changer que si la liste change. */
    utilisables: providers.map((p) => p.id).filter((id) => /^(pret|inconnu)$/.test(etat(id))).join(" "),
  };
}

/**
 * Tient ce relevé à jour quand l'écran d'une nouvelle session est là : le compte utilisé de chaque service installé
 * (HUD garde sa réponse cinq minutes). Si le service choisi n'est pas connecté et qu'un autre l'est, on part sur lui.
 */
export function useReleveServices(actif: boolean): void {
  const providers = useStore((s) => s.providers);
  const activeHostId = useStore((s) => s.activeHostId);
  const draftProvider = useStore((s) => s.draftProvider);
  const set = useStore((s) => s.set);
  const installes = providers.filter((p) => p.available).map((p) => p.id).join(" ");
  useEffect(() => {
    if (!actif || !installes) return;
    let la = true;
    void (async () => {
      await useStore.getState().loadAccountProfiles();
      const st = useStore.getState();
      if (la) for (const p of installes.split(" ") as ProviderId[]) void st.loadProfileAccount(compteDe(p, st.accountProfiles?.active));
    })();
    return () => {
      la = false;
    };
  }, [actif, installes, activeHostId]);
  const { etat } = useServices();
  const repli = actif ? serviceDeRepli(draftProvider, providers.map((p) => ({ id: p.id, etat: etat(p.id) }))) : null;
  useEffect(() => {
    if (repli) set({ draftProvider: repli });
  }, [repli, set]);
}
