// Onglet Santé : de la mesure du paquet (`harnais mesure --json`) aux lignes du tableau.
// Logique pure, sans React, pour être testée telle quelle.
import type { HarnaisMesure, HarnaisMesureAgent } from "../../../../packages/protocol/src/index.ts";
import { pluriel } from "../../../../packages/protocol/src/mots.ts";

export type LigneSante = {
  key: string;
  /** « Projet / Agent », ou le seul nom quand l'agent porte celui du projet. */
  nom: string;
  dossier: string;
  servie: string | null;
  /** La version servie n'est pas celle du paquet mesuré (ou aucune n'est servie). */
  versionAlerte: boolean;
  battement: HarnaisMesureAgent["battement"];
  /** Âge en heures du crochet passé le plus récemment ; null si aucun n'a laissé de trace. */
  dernierPassageH: number | null;
  renvoisTotal: number;
  /** « garde n · garde n », du plus fréquent au plus rare. */
  renvoisDetail: string;
  erreurs: HarnaisMesureAgent["erreurs_7j"];
  /** Fins de tour lentes sur 7 jours, tous crochets confondus. */
  lents: number;
  leurre:
    | { kind: "jamais" }
    | { kind: "ok"; ok: number; pasMesure: string[] }
    | { kind: "echec"; ok: number; echecs: string[]; pasMesure: string[] };
  /** Les raisons d'alerte, en clair ; vide = la ligne est saine. */
  alertes: string[];
};

function lignePour(a: HarnaisMesureAgent, paquet: string | null): LigneSante {
  const servie = a.versions.servie;
  const versionAlerte = servie === null || (paquet !== null && servie !== paquet);
  const ages = Object.values(a.crochets)
    .map((c) => c.age_h)
    .filter((h): h is number => h !== null);
  const renvois = Object.entries(a.renvois_7j).sort((x, y) => y[1] - x[1] || x[0].localeCompare(y[0]));
  const lents = Object.values(a.crochets).reduce((s, c) => s + c.lents_7j, 0);
  const lr = a.leurre;
  const leurre: LigneSante["leurre"] = !lr
    ? { kind: "jamais" }
    : lr.echecs.length > 0
      ? { kind: "echec", ok: lr.ok.length, echecs: lr.echecs, pasMesure: lr.pas_mesure }
      : { kind: "ok", ok: lr.ok.length, pasMesure: lr.pas_mesure };

  const alertes: string[] = [];
  if (versionAlerte) alertes.push(servie === null ? "aucune version servie" : `version servie ${servie} ≠ ${paquet}`);
  if (a.battement !== "vivant") alertes.push(a.battement === "jamais" ? "aucun battement" : "crochets muets");
  if (a.erreurs_7j.length > 0) alertes.push(`${pluriel(a.erreurs_7j.length, "erreur")} en 7 j`);
  if (leurre.kind === "echec") alertes.push(`leurre : ${leurre.echecs.join(", ")}`);

  return {
    key: a.dossier,
    nom: a.agent && a.agent !== a.projet ? `${a.projet} / ${a.agent}` : a.projet,
    dossier: a.dossier,
    servie,
    versionAlerte,
    battement: a.battement,
    dernierPassageH: ages.length ? Math.min(...ages) : null,
    renvoisTotal: renvois.reduce((s, [, n]) => s + n, 0),
    renvoisDetail: renvois.map(([g, n]) => `${g} ${n}`).join(" · "),
    erreurs: a.erreurs_7j,
    lents,
    leurre,
    alertes,
  };
}

/** Une ligne par agent, les lignes en alerte d'abord (les plus touchées en tête), puis par nom. */
export function lignesSante(m: HarnaisMesure): LigneSante[] {
  return m.agents
    .map((a) => lignePour(a, m.paquet))
    .sort((x, y) => {
      const ax = x.alertes.length > 0 ? 1 : 0;
      const ay = y.alertes.length > 0 ? 1 : 0;
      if (ax !== ay) return ay - ax;
      if (x.alertes.length !== y.alertes.length) return y.alertes.length - x.alertes.length;
      return x.nom.localeCompare(y.nom, "fr", { sensitivity: "base" });
    });
}

/** « il y a 40 min », « il y a 5 h », « il y a 3 j ». */
export function ageLisible(h: number): string {
  if (h < 1) return `il y a ${Math.max(1, Math.round(h * 60))} min`;
  if (h < 48) return `il y a ${Math.round(h)} h`;
  return `il y a ${Math.round(h / 24)} j`;
}

/** La date de la mesure (« 2026-12-21T09:24:14 », heure locale du poste) en « 21/12/2026 09:24 ». */
export function dateMesure(quand: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(quand);
  return m ? `${m[3]}/${m[2]}/${m[1]} ${m[4]}:${m[5]}` : quand;
}
