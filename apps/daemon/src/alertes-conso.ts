// Prévenir avant le blocage : à 70 % puis 90 % de la limite de cinq heures, une fois par compte, par seuil et par
// période. Ce qui a été dit est gardé : un service redémarré ne le redit pas.
import type { Usage } from "../../../packages/protocol/src/index.ts";

export const SEUILS = [90, 70] as const;
export type Seuil = (typeof SEUILS)[number];
export type Franchi = { seuil: Seuil; utilise: number; resetsAt: number | null };

type Dit = { seuil: Seuil; resetsAt: number | null; le: number };
type Reglages = { getSetting<T>(k: string): T | null; setSetting(k: string, v: unknown): void };

const CLE = "alertesConso";
/** Deux sources disent la même remise à zéro à quelques minutes près. */
const MEME_PERIODE = 30 * 60_000;
const CINQ_H = 5 * 3_600_000;

/** Le seuil à annoncer pour ce relevé ; `null` : rien de neuf. Il est alors noté comme dit. */
export function seuilFranchi(store: Reglages, accountId: string, u: Usage, now = Date.now()): Franchi | null {
  if (!u.available) return null;
  const session = u.limits.filter((l) => l.window === "session" && (l.resetsAt === null || l.resetsAt > now)).sort((a, b) => b.used - a.used)[0];
  const seuil = session && SEUILS.find((s) => session.used >= s);
  if (!session || !seuil) return null;
  const tous = store.getSetting<Record<string, Dit>>(CLE) ?? {};
  const avant = tous[accountId];
  const meme = avant && (session.resetsAt !== null && avant.resetsAt !== null ? Math.abs(session.resetsAt - avant.resetsAt) < MEME_PERIODE : avant.resetsAt !== null ? now < avant.resetsAt : now - avant.le < CINQ_H);
  if (meme && avant.seuil >= seuil) return null;
  store.setSetting(CLE, { ...tous, [accountId]: { seuil, resetsAt: session.resetsAt, le: now } satisfies Dit });
  return { seuil, utilise: Math.round(session.used), resetsAt: session.resetsAt };
}
