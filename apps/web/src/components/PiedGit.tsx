// Sous la saisie, à gauche : le dépôt et la branche, « Commit » et « Pousser ».
import { useCallback, useState } from "react";
import type { SessionSummary } from "../../../../packages/protocol/src/index.ts";
import { useDepot, useSuiviDepot } from "../lib/depot.ts";
import { coches, s } from "../lib/depot-vue.ts";
import { railByDefault, useStore } from "../lib/store.ts";
import { Fenetre, type Ouverte } from "./GitCommun.tsx";
import { Picto } from "./GitPictos.tsx";

export function PiedGit({ session }: { session: SessionSummary }) {
  const depot = useSuiviDepot(session);
  const panel = useStore((x) => x.panel);
  const set = useStore((x) => x.set);
  const choix = useDepot((x) => x.choix[session.id]);
  const refus = useDepot((x) => x.refus[session.id]);
  const [ouverte, setOuverte] = useState<Ouverte | null>(null);
  const fermer = useCallback(() => setOuverte(null), []);
  const lecture = useDepot((x) => x.lecture[session.id]);
  if (!depot?.repo) return null;
  const n = depot.fichiers.length;
  const choisis = coches(depot.fichiers, choix).length;
  const aEnvoyer = depot.envoi?.total ?? 0;
  const mal = Boolean(depot.retard || (refus?.geste === "pousser" && aEnvoyer));
  const branche = depot.branche ?? "aucune branche";
  const basculer = (quoi: Ouverte["quoi"], ancre: HTMLElement) => setOuverte(ouverte?.quoi === quoi ? null : { quoi, ancre });
  return (
    <div className="gt-place">
      <div className="gt" role="group" aria-label="Dépôt git">
        <button type="button" className="br" aria-expanded={panel === "git"} title={`${depot.nom}, branche ${branche} : ouvrir l'onglet Git`} onClick={() => (fermer(), set({ panel: panel === "git" ? railByDefault() : "git" }))}>
          <Picto nom="git" t={15} />
          <i>{depot.nom}</i>
          <b>{branche}</b>
        </button>
        <span className="sep" />
        <button
          type="button"
          className="ac"
          aria-label={`Commit${choisis ? ` de ${choisis} fichier${s(choisis)}` : ""}`}
          aria-expanded={ouverte?.quoi === "commit"}
          title={depot.travail ? "Attend la fin du tour de l'agent" : n ? "Enregistrer ces fichiers dans un commit" : "Aucun fichier modifié"}
          disabled={!n || depot.travail}
          onClick={(e) => basculer("commit", e.currentTarget)}
        >
          <Picto nom="commit" t={15} />
          <span>Commit</span>
          {choisis > 0 && <span className="n">{choisis}</span>}
        </button>
        {depot.distant && (
          <button
            type="button"
            className={`ac ${mal ? "mal" : ""}`}
            aria-label={lecture ? "Pousser : lecture du dépôt…" : `Pousser${aEnvoyer ? ` ${aEnvoyer} commit${s(aEnvoyer)}` : ""}`}
            aria-expanded={ouverte?.quoi === "pousser"}
            title={lecture ? "Lecture du dépôt…" : depot.travail ? "Attend la fin du tour de l'agent" : mal ? "À régler dans l'onglet Git" : aEnvoyer ? `Envoyer ${aEnvoyer} commit${s(aEnvoyer)} sur ${depot.distant.hote}` : depot.branche ? `Tout est déjà sur ${depot.distant.hote}` : "Aucune branche à envoyer"}
            disabled={!(aEnvoyer || mal) || depot.travail || lecture}
            onClick={(e) => (mal ? (fermer(), set({ panel: "git" })) : basculer("pousser", e.currentTarget))}
          >
            <Picto nom="pousser" t={15} />
            {lecture ? <span>Lecture du dépôt…</span> : <span className="mot">Pousser</span>}
            {!lecture && aEnvoyer > 0 && <span className="n">{aEnvoyer}</span>}
          </button>
        )}
      </div>
      {ouverte && <Fenetre key={ouverte.quoi} id={session.id} depot={depot} ouverte={ouverte} fermer={fermer} />}
    </div>
  );
}
