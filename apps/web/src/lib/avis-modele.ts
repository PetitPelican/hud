// Avant de passer un agent sur un modèle plus cher avec une longue conversation : chaque étape la relit en entier.
// « Plus cher » se lit dans les prix connus (la description du modèle, sinon le benchmark) ; sans les deux prix, rien.
import { create } from "zustand";
import type { Choice, ProviderId } from "../../../../packages/protocol/src/index.ts";
import { checkedModel, splitModels } from "./reglages.ts";

/** À partir d'ici, une conversation est longue. */
export const LONGUE_CONVERSATION = 100_000;

export type Tarif = { model: string; provider: ProviderId; priceInPerM: number | null; priceOutPerM: number | null };
type Prix = { entree: number; sortie: number };

const plat = (s: string) => s.toLowerCase().replace(/^claude[\s-]+/, "").replace(/[^a-z0-9]/g, "");

/** Le prix d'un modèle par million de jetons ; `null` : inconnu. */
export function prixDe(m: Choice, provider: ProviderId, tarifs: readonly Tarif[]): Prix | null {
  const dit = /\$(\d+(?:\.\d+)?)\s*\/\s*\$(\d+(?:\.\d+)?)/.exec(m.description ?? "");
  if (dit) return { entree: Number(dit[1]), sortie: Number(dit[2]) };
  // « Opus » seul ne dit pas sa version : la description la donne en tête (« Opus 5.5 · … »).
  const noms = [m.name, m.description?.split("·")[0] ?? "", m.id].map(plat).filter(Boolean);
  const e = noms.map((n) => tarifs.find((t) => t.provider === provider && plat(t.model) === n && t.priceInPerM !== null && t.priceOutPerM !== null)).find(Boolean);
  return e ? { entree: e.priceInPerM!, sortie: e.priceOutPerM! } : null;
}

export type Avis = { jetons: number; avant: string; apres: string };

/** L'avis à donner avant ce changement de modèle ; `null` : conversation courte, prix inconnu, ou pas plus cher. */
export function avisModeleCher(o: { jetons: number; provider: ProviderId; models: Choice[]; actuel: string | null; choisi: string; tarifs: readonly Tarif[] }): Avis | null {
  if (o.jetons < LONGUE_CONVERSATION) return null;
  const { byDefault } = splitModels(o.models, o.actuel);
  const de = o.models.find((m) => m.id === checkedModel(o.actuel, byDefault));
  const vers = o.models.find((m) => m.id === checkedModel(o.choisi, byDefault));
  if (!de || !vers) return null;
  const a = prixDe(de, o.provider, o.tarifs);
  const b = prixDe(vers, o.provider, o.tarifs);
  // Relire coûte le prix d'entrée : c'est lui qui décide, la sortie ne départage qu'à égalité.
  if (!a || !b || !(b.entree > a.entree || (b.entree === a.entree && b.sortie > a.sortie))) return null;
  return { jetons: o.jetons, avant: de.name, apres: vers.name };
}

export const useAvisModele = create<{ avis: (Avis & { sessionId: string; continuer: () => void }) | null }>(() => ({ avis: null }));

/** Change de modèle, ou demande d'abord : `envoyer` part tout de suite s'il n'y a rien à dire. */
export async function changerModele(o: {
  sessionId: string;
  jetons: number;
  provider: ProviderId;
  models: Choice[];
  actuel: string | null;
  choisi: string;
  tarifs: () => Promise<readonly Tarif[]>;
  envoyer: () => void;
}): Promise<void> {
  if (o.jetons < LONGUE_CONVERSATION) return o.envoyer();
  const avis = avisModeleCher({ ...o, tarifs: await o.tarifs() });
  if (!avis) return o.envoyer();
  useAvisModele.setState({ avis: { ...avis, sessionId: o.sessionId, continuer: o.envoyer } });
}
