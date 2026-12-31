// La page « Comptes » des Réglages : ce que chaque service permet, et ce qu'une ligne de compte montre. Sans React.
import type { AccountState, ProviderId, SessionSummary, Usage, UsageLimit } from "../../../../packages/protocol/src/index.ts";
import { rangerLimites, semaineEntiere } from "../../../../packages/protocol/src/limites.ts";
import { nomLimite, resetText } from "./usage.ts";

/**
 * Les services où HUD sait garder plusieurs comptes à la fois. Claude seulement : chaque compte y a son dossier.
 * Antigravity n'en garde qu'un (mesuré le 28/12/2026 sur `agy` : `AGY_ACCOUNT` choisit un compte de plug-in, pas le
 * compte Google ; un nom inconnu répond comme le principal). OpenCode tient les siens lui-même.
 */
export const plusieursComptes = (p: ProviderId): boolean => p === "claude";

/** Avec quoi on se connecte à chaque service : la page Comptes et la fenêtre Consommation le disent pareil. */
export const AVEC: Record<ProviderId, string> = { claude: "Avec ton abonnement Claude.", antigravity: "Avec ton compte Google.", opencode: "Avec ton compte OpenCode." };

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

const heure = (at: number) => new Date(at).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });

/** « Bloqué jusqu'à 15:40 » quand la limite a refusé un agent de ce compte ; `null` : il n'est pas bloqué. */
export function bloqueDit(u: Usage | null | undefined, maintenant: number): string | null {
  const b = u?.bloque;
  if (!b || (b.jusqua !== null && b.jusqua <= maintenant)) return null;
  if (b.jusqua === null) return "Bloqué";
  const d = new Date(b.jusqua);
  const jour = d.toDateString() === new Date(maintenant).toDateString() ? "" : `${d.toLocaleDateString("fr-FR", { weekday: "long" })} `;
  return `Bloqué jusqu'à ${jour}${heure(b.jusqua)}`;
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
  const { principales, autres } = limitesCompte(u);
  const dire = ([l, nom]: LimiteNommee) => jauge(l, nom, maintenant);
  return { principales: principales.map(dire), autres: autres.map(dire) };
}

type LimiteNommee = [limite: UsageLimit, nom: string];

/** Les limites derrière ces jauges, dans le même ordre, avec leur nom montré. */
export function limitesCompte(u: Usage | null | undefined): { principales: LimiteNommee[]; autres: LimiteNommee[] } {
  if (!u?.available || !u.limits.length) return { principales: [], autres: [] };
  const session = max(u.limits.filter((l) => l.window === "session"));
  const semaines = u.limits.filter((l) => l.window === "week");
  const semaine = semaines.find(semaineEntiere) ?? max(semaines);
  let choix = [session, semaine].filter((l): l is UsageLimit => l !== null);
  const nommees = choix.length > 0;
  if (!nommees) choix = rangerLimites([...u.limits].sort((a, b) => b.used - a.used).slice(0, 2));
  return {
    principales: choix.map((l): LimiteNommee => [l, nommees ? (l === session ? "Session" : "Semaine") : nomLimite(l)]),
    autres: rangerLimites(u.limits).filter((l) => !choix.includes(l)).map((l): LimiteNommee => [l, nomLimite(l)]),
  };
}

/** La consommation d'un compte en une ligne, pour choisir : « Session 62 %, semaine 41 % ». */
export function consoCourte(u: Usage | null | undefined, maintenant: number): string | null {
  const j = jaugesCompte(u, maintenant).principales.map((x) => `${x.nom} ${x.pct} %`).join(", ").replace(", Semaine", ", semaine");
  return [bloqueDit(u, maintenant), j].filter(Boolean).join(" · ") || null;
}

type Payeur = Pick<SessionSummary, "provider" | "archived" | "outside" | "accountId" | "accountNext" | "accountFixe">;
/** Le nom court d'un compte : celui que l'humain lui a donné dans les Réglages, sinon celui de son organisation ou son adresse. */
export const nomCompte = (p: { nom?: string; label: string }): string => p.nom ?? p.label.split(" · ")[0]!;

/** Ni orange, ni rouge, ni bleu : ces couleurs disent déjà autre chose. */
export const TEINTES = 6;
/** Dans l'ordre des variables `--compte-1` à `--compte-6`. */
export const NOMS_TEINTES = ["Turquoise", "Violet", "Rose", "Vert", "Gris", "Ocre"] as const;
/** La couleur d'un compte Claude, par sa place dans la liste des comptes : la même partout dans HUD. */
export function teinteCompte(profils: readonly { id: string; provider: ProviderId; teinte?: number }[], id: string): string {
  const claude = profils.filter((p) => p.provider === "claude");
  const i = claude.findIndex((p) => p.id === id);
  const choisie = claude[i]?.teinte;
  return teinteRang(choisie ? choisie - 1 : i);
}
export const teinteRang = (i: number): string => (i < 0 ? "var(--muted)" : `var(--compte-${(i % TEINTES) + 1})`);

type ProfilNomme = Profil & { nom?: string; label: string; teinte?: number };
/**
 * Les comptes Claude de plusieurs postes en une liste, un par nom : le même compte garde sa couleur d'un poste à l'autre,
 * et deux postes qui n'en ont qu'un chacun montrent quand même lequel. `id` : sa place chez chacun, « poste|compte ».
 */
export function comptesReunis(postes: readonly { cle: string; profils: readonly ProfilNomme[] }[]): { rang: Map<string, number>; plusieurs: boolean } {
  const noms: string[] = [];
  const rang = new Map<string, number>();
  // Une couleur choisie sur un poste vaut pour le même compte partout ; le premier qui l'a dite l'emporte.
  const choisies = new Map<string, number>();
  for (const { profils } of postes) for (const p of profils) if (p.provider === "claude" && p.teinte && !choisies.has(nomCompte(p))) choisies.set(nomCompte(p), p.teinte - 1);
  for (const { cle, profils } of postes)
    for (const p of profils) {
      if (p.provider !== "claude") continue;
      const nom = nomCompte(p);
      if (!noms.includes(nom)) noms.push(nom);
      rang.set(`${cle}|${p.id}`, choisies.get(nom) ?? noms.indexOf(nom));
    }
  return { rang, plusieurs: noms.length > 1 };
}

/** Le compte où un agent tourne vraiment, et celui qui l'attend s'il en change ; `null` : pas un agent Claude, ou compte inconnu. */
export function compteVu(s: Pick<SessionSummary, "provider" | "account" | "accountId" | "accountNext">, profils: readonly { id: string; provider: ProviderId }[]): { id: string; nom: string; vers: string | null; phrase: string; plusieurs: boolean } | null {
  if (s.provider !== "claude" || !s.accountId || !s.account) return null;
  const vers = s.accountNext?.nom ?? null;
  return { id: s.accountId, nom: s.account, vers, phrase: vers ? `${s.account}, passera sur ${vers} au redémarrage` : s.account, plusieurs: profils.filter((p) => p.provider === "claude").length > 1 };
}

/** Le compte de cet agent une fois redémarré. */
export const compteSuivant = (s: Pick<SessionSummary, "accountId" | "accountNext">): string | undefined => s.accountNext?.id ?? s.accountId;
/** Qui changerait vraiment en passant tous sur ce compte, et combien, réglés à part, gardent le leur. Un agent ouvert dans un terminal ne compte pas : il garde le sien. */
export function quiChange(sessions: Payeur[], compte: string): { changent: number; aPart: number } {
  const autres = sessions.filter((s) => s.provider === "claude" && !s.archived && !s.outside && compteSuivant(s) !== compte);
  const aPart = autres.filter((s) => s.accountFixe === "choisi").length;
  return { changent: autres.length - aPart, aPart };
}

/** Ceux qui n'ont pas pu suivre, et le geste qui manque. */
export function resteAuTerminal(noms: string[]): string {
  const un = noms.length === 1;
  return `${noms.join(", ")} ${un ? "garde" : "gardent"} ${un ? "son" : "leur"} compte : ${un ? "il est ouvert" : "ils sont ouverts"} dans un terminal ou l'app Claude. Ferme-${un ? "le" : "les"} là-bas, puis change ${un ? "son" : "leur"} compte ici.`;
}

/** Le compte est au bout : la limite l'a refusé, ou une de ses deux jauges est pleine. */
export const epuise = (u: Usage | null | undefined, maintenant: number): boolean => bloqueDit(u, maintenant) !== null || jaugesCompte(u, maintenant).principales.some((j) => j.pct >= 100);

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

/** Les moteurs vers qui basculer : tous ceux qui peuvent travailler, hors le sien. Un état pas encore lu ne barre rien. */
export const ciblesBascule = (courant: ProviderId, services: readonly { id: ProviderId; etat: EtatService }[]): ProviderId[] =>
  services.filter((s) => s.id !== courant && (s.etat === "pret" || s.etat === "inconnu")).map((s) => s.id);

/** Au choix du service : son nom, et le geste qui manque s'il en manque un. */
export const libelleService = (nom: string, e: EtatService): string => nom + (e === "a-connecter" ? ", se connecter" : e === "absent" ? ", à installer" : "");

/** Rien ne peut travailler, et on en est sûr : l'accueil montre les cartes de connexion à la place de la saisie. */
export const aucunService = (etats: readonly EtatService[]): boolean => etats.length > 0 && etats.every((e) => e === "a-connecter" || e === "absent");

/** Le service choisi ne peut pas travailler, un autre oui : celui-là. Sinon `null`, le choix de l'humain reste. */
export function serviceDeRepli(choisi: ProviderId, services: readonly { id: ProviderId; etat: EtatService }[]): ProviderId | null {
  const e = services.find((s) => s.id === choisi)?.etat;
  return e === "a-connecter" || e === "absent" ? (services.find((s) => s.etat === "pret")?.id ?? null) : null;
}
