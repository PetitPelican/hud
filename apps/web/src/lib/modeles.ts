// Le menu des longues listes de modèles (OpenCode en sert des dizaines) : qui va dans quel groupe, et comment un
// nom reçu « Service / Modèle » se lit. Sans écran ni service, pour s'essayer seul.
import type { Choice } from "../../../../packages/protocol/src/index.ts";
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
    .filter((l) => !l.favori && envois.has(l.id))
    .sort((a, b) => envois.get(b.id)! - envois.get(a.id)!)
    .slice(0, PLUS_UTILISES);
  const services = new Map<string, Ligne[]>();
  for (const l of lignes) {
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
  return [...tete, ...tries.map(([s, ls]) => ({ id: `service:${s}`, titre: s, lignes: ls, ouvert: s === repli, dit: false }))];
}
