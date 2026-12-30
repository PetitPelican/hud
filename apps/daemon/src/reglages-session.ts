// Le réglage par défaut porté à une conversation : au prochain message, jamais pendant un tour, et jamais sur ce que
// l'humain y a choisi à la main.
import { matchChoice } from "./normalize.ts";
import { agentKey, detectProfileClass } from "./profiles.ts";
import { resoudre, type Resolu } from "./reglages.ts";
import { chargerReglages } from "./reglages-store.ts";
import type { SessionRow, Store } from "./store.ts";

/** Le dossier d'agent d'une session : celui d'où part sa copie isolée, sinon le sien. */
export const dossierDe = (s: Pick<SessionRow, "cwd" | "worktree">): string => s.worktree?.origin ?? s.cwd;

/** Ce qui s'applique à cette conversation ; une conversation sans dossier d'agent ne suit que « Par défaut ». */
export function reglageDe(store: Store, row: SessionRow): Resolu {
  const r = chargerReglages(store);
  if (row.kind === "chat") return resoudre(r, null, null);
  const dossier = dossierDe(row);
  const cle = agentKey(dossier);
  return resoudre(r, cle, r.agents[cle]?.classe ?? detectProfileClass(row.title, dossier));
}

export type Gestes = {
  store: Store;
  /** L'identifiant de l'option d'effort de l'agent en marche. */
  effortOption: string | undefined;
  modele: (valeur: string) => Promise<void>;
  effort: (option: string, valeur: string) => Promise<void>;
  /** L'agent a refusé : cela se dit dans le fil. */
  refus: (message: string) => void;
};

/**
 * Donne à l'agent en marche le modèle et l'effort de ses réglages. Ce qu'il avait de lui-même est gardé de côté :
 * le réglage retiré (« Annuler »), il le retrouve. Un modèle d'un autre service attend la conversation suivante.
 */
export async function accorder(id: string, g: Gestes): Promise<void> {
  const { store } = g;
  const lire = () => store.getSession(id);
  let row = lire();
  if (!row) return;
  const v = reglageDe(store, row);
  const dire = (quoi: string, e: unknown) => g.refus(`Le réglage par défaut (${quoi}) n'a pas pu s'appliquer : ${(e as Error).message}`);

  const choix = store.choix(id);
  const modeleAvantTour = row.model;
  if (choix.modelManuel) {
    // Une annulation : le modèle choisi à la main revient à l'agent.
    if (choix.modelRendre) {
      const m = matchChoice(choix.modelRendre, row.models);
      try {
        if (m && m !== row.model) await g.modele(m);
        store.poserChoix(id, { modelRendre: null });
      } catch (e) {
        dire("modèle", e);
      }
    }
  } else {
    const voulu = v.modele.valeur;
    try {
      if (voulu && voulu.service === row.provider) {
        const m = matchChoice(voulu.id, row.models);
        if (m && m !== row.model) {
          const avant = choix.modelAvant ?? row.model;
          await g.modele(m);
          store.poserChoix(id, { modelAvant: avant });
        }
      } else if (!voulu && choix.modelAvant) {
        const m = matchChoice(choix.modelAvant, row.models);
        if (m && m !== row.model) await g.modele(m);
        store.poserChoix(id, { modelAvant: null });
      }
    } catch (e) {
      dire("modèle", e);
    }
  }

  // Le modèle changé, les niveaux d'effort proposés ne sont peut-être plus les mêmes : on relit.
  row = lire();
  if (!row || !g.effortOption) return;
  const o = row.options.find((x) => x.id === g.effortOption);
  if (!o) return;
  const voulu = v.effort.valeur;
  try {
    if (choix.effortManuel) {
      // Choisi à la main : rendu après une annulation, ou redonné quand HUD vient de changer le modèle sous lui.
      const garde = choix.effortRendre ?? (row.model !== modeleAvantTour ? row.effort : null);
      const e = garde ? matchChoice(garde, o.choices) : null;
      if (e && e !== o.value) await g.effort(o.id, e);
      if (choix.effortRendre) store.poserChoix(id, { effortRendre: null });
    } else if (voulu) {
      const e = matchChoice(voulu, o.choices);
      if (e && e !== o.value) {
        const avant = store.choix(id).effortAvant ?? o.value;
        await g.effort(o.id, e);
        store.poserChoix(id, { effortAvant: avant });
      }
    } else if (choix.effortAvant) {
      const e = matchChoice(choix.effortAvant, o.choices);
      if (e && e !== o.value) await g.effort(o.id, e);
      // Plus rien à redonner à la reprise : l'agent garde son effort.
      store.updateSession(id, { effort: null });
      store.poserChoix(id, { effortAvant: null });
    }
  } catch (e) {
    dire("effort", e);
  }
}
