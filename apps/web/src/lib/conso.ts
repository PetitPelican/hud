// Ce que la fenêtre Consommation dit d'un compte : le rythme de chaque limite, et un nombre de jetons. Sans React.
import type { Usage, UsageLimit } from "../../../../packages/protocol/src/index.ts";
import { jaugesCompte, limitesCompte, type JaugeCompte } from "./comptes.ts";
import { resetText, runsOutAt } from "./usage.ts";

const repart = (at: number, maintenant: number) => resetText(at, maintenant)!.replace("Remise à zéro", "repart");

export type JaugeColonne = JaugeCompte & { alerte: string | null };

/** Toutes les limites d'un compte, dans le même ordre partout (session, semaine, puis les autres), chacune avec son alerte de rythme. */
export function jaugesColonne(u: Usage | null | undefined, maintenant: number): JaugeColonne[] {
  const { principales, autres } = jaugesCompte(u, maintenant);
  const limites = limitesCompte(u);
  // L'alerte se calcule sur la limite de la jauge elle-même : deux jauges peuvent dire le même chiffre et la même heure.
  const rangees = [...limites.principales, ...limites.autres];
  return [...principales, ...autres].map((j, i) => ({ ...j, alerte: alerteRythme(rangees[i]![0], maintenant) }));
}

function alerteRythme(l: UsageLimit, maintenant: number): string | null {
  const fin = runsOutAt(l, maintenant);
  if (fin === null || l.used >= 100 || l.resetsAt === null) return null;
  const d = new Date(fin);
  const jour = d.toDateString() === new Date(maintenant).toDateString() ? "aujourd'hui" : d.toLocaleDateString("fr-FR", { weekday: "long" });
  const moment = d.getHours() < 12 ? "matin" : d.getHours() < 18 ? "après-midi" : "soir";
  return `pleine ${jour} ${moment} à ce rythme, ${repart(l.resetsAt, maintenant)}`;
}

/** « 840 », « 12 k », « 4,2 M ». */
export function jetons(n: number): string {
  if (n < 1000) return String(Math.round(n));
  if (n < 999_500) return `${Math.round(n / 1000)} k`;
  return `${(n / 1_000_000).toLocaleString("fr-FR", { maximumFractionDigits: 1 })} M`;
}
