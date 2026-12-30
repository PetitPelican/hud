// Le menu des longues listes de modèles (OpenCode en sert des dizaines) : qui va dans quel groupe, et comment un
// nom reçu « Service / Modèle » se lit. Sans écran ni service, pour s'essayer seul.
import type { Choice } from "../../../../packages/protocol/src/index.ts";
import { comparerVersions, lireVersion } from "../../../../packages/protocol/src/familles.ts";
import type { PreferencesModeles, UsageModele } from "../../../../packages/protocol/src/modeles.ts";

/** Jusque-là, le menu habituel suffit ; au-delà, la recherche et les groupes. « Par défaut » ne compte pas : ce n'est pas un modèle. */
export const SEUIL = 8;
export const listeLongue = (models: Choice[]): boolean => models.filter((m) => m.id !== "default").length > SEUIL;

export const PLUS_UTILISES = 5;

/** « OpenCode Go / DeepSeek » se coupe à la première barre ; un nom sans barre n'a pas de service. */
export function couper(recu: string): { nom: string; service: string | null } {
  const i = recu.indexOf("/");
  const service = recu.slice(0, i).trim();
  const nom = recu.slice(i + 1).trim();
  return i < 0 || !service || !nom ? { nom: recu, service: null } : { nom, service };
}

/**
 * La dernière version de chaque famille, et les autres (l'humain, 30/12 : « on veut juste les dernières versions »).
 * Un nom sans version reste : c'est le raccourci du service vers la sienne. Un catalogue à services (OpenCode) a ses
 * propres groupes : rien n'y est mis de côté.
 */
export function dernieres<T extends { name: string }>(models: readonly T[]): { recents: T[]; anciens: T[] } {
  const lus = models.map((m) => ({ m, ...lireVersion(m.name), aService: couper(m.name).service !== null }));
  const depasse = (x: (typeof lus)[number]) =>
    !x.aService && x.version.length > 0 && lus.some((y) => !y.aService && y.famille === x.famille && comparerVersions(y.version, x.version) > 0);
  return { recents: lus.filter((x) => !depasse(x)).map((x) => x.m), anciens: lus.filter(depasse).map((x) => x.m) };
}

/** Derrière un nom, le service sans celui de l'agent : « OpenCode Go » devient « Go ». */
export const serviceCourt = (service: string, agent: string): string => (service.startsWith(agent + " ") ? service.slice(agent.length + 1) : service);

export const cleFavori = (provider: string, id: string): string => `${provider}:${id}`;

export type Ligne = { id: string; nom: string; service: string | null; description: string | null; favori: boolean };
export type Groupe = {
  id: string;
  titre: string;
  lignes: Ligne[];
  /** Ouvert tant que l'humain n'en a pas décidé autrement. */
  ouvert: boolean;
  /** Hors de son groupe de service, une ligne dit d'où elle vient. */
  dit: boolean;
  /** Se referme avec le menu : l'ouvrir une fois ne le laisse pas ouvert pour toujours. */
  passager?: boolean;
};

const plat = (t: string): string => t.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");

export function groupes(o: {
  models: Choice[];
  provider: string;
  /** Le nom de l'agent, pour le groupe des modèles sans service. */
  agent: string;
  prefs: Pick<PreferencesModeles, "favoris"> | null;
  usage: UsageModele[];
  /** Le modèle coché, et celui que « par défaut » désigne : ses envois lui reviennent. */
  courant: string | null;
  parDefaut: string | null;
  cherche: string;
}): Groupe[] {
  // « Par défaut » n'est une ligne que s'il ne désigne aucun modèle de la liste.
  const models = o.models.filter((m) => m.id !== "default" || !o.parDefaut);
  const favoris = o.prefs?.favoris ?? [];
  const lignes: Ligne[] = models.map((m) => ({ id: m.id, ...couper(m.name), description: m.description ?? null, favori: favoris.includes(cleFavori(o.provider, m.id)) }));
  const mots = plat(o.cherche).split(/\s+/).filter(Boolean);
  if (mots.length) {
    const trouves = lignes.filter((l) => mots.every((w) => plat(`${l.nom} ${l.service ?? ""}`).includes(w)));
    return [{ id: "resultats", titre: "Résultats", lignes: trouves, ouvert: true, dit: true }];
  }
  const parId = new Map(lignes.map((l) => [l.id, l]));
  const envois = new Map<string, number>();
  for (const u of o.usage) {
    if (u.provider !== o.provider) continue;
    const id = u.model === "default" && o.parDefaut ? o.parDefaut : u.model;
    envois.set(id, (envois.get(id) ?? 0) + u.n);
  }
  // Les favoris dans l'ordre où ils ont été mis ; un modèle que le catalogue ne sert plus ne se montre pas (le service le garde).
  const mis = favoris.flatMap((c) => (c.startsWith(o.provider + ":") ? (parId.get(c.slice(o.provider.length + 1)) ?? []) : []));
  const utilises = lignes
    // Une liste courte de dernières versions se lit d'un coup d'œil : la redire par usage ferait des doublons.
    .filter((l) => l.service !== null && !l.favori && envois.has(l.id))
    .sort((a, b) => envois.get(b.id)! - envois.get(a.id)!)
    .slice(0, PLUS_UTILISES);
  const services = new Map<string, Ligne[]>();
  const anciens = new Set(dernieres(models).anciens.map((m) => m.id));
  // Le modèle en service se voit toujours, même dépassé.
  if (o.courant) anciens.delete(o.courant);
  const plus = lignes.filter((l) => anciens.has(l.id));
  for (const l of lignes) {
    if (anciens.has(l.id)) continue;
    const s = l.service ?? o.agent;
    services.set(s, [...(services.get(s) ?? []), l]);
  }
  // Le service le plus employé d'abord ; à égalité, l'ordre du catalogue.
  const poids = (ls: Ligne[]) => ls.reduce((n, l) => n + (envois.get(l.id) ?? 0), 0);
  const tries = [...services].sort((a, b) => poids(b[1]) - poids(a[1]));
  const tete: Groupe[] = [
    { id: "favoris", titre: "Favoris", lignes: mis, ouvert: true, dit: true },
    { id: "utilises", titre: "Les plus utilisés", lignes: utilises, ouvert: true, dit: true },
  ].filter((g) => g.lignes.length > 0);
  // Ni favori ni compte : le service du modèle en cours s'ouvre, plutôt que des titres repliés seuls.
  const repli = tete.length ? null : (tries.find(([, ls]) => ls.some((l) => l.id === o.courant)) ?? tries[0])?.[0];
  return [
    ...tete,
    ...tries.map(([s, ls]) => ({ id: `service:${s}`, titre: s, lignes: ls, ouvert: s === repli || ls.some((l) => l.service === null), dit: false })),
    ...(plus.length ? [{ id: "plus", titre: "Plus de modèles", lignes: plus, ouvert: false, dit: false, passager: true }] : []),
  ];
}
