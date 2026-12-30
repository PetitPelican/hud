// Ce que le service garde pour le menu des modèles : favoris, plis, envois par modèle.
import { create } from "zustand";
import type { ChangementModeles, EtatModeles } from "../../../../packages/protocol/src/modeles.ts";
import { api, useStore } from "./store.ts";
import { cleFavori } from "./modeles.ts";

type Magasin = {
  /** `null` : pas encore lu. Rien ne s'invente entre-temps. */
  etat: EtatModeles | null;
  /** La machine dont vient `etat` : chaque service a les siens. */
  hote: string | null;
  lire: () => Promise<void>;
  changer: (c: ChangementModeles) => Promise<void>;
};

const appliquer = (e: EtatModeles, { favori, pli }: ChangementModeles): EtatModeles => ({
  ...e,
  favoris: favori ? [...e.favoris.filter((c) => c !== favori.cle), ...(favori.actif ? [favori.cle] : [])] : e.favoris,
  plis: pli ? { ...e.plis, [pli.groupe]: pli.ouvert } : e.plis,
});

export const useModeles = create<Magasin>((set, get) => {
  /** Les envois se suivent : la réponse du dernier geste fait foi, jamais celle d'un geste d'avant. */
  let file: Promise<unknown> = Promise.resolve();
  let enCours = 0;
  const dire = (quoi: string, e: unknown) => useStore.setState({ notice: `${quoi} : ${(e as Error).message}` });
  const lire = async () => {
    const hote = useStore.getState().activeHostId ?? null;
    if (hote !== get().hote) set({ etat: null, hote });
    try {
      const etat = await api<EtatModeles>("/api/modeles");
      // Un geste parti entre-temps répondra avec plus frais que cette lecture.
      if (!enCours && get().hote === hote) set({ etat });
    } catch (e) {
      dire("Favoris des modèles illisibles", e);
    }
  };
  return {
    etat: null,
    hote: null,
    lire,
    changer: (c) => {
      const e = get().etat;
      if (e) set({ etat: appliquer(e, c) });
      enCours++;
      const envoi = file.then(async () => {
        try {
          const etat = await api<EtatModeles>("/api/modeles", { method: "PUT", body: JSON.stringify(c) });
          if (--enCours === 0) set({ etat });
        } catch (err) {
          enCours--;
          dire("Ce réglage du menu des modèles n'est pas enregistré", err);
          await lire();
        }
      });
      file = envoi;
      return envoi;
    },
  };
});

export const changerFavori = (provider: string, id: string, actif: boolean) => useModeles.getState().changer({ favori: { cle: cleFavori(provider, id), actif } });
