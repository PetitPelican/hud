// La page « Comptes » des Réglages : ce que chaque service permet, et ce qu'une ligne de compte montre. Sans React.
import type { AccountState, ProviderId, Usage, UsageLimit } from "../../../../packages/protocol/src/index.ts";
import { nomLimite, resetText } from "./usage.ts";

/**
 * Les services où HUD sait garder plusieurs comptes à la fois. Claude seulement : chaque compte y a son dossier.
 * Antigravity n'en garde qu'un (mesuré le 28/12/2026 sur `agy` : `AGY_ACCOUNT` choisit un compte de plug-in, pas le
 * compte Google ; un nom inconnu répond comme le principal). OpenCode tient les siens lui-même.
 */
export const plusieursComptes = (p: ProviderId): boolean => p === "claude";

/** Le nom donné d'office à un compte ajouté, le temps de connaître son adresse : le premier numéro libre. */
export function nomNouveauCompte(service: string, pris: readonly string[]): string {
  for (let n = 2; ; n++) if (!pris.includes(`${service} ${n}`)) return `${service} ${n}`;
}

type Profil = { id: string; provider: ProviderId };

/** Les comptes d'un service que la page suit : tous ceux de Claude ; ailleurs, le seul qu'il garde. */
export const profilsDe = <P extends Profil>(p: ProviderId, profils: readonly P[]): P[] => profils.filter((x) => x.provider === p && (plusieursComptes(p) || x.id === `${p}-default`));

/** Où ouvrir une connexion : un compte connu mais non connecté d'abord (le principal en tête), sinon `null`, il faut en créer un. */
export function cibleConnexion(profils: readonly Profil[], etats: Record<string, AccountState | undefined>): string | null {
  const libres = profils.filter((p) => etats[p.id]?.connected !== true);
  return (libres.find((p) => p.id.endsWith("-default")) ?? libres[0])?.id ?? null;
}

export type JaugeCompte = { nom: string; pct: number; ton: "bad" | "accent" | "live"; pied: string };

const ton = (n: number): JaugeCompte["ton"] => (n >= 95 ? "bad" : n >= 75 ? "accent" : "live");
const max = (l: UsageLimit[]) => l.reduce<UsageLimit | null>((a, b) => (a && a.used >= b.used ? a : b), null);

function jauge(l: UsageLimit, nom: string, maintenant: number): JaugeCompte {
  const pct = Math.round(Math.max(0, Math.min(100, l.used)));
  const quand = l.resetsAt !== null && l.resetsAt > maintenant ? resetText(l.resetsAt, maintenant) : null;
  return { nom, pct, ton: ton(pct), pied: quand ? quand.replace("Remise à zéro", "repart") : pct === 0 && l.window === "session" ? "pas commencée" : "" };
}

/**
 * Deux jauges par compte, la session et la semaine (« tous les modèles » s'il existe, sinon la plus entamée), et le
 * reste à part, qu'on déplie. Un service qui ne nomme pas ses fenêtres montre ses deux limites les plus entamées.
 */
export function jaugesCompte(u: Usage | null | undefined, maintenant: number): { principales: JaugeCompte[]; autres: JaugeCompte[] } {
  if (!u?.available || !u.limits.length) return { principales: [], autres: [] };
  const session = max(u.limits.filter((l) => l.window === "session"));
  const semaines = u.limits.filter((l) => l.window === "week");
  const semaine = semaines.find((l) => /tous les mod|all/i.test(l.name)) ?? max(semaines);
  let choix = [session, semaine].filter((l): l is UsageLimit => l !== null);
  const nommees = choix.length > 0;
  if (!nommees) choix = [...u.limits].sort((a, b) => b.used - a.used).slice(0, 2);
  return {
    principales: choix.map((l) => jauge(l, nommees ? (l === session ? "Session" : "Semaine") : nomLimite(l), maintenant)),
    autres: u.limits.filter((l) => !choix.includes(l)).map((l) => jauge(l, nomLimite(l), maintenant)),
  };
}

/** Le compte est au bout : une de ses deux jauges est pleine. */
export const epuise = (u: Usage | null | undefined, maintenant: number): boolean => jaugesCompte(u, maintenant).principales.some((j) => j.pct >= 100);

/** L'écran est-il ouvert sur la machine du service elle-même ? Son navigateur est alors celui de l'humain. */
export const estCePoste = (hote: string): boolean => /^(localhost|127(\.\d+){3}|\[::1\])$/i.test(hote);

/** Ce qu'un service peut faire tout de suite. `inconnu` : pas encore relevé, ou son état ne se lit pas ; on ne barre rien. */
export type EtatService = "pret" | "a-connecter" | "absent" | "inconnu";

/** Le compte qu'un service utilise. */
export const compteDe = (p: ProviderId, actifs: Partial<Record<ProviderId, string>> | null | undefined): string => actifs?.[p] ?? `${p}-default`;

export function etatService(installe: boolean, compte: AccountState | undefined): EtatService {
  if (!installe || compte?.installed === false) return "absent";
  return compte?.connected === true ? "pret" : compte?.connected === false ? "a-connecter" : "inconnu";
}

/** Au choix du service : son nom, et le geste qui manque s'il en manque un. */
export const libelleService = (nom: string, e: EtatService): string => nom + (e === "a-connecter" ? ", se connecter" : e === "absent" ? ", à installer" : "");

/** Rien ne peut travailler, et on en est sûr : l'accueil montre les cartes de connexion à la place de la saisie. */
export const aucunService = (etats: readonly EtatService[]): boolean => etats.length > 0 && etats.every((e) => e === "a-connecter" || e === "absent");

/** Le service choisi ne peut pas travailler, un autre oui : celui-là. Sinon `null`, le choix de l'humain reste. */
export function serviceDeRepli(choisi: ProviderId, services: readonly { id: ProviderId; etat: EtatService }[]): ProviderId | null {
  const e = services.find((s) => s.id === choisi)?.etat;
  return e === "a-connecter" || e === "absent" ? (services.find((s) => s.etat === "pret")?.id ?? null) : null;
}
