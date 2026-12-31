// « Brancher les gardes » : le geste de l'humain pour un agent dont Claude ne charge pas le harnais.
import { useState } from "react";
import type { BrancherGardesResult, HarnaisAgentStatus, ProviderId } from "../../../../packages/protocol/src/index.ts";
import { gardesAgent } from "../lib/atelier.ts";
import { gardesOpencode } from "../lib/gardes.ts";
import { api, useStore } from "../lib/store.ts";
import { DISCRET, LignePoint } from "./AtelierBase.tsx";

export function LigneGardes({ agent, moteur }: { agent: HarnaisAgentStatus; moteur: ProviderId }) {
  const [encours, setEncours] = useState(false);
  const [rate, setRate] = useState<{ cwd: string; raison: string } | null>(null);
  const p = gardesAgent(agent, moteur);
  if (!p) return null;
  const brancher = async () => {
    setEncours(true);
    setRate(null);
    const r = await api<BrancherGardesResult>("/api/harnais/agent/gardes", { method: "POST", body: JSON.stringify({ cwd: agent.cwd }) }).catch((e: Error): BrancherGardesResult => ({ ok: false, raison: e.message, message: null }));
    if (r.ok) {
      useStore.getState().set({ notice: r.message });
      await useStore.getState().loadHarnais();
    } else setRate({ cwd: agent.cwd, raison: r.raison ?? "raison inconnue" });
    setEncours(false);
  };
  // L'échec d'un autre agent ne se montre pas sur cette page.
  const raison = rate?.cwd === agent.cwd ? rate.raison : null;
  return (
    <div className="atv-nu">
      <LignePoint
        p={{ ...p, phrase: raison ? `${p.phrase} Le branchement n'a pas abouti : ${raison}` : p.phrase }}
        autre={
          <button type="button" disabled={encours} onClick={() => void brancher()} className={`${DISCRET} disabled:opacity-50`}>
            {encours ? "Branchement…" : "Brancher les gardes"}
          </button>
        }
      />
    </div>
  );
}

/** Les gardes chez OpenCode : posées et retirées pour tous ses agents, sur ce seul clic. */
export function LigneGardesOpencode() {
  const p = gardesOpencode(useStore((s) => s.harnais?.opencode));
  const [encours, setEncours] = useState(false);
  const [rate, setRate] = useState<string | null>(null);
  if (!p) return null;
  const agir = async () => {
    setEncours(true);
    setRate(null);
    const r = await api<BrancherGardesResult>("/api/harnais/opencode", { method: "POST", body: JSON.stringify({ geste: p.geste }) }).catch((e: Error): BrancherGardesResult => ({ ok: false, raison: e.message, message: null }));
    if (r.ok) useStore.getState().set({ notice: r.message });
    else setRate(r.raison ?? "raison inconnue");
    await useStore.getState().loadHarnais();
    setEncours(false);
  };
  const geste = p.geste === "poser" ? "Poser les gardes" : "Retirer les gardes";
  return (
    <div className="atv-nu">
      <LignePoint
        p={{ cle: p.cle, titre: p.titre, ton: p.ton, phrase: rate ? `${p.phrase} Ça n'a pas abouti : ${rate}` : p.phrase, geste: null, ...(p.technique ? { technique: p.technique } : {}) }}
        autre={
          <button type="button" disabled={encours} onClick={() => void agir()} className={`${DISCRET} disabled:opacity-50`}>
            {encours ? "En cours…" : geste}
          </button>
        }
      />
    </div>
  );
}
