// Tout ce que Git sait faire depuis HUD, en menus courts posés là où ils servent : la branche, le bouton du commit, un
// fichier, un commit, un travail de côté ; le « … » du haut a le reste.
import type { DepotEcran, FichierDepot, LigneCommit, Remise } from "../../../../packages/protocol/src/depot.ts";
import { agir, commit, defaire, demander, useDepot } from "../lib/depot.ts";
import { coches, s } from "../lib/depot-vue.ts";
import { useStore } from "../lib/store.ts";
import type { MenuItem } from "./Menu.tsx";
import { copier } from "./MenuFichier.tsx";
import type { Question } from "./GitQuestion.tsx";

export type Contexte = {
  id: string;
  depot: DepotEcran;
  demanderA: (q: Question) => void;
  /** Ouvre la fenêtre qui montre ce qui partirait. */
  pousser: () => void;
  /** Déplie un commit, un fichier ou un travail de côté ; `avec` : comparé à. */
  deplier: (cle: string, avec?: string) => void;
};

const ATTEND: MenuItem = { label: "L'agent travaille", detail: "Ces gestes attendent la fin de son tour.", disabled: true };

const ouvrirWeb = (url: string) => window.open(url, "_blank", "noopener,noreferrer");
/** La page d'un commit, sur les hébergeurs dont HUD connaît l'adresse. */
const pageDe = (d: DepotEcran, sha: string): string | null => {
  const web = d.distant?.web;
  return web ? `${web}/${/gitlab/i.test(d.distant!.hote) ? "-/commit" : /bitbucket/i.test(d.distant!.hote) ? "commits" : "commit"}/${sha}` : null;
};

/** Ajouter au dernier commit : seulement s'il n'est pas parti. */
export const amendable = (d: DepotEcran): boolean => Boolean(d.head && d.branche && !d.enCours && !d.historique.find((c) => c.sha === d.head)?.distantes?.length && (!d.envoi || d.envoi.total > 0));

export function menuCommit(c: Contexte): MenuItem[] {
  const { id, depot } = c;
  const { choix, messages } = useDepot.getState();
  const n = coches(depot.fichiers, choix[id]).length;
  const message = messages[id]?.trim();
  const pret = Boolean(n && message);
  const dernier = depot.historique.find((x) => x.sha === depot.head);
  const suite: MenuItem[] = [];
  if (depot.distant) suite.push({ label: "Commit, puis pousser", disabled: !pret, detail: pret ? undefined : "Il faut un message et un fichier coché", run: () => void commit(id).then((ok) => ok && c.pousser()) });
  if (dernier && amendable(depot)) {
    suite.push({ label: "Ajouter au dernier commit", disabled: !n, detail: n ? `« ${dernier.sujet} »${message ? " prend le message écrit" : " garde son message"}` : "Coche au moins un fichier", run: () => void commit(id, true) });
    suite.push(renommer(c, dernier));
    suite.push({ label: "Défaire le dernier commit", run: () => void defaire(id) });
  } else if (dernier) suite.push({ label: "Dernier commit déjà envoyé", detail: "Il ne se change plus : fais un commit de plus.", disabled: true });
  return suite;
}

const renommer = ({ id, depot, demanderA }: Contexte, c: LigneCommit): MenuItem => ({
  label: "Changer son message…",
 
  run: () => demanderA({ titre: "Changer le message du dernier commit", champs: [{ label: "Message", valeur: c.sujet }], bouton: "Changer", faire: ({ champs }) => agir(id, "commit", { message: champs[0], fichiers: [], amende: depot.head }) }),
});

const nouvelleBranche = ({ id, depot, demanderA }: Contexte, depuis?: LigneCommit) =>
  demanderA({
    titre: depuis ? "Nouvelle branche sur ce commit" : "Nouvelle branche",
    texte: depuis ? `Elle part de « ${depuis.sujet} ». Tu restes sur ${depot.branche ?? "ton commit"}.` : `Elle part de ${depot.branche ?? "ton commit"}, et tu y passes. Tes changements en cours suivent.`,
    champs: [{ label: "Nom", exemple: "ma-branche" }],
    bouton: "Créer",
    faire: ({ champs }) => agir(id, "branche", { nom: champs[0], ...(depuis ? { depuis: depuis.sha } : { aller: true }) }),
  });

function changerDeBranche({ id, depot, demanderA }: Contexte): void {
  const autres = (depot.branches ?? []).filter((b) => b.nom !== depot.branche && !b.ailleurs);
  demanderA({
    titre: "Changer de branche",
    texte: autres.length ? "Les fichiers du dossier prennent la version de cette branche." : "Ce dépôt n'a pas d'autre branche.",
    liste: autres.map((b) => ({ valeur: (b.distante ? "d:" : "l:") + b.nom, nom: b.nom, detail: b.distante ? "sur le serveur" : undefined })),
    bouton: "Y aller",
    faire: ({ choix }) => agir(id, "basculer", { nom: choix.slice(2), distante: choix.startsWith("d:") }),
  });
}

/** Sous le nom de la branche. */
export function menuBranches(c: Contexte): MenuItem[] {
  const { id, depot, demanderA } = c;
  const branches = depot.branches ?? [];
  const locales = branches.filter((b) => !b.distante && !b.ailleurs);
  const autres = branches.filter((b) => b.nom !== depot.branche);
  if (depot.travail) return [ATTEND];
  const out: MenuItem[] = [];
  if (autres.some((b) => !b.ailleurs)) out.push({ label: "Changer de branche…", run: () => changerDeBranche(c) });
  out.push({ label: "Nouvelle branche…", run: () => nouvelleBranche(c) });
  if (depot.branche && autres.length)
    out.push({
      label: "Fusionner une branche…",
     
      run: () =>
        demanderA({
          titre: `Fusionner dans ${depot.branche}`,
          texte: "Si les deux branches ont changé les mêmes lignes, rien ne bouge et HUD te dit où.",
          liste: autres.map((b) => ({ valeur: (b.distante ? "d:" : "l:") + b.nom, nom: b.nom, detail: b.distante ? "sur le serveur" : undefined })),
          bouton: "Fusionner",
          faire: ({ choix }) => agir(id, "fusionner", { nom: choix.slice(2), distante: choix.startsWith("d:") }),
        }),
    });
  if (depot.branche) out.push({ label: "Renommer…", run: () => demanderA({ titre: `Renommer ${depot.branche}`, texte: depot.envoi?.base ? "Sur le serveur, la branche garde l'ancien nom." : undefined, champs: [{ label: "Nouveau nom", valeur: depot.branche! }], bouton: "Renommer", faire: ({ champs }) => agir(id, "renommer", { ancien: depot.branche, nom: champs[0] }) }) });
  const jetables = locales.filter((b) => b.nom !== depot.branche);
  if (jetables.length)
    out.push({
      label: "Supprimer une branche…",
      separe: true,
     
      danger: true,
      run: () => demanderA({ titre: "Supprimer une branche", texte: "Sur ce poste seulement. HUD refuse si des commits n'existent que là.", liste: jetables.map((b) => ({ valeur: b.nom, nom: b.nom })), bouton: "Supprimer", danger: true, faire: ({ choix }) => agir(id, "supprimer", { nom: choix }) }),
    });
  return out;
}

const deCote = ({ id, demanderA }: Contexte, fichiers: string[]) =>
  demanderA({
    titre: `Mettre de côté ${fichiers.length} fichier${s(fichiers.length)}`,
    texte: "Ils quittent le dossier et se reprennent quand tu veux, dans « Mis de côté ».",
    champs: [{ label: "Pour t'y retrouver", exemple: "ce que c'était", facultatif: true }],
    bouton: "Mettre de côté",
    faire: ({ champs }) => agir(id, "cote", { fichiers, texte: champs[0] }),
  });

export const jeter = ({ id, demanderA }: Contexte, fichiers: FichierDepot[]) => {
  const neufs = fichiers.filter((f) => f.etat === "neuf").length;
  const n = fichiers.length;
  demanderA({
    titre: n === 1 ? `Jeter les changements de « ${fichiers[0]!.path.split("/").pop()} » ?` : `Jeter les changements de ${n} fichiers ?`,
    texte: `${neufs === n ? (n === 1 ? "Ce fichier est neuf : il part à la Corbeille." : "Ces fichiers sont neufs : ils partent à la Corbeille.") : `La version d'aujourd'hui part à la Corbeille, celle du dernier commit revient.${neufs ? ` ${neufs} fichier${s(neufs)} neuf${s(neufs)} part${neufs > 1 ? "ent" : ""} aussi.` : ""}`} Tu peux les restaurer de là.`,
    bouton: "Mettre à la Corbeille",
    danger: true,
    faire: () => agir(id, "jeter", { fichiers: fichiers.map((f) => f.path) }),
  });
};

/** Le « … » du haut : ce qui n'a pas déjà sa place à l'écran, sur la branche, le bouton du commit, un fichier ou un commit. */
export function menuPrincipal(c: Contexte): MenuItem[] {
  const { id, depot, demanderA } = c;
  const web = depot.distant?.web;
  const voirWeb: MenuItem[] = web ? [{ label: `Voir sur ${depot.distant!.hote}`, run: () => ouvrirWeb(web) }] : [];
  if (depot.travail) return [ATTEND, ...voirWeb];
  const choisis = coches(depot.fichiers, useDepot.getState().choix[id]);
  const prenables = depot.fichiers.filter((f) => f.etat !== "conflit").map((f) => f.path);
  const serveurs = depot.distants ?? [];
  const out: MenuItem[] = [...voirWeb];
  if (prenables.length) out.push({ label: choisis.length ? "Mettre de côté les fichiers cochés…" : "Tout mettre de côté…", run: () => deCote(c, choisis.length ? choisis : prenables) });
  out.push({ label: serveurs.length ? "Relier un autre serveur…" : "Relier à un serveur…", run: () => lier(c) });
  if (serveurs.length) out.push({ label: "Délier un serveur…", run: () => demanderA({ titre: "Délier un serveur", texte: "Ce qui est là-bas y reste ; HUD ne saura plus y envoyer.", liste: serveurs.map((d) => ({ valeur: d.nom, nom: d.nom, detail: d.adresse })), bouton: "Délier", danger: true, faire: ({ choix }) => agir(id, "serveur/retirer", { nom: choix }) }) });
  if (choisis.length) out.push({ label: "Jeter les fichiers cochés…", separe: true, danger: true, run: () => jeter(c, depot.fichiers.filter((f) => choisis.includes(f.path))) });
  return out;
}

/** Les étiquettes d'un commit se gèrent sur lui. */
function menuEtiquettes({ id, depot, demanderA }: Contexte, noms: string[]): MenuItem[] {
  return noms.flatMap((nom) => [
    ...(depot.distant ? [{ label: `Envoyer l'étiquette ${nom}…`, run: () => demanderA({ titre: `Envoyer ${nom} sur ${depot.distant!.hote} ?`, texte: "Chez certains hébergeurs, une étiquette lance une publication.", bouton: "Envoyer", faire: () => agir(id, "etiquette/envoyer", { nom }) }) }] : []),
    { label: `Retirer l'étiquette ${nom}…`, danger: true, run: () => demanderA({ titre: `Retirer ${nom} ?`, texte: "Sur ce poste seulement : si elle est sur le serveur, elle y reste.", bouton: "Retirer", danger: true, faire: () => agir(id, "etiquette/retirer", { nom }) }) },
  ]);
}

/** Chacun a ses commits : ceux du serveur entrent par une fusion. */
export const reunir = ({ id, depot }: Contexte): MenuItem => ({ label: "Récupérer en fusionnant", detail: `${depot.retard} commit${s(depot.retard)} du serveur, ${depot.envoi?.total ?? 0} d'ici`, run: () => void agir(id, "fusionner", { nom: `${depot.distant!.nom}/${depot.branche}`, distante: true }) });

export const lier = ({ id, depot, demanderA }: Contexte) =>
  demanderA({
    titre: "Relier ce dépôt à un serveur",
    texte: "Crée d'abord un dépôt vide chez ton hébergeur, puis colle son adresse. Rien n'est envoyé avant que tu pousses.",
    champs: [
      { label: "Adresse", exemple: "https://github.com/compte/projet.git" },
      { label: "Nom", valeur: depot.distants?.some((d) => d.nom === "origin") ? "" : "origin" },
    ],
    bouton: "Relier",
    faire: ({ champs }) => agir(id, "serveur", { adresse: champs[0], nom: champs[1] }),
  });

const etiqueter = ({ id, demanderA }: Contexte, sha: string, ou: string) => demanderA({ titre: "Nouvelle étiquette", texte: `Posée sur ${ou}, sur ce poste.`, champs: [{ label: "Nom", exemple: "v1.0" }], bouton: "Poser", faire: ({ champs }) => agir(id, "etiquette", { nom: champs[0], sha }) });

export function menuFichier(c: Contexte, f: FichierDepot): MenuItem[] {
  const { id, depot } = c;
  const st = useStore.getState();
  const out: MenuItem[] = [];
  if (f.etat !== "supprimé") {
    out.push({ label: "Ouvrir le fichier", run: () => ouvrirFichier(c, f.path) });
    out.push({ label: "Montrer dans son dossier", run: () => void st.revealFile(id, absolu(depot, f.path)) });
  }
  out.push({ label: "Copier son chemin", run: () => void copier(f.path) });
  if (depot.travail) return [...out, ATTEND];
  if (f.etat === "conflit") return [...out, { label: "Demander à l'agent", run: () => demander(id, `Le fichier ${f.path} est en conflit. Règle-le sans perdre le travail d'un côté ni de l'autre, et montre-moi ce que tu as gardé.`) }];
  out.push({ label: "Mettre de côté…", run: () => deCote(c, [f.path]) });
  if (f.etat === "neuf") out.push({ label: "Ne plus le proposer", detail: "L'ajoute à .gitignore", run: () => void agir(id, "ignorer", { path: f.path }) });
  out.push({ label: "Jeter ces changements…", separe: true, danger: true, run: () => jeter(c, [f]) });
  return out;
}

/** Les chemins de git partent de la racine du dépôt, qui n'est pas toujours le dossier de la session. */
const absolu = (d: DepotEcran, path: string) => (d.racine ? `${d.racine}/${path}` : path);
export const ouvrirFichier = ({ depot }: Contexte, path: string) => useStore.getState().openFile(absolu(depot, path));

export function menuHistorique(c: Contexte, l: LigneCommit): MenuItem[] {
  const { id, depot } = c;
  const web = !l.attente && pageDe(depot, l.sha);
  const comparer: MenuItem[] = [];
  if (l.sha !== depot.head) comparer.push({ label: "Avec le dernier commit d'ici", run: () => c.deplier(l.sha, "ici") });
  if (depot.envoi?.base && depot.envoi.base !== l.sha) comparer.push({ label: "Avec le serveur", run: () => c.deplier(l.sha, "serveur") });
  for (const b of (depot.branches ?? []).filter((b) => !b.distante && b.sha !== l.sha).slice(0, 8)) comparer.push({ label: `Depuis le départ de ${b.nom}`, run: () => c.deplier(l.sha, b.nom) });
  const lire: MenuItem[] = [
    ...(comparer.length ? [{ label: "Comparer", submenu: comparer } satisfies MenuItem] : []),
    ...(web ? [{ label: `Voir sur ${depot.distant!.hote}`, run: () => ouvrirWeb(web) } satisfies MenuItem] : []),
    { label: "Copier l'identifiant", run: () => void copier(l.sha) },
    { label: "Copier le message", run: () => void copier(l.sujet) },
  ];
  if (depot.travail) return [...lire, ATTEND];
  const out: MenuItem[] = [...lire, { label: "Nouvelle branche ici…", run: () => nouvelleBranche(c, l) }, { label: "Nouvelle étiquette ici…", run: () => etiqueter(c, l.sha, `« ${l.sujet} »`) }];
  if (depot.branche && l.parents.length < 2) {
    if (!l.ici) out.push({ label: `Reprendre dans ${depot.branche}`, run: () => void agir(id, "reprendre", { sha: l.sha }) });
    else out.push({ label: "Annuler par un commit inverse", run: () => void agir(id, "reprendre", { sha: l.sha, inverse: true }) });
  }
  if (l.sha === depot.head && amendable(depot)) out.push(renommer(c, l), { label: "Défaire ce commit", run: () => void defaire(id) });
  out.push(...menuEtiquettes(c, l.etiquettes ?? []));
  return out;
}

export function menuCote(c: Contexte, r: Remise): MenuItem[] {
  const { id, depot, demanderA } = c;
  if (depot.travail) return [ATTEND];
  return [
    { label: "Reprendre", run: () => void agir(id, "cote/reprendre", { sha: r.sha }) },
    { label: "Reprendre en le gardant ici", run: () => void agir(id, "cote/reprendre", { sha: r.sha, garder: true }) },
    { label: "Supprimer…", separe: true, danger: true, run: () => demanderA({ titre: "Supprimer ce travail mis de côté ?", texte: `« ${r.texte} » ne pourra plus être repris depuis HUD.`, bouton: "Supprimer", danger: true, faire: () => agir(id, "cote/oublier", { sha: r.sha }) }) },
  ];
}
