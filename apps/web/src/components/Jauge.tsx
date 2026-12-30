// La jauge de consommation : à part, parce qu'elle est là dès l'accueil, quand les réglages se chargent à la demande.
import { usePick } from "../lib/store.ts";
import { forfaitTendu, headline, headlineLimit, nomLimite, tonForfait } from "../lib/usage.ts";

/** La jauge ronde de la consommation, avec son chiffre : présente dès l'accueil. */
export function UsageGauge({ className = "" }: { className?: string }) {
  const { usage, set } = usePick("usage", "set");
  const n = headline(usage);
  const top = headlineLimit(usage);
  const r = 10;
  const c = 2 * Math.PI * r;
  return (
    <button
      onClick={() => set({ sheet: "usage" })}
      aria-label={n === null || !top ? "Consommation du forfait" : `Consommation du forfait : ${n} % · ${nomLimite(top)}`}
      title={n === null || !top ? "Consommation du forfait" : `Consommation du forfait : ${n} % · ${nomLimite(top)}`}
      className={`group relative grid h-10 w-10 place-items-center rounded-full text-ink transition-transform hover:scale-105 ${className}`}
    >
      <svg width="28" height="28" viewBox="0 0 26 26" aria-hidden className="-rotate-90 overflow-visible">
        <circle cx="13" cy="13" r={r} fill="none" stroke="currentColor" strokeOpacity="0.14" strokeWidth="1.8" />
        {n !== null && n > 0 && (
          <circle
            cx="13"
            cy="13"
            r={r}
            fill="none"
            stroke="currentColor"
            className={tonForfait(n)}
            strokeWidth="2"
            strokeLinecap="round"
            strokeDasharray={`${(c * Math.min(100, n)) / 100} ${c}`}
          />
        )}
      </svg>
      <span
        className={`absolute inset-0 grid place-items-center text-[10px] font-medium tabular-nums ${n !== null && forfaitTendu(n) ? "text-bad" : ""}`}
      >
        {n === null ? "–" : n}
      </span>
    </button>
  );
}
