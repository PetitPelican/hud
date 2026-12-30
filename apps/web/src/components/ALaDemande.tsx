// Ce qui ne sert pas au premier affichage : chargé à la demande, et d'avance dès que l'écran est au repos,
// pour qu'un premier clic n'attende pas.
import { Component, lazy, Suspense, type ComponentProps, type ComponentType, type ReactNode } from "react";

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

class Garde extends Component<{ children: ReactNode; place?: string }, { rate: boolean }> {
  override state = { rate: false };
  static getDerivedStateFromError = () => ({ rate: true });
  override render(): ReactNode {
    if (!this.state.rate) return this.props.children;
    const dit = (
      <div role="alert" className="m-3 flex items-center gap-3 rounded-xl border border-line bg-raised px-4 py-3 text-sm">
        <span className="min-w-0 flex-1">Cette page n'a pas pu s'ouvrir.</span>
        <button type="button" onClick={() => location.reload()} className="shrink-0 rounded-md border border-line px-3 py-1 hover:bg-hover">
          Recharger
        </button>
      </div>
    );
    // La place de ce qui manque reste prise : sans elle, ce qui suit remontait (le pied de la barre).
    return this.props.place ? <div className={this.props.place}>{dit}</div> : dit;
  }
}

function aLaDemande<C extends ComponentType<any>>(charge: () => Promise<C>, place?: string): (p: ComponentProps<C>) => ReactNode {
  const L = lazy(async () => ({ default: await prendre(charge) }));
  return function ALaDemande(p) {
    return (
      <Garde place={place}>
        <Suspense fallback={place ? <div className={place} /> : null}>
          <L {...p} />
        </Suspense>
      </Garde>
    );
  };
}

export const AtelierPage = aLaDemande(async () => (await atelier()).AtelierPage);
export const AtelierSommaire = aLaDemande(async () => (await atelier()).AtelierSommaire, "min-h-0 flex-1");
export const AgentSheet = aLaDemande(async () => (await agent()).AgentSheet);
export const RetourAtelier = aLaDemande(async () => (await atelier()).RetourAtelier);
export const SettingsSheet = aLaDemande(async () => (await feuilles()).SettingsSheet);
export const UsageSheet = aLaDemande(async () => (await feuilles()).UsageSheet);
export const ImportSheet = aLaDemande(async () => (await feuilles()).ImportSheet);
export const TerminalPanel = aLaDemande(async () => (await terminal()).TerminalPanel);
export const CreateAgentSheet = aLaDemande(async () => (await creation()).CreateAgentSheet);
export const FeuilleCreation = aLaDemande(async () => (await feuilleCourte()).FeuilleCreation);
export const PremierLancement = aLaDemande(async () => (await premier()).PremierLancement);

/** Charge le reste quand l'écran n'a rien d'autre à faire ; un échec ici ne se dit pas, le clic réessaiera. */
export function chargerLeReste(): void {
  const va = () => void Promise.all([atelier(), feuilles(), terminal(), creation(), feuilleCourte()]).catch(() => {});
  if (typeof requestIdleCallback === "function") requestIdleCallback(va, { timeout: 5000 });
  else setTimeout(va, 2000);
}
