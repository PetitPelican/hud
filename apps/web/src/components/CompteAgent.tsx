// Le compte Claude où un agent tourne vraiment, à côté de son nom, sans clic ni survol (l'humain, 30/12/2026 : cinq
// agents avaient gardé l'ancien compte sans que rien ne le montre).
import { useEffect, useMemo } from "react";
import type { SessionSummary } from "../../../../packages/protocol/src/index.ts";
import { bloqueDit, comptesReunis, compteVu, jaugesCompte, teinteCompte, teinteRang } from "../lib/comptes.ts";
import { ICI } from "../lib/postes.ts";
import { usePostes, useVueTous } from "../lib/postes-magasin.ts";
import { ceQuiSArrete, raisonSansRedemarrage } from "../lib/redemarrer.ts";
import { usePick, useStore } from "../lib/store.ts";
import { ageReleve, usageDe } from "../lib/usage.ts";
import { AutresComptes } from "./ChoixCompte.tsx";
import { redemarrer } from "./Redemarrer.tsx";
import { Pop } from "./Reglages.tsx";

/** Les comptes de tous les postes, sous « Tous » ; `null` ailleurs : ceux du poste affiché suffisent. */
function useReunis() {
  const tous = useVueTous();
  const comptes = usePostes((s) => s.comptes);
  const hotes = useStore((s) => s.remoteHosts);
  return useMemo(() => (tous ? comptesReunis([ICI, ...hotes.map((h) => h.id)].map((cle) => ({ cle, profils: comptes[cle] ?? [] }))) : null), [tous, comptes, hotes]);
}

/** Le rond d'un compte : sa couleur est la même partout. `poste` : celui de l'agent, sinon celui qu'on affiche. */
export function RondCompte({ id, poste, className = "" }: { id: string; poste?: string; className?: string }) {
  const profils = useStore((s) => s.accountProfiles?.profiles);
  const affiche = useStore((s) => s.activeHostId ?? ICI);
  const reunis = useReunis();
  const teinte = reunis ? teinteRang(reunis.rang.get(`${poste ?? affiche}|${id}`) ?? -1) : teinteCompte(profils ?? [], id);
  return <span aria-hidden className={`inline-block h-2 w-2 shrink-0 rounded-full ${className}`} style={{ background: teinte }} />;
}

const useVu = (s: SessionSummary) => compteVu(s, useStore((x) => x.accountProfiles?.profiles) ?? []);

/** Dans une liste : le rond et le nom court ; rien tant qu'un seul compte existe, tous postes confondus sous « Tous ». */
export function MarqueCompte({ s, poste, className = "" }: { s: SessionSummary; poste?: string; className?: string }) {
  const v = useVu(s);
  const reunis = useReunis();
  if (!v || !(reunis ? reunis.plusieurs : v.plusieurs)) return null;
  return (
    <span title={v.phrase} className={`inline-flex min-w-0 items-center gap-1 text-[11px] max-md:text-sm ${v.vers ? "text-accent-text" : "text-muted"} ${className}`}>
      <RondCompte id={v.id} poste={poste} className="!h-1.5 !w-1.5" />
      <span className="truncate">{v.vers ? `${v.nom} → ${v.vers}` : v.nom}</span>
      <span className="sr-only">, compte Claude</span>
    </span>
  );
}

/** « Bloqué jusqu'à 15:40 » quand le forfait refuse le compte de cet agent, sinon `null`. */
export function useBloque(s: SessionSummary): string | null {
  const { usage, usages, accountProfiles } = usePick("usage", "usages", "accountProfiles");
  return bloqueDit(usageDe(s, { usage, usages, accountProfiles }).usage, Date.now());
}

/** En haut de la conversation : toujours là. Un clic ouvre ses limites et « Changer de compte ». */
export function CompteEnTete({ s }: { s: SessionSummary }) {
  const v = useVu(s);
  if (!v) return null;
  return (
    <Pop
      dessous
      title={`Compte Claude : ${v.phrase}`}
      className={`relative !max-w-none shrink-[99] gap-1.5 text-[13px] max-md:!min-h-0 max-md:max-w-full max-md:!justify-start max-md:!px-0 max-md:!py-0 max-md:text-xs max-md:after:absolute max-md:after:-inset-x-2 max-md:after:-top-1 max-md:after:-bottom-3 ${v.vers ? "text-accent-text" : "text-muted"}`}
      width="w-[22rem]"
      label={
        <>
          <RondCompte id={v.id} />
          {/* Étroit : les deux noms suffisent, la phrase est dans la fenêtre. */}
          <span className="min-w-0 truncate group-data-[point]/tete:sr-only" data-compte-agent>
            {v.vers ? (
              <>
                <span className="max-lg:hidden">{v.phrase}</span>
                <span className="lg:hidden">{`${v.nom} → ${v.vers}`}</span>
              </>
            ) : (
              v.nom
            )}
          </span>
        </>
      }
    >
      {(close) => <Fenetre s={s} close={close} />}
    </Pop>
  );
}

function Fenetre({ s, close }: { s: SessionSummary; close: () => void }) {
  const { usage, usages, accountProfiles, probeAccountProfileUsage, loadAccountProfiles } = usePick("usage", "usages", "accountProfiles", "probeAccountProfileUsage", "loadAccountProfiles");
  const v = useVu(s);
  const { usage: u } = usageDe(s, { usage, usages, accountProfiles });
  const vieux = Date.now() - (u?.checkedAt ?? 0) > 60_000;
  useEffect(() => void loadAccountProfiles(), [s.accountId, loadAccountProfiles]);
  // Ouverte pour savoir où il en est, en consommé comme partout dans HUD : un chiffre d'il y a plus d'une minute se relève.
  useEffect(() => {
    if (vieux && s.accountId) void probeAccountProfileUsage(s.accountId);
  }, [vieux, s.accountId, probeAccountProfileUsage]);
  if (!v) return null;
  const jauges = jaugesCompte(u, Date.now()).principales;
  const bloque = bloqueDit(u, Date.now());
  const non = raisonSansRedemarrage([s]);
  const arrete = ceQuiSArrete([s]);
  return (
    <div className="px-2 pt-1 pb-1.5">
      <p className="flex items-center gap-2 pb-1 text-sm">
        <RondCompte id={v.id} />
        <span className="min-w-0 truncate font-medium">{v.nom}</span>
      </p>
      {bloque && <p data-bloque className="pb-2 text-meta font-medium text-bad">{bloque} : la limite a refusé un agent.</p>}
      {v.vers && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 pb-2 text-meta">
          <p className="min-w-[60%] flex-1 text-accent-text">
            Passera sur {v.vers} {non ? "à la fin de ce qu'il fait." : arrete ? "au redémarrage." : "dans un instant."} {!non && arrete}
          </p>
          {!non && (
            <button type="button" data-item onClick={() => (close(), void redemarrer(s.title, [s.id]))} className="rounded-full border border-line bg-surface px-3 py-1 text-[13px] hover:bg-hover pointer-coarse:min-h-11">
              Redémarrer
            </button>
          )}
        </div>
      )}
      {jauges.map((j) => (
        <div key={j.nom} className="py-1">
          <div className="flex items-baseline gap-2 text-sm">
            <span className="min-w-0 flex-1 truncate">{j.nom}</span>
            <span className="shrink-0 text-meta text-muted tabular-nums">{j.pct} % utilisés</span>
          </div>
          <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-line">
            <div className={`h-full rounded-full ${j.ton === "bad" ? "bg-bad" : j.ton === "accent" ? "bg-accent" : "bg-live"}`} style={{ width: `${j.pct}%` }} />
          </div>
          {j.pied && <p className="mt-0.5 text-meta text-muted">{j.pied}</p>}
        </div>
      ))}
      {!jauges.length && <p className="py-1 text-meta text-muted">{u?.reason ?? "Relevé en cours…"}</p>}
      {u?.available && <p className="pt-1 text-2xs text-muted">{ageReleve(u.checkedAt)}</p>}
      {s.outside ? <p className="mt-2 border-t border-line pt-2 text-meta text-muted">Ouvert dans un terminal ou l'app Claude, qui tient son compte : relance-le là-bas pour en changer.</p> : <AutresComptes session={s} dit onFini={close} />}
    </div>
  );
}
