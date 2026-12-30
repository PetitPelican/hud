// La file d'attente vue par l'humain : ses messages, ligne à ligne ; ceux des agents, en un seul bloc qu'on déplie
// (demandé le 22/12 : « un gros message pour tous les agents » ; forme de Designer).
import type { From, Queued } from "./timeline.ts";

export type FilePartagee = {
  /** Les messages de l'humain, dans l'ordre ; `rang` est leur place dans toute la file (pour la réordonner). */
  humains: { q: Queued; rang: number }[];
  /** Les messages d'agents, informations comprises, dans leur ordre d'arrivée. */
  agents: Queued[];
  /** Les auteurs du bloc, chacun une fois. */
  auteurs: From[];
  /** « avec #1 » quand le bloc part avec le premier message de l'humain, sinon vide. */
  avec: string;
  /** Quand le bloc part, dit comme le service le fait. */
  quand: string;
  /** Que des informations : rien n'est bloqué, elles attendent le prochain tour de l'agent. Le nom du bloc le dit. */
  nom: string;
};

/**
 * Le service fait partir le premier message de l'humain avec tous les messages d'agents (sauf informations, qui
 * suivent n'importe quel tour). Sans lui, les agents partent seuls en fin de tour, ou à la reprise de la file ;
 * des informations seules aussi, sauf celles qui ne réveillent personne.
 */
export function partagerFile(queued: Queued[], paused: boolean): FilePartagee {
  const humains: FilePartagee["humains"] = [];
  const agents: Queued[] = [];
  const auteurs: From[] = [];
  queued.forEach((q, rang) => {
    if (!q.from) return void humains.push({ q, rang });
    agents.push(q);
    if (!auteurs.some((a) => a.id === q.from!.id)) auteurs.push(q.from);
  });
  const tete = queued.find((q) => !q.info);
  const avecHumain = Boolean(tete && !tete.from);
  const partants = prochainDepart(queued).size;
  const groupe = partants > 1;
  const quand = avecHumain
    ? groupe
      ? partants === humains.length
        ? "partent avec tes messages"
        : "partent avec tes messages cochés"
      : "partent juste après #1"
    : agents.every((q) => q.muet)
      ? "à lire à son prochain tour, sans le réveiller"
      : paused
        ? "partent à la reprise de la file"
        : "partent à la fin du tour";
  const infos = agents.length > 0 && agents.every((q) => q.info);
  const s = agents.length > 1 ? "s" : "";
  const nom = infos ? `${agents.length} message${s} pour information` : `${agents.length} message${s} d'agent${s}`;
  return { humains, agents, auteurs, nom, avec: avecHumain ? (groupe && partants === humains.length ? "avec tout" : "avec #1") : "", quand };
}

/** Une commande de l'humain (/compact, /review…) part toujours seule : elle n'a pas de case. */
export const estCommande = (q: Queued): boolean => !q.from && q.text.trimStart().startsWith("/");

/** Une compaction : le service la met en tête de la file, devant tout ce qui attend. */
export const estCompaction = (q: Queued): boolean => !q.from && /^\/compact(?:\s|$)/i.test(q.text.trim());

/**
 * Les messages de l'humain qui partent au prochain tour, comme le service le fait : le premier mène ; coché, il emporte
 * les autres cochés jusqu'à la première commande ; décoché, ou commande, il part seul.
 */
export function prochainDepart(queued: Queued[]): Set<string> {
  const siens = queued.filter((q) => !q.from && !q.info);
  const mene = siens[0];
  if (!mene) return new Set();
  if (mene.seul || estCommande(mene)) return new Set([mene.queueId]);
  const commande = siens.findIndex(estCommande);
  return new Set((commande < 0 ? siens : siens.slice(0, commande)).filter((q) => !q.seul).map((q) => q.queueId));
}

/** L'en-tête de la file : combien de messages de l'humain partent ensemble au prochain tour, dit dès deux. */
export function annonceGroupe(queued: Queued[]): string {
  const n = prochainDepart(queued).size;
  return n >= 2 ? `${n} partent ensemble` : "";
}

/** La même annonce au téléphone, où la place manque : « 2 ensemble ». */
export const annonceCourte = (queued: Queued[]): string => annonceGroupe(queued).replace(" partent", "");

/**
 * La hauteur que la file ouverte garde quand la place manque, pour rester lisible et se faire défiler : l'en-tête et
 * deux lignes, ou une seule quand elle n'en a qu'une. Deux lignes réservées pour une seule laissaient un vide dessous.
 */
export function hauteurMinFile(lignes: number): string {
  return lignes === 0 ? "min-h-9" : lignes === 1 ? "min-h-[4.75rem]" : "min-h-[7.5rem]";
}
