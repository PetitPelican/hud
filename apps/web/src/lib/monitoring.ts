// Onglet Monitoring : des vérifications du paquet aux états, pistes et comptes que l'écran montre (forme de Designer,
// 22/12). Logique pure, sans React. Les règles de calcul sont celles convenues avec Harness : « jamais lancée » = pas
// de résultat ; « sans résultat récent » = résultat plus vieux que deux fois la fréquence, jamais pour une fréquence 0.
import type { MonitoringReport, ResultatVerification, Verification } from "../../../../packages/protocol/src/index.ts";

const H = 3_600_000;

/** L'heure d'un résultat ; le paquet écrit le décalage avec ou sans deux-points (« +01:00 », « +0100 »). */
export function instant(quand: string): number | null {
  const t = Date.parse(quand.replace(/([+-]\d{2})(\d{2})$/, "$1:$2"));
  return Number.isNaN(t) ? null : t;
}

export type EtatVerif = "pas_livree" | "jamais" | "bon" | "mauvais" | "pas_mesure" | "vieux";

export function etatVerif(v: Verification, r: ResultatVerification | undefined, maintenant: number): EtatVerif {
  if (!v.livree) return "pas_livree";
  if (!r) return "jamais";
  const t = instant(r.quand);
  if (v.frequence_h > 0 && t !== null && maintenant - t > 2 * v.frequence_h * H) return "vieux";
  return r.etat;
}

/** La piste de fraîcheur : de 0 à deux fois la fréquence ; gris sous la fréquence, ambre jusqu'au double, rouge au-delà. */
export function fraicheur(v: Verification, r: ResultatVerification | undefined, maintenant: number): { part: number; ton: "gris" | "ambre" | "rouge" } | null {
  if (!r || v.frequence_h <= 0) return null;
  const t = instant(r.quand);
  if (t === null) return null;
  const age = Math.max(0, maintenant - t) / (v.frequence_h * H);
  return { part: Math.min(1, age / 2), ton: age <= 1 ? "gris" : age <= 2 ? "ambre" : "rouge" };
}

export type ResumeMonitoring = {
  dernier: { quand: number; noms: string[] } | null;
  comptes: { bon: number; mauvais: number; jamais: number; vieux: number };
};

/** Le premier écran : le passage le plus récent de tous les résultats, et les quatre états des vérifications livrées. */
export function resumeMonitoring(rep: Pick<MonitoringReport, "liste" | "resultats">, maintenant: number): ResumeMonitoring {
  const comptes = { bon: 0, mauvais: 0, jamais: 0, vieux: 0 };
  let dernier: ResumeMonitoring["dernier"] = null;
  for (const v of rep.liste) {
    const r = rep.resultats[v.nom];
    const e = etatVerif(v, r, maintenant);
    if (e === "bon" || e === "mauvais" || e === "jamais" || e === "vieux") comptes[e]++;
    const t = r ? instant(r.quand) : null;
    if (t === null) continue;
    // Un même passage : les résultats écrits dans la même minute.
    if (!dernier || t > dernier.quand + 60_000) dernier = { quand: t, noms: [v.nom] };
    else if (Math.abs(t - dernier.quand) <= 60_000) dernier = { quand: Math.max(t, dernier.quand), noms: [...dernier.noms, v.nom] };
  }
  return { dernier, comptes };
}

/** La pastille de l'onglet : vérifié mauvais + sans résultat récent. Zéro : pas de pastille. */
export function pastilleMonitoring(rep: Pick<MonitoringReport, "liste" | "resultats">, maintenant: number): number {
  const { comptes } = resumeMonitoring(rep, maintenant);
  return comptes.mauvais + comptes.vieux;
}

export function frequenceTexte(h: number): string {
  if (h === 0) return "à chaque passage";
  if (h === 24) return "chaque jour";
  if (h === 168) return "chaque semaine";
  return `toutes les ${h} h`;
}

/** « il y a 3 h » : en minutes sous l'heure, en heures jusqu'à 48 h, puis en jours. */
export function ilYA(ms: number): string {
  const min = Math.floor(ms / 60_000);
  if (min < 1) return "à l'instant";
  if (min < 60) return `il y a ${min} min`;
  const h = Math.floor(ms / H);
  if (h < 48) return `il y a ${h} h`;
  return `il y a ${Math.floor(h / 24)} j`;
}

/** « depuis 3 jours » pour le bandeau d'alarme. */
export function depuis(ms: number): string {
  const h = Math.floor(ms / H);
  if (h < 48) return `${h} h`;
  const j = Math.floor(h / 24);
  return `${j} jour${j > 1 ? "s" : ""}`;
}

/** « le 22/12 à 14:05 », en heure locale. */
export function dateCourte(t: number): string {
  const d = new Date(t);
  const p = (n: number) => String(n).padStart(2, "0");
  return `le ${p(d.getDate())}/${p(d.getMonth() + 1)} à ${p(d.getHours())}:${p(d.getMinutes())}`;
}

export const heureCourte = (t: number) => {
  const d = new Date(t);
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
};

/** « 4,2 s » */
export const dureeS = (s: number) => `${s.toLocaleString("fr-FR", { maximumFractionDigits: 1 })} s`;
