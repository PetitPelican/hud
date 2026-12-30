// L'envoi de la sauvegarde, du premier écran à la fin du jeton. Il tourne dans son propre processus, dans sa
// propre fenêtre : le service l'ouvre sans rien lui dire, et tout est relu ici. Une demande forgée n'obtient donc
// qu'une fenêtre, où rien ne part sans que l'humain tape un code sur GitHub.
//
// Ce module ne connaît ni la fenêtre réelle, ni le réseau, ni le paquet : il s'essaie avec des faux.
import { type App, adresseGit, type Client, lireClient, PAGE_MES_APPS, pageDepot, type Code, type Depot, type Github, type Jetons, PAGE_AUTORISATIONS, PAGE_CODE, pageReglagesApp } from "./github.ts";
import { raisonDite } from "../../../../packages/protocol/src/index.ts";
import { type Agent, type Contenu, distantInattendu, horsChoix } from "./depot-local.ts";

export type Bouton = { id: string; texte: string; principal?: boolean };
export type Ecran = {
  titre: string;
  texte?: string[];
  /** Les gestes à faire sur GitHub, dans l'ordre. */
  etapes?: string[];
  /** Des lignes « libellé : valeur » : le dépôt, le compte, le nombre de fichiers, l'empreinte. */
  faits?: [string, string][];
  code?: string;
  /** Ce que l'humain colle : le nom du champ, et à quoi ressemble la réponse. */
  champ?: { nom: string; exemple: string };
  /** Une mise en garde, toujours visible. */
  garde?: string;
  /** La liste de ce qui part, repliée. */
  fichiers?: string[];
  boutons?: Bouton[];
  ton?: "neutre" | "ok" | "attention" | "mauvais";
  /** Un travail en cours : les points qui relient HUD à GitHub s'allument. */
  occupe?: boolean;
};

export type Fenetre = {
  montrer: (e: Ecran) => void;
  /**
   * Le prochain bouton cliqué sur l'écran montré. Rejette quand la fenêtre est fermée, ou quand `arret` est levé.
   * Un clic que personne n'attend est perdu : il ne vaut jamais accord pour l'écran suivant.
   */
  clic: (arret?: AbortSignal) => Promise<string>;
  /** Ce que portait le champ de l'écran au dernier clic. */
  saisie: () => string;
  /** Levé quand l'humain ferme la fenêtre. */
  signal: AbortSignal;
  /** Laisse la fenêtre ouverte jusqu'à ce que l'humain la ferme. */
  finir: () => Promise<void>;
};

/** Ce qui est gardé entre deux envois : quelle app, quel dépôt. Aucun secret. */
export type Reglage = { app: App | null; depot: Depot | null };

/** Le compte rendu du dernier geste, lu par l'écran. `revoque` : `null` tant que le jeton vit, `false` s'il n'est pas confirmé éteint. */
export type Trace = {
  quand: string;
  etat: "en-cours" | "ok" | "rien" | "en_retard" | "refuse" | "erreur" | "abandonne";
  raison: string | null;
  depot: string | null;
  jeton: boolean;
  revoque: boolean | null;
};

/** `pousse` faux : le paquet affirme s'être arrêté AVANT de pousser. Vrai ou absent, quelque chose a pu partir. */
export type ResultatPaquet = { etat: "ok" | "rien" | "a_voir" | "en_retard" | "refuse" | "erreur"; raison: string | null; pousse?: boolean };

export type Deps = {
  fenetre: Fenetre;
  github: Github;
  ouvrir: (url: string) => void;
  lireReglage: () => Reglage;
  ecrireReglage: (r: Reglage) => void;
  tracer: (t: Omit<Trace, "quand">) => void;
  /** Pourquoi le paquet de ce poste ne peut pas faire cet envoi, ou `null`. */
  paquetRefuse: () => string | null;
  lireContenu: () => Promise<Contenu | null>;
  /** Les agents que l'humain a cochés. */
  lireChoix: () => string[];
  dernierEnvoye: () => { commit: string; url: string } | null;
  /** Nos poussées vers ce dépôt dont la réponse a pu se perdre. */
  lireTentes: (url: string) => string[];
  /** Note le commit AVANT de le pousser. */
  noterTente: (url: string, commit: string) => void;
  /** Le paquet attend que GitHub soit relu avant de préparer. */
  sansReponse: () => boolean;
  /** Prépare en sachant où en est GitHub ; rend l'erreur, ou `null`. */
  preparer: (tete: string | null) => Promise<string | null>;
  /** Règle le dépôt local, ouvre le canal, lance le paquet, referme tout. */
  pousser: (url: string, arbre: string, jeton: string) => Promise<ResultatPaquet>;
  dormir?: (ms: number, s?: AbortSignal) => Promise<void>;
};

export const GARDE_CODE = "Un code vu dans une conversation, un terminal ou un message est un piège : ne le tape pas.";
const ANNULER: Bouton = { id: "annuler", texte: "Annuler" };
const FERMER: Bouton = { id: "fermer", texte: "Fermer", principal: true };

/** L'humain a fermé la fenêtre ou annulé. */
class Abandon extends Error {}
/** On s'arrête, et l'humain lit pourquoi. `page` : où aller voir. */
class Arret extends Error {
  readonly page: string | null;
  constructor(message: string, page: string | null = null) {
    super(message);
    this.page = page;
  }
}

const nombre = (n: number, mot: string) => `${n} ${mot}${n > 1 ? "s" : ""}`;
export const courte = (arbre: string) => arbre.slice(0, 12);

/** Tous les agents, sans rien déplier ; deux du même nom se distinguent par leur dossier. */
export const nommer = (agents: Agent[]): string => agents.map((a) => (a.cle && agents.some((b) => b !== a && b.nom === a.nom) ? `${a.nom} (${a.cle})` : a.nom)).join(", ");

const contient = (c: Contenu, mot: string): [string, string][] => [
  ["Agents", nommer(c.agents)],
  [mot, nombre(c.fichiers.length, "fichier")],
  ["Empreinte", courte(c.arbre)],
];

export async function parcours(d: Deps): Promise<void> {
  const { fenetre: f, github: gh } = d;
  const choix = async (e: Ecran): Promise<string> => {
    f.montrer(e);
    const id = await f.clic().catch(() => {
      throw new Abandon();
    });
    if (id === "annuler" || id === "fermer") throw new Abandon();
    return id;
  };
  /** Un écran qui envoie faire un geste sur GitHub : une fois la page ouverte, « C'est fait » devient le bouton principal. */
  const faireAilleurs = async (e: Ecran, url: string) => {
    let ouverte = false;
    for (;;) {
      const ouvrir = { id: "ouvrir", texte: ouverte ? "Rouvrir GitHub" : "Ouvrir GitHub", principal: !ouverte };
      const fait = { id: "fait", texte: "C'est fait", principal: ouverte };
      if ((await choix({ ...e, boutons: ouverte ? [fait, ouvrir, ANNULER] : [ouvrir, fait, ANNULER] })) !== "ouvrir") return;
      d.ouvrir(url);
      ouverte = true;
    }
  };
  /** Rien ne part qui ne soit coché : un agent retiré du choix a pu rester dans une préparation plus ancienne. */
  const verifier = (c: Contenu) => {
    const intrus = horsChoix(c.agents, d.lireChoix());
    if (intrus.length) throw new Arret(`${intrus.length > 1 ? "Des agents partiraient sans être cochés" : "Un agent partirait sans être coché"} : ${intrus.join(", ")}. Dans HUD, clique de nouveau « Envoyer la sauvegarde ».`);
  };

  let jetons: Jetons | null = null;
  let app: App | null = null;
  /** L'app qui a donné le jeton : connue avant `app` quand l'humain reprend la sienne. */
  let client: Client | null = null;
  let depot: Depot | null = null;
  let contenu: Contenu | null = null;
  let fin: { etat: Trace["etat"]; raison: string | null } = { etat: "abandonne", raison: null };
  let page: string | null = null;
  let parti = false;
  /** Rien n'a pu arriver chez GitHub : on s'est arrêté avant la poussée. */
  let sur = true;

  /** L'app que l'humain avait déjà : GitHub dit laquelle c'est une fois le code tapé, et seule la sienne est gardée. */
  const reprendre = async (c: Client, acces: string): Promise<App> => {
    for (;;) {
      f.montrer({ titre: "Vérification de ton app", occupe: true });
      const r = await gh.identifier(c.client_id, acces);
      if (r.ok) {
        d.ecrireReglage({ app: r.app, depot: null });
        return r.app;
      }
      if (!r.installer) throw new Arret(r.raison, r.ouvrir);
      await faireAilleurs({ titre: "Installe ton app", texte: [r.raison], etapes: ["Ouvre ton app avec « Edit », puis « Install App ».", "Coche « Only select repositories » et choisis le dépôt privé de la sauvegarde.", "Clique « Install »."] }, PAGE_MES_APPS);
    }
  };

  try {
    const vieux = d.paquetRefuse();
    if (vieux) throw new Arret(vieux);
    // Le dernier envoi est resté sans réponse : ce qui part ne se prépare qu'après avoir relu GitHub, donc après le code.
    const relire = d.sansReponse();
    contenu = relire ? null : await d.lireContenu();
    const reglage = d.lireReglage();
    // Pas encore relié : une préparation d'avant, qui ne suit plus le choix, n'empêche pas de se connecter.
    if (!reglage.app && contenu && horsChoix(contenu.agents, d.lireChoix()).length) contenu = null;
    if (!relire && (!contenu || contenu.fichiers.length === 0 || d.lireChoix().length === 0)) {
      // Relier d'abord, choisir ensuite : sans rien à envoyer, aucun code à taper, aucun accès ouvert.
      if (reglage.app) throw new Arret("Rien n'est préparé. Dans HUD, choisis les agents à sauvegarder, puis « Envoyer la sauvegarde ».");
      const r = await relier(d, choix, null);
      let revoque: boolean | null = null;
      if ("id" in r) {
        app = r;
        while ((await gh.demanderCode(app, f.signal)) === "inactif") await cocher(app, faireAilleurs);
      } else {
        // Une app déjà créée ne se reconnaît qu'avec un code : l'accès sert à cela, puis il est retiré.
        client = r;
        jetons = await obtenir(d, choix, faireAilleurs, r, () => []);
        d.tracer({ etat: "en-cours", raison: null, depot: null, jeton: true, revoque: null });
        app = await reprendre(r, jetons.acces);
        f.montrer({ titre: "Fermeture de l'accès", texte: ["HUD retire l'accès qu'il vient d'utiliser."], occupe: true });
        revoque = await gh.revoquer(r, jetons, d.dormir);
        jetons = null;
        // Rien n'a été envoyé, et rien n'a raté : la trace ne garde que la fin de l'accès.
        d.tracer({ etat: "abandonne", raison: null, depot: null, jeton: true, revoque });
      }
      const relie: Ecran = { titre: "HUD est relié à GitHub", texte: ["Dans HUD, choisis les agents à sauvegarder, puis « Envoyer la sauvegarde »."], faits: [["App", app.slug], ["Compte", app.owner]], ton: "ok" };
      if (revoque !== false) {
        f.montrer({ ...relie, boutons: [FERMER] });
        return await f.finir();
      }
      f.montrer({ ...relie, ...accesOuvert(app.slug) });
      // Fermer n'est pas abandonner : la trace garde que l'accès n'est pas confirmé éteint.
      while ((await f.clic().catch(() => "fermer")) === "ouvrir") d.ouvrir(PAGE_AUTORISATIONS);
      return;
    }
    if (contenu) verifier(contenu);
    app = reglage.app;
    depot = reglage.depot;
    const ou = (): [string, string][] => [["Dépôt", depot?.full_name ?? "à choisir sur GitHub"], ...(app ? ([["Compte", app.owner]] as [string, string][]) : [])];
    const faits = (): [string, string][] => [...ou(), ...(contenu ? contient(contenu, "Ce qui part") : [])];
    // Sous le code, la place manque : les agents ont été nommés à l'écran d'avant.
    const courts = () => faits().filter(([l]) => l !== "Agents");

    if (!app) {
      const r = await relier(d, choix, contenu);
      if ("id" in r) app = r;
      client = r;
    } else {
      client = app;
      await choix({
        titre: "Envoie la sauvegarde",
        texte: ["GitHub va te demander un code. Il ne sert qu'à cet envoi.", ...(contenu ? [] : ["HUD regarde d'abord où en est ton dépôt, puis te montre ce qui part."])],
        faits: faits(),
        ...(contenu ? { fichiers: contenu.fichiers } : {}),
        boutons: [{ id: "code", texte: "Obtenir le code", principal: true }, ANNULER],
      });
    }

    jetons = await obtenir(d, choix, faireAilleurs, client, courts);
    d.tracer({ etat: "en-cours", raison: null, depot: depot?.full_name ?? null, jeton: true, revoque: null });
    app ??= await reprendre(client, jetons.acces);

    f.montrer({ titre: "Vérification du dépôt", faits: faits(), occupe: true });
    let p = await gh.portee(app, jetons.acces);
    while (!p.ok) {
      if (!p.ouvrir) throw new Arret(p.raison);
      if (p.droits)
        await faireAilleurs({ titre: "Règle le droit de ton app", texte: [p.raison], etapes: ["Dans « Repository permissions », mets « Contents » sur « Read and write », tout le reste sur « No access ».", "Clique « Save changes ».", "Si GitHub le demande, accepte ce droit sur la page de l'installation."] }, p.ouvrir);
      else await faireAilleurs({ titre: "Choisis un seul dépôt privé", texte: [p.raison], etapes: ["Coche « Only select repositories ».", "Choisis le dépôt de la sauvegarde, puis enregistre."] }, p.ouvrir);
      f.montrer({ titre: "Vérification du dépôt", occupe: true });
      p = await gh.portee(app, jetons.acces);
    }
    // Un dépôt jamais vu, ou un autre que la dernière fois : l'humain le lit avant que quoi que ce soit parte.
    const avant = depot;
    depot = p.depot;
    const url = adresseGit(depot);
    const tete = await gh.teteDistante(depot, jetons.acces);
    const inattendu = distantInattendu(tete, d.dernierEnvoye(), url, d.lireTentes(url));
    if (inattendu) throw new Arret(inattendu, pageDepot(depot));
    if (!contenu) {
      f.montrer({ titre: "Préparation de la sauvegarde", faits: ou(), occupe: true });
      const erreur = await d.preparer(tete);
      if (erreur) throw new Arret(erreur);
      contenu = await d.lireContenu();
      if (!contenu) throw new Arret("Rien n'est préparé. Dans HUD, choisis les agents à sauvegarder, puis « Envoyer la sauvegarde ».");
      verifier(contenu);
    }
    if (relire || avant?.id !== depot.id) {
      const change = avant && avant.id !== depot.id;
      await choix({
        titre: change ? "Le dépôt a changé" : avant ? "Voici ce qui part" : "C'est bien ce dépôt ?",
        texte: [...(change ? [`La dernière fois, la sauvegarde partait dans ${avant.full_name}.`] : []), "Ce qui est envoyé reste dans l'historique du dépôt."],
        faits: faits(),
        fichiers: contenu.fichiers,
        boutons: [{ id: "envoyer", texte: "Envoyer", principal: true }, ANNULER],
        ton: change ? "attention" : "neutre",
      });
    }

    // Relu juste avant de partir : ce qui a été montré est ce qui part, ou rien ne part.
    const encore = await d.lireContenu();
    if (encore?.arbre !== contenu.arbre || encore.commit !== contenu.commit) throw new Arret("La sauvegarde a changé pendant l'envoi. Recommence pour voir ce qui part.");
    verifier(encore);
    if (f.signal.aborted) throw new Abandon();
    d.ecrireReglage({ app, depot });
    f.montrer({ titre: "Envoi en cours", faits: faits(), occupe: true });
    d.noterTente(url, contenu.commit);
    parti = true;
    sur = false;
    const r = await d.pousser(url, contenu.arbre, jetons.acces);
    sur = r.pousse === false;
    fin = r.etat === "a_voir" ? { etat: "erreur", raison: r.raison } : { etat: r.etat, raison: r.raison };
  } catch (e) {
    fin = !parti && (e instanceof Abandon || f.signal.aborted) ? { etat: "abandonne", raison: null } : { etat: e instanceof Arret ? "refuse" : "erreur", raison: (e as Error).message };
    if (e instanceof Arret) page = e.page;
  }

  // Une réponse perdue n'est pas un envoi perdu : tant que l'accès vit, GitHub dit lui-même s'il a reçu ce commit.
  if (parti && jetons && depot && contenu && fin.etat !== "ok" && fin.etat !== "rien") {
    f.montrer({ titre: "Vérification de l'arrivée", texte: ["HUD regarde si la sauvegarde est bien dans ton dépôt."], occupe: true });
    const tete = await gh.teteDistante(depot, jetons.acces).catch(() => undefined);
    if (tete === contenu.commit) fin = { etat: "ok", raison: null };
    // Une connexion coupée passe pour un refus alors que GitHub a pu tout recevoir (rejoué par un agent le 29/12) :
    // sans relecture, seul un arrêt d'avant la poussée est sûr ; le reste est un doute, et le doute se dit.
    else if (tete === undefined && !sur) fin = { etat: "en_retard", raison: SANS_CONFIRMATION };
    // GitHub vient de répondre, et ce commit n'y est pas : le doute du paquet est levé.
    else if (tete !== undefined && fin.raison) fin.raison = fin.raison.replace(" : arrivé ou non, à relire", "");
  }

  // Le jeton meurt dans tous les cas : envoyé, refusé, abandonné ou en erreur.
  let revoque: boolean | null = null;
  if (jetons && client) {
    f.montrer({ titre: "Fermeture de l'accès", texte: ["HUD retire l'accès qu'il vient d'utiliser."], occupe: true });
    revoque = await gh.revoquer(client, jetons, d.dormir);
  }
  d.tracer({ ...fin, depot: depot?.full_name ?? null, jeton: jetons !== null, revoque });
  if (f.signal.aborted) return;
  if (fin.etat === "abandonne" && revoque !== false) return; // annulé : rien à lire, la fenêtre se ferme
  const e = ecranFinal(fin, depot);
  const montre: Ecran = {
    ...e,
    faits: fin.etat === "ok" && contenu ? contient(contenu, "Ce qui est parti") : [...(depot ? ([["Dépôt", depot.full_name]] as [string, string][]) : []), ...(app ? ([["Compte", app.owner]] as [string, string][]) : [])],
    ...(revoque === false
      ? { garde: accesOuvert(app?.slug).garde, ton: "attention" as const }
      : { texte: [...(e.texte ?? []), ...(revoque ? ["L'accès est retiré. GitHub peut t'écrire pour le dire."] : [])] }),
  };
  const aller = revoque === false ? PAGE_AUTORISATIONS : page;
  if (!aller) {
    f.montrer({ ...montre, boutons: [FERMER] });
    return await f.finir();
  }
  for (;;) {
    f.montrer({ ...montre, boutons: revoque === false ? accesOuvert().boutons : [FERMER, { id: "ouvrir", texte: depot ? "Voir le dépôt" : "Ouvrir GitHub" }] });
    if ((await f.clic().catch(() => "fermer")) !== "ouvrir") return;
    d.ouvrir(aller);
  }
}

/** GitHub n'a pas confirmé la fin de l'accès : à l'humain de le retirer. */
const accesOuvert = (slug?: string): { garde: string; ton: "attention"; boutons: Bouton[] } => ({
  garde: `GitHub n'a pas confirmé la fin de l'accès. Retire ${slug ? `« ${slug} »` : "l'app"} à la main.`,
  ton: "attention",
  boutons: [{ id: "ouvrir", texte: "Retirer l'accès", principal: true }, { id: "fermer", texte: "Fermer" }],
});

const SANS_CONFIRMATION = "On ne sait pas encore si la sauvegarde est arrivée. Le prochain envoi le vérifie d'abord";

export function ecranFinal(fin: { etat: Trace["etat"]; raison: string | null }, depot: Depot | null): Ecran {
  // Que la sauvegarde reste sur le poste se dit une fois, à la phrase d'après.
  const dite = raisonDite(fin.raison ?? "").replace(/ : la sauvegarde reste sur le poste(?=\.?$)/, "");
  const raison = dite ? [dite.charAt(0).toUpperCase() + dite.slice(1).replace(/\.?$/, ".")] : [];
  switch (fin.etat) {
    case "ok":
      return { titre: "C'est envoyé", texte: [`La sauvegarde est dans ${depot!.full_name}.`], ton: "ok" };
    case "rien":
      return { titre: "Déjà à jour", texte: [`${depot?.full_name ?? "Le dépôt"} avait déjà ce contenu.`], ton: "ok" };
    case "en_retard":
      return { titre: fin.raison === SANS_CONFIRMATION ? "GitHub n'a pas répondu" : "Pas envoyé, GitHub ne répond pas", texte: [...raison, "Rien n'est perdu : la sauvegarde reste sur ce poste."], ton: "attention" };
    case "abandonne":
      return { titre: "Envoi abandonné", texte: ["Rien n'est parti."], ton: "attention" };
    default:
      return { titre: "Rien n'est parti", texte: raison, ton: "mauvais" };
  }
}

/** L'app faite à la main : HUD ne peut pas la deviner, l'humain colle son identifiant public. `null` : il préfère en créer une. */
async function existante(d: Deps, choix: (e: Ecran) => Promise<string>): Promise<Client | null> {
  let erreur = false;
  for (;;) {
    const id = await choix({
      titre: "Reprends ton app",
      etapes: ["Sur GitHub, ouvre ton app avec « Edit ».", "Coche « Enable Device Flow », puis « Save changes ».", "Copie « Client ID » et colle-le ici."],
      champ: { nom: "Client ID", exemple: "Iv23…" },
      ...(erreur ? { garde: "Ce n'est pas le Client ID d'une GitHub App : il commence par « Iv ». Ne colle jamais un secret ni une clé.", ton: "attention" as const } : {}),
      boutons: [{ id: "reprendre", texte: "Continuer", principal: true }, { id: "ouvrir", texte: "Ouvrir GitHub" }, { id: "retour", texte: "Retour" }],
    });
    if (id === "retour") return null;
    if (id === "ouvrir") {
      d.ouvrir(PAGE_MES_APPS);
      continue;
    }
    const client_id = lireClient(d.fenetre.saisie());
    if (client_id) return { client_id };
    erreur = true;
  }
}

/** La première fois : une app créée par l'humain sur une page déjà remplie, ou celle qu'il a déjà. */
async function relier(d: Deps, choix: (e: Ecran) => Promise<string>, contenu: Contenu | null): Promise<App | Client> {
  for (;;) {
    const r = await creerOuReprendre(d, choix, contenu);
    if (r) return r;
  }
}

async function creerOuReprendre(d: Deps, choix: (e: Ecran) => Promise<string>, contenu: Contenu | null): Promise<App | Client | null> {
  const DEJA: Bouton = { id: "existante", texte: "J'ai déjà une app" };
  const geste = await choix({
    titre: "Relie HUD à GitHub",
    texte: ["À faire une seule fois, avec ton compte personnel."],
    etapes: ["Ouvre GitHub : la page est déjà remplie.", "Clique « Create GitHub App »."],
    ...(contenu ? { faits: contient(contenu, "Ce qui partira"), fichiers: contenu.fichiers } : {}),
    boutons: [{ id: "creer", texte: "Ouvrir GitHub", principal: true }, DEJA, ...(contenu ? [] : [ANNULER])], // avec la liste des fichiers, la place manque : la croix annule
  });
  if (geste === "existante") return existante(d, choix);
  d.fenetre.montrer({
    titre: "Relie HUD à GitHub",
    texte: ["HUD continue tout seul dès que c'est fait.", "GitHub dit que le nom est déjà pris ? Rouvre GitHub, HUD en propose un autre."],
    etapes: ["Sur GitHub, clique « Create GitHub App »."],
    boutons: [{ id: "ouvrir", texte: "Rouvrir GitHub" }, DEJA, ANNULER],
  });
  let bascule = false;
  const arret = new AbortController();
  let page: string | null = null;
  const ouvrir = (url: string) => d.ouvrir((page = url));
  const app = await avecAnnulation(d, arret, d.github.creerApp(ouvrir, AbortSignal.any([d.fenetre.signal, arret.signal])), (id) => {
    if (id === "ouvrir" && page) d.ouvrir(page);
    if (id === "existante") {
      bascule = true;
      arret.abort();
    }
  }).catch((e: Error) => {
    if (bascule && !d.fenetre.signal.aborted) return null;
    throw e;
  });
  if (!app) return existante(d, choix);
  d.ecrireReglage({ app, depot: null });
  return app;
}

/** Attend un travail tout en laissant « Annuler » agir ; les autres boutons sont confiés à `autre`. */
async function avecAnnulation<T>(d: Deps, arret: AbortController, travail: Promise<T>, autre: (id: string) => void = () => {}): Promise<T> {
  const fini = new AbortController();
  void (async () => {
    while (!fini.signal.aborted) {
      const id = await d.fenetre.clic(fini.signal).catch(() => "annuler");
      if (fini.signal.aborted) return;
      if (id === "annuler") return arret.abort();
      autre(id);
      if (arret.signal.aborted) return;
    }
  })();
  try {
    return await travail;
  } catch (e) {
    throw arret.signal.aborted || d.fenetre.signal.aborted ? new Abandon() : e;
  } finally {
    fini.abort();
  }
}

/** GitHub ne laisse pas une page préremplie cocher cette case : c'est à l'humain. */
const cocher = (app: App | Client, faireAilleurs: (e: Ecran, url: string) => Promise<void>) =>
  faireAilleurs(
    {
      titre: "Coche une case sur GitHub",
      texte: ["À faire une seule fois."],
      etapes: [...("id" in app ? [] : ["Ouvre ton app avec « Edit »."]), "Coche « Enable Device Flow ».", "Clique « Save changes », en bas de la page."],
      ...("id" in app ? { faits: [["App", app.slug], ["Compte", app.owner]] as [string, string][] } : {}),
    },
    "id" in app ? pageReglagesApp(app) : PAGE_MES_APPS,
  );

async function obtenir(d: Deps, choix: (e: Ecran) => Promise<string>, faireAilleurs: (e: Ecran, url: string) => Promise<void>, app: App | Client, faits: () => [string, string][]): Promise<Jetons> {
  for (;;) {
    d.fenetre.montrer({ titre: "Demande du code", faits: faits(), occupe: true });
    const c: Code | "inactif" = await d.github.demanderCode(app, d.fenetre.signal);
    if (c === "inactif") {
      await cocher(app, faireAilleurs);
      continue;
    }
    d.fenetre.montrer({
      titre: "Tape ce code sur GitHub",
      texte: [`Page : ${PAGE_CODE.replace("https://", "")}`],
      code: c.code,
      garde: GARDE_CODE,
      faits: faits(),
      boutons: [{ id: "ouvrir", texte: "Ouvrir GitHub", principal: true }, ANNULER],
    });
    const arret = new AbortController();
    const j = await avecAnnulation(d, arret, d.github.attendreJetons(app, c, AbortSignal.any([d.fenetre.signal, arret.signal]), d.dormir), (id) => {
      if (id === "ouvrir") d.ouvrir(PAGE_CODE);
    });
    if (typeof j === "object") return j;
    await choix({ titre: j === "expire" ? "Le code a expiré" : "Le code a été refusé sur GitHub", texte: ["Rien n'est parti."], faits: faits(), boutons: [{ id: "code", texte: "Nouveau code", principal: true }, ANNULER], ton: "attention" });
  }
}
