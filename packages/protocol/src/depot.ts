// Le dépôt d'une session, tel que l'écran le montre : ligne sous la saisie et onglet Git.

export type FichierDepot = {
  /** Depuis la racine du dépôt. */
  path: string;
  /** L'ancien chemin d'un fichier renommé. */
  orig?: string;
  etat: "modifié" | "neuf" | "supprimé" | "renommé" | "conflit";
  /** Lignes ajoutées et retirées ; `null` : pas compté (binaire, trop de fichiers neufs). */
  plus: number | null;
  moins: number | null;
  /** Écrit par l'agent de cette session : coché d'office, sauf s'il a l'air de porter un secret. */
  agent: boolean;
  /** Son nom est celui d'un fichier de secrets : jamais coché d'office. */
  secret: boolean;
};

export type LigneCommit = {
  sha: string;
  parents: string[];
  par: string;
  /** En millisecondes. */
  quand: number;
  sujet: string;
  /** Les branches locales posées sur ce commit. */
  branches: string[];
  /** Là où en est le serveur. */
  nuage: boolean;
  /** Pas encore envoyé. */
  attente: boolean;
  /** Propre à la branche courante (ambre) ; le reste est en gris. */
  propre: boolean;
  /** Les branches du serveur posées sur ce commit (« origin/main »). */
  distantes?: string[];
  etiquettes?: string[];
  /** Sur le serveur, pas encore ici. */
  entrant?: boolean;
  /** Dans l'histoire de la branche courante. */
  ici?: boolean;
};

export type BrancheDepot = {
  nom: string;
  sha: string;
  /** Seulement sur le serveur : y aller crée la branche ici. */
  distante?: boolean;
  /** Ouverte dans une autre copie du dépôt : ni renommée ni supprimée d'ici. */
  ailleurs?: boolean;
};

/** Du travail mis de côté (« stash »). */
export type Remise = { sha: string; quand: number; texte: string };

export type Depot = {
  repo: boolean;
  nom: string;
  /** Le dossier du dépôt : les chemins des fichiers en partent. */
  racine?: string;
  /** `null` : aucune branche (tête détachée). */
  branche: string | null;
  principale: boolean;
  head: string | null;
  /** Une opération laissée en cours dans le dépôt. */
  enCours: "fusion" | "rebase" | "reprise de commit" | "annulation" | null;
  /** Le dépôt sait qui signe un commit. */
  identite: boolean;
  distant: { nom: string; hote: string; web: string | null; adresse: string } | null;
  /** Ce qui partirait en poussant maintenant. `base` : là où en est le serveur, `null` si la branche n'y est pas. */
  envoi: { base: string | null; total: number; commits: { sha: string; sujet: string }[] } | null;
  /** Commits du serveur absents d'ici (d'après la dernière lecture de ses références). */
  retard: number;
  fichiers: FichierDepot[];
  historique: LigneCommit[];
  /** Il reste des commits plus anciens que ceux rendus. */
  suite?: boolean;
  branches?: BrancheDepot[];
  remises?: Remise[];
  etiquettes?: string[];
  distants?: { nom: string; adresse: string }[];
};

/** Ce que le graphe montre : la branche courante et son serveur, ou toutes les branches ; et combien de commits. */
export type VueHistorique = { vue: "branche" | "toutes"; combien: number };

export type DepotEcran = Depot & {
  /** L'agent de cette session est au travail : commit, envoi et récupération attendent. */
  travail: boolean;
  /** Pourquoi la dernière lecture du serveur a échoué. */
  verification: string | null;
  copie: { base: string | null; dirty: number; ahead: number | null; remote: string | null; unpushed: number | null; fusion: string | null } | null;
};

export type CommitDetail = { sha: string; fichiers: { path: string; plus: number | null; moins: number | null }[]; diff: string };
