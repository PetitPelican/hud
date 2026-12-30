// La marque d'un service, la même partout (formes de Designer, 28/12) : Claude à l'accent, Antigravity au bleu,
// OpenCode et GitHub à l'encre du thème. Celle d'OpenCode est son signe officiel, sans son carré noir.
import type { ProviderId } from "../../../../packages/protocol/src/index.ts";

export type Service = ProviderId | "github";

export const NOM: Record<Service, string> = { claude: "Claude", antigravity: "Antigravity", opencode: "OpenCode", github: "GitHub" };

/** La couleur d'un moteur, la même pour sa marque et pour l'animation d'un agent au travail (demandé le 30/12). */
export const TEINTE: Record<ProviderId, string> = { claude: "text-signe", antigravity: "text-live", opencode: "text-ink" };

export function Marque({ service, size = 12, className = "" }: { service: Service; size?: number; className?: string }) {
  const p = { width: size, height: size, role: "img" as const, "aria-label": NOM[service] };
  if (service === "claude")
    return (
      <svg {...p} viewBox="0 0 16 16" className={`shrink-0 ${TEINTE.claude} ${className}`}>
        <path d="M8 1.5v13M1.5 8h13M3.4 3.4l9.2 9.2M12.6 3.4l-9.2 9.2" fill="none" stroke="currentColor" strokeWidth="1.55" strokeLinecap="round" />
      </svg>
    );
  if (service === "antigravity")
    return (
      <svg {...p} viewBox="0 0 16 16" className={`shrink-0 ${TEINTE.antigravity} ${className}`}>
        <path d="M8 1.2C8.6 5.2 10.8 7.4 14.8 8c-4 .6-6.2 2.8-6.8 6.8-.6-4-2.8-6.2-6.8-6.8 4-.6 6.2-2.8 6.8-6.8z" fill="currentColor" />
      </svg>
    );
  if (service === "opencode")
    return (
      <svg {...p} viewBox="96 96 320 320" className={`shrink-0 ${TEINTE.opencode} ${className}`}>
        <path d="M320 224V352H192V224H320Z" fill="currentColor" opacity=".42" />
        <path fillRule="evenodd" d="M384 416H128V96H384V416ZM320 160H192V352H320V160Z" fill="currentColor" />
      </svg>
    );
  return (
    <svg {...p} viewBox="0 0 16 16" className={`shrink-0 text-ink ${className}`}>
      <path fill="currentColor" d="M8 .2a8 8 0 0 0-2.5 15.6c.4 0 .5-.2.5-.4v-1.5c-2.2.5-2.7-1-2.7-1-.4-.9-.9-1.2-.9-1.2-.7-.5.1-.5.1-.5.8.1 1.2.8 1.2.8.7 1.3 1.9.9 2.3.7.1-.5.3-.9.5-1.1-1.8-.2-3.6-.9-3.6-4 0-.9.3-1.6.8-2.1-.1-.2-.4-1 .1-2.1 0 0 .7-.2 2.2.8a7.5 7.5 0 0 1 4 0c1.5-1 2.2-.8 2.2-.8.4 1.1.2 1.9.1 2.1.5.6.8 1.3.8 2.1 0 3.1-1.9 3.8-3.6 4 .3.3.6.8.6 1.5v2.2c0 .2.1.5.6.4A8 8 0 0 0 8 .2z" />
    </svg>
  );
}
