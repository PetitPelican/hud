// Ce que l'écran dit de lui à l'aide : lequel est ouvert (liste fermée, packages/guide/aide/ecrans.json), et le
// texte d'une demande d'autorisation affichée. Fonctions pures.
import type { Permission } from "./timeline.ts";

export type Ecran = "demande" | "forfait-bas" | "conversation-longue" | "conversation" | "atelier" | "reglages" | "vide";

/** La part du forfait prise à partir de laquelle il est « bas », comme la jauge qui passe à l'ambre. */
export const FORFAIT_BAS = 75;
/** La part du contexte à partir de laquelle la conversation est « très longue ». */
export const CONTEXTE_LONG = 70;

export type VuDeLEcran = {
  sheet: string | null;
  atelier: boolean;
  demande: boolean;
  session: boolean;
  /** La part la plus entamée du forfait ; `null` : pas relevé. */
  forfait: number | null;
  /** La part du contexte occupée ; `null` : pas dite. */
  contexte: number | null;
};

export function ecranOuvert(v: VuDeLEcran): Ecran {
  if (v.sheet?.startsWith("settings")) return "reglages";
  if (v.atelier) return "atelier";
  if (v.demande) return "demande";
  if (!v.session) return "vide";
  if (v.forfait !== null && v.forfait >= FORFAIT_BAS) return "forfait-bas";
  return v.contexte !== null && v.contexte >= CONTEXTE_LONG ? "conversation-longue" : "conversation";
}

/** Le texte de la demande tel que la carte le montre : le titre, puis ce qu'elle décrit. */
export const texteDemande = (p: Pick<Permission, "title" | "detail" | "description">): string => [p.title, p.description, p.detail].filter(Boolean).join(" : ").slice(0, 2000);

/** Comment la carte d'aide nomme l'écran à la personne. */
export function nomEcran(e: Ecran, session: string | null): string {
  if (e === "demande") return "Une autorisation est ouverte";
  if (e === "atelier") return "Dans l'Atelier";
  if (e === "reglages") return "Dans les Réglages";
  if (e === "vide") return "Aucune conversation ouverte";
  return session ? `Dans la conversation avec ${session}` : "Dans une conversation";
}

/** Deux pages du guide à portée selon l'écran. */
export const PAGES_PAR_ECRAN: Record<Ecran, [string, string]> = {
  demande: ["05", "16"],
  "forfait-bas": ["06", "15"],
  "conversation-longue": ["07", "08"],
  conversation: ["04", "17"],
  atelier: ["11", "03"],
  reglages: ["14", "06"],
  vide: ["01", "02"],
};
