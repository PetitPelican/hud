// Ce que l'écran garde de l'aide et du premier lancement : la conversation branchée au service (sa logique est
// dans aide-conversation.ts), la feuille courte et la page du premier lancement.
import { create } from "zustand";
import type { AideReponse, Proposition } from "../../../../packages/protocol/src/aide.ts";
import { creerConversation, type Appel } from "./aide-conversation.ts";
import { ACCUEIL, aller, type Vue } from "./aide-pile.ts";
import { ecranOuvert, texteDemande, type Ecran } from "./aide-ecran.ts";
import { dejaOuvert, type Element } from "./aide-montrer.ts";
import { jaugesCompte } from "./comptes.ts";
import { useStore } from "./store.ts";
import { usageDe } from "./usage.ts";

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
  const agent = s.activeId ? s.sessions[s.activeId] : undefined;
  const usage = agent ? usageDe(agent, s).usage : s.usage;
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

/** `origine` : la ligne du fil du CTO qui l'a proposé, pour que sa carte ouvre ensuite l'agent. */
export type AVerifier = Proposition & { origine?: string };

type Aide = {
  /** La carte d'aide est ouverte. */
  ouverte: boolean;
  /** Les écrans traversés dans la carte, l'accueil au fond ; le dernier est celui qu'on lit. */
  pile: Vue[];
  /** La question commencée quand un clic à côté a fermé la carte. */
  brouillon: string;
  voir: (vue: Vue) => void;
  retour: () => void;
  /** La question part, et sa réponse vient à l'écran, d'où qu'elle soit posée. */
  demander: (question: string) => void;
  /** « Montre-le-moi » : le chemin éclairé, et l'étape en cours. `arrive` : la page demandée était déjà ouverte.
      `depart` : d'où le guide a été quitté, pour « Retour au guide ». */
  visite: { etapes: Element[]; i: number; arrive: boolean; depart: { pile: Vue[]; conversation: string } } | null;
  ouvrir: () => void;
  fermer: () => void;
  montrer: (etapes: Element[]) => void;
  revenir: () => void;
  /** La feuille courte « Vérifier et créer ». */
  feuille: AVerifier | null;
  /** Ce que « Tous les réglages » reporte dans la création en trois étapes. */
  prerempli: AVerifier | null;
  /** La page du premier lancement ne reviendra plus. */
  fait: boolean;
  finir: () => void;
  /** Passé avant d'avoir connecté un compte : le CTO se crée dès qu'un service est prêt. */
  ctoAttendu: boolean;
  passer: () => void;
};

export const useAide = create<Aide>((set, get) => ({
  ouverte: false,
  pile: [ACCUEIL],
  brouillon: "",
  voir: (vue) => set((a) => ({ pile: aller(a.pile, vue) })),
  retour: () => set((a) => (a.pile.length > 1 ? { pile: a.pile.slice(0, -1) } : a)),
  demander: (question) => {
    const c = useConversation.getState();
    if (!question.trim() || c.courante.attente) return;
    void c.dire(question);
    get().voir({ v: "reponse" });
  },
  visite: null,
  // Chaque ouverture est neuve ; la conversation d'avant se reprend d'un geste.
  ouvrir: () => {
    useConversation.getState().neuve();
    set({ ouverte: true, pile: [ACCUEIL], visite: null });
  },
  fermer: () => {
    useConversation.getState().neuve();
    set({ ouverte: false, pile: [ACCUEIL], brouillon: "" });
  },
  montrer: (etapes) => {
    const depart = { pile: get().pile, conversation: useConversation.getState().courante.id };
    get().fermer();
    const { tab, atelierEntree } = useStore.getState();
    const arrive = dejaOuvert(etapes.at(-1)!.id, tab === "atelier", atelierEntree);
    set({ visite: { etapes, i: arrive ? etapes.length - 1 : 0, arrive, depart } });
  },
  revenir: () => {
    const depart = get().visite?.depart;
    if (!depart) return;
    get().ouvrir();
    // La fermeture avait rangé la conversation : c'est elle qu'on rouvre.
    const c = useConversation.getState();
    if (c.precedente?.id === depart.conversation) c.reprendre();
    set({ pile: depart.pile });
  },
  feuille: null,
  prerempli: null,
  fait: Boolean(coffre?.getItem(FAIT)),
  finir: () => {
    if (get().fait && !get().ctoAttendu) return;
    coffre?.setItem(FAIT, "fait");
    set({ fait: true, ctoAttendu: false });
  },
  ctoAttendu: coffre?.getItem(FAIT) === "passe",
  passer: () => {
    coffre?.setItem(FAIT, "passe");
    set({ fait: true, ctoAttendu: true });
  },
}));

// La dernière feuille ouverte est devant : une autre qui s'ouvre ferme le guide, sa conversation se retrouve par « Reprendre ».
useStore.subscribe((s, avant) => {
  if (s.sheet && s.sheet !== avant.sheet && useAide.getState().ouverte) useAide.getState().fermer();
});
useAide.subscribe((a, avant) => {
  if (!a.feuille || avant.feuille || !a.ouverte) return;
  a.fermer();
  useStore.setState({ sheet: null });
});
