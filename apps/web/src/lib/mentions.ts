// Les mots à ne jamais envoyer, côté écran : lire leur état, les lire et les écrire, et ce que l'en-tête de la
// Sauvegarde en dit. Les mots ne sont gardés nulle part dans l'écran : ni magasin, ni stockage du navigateur.
import type { MentionsEtat, MentionsTexte } from "../../../../packages/protocol/src/mentions.ts";
import type { SauvegardeReport } from "../../../../packages/protocol/src/index.ts";
import { remoteUrl, useStore } from "./store.ts";

const CHEMIN = "/api/sauvegarde/mentions";

export class RefusMentions extends Error {
  code: string | null;
  constructor(message: string, code: string | null) {
    super(message);
    this.code = code;
  }
}

async function demande<T>(chemin: string, init?: RequestInit): Promise<T> {
  const r = await fetch(remoteUrl(chemin), { credentials: "same-origin", cache: "no-store", ...init, headers: init?.body !== undefined ? { "content-type": "application/json" } : {} });
  if (r.status === 401 && !useStore.getState().activeHostId) useStore.setState({ authed: false });
  const corps = (await r.json().catch(() => null)) as { error?: string; code?: string } | null;
  if (!r.ok || corps === null) throw new RefusMentions(corps?.error ?? "erreur " + r.status, corps?.code ?? null);
  return corps as T;
}

export const lireEtatMentions = () => demande<MentionsEtat>(CHEMIN);
export const lireTexteMentions = () => demande<MentionsTexte>(`${CHEMIN}/texte`);
export const enregistrerMentions = (texte: string, version: string) => demande<MentionsEtat>(CHEMIN, { method: "PUT", body: JSON.stringify({ texte, version }) });

/** La liste change ce que les agents emportent : l'inventaire gardé ne vaut plus, on le relit. */
export async function relireInventaire(): Promise<void> {
  const hote = useStore.getState().activeHostId;
  useStore.setState({ sauvegardeRelit: true });
  try {
    const rep = await demande<SauvegardeReport>("/api/harnais/sauvegarde?frais=1");
    // Une relecture ratée n'efface pas une liste bonne.
    if (rep.inventaire && useStore.getState().activeHostId === hote) useStore.setState({ sauvegardeInventaire: rep });
  } finally {
    useStore.setState({ sauvegardeRelit: false });
  }
}
