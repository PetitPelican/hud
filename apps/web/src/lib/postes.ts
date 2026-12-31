// La vue « Tous » : un bloc par poste dans la barre de gauche (forme de Designer, 30/12/2026). Ici, la logique seule ;
// le lien avec chaque poste est dans postes-magasin.ts.
import type { EtatReseau } from "../../../../packages/protocol/src/reseau.ts";
import type { Project, Section, ServerMessage, SessionSummary } from "../../../../packages/protocol/src/index.ts";
import { coupureDeMaj, DIT_MAJ } from "./maj.ts";
import { direPoste, pointPoste, type CausePoste, type EtatPoste } from "./poste.ts";

/** La clé d'un poste : son identifiant, ou vide pour celui-ci. */
export const ICI = "";

/** Ce qu'on sait d'un poste. `lues` faux : rien encore reçu. `panne` : il ne répond pas, et depuis quand si on l'a su. */
export type Poste = {
  sessions: Record<string, SessionSummary>;
  sections: Section[];
  projects: Project[];
  lues: boolean;
  panne: { cause: CausePoste; detail: string; depuis: number | null } | null;
};

export const posteVide = (): Poste => ({ sessions: {}, sections: [], projects: [], lues: false, panne: null });

/** Le fil d'un poste, pour la liste seulement : jamais les fils de conversation. Rend le même objet si rien ne la touche. */
export function appliquer(p: Poste, m: ServerMessage): Poste {
  if (m.type === "session") return { ...p, sessions: { ...p.sessions, [m.session.id]: m.session } };
  if (m.type === "sessions") return { ...p, sessions: Object.fromEntries(m.sessions.map((s) => [s.id, s])) };
  if (m.type === "sections") return { ...p, sections: m.sections };
  return p;
}

/** La liste d'un poste muet : son état n'est plus sûr, aucune ligne n'annonce qu'un agent travaille ou attend. */
export const figer = (sessions: SessionSummary[]): SessionSummary[] => sessions.map((s) => ({ ...s, status: "idle" as const, sousAgents: 0, tasks: undefined, compactage: undefined }));

/** « 4 min », « 2 h » : depuis combien de temps. */
export function duree(depuis: number, maintenant: number): string {
  const min = Math.floor(Math.max(0, maintenant - depuis) / 60_000);
  if (min < 1) return "moins d'une minute";
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  return h < 48 ? `${h} h` : `${Math.floor(h / 24)} j`;
}

/** Le titre de la carte d'un poste qui ne s'ouvre pas : « ne répond plus » seulement quand c'est bien ça. */
export const titrePanne = (cause: CausePoste, nom: string, detail = "", maj = false): string => {
  if (maj && coupureDeMaj(cause)) return DIT_MAJ;
  return cause === "injoignable" || cause === "autre" || cause === "hors-ligne" ? `${nom} ne répond plus` : direPoste(cause, nom, detail).titre;
};

/** Ce qu'on dit d'un poste distant : il répond, il s'ouvre, il se tait, son réseau privé est éteint, ou pas encore demandé. */
export type LienPoste = "relie" | "ouverture" | "muet" | "eteint" | "inconnu";
export const MOT_LIEN: Record<LienPoste, string> = { relie: "Relié", ouverture: "Ouverture…", muet: "Muet", eteint: "Réseau éteint", inconnu: "" };
export const TON_LIEN: Record<LienPoste, string> = { relie: "bg-ok", ouverture: "bg-accent", muet: "bg-bad", eteint: "bg-muted", inconnu: "bg-muted/40" };

/** Un refus se dit « muet » ; un réseau privé que l'humain a éteint n'est pas une panne du poste. */
export const lienRefus = (cause: CausePoste): LienPoste => (cause === "reseau-eteint" ? "eteint" : "muet");

/** Le lien d'un poste : celui qu'on affiche se lit sur son fil, un bloc de « Tous » sur le sien, les autres sur la dernière sonde. */
export function lienPoste(o: { affiche: { poste: EtatPoste; reseau: EtatReseau["phase"] | null; connecte: boolean; coupe: boolean } | null; bloc?: Poste; sonde?: LienPoste }): LienPoste {
  if (o.affiche) {
    const { poste, reseau, connecte, coupe } = o.affiche;
    if (poste) return ({ eteint: "eteint", connexion: "ouverture", ouverture: "ouverture", echec: "muet" } as const)[pointPoste(poste, reseau)];
    return connecte ? "relie" : coupe ? "muet" : "ouverture";
  }
  if (o.bloc) return o.bloc.panne ? lienRefus(o.bloc.panne.cause) : o.bloc.lues ? "relie" : "ouverture";
  return o.sonde ?? "inconnu";
}

/**
 * Une section masquée sous « Tous les postes » (l'humain, 30/12/2026), et là seulement. `id` : « s: » et l'identifiant
 * d'une section, « g: » et le nom d'un dossier ; `nom` : le dernier connu, pour un poste qui ne répond pas.
 */
export type Masquee = { cle: string; id: string; nom: string };
export const estMasquee = (l: readonly Masquee[], cle: string, id: string): boolean => l.some((m) => m.cle === cle && m.id === id);
export const masquer = (l: readonly Masquee[], m: Masquee): Masquee[] => (estMasquee(l, m.cle, m.id) ? [...l] : [...l, m]);
export const demasquer = (l: readonly Masquee[], cle: string, id: string): Masquee[] => l.filter((m) => m.cle !== cle || m.id !== id);

/** Ce que « Masquées » propose, poste par poste : ni un poste retiré, ni une section supprimée depuis ; une section renommée porte son nouveau nom. */
export function masqueesVues(l: readonly Masquee[], hotes: readonly { id: string; name: string }[], postes: Record<string, Pick<Poste, "sections" | "lues">>): (Masquee & { poste: string })[] {
  return hotes.flatMap((h) =>
    l.flatMap((m) => {
      if (m.cle !== h.id) return [];
      const p = postes[h.id];
      const section = m.id.startsWith("s:") ? p?.sections.find((x) => "s:" + x.id === m.id) : undefined;
      if (p?.lues && m.id.startsWith("s:") && !section) return [];
      return [{ ...m, nom: section?.name ?? m.nom, poste: h.name }];
    }),
  );
}

/** L'adresse d'une demande à ce poste, celui affiché ou non. */
export const urlPoste = (cle: string, chemin: `/api/${string}`): string => (cle === ICI ? chemin : `/api/host/${encodeURIComponent(cle)}/${chemin.slice(5)}`);
