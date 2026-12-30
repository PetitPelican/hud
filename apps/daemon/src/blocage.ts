// Un compte bloqué par la limite de son forfait : la jauge peut encore dire 54 %, l'agent, lui, a été refusé
// (l'humain, 30/12/2026). Le compte le reste jusqu'à l'heure dite, ou jusqu'à ce qu'un de ses tours aboutisse.
import { readReset } from "./usage.ts";

/** La limite d'un seul modèle (« You've hit your Opus limit ») : le compte sert encore avec un autre. */
const D_UN_MODELE = /(?:hit|reached) your (?:[\w’'-]+ )*?(?:opus|sonnet|haiku|fable|model)\b[^.·]*limit/i;

/** La phrase du refus du forfait. Une surcharge ou un « 429 » passagers ne bloquent pas un compte. */
export const estLimiteForfait = (message: string): boolean => !D_UN_MODELE.test(message) && /you['’]ve (?:hit|reached) your (?:[\w’'-]+ ){0,4}limit|you['’]re out of (?:extra )?usage|usage limit reached/i.test(message);

const CINQ_H = 5 * 3_600_000;

/** L'heure de reprise dite dans la phrase (« resets 3:40pm (Europe/Paris) ») ; `null` : elle ne la dit pas. */
export function heureDeReprise(message: string, now = Date.now()): number | null {
  const epoque = /limit reached\|(\d{10})\b/i.exec(message);
  if (epoque) return Number(epoque[1]) * 1000;
  const m = /resets(?: at)? ([A-Z][a-z]{2} \d{1,2}(?:,| at) )?(\d{1,2}(?::\d{2})?\s?[ap]m)(?:\s*\(([^)]+)\))?/i.exec(message);
  if (!m) return null;
  const [, date, heure, zone] = m;
  const suite = `${heure}${zone ? ` (${zone})` : ""}`;
  if (date) return readReset(`${date}${suite}`, now);
  // Sans date : la prochaine fois que l'horloge de ce fuseau marque cette heure.
  const jour = (at: number): string => {
    const forme: Intl.DateTimeFormatOptions = { month: "short", day: "numeric" };
    try {
      return new Intl.DateTimeFormat("en-US", { ...forme, ...(zone ? { timeZone: zone } : {}) }).format(at);
    } catch {
      return new Intl.DateTimeFormat("en-US", forme).format(at); // fuseau inconnu : celui de la machine
    }
  };
  const le = (at: number) => readReset(`${jour(at)}, ${suite}`, now);
  const ici = le(now);
  if (ici === null || ici > now) return ici;
  const demain = le(now + 24 * 3_600_000);
  // La session dure cinq heures : « demain » à plus loin que cela, c'est que l'heure dite vient de passer.
  return demain !== null && demain - now > CINQ_H && !/week|semaine/i.test(message) ? ici : demain;
}

export type Blocage = { jusqua: number | null };
type Garde = Record<string, Blocage>;
type Reglages = { getSetting<T>(k: string): T | null; setSetting(k: string, v: unknown): void };

const CLE = "comptesBloques";

export class Blocages {
  private readonly store: Reglages;
  private readonly change: (accountId: string) => void;
  private readonly now: () => number;
  private readonly reveils = new Map<string, ReturnType<typeof setTimeout>>();

  constructor(store: Reglages, change: (accountId: string) => void, now: () => number = Date.now) {
    this.store = store;
    this.change = change;
    this.now = now;
    for (const [id, b] of Object.entries(this.tous())) this.armer(id, b.jusqua);
  }

  private tous(): Garde {
    return this.store.getSetting<Garde>(CLE) ?? {};
  }

  pour(accountId: string): Blocage | undefined {
    const b = this.tous()[accountId];
    return b && (b.jusqua === null || b.jusqua > this.now()) ? b : undefined;
  }

  bloquer(accountId: string, jusqua: number | null): void {
    // Une heure déjà passée : le refus est périmé, rien n'est bloqué.
    if (jusqua !== null && jusqua <= this.now()) return;
    const avant = this.pour(accountId);
    const b = { jusqua: jusqua ?? avant?.jusqua ?? null };
    if (avant && avant.jusqua === b.jusqua) return;
    this.store.setSetting(CLE, { ...this.tous(), [accountId]: b });
    this.armer(accountId, b.jusqua);
    this.change(accountId);
  }

  lever(accountId: string): void {
    const { [accountId]: parti, ...reste } = this.tous();
    clearTimeout(this.reveils.get(accountId));
    this.reveils.delete(accountId);
    if (!parti) return;
    this.store.setSetting(CLE, reste);
    this.change(accountId);
  }

  private armer(accountId: string, jusqua: number | null): void {
    clearTimeout(this.reveils.get(accountId));
    if (jusqua === null) return;
    // Au plus 24 jours : au-delà, le minuteur de Node déborde.
    const t = setTimeout(() => (this.now() >= jusqua ? this.lever(accountId) : this.armer(accountId, jusqua)), Math.min(Math.max(0, jusqua - this.now()), 2_000_000_000));
    t.unref?.();
    this.reveils.set(accountId, t);
  }

  arreter(): void {
    for (const t of this.reveils.values()) clearTimeout(t);
    this.reveils.clear();
  }
}
