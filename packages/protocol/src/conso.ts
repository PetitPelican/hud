// La consommation par compte Claude : qui consomme, les alertes à 70 % et 90 % de la limite de 5 h. Champs optionnels
// ou messages neufs seulement : un écran d'avant les ignore.
import { z } from "zod";

/** `neufs` : entrée, écriture de cache et sortie ; `relus` : le contexte relu depuis le cache. En jetons. */
export type Conso = { neufs: number; relus: number };
/** `sessionId` nul : les conversations tenues hors de HUD. */
export type AgentConso = { sessionId: string | null; titre: string; agent: Conso; sousAgents: Conso };
/**
 * `accountId` nul : compte inconnu (des appels d'avant que HUD ne le retienne, ou hors de HUD).
 * `borne` : le début vient de la remise à zéro connue ; sinon ce sont les cinq dernières heures.
 */
export type CompteConso = { accountId: string | null; depuis: number; borne: boolean; total: Conso; agents: AgentConso[] };
export type QuiConsomme = { calcule: number; comptes: CompteConso[] };

export const AlerteConso = z.object({
  /** Compte, seuil et période : la même alerte ne se montre qu'une fois. */
  cle: z.string(),
  accountId: z.string(),
  compte: z.string(),
  seuil: z.union([z.literal(70), z.literal(90)]),
  utilise: z.number(),
  resetsAt: z.number().nullable(),
  /** Ceux qui consomment le plus sur ce compte, trois au plus. */
  agents: z.array(z.object({ sessionId: z.string().nullable(), titre: z.string(), neufs: z.number() })),
});
export type AlerteConso = z.infer<typeof AlerteConso>;
