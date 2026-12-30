// Changer le profil d'un agent : la réponse de `harnais profil … --json` (format 1) et ce que HUD en fait.
import { z } from "zod";

const noms = z.array(z.string());

export const SortieProfil = z.object({
  format: z.literal(1),
  ok: z.boolean(),
  go: z.boolean(),
  code: z.string().nullable(),
  message: z.string().nullable(),
  dossier: z.string(),
  avant: z.string().nullable(),
  apres: z.string().nullable(),
  empreinte: z.string().nullable(),
  fiche: z
    .object({ titre: z.string().nullable(), modele: z.string().nullable(), effort: z.string().nullable(), classe: z.string().nullable(), fenetre: z.number().nullable() })
    .nullable(),
  savoirs: z.object({ ajoutes: noms, retires: noms, gardes: noms, absents: noms }),
  outils: z.object({ ouverts: noms, refuses: noms, gardes_recents: noms }),
  sous_agents: z.object({ ajoutes: noms, retires: noms }),
  variables: z.object({ ajoutees: noms, retirees: noms }),
  a_relire: z.array(z.object({ fichier: z.string(), ligne: z.number(), texte: z.string() })),
  annulable: z.boolean(),
  redemarrage: z.boolean(),
  copie: z.enum(["a_jour", "perimee", "modifiee", "sans_source"]).nullable(),
});
export type SortieProfil = z.infer<typeof SortieProfil>;

/** Les cases des réglages de l'Atelier qu'une fiche écrit. */
export const CaseFiche = z.enum(["modele", "effort", "plafond"]);
export type CaseFiche = z.infer<typeof CaseFiche>;

/** `vers` : changer de fiche ; `annuler` : revenir à l'état d'avant le dernier changement. */
export const DemandeProfil = z
  .object({ cwd: z.string().min(1), vers: z.string().regex(/^[a-z0-9][a-z0-9-]*$/).optional(), annuler: z.boolean().default(false), empreinte: z.string().max(64).optional(), vues: z.array(CaseFiche).optional() })
  .refine((d) => Boolean(d.vers) !== d.annuler, "il faut une fiche, ou une annulation");
export type DemandeProfil = z.input<typeof DemandeProfil>;

/**
 * Ce que la page d'un agent lit. `ancien` : le paquet est là, sans la commande. `detail` : ce que le paquet a écrit,
 * derrière la phrase d'`erreur`.
 */
export type EtatProfil =
  | { disponible: false; ancien: boolean }
  | { disponible: true; etat: SortieProfil | null; fiches: { id: string; nom: string; resume: string }[]; erreur: string | null; detail: string | null };

/** `ecrase` : les cases que l'humain avait réglées à part et que la fiche remplacerait. */
export type ApercuProfil = { rapport: SortieProfil | null; code: string | null; message: string | null; detail?: string | null; ecrase?: CaseFiche[] };

export type ResultatProfil = {
  ok: boolean;
  code: string | null;
  message: string | null;
  /** Ce que le paquet a écrit quand sa réponse ne se lit pas. */
  detail?: string | null;
  rapport: SortieProfil | null;
  /** L'état relu après le geste, réussi ou non : la preuve. */
  etat: SortieProfil | null;
  /** `fait` : redémarré ; `plus_tard` : aucun agent en marche, il prendra le profil à son prochain démarrage. */
  relance: "fait" | "plus_tard" | "echec" | null;
  /** Ce qui n'a pas été posé ou relancé, dit tel quel. */
  manques: string[];
  sessionId: string | null;
};
