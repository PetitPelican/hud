// Ce que l'écran garde de l'aide et du premier lancement : la conversation branchée au service (sa logique est
// dans aide-conversation.ts), la feuille courte et la page du premier lancement.
import { create } from "zustand";
import type { AideReponse, Proposition } from "../../../../packages/protocol/src/aide.ts";
import { creerConversation, type Appel } from "./aide-conversation.ts";
import { ecranOuvert, texteDemande, type Ecran } from "./aide-ecran.ts";
import { dejaOuvert, type Element } from "./aide-montrer.ts";
import { jaugesCompte } from "./comptes.ts";
import { useStore } from "./store.ts";

const FAIT = "cockpit.premierLancement";
const coffre = typeof localStorage === "undefined" ? null : localStorage;

const appeler: Appel = async (demande) => {
  // L'aide parle de HUD : c'est toujours ce poste qui répond, même quand on en pilote un autre.
  const rep = await fetch("/api/aide/question", { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" }, body: JSON.stringify(demande) });
  const corps = (await rep.json()) as AideReponse | { error?: string };
  if (!rep.ok || !("ok" in corps)) throw new Error(("error" in corps && corps.error) || "erreur " + rep.status);
  return corps;
};

/** L'écran ouvert, calculé depuis le store. */
export function ecranCourant(): Ecran {
  const s = useStore.getState();
  const tl = s.activeId ? s.timelines[s.activeId] : undefined;
  const provider = s.activeId ? s.sessions[s.activeId]?.provider : undefined;
  const usage = provider ? (s.usages[provider] ?? (provider === "claude" ? s.usage : null)) : s.usage;
  const jauges = jaugesCompte(usage, Date.now()).principales;
  return ecranOuvert({
    sheet: s.sheet,
    atelier: s.tab === "atelier",
    demande: Boolean(tl?.pending.length),
    session: Boolean(s.activeId && s.sessions[s.activeId]),
    forfait: jauges.length ? Math.max(...jauges.map((j) => j.pct)) : null,
    contexte: tl?.usage?.size ? (100 * tl.usage.used) / tl.usage.size : null,
  });
}

export const useConversation = creerConversation(appeler, coffre, () => {
  const s = useStore.getState();
  const p = s.activeId ? s.timelines[s.activeId]?.pending[0] : undefined;
  return { ecran: ecranCourant(), ...(p ? { demande: texteDemande(p) } : {}) };
});

type Aide = {
  /** La carte d'aide est ouverte. */
  ouverte: boolean;
  /** La page du guide lue dans la carte ; `""` : le sommaire ; `null` : pas dans le guide. */
  page: string | null;
  /** « Montre-le-moi » : le chemin éclairé, et l'étape en cours. `arrive` : la page demandée était déjà ouverte. */
  visite: { etapes: Element[]; i: number; arrive: boolean } | null;
  ouvrir: () => void;
  fermer: () => void;
  montrer: (etapes: Element[]) => void;
  /** La feuille courte « Vérifier et créer ». */
  feuille: Proposition | null;
  /** Ce que « Tous les réglages » reporte dans la création en trois étapes. */
  prerempli: Proposition | null;
  /** La page du premier lancement ne reviendra plus. */
  fait: boolean;
  finir: () => void;
};

export const useAide = create<Aide>((set, get) => ({
  ouverte: false,
  page: null,
  visite: null,
  // Chaque ouverture est neuve ; la conversation d'avant se reprend d'un geste.
  ouvrir: () => {
    useConversation.getState().neuve();
    set({ ouverte: true, page: null, visite: null });
  },
  fermer: () => {
    useConversation.getState().neuve();
    set({ ouverte: false, page: null });
  },
  montrer: (etapes) => {
    get().fermer();
    const { tab, atelierEntree } = useStore.getState();
    const arrive = dejaOuvert(etapes.at(-1)!.id, tab === "atelier", atelierEntree);
    set({ visite: { etapes, i: arrive ? etapes.length - 1 : 0, arrive } });
  },
  feuille: null,
  prerempli: null,
  fait: coffre?.getItem(FAIT) === "fait",
  finir: () => {
    if (get().fait) return;
    coffre?.setItem(FAIT, "fait");
    set({ fait: true });
  },
}));
