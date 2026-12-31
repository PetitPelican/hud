// La fenêtre Consommation (forme de Designer du 30/12) : trois colonnes égales, un trait entre deux, aucune carte ;
// au téléphone, l'une sous l'autre. Chaque compte Claude garde son nom et sa couleur.
import { useEffect, useState } from "react";
import type { ProviderId, Usage } from "../../../../packages/protocol/src/index.ts";
import { AVEC, bloqueDit, epuise, estCePoste, nomCompte } from "../lib/comptes.ts";
import { jaugesColonne, type JaugeColonne } from "../lib/conso.ts";
import { usePick, useStore, type AccountProfileItem } from "../lib/store.ts";
import { ageReleve, RELEVE_FRAIS_MS } from "../lib/usage.ts";
import { QuestionCompte } from "./ChoixCompte.tsx";
import { RondCompte } from "./CompteAgent.tsx";
import { Marque, NOM } from "./Marque.tsx";
import { D, Trait } from "./Pictos.tsx";
import { QuiConsomme } from "./AtelierConso.tsx";
import { Sheet } from "./Sheets.tsx";

const BOUTON = "shrink-0 rounded-full border px-2.5 py-1 text-[12.5px] leading-[18px] whitespace-nowrap max-md:min-h-11 max-md:px-3.5 max-md:text-sm";
const DISCRET = `${BOUTON} border-line bg-surface hover:bg-hover`;
const PLEIN = `${BOUTON} border-ink bg-ink font-medium text-bg hover:opacity-90`;
const BARRE = { bad: "bg-bad", accent: "bg-accent", live: "bg-live" } as const;

function Jauge({ j, serre }: { j: JaugeColonne; serre?: boolean }) {
  return (
    <div className={`grid grid-cols-[minmax(0,1fr)_auto] content-start gap-x-2.5 text-[13px] leading-[18px] ${serre ? "" : "mb-2.5"}`}>
      <span className="min-w-0 truncate" title={j.nom}>{j.nom}</span>
      <b className="font-medium tabular-nums">{j.pct} %</b>
      <div role="progressbar" aria-label={j.nom} aria-valuemin={0} aria-valuemax={100} aria-valuenow={j.pct} className="col-span-2 mt-[3px] mb-0.5 h-[5px] overflow-hidden rounded-full bg-line">
        <div className={`h-full rounded-full ${BARRE[j.ton]}`} style={{ width: `${j.pct && Math.max(j.pct, 2)}%` }} />
      </div>
      <small className={`col-span-2 text-xs leading-4 ${j.alerte ? "text-accent-text" : "text-muted"}`}>{j.alerte ?? j.pied}</small>
    </div>
  );
}

/** Ce qu'un compte montre sous son en-tête : blocage, limites, ou pourquoi il n'y a rien. */
function Releve({ u, seconde }: { u: Usage | null; seconde?: boolean }) {
  const maintenant = Date.now();
  const bloque = bloqueDit(u, maintenant);
  const jauges = jaugesColonne(u, maintenant);
  return (
    <>
      {bloque && <p data-bloque className="mb-2.5 text-[12.5px] leading-[18px] font-medium text-bad">{bloque} : la limite a refusé un agent.</p>}
      {!u && <p className="mb-2.5 text-[12.5px] text-muted">Relevé en cours…</p>}
      {u && !u.available && u.reason && <p className="mb-2.5 text-[12.5px] leading-[18px] text-muted">{u.reason}</p>}
      {seconde ? (
        <div className="grid grid-cols-2 gap-x-3.5">{jauges.slice(0, 2).map((j) => <Jauge key={j.nom} j={j} serre />)}</div>
      ) : (
        jauges.map((j) => <Jauge key={j.nom} j={j} />)
      )}
      {u?.available && u.reason && <p title={u.reason} className="mt-1 mb-2.5 text-[12.5px] leading-[18px] text-accent-text">{ageReleve(u.checkedAt)}, le suivant n'a pas abouti.</p>}
    </>
  );
}

function Colonne({ provider, releve }: { provider: ProviderId; releve: Usage | null }) {
  const { accountProfiles, profileAccounts, set } = usePick("accountProfiles", "profileAccounts", "set");
  const [bascule, setBascule] = useState<string | null>(null);
  const nomPoste = useStore((s) => s.remoteHosts.find((h) => h.id === s.activeHostId)?.name);
  const ou = nomPoste ? `sur ${nomPoste}` : estCePoste(window.location.hostname) ? "sur cet ordinateur" : "sur ton ordinateur";
  const profils = (accountProfiles?.profiles ?? []).filter((p) => p.provider === provider);
  const actifId = accountProfiles?.active[provider] ?? `${provider}-default`;
  const actif = profils.find((p) => p.id === actifId);
  const etat = profileAccounts[actifId];
  const plusieurs = provider === "claude" && profils.length > 1;
  const absent = etat?.installed === false;
  const debranche = etat?.connected === false;
  const adresse = (p: AccountProfileItem) => profileAccounts[p.id]?.email ?? p.email;
  const qui = !actif ? null : plusieurs ? nomCompte(actif) : (adresse(actif) ?? actif.nom ?? null);
  const aubout = epuise(releve, Date.now());
  return (
    <section data-colonne={provider} className="min-w-0 border-line max-md:py-3.5 max-md:first:pt-0 max-md:not-first:border-t md:border-l md:px-5 md:first:border-l-0 md:first:pl-1 md:last:pr-1">
      <header className="mb-3 grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-2 gap-y-px max-md:grid-cols-[auto_auto_minmax(0,1fr)]">
        <Marque service={provider} size={14} />
        <h3 className="text-sm leading-5 font-semibold">
          {NOM[provider]}
          {releve?.plan && <em className="ml-1 text-[12.5px] font-normal text-muted not-italic">{releve.plan}</em>}
        </h3>
        <p className="col-span-2 flex min-w-0 items-center gap-1.5 text-[12.5px] leading-[18px] text-muted max-md:col-span-1 max-md:justify-end">
          {absent ? (
            `Pas installé ${ou}`
          ) : debranche ? (
            "Pas connecté"
          ) : (
            qui && (
              <>
                {plusieurs && <RondCompte id={actifId} />}
                <span className="min-w-0 truncate" title={[qui, actif && adresse(actif)].filter((x, i, l) => x && l.indexOf(x) === i).join(" · ")}>{qui}</span>
                {plusieurs && <Trait d={D.ok} taille={13} trait={2.1} className="text-live" />}
                {plusieurs && <span className="sr-only">Compte utilisé</span>}
              </>
            )
          )}
        </p>
      </header>
      {!absent && debranche && <p className="mb-2.5 text-[12.5px] leading-[18px] text-muted">{AVEC[provider]}</p>}
      {absent ? null : debranche ? (
        <button type="button" onClick={() => set({ sheet: "settings_comptes" })} className={DISCRET}>
          Se connecter
        </button>
      ) : (
        <Releve u={releve} />
      )}
      {plusieurs &&
        profils
          .filter((p) => p.id !== actifId)
          .map((p) => {
            const u = accountProfiles?.usages[p.id] ?? null;
            const hors = profileAccounts[p.id]?.connected === false;
            return (
              <div key={p.id} data-autre-compte={p.id} className="mt-3.5 border-t border-line pt-3">
                <div className="mb-2 flex min-h-7 items-center justify-between gap-2 text-[12.5px] text-muted">
                  <span className="flex min-w-0 items-center gap-1.5">
                    <RondCompte id={p.id} />
                    <span className="min-w-0 truncate" title={[nomCompte(p), adresse(p)].filter(Boolean).join(" · ")}>{nomCompte(p)}</span>
                  </span>
                  {hors ? (
                    <button type="button" onClick={() => set({ sheet: "settings_comptes" })} className={DISCRET}>Se connecter</button>
                  ) : (
                    bascule !== p.id && (
                      <button type="button" aria-label="Utiliser ce compte" onClick={() => setBascule(p.id)} className={aubout && !epuise(u, Date.now()) ? PLEIN : DISCRET}>
                        Utiliser
                      </button>
                    )
                  )}
                </div>
                {bascule === p.id && <div className="mb-3"><QuestionCompte p={p} onFini={() => setBascule(null)} /></div>}
                {hors ? <p className="text-[12.5px] text-muted">Pas connecté</p> : <Releve u={u} seconde />}
              </div>
            );
          })}
    </section>
  );
}

export function UsageSheet() {
  const { usage, usages, accountProfiles, loadUsage, loadAccountProfiles, loadProfileAccount, probeAccountProfileUsage, set } = usePick("usage", "usages", "accountProfiles", "loadUsage", "loadAccountProfiles", "loadProfileAccount", "probeAccountProfileUsage", "set");
  const [busy, setBusy] = useState(false);
  const profils = accountProfiles?.profiles ?? [];
  const actifs = accountProfiles?.active;
  const ids = profils.map((p) => p.id).join(" ");
  // Les autres comptes Claude : leurs chiffres ne viennent pas avec ceux du compte utilisé.
  const autres = profils.filter((p) => p.provider === "claude" && p.id !== actifs?.claude).map((p) => p.id).join(" ");
  const releverAutres = (vieuxSeulement: boolean) =>
    Promise.all(autres.split(" ").filter((id) => id && (!vieuxSeulement || Date.now() - (accountProfiles?.usages[id]?.checkedAt ?? 0) > RELEVE_FRAIS_MS)).map((id) => probeAccountProfileUsage(id)));
  const relever = async () => {
    setBusy(true);
    await Promise.all([loadUsage(true), releverAutres(false)]);
    await loadAccountProfiles();
    setBusy(false);
  };
  // À l'ouverture : un relevé s'il est vieux de plus d'une minute.
  useEffect(() => {
    void loadAccountProfiles();
    if (!usage || Date.now() - usage.checkedAt > RELEVE_FRAIS_MS) void loadUsage(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    for (const id of ids.split(" ")) if (id) void loadProfileAccount(id);
  }, [ids, loadProfileAccount]);
  useEffect(() => {
    void releverAutres(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autres]);
  const colonnes: [ProviderId, Usage | null][] = [
    ["claude", usages.claude ?? usage],
    ["antigravity", usages.antigravity ?? null],
    ["opencode", usages.opencode ?? null],
  ];
  const lus = colonnes.flatMap(([, u]) => (u?.available ? [u.checkedAt] : []));
  return (
    <Sheet
      title="Consommation"
      maxWidth="md:max-w-4xl"
      onClose={() => set({ sheet: null })}
      actions={
        <button onClick={() => void relever()} disabled={busy} aria-label="Relever de nouveau" title="Relever tous les comptes" className="grid h-9 w-9 shrink-0 place-items-center rounded-lg text-muted hover:bg-hover hover:text-ink disabled:opacity-50 pointer-coarse:h-11 pointer-coarse:w-11">
          <svg width="17" height="17" viewBox="0 0 16 16" aria-hidden className={busy ? "animate-spin motion-reduce:animate-none" : ""}>
            <path d="M13 8a5 5 0 1 1-1.5-3.55M13 2.5v3h-3" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </button>
      }
    >
      <div data-colonnes className="grid pt-1 md:grid-cols-3">
        {colonnes.map(([p, u]) => (
          <Colonne key={p} provider={p} releve={u} />
        ))}
      </div>
      <QuiConsomme />
      <footer className="flex items-center justify-between gap-3 border-t border-line pt-2.5 text-[12.5px] text-muted max-md:pt-1">
        <span>{busy ? "Relevé en cours…" : lus.length ? ageReleve(Math.min(...lus)) : ""}</span>
        <button type="button" onClick={() => set({ sheet: "settings_comptes" })} className="py-1 text-ink hover:underline max-md:min-h-11 max-md:text-sm">
          Gérer les comptes
        </button>
      </footer>
    </Sheet>
  );
}
