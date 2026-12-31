// L'envoi de la sauvegarde, du premier écran à la fin du jeton. Il tourne dans son propre processus, dans sa
// propre fenêtre : le service l'ouvre sans rien lui dire, et tout est relu ici. Une demande forgée n'obtient donc
// qu'une fenêtre, où rien ne part sans que l'humain clique « Envoyer » devant ce qui part.
//
// Ce module ne connaît ni la fenêtre réelle, ni le réseau, ni le paquet : il s'essaie avec des faux.
import { type App, AppMorte, adresseGit, type Depot, type Github, type Lien, PAGE_APPS, PAGE_NOUVEAU_DEPOT, pageDepot, pageInstallation, pause, Refus } from "./github.ts";
import { raisonDite } from "../../../../packages/protocol/src/index.ts";
import { type Agent, type Contenu, distantInattendu, horsChoix } from "./depot-local.ts";

/** `saisie` : ce bouton fait choisir un fichier, et la fenêtre rend son chemin avec le numéro écrit dans le champ. */
export type Bouton = { id: string; texte: string; principal?: boolean; saisie?: true };
/** Le numéro écrit et le chemin choisi ; jamais le contenu du fichier. */
export type Saisie = { id: string; chemin: string };
export type Ecran = {
  titre: string;
  texte?: string[];
  /** Les gestes à faire sur GitHub, dans l'ordre. */
  etapes?: string[];
  /** Des lignes « libellé : valeur » : le dépôt, le compte, le nombre de fichiers, l'empreinte. */
  faits?: [string, string][];
  /** Une mise en garde, toujours visible. */
  garde?: string;
  /** La liste de ce qui part, repliée. */
  fichiers?: string[];
  /** Le seul champ de la fenêtre : un numéro, chiffres seulement. */
  champ?: { libelle: string; valeur: string };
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
  /** Ce que le dernier clic a rapporté, pour un bouton `saisie`. */
  saisie: () => Saisie | null;
  /** Levé quand l'humain ferme la fenêtre. */
  signal: AbortSignal;
  /** Laisse la fenêtre ouverte jusqu'à ce que l'humain la ferme. */
  finir: () => Promise<void>;
};

/** Ce qui est gardé entre deux envois : quelle app, sa clé (chiffrée par Windows sur le disque), quel dépôt. */
export type Reglage = { app: App | null; cle: string | null; depot: Depot | null };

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
  lireReglage: () => Promise<Reglage>;
  ecrireReglage: (r: Reglage) => Promise<void>;
  /** La clé que porte le fichier choisi, ou `null`. */
  lireFichierCle: (chemin: string) => string | null;
  /** Efface ce fichier s'il porte bien cette clé ; `false` : il est resté. */
  effacerFichierCle: (chemin: string, cle: string) => boolean;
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

const ANNULER: Bouton = { id: "annuler", texte: "Annuler" };
/** Entre deux regards sur GitHub, pendant que l'humain y choisit son dépôt. */
const PAS_MS = 3000;
/** GitHub oublie la page préremplie au bout de cinq minutes (mesuré le 30/12) : la fenêtre le dit juste avant. */
export const PAGE_PERIMEE_MS = 4.5 * 60_000;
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
/** « moi/memoires », depuis son adresse git. */
const nomDe = (url: string) => url.replace(/^https:\/\/github\.com\//, "").replace(/\.git$/, "");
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
  /** Rien ne part qui ne soit coché : un agent retiré du choix a pu rester dans une préparation plus ancienne. */
  const verifier = (c: Contenu) => {
    const intrus = horsChoix(c.agents, d.lireChoix());
    if (intrus.length) throw new Arret(`${intrus.length > 1 ? "Des agents partiraient sans être cochés" : "Un agent partirait sans être coché"} : ${intrus.join(", ")}. Dans HUD, clique de nouveau « Envoyer la sauvegarde ».`);
  };

  /** L'accès de cet envoi : il vit ici, le temps de l'envoi. */
  let acces: string | null = null;
  let app: App | null = null;
  let depot: Depot | null = null;
  let contenu: Contenu | null = null;
  let fin: { etat: Trace["etat"]; raison: string | null } = { etat: "abandonne", raison: null };
  /** Le fichier de clé que HUD n'a pas pu mettre à l'abri : une clé valable reste sur le disque, il faut le dire. */
  let pemReste: string | null = null;
  let page: string | null = null;
  let parti = false;
  /** Rien n'a pu arriver chez GitHub : on s'est arrêté avant la poussée. */
  let sur = true;

  /** Le dépôt choisi doit être à la sauvegarde : vide, ou laissé là par ce poste. */
  const refuse = (x: Depot, tete: string | null) => distantInattendu(tete, d.dernierEnvoye(), adresseGit(x), d.lireTentes(adresseGit(x)));

  try {
    const vieux = d.paquetRefuse();
    if (vieux) throw new Arret(vieux);
    // Le dernier envoi est resté sans réponse : ce qui part ne se prépare qu'après avoir relu GitHub.
    const relire = d.sansReponse();
    contenu = relire ? null : await d.lireContenu();
    const reglage = await d.lireReglage();
    let cle = reglage.cle;
    app = cle ? reglage.app : null;
    depot = app ? reglage.depot : null;
    // Pas encore relié : une préparation d'avant, qui ne suit plus le choix, n'empêche pas de se connecter.
    if (!depot && contenu && horsChoix(contenu.agents, d.lireChoix()).length) contenu = null;
    const vide = !relire && (!contenu || contenu.fichiers.length === 0 || d.lireChoix().length === 0);
    if (vide && depot) throw new Arret("Rien n'est préparé. Dans HUD, choisis les agents à sauvegarder, puis « Envoyer la sauvegarde ».");
    if (vide) contenu = null;
    if (contenu) verifier(contenu);
    const ou = (): [string, string][] => [["Dépôt", depot?.full_name ?? "à choisir sur GitHub"], ...(app ? ([["Compte", app.owner]] as [string, string][]) : [])];
    const faits = (): [string, string][] => [...ou(), ...(contenu ? contient(contenu, "Ce qui part") : [])];

    // Déjà relié : l'accord d'abord. Tant que l'humain n'a pas cliqué, rien n'est demandé à GitHub.
    if (depot)
      await choix({
        titre: "Envoie la sauvegarde",
        ...(contenu ? {} : { texte: ["HUD regarde d'abord où en est ton dépôt, puis te montre ce qui part."] }),
        faits: faits(),
        ...(contenu ? { fichiers: contenu.fichiers } : {}),
        boutons: [{ id: "envoyer", texte: contenu ? "Envoyer" : "Continuer", principal: true }, ANNULER],
      });

    let lien: Extract<Lien, { ok: true }> | null = null;
    let ancienne = app ? null : reglage.app;
    // Le numéro déjà connu préremplit le champ, même quand sa clé ne vaut plus rien.
    const numero = reglage.app?.id;
    while (!lien) {
      try {
        if (!app || !cle) {
          const relie = await relier(d, choix, contenu, ancienne, numero);
          ({ app, cle } = relie);
          depot = null;
          // La clé est chiffrée sur le poste AVANT que son fichier soit effacé.
          pemReste = relie.fichier;
          await d.ecrireReglage({ app, cle, depot: null });
          pemReste = null;
          if (relie.fichier === null) lien = await choisirDepot(d, app, cle, refuse, true);
          else {
            if (!d.effacerFichierCle(relie.fichier, cle))
              await choix({
                titre: "Efface le fichier de la clé",
                texte: ["HUD a gardé la clé, mais n'a pas pu effacer son fichier. Efface-le toi-même : qui l'a peut entrer dans ton dépôt."],
                faits: [["Fichier", relie.fichier]],
                boutons: [{ id: "suite", texte: "Continuer", principal: true }, ANNULER],
                ton: "attention",
              });
            f.montrer({ titre: "Vérification du dépôt", faits: faits(), occupe: true });
            const l = await gh.lien(app, cle, refuse);
            lien = l.ok ? l : await choisirDepot(d, app, cle, refuse, false);
          }
        } else {
          f.montrer({ titre: "Vérification du dépôt", faits: faits(), occupe: true });
          const l = await gh.lien(app, cle);
          lien = l.ok ? l : await choisirDepot(d, app, cle, refuse, false);
        }
      } catch (e) {
        if (!(e instanceof AppMorte)) throw e;
        // L'app a été supprimée sur GitHub : on en refait une, l'humain le lit d'abord.
        await choix({ titre: "Relie HUD de nouveau", texte: [e.message], boutons: [{ id: "relier", texte: "Continuer", principal: true }, ANNULER], ton: "attention" });
        ancienne = app = cle = null;
      }
    }

    // Relier d'abord, choisir ensuite : sans rien à envoyer, aucun accès d'écriture n'est ouvert.
    if (!contenu && !relire) {
      depot = lien.depot;
      await d.ecrireReglage({ app: app!, cle: cle!, depot });
      f.montrer({ titre: "HUD est relié à GitHub", texte: ["Dans HUD, choisis les agents à sauvegarder, puis « Envoyer la sauvegarde »."], faits: ou(), boutons: [FERMER], ton: "ok" });
      return await f.finir();
    }
    f.montrer({ titre: "Vérification du dépôt", faits: faits(), occupe: true });
    acces = await gh.ouvrirAcces(app!, cle!, lien.installation, lien.depot);
    d.tracer({ etat: "en-cours", raison: null, depot: lien.depot.full_name, jeton: true, revoque: null });
    // Un dépôt jamais vu, ou un autre que la dernière fois : l'humain le lit avant que quoi que ce soit parte.
    const avant = depot;
    depot = lien.depot;
    const url = adresseGit(depot);
    const tete = await gh.teteDistante(depot, acces);
    const inattendu = refuse(depot, tete);
    if (inattendu) throw new Arret(inattendu, pageDepot(depot));
    if (!contenu) {
      f.montrer({ titre: "Préparation de la sauvegarde", faits: ou(), occupe: true });
      const erreur = await d.preparer(tete);
      if (erreur) throw new Arret(erreur);
      contenu = await d.lireContenu();
      if (!contenu) throw new Arret("Rien n'est préparé. Dans HUD, choisis les agents à sauvegarder, puis « Envoyer la sauvegarde ».");
      verifier(contenu);
    }
    // Le journal du paquet fait foi sur la dernière adresse : le réglage, lui, a pu être remplacé en entier.
    const versAvant = d.dernierEnvoye()?.url ?? (avant ? adresseGit(avant) : null);
    const change = versAvant !== null && versAvant !== url;
    if (relire || change || avant?.id !== depot.id || avant.full_name !== depot.full_name) {
      await choix({
        titre: change ? "Le dépôt a changé" : avant ? "Voici ce qui part" : "C'est bien ce dépôt ?",
        texte: [...(change ? [`La dernière fois, la sauvegarde partait dans ${nomDe(versAvant)}.`] : []), "Ce qui est envoyé reste dans l'historique du dépôt."],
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
    await d.ecrireReglage({ app: app!, cle: cle!, depot });
    // Relu après l'écriture : chiffrer la clé prend une seconde, et fermer pendant ce temps vaut encore abandon.
    if (f.signal.aborted) throw new Abandon();
    f.montrer({ titre: "Envoi en cours", faits: faits(), occupe: true });
    // Le dépôt a pu être rendu public, renommé ou donné depuis le dernier clic : relu maintenant, ou rien ne part.
    const bouge = await gh.changeDepuis(app!, depot, lien.installation, acces);
    if (bouge) throw new Arret(bouge.raison, bouge.ouvrir ?? pageDepot(depot));
    if (f.signal.aborted) throw new Abandon();
    d.noterTente(url, contenu.commit);
    parti = true;
    sur = false;
    const r = await d.pousser(url, contenu.arbre, acces);
    sur = r.pousse === false;
    fin = r.etat === "a_voir" ? { etat: "erreur", raison: r.raison } : { etat: r.etat, raison: r.raison };
  } catch (e) {
    fin = !parti && (e instanceof Abandon || f.signal.aborted) ? { etat: "abandonne", raison: null } : { etat: e instanceof Arret ? "refuse" : "erreur", raison: (e as Error).message };
    if (e instanceof Arret) page = e.page;
  }

  // Une réponse perdue n'est pas un envoi perdu : tant que l'accès vit, GitHub dit lui-même s'il a reçu ce commit.
  if (parti && acces && depot && contenu && fin.etat !== "ok" && fin.etat !== "rien") {
    f.montrer({ titre: "Vérification de l'arrivée", texte: ["HUD regarde si la sauvegarde est bien dans ton dépôt."], occupe: true });
    const tete = await gh.teteDistante(depot, acces).catch(() => undefined);
    if (tete === contenu.commit) fin = { etat: "ok", raison: null };
    // Une connexion coupée passe pour un refus alors que GitHub a pu tout recevoir (rejoué par un agent le 29/12) :
    // sans relecture, seul un arrêt d'avant la poussée est sûr ; le reste est un doute, et le doute se dit.
    else if (tete === undefined && !sur) fin = { etat: "en_retard", raison: SANS_CONFIRMATION };
    // GitHub vient de répondre, et ce commit n'y est pas : le doute du paquet est levé.
    else if (tete !== undefined && fin.raison) fin.raison = fin.raison.replace(" : arrivé ou non, à relire", "");
  }

  // Le jeton meurt dans tous les cas : envoyé, refusé, abandonné ou en erreur.
  let revoque: boolean | null = null;
  if (acces) {
    f.montrer({ titre: "Fermeture de l'accès", texte: ["HUD retire l'accès qu'il vient d'utiliser."], occupe: true });
    revoque = await gh.revoquer(acces, d.dormir);
  }
  d.tracer({ ...fin, depot: depot?.full_name ?? null, jeton: acces !== null, revoque });
  if (f.signal.aborted) return;
  if (fin.etat === "abandonne" && revoque !== false) return; // annulé : rien à lire, la fenêtre se ferme
  const e = ecranFinal(fin, depot);
  const montre: Ecran = {
    ...e,
    faits: fin.etat === "ok" && contenu ? contient(contenu, "Ce qui est parti") : [...(depot ? ([["Dépôt", depot.full_name]] as [string, string][]) : []), ...(app ? ([["Compte", app.owner]] as [string, string][]) : []), ...(pemReste ? ([["Fichier de clé", pemReste]] as [string, string][]) : [])],
    ...(pemReste ? { garde: "HUD n'a pas pu garder la clé : son fichier est resté sur ce PC. Recommence avec lui, ou efface-le." } : {}),
    ...(revoque === false
      ? { garde: "GitHub n'a pas confirmé la fin de l'accès. Il s'éteint seul dans l'heure.", ton: "attention" as const }
      : { texte: [...(e.texte ?? []), ...(revoque ? ["L'accès est retiré."] : [])] }),
  };
  const aller = page;
  if (!aller) {
    f.montrer({ ...montre, boutons: [FERMER] });
    return await f.finir();
  }
  for (;;) {
    f.montrer({ ...montre, boutons: [FERMER, { id: "ouvrir", texte: depot ? "Voir le dépôt" : "Ouvrir GitHub" }] });
    if ((await f.clic().catch(() => "fermer")) !== "ouvrir") return;
    d.ouvrir(aller);
  }
}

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

/** L'app et sa clé ; `fichier` : d'où la clé vient, à effacer une fois gardée. */
type Relie = { app: App; cle: string; fichier: string | null };

/** Le premier écran : une app neuve, ou celle que l'humain a déjà. */
async function relier(d: Deps, choix: (e: Ecran) => Promise<string>, contenu: Contenu | null, ancienne: App | null, numero: number | undefined): Promise<Relie> {
  const id = await choix({
    titre: "Relie HUD à GitHub",
    texte: ["À faire une seule fois, avec ton compte personnel.", ...(ancienne ? [`Si tu en crées une neuve, ton ancienne app « ${ancienne.slug} » ne servira plus : tu pourras la supprimer sur GitHub.`] : [])],
    etapes: ["Clique « Create GitHub App » : la page est déjà remplie.", "Choisis le dépôt privé de la sauvegarde."],
    // La liste des fichiers n'a pas sa place à côté de trois boutons : elle se lit avant l'envoi.
    ...(contenu ? { faits: contient(contenu, "Ce qui partira") } : {}),
    garde: "La clé de cette app reste sur ce PC. Un programme lancé sous ton compte Windows, agents compris, peut donc lire et écrire ce dépôt sans clic, et une clé copiée marche ailleurs jusqu'à ce que tu la retires. Pour la retirer : sur GitHub, Settings, Developer settings, GitHub Apps, ton app « HUD sauvegarde », puis supprime sa clé.",
    boutons: [{ id: "creer", texte: "Ouvrir GitHub", principal: true }, { id: "reprise", texte: "J'ai déjà une app" }, ANNULER],
  });
  return id === "reprise" ? reprendre(d, numero) : { ...(await creer(d)), fichier: null };
}

/** L'humain donne l'App ID et une clé neuve ; l'écran reste tant que GitHub n'a pas confirmé l'une par l'autre. */
async function reprendre(d: Deps, numero: number | undefined): Promise<Relie> {
  const f = d.fenetre;
  let valeur = numero ? String(numero) : "";
  let refus: string | null = null;
  for (;;) {
    f.montrer({
      titre: "Reprends ton app",
      texte: [refus ?? "HUD a besoin de son numéro et d'une clé neuve."],
      etapes: ["Clique « Ouvrir mes apps », puis « Edit » sur ton app.", "Note son « App ID », puis « Generate a private key » : un .pem se télécharge."],
      champ: { libelle: "App ID", valeur },
      garde: "GitHub ne donne une clé qu'une fois. HUD efface le .pem dès qu'il l'a gardé ; si tu annules, efface-le toi-même.",
      boutons: [{ id: "cle", texte: "Choisir le fichier", principal: true, saisie: true }, { id: "apps", texte: "Ouvrir mes apps" }, ANNULER],
      ...(refus ? { ton: "attention" as const } : {}),
    });
    // Ouvrir la page ne redessine rien : ce qui est écrit dans le champ reste.
    let id: string;
    do {
      id = await f.clic().catch(() => "annuler");
      if (id === "annuler") throw new Abandon();
      if (id === "apps") d.ouvrir(PAGE_APPS);
    } while (id !== "cle");
    const s = f.saisie();
    valeur = s?.id ?? "";
    const cle = s?.chemin ? d.lireFichierCle(s.chemin) : null;
    f.montrer({ titre: "Vérification de la clé", occupe: true });
    try {
      // Sans numéro, aucun fichier n'a été demandé : c'est le numéro qui manque.
      const app = await d.github.reprendreApp(Number(valeur), cle ?? "");
      if (f.signal.aborted) throw new Abandon();
      return { app, cle: cle!, fichier: s!.chemin };
    } catch (e) {
      if (!(e instanceof Refus)) throw e;
      refus = e.message;
    }
  }
}

/** Une app neuve sur le compte de l'humain, par une page déjà remplie : un seul clic sur GitHub. */
async function creer(d: Deps): Promise<{ app: App; cle: string }> {
  const montrer = (perimee: boolean) =>
    d.fenetre.montrer({
      titre: perimee ? "La page de GitHub a expiré" : "Relie HUD à GitHub",
      texte: ["HUD continue tout seul dès que c'est fait."],
      etapes: perimee ? ["Clique « Rouvrir GitHub » : la page revient, déjà remplie.", "Sur GitHub, clique « Create GitHub App »."] : ["Sur GitHub, clique « Create GitHub App » dans les 5 minutes."],
      garde: "GitHub dit « We didn't find an App Manifest », ou la page est vide ? Ne remplis rien : clique « Rouvrir GitHub ».",
      boutons: [{ id: "ouvrir", texte: "Rouvrir GitHub", principal: perimee }, ANNULER],
      ...(perimee ? { ton: "attention" as const } : {}),
    });
  const arret = new AbortController();
  const fini = new AbortController();
  const fin = AbortSignal.any([d.fenetre.signal, arret.signal, fini.signal]);
  let page: string | null = null;
  let ouverture = 0;
  const ouvrir = (url: string) => {
    page = url;
    const n = ++ouverture;
    montrer(false);
    d.ouvrir(url);
    // Une page rouverte entre-temps a son propre délai.
    void (d.dormir ?? pause)(PAGE_PERIMEE_MS, fin).then(
      () => !fin.aborted && n === ouverture && montrer(true),
      () => {}, // la fenêtre est fermée, annulée, ou l'app est créée
    );
  };
  return avecAnnulation(d, arret, d.github.creerApp(ouvrir, AbortSignal.any([d.fenetre.signal, arret.signal])), (id) => {
    if (id === "ouvrir" && page) ouvrir(page);
  }).finally(() => fini.abort());
}

/**
 * L'humain choisit son dépôt sur GitHub ; HUD regarde jusqu'à ce que ce soit bon, et dit ce qui ne va pas. `ouverte` :
 * la page de GitHub est déjà devant lui, la création de l'app y mène.
 */
async function choisirDepot(d: Deps, app: App, cle: string, refuse: (x: Depot, tete: string | null) => string | null, ouverte: boolean): Promise<Extract<Lien, { ok: true }>> {
  const dormir = d.dormir ?? pause;
  let page = pageInstallation(app);
  let vu: Extract<Lien, { ok: false }> | null = null;
  let muet = false;
  let neuf = false;
  const montrer = () => {
    const suite = { id: "ouvrir", texte: neuf ? "Choisir le dépôt" : ouverte ? "Rouvrir GitHub" : "Ouvrir GitHub", principal: neuf || !ouverte };
    d.fenetre.montrer({
      titre: vu?.droits ? "Règle le droit de ton app" : neuf ? "Crée ton dépôt privé" : "Choisis le dépôt privé",
      texte: [vu && !vu.absente ? vu.raison : "Vide, et réservé à la sauvegarde.", "HUD continue tout seul dès que c'est fait."],
      etapes: vu?.droits
        ? ["Mets « Contents » sur « Read and write », tout le reste sur « No access ».", "Enregistre, puis accepte ce droit si GitHub le demande."]
        : neuf
          ? ["Sur GitHub, clique « Create repository » : la page est déjà remplie.", "Reviens ici et clique « Choisir le dépôt »."]
          : ["Coche « Only select repositories » et choisis un seul dépôt.", vu && !vu.absente ? "Clique « Save »." : "Clique « Install »."],
      faits: [["Compte", app.owner]],
      ...(muet ? { garde: "GitHub ne répond pas. HUD réessaie." } : {}),
      boutons: [suite, ...(neuf || vu?.droits ? [] : [{ id: "neuf", texte: "Créer un dépôt" }]), ANNULER],
    });
  };
  montrer();
  const arret = new AbortController();
  const fin = AbortSignal.any([d.fenetre.signal, arret.signal]);
  const regarder = async () => {
    for (let morts = 0; ; ) {
      try {
        const l = await d.github.lien(app, cle, refuse);
        if (l.ok) return l;
        morts = 0;
        const change = muet || l.raison !== vu?.raison;
        page = l.ouvrir ?? page;
        muet = false;
        // Un autre refus : le dépôt neuf a été choisi, ou le geste d'avant a changé quelque chose.
        if (change && vu) neuf = false;
        vu = l;
        if (change) montrer();
      } catch (e) {
        // Une app toute neuve peut mettre quelques secondes à se connaître partout chez GitHub.
        if (e instanceof AppMorte && ++morts >= 5) throw e;
        if (!(e instanceof AppMorte) && !muet) {
          muet = true;
          montrer();
        }
      }
      await dormir(PAS_MS, fin);
    }
  };
  return avecAnnulation(d, arret, regarder(), (id) => {
    neuf = id === "neuf";
    ouverte = true;
    d.ouvrir(neuf ? PAGE_NOUVEAU_DEPOT : page);
    montrer();
  });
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
