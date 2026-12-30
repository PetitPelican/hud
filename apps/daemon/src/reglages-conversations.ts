// Le geste le plus récent gagne : un réglage posé sur un agent lève le choix fait à la main dans ses conversations
// ouvertes. Les moteurs et les rôles ne lèvent rien ; on compte celles qui gardent le leur, et on sait les faire suivre.
import type { RetourConversation } from "../../../packages/protocol/src/reglages.ts";
import { matchChoice } from "./normalize.ts";
import { effortPossible } from "./reglages.ts";
import { catalogue } from "./reglages-catalogue.ts";
import { reglageDe } from "./reglages-session.ts";
import type { SessionRow, Store } from "./store.ts";

export type Cases = { modele: boolean; effort: boolean };
/** Vrai d'une session ouverte dans un terminal : HUD ne lui applique rien, elle ne se compte ni ne se lève. */
export type Ailleurs = (id: string) => boolean;
/** Vrai d'une session dont le moteur tourne encore avec des réglages d'avant, lus à son démarrage. */
export type EnRetard = (id: string) => boolean;

export const ouvertes = (store: Store, ailleurs: Ailleurs): SessionRow[] => store.listSessions().filter((s) => !s.archived && !ailleurs(s.id));

const effortCourant = (s: SessionRow): string | null => s.effort ?? s.options.find((o) => o.id === "effort")?.value ?? null;

/** Lève les choix à la main des cases demandées, et rend de quoi les remettre. */
export function lever(store: Store, session: SessionRow, cases: Cases): RetourConversation | null {
  const c = store.choix(session.id);
  const retour: RetourConversation = { id: session.id, provider: session.provider };
  if (cases.modele && c.modelManuel) {
    retour.modele = { valeur: c.modelRendre ?? session.model, avant: c.modelAvant };
    store.poserChoix(session.id, { modelManuel: false, modelAvant: null });
  }
  if (cases.effort && c.effortManuel) {
    retour.effort = { valeur: c.effortRendre ?? effortCourant(session), avant: c.effortAvant };
    store.poserChoix(session.id, { effortManuel: false, effortAvant: null });
  }
  return retour.modele || retour.effort ? retour : null;
}

/**
 * Remet les choix levés. L'agent les reprendra à son prochain message (`model_rendre`, `effort_rendre`). Une case que
 * l'humain a rechoisie depuis garde ce choix ; une conversation passée à un autre service n'est plus concernée.
 */
export function remettre(store: Store, retours: RetourConversation[]): void {
  for (const r of retours) {
    const s = store.getSession(r.id);
    if (!s || s.provider !== r.provider) continue;
    const c = store.choix(r.id);
    if (r.modele && !c.modelManuel) store.poserChoix(r.id, { modelManuel: true, modelAvant: r.modele.avant, modelRendre: r.modele.valeur });
    if (r.effort && !c.effortManuel) store.poserChoix(r.id, { effortManuel: true, effortAvant: r.effort.avant, effortRendre: r.effort.valeur });
  }
}

/** Les conversations ouvertes qui gardent leur propre modèle ou effort, là où le réglage en donnerait un autre. */
export function gardees(store: Store, ailleurs: Ailleurs): { session: SessionRow; cases: Cases }[] {
  const sessions = ouvertes(store, ailleurs);
  if (!sessions.length) return [];
  const connus = catalogue(store, store.listSessions());
  const out: { session: SessionRow; cases: Cases }[] = [];
  for (const s of sessions) {
    const c = store.choix(s.id);
    if (!c.modelManuel && !c.effortManuel) continue;
    const v = reglageDe(store, s);
    const cases = { modele: false, effort: false };
    const m = v.modele.valeur;
    if (c.modelManuel && m) {
      // Une conversation jamais rouverte n'a pas sa liste : celle du service la remplace.
      const liste = s.models.length ? s.models : (connus[s.provider]?.modeles ?? []);
      const voulu = matchChoice(m.id, liste);
      const courant = c.modelRendre ?? s.model;
      cases.modele = Boolean(voulu) && voulu !== (matchChoice(courant, liste) ?? courant);
    }
    const e = v.effort.valeur;
    if (c.effortManuel && e) {
      const choix = s.options.find((o) => o.id === "effort")?.choices;
      const voulu = choix ? effortPossible(e, choix) : e;
      cases.effort = Boolean(voulu) && voulu !== (c.effortRendre ?? effortCourant(s));
    }
    if (cases.modele || cases.effort) out.push({ session: s, cases });
  }
  return out;
}
