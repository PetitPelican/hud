// L'avis à 70 % puis 90 % de la limite de 5 h : le compte, et les agents qui consomment le plus.
import { useEffect } from "react";
import { encoreVraies, useAlertes } from "../lib/alertes.ts";
import { jetons } from "../lib/conso.ts";
import { api, useStore } from "../lib/store.ts";
import { resetText } from "../lib/usage.ts";
import type { AlerteConso as Alerte } from "../../../../packages/protocol/src/index.ts";
import { RondCompte } from "./CompteAgent.tsx";

export function AlerteConso() {
  const { alertes, ajouter, fermer } = useAlertes();
  const connected = useStore((s) => s.connected);
  const hote = useStore((s) => s.activeHostId);
  const set = useStore((s) => s.set);
  // Un écran ouvert après coup reçoit les alertes encore en cours.
  useEffect(() => {
    if (!connected) return;
    useAlertes.setState({ alertes: [] });
    api<{ alertes: Alerte[] }>("/api/consommation/alertes").then(
      (r) => r.alertes.forEach(ajouter),
      (e: Error) => console.warn("alertes de consommation non lues :", e.message),
    );
  }, [connected, hote, ajouter]);
  // La période finie, son alerte s'en va seule (relu chaque minute : un minuteur long dort avec la machine).
  useEffect(() => {
    if (!alertes.length) return;
    const t = setInterval(() => {
      const vraies = encoreVraies(alertes, Date.now());
      if (vraies.length < alertes.length) useAlertes.setState({ alertes: vraies });
    }, 60_000);
    return () => clearInterval(t);
  }, [alertes]);
  if (!alertes.length) return null;
  return (
    <div className="pointer-events-none fixed inset-x-2 top-14 z-[60] flex flex-col gap-2 md:top-auto md:right-4 md:bottom-4 md:left-auto md:w-80">
      {alertes.map((a) => (
        <div key={a.cle} role="alert" data-alerte-conso={a.seuil} className="pointer-events-auto rounded-xl border border-line bg-raised p-3 text-[13px] shadow-2xl">
          <p className="flex items-center gap-2 text-sm font-medium">
            <RondCompte id={a.accountId} />
            <span className="min-w-0 truncate">{a.compte}</span>
            <span className={`ml-auto shrink-0 tabular-nums ${a.seuil >= 90 ? "text-bad" : "text-accent-text"}`}>{a.utilise} %</span>
          </p>
          <p className="pt-1 text-muted">
            La limite de 5 h de ce compte a passé {a.seuil} %.{a.resetsAt ? ` ${resetText(a.resetsAt)}.` : ""}
          </p>
          {a.agents.length > 0 && (
            <ul className="pt-1.5">
              {a.agents.map((x) => (
                <li key={x.sessionId ?? "dehors"} className="flex gap-2">
                  <span className="min-w-0 flex-1 truncate">{x.titre}</span>
                  <span className="shrink-0 text-muted tabular-nums">{jetons(x.neufs)}</span>
                </li>
              ))}
            </ul>
          )}
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => fermer(a.cle)} className="rounded-full px-3 py-1 text-muted hover:text-ink max-md:min-h-11">
              Fermer
            </button>
            <button type="button" onClick={() => (fermer(a.cle), set({ sheet: "usage" }))} className="rounded-full border border-line bg-surface px-3 py-1 hover:bg-hover max-md:min-h-11">
              Voir la consommation
            </button>
          </div>
        </div>
      ))}
    </div>
  );
}
