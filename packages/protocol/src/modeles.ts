// Le menu des modèles : les favoris et les plis, gardés par le service pour les retrouver au téléphone, et le
// compte des messages envoyés par modèle.
import { z } from "zod";

/** Un favori se reconnaît à « fournisseur:identifiant » : deux services peuvent nommer un modèle pareil. */
const Favori = z.string().min(3).max(300);

export const PreferencesModeles = z.object({
  favoris: z.array(Favori).max(500),
  /** Un groupe plié ou déplié par l'humain ; absent : le choix de départ. */
  plis: z.record(z.string().max(200), z.boolean()),
});
export type PreferencesModeles = z.infer<typeof PreferencesModeles>;

/** Un geste à la fois, jamais la liste entière : un second appareil resté sur une liste d'avant n'efface rien. */
export const ChangementModeles = z
  .strictObject({
    favori: z.strictObject({ cle: Favori, actif: z.boolean() }).optional(),
    pli: z.strictObject({ groupe: z.string().min(1).max(200), ouvert: z.boolean() }).optional(),
  })
  .refine((c) => c.favori !== undefined || c.pli !== undefined, "rien à changer");
export type ChangementModeles = z.infer<typeof ChangementModeles>;

export type UsageModele = { provider: string; model: string; n: number };
export type EtatModeles = PreferencesModeles & { usage: UsageModele[] };
