// Les réglages par défaut tenus par le service (contrat du lot « atelier ») : lus à l'ouverture de la page,
// changés case par case ou en lot, et « Annuler ». À part de `store.ts` : rien ici ne sert au premier affichage.
import { create } from "zustand";
import type { ChangementResultat, LotReglages, LotResultat, ReglagesEtat, ReglagesPatch, RepriseResultat, SuivreResultat } from "../../../../packages/protocol/src/reglages.ts";
import { departsAReprendre } from "./reglage-defaut.ts";
import { remoteUrl, useStore } from "./store.ts";

async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const hote = useStore.getState().activeHostId;
  const r = await fetch(remoteUrl(path), { credentials: "same-origin", ...init, headers: init?.body !== undefined ? { "content-type": "application/json" } : {} });
  if (r.status === 401 && !hote) {
    useStore.setState({ authed: false });
    throw new Error("connexion requise");
  }
  const corps = (await r.json().catch(() => null)) as { error?: string } | null;
  if (!r.ok) throw new Error(corps?.error ?? "erreur " + r.status);
  if (corps === null) throw new Error("réponse illisible du service");
  return corps as T;
}

/** Le bandeau après un geste qui touche des conversations, tant qu'on peut le défaire. */
export type Fait = { texte: string; detail: string; annulation: ReglagesPatch; ignores: LotResultat["ignores"] };

const SANS_COUPER = "sans couper ce qui tourne.";
const LEVEES = "Au prochain message, même dans les conversations où tu avais choisi un modèle.";

type EtatService = {
  /** Le poste d'où vient `etat` : un autre poste, d'autres réglages. */
  poste: string | null;
  etat: ReglagesEtat | null;
  /** Un réglage refusé ou non enregistré. */
  erreur: string | null;
  /** Les réglages n'ont pas pu être lus (ce qui est affiché date d'avant, s'il y a quelque chose). */
  lectureErreur: string | null;
  /** La reprise des modèles de départ de cet appareil n'a pas abouti. */
  repriseErreur: string | null;
  occupe: boolean;
  fait: Fait | null;
  lire: () => Promise<void>;
  changer: (patch: ReglagesPatch) => Promise<boolean>;
  lot: (corps: LotReglages, texte: string) => Promise<boolean>;
  annuler: () => Promise<void>;
  /** « Les faire suivre » : les conversations réglées à la main reprennent le réglage. */
  suivre: () => Promise<boolean>;
  oublier: () => void;
};

export const useReglages = create<EtatService>((set, get) => {
  const poste = () => useStore.getState().activeHostId;
  // Les écritures se suivent : une réponse ne recouvre jamais celle d'un geste plus récent.
  let file: Promise<unknown> = Promise.resolve();
  const apres = <T>(geste: () => Promise<T>): Promise<T> => {
    const suite = file.then(geste);
    file = suite.catch(() => undefined);
    return suite;
  };
  const ecrire = (geste: () => Promise<Partial<EtatService>>): Promise<boolean> =>
    apres(async () => {
      set({ occupe: true, erreur: null });
      try {
        set({ ...(await geste()), occupe: false });
        return true;
      } catch (e) {
        set({ erreur: (e as Error).message, occupe: false });
        return false;
      }
    });
  return {
    poste: null,
    etat: null,
    erreur: null,
    lectureErreur: null,
    repriseErreur: null,
    occupe: false,
    fait: null,
    lire: () =>
      apres(async () => {
        const p = poste();
        if (get().poste !== p) set({ etat: null, fait: null, erreur: null, lectureErreur: null, poste: p });
        try {
          const etat = await api<ReglagesEtat>("/api/reglages");
          set({ etat, lectureErreur: null, poste: p });
        } catch (e) {
          set({ lectureErreur: (e as Error).message });
        }
      }),
    changer: (patch) =>
      ecrire(async () => {
        const r = await api<ChangementResultat>("/api/reglages", { method: "PUT", body: JSON.stringify(patch) });
        return { etat: r, fait: r.levees && r.annulation ? { texte: "Réglage appliqué", detail: LEVEES, annulation: r.annulation, ignores: [] } : null };
      }),
    lot: (corps, texte) =>
      ecrire(async () => {
        const r = await api<LotResultat>("/api/reglages/lot", { method: "POST", body: JSON.stringify(corps) });
        return { etat: r.etat, fait: { texte, detail: r.levees ? LEVEES : `Au prochain message de chacun, ${SANS_COUPER}`, annulation: r.annulation, ignores: r.ignores } };
      }),
    suivre: () =>
      ecrire(async () => {
        const r = await api<SuivreResultat>("/api/reglages/suivre", { method: "POST" });
        const texte = r.suivies > 1 ? `${r.suivies} conversations suivent le réglage` : `${r.suivies} conversation suit le réglage`;
        return { etat: r.etat, fait: r.suivies ? { texte, detail: `Au prochain message de chacune, ${SANS_COUPER}`, annulation: r.annulation, ignores: [] } : null };
      }),
    // L'annulation repart telle quelle : elle remet les réglages et les choix faits à la main.
    annuler: async () => {
      const f = get().fait;
      if (f) await ecrire(async () => ({ etat: await api<ReglagesEtat>("/api/reglages", { method: "PUT", body: JSON.stringify(f.annulation) }), fait: null }));
    },
    oublier: () => set({ fait: null }),
  };
});

/**
 * Les modèles de départ d'avant, gardés sur l'appareil, passent au service puis s'effacent d'ici. Seulement sur
 * le poste local : ses dossiers ne veulent rien dire ailleurs. Un échec les laisse en place, à refaire.
 */
export async function reprendreDeparts(): Promise<void> {
  const st = useStore.getState();
  if (st.activeHostId) return;
  const departs = departsAReprendre(st.modeles, st.draftProvider);
  if (!departs.length) return;
  try {
    const r = await api<RepriseResultat>("/api/reglages/reprise", { method: "POST", body: JSON.stringify({ departs }) });
    for (const d of departs) useStore.getState().choisirDepart(d.provider, d.cwd, { model: null });
    useReglages.setState({ etat: r.etat, poste: null, erreur: null, repriseErreur: null });
  } catch (e) {
    useReglages.setState({ repriseErreur: (e as Error).message });
  }
}
