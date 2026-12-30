// Ce qui ne sert pas au premier affichage : chargé à la demande, et d'avance dès que l'écran est au repos,
// pour qu'un premier clic n'attende pas.
import { Component, lazy, Suspense, type ComponentProps, type ComponentType, type ReactNode } from "react";
import { LignePanne } from "./Panne.tsx";

const atelier = () => import("./AtelierPage.tsx");
const agent = () => import("./AtelierAgent.tsx");
const feuilles = () => import("./Sheets.tsx");
const terminal = () => import("./TerminalPanel.tsx");
const creation = () => import("./CreateAgentSheet.tsx");
const feuilleCourte = () => import("./aide/FeuilleCreation.tsx");
const premier = () => import("./aide/PremierLancement.tsx");

const RECHARGE = "hud.recharge";

/**
 * Un morceau absent alors que le service répond : HUD a été mis à jour pendant que l'écran était ouvert, on le
 * recharge (une fois, jamais en boucle). Le service éteint, lui, se dit et se réessaie à la main.
 */
async function prendre<T>(charge: () => Promise<T>): Promise<T> {
  try {
    return await charge();
  } catch (e) {
    const repond = await fetch("/", { cache: "no-store" }).then((r) => r.ok, () => false);
    if (repond && Date.now() - Number(sessionStorage.getItem(RECHARGE) ?? 0) > 60_000) {
      sessionStorage.setItem(RECHARGE, String(Date.now()));
      location.reload();
    }
    throw e;
  }
}

/**
 * La limite d'erreur : une panne reste dans son cadre, se dit, et le reste de l'app continue. React l'écrit en console ;
 * l'écran ne la montre jamais brute, elle se copie. `panne` : ce qui se montre à sa place, sinon une ligne.
 */
export class Garde extends Component<{ children: ReactNode; place?: string; dit?: string; panne?: (detail: string) => ReactNode }, { rate: string | null }> {
  override state: { rate: string | null } = { rate: null };
  static getDerivedStateFromError = (e: unknown) => ({ rate: e instanceof Error ? (e.stack ?? e.message) : String(e) });
  override render(): ReactNode {
    const { rate } = this.state;
    if (rate === null) return this.props.children;
    if (this.props.panne) return this.props.panne(rate);
    const dit = <LignePanne dit={this.props.dit ?? "Cette page n'a pas pu s'ouvrir."} detail={rate} />;
    // La place de ce qui manque reste prise : sans elle, ce qui suit remontait (le pied de la barre).
    return this.props.place ? <div className={this.props.place}>{dit}</div> : dit;
  }
}

/** `nue` : sa panne remonte à la limite de qui l'accueille. */
function aLaDemande<C extends ComponentType<any>>(charge: () => Promise<C>, place?: string, nue = false): (p: ComponentProps<C>) => ReactNode {
  const L = lazy(async () => ({ default: await prendre(charge) }));
  return function ALaDemande(p) {
    const contenu = (
      <Suspense fallback={place ? <div className={place} /> : null}>
        <L {...p} />
      </Suspense>
    );
    return nue ? contenu : <Garde place={place}>{contenu}</Garde>;
  };
}

export const AtelierPage = aLaDemande(async () => (await atelier()).AtelierPage);
export const AtelierSommaire = aLaDemande(async () => (await atelier()).AtelierSommaire, "min-h-0 flex-1");
export const AgentSheet = aLaDemande(async () => (await agent()).AgentSheet);
export const RetourAtelier = aLaDemande(async () => (await atelier()).RetourAtelier);
export const SettingsSheet = aLaDemande(async () => (await feuilles()).SettingsSheet);
export const UsageSheet = aLaDemande(async () => (await import("./Consommation.tsx")).UsageSheet);
export const ImportSheet = aLaDemande(async () => (await feuilles()).ImportSheet);
export const TerminalPanel = aLaDemande(async () => (await terminal()).TerminalPanel, undefined, true);
export const CreateAgentSheet = aLaDemande(async () => (await creation()).CreateAgentSheet);
export const FeuilleCreation = aLaDemande(async () => (await feuilleCourte()).FeuilleCreation);
export const PremierLancement = aLaDemande(async () => (await premier()).PremierLancement);
export const RevoirAccueil = aLaDemande(async () => (await premier()).RevoirAccueil);

/** Charge le reste quand l'écran n'a rien d'autre à faire ; un échec ici ne se dit pas, le clic réessaiera. */
export function chargerLeReste(): void {
  const va = () => void Promise.all([atelier(), feuilles(), terminal(), creation(), feuilleCourte()]).catch(() => {});
  if (typeof requestIdleCallback === "function") requestIdleCallback(va, { timeout: 5000 });
  else setTimeout(va, 2000);
}
