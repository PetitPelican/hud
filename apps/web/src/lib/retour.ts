// Revenir sur HUD n'est pas une panne. Pendant une veille, ou derrière un autre onglet, le navigateur coupe le fil et
// gèle les délais : au retour, tout a l'air en panne le temps de se rebrancher. Le temps passé loin ne compte donc pas,
// et une panne ne se dit qu'après de vrais essais, faits depuis le retour.
import { create } from "zustand";

/** Une coupure plus courte ne se dit pas du tout. */
export const COUPURE_MS = 2500;
/** Au retour, le temps laissé au réseau et au service avant de parler de panne. */
export const GRACE_MS = 10_000;
/** La montre bat toutes les cinq secondes ; un trou plus long que ceci, c'est la machine qui dormait. */
const BATTEMENT_MS = 5000;
const TROU_MS = 20_000;

/** Depuis quand l'écran est regardable sans interruption : page visible, machine éveillée. */
export class Presence {
  private depuis: number;
  private dernier: number;
  private visible: boolean;
  constructor(maintenant: number, visible: boolean) {
    this.depuis = this.dernier = maintenant;
    this.visible = visible;
  }
  /** Rend vrai quand on revient : page de nouveau visible, ou machine qui se réveille. */
  battre(maintenant: number, visible: boolean): boolean {
    const revenu = visible && (!this.visible || maintenant - this.dernier > TROU_MS);
    this.visible = visible;
    this.dernier = maintenant;
    if (revenu) this.depuis = maintenant;
    return revenu;
  }
  /** `null` : personne ne regarde. */
  get retour(): number | null {
    return this.visible ? this.depuis : null;
  }
}

export type Coupure = "reprise" | "panne" | null;

/** Ce que l'écran dit d'un fil coupé à `coupe` : rien d'abord, « reprise » juste après un retour, la panne ensuite. */
export function lireCoupure(coupe: number | null, retour: number | null, maintenant: number): Coupure {
  if (coupe === null || retour === null) return null;
  if (maintenant - Math.max(coupe, retour) < COUPURE_MS) return null;
  return maintenant - retour < GRACE_MS ? "reprise" : "panne";
}

const visible = () => typeof document === "undefined" || document.visibilityState === "visible";
const presence = new Presence(Date.now(), visible());
const aPrevenir = new Set<() => void>();
let coupe: number | null = null;

export const useCoupure = create<{ coupure: Coupure }>(() => ({ coupure: null }));

function battre(): void {
  // Le réveil peut se découvrir au milieu d'un autre geste : on prévient juste après lui.
  if (presence.battre(Date.now(), visible())) queueMicrotask(() => aPrevenir.forEach((f) => f()));
}

function relire(): void {
  battre();
  const coupure = lireCoupure(coupe, presence.retour, Date.now());
  if (coupure !== useCoupure.getState().coupure) useCoupure.setState({ coupure });
}

/** Personne ne regarde, ou on vient de revenir : un échec ne prouve encore rien. */
export function vientDeRevenir(): boolean {
  battre();
  return presence.retour === null || Date.now() - presence.retour < GRACE_MS;
}

export function surRetour(f: () => void): void {
  aPrevenir.add(f);
}

let guet: ReturnType<typeof setInterval> | undefined;
/** Le fil du poste affiché est-il coupé ? L'écran le dit à chaque changement. */
export function suivreFil(estCoupe: boolean): void {
  clearInterval(guet);
  coupe = estCoupe ? (coupe ?? Date.now()) : null;
  relire();
  if (estCoupe) guet = setInterval(relire, 500);
}

if (typeof document !== "undefined") {
  setInterval(battre, BATTEMENT_MS);
  document.addEventListener("visibilitychange", relire);
}
