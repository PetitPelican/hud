// L'auteur d'un message que l'humain n'a pas écrit : la même marque au fil et dans la file d'attente.
import type { From } from "../lib/timeline.ts";

/**
 * Flèche qui monte pour le rapport d'une fille, bulle pour le message d'une session de la famille, « i » cerclé
 * pour une information (elle ne lance pas de tour ; forme de Designer, 22/12).
 */
export function IconeAuteur({ kind, size = 14, info = false }: { kind: From["kind"]; size?: number; info?: boolean }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" aria-hidden className="shrink-0">
      {info ? (
        <>
          <circle cx="8" cy="8" r="5.6" fill="none" stroke="currentColor" strokeWidth="1.4" />
          <path d="M8 7.4v3.6" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
          <circle cx="8" cy="5.1" r="0.55" fill="currentColor" stroke="currentColor" strokeWidth="0.5" />
        </>
      ) : kind === "report" ? (
        <path d="M8 13V3M4 7l4-4 4 4" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
      ) : (
        <path d="M2.5 4.5h11v7h-6l-3 2v-2h-2z" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" />
      )}
    </svg>
  );
}

/** « Message de » ou « Rapport de », selon ce que la session a envoyé. */
export const libelleAuteur = (kind: From["kind"]) => (kind === "report" ? "Rapport de" : "Message de");

/** L'infobulle d'une information en file : ce qu'elle est, et ce qu'elle ne fait pas. */
export const titreInformation = (title: string) => `Information de ${title} · ne lance pas de tour, part avec le prochain`;

/** Dans la file d'attente : une étiquette avec l'icône et le nom de la session qui a écrit. Sans auteur, c'est l'humain. */
export function EtiquetteAuteur({ from, info = false }: { from: From; info?: boolean }) {
  return (
    <span
      title={info ? titreInformation(from.title) : `${libelleAuteur(from.kind)} ${from.title}`}
      data-auteur={info ? "info" : from.kind}
      className="inline-flex max-w-40 shrink-0 items-center gap-1 rounded-md bg-surface px-1.5 py-0.5 text-2xs font-medium text-muted ring-1 ring-line"
    >
      <IconeAuteur kind={from.kind} size={12} info={info} />
      <span className="truncate">{from.title}</span>
    </span>
  );
}
