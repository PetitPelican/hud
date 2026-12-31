// Le mode Atelier, rangé par tâches (forme de Designer, lot 2 du 28/12, validée par l'humain) :
// sept entrées et « Avancé » en bas, l'agent pour objet, et l'accueil qui dit ce qui attend un
// geste. Ici les règles et les phrases, sans React. Aucun nom de commande, de fichier ni de
// vérification dans ce qui s'affiche : le nom technique va dans `technique`, montré au survol.
import type { AgentContextOverride, HarnaisAgentStatus, HarnaisParcours, MonitoringReport, ProviderId, SauvegardeInventaire, SauvegardeUnite } from "../../../../packages/protocol/src/index.ts";
import { etatVerif, heureCourte, ilYA, instant, resumeMonitoring } from "./monitoring.ts";
import type { LigneSante } from "./sante.ts";

// ── Les pages ─────────────────────────────────────────────────────────────────

export type Entree =
  | "accueil"
  | "agents"
  | "outils"
  | "modeles"
  | "consommation"
  | "sauvegarde"
  | "entretien"
  | "avance"
  // Les pages qu'on ouvre depuis une entrée.
  | "agent"
  | "regles"
  | "abonnements"
  | "choisir-savoir"
  | "choisir-outils"
  | "automatismes"
  | "roles"
  | "gestes"
  | "depots"
  | "mesures";

export type Page = { titre: string; phrase: string; parent?: Entree };

/** Ce que dit chaque page : son nom, à quoi elle sert, et celle d'où l'on vient. */
export const PAGES: Readonly<Record<Entree, Page>> = {
  accueil: { titre: "Accueil", phrase: "Ce qui demande ton attention, et ce que tu peux faire ici." },
  agents: { titre: "Agents", phrase: "Ouvre un agent pour voir ce qu'il sait et régler comment il travaille." },
  outils: { titre: "Outils", phrase: "Ce que tes agents savent faire." },
  modeles: { titre: "Modèles", phrase: "Compare la qualité, la vitesse et le prix, effort par effort." },
  consommation: { titre: "Consommation", phrase: "Ce que chaque agent dépense, en jetons." },
  sauvegarde: { titre: "Sauvegarde", phrase: "Une copie de tes agents et de leur mémoire, dans un dépôt privé à toi." },
  entretien: { titre: "Entretien", phrase: "HUD vérifie que tes agents tournent bien." },
  avance: { titre: "Avancé", phrase: "Pour comprendre ou régler plus finement. Rien ici n'est nécessaire au quotidien." },
  agent: { titre: "Agent", phrase: "", parent: "agents" },
  regles: { titre: "Règles communes", phrase: "Ce que tous tes agents lisent avant de travailler.", parent: "agents" },
  abonnements: { titre: "Abonnements", phrase: "Quel abonnement fait travailler chaque agent, et en changer plusieurs d'un coup.", parent: "agents" },
  "choisir-savoir": { titre: "De quel agent ?", phrase: "Choisis l'agent dont tu veux changer les consignes ou la mémoire.", parent: "accueil" },
  "choisir-outils": { titre: "À quel agent ?", phrase: "Choisis l'agent dont tu veux changer les outils.", parent: "accueil" },
  automatismes: { titre: "Automatismes", phrase: "Ce qui se déclenche tout seul pendant qu'un agent travaille.", parent: "avance" },
  roles: { titre: "Autres réglages", phrase: "Comment HUD montre et range les sessions de tes agents.", parent: "agents" },
  gestes: { titre: "Gestes répétés", phrase: "Ce que tes agents refont souvent, et qui pourrait devenir un outil.", parent: "avance" },
  depots: { titre: "Dépôts de code", phrase: "Les dossiers de code de ce poste et ce qui n'est pas enregistré.", parent: "avance" },
  mesures: { titre: "Mesures", phrase: "Le détail par agent : versions, erreurs, lenteurs, poids des outils.", parent: "avance" },
};

/** Le sommaire : sept entrées, puis « Avancé », tout en bas. */
export const SOMMAIRE: readonly { id: Entree; mot: string }[] = [
  { id: "accueil", mot: "Ce qui demande ton attention" },
  { id: "agents", mot: "Ce qu'ils savent, comment ils travaillent" },
  { id: "outils", mot: "Ce que tes agents savent faire" },
  { id: "modeles", mot: "Comparer et choisir" },
  { id: "consommation", mot: "Ce que tes agents dépensent" },
  { id: "sauvegarde", mot: "Une copie en lieu sûr" },
  { id: "entretien", mot: "Vérifier et mettre à jour" },
  { id: "avance", mot: "Automatismes, dépôts, mesures" },
];

/** Le repère que l'aide éclaire sur l'entrée du sommaire. */
export const aideDe = (e: Entree): string | undefined => (e === "accueil" ? undefined : `atelier-${e}`);

export const AVANCE: readonly Entree[] = ["automatismes", "gestes", "depots", "mesures"];

/** L'entrée du sommaire à marquer quand cette page est ouverte. */
export function entreeDuSommaire(e: Entree): Entree {
  return PAGES[e].parent ?? e;
}

/** Les quinze pages d'avant le 28/12 : une entrée gardée sur l'appareil retrouve celle qui l'a remplacée. */
const AVANT: Readonly<Record<string, Entree>> = {
  ensemble: "accueil",
  memoire: "agents",
  profils: "agents",
  consignes: "agents",
  parc: "agents",
  skills: "outils",
  connecteurs: "outils",
  hooks: "automatismes",
  veilleur: "gestes",
  sante: "entretien",
  monitoring: "entretien",
  maj: "entretien",
  // Sans l'agent choisi, sa page n'a rien à montrer.
  agent: "agents",
};

export function lireEntree(v: unknown): Entree {
  if (typeof v !== "string") return "accueil";
  return (Object.hasOwn(AVANT, v) ? AVANT[v] : Object.hasOwn(PAGES, v) ? (v as Entree) : undefined) ?? "accueil";
}

// ── Les agents ────────────────────────────────────────────────────────────────

export function teamOf(cwd: string): string | null {
  const parts = cwd.replace(/\\/g, "/").split("/").filter(Boolean);
  return parts.length >= 3 && parts[parts.length - 2]!.toLowerCase() === "agents" ? parts[parts.length - 3]! : null;
}

export function normPath(p: string): string {
  return p.replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase();
}

/** Ce qu'un agent affiche de son nom : dans son équipe, « QA » suffit. */
export function nomCourt(a: { name: string; cwd: string }): string {
  return teamOf(a.cwd) ? (a.cwd.replace(/[\\/]+$/, "").split(/[\\/]/).pop() ?? a.name) : a.name;
}

/**
 * Les agents, les seuls d'abord puis chaque équipe, par nom. Le service dit ce qui en est un (`estAgent`) ; d'un
 * service d'avant, qui ne le dit pas, un dossier l'est s'il porte ses consignes.
 */
export function groupesAgents<A extends Pick<HarnaisAgentStatus, "name" | "cwd" | "hasClaudeMd" | "estAgent">>(agents: A[]): { nom: string; liste: A[] }[] {
  const seuls: A[] = [];
  const equipes = new Map<string, A[]>();
  for (const a of agents) {
    if (!(a.estAgent ?? a.hasClaudeMd)) continue;
    const t = teamOf(a.cwd);
    if (t) equipes.set(t, [...(equipes.get(t) ?? []), a]);
    else seuls.push(a);
  }
  const tri = (x: A, y: A) => nomCourt(x).localeCompare(nomCourt(y), "fr");
  return [
    ...(seuls.length ? [{ nom: "Agents seuls", liste: seuls.sort(tri) }] : []),
    ...[...equipes].sort(([x], [y]) => x.localeCompare(y, "fr")).map(([nom, liste]) => ({ nom: `Équipe ${nom}`, liste: liste.sort(tri) })),
  ];
}

const PHRASE_MAX = 90;
const PARLE_A_LUI = /(?<![\p{L}])(tu|toi|te|t['’]|ton|ta|tes|vous|votre|vos)(?![\p{L}])/iu;

/**
 * Ce que fait un agent, en une ligne, tiré du début de ses consignes : la première phrase,
 * jusqu'aux deux-points, sans « Tu es X, ». Rien d'utilisable : son rôle. Une phrase qui parle
 * à l'agent (« Tu décides… ») ne le présente pas à l'humain : la ligne reste sans description.
 */
export function presentation(resume: string | undefined, role: HarnaisAgentStatus["profileClass"]): string {
  const repli = role === "conseiller" ? "Conseille, sans toucher au code" : role === "executant" ? "Fait le travail" : "Un agent de ce poste";
  const phrase = (resume ?? "").replace(/\s+/g, " ").trim().split(/\s:\s|[.!?](?:\s|$)|\s—\s/)[0]!;
  const court = phrase.replace(/^Tu es [^,]{1,40}, /, "").replace(/^Tu es /, "").replace(/^Tu tiens /, "Tient ").replace(/[,;…\s]+$/, "");
  if (court.length < 4 || /^consignes actives$/i.test(court)) return repli;
  if (PARLE_A_LUI.test(court)) return "";
  const maj = majuscule(court);
  if (maj.length <= PHRASE_MAX) return maj;
  const coupe = maj.slice(0, PHRASE_MAX);
  return coupe.slice(0, Math.max(coupe.lastIndexOf(" "), 40)).replace(/[,;\s]+$/, "") + "…";
}

export type EtatAgent = { ton: "ok" | "accent" | "muted"; mot: string };
export function etatAgent(s: { status: string } | null): EtatAgent {
  if (s?.status === "running") return { ton: "ok", mot: "Au travail" };
  if (s?.status.startsWith("waiting")) return { ton: "accent", mot: "T'attend" };
  return { ton: "muted", mot: "Au repos" };
}

const pl = (n: number, mot: string) => `${n} ${mot}${n > 1 ? "s" : ""}`;

/** « Son travail en cours » : l'étape de son parcours quand il en suit un. */
export function phraseTravail(p: HarnaisParcours | null, notes: number): string {
  if (p && p.total > 0) return p.done >= p.total ? `Ses ${pl(p.total, "étape")} sont finies.` : `Étape ${Math.min(p.done + 1, p.total)} sur ${p.total}${p.current ? `, ${sansPoint(p.current)}` : ""}.`;
  return notes ? `${pl(notes, "note")} sur ce qu'il fait.` : "Rien de noté pour l'instant.";
}

export function phraseOutilsAgent(actifs: number, total: number): string {
  return `${actifs === total ? `Tous, soit ${total}` : `${actifs} sur ${total}`}. Moins il en a, plus il est rapide.`;
}

/** Le nom lisible d'un document : son titre se lit, son fichier non. */
export function nomDocument(f: { name: string; relPath: string; shared?: boolean }): string {
  if (/^(CLAUDE|AGENTS|GEMINI)(\.local)?\.md$/i.test(f.name)) {
    const pour = /^AGENTS/i.test(f.name) ? " pour les autres services" : /^GEMINI/i.test(f.name) ? " pour Antigravity" : /local/i.test(f.name) ? " de ce poste" : "";
    return `${f.shared ? "Consignes de son équipe" : "Ses consignes"}${pour}`;
  }
  const nu = f.name.replace(/\.md$/i, "").replace(/[-_]+/g, " ").trim();
  return majuscule(nu);
}

/** « Longues conversations » d'un agent : la valeur héritée se dit « Automatique ». */
export type Resume = "auto" | "oui" | "non";
export function lireResume(o: AgentContextOverride | null | undefined): Resume {
  return o?.autoCompact === true ? "oui" : o?.autoCompact === false ? "non" : "auto";
}
/** Change ce seul réglage de l'agent ; une exception devenue vide disparaît. */
export function ecrireResume(o: AgentContextOverride | null | undefined, v: Resume): AgentContextOverride | null {
  const { autoCompact: _avant, ...reste } = o ?? {};
  const n: AgentContextOverride = v === "auto" ? reste : { ...reste, autoCompact: v === "oui" };
  return Object.values(n).some((x) => x !== undefined) ? n : null;
}

/** La copie de cet agent : la sienne, ou celle de son équipe ; `null` s'il n'est pas à l'inventaire. */
export function uniteDe(inv: SauvegardeInventaire | null | undefined, cwd: string): { unite: SauvegardeUnite; sienne: boolean } | null {
  const c = normPath(cwd);
  const sienne = inv?.unites.find((u) => normPath(u.dossier) === c);
  if (sienne) return { unite: sienne, sienne: true };
  const equipe = inv?.unites.find((u) => u.sorte === "equipe" && c.startsWith(normPath(u.dossier) + "/"));
  return equipe ? { unite: equipe, sienne: false } : null;
}

// ── Ce qui attend un geste ────────────────────────────────────────────────────

/** Rouge et ambre attendent un clic, et comptent dans les pastilles. Gris, en cours et fait ne demandent rien. */
export type Ton = "bad" | "accent" | "muted" | "cours" | "fait";
export const attendUnClic = (p: Point): boolean => p.ton === "bad" || p.ton === "accent";
export type Fait =
  | { quoi: "session"; id: string }
  | { quoi: "page"; entree: Entree }
  | { quoi: "github" }
  | { quoi: "ecart"; nom: string; rang: number; quand: string }
  | { quoi: "verifier"; noms: string[] }
  | { quoi: "maj"; cwds: string[] }
  | { quoi: "redemarrer"; cwds: string[] };
/** Un point : ce qui se passe, ce que ça change, et le geste qui le règle, s'il y en a un d'ici. */
export type Point = { cle: string; ton: Ton; titre: string; phrase: string; geste: { texte: string; plein?: boolean; fait: Fait } | null; technique?: string; /** Une ligne sous la ligne de tête : un nom et son bouton. */ court?: true };

export function liste(noms: string[], max = 3): string {
  if (noms.length <= 1) return noms[0] ?? "";
  if (noms.length <= max) return `${noms.slice(0, -1).join(", ")} et ${noms.at(-1)}`;
  return `${noms.slice(0, max).join(", ")} et ${noms.length - max} autre${noms.length - max > 1 ? "s" : ""}`;
}

/** « 12 min », « 3 h », « 5 jours ». */
export function duree(ms: number): string {
  const min = Math.floor(ms / 60_000);
  if (min < 60) return `${Math.max(1, min)} min`;
  const h = Math.floor(min / 60);
  return h < 48 ? `${h} h` : `${Math.floor(h / 24)} jours`;
}

/** Les vérifications du paquet, dites simplement ; une nouvelle garde le libellé qu'il donne. */
const VERIFS: Readonly<Record<string, { libelle: string; accord: "" | "e" }>> = {
  versions: { libelle: "La version de chaque agent", accord: "e" },
  marche: { libelle: "La source des mises à jour", accord: "e" },
};
export const libelleVerif = (v: { nom: string; libelle: string }): string => VERIFS[v.nom]?.libelle ?? v.libelle;
/** « La source des mises à jour n'a pas été vérifiée… ». D'un libellé inconnu, on ne devine ni le genre ni le nombre. */
const verifDite = (v: { nom: string; libelle: string }, dit: (accord: string) => string): string => {
  const c = VERIFS[v.nom];
  return c ? `${c.libelle} ${dit(c.accord)}` : `${sansPoint(v.libelle)}, à vérifier de nouveau`;
};

/** Ces constats commencent par leur verbe : le nom de l'agent en est le sujet. */
const VERBE = /^(a|ont|est|sont|ne|sert|charge|utilise|garde|lit|perd|dépasse|attend|porte)\s|^n['’]/i;
/** Un constat du paquet en une phrase : « OPS a chargé deux fois le même outil ». « poste » n'est pas un agent. */
export function constatDit(agent: string, constat: string): string {
  const c = sansPoint(constat);
  if (agent === "poste") return majuscule(c);
  const nom = agentCourt(agent);
  if (VERBE.test(c)) return `${nom} ${minuscule(c)}`;
  return /^inscrit\s/i.test(c) ? `${nom} est ${minuscule(c)}` : `${nom}, ${minuscule(c)}`;
}

const majuscule = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);
/** Un sigle garde ses capitales. */
const minuscule = (t: string) => (/^\p{Lu}[\p{Lu}\d]/u.test(t) ? t : t.charAt(0).toLowerCase() + t.slice(1));
const sansPoint = (t: string) => t.trim().replace(/[.\s]+$/, "");
const agentCourt = (a: string) => a.replace(/[\\/]+$/, "").split(/[\\/]/).pop() || a;

export type Entretien = {
  points: Point[];
  /** Déjà demandés à un agent : on le montre, sans rien attendre de l'humain. */
  demandes: Point[];
  jamais: { nom: string; libelle: string }[];
  bons: { nom: string; libelle: string; quand: string }[];
  dernier: string | null;
};

/** Un écart nomme son agent « Projet/Agent », par son dossier, ou par son seul nom. */
function memeAgent(agent: string, cwd: string): boolean {
  const e = normPath(agent).split("/");
  const c = normPath(cwd).split("/").filter((x) => x !== "agents");
  const l = e.filter((x) => x !== "agents");
  return l.length <= c.length && l.every((x, i) => x === c[c.length - l.length + i]);
}

/**
 * Les vérifications du poste en phrases : ce qui est à corriger (écarts, puis à refaire), ce qui va bien.
 * `suivis` : les agents dont la version a déjà sa ligne sous « Mises à jour » ; elle ne se dit pas deux fois.
 */
export function entretien(rep: MonitoringReport | null, maintenant: number, suivis: string[] = []): Entretien {
  const out: Entretien = { points: [], demandes: [], jamais: [], bons: [], dernier: null };
  if (!rep) return out;
  const aRefaire: Point[] = [];
  for (const v of rep.liste) {
    const libelle = libelleVerif(v);
    const technique = `harnais verifie ${v.nom}`;
    const verifier = { texte: "Vérifier", fait: { quoi: "verifier" as const, noms: [v.nom] } };
    if (v.livree && rep.illisibles[v.nom] !== undefined) {
      aRefaire.push({ cle: "v:" + v.nom, ton: "accent", titre: verifDite(v, (e) => `n'a pas pu être vérifié${e}`), phrase: "Le dernier résultat ne se lit pas.", geste: verifier, technique: `${technique} : ${rep.illisibles[v.nom]}` });
      continue;
    }
    const r = rep.resultats[v.nom];
    const etat = etatVerif(v, r, maintenant);
    if (etat === "pas_livree") continue;
    if (!r || etat === "jamais") {
      out.jamais.push({ nom: v.nom, libelle });
      continue;
    }
    const t = instant(r.quand);
    const age = t === null ? null : maintenant - t;
    if (etat === "bon") out.bons.push({ nom: v.nom, libelle, quand: age === null ? "" : ilYA(age) });
    else if (etat === "mauvais" && r.ecarts.length > 0) {
      r.ecarts.forEach((e, i) => {
        if (v.nom === "versions" && suivis.some((c) => memeAgent(e.agent, c))) return;
        const cible = rep.cibles[v.nom]?.[i];
        const envoi = rep.envois[v.nom]?.[String(i)];
        const nom = agentCourt(cible?.nom ?? e.destinataire);
        const p: Point = {
          cle: `e:${v.nom}:${i}`,
          ton: "bad",
          titre: constatDit(e.agent, e.constat),
          phrase: envoi ? `Demandé à ${envoi.a} à ${heureCourte(envoi.at)}.` : `${majuscule(sansPoint(e.geste))}.${cible?.sessionId ? "" : ` Ouvre la session de ${nom} pour le lui demander.`}`,
          geste: !envoi && cible?.sessionId ? { texte: `Demander à ${nom}`, fait: { quoi: "ecart", nom: v.nom, rang: i, quand: r.quand } } : null,
          technique,
        };
        (envoi ? out.demandes : out.points).push(p);
      });
    } else {
      const titre = verifDite(v, (e) => (etat === "vieux" ? `n'a pas été vérifié${e} depuis ${duree(age ?? 0)}` : etat === "mauvais" ? `est à revoir` : `n'a pas pu être vérifié${e}`));
      const phrase = etat === "vieux" ? "Une vérification prend quelques secondes." : etat === "mauvais" ? "Le résultat est mauvais, sans dire pourquoi." : r.pas_mesure[0] ? `Pas mesuré : ${sansPoint(r.pas_mesure[0])}.` : "Le dernier passage n'a pas pu mesurer.";
      aRefaire.push({ cle: "v:" + v.nom, ton: etat === "mauvais" ? "bad" : "accent", titre, phrase, geste: verifier, technique });
    }
  }
  out.points.push(...aRefaire);
  const d = resumeMonitoring(rep, maintenant).dernier;
  out.dernier = d ? ilYA(maintenant - d.quand) : null;
  return out;
}

/** Ce que la mesure des agents a trouvé de cassé, une ligne par agent. La version a sa propre ligne, « jamais ouvert » n'est pas une panne. */
export function pointsSante(lignes: LigneSante[]): Point[] {
  return lignes.flatMap((l): Point[] => {
    const dit = [
      ...(l.battement === "muet" ? ["ses contrôles automatiques ne répondent plus"] : []),
      ...(l.erreurs.length ? [`${pl(l.erreurs.length, "erreur")} en 7 jours`] : []),
      ...(l.leurre.kind === "echec" ? ["un contrôle a échoué à l'essai"] : []),
    ];
    if (!dit.length) return [];
    return [{ cle: "s:" + l.key, ton: "bad", titre: `${l.nom} a un souci`, phrase: `${majuscule(liste(dit))}.`, geste: { texte: "Voir le détail", fait: { quoi: "page", entree: "mesures" } }, technique: l.alertes.join(" · ") }];
  });
}

// ── Mettre à jour ─────────────────────────────────────────────────────────────

type AgentMaj = Pick<HarnaisAgentStatus, "name" | "cwd" | "upToDate" | "harnaisVersion" | "harnaisDeclared" | "aRedemarrer" | "versionChargee" | "versionPrise" | "priseEnRetard">;
type Parc = { version: string | null; agents: AgentMaj[] } | null;
type SessionsVues = Record<string, { status: string; cwd?: string; archived?: boolean; kind?: string } | undefined>;
/**
 * Ce que l'écran suit lui-même : la file en cours, ce qui a raté et pourquoi, ce qui vient d'être fait, ce qui
 * redémarre, ce qui a redémarré, et les sessions reparties d'une conversation neuve, faute d'avoir pu rouvrir la leur.
 */
export type SuiviMaj = { maj: { cwds: string[]; fait: number } | null; echecs: Record<string, string>; faits: string[]; redemarre: string[]; relances: string[]; neuves: Record<string, string> };
export const SANS_SUIVI: SuiviMaj = { maj: null, echecs: {}, faits: [], redemarre: [], relances: [], neuves: {} };

/** Les sessions d'un agent qui travaillent ou attendent l'humain, l'ancienne version ou pas : on ne le redémarre pas. */
export function sessionsPrises(a: Pick<AgentMaj, "cwd" | "aRedemarrer">, sessions: SessionsVues): { id: string; attend: boolean }[] {
  const c = normPath(a.cwd);
  return Object.entries(sessions).flatMap(([id, s]) => {
    const sienne = a.aRedemarrer?.includes(id) || (s?.cwd !== undefined && !s.archived && s.kind !== "chat" && normPath(s.cwd) === c);
    return s && sienne && /^(running|waiting)/.test(s.status) ? [{ id, attend: s.status.startsWith("waiting") }] : [];
  });
}

/** La commande qui met à jour l'inscription générale du poste, que HUD ne touche pas. */
const MAJ_GENERALE = "claude plugin update harnais@atelier --scope user";

/**
 * Où en est la version d'un agent. `ancienne` : pas inscrite ; `prete` : inscrite, sa session tourne encore sur l'autre ;
 * `generale` : une inscription générale en retard passe devant celle de son dossier.
 */
export type EtatMaj = "ancienne" | "generale" | "cours" | "echec" | "prete" | "occupe" | "redemarre" | "faite" | "ajour";
export function etatMaj(a: AgentMaj, sessions: SessionsVues, m: SuiviMaj): EtatMaj {
  if (m.redemarre.includes(a.cwd)) return "redemarre";
  if (m.maj?.cwds.includes(a.cwd)) return "cours";
  if (a.priseEnRetard) return "generale";
  // Claude prend une autre inscription, à jour : mettre à jour celle du dossier ne changerait rien pour lui.
  if (a.upToDate === false && a.harnaisDeclared && !a.versionPrise) return m.echecs[a.cwd] === undefined ? "ancienne" : "echec";
  if (a.aRedemarrer?.length) return sessionsPrises(a, sessions).length ? "occupe" : "prete";
  return m.faits.includes(a.cwd) ? "faite" : "ajour";
}

/** Le nom court de chacun ; deux « OPS » de deux équipes gardent leur nom entier. */
function nomsMaj(agents: AgentMaj[]): (a: AgentMaj) => string {
  const n = new Map<string, number>();
  for (const a of agents) n.set(nomCourt(a), (n.get(nomCourt(a)) ?? 0) + 1);
  return (a) => (n.get(nomCourt(a)) === 1 ? nomCourt(a) : a.name);
}

const REPRISE = "Sa conversation va reprendre où elle en était.";
const PLUS_TARD = "Tu pourras le redémarrer quand il aura fini.";

/**
 * « Mises à jour » : ce qui se passe et le geste qui suit. D'abord ce qui se dit à plusieurs, puis une ligne par agent
 * à redémarrer, qui change sur place sans quitter son rang. Dès deux agents au repos, une ligne de tête les redémarre
 * tous ; `groupe` (l'accueil) n'a pas cette tête et les réunit au-delà de trois.
 */
export function misesAJour(h: Parc, sessions: SessionsVues, m: SuiviMaj, groupe = false): Point[] {
  if (!h?.version) return [];
  const la = `La ${h.version}`;
  const nom = nomsMaj(h.agents);
  const par = (e: EtatMaj) => h.agents.filter((a) => etatMaj(a, sessions, m) === e);
  const qui = (l: AgentMaj[]) => (l.length <= 3 ? liste(l.map(nom)) : `${l.length} agents`);
  const detail = (l: AgentMaj[], dit: (a: AgentMaj) => string | null) => l.map((a) => `${a.name} : ${dit(a) ?? "version inconnue"}`).join("\n");
  const out: Point[] = [];
  const cours = par("cours");
  if (m.maj && cours.length)
    out.push({ cle: "maj:cours", ton: "cours", titre: `Mise à jour de ${qui(cours)}`, phrase: `${cours.length > 3 ? `${m.maj.fait} sur ${cours.length}. ` : ""}Tes agents peuvent continuer à travailler.`, geste: null });
  const rates = par("echec");
  if (rates.length)
    out.push({
      cle: "maj:echec",
      ton: "bad",
      titre: rates.length === 1 ? `${nom(rates[0]!)} n'a pas pu être mis à jour` : `${qui(rates)} n'ont pas pu être mis à jour`,
      phrase: rates.length === 1 ? `Il garde la ${rates[0]!.harnaisVersion} et peut travailler.` : "Ils gardent leur version et peuvent travailler.",
      geste: { texte: "Réessayer", fait: { quoi: "maj", cwds: rates.map((a) => a.cwd) } },
      technique: detail(rates, (a) => m.echecs[a.cwd] ?? null),
    });
  const vieux = par("ancienne");
  if (vieux.length) {
    const versions = [...new Set(vieux.map((a) => a.harnaisVersion).filter(Boolean))];
    out.push({
      cle: "maj:ancienne",
      ton: "accent",
      titre: `${qui(vieux)} ${vieux.length === 1 ? "a" : "ont"} une ancienne version`,
      phrase: `${versions.length === 1 ? `${versions[0]}. ` : ""}${la} est disponible.`,
      // Une seule file à la fois : le bouton revient quand elle est finie.
      geste: m.maj ? null : { texte: vieux.length === 1 ? "Mettre à jour" : "Les mettre à jour", fait: { quoi: "maj", cwds: vieux.map((a) => a.cwd) } },
      technique: detail(vieux, (a) => a.harnaisVersion),
    });
  }
  const generales = par("generale");
  if (generales.length) {
    const prises = [...new Set(generales.map((a) => a.versionPrise))].join(" et ");
    out.push({
      cle: "maj:generale",
      ton: "accent",
      titre: "L'inscription générale du poste est en retard",
      phrase: `${qui(generales)} ${generales.length === 1 ? "prend" : "prennent"} la ${prises} : elle passe devant l'inscription du dossier, et redémarrer n'y changera rien. À mettre à jour avec « ${MAJ_GENERALE} ».`,
      geste: null,
      technique: detail(generales, (a) => a.versionPrise ?? null),
    });
  }
  const relance = (a: AgentMaj) => m.relances.includes(a.cwd);
  const faits = par("faite").filter((a) => !relance(a));
  const utilise = (n: number) => `${n === 1 ? "Il utilise" : "Ils utilisent"} la ${h.version}.`;
  if (faits.length) out.push({ cle: "maj:faite", ton: "fait", titre: `${qui(faits)} ${faits.length === 1 ? "est" : "sont"} à jour`, phrase: utilise(faits.length), geste: null });

  const pretes = par("prete");
  const reunis = groupe && pretes.length > 3;
  const tete = !groupe && pretes.length > 1;
  if (reunis) out.push({ cle: "maj:pretes", ton: "accent", titre: `${pretes.length} agents sont à redémarrer`, phrase: `${la} est prête.`, geste: { texte: "Voir", fait: { quoi: "page", entree: "entretien" } } });
  if (tete)
    out.push({
      cle: "maj:pretes",
      ton: "accent",
      titre: `${pretes.length} agents sont à redémarrer`,
      phrase: "Leurs conversations reprennent. Ce qu'ils ont lancé en arrière-plan s'arrête.",
      geste: { texte: "Les redémarrer", fait: { quoi: "redemarrer", cwds: pretes.map((a) => a.cwd) } },
    });
  for (const a of h.agents) {
    const ligne = (ton: Ton, titre: string, phrase: string, geste: Point["geste"] = null, court = false) => out.push({ cle: "maj:" + a.cwd, ton, titre, phrase, geste, technique: a.cwd, ...(court ? { court: true as const } : {}) });
    const redemarrer: Point["geste"] = { texte: "Redémarrer", fait: { quoi: "redemarrer", cwds: [a.cwd] } };
    const etat = etatMaj(a, sessions, m);
    if (etat === "redemarre") ligne("cours", `${nom(a)} redémarre`, REPRISE);
    else if (etat === "prete" && tete) ligne("muted", nom(a), "", redemarrer, true);
    else if (etat === "prete" && !reunis) ligne("accent", `${nom(a)} est à redémarrer`, `${la} est prête. Sa conversation reprend. Ce qu'il a lancé en arrière-plan s'arrête.`, redemarrer);
    else if (etat === "occupe") {
      const attend = sessionsPrises(a, sessions).find((x) => x.attend);
      ligne("muted", `${nom(a)} ${attend ? "attend ta réponse" : "travaille"}`, `${la} est prête. ${PLUS_TARD}`, attend ? { texte: "Répondre", fait: { quoi: "session", id: attend.id } } : null);
    } else if (etat === "faite" && relance(a)) {
      const neuve = m.neuves[a.cwd];
      if (neuve) ligne("fait", `${nom(a)} est à jour, dans une nouvelle conversation`, "L'ancienne n'a pas pu reprendre. Tu peux toujours la relire.", { texte: "Ouvrir la session", fait: { quoi: "session", id: neuve } });
      else ligne("fait", `${nom(a)} est à jour`, utilise(1));
    }
  }
  return out;
}

/** Les agents qui ont une ligne sous « Mises à jour », quel que soit son état. */
export const suivisMaj = (h: Parc, sessions: SessionsVues, m: SuiviMaj): string[] => (h?.agents ?? []).filter((a) => etatMaj(a, sessions, m) !== "ajour").map((a) => a.cwd);

/** La ligne « Version » de la page d'un agent, dans les mêmes états. `ton` à `null` : rien à signaler. */
export function versionAgent(a: AgentMaj, version: string | null, sessions: SessionsVues, m: SuiviMaj): Omit<Point, "ton"> & { ton: Ton | null } {
  const dit = (ton: Ton | null, phrase: string, geste: Point["geste"] = null, technique?: string) => ({ cle: "version", ton, titre: "Version", phrase, geste, technique });
  if (!a.harnaisVersion) return dit(null, "Cet agent n'a pas d'outils partagés.");
  const maj = (texte: string): Point["geste"] => (m.maj ? null : { texte, fait: { quoi: "maj", cwds: [a.cwd] } });
  switch (etatMaj(a, sessions, m)) {
    case "cours":
      return dit("cours", `Mise à jour vers la ${version}. Il peut continuer à travailler.`);
    case "redemarre":
      return dit("cours", `Il redémarre. ${REPRISE}`);
    case "echec":
      return dit("bad", `La mise à jour n'a pas abouti. Il garde la ${a.harnaisVersion} et peut travailler.`, maj("Réessayer"), m.echecs[a.cwd]);
    case "generale":
      return dit("accent", `Il prend la ${a.versionPrise}, pas la ${a.harnaisVersion} inscrite pour son dossier : l'inscription générale du poste est en retard et passe devant. Redémarrer n'y changera rien. À mettre à jour avec « ${MAJ_GENERALE} ».`);
    case "ancienne":
      return dit("accent", `${a.harnaisVersion}. La ${version} est disponible.`, maj("Mettre à jour"));
    case "prete":
      return dit("accent", `${a.versionChargee ? `Il tourne sur la ${a.versionChargee}. ` : ""}La ${a.versionPrise ?? a.harnaisVersion} est prête. Redémarrer arrête ce qu'il a lancé en arrière-plan.`, { texte: "Redémarrer", fait: { quoi: "redemarrer", cwds: [a.cwd] } });
    case "occupe":
      return dit("muted", `La ${a.harnaisVersion} est prête. À redémarrer quand il aura fini.`);
    case "faite":
      return dit("fait", m.neuves[a.cwd] ? `${a.harnaisVersion}, à jour, dans une nouvelle conversation. L'ancienne n'a pas pu reprendre.` : `${a.harnaisVersion}, à jour.`);
    case "ajour":
      return dit(null, a.versionPrise ? `${a.versionPrise}, à jour (inscription générale du poste).` : `${a.harnaisVersion}, à jour.`);
  }
}

/** La ligne « Gardes » de la page d'un agent : là seulement quand Claude ne les chargerait pas. */
export function gardesAgent(a: Pick<HarnaisAgentStatus, "gardesManquantes">, moteur: ProviderId): (Omit<Point, "ton"> & { ton: Ton }) | null {
  if (!a.gardesManquantes || moteur !== "claude") return null;
  return { cle: "gardes", ton: "accent", titre: "Gardes", phrase: "Pas actives dans son dossier : Claude n'y charge ni le briefing ni les protections du harnais.", geste: null };
}

type SessionLue = { id: string; title: string; status: string; archived?: boolean; updatedAt: number };
/** `ailleurs` : le système du poste ne sait pas encore envoyer ; `null` tant qu'on ne sait pas. */
export type Copie = { jamais: boolean; github: "relie" | "a-relier" | "ailleurs" } | null;

/** « À faire », sur l'accueil : qui attend une réponse, ce qui est à corriger, la copie qui manque. */
export function aFaire(x: { maintenant: number; sessions: SessionLue[]; questions: Record<string, string | undefined>; entretien: Point[]; maj?: Point[]; copie: Copie }): Point[] {
  const out: Point[] = [];
  const attendent = x.sessions.filter((s) => !s.archived && (s.status === "waiting_question" || s.status === "waiting_permission")).sort((a, b) => a.updatedAt - b.updatedAt);
  attendent.forEach((s, i) => {
    const q = x.questions[s.id];
    const depuis = `Depuis ${duree(x.maintenant - s.updatedAt)}.`;
    out.push({
      cle: "q:" + s.id,
      ton: "accent",
      titre: s.status === "waiting_question" ? `${s.title} te pose une question` : `${s.title} attend ton accord`,
      phrase: q ? `« ${q} » ${depuis}` : depuis,
      geste: { texte: "Répondre", plein: i === 0, fait: { quoi: "session", id: s.id } },
    });
  });
  if (x.entretien.length === 1) out.push(x.entretien[0]!);
  else if (x.entretien.length > 1)
    out.push({ cle: "entretien", ton: x.entretien.some((p) => p.ton === "bad") ? "bad" : "accent", titre: `${x.entretien.length} points à corriger`, phrase: x.entretien.slice(0, 2).map((p) => `${sansPoint(p.titre)}.`).join(" "), geste: { texte: "Voir", fait: { quoi: "page", entree: "entretien" } } });
  // Chaque mise à jour garde sa ligne et son bouton ; ce qui n'attend ni clic ni patience reste dans « Entretien ».
  out.push(...(x.maj ?? []).filter((p) => p.ton !== "muted"));
  if (x.copie?.jamais)
    out.push({
      cle: "copie",
      ton: "accent",
      titre: "Tes agents ne sont pas sauvegardés",
      phrase: x.copie.github === "ailleurs" ? "Choisis déjà quoi garder : GitHub ne se connecte pas encore depuis ce poste." : "Si ce poste tombe en panne, leur mémoire est perdue.",
      geste: x.copie.github === "ailleurs" || x.copie.github === "relie" ? { texte: "Choisir quoi garder", fait: { quoi: "page", entree: "sauvegarde" } } : { texte: "Se connecter à GitHub", fait: { quoi: "github" } },
    });
  return out;
}

/** Le dernier « À faire » lu, gardé par poste : l'accueil le remontre en s'ouvrant, et rien ne bouge sous le doigt. */
const cleAFaire = (hote: string | null) => `cockpit:a-faire:${hote ?? "local"}`;
type Garde = Pick<Storage, "getItem" | "setItem">;
export function dernierAFaire(hote: string | null, s: Garde = localStorage): Point[] | null {
  try {
    const l: unknown = JSON.parse(s.getItem(cleAFaire(hote)) ?? "null");
    return Array.isArray(l) && l.every((p) => p && typeof p.cle === "string" && typeof p.titre === "string" && typeof p.phrase === "string") ? (l as Point[]) : null;
  } catch {
    return null; // stockage refusé ou illisible : l'accueil dit qu'il lit
  }
}
export function garderAFaire(hote: string | null, points: Point[], s: Garde = localStorage): void {
  try {
    s.setItem(cleAFaire(hote), JSON.stringify(points));
  } catch {
    /* stockage plein ou refusé : l'accueil relira */
  }
}

// ── Les outils ────────────────────────────────────────────────────────────────

/** Les outils du paquet, dits simplement ; un nouveau garde le nom et la phrase qu'il donne. */
const OUTILS: Readonly<Record<string, { titre: string; phrase: string }>> = {
  ecart: { titre: "Comparer deux captures", phrase: "Montre ce qui a changé entre deux images." },
  pbi: { titre: "Lire un rapport", phrase: "Retrouve où sert un chiffre dans un rapport." },
  parcours: { titre: "Suivre un parcours", phrase: "Lit l'étape en cours et range ce qui est fini." },
  menage: { titre: "Faire le ménage", phrase: "Repère les fichiers qui se recréent tout seuls et prennent de la place." },
  curateur: { titre: "Trier la mémoire", phrase: "Repère les notes utiles, oubliées ou démenties." },
};
export const outilDit = (t: { id: string; name: string; summary: string }): { titre: string; phrase: string } => (Object.hasOwn(OUTILS, t.id) ? OUTILS[t.id]! : { titre: t.name, phrase: t.summary });

/** Ce qu'on écrit dans la saisie de l'agent choisi : une compétence par sa commande, un outil par une demande. */
export function texteUtiliser(commande: string): string {
  const base = commande.split(" · ").find((c) => c.trim().startsWith("/"))?.trim().split(/\s+/)[0];
  if (base) return base + " ";
  const mots: string[] = [];
  for (const m of commande.split(" · ")[0]!.trim().split(/\s+/)) {
    // « carte | cherche » : un choix de l'outil, que l'agent fera.
    if (m === "|") mots.pop();
    if (/^[-[|<]/.test(m) || /^[A-ZÀ-Ý]/.test(m)) break;
    mots.push(m);
  }
  return `Utilise « ${mots.join(" ")} » pour `;
}

/** Ce que HUD ne sait ni lire ni régler chez OpenCode, dit à l'écran. */
export const HORS_HUD = {
  services: "HUD ne lit pas les services branchés d'OpenCode : règle-les dans OpenCode.",
  extensions: "HUD ne voit ni n'allume les extensions d'OpenCode : règle-les dans OpenCode.",
} as const;

/** Un même service branché à plusieurs endroits ne fait qu'une ligne. */
export function servicesBranches(c: { name: string; provider: string; scope: string; transport: string }[]): { nom: string; phrase: string; technique: string }[] {
  const par = new Map<string, typeof c>();
  for (const x of c) par.set(x.name, [...(par.get(x.name) ?? []), x]);
  return [...par]
    .sort(([a], [b]) => a.localeCompare(b, "fr"))
    .map(([nom, l]) => {
      // Branché pour tous les services, ou pour chacun d'eux : inutile de les nommer.
      const qui = l.some((x) => x.provider !== "claude" && x.provider !== "antigravity") ? [] : [...new Set(l.map((x) => (x.provider === "antigravity" ? "Antigravity" : "Claude")))].sort();
      const agents = qui.length ? `tes agents ${liste(qui)}` : "tous tes agents";
      return { nom, phrase: `Pour ${agents}${l.some((x) => x.scope !== "project") ? "" : ", dans ce projet"}.`, technique: [...new Set(l.map((x) => x.transport))].join(", ") };
    });
}

/** Chaque mot cherché se trouve dans le nom, la phrase ou le nom technique. */
export function trouve(recherche: string, ...textes: (string | undefined)[]): boolean {
  const t = textes.join(" ").toLowerCase();
  return recherche.toLowerCase().split(/\s+/).filter(Boolean).every((m) => t.includes(m));
}
