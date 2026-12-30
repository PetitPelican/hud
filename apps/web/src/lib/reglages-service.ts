// Les réglages par défaut tenus par le service (contrat du lot « atelier ») : lus à l'ouverture de la page,
// changés case par case ou en lot, et « Annuler ». À part de `store.ts` : rien ici ne sert au premier affichage.
import { useEffect } from "react";
import { create } from "zustand";
import type { ProviderId } from "../../../../packages/protocol/src/index.ts";
import type { ChangementResultat, LotReglages, LotResultat, ReglagesEtat, ReglagesPatch, RepriseResultat, SuivreResultat } from "../../../../packages/protocol/src/reglages.ts";
import { departsAReprendre } from "./reglage-defaut.ts";
import { remoteUrl, useStore } from "./store.ts";

const MOTEURS = "/api/reglages/moteurs";
export const ANCIEN = "Ce poste a une version de HUD plus ancienne : mets-la à jour pour régler ses agents ici.";
class PosteAncien extends Error {}

async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const hote = useStore.getState().activeHostId;
  const r = await fetch(remoteUrl(path), { credentials: "same-origin", ...init, headers: init?.body !== undefined ? { "content-type": "application/json" } : {} });
  if (r.status === 401 && !hote) {
    useStore.setState({ authed: false });
    throw new Error("connexion requise");
  }
  const corps = (await r.json().catch(() => null)) as { error?: string } | null;
  // Un poste distant d'une version d'avant ne connaît pas cette adresse : sa réponse de route inconnue se dit en clair.
  if (r.status === 404 && hote && path === MOTEURS && (!corps?.error || corps.error === "inconnu" || corps.error === "Not Found")) throw new PosteAncien(ANCIEN);
  if (!r.ok) throw new Error(corps?.error ?? "erreur " + r.status);
  if (corps === null) throw new Error("réponse illisible du service");
  return corps as T;
}

/** Le bandeau après un geste qui touche des conversations, tant qu'on peut le défaire. */
/** `annulation` à `null` : des agents ont changé de moteur ou de compte, « Annuler » n'en rendrait que la moitié. */
export type Fait = { texte: string; detail: string; annulation: ReglagesPatch | null; ignores: LotResultat["ignores"] };

const SANS_COUPER = "sans couper ce qui tourne.";
// Après une bascule, « sans couper » serait faux : des tâches en fond ont pu l'être.
const REPRISE = "La conversation reste, son contexte récent est repris au prochain message.";
const LEVEES = "Au prochain message, même dans les conversations où tu avais choisi un modèle.";

type EtatService = {
  /** Le poste d'où vient `etat` : un autre poste, d'autres réglages. */
  poste: string | null;
  etat: ReglagesEtat | null;
  /** Un réglage refusé ou non enregistré. */
  erreur: string | null;
  /** Les réglages n'ont pas pu être lus (ce qui est affiché date d'avant, s'il y a quelque chose). */
  lectureErreur: string | null;
  /** Le poste lu n'a pas encore les réglages par moteur. */
  ancien: boolean;
  /** La reprise des modèles de départ de cet appareil n'a pas abouti. */
  repriseErreur: string | null;
  occupe: boolean;
  fait: Fait | null;
  lire: () => Promise<void>;
  changer: (patch: ReglagesPatch) => Promise<boolean>;
  lot: (corps: LotReglages, texte: string, passes?: boolean) => Promise<boolean>;
  /** Dit ce qui vient de se faire, sans rien à annuler ici. */
  dire: (texte: string) => void;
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
    ancien: false,
    repriseErreur: null,
    occupe: false,
    fait: null,
    lire: () =>
      apres(async () => {
        const p = poste();
        if (get().poste !== p) set({ etat: null, fait: null, erreur: null, lectureErreur: null, ancien: false, poste: p });
        try {
          const etat = await api<ReglagesEtat>(MOTEURS);
          set({ etat, lectureErreur: null, ancien: false, poste: p });
        } catch (e) {
          set({ lectureErreur: (e as Error).message, ancien: e instanceof PosteAncien });
        }
      }),
    changer: (patch) =>
      ecrire(async () => {
        const r = await api<ChangementResultat>(MOTEURS, { method: "PUT", body: JSON.stringify(patch) });
        return { etat: r, fait: r.levees && r.annulation ? { texte: "Réglage appliqué", detail: LEVEES, annulation: r.annulation, ignores: [] } : null };
      }),
    lot: (corps, texte, passes = false) =>
      ecrire(async () => {
        const r = await api<LotResultat>("/api/reglages/lot", { method: "POST", body: JSON.stringify(corps) });
        return { etat: r.etat, fait: { texte, detail: passes ? REPRISE : r.levees ? LEVEES : `Au prochain message de chacun, ${SANS_COUPER}`, annulation: passes ? null : r.annulation, ignores: r.ignores } };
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
      if (f?.annulation) await ecrire(async () => ({ etat: await api<ReglagesEtat>(MOTEURS, { method: "PUT", body: JSON.stringify(f.annulation) }), fait: null }));
    },
    dire: (texte) => set({ fait: { texte, detail: REPRISE, annulation: null, ignores: [] } }),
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

/** « Nouveaux agents sur … » : le moteur proposé à la création d'un agent ; `null` : celui de la saisie. */
export function useMoteurNouveaux(): ProviderId | null {
  const poste = useStore((s) => s.activeHostId);
  useEffect(() => {
    void useReglages.getState().lire();
  }, [poste]);
  const voulu = useReglages((s) => (s.poste === poste ? (s.etat?.reglages?.nouveaux ?? null) : null));
  const installe = useStore((s) => s.providers.some((p) => p.id === voulu && p.available));
  return installe ? voulu : null;
}
