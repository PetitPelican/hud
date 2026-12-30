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
};
