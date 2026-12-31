// La ligne du menu des autorisations qui dit ce que l'interrupteur éteint des réglages retire, et y mène. Elle ne
// l'allume jamais : ce geste reste à l'humain, sur la page du réglage.
import { useStore } from "../lib/store.ts";

let vise = false;

/** Posé sur le réglage : venu du menu, la page s'ouvre dessus. */
export function montrerSiVise(el: HTMLElement | null): void {
  if (!el || !vise) return;
  vise = false;
  el.scrollIntoView({ block: "center" });
}

function ouvrirReglage(): void {
  vise = true;
  useStore.getState().set({ sheet: null, tab: "atelier", atelierEntree: "roles", ...(window.innerWidth < 768 ? { sidebar: false } : {}) });
}

export function ModeMasque({ noms, close }: { noms: string[]; close: () => void }) {
  if (!noms.length) return null;
  return (
    <button
      type="button"
      role="menuitem"
      data-item
      onClick={() => (close(), ouvrirReglage())}
      className="flex w-full flex-col items-start rounded-lg border-t border-line px-2.5 py-2 text-left hover:bg-hover"
    >
      <span className="text-sm text-muted [overflow-wrap:anywhere]">{noms.map((n) => `« ${n} »`).join(", ")} est masqué</span>
      <span className="mt-0.5 text-xs leading-snug text-muted">Éteint dans les réglages. <span className="text-accent-text">Ouvrir le réglage</span></span>
    </button>
  );
}
