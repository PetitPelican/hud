// Les réglages par défaut des agents : « Par défaut », les rôles, les sous-agents et les agents réglés à part.
// Ce fichier n'est pas réexporté par `index.ts` (il en dépend) : importe-le directement.
import { z } from "zod";
import { Choice, ProfileClass, ProviderId } from "./index.ts";

export const ModeleChoisi = z.object({ service: ProviderId, id: z.string().min(1).max(120) });
export type ModeleChoisi = z.infer<typeof ModeleChoisi>;

/** L'identifiant d'un niveau d'effort chez le service (`low`, `high`…), tel que le catalogue le donne. */
export const EffortChoisi = z.string().regex(/^[\w.-]{1,40}$/);
/** `null` : « Maximum », la fenêtre du modèle. */
export const PlafondChoisi = z.number().int().min(50_000).max(2_000_000).nullable();
/** En minutes ; `null` : « Jamais ». */
export const InactiviteChoisie = z.number().int().min(5).max(240).nullable();

/** La case suit la ligne au-dessus : « Par défaut » pour un rôle ou les sous-agents, « Comme son rôle » ou « Comme la règle » pour un agent. */
export const Suit = z.literal("suit");
/** Sous-agents seulement : « Comme leur agent ». */
export const CommeAgent = z.literal("agent");

const modeleOuSuit = z.union([Suit, ModeleChoisi]);
const effortOuSuit = z.union([Suit, EffortChoisi]);
const sousModele = z.union([Suit, CommeAgent, ModeleChoisi]);
const sousEffort = z.union([Suit, CommeAgent, EffortChoisi]);

/** `modele` et `effort` à `null` : pas encore touchés, chaque service garde le sien (voir `enService`). */
export const LigneDefaut = z.object({
  modele: ModeleChoisi.nullable(),
  effort: EffortChoisi.nullable(),
  plafond: PlafondChoisi,
  autocompact: z.boolean(),
  inactivite: InactiviteChoisie,
});
export type LigneDefaut = z.infer<typeof LigneDefaut>;

export const LigneRole = z.object({
  modele: modeleOuSuit,
  effort: effortOuSuit,
  plafond: z.union([Suit, PlafondChoisi]),
  autocompact: z.union([Suit, z.boolean()]),
  inactivite: z.union([Suit, InactiviteChoisie]),
});
export type LigneRole = z.infer<typeof LigneRole>;

export const LigneSousAgents = z.object({ modele: sousModele, effort: sousEffort });
export type LigneSousAgents = z.infer<typeof LigneSousAgents>;

/** Ce qu'un agent a de réglé à part : une case absente suit. */
export const ReglageAgent = z.object({
  classe: ProfileClass.optional(),
  modele: ModeleChoisi.optional(),
  effort: EffortChoisi.optional(),
  plafond: PlafondChoisi.optional(),
  autocompact: z.boolean().optional(),
  inactivite: InactiviteChoisie.optional(),
  sousModele: z.union([CommeAgent, ModeleChoisi]).optional(),
  sousEffort: z.union([CommeAgent, EffortChoisi]).optional(),
});
export type ReglageAgent = z.infer<typeof ReglageAgent>;

export const Reglages = z.object({
  defaut: LigneDefaut,
  roles: z.object({ conseiller: LigneRole, executant: LigneRole, autre: LigneRole }),
  sousAgents: LigneSousAgents,
  /** Par clé de dossier (`cle` des agents). */
  agents: z.record(z.string(), ReglageAgent),
});
export type Reglages = z.infer<typeof Reglages>;

/** Une case absente ne change pas ; `"suit"` efface l'écart. */
export const PatchAgent = z.strictObject({
  classe: z.union([Suit, ProfileClass]).optional(),
  modele: modeleOuSuit.optional(),
  effort: effortOuSuit.optional(),
  plafond: z.union([Suit, PlafondChoisi]).optional(),
  autocompact: z.union([Suit, z.boolean()]).optional(),
  inactivite: z.union([Suit, InactiviteChoisie]).optional(),
  sousModele: sousModele.optional(),
  sousEffort: sousEffort.optional(),
});
export type PatchAgent = z.infer<typeof PatchAgent>;

/** Ce qu'une conversation avait choisi avant qu'un réglage lève ce choix, pour l'annuler. */
export const RetourConversation = z.strictObject({
  id: z.string(),
  provider: ProviderId,
  modele: z.strictObject({ valeur: z.string().nullable(), avant: z.string().nullable() }).optional(),
  effort: z.strictObject({ valeur: z.string().nullable(), avant: z.string().nullable() }).optional(),
});
export type RetourConversation = z.infer<typeof RetourConversation>;

export const ReglagesPatch = z.strictObject({
  defaut: z.strictObject(LigneDefaut.shape).partial().optional(),
  roles: z.strictObject({ conseiller: z.strictObject(LigneRole.shape).partial(), executant: z.strictObject(LigneRole.shape).partial(), autre: z.strictObject(LigneRole.shape).partial() }).partial().optional(),
  sousAgents: z.strictObject(LigneSousAgents.shape).partial().optional(),
  /** Clé : la `cle` de l'agent, ou son chemin. */
  agents: z.record(z.string(), PatchAgent).optional(),
  /** Porté par une annulation : les choix à remettre. Présent, même vide, le changement ne lève aucun choix. */
  conversations: z.array(RetourConversation).max(2000).optional(),
});
export type ReglagesPatch = z.infer<typeof ReglagesPatch>;

export const LotReglages = z.strictObject({
  /** Les `cle` (ou chemins) des agents choisis. */
  agents: z.array(z.string().min(1)).min(1).max(500),
  /** Une case absente : « Ne pas changer ». `"suit"` : « Comme leur rôle » (« Comme la règle » pour les sous-agents). */
  changements: z.strictObject({ modele: modeleOuSuit.optional(), effort: effortOuSuit.optional(), sousModele: sousModele.optional(), sousEffort: sousEffort.optional() }),
});
export type LotReglages = z.infer<typeof LotReglages>;

/** Qui décide la valeur qui s'applique. `service` : rien n'est réglé, le service garde la sienne. */
export const Origine = z.enum(["agent", "role", "defaut", "service"]);
export type Origine = z.infer<typeof Origine>;
/** Sous-agents : `regle` est la ligne « Sous-agents ». */
export const OrigineSous = z.enum(["agent", "regle", "defaut", "service"]);
export type OrigineSous = z.infer<typeof OrigineSous>;

export const ContexteConnu = z.object({
  sessionId: z.string(),
  utilises: z.number().int(),
  taille: z.number().int(),
  limite: z.number().int().optional(),
  mesureLe: z.number(),
});
export type ContexteConnu = z.infer<typeof ContexteConnu>;

export const AgentRegle = z.object({
  cle: z.string(),
  nom: z.string(),
  chemin: z.string(),
  classe: ProfileClass,
  classeDetectee: ProfileClass,
  modele: z.object({ valeur: ModeleChoisi.nullable(), origine: Origine }),
  effort: z.object({ valeur: EffortChoisi.nullable(), origine: Origine }),
  plafond: z.object({ valeur: PlafondChoisi, origine: Origine }),
  autocompact: z.object({ valeur: z.boolean(), origine: Origine }),
  inactivite: z.object({ valeur: InactiviteChoisie, origine: Origine }),
  sousModele: z.object({ valeur: z.union([CommeAgent, ModeleChoisi]).nullable(), origine: OrigineSous }),
  sousEffort: z.object({ valeur: z.union([CommeAgent, EffortChoisi]).nullable(), origine: OrigineSous }),
  /** Au moins une case de modèle, d'effort, de contexte ou de sous-agents réglée à part. */
  aPart: z.boolean(),
  /** Absent : pas encore mesuré. */
  contexte: ContexteConnu.optional(),
});
export type AgentRegle = z.infer<typeof AgentRegle>;

export const CatalogueService = z.object({
  modeles: z.array(Choice),
  /** Par modèle : ses niveaux d'effort. Clé absente : pas encore vus. Liste vide : « Fixé par le modèle ». */
  efforts: z.record(z.string(), z.array(Choice)),
  /** Faux : « Choisi par le service ». */
  sousAgents: z.object({ modele: z.boolean(), effort: z.boolean() }),
});
export type CatalogueService = z.infer<typeof CatalogueService>;

export const ReglagesEtat = z.object({
  reglages: Reglages,
  /** La dernière valeur vue en service, pour afficher « Par défaut » tant qu'il n'est pas touché. Absente : pas encore vue. */
  enService: z.partialRecord(ProviderId, z.object({ modele: Choice.optional(), effort: Choice.optional() })),
  catalogue: z.partialRecord(ProviderId, CatalogueService),
  agents: z.array(AgentRegle),
  /** Les conversations ouvertes qui gardent leur propre modèle ou effort, différent de ce qui s'appliquerait. */
  conversationsGardees: z.number().int(),
});
export type ReglagesEtat = z.infer<typeof ReglagesEtat>;

export const LotResultat = z.object({
  etat: ReglagesEtat,
  /** À renvoyer tel quel à `PUT /api/reglages` pour « Annuler ». */
  annulation: ReglagesPatch,
  /** Les conversations dont le choix à la main vient d'être levé. */
  levees: z.number().int(),
  /** Les cases qu'on n'a pas écrites (effort que le modèle de l'agent ne propose pas). */
  ignores: z.array(z.object({ cle: z.string(), champ: z.enum(["effort", "sousEffort"]), raison: z.string() })),
});
export type LotResultat = z.infer<typeof LotResultat>;

/** La réponse de `PUT /api/reglages` : l'état, et de quoi annuler quand un agent a changé de modèle ou d'effort. */
export const ChangementResultat = ReglagesEtat.extend({ levees: z.number().int().optional(), annulation: ReglagesPatch.optional() });
export type ChangementResultat = z.infer<typeof ChangementResultat>;

export const SuivreResultat = z.object({ etat: ReglagesEtat, suivies: z.number().int(), annulation: ReglagesPatch });
export type SuivreResultat = z.infer<typeof SuivreResultat>;

/** La reprise, une fois, des modèles de départ gardés sur l'appareil. */
export const RepriseDeparts = z.strictObject({ departs: z.array(z.strictObject({ provider: ProviderId, cwd: z.string().min(1), model: z.string().min(1).max(120) })).max(1000) });
export type RepriseDeparts = z.infer<typeof RepriseDeparts>;

export const RepriseResultat = z.object({
  etat: ReglagesEtat,
  repris: z.array(z.string()),
  ignores: z.array(z.object({ cwd: z.string(), provider: ProviderId, raison: z.string() })),
});
export type RepriseResultat = z.infer<typeof RepriseResultat>;
