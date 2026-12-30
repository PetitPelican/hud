// La consommation du forfait, telle que l'écran la montre : le chiffre de la
// jauge, la remise à zéro en clair, et l'alerte de rythme de l'app Claude.
import type { ProviderId, Usage, UsageLimit } from "../../../../packages/protocol/src/index.ts";

type Releves = {
  usage: Usage | null;
  usages: Partial<Record<ProviderId, Usage | null>>;
  accountProfiles: { active: Record<ProviderId, string>; usages: Record<string, Usage> } | null;
};

/**
 * Le relevé du compte que cet agent dépense, pas celui du compte actif : `autre` est son compte quand
 * ce n'est pas l'actif. Tant que les comptes ne sont pas lus, rien ne se montre plutôt qu'un chiffre d'un autre.
 */
export function usageDe(s: { provider: ProviderId; accountId?: string | undefined }, r: Releves): { usage: Usage | null; autre: string | null } {
  if (s.accountId && !r.accountProfiles) return { usage: null, autre: null };
  if (s.accountId && r.accountProfiles && r.accountProfiles.active[s.provider] !== s.accountId) return { usage: r.accountProfiles.usages[s.accountId] ?? null, autre: s.accountId };
  return { usage: r.usages[s.provider] ?? (s.provider === "claude" ? r.usage : null), autre: null };
}

type Comptes = NonNullable<Releves["accountProfiles"]>;

/**
 * Un relevé se range sous le compte qu'il nomme ; il n'est celui de l'écran que si ce compte est l'actif. `dit` : ce
 * que le service en dit (« actif », même choisi depuis un autre écran, ou « autre ») ; sinon, l'actif connu ici.
 */
export function rangerReleve<C extends Comptes>(provider: ProviderId, u: Usage, r: { usage: Usage | null; usages: Partial<Record<ProviderId, Usage>>; accountProfiles: C | null }, dit?: "actif" | "autre"): { usage?: Usage; usages?: Partial<Record<ProviderId, Usage>>; accountProfiles?: C } {
  const id = u.accountId;
  const c = r.accountProfiles;
  const suite = id && c ? { accountProfiles: { ...c, usages: { ...c.usages, [id]: u }, ...(dit === "actif" ? { active: { ...c.active, [provider]: id } } : {}) } } : {};
  if (dit === "autre" || (dit === undefined && id && c && c.active[provider] !== id)) return suite;
  return { ...suite, usages: { ...r.usages, [provider]: u }, ...(provider === "claude" ? { usage: u } : {}) };
}

/** Les comptes relus : si l'actif de Claude n'est plus celui des jauges, elles prennent ses chiffres, ou rien s'ils ne sont pas relevés ; jamais ceux du précédent. */
export function suivreActif(usages: Partial<Record<ProviderId, Usage>>, comptes: Comptes): { usage?: Usage | null; usages?: Partial<Record<ProviderId, Usage>> } {
  const { claude, ...autres } = usages;
  if (!claude?.accountId || claude.accountId === comptes.active.claude) return {};
  const u = comptes.usages[comptes.active.claude] ?? null;
  return { usage: u, usages: u ? { ...autres, claude: u } : autres };
}

/**
 * La limite que montre la jauge : la plus entamée, quelle qu'elle soit — session de 5 h,
 * semaine, ou un modèle (Fable…). C'est elle qui bloquera la première (demande du
 * 21/12/2026 ; avant, la semaine « Tous les modèles », comme l'app Claude).
 */
export function headlineLimit(u: Usage | null): UsageLimit | null {
  if (!u?.available || !u.limits.length) return null;
  return u.limits.reduce((a, b) => (b.used > a.used ? b : a));
}

/** Le chiffre de la jauge : celui de {@link headlineLimit}, arrondi. */
export function headline(u: Usage | null): number | null {
  const l = headlineLimit(u);
  return l ? Math.round(l.used) : null;
}

/** Le nom montré d'une limite : celle de la semaine le dit (« Fable · Semaine »), comme celles d'Antigravity, sans le doubler. */
export function nomLimite(l: UsageLimit): string {
  return l.window === "week" && !/semaine/i.test(l.name) ? `${l.name} · Semaine` : l.name;
}

/** Passé ce délai, un relevé se dit avec son âge, et se refait dès qu'on le regarde. */
export const RELEVE_FRAIS_MS = 60_000;

/** L'âge d'un relevé, en clair : « à l'instant », « il y a 12 min », puis l'heure, et le jour s'il n'est pas d'aujourd'hui. */
export function ageReleve(at: number, now = Date.now()): string {
  const min = Math.floor((now - at) / 60_000);
  if (min < 1) return "Relevé à l'instant";
  if (min < 60) return `Relevé il y a ${min} min`;
  const d = new Date(at);
  const jour = d.toDateString() === new Date(now).toDateString() ? "" : ` le ${d.toLocaleDateString("fr-FR", { day: "numeric", month: "long" })}`;
  return `Relevé${jour} à ${hm(d)}`;
}

const DAY = 86_400_000;
const WEEK = 7 * DAY;
const hm = (d: Date) => d.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });

/** « Remise à zéro à 21:00 », « … demain à 9:00 », « … mardi à 11:00 », ou la date au-delà d'une semaine. */
export function resetText(at: number | null, now = Date.now()): string | null {
  if (at === null) return null;
  const d = new Date(at);
  const today = new Date(now);
  const days = Math.round((new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime() - new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime()) / DAY);
  if (days <= 0) return `Remise à zéro à ${hm(d)}`;
  if (days === 1) return `Remise à zéro demain à ${hm(d)}`;
  if (days < 7) return `Remise à zéro ${d.toLocaleDateString("fr-FR", { weekday: "long" })} à ${hm(d)}`;
  return `Remise à zéro le ${d.toLocaleDateString("fr-FR", { day: "numeric", month: "long" })}`;
}

/**
 * L'alerte de rythme : à ce train, la limite de la semaine sera atteinte avant sa
 * remise à zéro ? Rend le moment où elle le serait, ou `null`. La semaine a
 * commencé sept jours avant sa remise à zéro ; on ne juge pas sur moins d'un jour.
 */
export function runsOutAt(l: UsageLimit, now = Date.now()): number | null {
  if (l.window !== "week" || l.resetsAt === null || l.used <= 0) return null;
  const start = l.resetsAt - WEEK;
  const elapsed = now - start;
  if (elapsed < DAY || now >= l.resetsAt) return null;
  if (l.used >= 100) return now;
  const out = start + (elapsed * 100) / l.used;
  return out < l.resetsAt ? out : null;
}

/** La phrase de l'alerte, sur la première limite de la semaine qui s'épuiserait. */
export function paceWarning(u: Usage | null, now = Date.now()): string | null {
  if (!u?.available) return null;
  for (const l of u.limits) {
    const out = runsOutAt(l, now);
    if (out === null) continue;
    if (l.used >= 100) return `Limite « ${nomLimite(l)} » atteinte.`;
    const d = new Date(out);
    const moment = d.getHours() < 12 ? "matin" : d.getHours() < 18 ? "après-midi" : "soir";
    const jour = Math.round((new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime() - new Date(new Date(now).toDateString()).getTime()) / DAY) === 0 ? "aujourd'hui" : d.toLocaleDateString("fr-FR", { weekday: "long" });
    const reset = new Date(l.resetsAt!).toLocaleDateString("fr-FR", { weekday: "long" });
    return `Attention : à ce rythme, la limite « ${nomLimite(l)} » sera atteinte ${jour} ${moment}, avant sa remise à zéro de ${reset}.`;
  }
  return null;
}

/** Le forfait est presque épuisé. */
export const forfaitTendu = (n: number): boolean => n >= 90;
/** La couleur de l'anneau du forfait, la même en haut de l'écran et sous la saisie. */
export const tonForfait = (n: number): string => (forfaitTendu(n) ? "text-bad" : "text-live");
