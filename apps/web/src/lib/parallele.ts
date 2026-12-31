// Ce qui travaille à côté du fil, tel que la barre et la saisie le disent : une ligne par sous-agent ou par commande
// en arrière-plan (forme et mots de Designer, 29/12/2026).
import { vivant, type EtatParallele } from "../../../../packages/protocol/src/index.ts";
import { gesteEnClair } from "./gestes.ts";
import { effortName } from "./reglages.ts";
import type { CommandeVue, SousAgentVu, Timeline } from "./timeline.ts";

/** `inconnu` : une commande dont personne ne dira la fin ; on ne prétend pas qu'elle tourne. */
export type Etat = "travail" | "echec" | "arret" | "fini" | "inconnu";
export type LigneParallele = {
  id: string;
  sorte: "agent" | "commande";
  nom: string;
  /** Le modèle qui répond et son effort, dans les mots de la saisie ; vides tant qu'on ne les connaît pas. */
  modele: string;
  effort: string;
  etat: Etat;
  /** Sous le nom : son geste du moment, ce qu'il a rendu, ou pourquoi il s'est arrêté. */
  dit: string;
  ton?: "bad" | "accent";
  debut: number;
  fin: number | null;
  /** L'humain peut l'arrêter, lui seul. Une commande, seulement si son agent sait le faire. */
  arretable: boolean;
};

/** « 45 s », « 3 min », « 1 h 05 ». Deux horloges décalées ne donnent jamais une durée négative. */
export function dureeCourte(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return `${s} s`;
  const m = Math.floor(s / 60);
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, "0")}`;
}

const etatDe = (e: EtatParallele): Etat => (vivant(e) ? "travail" : e === "done" ? "fini" : e === "failed" ? "echec" : "arret");
/** La première ligne de ce qu'il a rendu, sans ses marques de mise en forme. */
export function premiereLigne(md: string | undefined): string {
  for (const l of (md ?? "").split("\n")) {
    const nu = l.replace(/^[\s>#*-]+/, "").replace(/^\d+\.\s+/, "").replace(/\[([^\]]+)\]\([^)]*\)/g, "$1").replace(/\*\*|__|`/g, "").trim();
    if (nu && !/^[|=:-]+$/.test(nu)) return nu;
  }
  return "";
}

function ligneAgent(a: SousAgentVu, cwd?: string): LigneParallele {
  const dernier = a.gestes.at(-1);
  const dit: Pick<LigneParallele, "dit" | "ton"> =
    a.state === "waiting" ? { dit: "Attend ton accord", ton: "accent" }
    : a.state === "running" ? { dit: dernier ? gesteEnClair(dernier, { cwd }) : "Démarre" }
    : a.state === "failed" ? { dit: premiereLigne(a.error) || "Arrêté sur une erreur", ton: "bad" }
    : a.state === "cancelled" ? { dit: a.parToi ? "Arrêté par toi" : "Arrêté" }
    : a.state === "lost" ? { dit: "Arrêté avec l'agent" }
    : { dit: premiereLigne(a.result) || "Fini" };
  return { id: a.id, sorte: "agent", nom: a.title, modele: a.model ?? "", effort: a.effort ? effortName({ id: a.effort, name: a.effort }) : "", etat: etatDe(a.state), ...dit, debut: a.startedAt, fin: a.endedAt ?? null, arretable: vivant(a.state) };
}

function ligneCommande(c: CommandeVue): LigneParallele {
  const etat: Etat = vivant(c.state) && !c.suivie ? "inconnu" : etatDe(c.state);
  const dit: Pick<LigneParallele, "dit" | "ton"> =
    etat === "echec" ? { dit: c.code !== undefined ? `Échec, code ${c.code}` : "Échec", ton: "bad" }
    : c.state === "cancelled" ? { dit: c.parToi ? "Arrêtée par toi" : "Commande arrêtée" }
    : c.state === "lost" ? { dit: "Arrêtée avec l'agent" }
    : { dit: c.surveillance ? "Surveillance" : "Commande en arrière-plan" };
  return { id: c.id, sorte: "commande", nom: c.title, modele: "", effort: "", etat, ...dit, debut: c.startedAt, fin: c.endedAt ?? null, arretable: Boolean(c.arretable) && vivant(c.state) };
}

/** Une ligne par sous-agent et par commande, dans l'ordre de lancement. */
export function lignesParallele(tl: Pick<Timeline, "agents" | "commandes">, cwd?: string): LigneParallele[] {
  return [...tl.agents.filter((a) => !a.efface).map((a) => ligneAgent(a, cwd)), ...tl.commandes.filter((c) => !c.efface).map(ligneCommande)].sort((a, b) => a.debut - b.debut);
}

/** Ce qui tourne et ce qui a échoué se voit ; le fini et l'arrêté se replient. */
export function rangeParallele(l: LigneParallele[]): { devant: LigneParallele[]; finis: LigneParallele[]; auTravail: number } {
  const termine = (x: LigneParallele) => x.etat === "fini" || x.etat === "arret";
  return { devant: l.filter((x) => !termine(x)), finis: l.filter(termine), auTravail: l.filter((x) => x.etat === "travail").length };
}

/** « recherche » pour Explore, « plan » pour Plan, rien pour l'agent général, sinon son nom. */
export function typeDit(kind: string | undefined): string {
  if (!kind || /^general/i.test(kind)) return "";
  return /^explore$/i.test(kind) ? "recherche" : /^plan$/i.test(kind) ? "plan" : kind;
}

/** La ligne d'état du détail : « Au travail depuis 3 min, recherche ». */
export function etatDit(x: LigneParallele, now: number, kind?: string): string {
  const d = dureeCourte((x.fin ?? now) - x.debut);
  if (x.etat === "arret") return `${x.dit} après ${d}`; // qui l'a arrêté, et quand, en une seule ligne
  const e = x.sorte === "commande" ? "e" : "";
  const dit = x.etat === "travail" ? `${e ? "En cours" : "Au travail"} depuis ${d}` : x.etat === "inconnu" ? `Lancée il y a ${d}` : x.etat === "fini" ? `Fini${e} en ${d}` : `Arrêté${e} après ${d}`;
  const t = typeDit(kind);
  return t ? `${dit}, ${t}` : dit;
}
