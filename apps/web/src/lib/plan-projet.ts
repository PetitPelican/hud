// Ce que l'onglet Plan compte et montre, sans rien lire lui-même.
import { useEffect, useState } from "react";
import type { Plan, PlanEtat, PlanPoint, PlanVue } from "../../../../packages/protocol/src/plan.ts";
import { api } from "./store.ts";

export const ETAT_DIT: Record<PlanEtat, string> = { "a-faire": "À faire", "en-cours": "En cours", bloque: "Bloqué", livre: "Livré, à vérifier", verifie: "Vérifié", abandonne: "Abandonné" };

/** Les abandonnés ne comptent pas. */
export function decompte(points: readonly PlanPoint[]): { total: number; verifie: number; livre: number } {
  const comptes = points.filter((p) => p.etat !== "abandonne");
  return { total: comptes.length, verifie: comptes.filter((p) => p.etat === "verifie").length, livre: comptes.filter((p) => p.etat === "livre").length };
}

/** Tout est vérifié ou abandonné ; un plan encore vide n'est pas fini. */
export const planFini = (plan: Plan): boolean => points(plan).length > 0 && points(plan).every((p) => p.etat === "verifie" || p.etat === "abandonne");
/** Celui qu'on suit : le premier qui n'est pas fini ; -1 si tous le sont. */
export const planEnCours = (suite: readonly Plan[]): number => suite.findIndex((p) => !planFini(p));

export const points = (plan: Plan): PlanPoint[] => plan.vagues.flatMap((v) => v.points);
export const agentsDuPlan = (plan: Plan): string[] => [...new Set(points(plan).flatMap((p) => p.agents))].sort((a, b) => a.localeCompare(b, "fr"));
/** La première vague non finie : celle qu'on ouvre d'office. */
export const vagueEnCours = (plan: Plan): number => plan.vagues.findIndex((v) => v.points.some((p) => p.etat !== "verifie" && p.etat !== "abandonne"));
export const incomprises = (plan: Plan): number => plan.incomprises.length + plan.vagues.reduce((n, v) => n + v.incomprises.length, 0);

/** « à l'instant », « il y a 12 min », « il y a 3 h », « il y a 2 j ». */
export function ilYA(quand: number, maintenant: number): string {
  const min = Math.floor((maintenant - quand) / 60_000);
  if (min < 1) return "à l'instant";
  if (min < 60) return `il y a ${min} min`;
  return min < 48 * 60 ? `il y a ${Math.floor(min / 60)} h` : `il y a ${Math.floor(min / 1440)} j`;
}

/** La ligne « maj » du fichier, à l'heure locale ; sans elle, ou illisible, l'heure d'écriture du fichier. */
export function quandMaj(maj: string | undefined, ecrit: number | undefined): number | null {
  const m = /^(\d{4})-(\d\d)-(\d\d)[ T](\d\d):(\d\d)/.exec(maj ?? "");
  return m ? new Date(+m[1]!, +m[2]! - 1, +m[3]!, +m[4]!, +m[5]!).getTime() : (ecrit ?? null);
}

/** Pas touché depuis plus de deux heures : la date le dit en orange (demande de l'humain, 31/12). */
export const vieux = (quand: number, maintenant: number): boolean => maintenant - quand > 2 * 3_600_000;

/** La vue du plan d'une session, relue à l'ouverture puis toutes les `periode` ms tant que la page est à l'écran. */
export function usePlan(session: string | null, cle: string | null, periode: number, relire = 0): PlanVue | null {
  const [lu, setLu] = useState<{ pour: string; vue: PlanVue } | null>(null);
  const pour = `${session}|${cle}`;
  useEffect(() => {
    if (!session) return;
    let fini = false;
    let dernier = "";
    const lire = async () => {
      if (document.visibilityState === "hidden") return;
      try {
        const vue = await api<PlanVue>(`/api/sessions/${encodeURIComponent(session)}/plan${cle ? `?cle=${encodeURIComponent(cle)}` : ""}`);
        const texte = JSON.stringify(vue);
        if (!fini && texte !== dernier) setLu({ pour, vue: ((dernier = texte), vue) });
      } catch (e) {
        dernier = "";
        if (!fini) setLu((avant) => (avant?.pour === pour ? { pour, vue: { ...avant.vue, erreur: `Le plan n'a pas pu être relu : ${(e as Error).message}` } } : avant));
      }
    };
    void lire();
    const t = setInterval(() => void lire(), periode);
    return () => {
      fini = true;
      clearInterval(t);
    };
  }, [session, cle, pour, periode, relire]);
  return lu?.pour === pour ? lu.vue : null;
}
