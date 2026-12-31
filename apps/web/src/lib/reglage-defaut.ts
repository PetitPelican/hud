// Les réglages par défaut des agents, côté écran (forme de Designer du 30/12, validée par l'humain) :
// les valeurs dites en clair, les listes de choix, le filtre et le lot. Sans React, testé tel quel.
import type { Choice, ProviderId } from "../../../../packages/protocol/src/index.ts";
import type { AgentRegle, CatalogueService, LotReglages, ModeleChoisi, RepriseDeparts, ReglagesEtat } from "../../../../packages/protocol/src/reglages.ts";
import { dernieres } from "./modeles.ts";
import { costly, effortName } from "./reglages.ts";

export const SUIT = "suit";
export const COMME_AGENT = "agent";

export const NOMS_SERVICE: Readonly<Record<ProviderId, string>> = { claude: "Claude", antigravity: "Antigravity", opencode: "OpenCode" };
export const PAS_MESURE = "Pas encore mesuré";
const du = (s: ProviderId): string => (/^[AEIOUY]/.test(NOMS_SERVICE[s]) ? "d'" : "de ") + NOMS_SERVICE[s];
/** Rien de réglé et rien de vu : le moteur garde le sien. Un modèle ou un effort ne se mesure pas. */
export const celuiDu = (s: ProviderId): string => `Celui ${du(s)}`;
export const cellesDu = (s: ProviderId): string => `Celles ${du(s)}`;

export type Option = { value: string; label: string; hint?: string; disabled?: boolean; /** Le titre sous lequel la liste la range. */ groupe?: string; /** Rangé sous « Plus de modèles ». */ plus?: boolean };

// ── Les valeurs dites ─────────────────────────────────────────────────────────

export const clePour = (m: ModeleChoisi): string => `${m.service}|${m.id}`;
export function lireCle(cle: string): ModeleChoisi {
  const i = cle.indexOf("|");
  return { service: cle.slice(0, i) as ProviderId, id: cle.slice(i + 1) };
}

export function ditJetons(v: number | null): string {
  if (v === null) return "Maximum";
  if (v >= 1_000_000) return `${String(Math.round(v / 100_000) / 10).replace(".", ",")} M`;
  return `${Math.round(v / 1000)} k`;
}
export const ditAuto = (v: boolean): string => (v ? "Au plafond" : "Jamais");
export function ditInactivite(v: number | null): string {
  if (v === null) return "Jamais";
  return v >= 60 && v % 60 === 0 ? `${v / 60} h` : `${v} min`;
}

export function nomModele(etat: ReglagesEtat, m: ModeleChoisi): string {
  return etat.catalogue[m.service]?.modeles.find((x) => x.id === m.id)?.name ?? m.id;
}
export function nomEffort(etat: ReglagesEtat, service: ProviderId | null, id: string): string {
  const efforts = service ? Object.values(etat.catalogue[service]?.efforts ?? {}).flat() : [];
  return effortName(efforts.find((c) => c.id === id) ?? { id, name: id });
}

export const MOTEURS: readonly ProviderId[] = ["claude", "antigravity", "opencode"];

/** « Nouveaux agents sur … » ; rien de réglé : le moteur de la saisie. */
export const moteurDesNouveaux = (etat: ReglagesEtat, prefere: ProviderId): ProviderId => etat.reglages.nouveaux ?? prefere;

/** Ce qui s'applique chez un moteur : sa case, sinon ce qu'on voit en service chez lui ; `null` : pas encore mesuré. */
export const modeleMoteur = (etat: ReglagesEtat, s: ProviderId): string | null => etat.reglages.moteurs[s].modele ?? etat.enService[s]?.modele?.id ?? null;
export const effortMoteur = (etat: ReglagesEtat, s: ProviderId): string | null => etat.reglages.moteurs[s].effort ?? etat.enService[s]?.effort?.id ?? null;

/** Le modèle des nouveaux agents : la référence de la page « Modèles ». */
export function modeleParDefaut(etat: ReglagesEtat, prefere: ProviderId): ModeleChoisi | null {
  const service = moteurDesNouveaux(etat, prefere);
  const id = modeleMoteur(etat, service);
  return id ? { service, id } : null;
}
export const effortParDefaut = (etat: ReglagesEtat, prefere: ProviderId): string | null => effortMoteur(etat, moteurDesNouveaux(etat, prefere));

export const ditModele = (etat: ReglagesEtat, m: ModeleChoisi | null): string => (m ? nomModele(etat, m) : PAS_MESURE);
export const ditEffort = (etat: ReglagesEtat, service: ProviderId | null, e: string | null): string => (e ? nomEffort(etat, service, e) : PAS_MESURE);

// ── Les listes de choix ───────────────────────────────────────────────────────

/** Les modèles d'un moteur ; « default » est le choix du service, pas un modèle. */
export const modelesDe = (etat: ReglagesEtat, s: ProviderId): Choice[] => (etat.catalogue[s]?.modeles ?? []).filter((m) => m.id !== "default");

/** Les mêmes à choisir : les dernières versions, puis les autres sous « Plus de modèles ». */
export function choixModeles(etat: ReglagesEtat, s: ProviderId): Option[] {
  const { recents, anciens } = dernieres(modelesDe(etat, s));
  return [...recents.map((m) => ({ value: m.id, label: m.name })), ...anciens.map((m) => ({ value: m.id, label: m.name, plus: true }))];
}

/** Les modèles de plusieurs moteurs, chacun sous le nom du sien quand il y en a plusieurs. */
export function optionsModeles(etat: ReglagesEtat, moteurs: readonly ProviderId[]): Option[] {
  return moteurs.flatMap((s) => choixModeles(etat, s).map((o) => ({ ...o, value: clePour({ service: s, id: o.value }), ...(moteurs.length > 1 ? { groupe: `Sur ${NOMS_SERVICE[s]}` } : {}) })));
}

/** Une valeur retenue que le catalogue n'annonce plus se montre quand même : elle ne disparaît pas en silence. */
export function avecActuel(options: Option[], value: string, label: string): Option[] {
  return !value || options.some((o) => o.value === value) ? options : [...options, { value, label }];
}

export type Niveaux = { sorte: "liste"; choix: Choice[] } | { sorte: "fixe" } | { sorte: "inconnus" };

/** Les niveaux d'effort du modèle : sa liste, « Fixé par le modèle » si elle est vide, inconnus s'ils n'ont pas été vus. */
export function niveaux(etat: ReglagesEtat, m: ModeleChoisi | null): Niveaux {
  const l = m ? etat.catalogue[m.service]?.efforts[m.id] : undefined;
  if (l === undefined) return { sorte: "inconnus" };
  const choix = l.filter((c) => c.id !== "default");
  return choix.length ? { sorte: "liste", choix } : { sorte: "fixe" };
}

export const COUTE_PLUS = "Consomme beaucoup plus";
export const optionEffort = (c: Choice): Option => ({ value: c.id, label: effortName(c), ...(costly(c) ? { hint: COUTE_PLUS } : {}) });
export const effortCher = (v: unknown): boolean => typeof v === "string" && costly({ id: v, name: v });

const ORDRE = ["none", "minimal", "low", "medium", "high", "xhigh", "max"];
/** Les niveaux de plusieurs modèles réunis, du plus faible au plus fort : pour le lot, le service écarte ce qu'un modèle n'a pas. */
export function niveauxReunis(etat: ReglagesEtat, modeles: (ModeleChoisi | null)[]): Choice[] {
  const vus = new Map<string, Choice>();
  for (const m of modeles) {
    const n = niveaux(etat, m);
    if (n.sorte === "liste") for (const c of n.choix) vus.set(c.id, c);
  }
  const rang = (id: string) => (ORDRE.indexOf(id) + 1 || ORDRE.length + 1);
  return [...vus.values()].sort((a, b) => rang(a.id) - rang(b.id));
}

/** « Le service accepte-t-il qu'on règle ses sous-agents ? » ; service pas encore vu : on ne sait pas, le champ reste ouvert. */
export function sousReglable(etat: ReglagesEtat, service: ProviderId | null, champ: keyof CatalogueService["sousAgents"]): boolean {
  if (service) return etat.catalogue[service]?.sousAgents[champ] ?? true;
  const l = Object.values(etat.catalogue);
  return !l.length || l.some((s) => s!.sousAgents[champ]);
}

export const PLAFONDS: readonly (number | null)[] = [null, 200_000, 250_000, 300_000, 350_000, 400_000, 500_000, 750_000];
export const INACTIVITES: readonly (number | null)[] = [null, 15, 30, 60, 120];
export const JAMAIS = "jamais";
export const nombreVersValeur = (v: number | null): string => (v === null ? JAMAIS : String(v));
export const valeurVersNombre = (v: string): number | null => (v === JAMAIS ? null : Number(v));

/** Les choix d'un nombre : les paliers, plus la valeur en service si elle n'en est pas un. */
export function optionsNombre(paliers: readonly (number | null)[], actuel: number | null | undefined, dit: (v: number | null) => string): Option[] {
  const l = [...paliers];
  if (actuel !== undefined && actuel !== null && !l.includes(actuel)) l.push(actuel);
  return l.sort((a, b) => (a ?? -1) - (b ?? -1)).map((v) => ({ value: nombreVersValeur(v), label: dit(v) }));
}

// ── Les agents : filtre, groupes, lot ─────────────────────────────────────────

export type Filtre = "tous" | "travail" | "attente" | "repos" | "part";
export type EtatVu = "ok" | "accent" | "muted";
export function passe(f: Filtre, etat: EtatVu, aPart: boolean): boolean {
  if (f === "tous") return true;
  if (f === "part") return aPart;
  return f === (etat === "ok" ? "travail" : etat === "accent" ? "attente" : "repos");
}

export const ROLES = { conseiller: "Conseillers", executant: "Exécutants", autre: "Autres" } as const;
export const UN_ROLE = { conseiller: "Conseiller", executant: "Exécutant", autre: "Autre" } as const;

/** Jauge de contexte : bleu, ambre dès 65 %, rouge dès 85 %. Rapportée au plafond de l'agent, sinon à la taille du modèle. */
export function jauge(contexte: AgentRegle["contexte"], plafond: number | null): { pct: number; ton: "live" | "accent" | "bad"; utilises: number; sur: number } | null {
  if (!contexte) return null;
  const sur = plafond ?? contexte.taille;
  if (!(sur > 0)) return null;
  const pct = Math.min(100, (contexte.utilises / sur) * 100);
  return { pct, ton: pct >= 85 ? "bad" : pct >= 65 ? "accent" : "live", utilises: contexte.utilises, sur };
}

/** La barre de lot : chaque champ part de « Ne pas changer » (chaîne vide), « suit » efface le réglage à part. */
export type ChoixLot = { modele: string; effort: string; sousModele: string; sousEffort: string };
export const LOT_VIDE: ChoixLot = { modele: "", effort: "", sousModele: "", sousEffort: "" };

export const lotPret = (c: ChoixLot): boolean => Object.values(c).some(Boolean);

/** `moteur` : celui où les agents passent en même temps. */
export function corpsLot(agents: string[], c: ChoixLot, moteur?: ProviderId | null): LotReglages {
  const changements: LotReglages["changements"] = {};
  if (c.modele) changements.modele = c.modele === SUIT ? SUIT : lireCle(c.modele);
  if (c.effort) changements.effort = c.effort;
  if (c.sousModele) changements.sousModele = c.sousModele === SUIT || c.sousModele === COMME_AGENT ? c.sousModele : lireCle(c.sousModele);
  if (c.sousEffort) changements.sousEffort = c.sousEffort;
  return { agents, ...(moteur ? { moteur } : {}), changements };
}

export const agentsDits = (n: number): string => `${n} agent${n > 1 ? "s" : ""}`;

/** La reprise, une fois, des modèles de départ gardés sur l'appareil : ceux du service de la saisie d'abord. */
export function departsAReprendre(modeles: Record<string, string>, prefere: ProviderId): RepriseDeparts["departs"] {
  return Object.entries(modeles)
    .flatMap(([cle, model]) => {
      const i = cle.indexOf("|");
      return i > 0 && model ? [{ provider: cle.slice(0, i) as ProviderId, cwd: cle.slice(i + 1), model }] : [];
    })
    .sort((a, b) => Number(b.provider === prefere) - Number(a.provider === prefere));
}
