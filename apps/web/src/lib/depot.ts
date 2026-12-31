// Le dépôt de chaque session, à l'écran : lu par le service, partagé par la ligne sous la saisie et l'onglet Git.
import { useEffect } from "react";
import { create } from "zustand";
import type { CommitDetail, DepotEcran, VueHistorique } from "../../../../packages/protocol/src/depot.ts";
import type { SessionSummary } from "../../../../packages/protocol/src/index.ts";
import { ecrireTexte, lireTexte } from "./brouillons.ts";
import { apresCommit, coches, type Choix } from "./depot-vue.ts";
import { useRelecture } from "./relecture.ts";
import { api, useStore } from "./store.ts";

/** Ce qu'un envoi emporte, tel que l'humain l'a sous les yeux. */
export type Montre = { distant: string; adresse: string; branche: string; head: string; base: string | null };

export function montreDe(d: DepotEcran): Montre | null {
  return d.distant && d.branche && d.head && d.envoi ? { distant: d.distant.nom, adresse: d.distant.adresse, branche: d.branche, head: d.head, base: d.envoi.base } : null;
}

/** `geste` : le chemin de la demande au service ; ceux du menu se disent tous « Geste refusé ». */
export type Refus = { geste: string; texte: string };

type Etat = {
  /** `null` : la lecture a échoué. */
  depots: Record<string, DepotEcran | null>;
  choix: Record<string, Choix>;
  messages: Record<string, string>;
  /** Le dernier geste refusé, et pourquoi, en clair. */
  refus: Record<string, Refus | null>;
  occupe: Record<string, boolean>;
  /** Entre un commit passé et ce qu'il y a à envoyer : « Pousser » le dit. */
  lecture: Record<string, boolean>;
  /** Le fichier que l'onglet Modifications doit montrer. */
  vise: string | null;
  /** Ce que le graphe montre, par session. */
  vue: Record<string, VueHistorique>;
};

export const PAGE = 60;
const VUE: VueHistorique = { vue: "toutes", combien: PAGE };
export const vueDe = (id: string): VueHistorique => useDepot.getState().vue[id] ?? VUE;

export const useDepot = create<Etat>(() => ({ depots: {}, choix: {}, messages: {}, refus: {}, occupe: {}, lecture: {}, vise: null, vue: {} }));

const base = (id: string) => `/api/sessions/${id}/depot`;

// La ligne sous la saisie et l'onglet lisent chacun : une réponse plus ancienne n'écrase jamais une plus récente.
let demandes = 0;
const posees: Record<string, number> = {};

export async function lire(id: string): Promise<DepotEcran | null> {
  const n = ++demandes;
  const v = vueDe(id);
  const d = await api<DepotEcran>(`${base(id)}?vue=${v.vue}&combien=${v.combien}`).catch(() => null);
  if (n < (posees[id] ?? 0)) return useDepot.getState().depots[id] ?? null;
  posees[id] = n;
  useDepot.setState((s) => ({ depots: { ...s.depots, [id]: d } }));
  return d;
}

export function montrerHistorique(id: string, patch: Partial<VueHistorique>): Promise<unknown> {
  useDepot.setState((s) => ({ vue: { ...s.vue, [id]: { ...vueDe(id), ...patch } } }));
  return lire(id);
}

export const cocher = (id: string, paths: string | string[], oui: boolean) => useDepot.setState((s) => ({ choix: { ...s.choix, [id]: { ...s.choix[id], ...Object.fromEntries([paths].flat().map((p) => [p, oui])) } } }));
export const ecrireMessage = (id: string, texte: string) => useDepot.setState((s) => ({ messages: { ...s.messages, [id]: texte } }));

/** Après un commit : la branche et ce qui attend d'être envoyé, lus sans les fichiers ni l'historique. */
async function lireCourt(id: string, commis: readonly string[]): Promise<boolean> {
  const n = ++demandes;
  const d = await api<DepotEcran>(`${base(id)}?court=1`).catch(() => null);
  const avant = useDepot.getState().depots[id];
  if (!d || !avant || n < (posees[id] ?? 0)) return false;
  posees[id] = n;
  useDepot.setState((s) => ({ depots: { ...s.depots, [id]: apresCommit(avant, d, commis) } }));
  return true;
}

/**
 * Un geste : un seul à la fois, son refus gardé à l'écran, puis le dépôt relu. Rend la réponse du service, `null` s'il a refusé.
 * `commis` : les fichiers d'un commit ; la main est rendue dès la lecture courte, le reste se lit derrière.
 */
async function geste<R = unknown>(id: string, chemin: string, corps: unknown, commis?: readonly string[]): Promise<R | null> {
  if (useDepot.getState().occupe[id]) return null;
  useDepot.setState((s) => ({ occupe: { ...s.occupe, [id]: true }, refus: { ...s.refus, [id]: null } }));
  let passe: R | null = null;
  try {
    passe = await api<R>(`${base(id)}/${chemin}`, { method: "POST", body: JSON.stringify(corps) });
  } catch (e) {
    useDepot.setState((s) => ({ refus: { ...s.refus, [id]: { geste: chemin, texte: (e as Error).message } } }));
  }
  let court = false;
  if (passe && commis) {
    useDepot.setState((s) => ({ lecture: { ...s.lecture, [id]: true } }));
    court = await lireCourt(id, commis);
  }
  // Sans lecture courte (refus, ou elle a échoué), la main attend la lecture complète.
  if (court) void lire(id);
  else await lire(id);
  useDepot.setState((s) => ({ occupe: { ...s.occupe, [id]: false }, lecture: { ...s.lecture, [id]: false } }));
  return passe;
}

/** `amende` : les fichiers cochés et le message rejoignent le dernier commit. */
export async function commit(id: string, amende = false): Promise<boolean> {
  const { depots, choix, messages } = useDepot.getState();
  const d = depots[id];
  if (!d) return false;
  const fichiers = coches(d.fichiers, choix[id]);
  const passe = await geste(id, "commit", { message: messages[id] ?? "", fichiers, ...(amende ? { amende: d.head } : {}) }, fichiers);
  // Les choix d'avant ne valent plus : ce qui reste retrouve son cochage d'office.
  if (passe) useDepot.setState((s) => ({ messages: { ...s.messages, [id]: "" }, choix: { ...s.choix, [id]: {} } }));
  return passe !== null;
}

/** Les gestes du menu et du graphe : le nom de la demande, et ce qu'elle précise. */
export const agir = <R = unknown>(id: string, chemin: string, corps: object = {}): Promise<R | null> => geste<R>(id, chemin, corps);
export const pousser = async (id: string, vu: Montre): Promise<boolean> => (await geste(id, "pousser", vu)) !== null;
export const recuperer = async (id: string): Promise<boolean> => (await geste(id, "recuperer", {})) !== null;
/** Défait le dernier commit ; son message revient dans la saisie, sauf si elle en porte déjà un. */
export async function defaire(id: string): Promise<void> {
  const r = await geste<{ message: string }>(id, "defaire", { head: useDepot.getState().depots[id]?.head });
  if (r && !useDepot.getState().messages[id]?.trim()) ecrireMessage(id, r.message);
}
export const oublierRefus = (id: string) => useDepot.setState((s) => ({ refus: { ...s.refus, [id]: null } }));

/** Lire les références du serveur, puis relire. Un échec s'affiche avec l'état du dépôt. */
export async function verifier(id: string, demande = false): Promise<void> {
  try {
    await api(`${base(id)}/verifier`, { method: "POST", body: JSON.stringify({ demande }) });
  } catch (e) {
    useDepot.setState((s) => ({ refus: { ...s.refus, [id]: { geste: "verifier", texte: (e as Error).message } } }));
  }
  await lire(id);
}

export const detail = (id: string, sha: string, avec?: string) => api<CommitDetail>(`${base(id)}/commit/${sha}${avec ? `?avec=${encodeURIComponent(avec)}` : ""}`);
export const detailCote = (id: string, sha: string) => api<CommitDetail>(`${base(id)}/cote/${sha}`);
export const detailFichier = (id: string, path: string) => api<CommitDetail>(`${base(id)}/fichier?path=${encodeURIComponent(path)}`);

/** Écrit la demande dans la saisie de la session : l'humain la relit et l'envoie lui-même. */
export function demander(id: string, texte: string): void {
  const avant = lireTexte(id);
  ecrireTexte(id, avant ? `${avant}\n${texte}` : texte);
  // Sur un écran étroit, la barre de droite couvre la saisie : elle se ferme.
  useStore.getState().set({ joindre: { sessionId: id, n: Date.now() }, ...(window.innerWidth < 1024 ? { panel: null } : {}) });
}

/** Tient à jour le dépôt d'une session : à chaque geste fini de l'agent, à son changement d'état, au retour sur la fenêtre. */
export function useSuiviDepot(session: SessionSummary): DepotEcran | null | undefined {
  const fait = useStore((s) => {
    const tl = s.timelines[session.id];
    if (!tl) return 0;
    return tl.items.reduce((n, it) => n + (it.kind === "tools" ? it.tools.filter((t) => t.status === "completed").length : it.kind === "turn_end" ? 1 : 0), 0) + tl.agents.reduce((n, a) => n + a.gestes.filter((t) => t.status === "completed").length, 0);
  });
  useRelecture(session.id, `${fait} ${session.status}`, () => lire(session.id), () => {});
  useEffect(() => {
    const revenir = () => void lire(session.id);
    window.addEventListener("focus", revenir);
    return () => window.removeEventListener("focus", revenir);
  }, [session.id]);
  return useDepot((s) => s.depots[session.id]);
}
