// Les dossiers des agents dans l'Atelier (formes de Designer, « Ajouts ») : le menu en bout de ligne, les fenêtres
// « Rattacher », « Ajouter » et « Supprimer », les dossiers mis de côté, et ceux d'un agent sur sa fiche.
import { useEffect, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import type { HarnaisAgentStatus, LectureSuppression, ProviderId } from "../../../../packages/protocol/src/index.ts";
import { nomCourt, normPath } from "../lib/atelier.ts";
import { agentsPossibles, annuler, cePart, cheminDit, detacher, dossiersAjoutables, ecarter, lireSuppression, ouvrirFenetre, rattacher, remettre, supprimer, useDossiers } from "../lib/dossiers.ts";
import { NOMS_SERVICE } from "../lib/reglage-defaut.ts";
import { useReglages } from "../lib/reglages-service.ts";
import { useStore } from "../lib/store.ts";
import { DISCRET, ouvrirPage } from "./AtelierBase.tsx";
import { Picto } from "./AtelierVisuel.tsx";
import { MoreMenu, type MenuItem } from "./Menu.tsx";
import "./atelier-agents.css";

/** « ⋯ » au bout d'une ligne. Rien d'un service d'avant, qui ne sait pas ces gestes. */
export function MenuDossier({ agent }: { agent: HarnaisAgentStatus }) {
  // La suppression se fait sur le poste lui-même : d'un autre, elle n'est pas offerte (la fiche le dit).
  const distant = useStore((s) => s.activeHostId !== null);
  if (agent.estAgent === undefined) return null;
  const items: MenuItem[] = [
    { label: "Rattacher à un autre agent", detail: "Il travaillera aussi dans ce dossier", run: () => ouvrirFenetre({ sorte: "rattacher", cwd: agent.cwd }) },
    { label: "Ce n'est pas un agent", detail: "Il quitte la liste, rien n'est effacé", run: () => void ecarter(agent) },
    ...(distant ? [] : [{ label: "Supprimer de l'ordinateur…", danger: true, run: () => ouvrirFenetre({ sorte: "supprimer", cwd: agent.cwd }) }]),
  ];
  return <MoreMenu items={items} label={`Gérer le dossier de ${nomCourt(agent)}`} className="dz-p grid" bouton={<span aria-hidden>⋯</span>} />;
}

function Fenetre({ titre, children }: { titre: string; children: ReactNode }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === "Escape" && ouvrirFenetre(null);
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, []);
  return createPortal(
    <div className="dz-v" onMouseDown={(e) => (e.stopPropagation(), e.target === e.currentTarget && ouvrirFenetre(null))}>
      <div className="dz-d" role="dialog" aria-modal="true" aria-label={titre}>
        <h2>{titre}</h2>
        {children}
      </div>
    </div>,
    document.body,
  );
}

function Erreur() {
  const erreur = useDossiers((s) => s.erreur);
  return erreur ? (
    <p role="alert" className="dz-e">
      {erreur}
    </p>
  ) : null;
}

/** Un choix parmi des dossiers, puis le geste. */
function Choisir({ titre, phrase, choix, geste, fait }: { titre: string; phrase: string; choix: { cwd: string; nom: string; chemin?: string }[]; geste: string; fait: (cwd: string) => void }) {
  const occupe = useDossiers((s) => s.occupe);
  const [choisi, setChoisi] = useState<string | null>(null);
  const retenu = choisi ?? choix[0]?.cwd ?? null;
  return (
    <Fenetre titre={titre}>
      <p>{choix.length ? phrase : "Aucun autre dossier à proposer sur ce poste."}</p>
      {choix.length > 0 && (
        <ul>
          {choix.map((c) => (
            <li key={c.cwd}>
              <label className="dz-r">
                <input type="radio" name="dz-choix" checked={retenu === c.cwd} onChange={() => setChoisi(c.cwd)} />
                <span>
                  {c.nom}
                  {c.chemin && <small>{c.chemin}</small>}
                </span>
              </label>
            </li>
          ))}
        </ul>
      )}
      <Erreur />
      <div className="dz-b">
        <button type="button" onClick={() => ouvrirFenetre(null)}>
          Annuler
        </button>
        {choix.length > 0 && (
          <button type="button" className="fort" disabled={occupe || !retenu} onClick={() => retenu && fait(retenu)}>
            {geste}
          </button>
        )}
      </div>
    </Fenetre>
  );
}

function Supprimer({ agent, apres }: { agent: HarnaisAgentStatus; apres?: () => void }) {
  const occupe = useDossiers((s) => s.occupe);
  const [lu, setLu] = useState<LectureSuppression | { echec: string } | null>(null);
  const [nom, setNom] = useState("");
  useEffect(() => {
    let vivant = true;
    void lireSuppression(agent.cwd).then(
      (l) => vivant && setLu(l),
      (e: Error) => vivant && setLu({ echec: e.message }),
    );
    return () => {
      vivant = false;
    };
  }, [agent.cwd]);
  const l = lu && !("echec" in lu) ? lu : null;
  const refus = lu && "echec" in lu ? lu.echec : (l?.refus ?? null);
  return (
    <Fenetre titre={`Supprimer « ${nomCourt(agent)} » ?`}>
      {!lu ? (
        <p>Lecture du dossier…</p>
      ) : refus || !l ? (
        <p role="alert" className="dz-e">
          {refus}
        </p>
      ) : (
        <>
          <p>Son dossier part à la Corbeille de ce poste. Tu peux le reprendre tant qu'elle n'est pas vidée. Ses conversations sont gardées dans les archives.</p>
          <ul>
            {cePart(l).map((x) => (
              <li key={x.texte} className={x.alerte ? "am" : ""}>
                {x.texte}
              </li>
            ))}
          </ul>
          <label htmlFor="dz-nom">Écris {l.nom} pour confirmer</label>
          <input id="dz-nom" value={nom} autoComplete="off" autoCapitalize="off" spellCheck={false} onChange={(e) => setNom(e.target.value)} />
        </>
      )}
      <Erreur />
      <div className="dz-b">
        <button type="button" onClick={() => ouvrirFenetre(null)}>
          {refus ? "Fermer" : "Annuler"}
        </button>
        {l && !l.refus && (
          <button type="button" className="ko" disabled={occupe || nom !== l.nom} onClick={() => void supprimer(agent.cwd, nom, nomCourt(agent)).then((ok) => ok && apres?.())}>
            {occupe ? "…" : "Mettre à la Corbeille"}
          </button>
        )}
      </div>
    </Fenetre>
  );
}

/** La fenêtre ouverte, s'il y en a une. `apresSuppression` : la page qui portait le dossier n'a plus rien à montrer. */
export function FenetresDossiers({ apresSuppression }: { apresSuppression?: () => void }) {
  const fenetre = useDossiers((s) => s.fenetre);
  const agents = useStore((s) => s.harnais?.agents) ?? [];
  // La page fermée, sa fenêtre part avec elle.
  useEffect(() => () => ouvrirFenetre(null), []);
  const a = fenetre && agents.find((x) => normPath(x.cwd) === normPath(fenetre.cwd));
  if (!fenetre || !a) return null;
  if (fenetre.sorte === "supprimer") return <Supprimer agent={a} apres={apresSuppression} />;
  if (fenetre.sorte === "ajouter")
    return (
      <Choisir
        titre={`Ajouter un dossier à « ${nomCourt(a)} »`}
        phrase="Il travaillera aussi dans ce dossier. Rien n'est déplacé."
        choix={dossiersAjoutables(agents, a).map((x) => ({ cwd: x.cwd, nom: x.name, chemin: cheminDit(x.cwd) }))}
        geste="Ajouter"
        fait={(cwd) => {
          const d = agents.find((x) => x.cwd === cwd);
          if (d) void rattacher(d, a);
        }}
      />
    );
  return (
    <Choisir
      titre={`Rattacher « ${nomCourt(a)} »`}
      phrase="L'agent choisi garde ses consignes et sa mémoire, et travaille aussi dans ce dossier. Rien n'est déplacé."
      choix={agentsPossibles(agents, a.cwd).map((x) => ({ cwd: x.cwd, nom: x.name }))}
      geste="Rattacher"
      fait={(cwd) => {
        const chef = agents.find((x) => x.cwd === cwd);
        if (chef) void rattacher(a, chef);
      }}
    />
  );
}

/** Sous la liste : les dossiers mis de côté, repliés. */
export function DossiersDeCote() {
  const agents = useStore((s) => s.harnais?.agents);
  const erreur = useDossiers((s) => (s.fenetre ? null : s.erreur));
  const [ouvert, setOuvert] = useState(false);
  const cotes = (agents ?? []).filter((a) => a.misDeCote);
  return (
    <>
      {erreur && (
        <p role="alert" className="dz-e mt-3">
          {erreur}
        </p>
      )}
      {cotes.length > 0 && (
        <section aria-label="Dossiers mis de côté" data-cote>
          <button type="button" className="dz-t" aria-expanded={ouvert} onClick={() => setOuvert(!ouvert)}>
            <Picto nom="car" taille={13} className={ouvert ? "rotate-90" : ""} />
            Dossiers mis de côté <span className="tabular-nums">{cotes.length}</span>
          </button>
          {ouvert && (
            <div className="atv-liste">
              {cotes.map((a) => (
                <div key={a.cwd} className="dz-c">
                  <span>
                    <b>{nomCourt(a)}</b>
                    <small>{cheminDit(a.cwd)}</small>
                  </span>
                  <button type="button" aria-label={`Remettre ${nomCourt(a)}`} onClick={() => void remettre(a.cwd)}>
                    Remettre
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>
      )}
    </>
  );
}

/** Ce qui vient de changer, et « Annuler » quand le geste se défait. */
export function AvisDossier() {
  const avis = useDossiers((s) => s.avis);
  const occupe = useDossiers((s) => s.occupe);
  const reglage = useReglages((s) => s.fait);
  if (!avis || reglage) return null;
  return (
    <div className="atv-lot" role="status" data-avis>
      <span className="n">
        {avis.texte}
        <span className="text-muted">{avis.detail}</span>
      </span>
      <span className="fin">
        {avis.annuler && (
          <button type="button" disabled={occupe} onClick={() => void annuler()} className={DISCRET}>
            Annuler
          </button>
        )}
        <button type="button" aria-label="Fermer" onClick={() => useDossiers.setState({ avis: null })} className="grid h-9 w-9 place-items-center rounded-lg text-muted hover:text-ink">
          <Picto nom="x" />
        </button>
      </span>
    </div>
  );
}

/** Sur la fiche : le dossier principal, puis les rattachés. */
export function SesDossiers({ agent, moteur }: { agent: HarnaisAgentStatus; moteur: ProviderId }) {
  const erreur = useDossiers((s) => (s.fenetre ? null : s.erreur));
  if (!agent.estAgent) return null;
  const rattaches = agent.dossiers ?? [];
  return (
    <section className="atv-bl" data-dossiers>
      <h2 className="atv-h2">Ses dossiers</h2>
      <div className="atv-liste">
        <div className="dz-c">
          <span>
            <b>{cheminDit(agent.cwd)}</b>
            <small>Principal : ses consignes et sa mémoire</small>
          </span>
        </div>
        {rattaches.map((d) => (
          <div key={d} className="dz-c">
            <span>
              <b>{cheminDit(d)}</b>
              <small>{moteur === "claude" ? "Il y travaille aussi" : "Rattaché"}</small>
            </span>
            <button type="button" aria-label={`Détacher ${cheminDit(d)}`} onClick={() => void detacher(d)}>
              Détacher
            </button>
          </div>
        ))}
        <div className="dz-c">
          <span>
            <small>
              {moteur !== "claude"
                ? `${NOMS_SERVICE[moteur]} ne reçoit pas les dossiers rattachés : il travaille dans le principal seulement.`
                : rattaches.length
                  ? "Pris en compte au prochain démarrage de sa session."
                  : ""}
            </small>
          </span>
          <button type="button" onClick={() => ouvrirFenetre({ sorte: "ajouter", cwd: agent.cwd })}>
            Ajouter un dossier
          </button>
        </div>
      </div>
      {erreur && (
        <p role="alert" className="dz-e mt-2">
          {erreur}
        </p>
      )}
    </section>
  );
}

/** En bas de la fiche : le mettre de côté, ou le supprimer. */
export function GestesDuDossier({ agent }: { agent: HarnaisAgentStatus }) {
  const distant = useStore((s) => s.activeHostId !== null);
  if (!agent.estAgent) return null;
  return (
    <section className="atv-bl">
      <div className="atv-liste">
        <div className="dz-c">
          <span>
            <b>Ce n'est pas un agent</b>
            <small>Il quitte la liste, rien n'est effacé.</small>
          </span>
          <button type="button" onClick={() => void ecarter(agent).then((ok) => ok && ouvrirPage("agents"))}>
            Mettre de côté
          </button>
        </div>
        <div className="dz-c">
          <span>
            <b>Supprimer de l'ordinateur</b>
            <small>{distant ? "Cela se fait sur le poste lui-même, pas depuis un autre." : "Le dossier part à la Corbeille."}</small>
          </span>
          {!distant && (
            <button type="button" className="ko" onClick={() => ouvrirFenetre({ sorte: "supprimer", cwd: agent.cwd })}>
              Supprimer…
            </button>
          )}
        </div>
      </div>
    </section>
  );
}
