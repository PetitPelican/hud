// « Qui consomme » : par compte Claude, puis par agent, sur la fenêtre de cinq heures en cours de ce compte.
import { useEffect, useState } from "react";
import type { CompteConso, QuiConsomme as Lu } from "../../../../packages/protocol/src/index.ts";
import { nomCompte } from "../lib/comptes.ts";
import { jetons } from "../lib/conso.ts";
import { api, useStore } from "../lib/store.ts";
import { RondCompte } from "./CompteAgent.tsx";
import { D, Trait } from "./Pictos.tsx";

const COLONNES = "grid grid-cols-[minmax(0,1fr)_4.5rem_6.5rem] items-baseline gap-x-3 max-md:grid-cols-[minmax(0,1fr)_3.5rem_5rem] max-md:gap-x-2";
const hm = (at: number) => new Date(at).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });

function Compte({ c }: { c: CompteConso }) {
  const profil = useStore((s) => s.accountProfiles?.profiles.find((p) => p.id === c.accountId));
  const select = useStore((s) => s.select);
  const set = useStore((s) => s.set);
  return (
    <div data-qui-compte={c.accountId ?? "inconnu"} className="pt-3">
      <p className="flex flex-wrap items-center gap-x-2 text-sm">
        {c.accountId && <RondCompte id={c.accountId} />}
        <span className="min-w-0 truncate font-medium">{c.accountId ? (profil ? nomCompte(profil) : "Compte retiré") : "Compte inconnu"}</span>
        <span className="text-xs text-muted">{c.borne ? `depuis ${hm(c.depuis)}` : c.accountId ? "5 dernières heures, remise à zéro inconnue" : "5 dernières heures"}</span>
      </p>
      {!c.agents.length && <p className="pt-1 text-[12.5px] text-muted">Rien de mesuré sur cette période.</p>}
      {c.agents.length > 0 && (
        <>
          <div className={`${COLONNES} pt-1.5 text-xs text-muted`}>
            <span>Agent</span>
            <span className="text-right">Lui</span>
            <span className="text-right">Sous-agents</span>
          </div>
          {c.agents.map((a) => (
            <div key={a.sessionId ?? "dehors"} className={`${COLONNES} border-t border-line py-1.5 text-[13px]`}>
              {a.sessionId ? (
                <button type="button" onClick={() => (select(a.sessionId!), set({ sheet: null }))} className="min-w-0 truncate text-left hover:underline max-md:min-h-11" title={a.titre}>
                  {a.titre}
                </button>
              ) : (
                <span className="min-w-0 truncate text-muted">{a.titre}</span>
              )}
              {[a.agent, a.sousAgents].map((x, i) => (
                <span key={i} className="text-right tabular-nums">
                  {x.neufs + x.relus > 0 ? jetons(x.neufs) : "—"}
                  {x.relus > 0 && <span className="block text-xs text-muted">{jetons(x.relus)} relus</span>}
                </span>
              ))}
            </div>
          ))}
        </>
      )}
    </div>
  );
}

export function QuiConsomme() {
  const [ouvert, setOuvert] = useState(false);
  const [lu, setLu] = useState<Lu | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  // Un relevé neuf (la flèche, ou un tour) relit aussi qui consomme.
  const releve = useStore((s) => s.usage?.checkedAt);
  useEffect(() => {
    if (!ouvert) return;
    let parti = false;
    api<Lu>("/api/consommation/qui").then(
      (r) => !parti && (setLu(r), setErreur(null)),
      (e: Error) => !parti && setErreur(e.message),
    );
    return () => void (parti = true);
  }, [ouvert, releve]);
  return (
    <div data-qui className="border-t border-line pt-1">
      <button type="button" aria-expanded={ouvert} onClick={() => setOuvert(!ouvert)} className="flex w-full items-center gap-1.5 py-1.5 text-left text-sm font-medium max-md:min-h-11">
        <Trait d={D.droite} taille={12} className={`text-muted transition-transform motion-reduce:transition-none ${ouvert ? "rotate-90" : ""}`} />
        Qui consomme
      </button>
      {ouvert && (
        <div className="pb-2">
          {erreur && <p className="text-[12.5px] text-bad">La consommation par agent n'a pas pu être lue : {erreur}</p>}
          {!lu && !erreur && <p className="text-[12.5px] text-muted">Lecture des conversations…</p>}
          {lu?.comptes.map((c) => <Compte key={c.accountId ?? "inconnu"} c={c} />)}
          {lu && <p className="pt-2 text-xs text-muted">En jetons Claude. « Lui » et « Sous-agents » : ce qui est neuf (entrée, écriture de cache, réponse) ; « relus » : la conversation relue depuis le cache.</p>}
        </div>
      )}
    </div>
  );
}
