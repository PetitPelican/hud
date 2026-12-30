// L'onglet Git : la branche, ce qui attend d'être envoyé, ce qui est prêt pour un commit, l'historique.
import { useCallback, useEffect, useMemo, useState } from "react";
import type { CommitDetail, DepotEcran, LigneCommit } from "../../../../packages/protocol/src/depot.ts";
import type { SessionSummary } from "../../../../packages/protocol/src/index.ts";
import { demander, detail, recuperer, useDepot, useSuiviDepot, verifier, type Refus } from "../lib/depot.ts";
import { age, diffDe, graphe, s, type Rangee } from "../lib/depot-vue.ts";
import { useStore } from "../lib/store.ts";
import { standingText } from "../lib/worktree.ts";
import { Fenetre, Picto, Saisie, type Ouverte } from "./GitCommun.tsx";
import { LARGEUR_PANNEAU, PoigneePanneau, RightPanelBar } from "./RightPanelBar.tsx";

export function GitOnglet({ session }: { session: SessionSummary }) {
  const depot = useSuiviDepot(session);
  const set = useStore((x) => x.set);
  const refus = useDepot((x) => x.refus[session.id]);
  const occupe = useDepot((x) => x.occupe[session.id]);
  const lecture = useDepot((x) => x.lecture[session.id]);
  const [ouverte, setOuverte] = useState<Ouverte | null>(null);
  const fermer = useCallback(() => setOuverte(null), []);
  const voir = useCallback((path: string) => (useDepot.setState({ vise: path }), set({ panel: "diff" })), [set]);
  const pret = Boolean(depot?.distant && !depot.travail);
  // L'onglet s'ouvre : le serveur a-t-il avancé ?
  useEffect(() => {
    if (pret) void verifier(session.id);
  }, [session.id, pret]);
  return (
    <aside aria-label="Git" className={`relative flex h-full w-full min-w-0 flex-col border-l border-line bg-bg pt-[env(safe-area-inset-top)] lg:shrink-0 ${LARGEUR_PANNEAU}`}>
      <PoigneePanneau />
      <RightPanelBar active="git" onClose={() => set({ panel: null })} />
      <div className="gp">
        {depot === undefined && <p className="gi">Lecture…</p>}
        {depot === null && <p className="gi mal">Impossible de lire l'état du dépôt.</p>}
        {depot && !depot.repo && <p className="gi">Ce dossier n'est pas un dépôt git.</p>}
        {depot?.repo && (
          <>
            <div className="gh">
              <div className="t">
                <b title={depot.branche ?? undefined}>{depot.branche ?? "Aucune branche"}</b>
                <small>
                  {depot.nom}
                  {depot.distant ? "" : ", sur ce poste seulement"}
                  {depot.copie ? ", copie isolée" : ""}
                </small>
              </div>
              {depot.distant?.web && (
                <a className="gd" href={depot.distant.web} target="_blank" rel="noreferrer noopener" title={`Ouvrir le dépôt sur ${depot.distant.hote}`}>
                  <Picto nom="ouvrir" t={14} />
                  Voir sur {depot.distant.hote}
                </a>
              )}
            </div>
            {lecture && (
              <p className="gi" role="status">
                Lecture du dépôt…
              </p>
            )}
            {depot.travail && <p className="gi">L'agent travaille : commit et envoi attendent la fin de son tour.</p>}
            {!depot.branche && <p className="gi">Le dépôt n'est sur aucune branche : ni commit ni envoi d'ici.</p>}
            {depot.enCours && <p className="gi">Une opération ({depot.enCours}) est restée en cours dans ce dépôt.</p>}
            {depot.verification && <p className="gi">Dernière lecture du serveur impossible : {depot.verification}</p>}
            <Attente session={session} depot={depot} refus={refus} occupe={occupe} ouvrir={(ancre) => setOuverte({ quoi: "pousser", ancre })} />
            {depot.copie && <Copie depot={depot} />}
            {depot.fichiers.length > 0 && (
              <section>
                <div className="gr">
                  <h2>Prêt pour un commit</h2>
                  <span>
                    {depot.fichiers.length} fichier{s(depot.fichiers.length)}
                  </span>
                </div>
                <div className="gc">
                  <Saisie id={session.id} depot={depot} voir={voir} />
                </div>
              </section>
            )}
            <section>
              <div className="gr">
                <h2>Historique</h2>
                {!depot.fichiers.length && <span>rien à enregistrer</span>}
              </div>
              <div className="gc">{depot.historique.length ? <Historique id={session.id} depot={depot} /> : <p className="gi vide">Pas encore de commit.</p>}</div>
            </section>
          </>
        )}
      </div>
      {ouverte && depot && <Fenetre id={session.id} depot={depot} ouverte={ouverte} fermer={fermer} />}
    </aside>
  );
}

const TITRES: Record<Refus["geste"], string> = { commit: "Commit refusé", pousser: "L'envoi n'est pas parti", recuperer: "Récupération impossible", verifier: "Lecture du serveur impossible" };

/** Ce qui attend : un refus, un retard à récupérer, ou des commits à envoyer. Rien quand tout est à jour. */
function Attente({ session, depot, refus, occupe, ouvrir }: { session: SessionSummary; depot: DepotEcran; refus: Refus | null | undefined; occupe: boolean | undefined; ouvrir: (ancre: HTMLElement) => void }) {
  const n = depot.envoi?.total ?? 0;
  const demandeAgent = (quoi: string) => (
    <button type="button" className="gd" onClick={() => demander(session.id, quoi)}>
      Demander à l'agent
    </button>
  );
  const refuse = refus ? (
    <div className="gc">
      <div className="gn mal" role="alert">
        <Picto nom="alerte" />
        <p>
          {TITRES[refus.geste]}
          <small>{refus.texte}</small>
        </p>
        {demandeAgent(`Sur la branche ${depot.branche ?? "(aucune)"}, mon geste git a été refusé : « ${refus.texte} ». Règle la cause sans envoi forcé et sans perdre de travail.`)}
      </div>
    </div>
  ) : null;
  if (depot.retard)
    return (
      <>
        {refuse}
        <div className="gc">
          <div className="gn">
            <Picto nom="prendre" />
            <p>
              {depot.retard} commit{s(depot.retard)} à récupérer d'abord<small>Quelqu'un a envoyé du travail sur {depot.branche}</small>
            </p>
            <button type="button" className="gd" disabled={depot.travail || occupe} onClick={() => void recuperer(session.id)}>
              Récupérer
            </button>
          </div>
        </div>
      </>
    );
  // Sans serveur : le dire, une fois qu'il y a des commits à garder.
  if (!depot.distant && depot.head)
    return (
      <>
        {refuse}
        <div className="gc">
          <div className="gn">
            <Picto nom="nuage" />
            <p>
              Ce dépôt reste sur ce poste<small>Aucun GitHub ou équivalent n'y est relié</small>
            </p>
          </div>
        </div>
      </>
    );
  if (!n) return refuse;
  return (
    <>
      {refuse}
      <div className="gc">
        <div className="gn">
          <Picto nom="nuage" />
          <p>
            {n} commit{s(n)} pas encore sur {depot.distant!.hote}
            <small>{depot.envoi!.base === null ? "La branche y sera créée" : `Branche ${depot.branche}`}</small>
          </p>
          <button type="button" className={`gd ${depot.fichiers.some((f) => f.agent) ? "" : "fort"}`} disabled={depot.travail || occupe} onClick={(e) => ouvrir(e.currentTarget)}>
            <Picto nom="pousser" t={14} />
            Pousser
          </button>
        </div>
      </div>
    </>
  );
}

/** La copie isolée d'une session : où en est sa branche, et la demande de fusion après l'envoi. */
function Copie({ depot }: { depot: DepotEcran }) {
  const c = depot.copie!;
  return (
    <section aria-label="Copie isolée">
      <div className="gr">
        <h2>Copie isolée</h2>
      </div>
      <p className="gi">{standingText(c, c)}</p>
      {c.fusion && (
        <p className="gi">
          <a className="lien" href={c.fusion} target="_blank" rel="noreferrer noopener">
            Ouvrir la demande de fusion
          </a>
        </p>
      )}
      {!c.remote && <p className="gi">Ce dépôt n'a pas de dépôt distant : la branche reste ici, à fusionner à la main.</p>}
    </section>
  );
}

const HAUT = 32;

function Dessin({ r, attente, propre, colonnes }: { r: Rangee; attente: boolean; propre: boolean; colonnes: number }) {
  // Deux colonnes comme la maquette ; au-delà elles se serrent plutôt que de prendre la ligne.
  const pas = colonnes > 5 ? 56 / (colonnes - 1) : 14;
  const x = (c: number) => 15 + pas * c;
  const largeur = Math.max(40, x(colonnes - 1) + 11);
  const m = HAUT / 2;
  const teinte = (p: boolean) => (p ? "var(--accent)" : "var(--muted)");
  return (
    <svg className="g" width={largeur} viewBox={`0 0 ${largeur} ${HAUT}`} preserveAspectRatio="none" fill="none" aria-hidden>
      {r.traits.map((t, i) => {
        const [de, a, y] = [x(t.de), x(t.a), t.haut ? 0 : m];
        const d = de === a ? `M${de} ${y}V${y + m}` : t.haut ? `M${de} 0C${de} 11 ${a} 5 ${a} ${m}` : `M${de} ${m}C${de} ${m + 11} ${a} ${m + 5} ${a} ${HAUT}`;
        return <path key={i} d={d} stroke={teinte(t.propre)} strokeWidth="1.6" vectorEffect="non-scaling-stroke" />;
      })}
      <circle cx={x(r.colonne)} cy={m} r="4" fill={attente ? "var(--raised)" : teinte(propre)} stroke={teinte(propre)} strokeWidth="1.6" />
    </svg>
  );
}

function Historique({ id, depot }: { id: string; depot: DepotEcran }) {
  const { rangees, colonnes } = useMemo(() => graphe(depot.historique), [depot.historique]);
  const [ouvert, setOuvert] = useState<string | null>(null);
  return (
    <>
      {depot.historique.map((c, i) => (
        <div key={c.sha}>
          <button type="button" className={`gl ${c.propre ? "" : "autre"}`} aria-expanded={ouvert === c.sha} title={c.sujet} onClick={() => setOuvert(ouvert === c.sha ? null : c.sha)}>
            <Dessin r={rangees[i]!} attente={c.attente} propre={c.propre} colonnes={colonnes} />
            <b>{c.sujet}</b>
            {c.branches.length > 0 && (
              <span className={`r ${c.branches[0] === depot.branche ? "ici" : ""}`} title={c.branches.join(", ")}>
                <span>{c.branches[0]}</span>
                {c.branches.length > 1 && `+${c.branches.length - 1}`}
              </span>
            )}
            {c.nuage && depot.distant && (
              <span className="r" title={`Là où en est ${depot.distant.hote}`}>
                <Picto nom="nuage" t={13} />
                <span>{depot.distant.hote}</span>
              </span>
            )}
            <span className="q">{age(c.quand)}</span>
          </button>
          {ouvert === c.sha && <Detail id={id} c={c} />}
        </div>
      ))}
    </>
  );
}

function Detail({ id, c }: { id: string; c: LigneCommit }) {
  const [lu, setLu] = useState<CommitDetail | string | null>(null);
  const [vu, setVu] = useState<string | null>(null);
  useEffect(() => {
    let perime = false;
    detail(id, c.sha).then(
      (d) => !perime && setLu(d),
      (e: Error) => !perime && setLu(e.message),
    );
    return () => {
      perime = true;
    };
  }, [id, c.sha]);
  return (
    <div className={`gv ${c.propre ? "propre" : ""}`}>
      <p>
        {c.par}, {c.sha.slice(0, 7)}
        {c.attente ? ", pas encore envoyé" : ""}
      </p>
      {lu === null && <p>Lecture…</p>}
      {typeof lu === "string" && <p className="mal">{lu}</p>}
      {lu &&
        typeof lu !== "string" &&
        lu.fichiers.map((f) => (
          <div key={f.path}>
            <button type="button" aria-expanded={vu === f.path} title="Voir ce qui change" onClick={() => setVu(vu === f.path ? null : f.path)}>
              <span className="chemin">{f.path}</span>
              <span className="d">
                {f.plus !== null && <span className="p">+{f.plus}</span>}
                {f.moins !== null && <span className="m">−{f.moins}</span>}
              </span>
            </button>
            {vu === f.path && <Lignes l={diffDe(lu.diff, f.path)} />}
          </div>
        ))}
    </div>
  );
}

const Lignes = ({ l }: { l: string[] }) =>
  l.length ? (
    <pre>
      {l.map((x, i) => (
        <div key={i} className={x.startsWith("+") ? "diff-add" : x.startsWith("-") ? "diff-del" : ""}>
          {x || " "}
        </div>
      ))}
    </pre>
  ) : (
    <p>Rien à montrer pour ce fichier (binaire, ou différence trop longue).</p>
  );
