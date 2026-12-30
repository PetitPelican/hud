// La conversation d'aide : ce que le service rend à l'écran. Des types seuls, lus des deux côtés.

/** L'agent que l'aide propose ; `profil` est vide pour une équipe. */
export type Proposition = {
  forme: "seul" | "equipe";
  nom: string;
  profil: string;
  objectif: string;
  premier_message: string;
};

/** Pourquoi l'aide ne répond pas : l'écran dit la phrase et le geste qui vont avec. */
export type AidePanne = "compte" | "absent" | "epuise" | "panne";

export type AideReponse =
  | {
      ok: true;
      /** La réponse sans son bloc de proposition ni sa ligne « Guide : ». */
      texte: string;
      proposition: Proposition | null;
      /** La page du guide citée, par son numéro (« 05 »). */
      guide: string | null;
      /** L'élément de l'écran à éclairer, pris dans la liste fermée ; `null` : rien à montrer. */
      montrer: string | null;
    }
  | { ok: false; code: AidePanne; message: string };

/** Ce que l'écran dit de lui avec une question : l'écran ouvert, et la demande d'autorisation affichée (une donnée). */
export type AideContexte = { ecran?: string; demande?: string };

/** Un message déjà échangé, redit à l'agent quand sa session n'existe plus. */
export type AideEchange = { de: "moi" | "aide"; texte: string };

/** Ce que le harnais demande au poste. « muet » : un Python est là mais ne répond pas. */
export type Prerequis = {
  python: { etat: "ok" | "absent" | "ancien" | "muet"; version: string | null };
  git: "ok" | "absent";
  /** Le paquet harnais ; absent de la réponse d'un poste dont HUD est plus ancien. */
  harnais?: EtatPaquet;
};

/** Le paquet harnais sur le poste. « ancien » : là, mais trop vieux pour HUD ; `raison` et `detail` accompagnent « echec ». */
export type EtatPaquet = {
  etat: "absent" | "ancien" | "en_cours" | "installe" | "echec";
  version: string | null;
  raison: string | null;
  detail: string | null;
};

/** Ce que l'écran demande au service sur le CTO, le premier agent. */
export type EtatCto = {
  /** La conversation du CTO ; `null` : jamais créé, ou supprimée. */
  sessionId: string | null;
  /** `POST /api/cto` le créerait. */
  creable: boolean;
  /** Pourquoi il ne se crée pas, en clair ; `null` s'il est créable. */
  raison: string | null;
  /** Un agent existe, sans compter le CTO : ce que le premier lancement regarde. */
  agentExiste: boolean;
  /** Le harnais n'est pas posé chez lui : il reste en Manuel. Faux tant qu'il n'existe pas. */
  gardesManquantes: boolean;
  /** « pose » : déclaré et inscrit dans son dossier, pas encore vu chargé ; « en_place » : son agent l'a chargé. */
  harnais: "absent" | "pose" | "en_place";
  /** La pose lancée par HUD ; `raison` accompagne « echec ». */
  pose: { etat: "repos" | "en_cours" | "echec"; raison: string | null };
};
