// Onglet Sauvegarde : de l'inventaire du paquet (`harnais sauvegarde inventaire --json`) aux lignes du tableau,
// le choix par agent, l'en-tête et son seul bouton, et ce qui permet d'envoyer. Logique pure, sans React, testée telle quelle.
import { raisonDite, type SauvegardeEtat, type SauvegardeInventaire, type SauvegardePreparation, type SauvegardeResultat, type SauvegardeUnite, TETE_REQUISE } from "../../../../packages/protocol/src/index.ts";

export type GroupeExclus = { raison: string; n: number; chemins: string[] };

export type LigneSauvegarde = {
  key: string;
  /** La clé à cocher pour la sauvegarder (paquet 1.2.0) ; absente avec un paquet plus ancien. */
  cle: string | null;
  nom: string;
  sorte: "agent" | "équipe" | "compte";
  dossier: string;
  fichiers: number;
  /** Ses fichiers, tels qu'ils partiraient : la ligne se déplie dessus. */
  chemins: string[];
  taille: string;
  /** Ce qui reste sur le poste, regroupé par raison (la raison courte, avant ses détails). */
  restent: GroupeExclus[];
  /** Un fichier de secrets ou une clé en clair a été écarté : à regarder, même si rien ne part. */
  secret: boolean;
  /** Exclu par ce poste (réglage local du paquet) : montré, jamais coché. */
  exclu: boolean;
};

/** « 0 Ko », « 12 Ko », « 3,7 Mo » : la taille comme la lit un humain. */
export function taille(octets: number): string {
  if (octets <= 0) return "0 Ko";
  if (octets < 1024 * 1024) return `${Math.max(1, Math.round(octets / 1024))} Ko`;
  return `${(octets / (1024 * 1024)).toFixed(1).replace(".", ",")} Mo`;
}

/** La raison courte : « lien vers un autre dossier (C:\…) : noté » → « lien vers un autre dossier ». */
export function raisonCourte(raison: string): string {
  return raison.split(/ \(| : /)[0]!.trim();
}

const SECRETS = new Set(["fichier de secrets", "clé en clair"]);

function lignePour(u: SauvegardeUnite): LigneSauvegarde {
  const groupes = new Map<string, GroupeExclus>();
  for (const e of u.exclus) {
    const r = raisonCourte(e.raison);
    const g = groupes.get(r) ?? { raison: r, n: 0, chemins: [] };
    g.n += 1;
    g.chemins.push(e.chemin);
    groupes.set(r, g);
  }
  const restent = [...groupes.values()].sort((a, b) => Number(SECRETS.has(b.raison)) - Number(SECRETS.has(a.raison)) || b.n - a.n);
  return {
    key: `${u.sorte}:${u.dossier}`,
    cle: u.cle ?? null,
    nom: u.nom,
    sorte: u.sorte === "equipe" ? "équipe" : u.sorte,
    dossier: u.dossier,
    fichiers: u.fichiers.length,
    chemins: u.fichiers.map((f) => f.chemin),
    taille: taille(u.octets),
    restent,
    secret: restent.some((g) => SECRETS.has(g.raison)),
    exclu: u.exclu_poste === true,
  };
}

/** Les lignes du tableau : celles qui ont écarté un secret d'abord, le compte en dernier, sinon par nom. */
export function lignesSauvegarde(inv: SauvegardeInventaire): LigneSauvegarde[] {
  const rang = (l: LigneSauvegarde) => (l.secret ? 0 : l.sorte === "compte" ? 2 : 1);
  return inv.unites.map(lignePour).sort((a, b) => rang(a) - rang(b) || a.nom.localeCompare(b.nom, "fr"));
}

/** Coche ou décoche une clé ; la liste reste triée, sans doublon. */
export function basculeChoix(choix: string[], cle: string): string[] {
  const s = new Set(choix);
  if (s.has(cle)) s.delete(cle);
  else s.add(cle);
  return [...s].sort((a, b) => a.localeCompare(b, "fr"));
}

/** Les cochés partagés entre ceux que l'inventaire connaît et ceux qui n'y sont plus (agent déplacé ou retiré). */
export function partageChoix(choix: string[], connues: string[] | null): { presents: string[]; absents: string[] } {
  if (!connues) return { presents: choix, absents: [] };
  const k = new Set(connues);
  return { presents: choix.filter((c) => k.has(c)), absents: choix.filter((c) => !k.has(c)) };
}

const pl = (n: number, mot: string) => `${n} ${mot}${n > 1 ? "s" : ""}`;

/** Le total de ce qui part : « 2 agents, 24 fichiers ». */
export function totalDit(lignes: LigneSauvegarde[], choix: string[]): string {
  const partent = lignes.filter((l) => l.cle !== null && !l.exclu && choix.includes(l.cle));
  if (!partent.length) return "aucun agent";
  return `${pl(partent.length, "agent")}, ${pl(partent.reduce((n, l) => n + l.fichiers, 0), "fichier")}`;
}

/** Ce qui reste sur le poste, en une phrase vraie ; vide si tout part. */
export function resteDit(l: LigneSauvegarde): string {
  const n = l.restent.reduce((t, g) => t + g.n, 0);
  if (!n) return "";
  const s = l.restent.filter((g) => SECRETS.has(g.raison)).reduce((t, g) => t + g.n, 0);
  const debut = `${n} ${n > 1 ? "restent" : "reste"} sur ce poste`;
  if (!s) return debut + ".";
  if (s === n) return `${debut} : ${n > 1 ? "ils contiennent" : "il contient"} un secret.`;
  return `${debut}, dont ${s} qui ${s > 1 ? "contiennent" : "contient"} un secret.`;
}

/** La même chose en court, pour la colonne de la liste : « 1 secret, 3 fichiers ». */
export function resteCourt(restent: GroupeExclus[]): string {
  const compte = (secrets: boolean) => restent.filter((g) => SECRETS.has(g.raison) === secrets).reduce((t, g) => t + g.n, 0);
  const s = compte(true);
  const f = compte(false);
  return [s ? pl(s, "secret") : "", f ? pl(f, "fichier") : ""].filter(Boolean).join(", ");
}

export type Equipe = { tete: LigneSauvegarde; membres: { l: LigneSauvegarde; nom: string }[] };

const dossierDe = (l: LigneSauvegarde) => l.dossier.replaceAll("\\", "/").replace(/\/+$/, "").toLowerCase();

/** La liste comme elle se lit : les agents seuls, les équipes avec les leurs, puis le compte du poste. */
export function groupesSauvegarde(lignes: LigneSauvegarde[]): { seuls: LigneSauvegarde[]; equipes: Equipe[]; comptes: LigneSauvegarde[] } {
  const membresDe = (e: LigneSauvegarde) => lignes.filter((l) => l.sorte === "agent" && dossierDe(l).startsWith(dossierDe(e) + "/"));
  // Une équipe dont aucun membre n'est à l'inventaire reste une ligne comme les autres.
  const equipes = lignes
    .filter((l) => l.sorte === "équipe")
    .map((tete) => ({ tete, membres: membresDe(tete).map((l) => ({ l, nom: l.nom.startsWith(`${tete.nom} · `) ? l.nom.slice(tete.nom.length + 3) : l.nom })) }))
    .filter((e) => e.membres.length > 0);
  const prises = new Set(equipes.flatMap((e) => [e.tete.key, ...e.membres.map((m) => m.l.key)]));
  const reste = lignes.filter((l) => !prises.has(l.key));
  return { seuls: reste.filter((l) => l.sorte !== "compte"), equipes, comptes: reste.filter((l) => l.sorte === "compte") };
}

/** « 6 agents sur 17 » : les agents cochés parmi ceux qui peuvent partir ; ni une mémoire d'équipe, ni le compte. */
export function agentsDits(lignes: LigneSauvegarde[], choix: string[]): string {
  const agents = lignes.filter((l) => l.sorte === "agent" && !l.exclu);
  const n = agents.filter((l) => l.cle !== null && choix.includes(l.cle)).length;
  return `${pl(n, "agent")} sur ${agents.length}`;
}

/** « aujourd'hui à 10:05 », « hier à 18:40 », « le 27/12 à 18:40 », l'année en plus si ce n'est pas la nôtre. */
export function quandDit(quand: string, maintenant = new Date()): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}:\d{2})/.exec(quand);
  if (!m) return quand;
  const jour = (d: Date) => maintenantLocal(d).slice(0, 10);
  const le = quand.slice(0, 10);
  const hier = new Date(maintenant.getFullYear(), maintenant.getMonth(), maintenant.getDate() - 1);
  const mot = le === jour(maintenant) ? "aujourd'hui" : le === jour(hier) ? "hier" : `le ${m[3]}/${m[2]}${m[1] === String(maintenant.getFullYear()) ? "" : "/" + m[1]}`;
  return `${mot} à ${m[4]}`;
}

/** L'heure locale à la seconde, sans décalage : la forme du paquet et du service, comparable telle quelle. */
export function maintenantLocal(d = new Date()): string {
  const z = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}T${z(d.getHours())}:${z(d.getMinutes())}:${z(d.getSeconds())}`;
}

/** Les agents que le contrôle a bloqués, et ce qu'il y a trouvé. Un chemin hors de tout agent se montre tel quel. */
export function bloques(p: SauvegardePreparation): { cle: string | null; nom: string; secret: boolean; chemins: string[] }[] {
  const places = p.unites.map((u) => ({ u, debut: (u.cle === "compte" ? u.cle : `atelier/${u.cle}`) + "/" })).sort((a, b) => b.debut.length - a.debut.length);
  const vus = new Map<string, { cle: string | null; nom: string; secret: boolean; chemins: string[] }>();
  for (const b of p.bloque) {
    const place = places.find((x) => b.chemin.startsWith(x.debut));
    const nom = place?.u.nom ?? b.chemin;
    const v = vus.get(place?.debut ?? nom) ?? { cle: place?.u.cle ?? null, nom, secret: false, chemins: [] };
    v.secret ||= b.liste === "secret";
    v.chemins.push(place ? b.chemin.slice(place.debut.length) : b.chemin);
    vus.set(place?.debut ?? nom, v);
  }
  return [...vus.values()];
}

export type Entete = {
  ton: "neutre" | "attention" | "mauvais";
  titre: string;
  detail: string;
  /** Les fichiers en cause, par agent, quand un contrôle a bloqué ; `nom` absent : ce fichier n'est à aucun agent. */
  aCorriger?: { nom: string | null; chemins: string[] }[];
  /** La liste des mots manque : le bandeau la demande à la place de l'envoi. */
  mots?: true;
  /** Un seul bouton à la fois. `ouvrir` montre la fenêtre d'envoi ; `envoyer` prépare d'abord ce qui part. */
  bouton: { texte: string; geste: "ouvrir" | "envoyer"; plein: boolean; eteint?: boolean } | null;
};

/**
 * L'en-tête de la page Sauvegarde. Le rouge est gardé aux vrais refus : un envoi que l'humain abandonne n'en est pas
 * un, on revient au dernier envoi. `partent` : combien d'agents cochés existent encore.
 */
export function entete(e: SauvegardeEtat | null, partent: number, maintenant = new Date()): Entete {
  const relie = e?.relie ?? null;
  const titre = relie?.depot?.full_name ?? "GitHub";
  if (!e) return { ton: "neutre", titre, detail: "Lecture de l'état…", bouton: null };
  if (e.fenetre === "impossible") return { ton: "neutre", titre, detail: "L'envoi n'est pas encore possible depuis ce poste. Tes choix sont gardés.", bouton: null };
  if (e.fenetre === "ouverte")
    return { ton: "neutre", titre: relie?.depot ? "Envoi en attente de ton accord" : titre, detail: "Continue dans la fenêtre ouverte sur ce poste.", bouton: { texte: "Montrer la fenêtre", geste: "ouvrir", plein: false } };
  if (!relie) return { ton: "neutre", titre: "Pas encore de copie", detail: "Relie GitHub une seule fois. Rien ne part avant ton accord.", bouton: { texte: "Se connecter à GitHub", geste: "ouvrir", plein: true } };
  if (!relie.depot) return { ton: "neutre", titre, detail: "Il reste à choisir le dépôt privé où partira la sauvegarde.", bouton: { texte: "Choisir le dépôt", geste: "ouvrir", plein: true } };

  const p = e.preparation;
  const env = e.envoi;
  const g = e.geste && e.geste.etat !== "abandonne" && e.geste.etat !== "en-cours" ? e.geste : null;
  const envoyer = { texte: "Envoyer la sauvegarde", geste: "envoyer" as const, plein: true, ...(partent ? {} : { eteint: true }) };
  const encore = { ...envoyer, texte: "Recommencer" };
  const refus = (raison: string | null, debut = "Rien n'est parti") => ({ ton: "mauvais" as const, titre: debut, detail: phrase(raison ?? "Sans raison dite"), bouton: encore });

  // Le dernier mot l'emporte : la fenêtre a relu GitHub après le paquet, elle passe devant lui à égalité.
  const apres = (q: string, ...autres: (string | undefined)[]) => autres.every((a) => a === undefined || q >= a);
  if (p && !p.ok && apres(p.quand, env?.quand, g?.quand)) {
    if (p.code === TETE_REQUISE) return { ton: "attention", titre, detail: "Le dernier envoi est resté sans réponse. Le prochain regarde d'abord s'il est arrivé.", bouton: envoyer };
    // Décocher l'agent en cause suffit à débloquer ; un secret retiré d'un fichier ne se voit qu'en recommençant.
    const en = p.preparation ? bloques(p.preparation).filter((b) => b.cle === null || e.choix.includes(b.cle)) : [];
    if (en.length) {
      const plusieurs = en.length > 1;
      const quoi = en.every((b) => b.secret) ? "un secret" : "un texte qui ne doit pas sortir";
      return {
        ton: "mauvais",
        titre: "Rien n'est parti",
        detail: `${en.map((b) => b.nom).join(", ")} ${plusieurs ? "contiennent" : "contient"} ${quoi}. Retire-le ou décoche ${plusieurs ? "ces agents" : "cet agent"}, puis recommence.`,
        aCorriger: en.map((b) => ({ nom: b.cle === null ? null : b.nom, chemins: b.chemins })),
        bouton: encore,
      };
    }
    if (!p.preparation) return refus(p.error, "La préparation a échoué");
  }
  if (g && apres(g.quand, env?.quand, p?.quand)) {
    if (g.etat === "refuse" || g.etat === "erreur") return refus(g.raison);
    if (g.etat === "en_retard") return { ton: "attention", titre, detail: phrase(g.raison ?? "GitHub ne répond pas"), bouton: encore };
  } else if (env && apres(env.quand, p?.quand)) {
    if (env.etat === "refuse") return refus(env.raison);
    if (env.etat === "en_retard") return { ton: "attention", titre, detail: phrase(env.raison ?? "GitHub ne répond pas"), bouton: encore };
  }
  const envoyes = [env, g].filter((x) => x?.etat === "ok" || x?.etat === "rien").map((x) => x!.quand).sort();
  const dernier = envoyes.length ? `Dernier envoi ${quandDit(envoyes.at(-1)!, maintenant)}` : "Jamais envoyé";
  const ou = `Dans ${titre}, ton dépôt privé.`;
  return { ton: "neutre", titre: dernier, detail: partent ? ou : `${ou} Choisis au moins un agent.`, bouton: envoyer };
}

const phrase = (raison: string, s = raisonDite(raison)) => s.charAt(0).toUpperCase() + s.slice(1).replace(/\.?$/, ".");

/** Peut-on ouvrir la fenêtre d'envoi après cette préparation, et sinon pourquoi. */
export function envoiPossible(r: SauvegardeResultat | null, fenetre: SauvegardeEtat["fenetre"]): { ok: true; arbre: string | null } | { ok: false; pourquoi: string } {
  if (fenetre === "impossible") return { ok: false, pourquoi: "Pas encore possible depuis ce poste." };
  // Ce qui part ne se saura qu'une fois GitHub relu : la fenêtre a l'accès, elle prépare et le montre.
  if (r?.code === TETE_REQUISE) return { ok: true, arbre: null };
  if (!r || !r.preparation?.go) return { ok: false, pourquoi: r?.error ?? "Rien n'est préparé." };
  if (r.preparation.bloque.length) return { ok: false, pourquoi: "Le contrôle a bloqué : rien n'est commité." };
  if (!r.ok) return { ok: false, pourquoi: r.error ?? "La préparation a échoué." };
  if (!r.preparation.arbre) return { ok: false, pourquoi: "Le paquet installé ne rend pas encore ce qui part (il faut la 1.3.0)." };
  return { ok: true, arbre: r.preparation.arbre };
}
