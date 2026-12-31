// Le geste « Redémarrer », le même dans le menu d'une ligne, celui de l'en-tête et la page de l'agent.
import { useState } from "react";
import type { HarnaisAgentStatus, SessionSummary } from "../../../../packages/protocol/src/index.ts";
import { nomCourt, normPath, type Point, type Ton } from "../lib/atelier.ts";
import { ceQuiSArrete, ditRedemarrage, raisonSansRedemarrage, type ReponseRedemarrage } from "../lib/redemarrer.ts";
import { api, useStore } from "../lib/store.ts";
import { DISCRET, LignePoint } from "./AtelierBase.tsx";
import type { MenuItem } from "./Menu.tsx";

/** Un seul redémarrage à la fois par session : un second clic n'en lance pas un autre. */
const enCours = new Set<string>();

export async function redemarrer(nom: string, ids: string[]): Promise<void> {
  const libres = ids.filter((id) => !enCours.has(id));
  if (ids.length && !libres.length) return;
  for (const id of libres) enCours.add(id);
  const { set, loadHarnais } = useStore.getState();
  set({ notice: `${nom} redémarre…` });
  const reponses: ReponseRedemarrage[] = [];
  try {
    for (const id of libres) reponses.push(await api<{ reprise: boolean; eteint?: true }>(`/api/sessions/${id}/redemarrer`, { method: "POST" }).catch((e: Error) => ({ erreur: e.message })));
    set({ notice: ditRedemarrage(nom, reponses) });
    await loadHarnais();
  } finally {
    for (const id of libres) enCours.delete(id);
  }
}

const CONFIRMER = "Redémarrer quand même ?";

/** L'entrée « Redémarrer » d'un menu « … », pour la session d'un agent. */
export function entreeRedemarrer(s: SessionSummary, nom: string): MenuItem {
  const non = raisonSansRedemarrage([s]);
  const arrete = ceQuiSArrete([s]);
  return {
    label: "Redémarrer",
    icone: "redemarrer",
    disabled: Boolean(non),
    detail: non ?? arrete ?? undefined,
    confirm: arrete ? CONFIRMER : undefined,
    run: () => void redemarrer(nom, [s.id]),
  };
}

/** La ligne « Version » de la page d'un agent, avec son « Redémarrer » quand elle ne le propose pas déjà. */
export function LigneVersion({ p, agent }: { p: Omit<Point, "ton"> & { ton: Ton | null }; agent: HarnaisAgentStatus }) {
  const sessions = useStore((s) => s.sessions);
  const [arme, setArme] = useState(false);
  // Déjà proposé par la ligne, ou inutile : la version viendrait encore de l'inscription générale en retard.
  if (p.geste?.fait.quoi === "redemarrer" || agent.priseEnRetard) return <LignePoint p={p} />;
  const c = normPath(agent.cwd);
  const siennes = Object.values(sessions).filter((s) => !s.archived && s.kind !== "chat" && normPath(s.cwd) === c);
  const non = siennes.length ? raisonSansRedemarrage(siennes) : "Pas de session ouverte : il sera à jour à la prochaine.";
  const arrete = non ? null : ceQuiSArrete(siennes);
  const dit = !siennes.length ? non : non ? `Redémarrer : ${non.charAt(0).toLowerCase()}${non.slice(1)}` : arrete;
  return (
    <LignePoint
      p={{ ...p, phrase: dit ? `${p.phrase} ${dit}` : p.phrase }}
      autre={
        <button
          type="button"
          disabled={Boolean(non)}
          onBlur={() => setArme(false)}
          onClick={() => {
            if (arrete && !arme) return setArme(true);
            setArme(false);
            void redemarrer(nomCourt(agent), siennes.map((s) => s.id));
          }}
          className={`${DISCRET} disabled:opacity-50`}
        >
          {arme ? CONFIRMER : "Redémarrer"}
        </button>
      }
    />
  );
}
