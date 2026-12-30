// Changer de compte Claude : pour un seul agent, ou pour tous. Chaque conversation reste, le compte change quand l'agent
// redémarre dessus : tout de suite au repos, sinon à la fin de son tour (demandé le 30/12/2026 ; forme de Designer).
import { useEffect, useState } from "react";
import type { SessionSummary, SuiteCompte } from "../../../../packages/protocol/src/index.ts";
import { quiChange, compteSuivant, consoCourte, nomCompte } from "../lib/comptes.ts";
import { usePick, useStore, type AccountProfileItem } from "../lib/store.ts";
import { RondCompte } from "./CompteAgent.tsx";
import type { MenuItem } from "./Menu.tsx";
import { D, Trait } from "./Pictos.tsx";

const BASE = "inline-flex shrink-0 items-center justify-center whitespace-nowrap rounded-full px-3.5 py-1.5 text-[13px] disabled:opacity-50 max-md:min-h-11 max-md:text-sm";
const PLEIN = BASE + " bg-ink font-medium text-bg hover:opacity-90";
const DISCRET = BASE + " border border-line bg-surface hover:bg-hover";
const LIEN = "whitespace-nowrap px-1 text-[13px] text-muted hover:text-ink disabled:opacity-50 max-md:min-h-11 max-md:text-sm";
const MON_AGENT = "Tous mes agents";
const RESTE = "Au repos, ils redémarrent tout de suite dessus ; au travail, à la fin de leur tour. Les conversations restent.";

/** Qui passe sur ce compte ? `agent` : ouverte depuis un agent, elle propose aussi de ne changer que lui. */
export function QuestionCompte({ p, agent, onFini }: { p: AccountProfileItem; agent?: SessionSummary; onFini: () => void }) {
  const { activateAccountProfile, choisirCompte, sessions } = usePick("activateAccountProfile", "choisirCompte", "sessions");
  const [busy, setBusy] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const { changent: n, aPart } = quiChange(Object.values(sessions), p.id);
  const activer = async (qui: SuiteCompte) => {
    setBusy(true);
    const e = await activateAccountProfile(p.id, qui);
    setBusy(false);
    setErreur(e);
    if (!e) onFini();
  };
  return (
    <div role="group" aria-label={`Passer sur ${nomCompte(p)}`} data-question-compte className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2.5 text-[13px]">
      <span className="min-w-[min(100%,14rem)] flex-1">
        <span className="block font-medium">Qui passe sur ce compte ?</span>
        <span className="block text-muted">
          {RESTE}
          {agent && n > 0 && ` Avec « ${n > 1 ? `Mes ${n} agents` : MON_AGENT} », les nouveaux agents suivront.`}
          {aPart > 0 && ` ${aPart} agent${aPart > 1 ? "s réglés à part gardent le leur" : " réglé à part garde le sien"}.`}
        </span>
      </span>
      <span className="flex flex-wrap items-center gap-2">
        {agent ? (
          <button type="button" disabled={busy} onClick={() => (setBusy(true), void choisirCompte(agent.id, p.id).then(onFini))} className={DISCRET}>
            Cet agent seulement
          </button>
        ) : (
          <button type="button" disabled={busy} onClick={() => void activer("nouveaux")} className={n ? DISCRET : PLEIN}>
            Nouveaux agents seulement
          </button>
        )}
        {n > 0 && (
          <button type="button" disabled={busy} onClick={() => void activer("tous")} className={PLEIN}>
            {agent ? (n > 1 ? `Mes ${n} agents` : MON_AGENT) : n > 1 ? `Aussi mes ${n} agents` : "Aussi mon agent"}
          </button>
        )}
        {/* Sous les jauges, la ligne du compte referme déjà. */}
        {!agent && (
          <button type="button" disabled={busy} onClick={onFini} className={LIEN}>
            Annuler
          </button>
        )}
      </span>
      {erreur && <p className="w-full text-bad [overflow-wrap:anywhere]">{erreur}</p>}
    </div>
  );
}

/** Les comptes Claude où un agent peut passer : ceux dont on ne sait pas qu'ils sont déconnectés. */
export function useComptesClaude(): AccountProfileItem[] {
  const { accountProfiles, profileAccounts } = usePick("accountProfiles", "profileAccounts");
  return (accountProfiles?.profiles ?? []).filter((p) => p.provider === "claude" && profileAccounts[p.id]?.connected !== false);
}

/** Sous les jauges d'un agent : les autres comptes, à un clic. */
export function AutresComptes({ session, dit, onFini }: { session: SessionSummary; /** Le compte qui attend est déjà dit au-dessus. */ dit?: boolean; onFini: () => void }) {
  const { accountProfiles, loadProfileAccount } = usePick("accountProfiles", "loadProfileAccount");
  const [choisi, setChoisi] = useState<string | null>(null);
  const comptes = useComptesClaude();
  const tous = comptes.map((p) => p.id).join();
  useEffect(() => {
    for (const id of tous ? tous.split(",") : []) void loadProfileAccount(id);
  }, [tous, loadProfileAccount]);
  const suivant = compteSuivant(session);
  const autres = comptes.filter((p) => p.id !== suivant);
  if (!autres.length || session.outside) return null;
  return (
    <div className="mt-2 border-t border-line pt-2">
      {!dit && session.accountNext && <p className="pb-1.5 text-meta text-muted">Passera sur {session.accountNext.nom} au redémarrage.</p>}
      <p className="pb-1 text-sm font-medium">Changer de compte</p>
      {autres.map((p) => (
        <div key={p.id}>
          <button type="button" role="menuitem" data-item aria-expanded={choisi === p.id} onClick={() => setChoisi(choisi === p.id ? null : p.id)} className="-mx-1.5 flex w-[calc(100%+12px)] items-center gap-2 rounded-lg px-1.5 py-1.5 text-left hover:bg-hover focus-visible:bg-hover focus-visible:outline-none">
            <span className="min-w-0 flex-1">
              <span className="flex items-center gap-2 text-sm"><RondCompte id={p.id} /><span className="min-w-0 truncate">{nomCompte(p)}</span></span>
              <span className="block text-meta text-muted">{consoCourte(accountProfiles?.usages[p.id], Date.now()) ?? "Consommation pas encore relevée"}</span>
            </span>
            <Trait d={D.droite} taille={12} className={"text-muted " + (choisi === p.id ? "-rotate-90" : "rotate-90")} />
          </button>
          {choisi === p.id && <div className="pb-2"><QuestionCompte p={p} agent={session} onFini={onFini} /></div>}
        </div>
      ))}
    </div>
  );
}

/** « Compte Claude › » du menu d'un agent ; rien avec un seul compte. */
export function useEntreeCompte(s: SessionSummary | null | undefined): MenuItem[] {
  const comptes = useComptesClaude();
  const vue = useStore((x) => x.accountProfiles);
  if (!s || s.provider !== "claude" || comptes.length < 2) return [];
  if (s.outside) return [{ label: "Compte Claude", icone: "compte", disabled: true, detail: "Ouvert dans un terminal ou l'app Claude, qui tient son compte." }];
  const { choisirCompte } = useStore.getState();
  const actif = comptes.find((p) => p.id === vue?.active.claude);
  return [
    {
      label: "Compte Claude",
      icone: "compte",
      pied: "Au repos, il redémarre tout de suite dessus ; sinon à la fin de son tour. La conversation reste.",
      submenu: [
        { label: "Comme les nouveaux agents", detail: actif && nomCompte(actif), coche: !s.accountFixe, separe: true, run: () => void choisirCompte(s.id, null) },
        ...comptes.map((p) => ({ label: nomCompte(p), detail: consoCourte(vue?.usages[p.id], Date.now()) ?? undefined, coche: Boolean(s.accountFixe) && compteSuivant(s) === p.id, run: () => void choisirCompte(s.id, p.id) })),
      ],
    },
  ];
}
