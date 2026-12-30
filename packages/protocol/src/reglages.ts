// Les réglages par défaut des agents. Ce qui dépend du moteur se règle au moteur (modèle, effort, sous-agents,
// autorisations), ce qui vaut partout au rôle ; puis viennent l'agent réglé à part et la conversation.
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

/** La case suit la ligne au-dessus : « Par défaut » pour un rôle, « Comme son rôle » ou « Celui du moteur » pour un agent. */
export const Suit = z.literal("suit");
/** Sous-agents seulement : « Comme leur agent ». */
export const CommeAgent = z.literal("agent");

const IdModele = z.string().min(1).max(120);
const modeleOuSuit = z.union([Suit, ModeleChoisi]);
const effortOuSuit = z.union([Suit, EffortChoisi]);
const sousModele = z.union([Suit, CommeAgent, ModeleChoisi]);
const sousEffort = z.union([Suit, CommeAgent, EffortChoisi]);

/** Un modèle par moteur ; un moteur absent suit la ligne au-dessus. */
export const ModelesParMoteur = z.partialRecord(ProviderId, IdModele);
export const SousModelesParMoteur = z.partialRecord(ProviderId, z.union([CommeAgent, IdModele]));

/** Une case à `null` : pas touchée, le moteur garde la sienne (voir `enService`). */
export const LigneMoteur = z.object({
  modele: IdModele.nullable(),
  effort: EffortChoisi.nullable(),
  sousModele: z.union([CommeAgent, IdModele]).nullable(),
  sousEffort: z.union([CommeAgent, EffortChoisi]).nullable(),
  /** Le mode d'une nouvelle session, tel que le moteur le nomme. */
  autorisations: z.string().regex(/^[\w.-]{1,40}$/).nullable(),
});
export type LigneMoteur = z.infer<typeof LigneMoteur>;

/** « Tous les rôles ». */
export const LigneTous = z.object({ plafond: PlafondChoisi, autocompact: z.boolean(), inactivite: InactiviteChoisie });
export type LigneTous = z.infer<typeof LigneTous>;

export const LigneRole = z.object({
  modeles: ModelesParMoteur,
  /** Vaut sur tous les moteurs ; un modèle qui n'a pas ce niveau prend le plus proche en dessous. */
  effort: effortOuSuit,
  plafond: z.union([Suit, PlafondChoisi]),
  autocompact: z.union([Suit, z.boolean()]),
  inactivite: z.union([Suit, InactiviteChoisie]),
});
export type LigneRole = z.infer<typeof LigneRole>;

/** Ce qu'un agent a de réglé à part : une case absente suit. */
export const ReglageAgent = z.object({
  classe: ProfileClass.optional(),
  modeles: ModelesParMoteur.optional(),
  effort: EffortChoisi.optional(),
  plafond: PlafondChoisi.optional(),
  autocompact: z.boolean().optional(),
  inactivite: InactiviteChoisie.optional(),
  sousModeles: SousModelesParMoteur.optional(),
  sousEffort: z.union([CommeAgent, EffortChoisi]).optional(),
});
export type ReglageAgent = z.infer<typeof ReglageAgent>;

export const Reglages = z.object({
  /** « Nouveaux agents sur … » ; `null` : le moteur de la saisie. */
  nouveaux: ProviderId.nullable(),
  moteurs: z.object({ claude: LigneMoteur, antigravity: LigneMoteur, opencode: LigneMoteur }),
  tous: LigneTous,
  roles: z.object({ conseiller: LigneRole, executant: LigneRole, autre: LigneRole }),
  /** Par clé de dossier (`cle` des agents). */
  agents: z.record(z.string(), ReglageAgent),
});
export type Reglages = z.infer<typeof Reglages>;

/** Une case absente ne change pas ; `"suit"` efface l'écart. */
export const PatchAgent = z.strictObject({
  classe: z.union([Suit, ProfileClass]).optional(),
  /** Moteur par moteur ; un moteur absent ne change pas. */
  modeles: z.partialRecord(ProviderId, z.union([Suit, IdModele])).optional(),
  effort: effortOuSuit.optional(),
  plafond: z.union([Suit, PlafondChoisi]).optional(),
  autocompact: z.union([Suit, z.boolean()]).optional(),
  inactivite: z.union([Suit, InactiviteChoisie]).optional(),
  sousModeles: z.partialRecord(ProviderId, z.union([Suit, CommeAgent, IdModele])).optional(),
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

const patchMoteur = z.strictObject(LigneMoteur.shape).partial();
/** Un modèle à `"suit"` : ce moteur reprend « Par défaut ». */
export const PatchRole = z.strictObject({ ...LigneRole.shape, modeles: z.partialRecord(ProviderId, z.union([Suit, IdModele])) }).partial();
export type PatchRole = z.infer<typeof PatchRole>;

export const ReglagesPatch = z.strictObject({
  nouveaux: ProviderId.nullable().optional(),
  moteurs: z.strictObject({ claude: patchMoteur, antigravity: patchMoteur, opencode: patchMoteur }).partial().optional(),
  tous: z.strictObject(LigneTous.shape).partial().optional(),
  roles: z.strictObject({ conseiller: PatchRole, executant: PatchRole, autre: PatchRole }).partial().optional(),
  /** Clé : la `cle` de l'agent, ou son chemin. */
  agents: z.record(z.string(), PatchAgent).optional(),
  /** Porté par une annulation : les choix à remettre. Présent, même vide, le changement ne lève aucun choix. */
  conversations: z.array(RetourConversation).max(2000).optional(),
});
export type ReglagesPatch = z.infer<typeof ReglagesPatch>;

export const LotReglages = z.strictObject({
  /** Les `cle` (ou chemins) des agents choisis. */
  agents: z.array(z.string().min(1)).min(1).max(500),
  /** Une case absente : « Ne pas changer ». `"suit"` : la case suit de nouveau, sur le moteur de chacun. */
  /** Le moteur où ils passent en même temps : « suit » et « Comme l'agent » valent pour lui, sinon pour celui de chacun. */
  moteur: ProviderId.optional(),
  changements: z.strictObject({ modele: modeleOuSuit.optional(), effort: effortOuSuit.optional(), sousModele: sousModele.optional(), sousEffort: sousEffort.optional() }),
});
export type LotReglages = z.infer<typeof LotReglages>;

/** Qui décide la valeur qui s'applique. `tous` : « Tous les rôles ». `service` : rien n'est réglé, le moteur garde la sienne. */
export const Origine = z.enum(["agent", "role", "moteur", "tous", "service"]);
export type Origine = z.infer<typeof Origine>;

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
  /** Son moteur : celui de sa conversation la plus récente, sinon celui des nouveaux agents. Ses cases valent pour lui. */
  service: ProviderId,
  modele: z.object({ valeur: ModeleChoisi.nullable(), origine: Origine }),
  /** `applique` : le niveau qui s'applique vraiment, quand le modèle n'a pas celui demandé (`null` : aucun). */
  effort: z.object({ valeur: EffortChoisi.nullable(), origine: Origine, applique: EffortChoisi.nullable().optional() }),
  plafond: z.object({ valeur: PlafondChoisi, origine: Origine }),
  autocompact: z.object({ valeur: z.boolean(), origine: Origine }),
  inactivite: z.object({ valeur: InactiviteChoisie, origine: Origine }),
  sousModele: z.object({ valeur: z.union([CommeAgent, ModeleChoisi]).nullable(), origine: Origine }),
  sousEffort: z.object({ valeur: z.union([CommeAgent, EffortChoisi]).nullable(), origine: Origine }),
  /** Au moins une case de modèle, d'effort, de contexte ou de sous-agents réglée à part. */
  aPart: z.boolean(),
  /** Un réglage que son moteur ne lit qu'au démarrage a changé depuis : l'ancien tourne encore. */
  attendRedemarrage: z.boolean(),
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
  /** Les autorisations de départ que HUD sait poser. Vide : « Réglées par le moteur ». */
  autorisations: z.array(z.string()),
});
export type CatalogueService = z.infer<typeof CatalogueService>;

export const ReglagesEtat = z.object({
  reglages: Reglages,
  /** Ce qui s'applique tant qu'une case du moteur n'est pas touchée. Absente : pas encore vue ; `autorisations` absente : le moteur suit ses propres réglages. */
  enService: z.partialRecord(ProviderId, z.object({ modele: Choice.optional(), effort: Choice.optional(), autorisations: z.string().optional() })),
  catalogue: z.partialRecord(ProviderId, CatalogueService),
  agents: z.array(AgentRegle),
  /** Les conversations ouvertes qui gardent leur propre modèle ou effort, différent de ce qui s'appliquerait. */
  conversationsGardees: z.number().int(),
});
export type ReglagesEtat = z.infer<typeof ReglagesEtat>;

export const LotResultat = z.object({
  etat: ReglagesEtat,
  /** À renvoyer tel quel à `PUT /api/reglages/moteurs` pour « Annuler ». */
  annulation: ReglagesPatch,
  /** Les conversations dont le choix à la main vient d'être levé. */
  levees: z.number().int(),
  /** Les cases qu'on n'a pas écrites (effort que le modèle de l'agent ne propose pas). */
  ignores: z.array(z.object({ cle: z.string(), champ: z.enum(["effort", "sousEffort"]), raison: z.string() })),
});
export type LotResultat = z.infer<typeof LotResultat>;

/** La réponse de `PUT /api/reglages/moteurs` : l'état, et de quoi annuler quand un agent a changé de modèle ou d'effort. */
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

const LigneRoleV1 = LigneRole.omit({ modeles: true }).extend({ modele: modeleOuSuit });
/** Les réglages d'avant le 30/12/2026 : un seul modèle « Par défaut », avec son service. Lus une fois, jamais réécrits. */
export const ReglagesV1 = z.object({
  defaut: z.object({ modele: ModeleChoisi.nullable(), effort: EffortChoisi.nullable(), ...LigneTous.shape }),
  roles: z.object({ conseiller: LigneRoleV1, executant: LigneRoleV1, autre: LigneRoleV1 }),
  sousAgents: z.object({ modele: sousModele, effort: sousEffort }),
  agents: z.record(z.string(), ReglageAgent.omit({ modeles: true, sousModeles: true }).extend({ modele: ModeleChoisi.optional(), sousModele: z.union([CommeAgent, ModeleChoisi]).optional() })),
});
export type ReglagesV1 = z.infer<typeof ReglagesV1>;
