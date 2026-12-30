// La conversation d'aide, sans affichage : son état, l'envoi d'une question, la réponse et la proposition qu'elle
// porte. Tout écran la montre à sa façon ; l'appel au service lui est donné, les essais lui en donnent un faux.
import { create } from "zustand";
import type { AideContexte, AideEchange, AidePanne, AideReponse, Proposition } from "../../../../packages/protocol/src/aide.ts";

export type Message = { de: "moi"; texte: string } | { de: "aide"; texte: string; proposition: Proposition | null; guide: string | null; montrer: string | null };
export type Conversation = { id: string; fil: Message[]; attente: boolean; panne: { code: AidePanne; message: string } | null };
export type Demande = { conversation: string; question: string; historique: AideEchange[] } & AideContexte;
export type Appel = (demande: Demande) => Promise<AideReponse>;
type Coffre = Pick<Storage, "getItem" | "setItem">;

export type EtatConversation = {
  courante: Conversation;
  /** La dernière conversation rangée, qui se reprend. */
  precedente: Conversation | null;
  neuve: () => void;
  reprendre: () => void;
  dire: (question: string) => Promise<void>;
};

const PRECEDENTE = "cockpit.aide.precedente";
const neuveConversation = (): Conversation => ({ id: crypto.randomUUID?.() ?? `aide-${Date.now()}-${Math.random().toString(36).slice(2)}`, fil: [], attente: false, panne: null });

function relire(coffre: Coffre | null): Conversation | null {
  try {
    const c = JSON.parse(coffre?.getItem(PRECEDENTE) ?? "null") as Conversation | null;
    return c?.id && Array.isArray(c.fil) && c.fil.length ? { ...c, attente: false, panne: null } : null;
  } catch {
    return null; // un souvenir illisible n'est pas une conversation à reprendre
  }
}

/** `contexte` : ce que l'écran dit de lui, relu à chaque envoi. */
export function creerConversation(appeler: Appel, coffre: Coffre | null, contexte: () => AideContexte = () => ({})) {
  return create<EtatConversation>((set, get) => {
    const ranger = (c: Conversation) => coffre?.setItem(PRECEDENTE, JSON.stringify(c));
    /** La réponse revient à sa conversation, même rangée entre-temps. */
    const poser = (id: string, f: (c: Conversation) => Conversation) => {
      const { courante, precedente } = get();
      if (courante.id === id) set({ courante: f(courante) });
      else if (precedente?.id === id) {
        const p = f(precedente);
        ranger(p);
        set({ precedente: p });
      }
    };
    return {
      courante: neuveConversation(),
      precedente: relire(coffre),
      neuve: () => {
        const { courante } = get();
        if (!courante.fil.length) return;
        ranger(courante);
        set({ courante: neuveConversation(), precedente: courante });
      },
      reprendre: () => {
        const { precedente } = get();
        if (precedente) set({ courante: precedente, precedente: null });
      },
      dire: async (question) => {
        const q = question.trim();
        const c = get().courante;
        if (!q || c.attente) return;
        const historique: AideEchange[] = c.fil.map((m) => ({ de: m.de, texte: m.texte }));
        set({ courante: { ...c, fil: [...c.fil, { de: "moi", texte: q }], attente: true, panne: null } });
        let r: AideReponse;
        try {
          r = await appeler({ conversation: c.id, question: q, historique, ...contexte() });
        } catch (e) {
          console.warn("aide :", e);
          r = { ok: false, code: "panne", message: "Le service ne répond pas. Le guide reste lisible." };
        }
        poser(c.id, (v) => (r.ok ? { ...v, attente: false, fil: [...v.fil, { de: "aide", texte: r.texte, proposition: r.proposition, guide: r.guide, montrer: r.montrer }] } : { ...v, attente: false, panne: { code: r.code, message: r.message } }));
      },
    };
  });
}
