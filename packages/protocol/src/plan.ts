// L'onglet Plan : un fichier `plan.md` tenu par un agent, lu tel quel. Il porte un plan, ou plusieurs à enchaîner : chaque
// titre `# ` en ouvre un, et leur ordre dans le fichier est l'ordre à suivre. HUD n'en garde pas de copie ; il n'y écrit
// que pour changer cet ordre, quand l'humain le demande.
import { z } from "zod";

export type PlanEtat = "a-faire" | "en-cours" | "bloque" | "livre" | "verifie" | "abandonne";

export type PlanPoint = {
  etat: PlanEtat;
  numero: string;
  agents: string[];
  titre: string;
  demandes: number[];
  bloque?: { qui: string; pourquoi: string };
  /** Ce que l'humain doit faire sur ce point. */
  attend?: string;
  preuve?: string;
  note?: string;
};

export type PlanVague = { titre: string; points: PlanPoint[]; incomprises: string[] };

export type Plan = {
  titre: string;
  maj?: string;
  responsable?: string;
  depot?: string;
  branche?: string;
  vagues: PlanVague[];
  /** Les lignes non comprises d'avant la première vague. */
  incomprises: string[];
};

export type PlanVue = {
  /** Le plan que tient l'agent ; s'il n'en tient pas, ceux de son équipe qui lui confient un point, réduits à ses points. */
  plans: { cle: string; nom: string }[];
  cle: string | null;
  /** Le premier plan du fichier. */
  plan: Plan | null;
  /** Tous les plans du fichier, dans l'ordre à suivre. */
  suite?: Plan[];
  /** Dit de quelle version du fichier vient `suite` : un geste demandé sur une autre est refusé. Absente : le plan est à un autre agent, il se lit seulement. */
  empreinte?: string;
  /** Quand le fichier a été écrit, pour un plan sans ligne « maj ». */
  ecrit?: number;
  /** Le fichier montré n'est plus là, ou ne se lit pas. */
  erreur?: string;
};

/** L'humain fait passer un plan de la place `de` à la place `vers`. */
export const OrdrePlans = z.object({ cle: z.string().min(1).max(300), empreinte: z.string().min(1).max(100), de: z.number().int().min(0).max(999), vers: z.number().int().min(0).max(999) });
export type OrdrePlans = z.infer<typeof OrdrePlans>;

/** L'humain retire le plan de cette place : il part à la Corbeille. */
export const RetraitPlan = z.object({ cle: z.string().min(1).max(300), empreinte: z.string().min(1).max(100), place: z.number().int().min(0).max(999) });
export type RetraitPlan = z.infer<typeof RetraitPlan>;
