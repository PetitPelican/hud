// La section « À suivre », en haut de la liste : tout agent qui n'est pas au repos y monte, et retourne dans sa section
// quand il n'y a plus rien à en attendre (demandé le 29/12/2026 ; forme et règles de Designer).
import type { Project, Section, SessionSummary } from "../../../../packages/protocol/src/index.ts";
import { arretQuota, auTravail, etatListe } from "./etat.ts";
import { place, type Group } from "./groups.ts";
import { unread, type Seen } from "./seen.ts";

export type Etat = "question" | "accord" | "erreur" | "quota" | "fini" | "lu" | "travail" | "commande";

/** Les mots de chaque état, et leur couleur. */
export const MOTS: Record<Etat, { texte: string; ton: string }> = {
  question: { texte: "Te pose une question", ton: "text-accent-text" },
  accord: { texte: "Attend ton accord", ton: "text-accent-text" },
  erreur: { texte: "En erreur", ton: "text-bad" },
  quota: { texte: "Quota atteint", ton: "text-bad" },
  fini: { texte: "Fini, à relire", ton: "text-ink" },
  lu: { texte: "Lu", ton: "text-muted" },
  travail: { texte: "Au travail", ton: "text-muted" },
  commande: { texte: "Commande en cours", ton: "text-muted" },
};
/** Il attend l'humain : une question, un accord, une erreur, un quota atteint, un travail fini à relire. Lui seul est une carte, et compte dans la pastille. */
export const attendHumain = (e: Etat): boolean => !enCours(e) && e !== "lu";
/** Il avance sans l'humain : son tour, ou une commande lancée en arrière-plan, qui le réveillera à sa fin. */
const enCours = (e: Etat | undefined): boolean => e === "travail" || e === "commande";
/** Une question et un accord ont le même rang : ils attendent l'humain tous les deux. */
const RANG: Record<Etat, number> = { question: 0, accord: 0, erreur: 1, quota: 1, fini: 2, lu: 2, travail: 3, commande: 4 };

/** Le nom de la section dans les groupes repliés, gardés sur l'appareil : aucun dossier ne s'appelle ainsi. */
export const SUIVI_CLE = "@a-suivre";
/** Le pli des épinglés. */
export const EPINGLES_CLE = "@epingles";
/** Un agent au travail n'y monte qu'après ce délai : un court message entre agents ne le fait pas aller et venir. */
export const TRAVAIL_MS = 3000;
/** La souris qui vient de bouger sur la liste la retient ce temps-là : assez pour cliquer la ligne visée. */
export const SOURIS_CALME_MS = 1500;
/** Et jamais plus longtemps que ça, même si elle bouge encore : un agent qui part au travail doit monter sous les yeux de l'humain. */
export const TENUE_MAX_MS = 4000;
/** Une ligne lue part après le délai du double clic : plus tôt, le second clic ouvrirait la suivante, remontée dessous. */
export const DOUBLE_CLIC_MS = 500;
/** Quand la liste se remet à jour, si la souris n'y bouge plus ; `debut` : depuis quand elle est retenue. */
export const finTenue = (debut: number, geste: number): number => Math.min(geste + SOURIS_CALME_MS, debut + TENUE_MAX_MS);

/**
 * Ce que montre la liste retenue par la souris : l'ordre d'avant, les états de maintenant. Une ligne qui n'y a plus sa
 * place attend son départ en « Lu » : son état d'avant la referait passer pour non lue.
 */
export function etatsTenus(tenus: Record<string, Etat>, etats: Record<string, Etat>): Record<string, Etat> {
  const partis = Object.keys(tenus).filter((id) => !etats[id] && tenus[id] === "fini");
  return { ...tenus, ...etats, ...Object.fromEntries(partis.map((id) => [id, "lu" as const])) };
}

/** Combien d'agents au travail on montre avant « Afficher plus ». */
export const TRAVAIL_MONTRES = 5;

/** Qui est dans la section, et depuis quand travaillent ceux qui n'y sont pas encore. */
export type Suivi = { etats: Record<string, Etat>; attente: Record<string, number> };

/**
 * L'état suivant de la section. `suivi` nul : l'écran vient de s'ouvrir, un agent déjà au travail y est d'emblée.
 * `prochain` : quand il faudra regarder de nouveau, même si rien n'arrive. Rend le même objet quand rien ne change.
 */
export function avancer(suivi: Suivi | null, sessions: SessionSummary[], seen: Seen, ouvertes: (string | null)[], now: number): { suivi: Suivi; prochain: number | null } {
  const etats: Record<string, Etat> = {};
  const attente: Record<string, number> = {};
  const monter = (id: string, etat: Etat) => {
    const depuis = suivi?.attente[id] ?? now;
    if (!suivi || suivi.etats[id] || now - depuis >= TRAVAIL_MS) etats[id] = etat;
    else attente[id] = depuis;
  };
  for (const s of sessions) {
    const la = suivi?.etats[s.id];
    const etat = etatListe(s);
    if (etat === "waiting_question") etats[s.id] = "question";
    else if (etat === "waiting_permission") etats[s.id] = "accord";
    else if (etat === "error") etats[s.id] = "erreur";
    else if (auTravail(s)) monter(s.id, "travail");
    // Arrêté par son forfait : il reste là, même lu, tant que personne ne l'a relancé.
    else if (arretQuota(s)) etats[s.id] = "quota";
    // Fini : à relire ; ouvert, il est « Lu » sur-le-champ, et garde sa place tant que sa conversation est à l'écran.
    else if (etat === "idle" && unread(s, seen, false)) etats[s.id] = "fini";
    // Lu, mais ses essais tournent encore : il reprendra seul à leur fin. Une page servie, elle, reste allumée sans rien promettre.
    else if (etat === "idle" && s.tasks?.some((t) => t.kind !== "serve")) monter(s.id, "commande");
    else if (etat === "idle" && la && ouvertes.includes(s.id)) etats[s.id] = "lu";
  }
  const suite = suivi && memes(suivi.etats, etats) && memes(suivi.attente, attente) ? suivi : { etats, attente };
  const debuts = Object.values(attente);
  return { suivi: suite, prochain: debuts.length ? Math.min(...debuts) + TRAVAIL_MS : null };
}

function memes<T>(a: Record<string, T>, b: Record<string, T>): boolean {
  const cles = Object.keys(a);
  return cles.length === Object.keys(b).length && cles.every((k) => a[k] === b[k]);
}

/** L'ordre des lignes : ce qui attend l'humain, les erreurs, les finis, ceux qui travaillent ; par nom dans un état. */
export function ordreSuivi(etats: Record<string, Etat>, sessions: SessionSummary[], nom: (s: SessionSummary) => string): string[] {
  return sessions
    .filter((s) => etats[s.id])
    .map((s) => ({ id: s.id, rang: RANG[etats[s.id]!], nom: nom(s) }))
    .sort((a, b) => a.rang - b.rang || a.nom.localeCompare(b.nom, "fr", { sensitivity: "base", numeric: true }) || a.id.localeCompare(b.id))
    .map((x) => x.id);
}

/** Au-delà de cinq agents au travail, les suivants se replient ; le reste ne se cache jamais, ni la conversation ouverte. */
export function repliSuivi(ids: string[], etats: Record<string, Etat>, ouvertes: (string | null)[]): { montres: string[]; caches: number } {
  let n = 0;
  const montres = ids.filter((id) => !enCours(etats[id]) || ++n <= TRAVAIL_MONTRES || ouvertes.includes(id));
  return { montres, caches: ids.length - montres.length };
}

/** La section d'où vient une ligne, dite à droite de son état. */
export function origine(s: SessionSummary, sections: Section[], projects: Project[]): string {
  return sections.find((x) => x.id === s.sectionId)?.name ?? place(s.worktree?.origin ?? s.cwd, projects).group;
}

/** Les groupes restants, plus ceux dont tous les agents sont montés : ils gardent leur en-tête, à leur place. */
export function avecVides(ici: Group[], tous: Group[]): Group[] {
  return tous.map((g) => ici.find((x) => x.name === g.name) ?? { name: g.name, rows: [] }).concat(ici.filter((x) => !tous.some((g) => g.name === x.name)));
}
