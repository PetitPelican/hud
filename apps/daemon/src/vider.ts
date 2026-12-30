// Vider la conversation d'un agent : la même fiche, une session neuve du moteur. Rien ne s'efface : le fil garde tout,
// et les conversations d'avant sont notées ici, pour que leurs journaux restent rattachés à leur agent.
import { BALISE_VIDEE } from "../../../packages/protocol/src/notices.ts";
import type { NormalizedEvent, ProviderId } from "../../../packages/protocol/src/index.ts";
import type { Store } from "./store.ts";

const CLE = "conversations_videes";
export type Ancienne = { provider: ProviderId; id: string; at: number };
type Anciennes = Record<string, Ancienne[]>;

/** Le repère du fil. `videe` : ce que le service et l'écran reconnaissent, quoi que dise le texte. */
export const repere = (clientId?: string) => ({
  role: "notice" as const,
  videe: true,
  text: `<${BALISE_VIDEE}>Conversation vidée : l'agent ne garde rien de ce qui précède.</${BALISE_VIDEE}>`,
  ...(clientId ? { clientId } : {}),
});

/** Ce qui suit le dernier repère : tout ce qu'un autre moteur a le droit de recevoir du fil. */
export function depuisVidage(events: NormalizedEvent[]): NormalizedEvent[] {
  const i = events.findLastIndex((e) => e.type === "history" && (e.payload as { videe?: unknown } | null)?.videe === true);
  return i < 0 ? events : events.slice(i + 1);
}

export const toutesAnciennes = (store: Store): Anciennes => store.getSetting<Anciennes>(CLE) ?? {};

/** Les conversations d'avant d'une session chez un moteur, la plus récente d'abord. */
export const anciennes = (store: Store, sessionId: string, provider: ProviderId): string[] =>
  (toutesAnciennes(store)[sessionId] ?? []).filter((a) => a.provider === provider).map((a) => a.id).reverse();

export function noterAnciennes(store: Store, sessionId: string, conversations: Partial<Record<ProviderId, string>>): void {
  const toutes = toutesAnciennes(store);
  const at = Date.now();
  const neuves = (Object.entries(conversations) as [ProviderId, string][]).filter(([, id]) => id).map(([provider, id]) => ({ provider, id, at }));
  store.setSetting(CLE, { ...toutes, [sessionId]: [...(toutes[sessionId] ?? []), ...neuves] });
}
