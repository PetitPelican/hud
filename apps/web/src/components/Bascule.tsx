// Passer un agent d'un moteur à un autre : d'un bouton en haut de sa conversation, ou depuis la page Agents
// de l'Atelier (`lib/changement.ts`), qui redit ici ce que la bascule va faire.
import { useState } from "react";
import type { ProviderId, SessionSummary } from "../../../../packages/protocol/src/index.ts";
import { ciblesBascule } from "../lib/comptes.ts";
import { useReleveServices, useServices } from "../lib/services.ts";
import { useStore } from "../lib/store.ts";
import { PROVIDER } from "./Composer.tsx";
import { Marque } from "./Marque.tsx";
import { MoreMenu } from "./Menu.tsx";

/** Ce que la bascule va faire, dit avant de le faire : ce qui se coupe d'abord. `attente` : qui ne passera pas. */
export function effet(sessions: SessionSummary[], target: ProviderId, attente = ""): string {
  const dehors = sessions.filter((s) => s.outside).length;
  const tasks = sessions.reduce((n, s) => n + (s.tasks?.length ?? 0), 0);
  const parts: string[] = [];
  if (tasks) parts.push(`${tasks > 1 ? `${tasks} tâches en fond seront coupées` : "La tâche en fond sera coupée"} par la bascule.`);
  if (attente) parts.push(attente);
  if (dehors) parts.push(`${dehors > 1 ? `${dehors} agents ouverts dans l'app Claude y seront fermés` : "Il sera fermé dans l'app Claude"} : HUD ${dehors > 1 ? "les" : "le"} mènera ensuite, même de retour sur ${PROVIDER.claude.name}.`);
  parts.push("La conversation reste, son contexte récent est repris au prochain message.");
  return parts.join(" ");
}

/** Une confirmation, puis la bascule. Rend `false` si l'humain a renoncé. */
export async function basculer(session: SessionSummary, target: ProviderId): Promise<boolean> {
  const hasTasks = Boolean(session.tasks?.length);
  if (!window.confirm(`Passer « ${session.title} » sur ${PROVIDER[target].name} ?\n\n${effet([session], target)}`)) return false;
  await useStore.getState().switchProvider(session.id, target, hasTasks);
  return true;
}

const ARROWS = "M3 6.5h11M11 3.5l3 3-3 3M15 11.5H4M7 14.5l-3-3 3-3";

export function BoutonBascule({ session }: { session: SessionSummary }) {
  const providers = useStore((s) => s.providers);
  useReleveServices(true);
  const { etat } = useServices();
  const [busy, setBusy] = useState(false);
  const cibles = ciblesBascule(session.provider, providers.map((p) => ({ id: p.id, etat: etat(p.id) })));
  const [premiere] = cibles;
  if (!premiere) return null;
  // Un seul autre moteur : le bouton y mène. Plusieurs : il ouvre leur liste.
  const unique = cibles.length === 1 ? premiere : null;
  const said = unique ? `Passer sur ${PROVIDER[unique].name}` : "Passer sur un autre moteur";
  const vers = (target: ProviderId) => {
    setBusy(true);
    void basculer(session, target).finally(() => setBusy(false));
  };
  // Sous 400 px, il prendrait la place du nom : la bascule est dans le menu du moteur, sous la saisie.
  const classes = "flex h-9 shrink-0 items-center gap-1.5 rounded-lg px-2 text-xs text-muted hover:bg-surface hover:text-ink disabled:opacity-50 max-md:h-11 max-[400px]:hidden group-data-[serre]/tete:px-1.5";
  const fleches = (
    <svg width="17" height="17" viewBox="0 0 18 18" aria-hidden className={busy ? "animate-pulse" : ""}>
      <path d={ARROWS} fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
  if (!unique)
    return <MoreMenu label={said} className={classes} bouton={fleches} items={cibles.map((t) => ({ label: PROVIDER[t].name, disabled: busy, run: () => vers(t) }))} />;
  return (
    <button type="button" disabled={busy} onClick={() => vers(unique)} aria-label={said} title={said} className={classes}>
      {fleches}
      <Marque service={unique} />
      <span className="max-lg:hidden group-data-[serre]/tete:hidden">{PROVIDER[unique].name}</span>
    </button>
  );
}
