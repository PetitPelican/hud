// Ce que la fenêtre Consommation dit d'un compte : le rythme de chaque limite, et un nombre de jetons. Sans React.
import type { Usage } from "../../../../packages/protocol/src/index.ts";
import { jaugesCompte, type JaugeCompte } from "./comptes.ts";
import { resetText, runsOutAt } from "./usage.ts";

const repart = (at: number, maintenant: number) => resetText(at, maintenant)!.replace("Remise à zéro", "repart");

export type JaugeColonne = JaugeCompte & { alerte: string | null };

/** Toutes les limites d'un compte, dans le même ordre partout (session, semaine, puis les autres), chacune avec son alerte de rythme. */
export function jaugesColonne(u: Usage | null | undefined, maintenant: number): JaugeColonne[] {
  const { principales, autres } = jaugesCompte(u, maintenant);
  // L'alerte se rattache à sa limite : la jauge de cette limite seule porte les mêmes mots qu'elle.
  const alertes = (u?.limits ?? []).flatMap((l) => {
    const fin = runsOutAt(l, maintenant);
    if (fin === null || l.used >= 100 || l.resetsAt === null) return [];
    const j = jaugesCompte({ ...u!, limits: [l] }, maintenant).principales[0]!;
    const d = new Date(fin);
    const jour = d.toDateString() === new Date(maintenant).toDateString() ? "aujourd'hui" : d.toLocaleDateString("fr-FR", { weekday: "long" });
    const moment = d.getHours() < 12 ? "matin" : d.getHours() < 18 ? "après-midi" : "soir";
    return [{ pct: j.pct, pied: j.pied, phrase: `pleine ${jour} ${moment} à ce rythme, ${repart(l.resetsAt, maintenant)}` }];
  });
  return [...principales, ...autres].map((j) => {
    const i = alertes.findIndex((a) => a.pct === j.pct && a.pied === j.pied);
    return { ...j, alerte: i < 0 ? null : alertes.splice(i, 1)[0]!.phrase };
  });
}

/** « 840 », « 12 k », « 4,2 M ». */
export function jetons(n: number): string {
  if (n < 1000) return String(Math.round(n));
  if (n < 999_500) return `${Math.round(n / 1000)} k`;
  return `${(n / 1_000_000).toLocaleString("fr-FR", { maximumFractionDigits: 1 })} M`;
}
