// Ce que chaque service sait faire : ses modèles et les niveaux d'effort de chacun, relevés quand un agent les annonce.
import type { Choice, ProviderId } from "../../../packages/protocol/src/index.ts";
import type { CatalogueService, ReglagesEtat } from "../../../packages/protocol/src/reglages.ts";
import type { Config } from "./normalize.ts";
import type { SessionRow, Store } from "./store.ts";

const CLE = "catalogue_modeles_v1";
/** « Par défaut » a chez HUD son propre sens : le choix du même nom chez un service ne se propose pas. */
const SANS = "default";

/** Seul Claude Code prend un réglage de sous-agent ; les autres le choisissent. */
const SOUS_AGENTS: Record<ProviderId, CatalogueService["sousAgents"]> = {
  claude: { modele: true, effort: true },
  antigravity: { modele: false, effort: false },
  opencode: { modele: false, effort: false },
};

type Releve = Partial<Record<ProviderId, { modeles: Choice[]; efforts: Record<string, Choice[]> }>>;

const propres = (l: Choice[]) => l.filter((c) => c.id !== SANS).map(({ id, name }) => ({ id, name }));

function ajouter(releve: Releve, provider: ProviderId, modeles: Choice[], courant: string | null, efforts: Choice[] | null): void {
  const s = (releve[provider] ??= { modeles: [], efforts: {} });
  // La dernière liste annoncée fait foi ; un modèle qu'elle ne dit plus s'en va.
  if (modeles.length) s.modeles = propres(modeles);
  if (courant && courant !== SANS && efforts) s.efforts[courant] = propres(efforts);
}

/** Note ce qu'un agent vient d'annoncer. Sans liste d'options, on ne sait rien de l'effort : on n'écrit rien. */
export function noterCatalogue(store: Store, provider: ProviderId, cfg: Config): void {
  if (!cfg.model) return;
  const releve = store.getSetting<Releve>(CLE) ?? {};
  const avant = JSON.stringify(releve);
  const effort = cfg.effort ? (cfg.options.find((o) => o.id === cfg.effort)?.choices ?? []) : [];
  ajouter(releve, provider, cfg.model.choices, cfg.model.value, effort);
  if (JSON.stringify(releve) !== avant) store.setSetting(CLE, releve);
}

/** Le relevé, complété par les sessions déjà en base : une base d'avant a ses listes tout de suite. */
export function catalogue(store: Store, sessions: SessionRow[]): ReglagesEtat["catalogue"] {
  const releve: Releve = {};
  for (const s of [...sessions].sort((a, b) => a.updatedAt - b.updatedAt)) {
    if (!s.models.length) continue;
    const effort = s.options.find((o) => o.id === "effort");
    ajouter(releve, s.provider, s.models, s.model, effort ? effort.choices : null);
  }
  for (const [p, v] of Object.entries(store.getSetting<Releve>(CLE) ?? {}) as [ProviderId, NonNullable<Releve[ProviderId]>][]) {
    const s = (releve[p] ??= { modeles: [], efforts: {} });
    if (v.modeles.length) s.modeles = v.modeles;
    Object.assign(s.efforts, v.efforts);
  }
  return Object.fromEntries(Object.entries(releve).map(([p, v]) => [p, { ...v, sousAgents: SOUS_AGENTS[p as ProviderId] }]));
}

/** Le modèle et l'effort que chaque service a pris de lui-même, à sa dernière session : ce que « Par défaut » montre. */
export function enService(store: Store, sessions: SessionRow[]): ReglagesEtat["enService"] {
  const out: ReglagesEtat["enService"] = {};
  const manuel = new Map(sessions.map((s) => [s.id, store.choix(s.id)]));
  // Une session laissée au service passe devant une session réglée à la main ; entre elles, la plus récente.
  const rang = (s: SessionRow) => (manuel.get(s.id)!.modelManuel ? 0 : 1);
  for (const s of [...sessions].sort((a, b) => rang(b) - rang(a) || b.updatedAt - a.updatedAt)) {
    const c = manuel.get(s.id)!;
    const ici = (out[s.provider] ??= {});
    const modele = c.modelAvant ?? s.model;
    const choixModele = s.models.find((m) => m.id === modele);
    if (!ici.modele && choixModele) ici.modele = { id: choixModele.id, name: choixModele.name };
    const option = s.options.find((o) => o.id === "effort");
    const effort = c.effortAvant ?? s.effortSeen ?? option?.value;
    const choixEffort = effort && effort !== SANS ? option?.choices.find((x) => x.id === effort) : undefined;
    if (!ici.effort && choixEffort) ici.effort = { id: choixEffort.id, name: choixEffort.name };
  }
  return out;
}
