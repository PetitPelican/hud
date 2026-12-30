// « À faire » : la todo d'un agent telle que l'écran la montre, et les gestes de l'humain. Le fichier de l'agent reste la
// seule source : l'écran ne reçoit que des lignes lues et des clés, jamais un chemin, et n'en renvoie jamais.
import { z } from "zod";

export type TodoEtat = "attend" | "cours" | "suite" | "comm" | "fini";
export type TodoEtape = { titre: string; etat: "fait" | "ici" | "a-faire" };

export type TodoLigne = {
  /** L'empreinte du bloc dans le fichier : elle change dès que son texte change. */
  cle: string;
  s: TodoEtat;
  /** La marque de la case : « x », « > », « ~ » ou espace. */
  c: string;
  t: string;
  d: string;
  fin: string;
  /** Un chantier (section « Parcours ») : ses étapes, le rang de celle où il en est, et la clé de celle qu'on coche. */
  etapes?: TodoEtape[];
  n?: number;
  etape?: string;
};

/** Un bloc rangé en sommeil (`todo-sommeil.md`) : une tâche ou un chantier entier ; `le` : le jour de la mise en sommeil. */
export type TodoDormante = { cle: string; t: string; le: string; etapes?: number };

/** `sommeil` : absent quand rien ne dort ; `sommeilErreur` : le fichier est là et ne se lit pas. */
export type TodoVue = { presente: false } | { presente: true; lignes: TodoLigne[]; sommeil?: TodoDormante[]; sommeilErreur?: string };

const cle = z.string().regex(/^(p:)?[0-9a-f]{16}$/);
export const TodoGeste = z.discriminatedUnion("type", [
  z.object({ type: z.literal("cocher"), cle, fait: z.boolean() }),
  z.object({ type: z.literal("ajouter"), texte: z.string().trim().min(1).max(500) }),
  z.object({ type: z.literal("deplacer"), cle, avant: cle.nullable() }),
  z.object({ type: z.literal("premier"), cle }),
  z.object({ type: z.literal("maintenant"), cle }),
  z.object({ type: z.literal("retirer"), cle }),
  z.object({ type: z.literal("reprendre"), cle }),
]);
export type TodoGeste = z.infer<typeof TodoGeste>;

export type TodoReponse = { vue: TodoVue; dit: string; annule: string; cle?: string };
/** Ce que l'archivage ferait, mesuré à blanc par l'outil du paquet. */
export type TodoArchive = { taches: number; chantiers: number };
