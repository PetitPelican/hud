// L'onglet Git, à la façon d'un éditeur de code : en haut la branche, puis « Changements » (message, commit, fichiers),
// puis « Graphe » (l'historique dessiné). Chaque partie se plie, et le trait entre les deux se déplace.
import { useCallback, useEffect, useRef, useState } from "react";
import type { DepotEcran } from "../../../../packages/protocol/src/depot.ts";
import type { SessionSummary } from "../../../../packages/protocol/src/index.ts";
import { agir, demander, lire, montrerHistorique, oublierRefus, recuperer, useDepot, useSuiviDepot, verifier, type Refus } from "../lib/depot.ts";
import { coches, s } from "../lib/depot-vue.ts";
import { keep, pref, useStore } from "../lib/store.ts";
import { standingText } from "../lib/worktree.ts";
import { Autres, Fichiers, MisDeCote, Partie, Saisie } from "./GitChangements.tsx";
import { Fenetre, type Ouverte } from "./GitCommun.tsx";
import { Graphe } from "./GitGraphe.tsx";
import { lier, menuBranches, menuPrincipal, reunir, type Contexte } from "./GitMenus.tsx";
import { Outil, Picto } from "./GitPictos.tsx";
import { FenetreQuestion, type Question } from "./GitQuestion.tsx";
import { MoreMenu } from "./Menu.tsx";
import { LARGEUR_PANNEAU, PoigneePanneau, RightPanelBar } from "./RightPanelBar.tsx";

type Reglages = { changements: boolean; graphe: boolean; arbre: boolean; part: number };
const ORIGINE: Reglages = { changements: true, graphe: true, arbre: false, part: 0.55 };

export function GitOnglet({ session }: { session: SessionSummary }) {
  const depot = useSuiviDepot(session);
  const set = useStore((x) => x.set);
  const [ouverte, setOuverte] = useState<Ouverte | null>(null);
  const [question, setQuestion] = useState<Question | null>(null);
  const fermer = useCallback(() => setOuverte(null), []);
  const fermerQuestion = useCallback(() => setQuestion(null), []);
  const pret = Boolean(depot?.distant && !depot.travail);
  // L'onglet s'ouvre : le serveur a-t-il avancé ?
  useEffect(() => {
    if (pret) void verifier(session.id);
  }, [session.id, pret]);
  return (
    <aside aria-label="Git" className={`relative flex h-full w-full min-w-0 flex-col border-l border-line bg-bg pt-[env(safe-area-inset-top)] lg:shrink-0 ${LARGEUR_PANNEAU}`}>
      <PoigneePanneau />
      <RightPanelBar active="git" onClose={() => set({ panel: null })} />
      {depot?.repo ? (
        <Depot key={session.id} session={session} depot={depot} demanderA={setQuestion} pousser={(ancre) => setOuverte({ quoi: "pousser", ancre })} />
      ) : (
        <div className="gp">
          {depot === undefined && <p className="gi">Lecture…</p>}
          {depot === null && <p className="gi mal">Impossible de lire l'état du dépôt.</p>}
          {depot && <p className="gi">Ce dossier n'est pas un dépôt git.</p>}
        </div>
      )}
      {ouverte && depot && <Fenetre id={session.id} depot={depot} ouverte={ouverte} fermer={fermer} />}
      {question && <FenetreQuestion key={question.titre} id={session.id} q={question} fermer={fermerQuestion} />}
    </aside>
  );
}

function Depot({ session, depot, demanderA, pousser }: { session: SessionSummary; depot: DepotEcran; demanderA: (q: Question) => void; pousser: (ancre: HTMLElement) => void }) {
  const { id } = session;
  const refus = useDepot((x) => x.refus[id]);
  const occupe = useDepot((x) => x.occupe[id]);
  const vue = useDepot((x) => x.vue[id]?.vue ?? "toutes");
  // Le menu « … » dépend des cases cochées et du message : il se refait avec eux.
  useDepot((x) => x.choix[id]);
  useDepot((x) => Boolean(x.messages[id]?.trim()));
  const [r, setR] = useState<Reglages>(() => ({ ...ORIGINE, graphe: window.innerWidth >= 640, ...pref<Partial<Reglages>>("git.vue", {}) }));
  const regler = (patch: Partial<Reglages>) =>
    setR((avant) => {
      const n = { ...avant, ...patch };
      keep("git.vue", n);
      return n;
    });
  // Un seul élément déplié à la fois : un fichier, un travail de côté ou un commit.
  const [deplie, setDeplie] = useState<{ cle: string; avec: string | null } | null>(null);
  const voir = useCallback((cle: string) => setDeplie((d) => (d?.cle === cle ? null : { cle, avec: null })), []);
  const tete = useRef<HTMLDivElement>(null);
  const corps = useRef<HTMLDivElement>(null);
  const histoire = useRef<HTMLDivElement>(null);
  const [relit, setRelit] = useState(false);
  const c: Contexte = { id, depot, demanderA, pousser: () => tete.current && pousser(tete.current), deplier: (cle, avec) => setDeplie({ cle, avec: avec ?? null }) };
  // Les lignes gardées en mémoire lisent toujours le contexte du moment.
  const ctx = useRef(c);
  ctx.current = c;
  const relire = async (serveur: boolean) => {
    setRelit(true);
    await (serveur ? verifier(id, true) : lire(id));
    setRelit(false);
  };
  const fige = depot.travail || Boolean(occupe);
  const n = depot.envoi?.total ?? 0;
  const attendent = depot.retard ? `${depot.retard} commit${s(depot.retard)} à récupérer` : n ? `${n} commit${s(n)} à pousser` : undefined;
  const glisser = (e: React.PointerEvent<HTMLDivElement>) => {
    const zone = corps.current!.getBoundingClientRect();
    e.currentTarget.setPointerCapture(e.pointerId);
    const trait = e.currentTarget;
    const bouge = (ev: PointerEvent) => regler({ part: Math.min(0.85, Math.max(0.15, (ev.clientY - zone.top) / zone.height)) });
    const fin = () => {
      trait.removeEventListener("pointermove", bouge);
      trait.removeEventListener("lostpointercapture", fin);
    };
    trait.addEventListener("pointermove", bouge);
    trait.addEventListener("lostpointercapture", fin);
  };
  return (
    <div className="gp gpv">
      <div className="gh" ref={tete}>
        <MoreMenu
          items={menuBranches(c)}
          label={`Branche ${depot.branche ?? "aucune"}`}
          aGauche
          className="gbr"
          bouton={
            <>
              <Picto nom="git" t={15} />
              <b>{depot.branche ?? "Aucune branche"}</b>
              <Picto nom="bas" t={12} />
            </>
          }
        />
        <small title={depot.racine}>
          {depot.nom}
          {depot.copie ? ", copie isolée" : ""}
        </small>
        <MoreMenu items={menuPrincipal(c)} label="Autres gestes Git" className="go1 grid" />
      </div>
      <Etats session={session} depot={depot} refus={refus} c={c} />
      <div className="gpc" ref={corps}>
        <Partie
          titre="Changements"
          compte={depot.fichiers.length}
          ouverte={r.changements}
          basculer={() => regler({ changements: !r.changements })}
          part={r.graphe ? r.part : 1}
          outils={
            <>
              <Outil nom={r.arbre ? "liste" : "arbre"} label={r.arbre ? "Voir en liste" : "Ranger par dossier"} faire={() => regler({ arbre: !r.arbre })} />
              <Outil nom="relire" label="Relire les fichiers" disabled={relit} faire={() => void relire(false)} />
            </>
          }
        >
          {(depot.fichiers.length > 0 || !attendent) && <Saisie id={id} depot={depot} c={c} attend={Boolean(attendent)} />}
          <Suite depot={depot} c={c} occupe={fige} pousser={pousser} id={id} />
          <div className="gfs">
            <Fichiers id={id} depot={depot} enArbre={r.arbre} ouvert={deplie?.cle ?? null} voir={voir} ctx={ctx} />
            <MisDeCote c={c} ouvert={deplie?.cle ?? null} voir={voir} />
          </div>
        </Partie>
        {r.changements && r.graphe && (
          <div
            className="gtr"
            role="separator"
            aria-orientation="horizontal"
            aria-label="Partager la hauteur entre Changements et Graphe"
            aria-valuenow={Math.round(r.part * 100)}
            aria-valuemin={15}
            aria-valuemax={85}
            tabIndex={0}
            onPointerDown={glisser}
            onDoubleClick={() => regler({ part: ORIGINE.part })}
            onKeyDown={(e) => {
              const pas = e.key === "ArrowUp" ? -0.05 : e.key === "ArrowDown" ? 0.05 : 0;
              if (!pas) return;
              e.preventDefault();
              regler({ part: Math.min(0.85, Math.max(0.15, r.part + pas)) });
            }}
          />
        )}
        <Partie
          titre="Graphe"
          plie={attendent}
          ouverte={r.graphe}
          basculer={() => regler({ graphe: !r.graphe })}
          part={r.changements ? 1 - r.part : 1}
          outils={
            <>
              <MoreMenu
                label="Branches montrées"
                className="gch grid"
                bouton={<span>{vue === "toutes" ? "Toutes" : "Celle-ci"}</span>}
                items={[
                  { label: "Toutes les branches", run: () => void montrerHistorique(id, { vue: "toutes" }) },
                  { label: depot.branche ? `${depot.branche} et son serveur` : "Le commit en cours", run: () => void montrerHistorique(id, { vue: "branche" }) },
                ]}
              />
              <Outil nom="viser" label="Aller au commit en cours" faire={() => histoire.current?.querySelector(`[data-sha="${depot.head}"]`)?.scrollIntoView({ block: "center" })} />
              {depot.distant && (
                <>
                  <Outil nom="lire" label="Lire le serveur" disabled={fige || relit} faire={() => void relire(true)} />
                  <Outil nom="prendre" label={depot.retard ? `Récupérer ${depot.retard} commit${s(depot.retard)}` : "Rien à récupérer"} disabled={fige || !depot.retard || n > 0} faire={() => void recuperer(id)} />
                  <Outil nom="pousser" label={n ? "Pousser" : "Rien à pousser"} disabled={fige || !n || depot.retard > 0} faire={pousser} />
                </>
              )}
            </>
          }
        >
          <div className="gfs" ref={histoire}>
            <Graphe depot={depot} ctx={ctx} ouvert={deplie?.cle ?? null} avec={deplie?.avec ?? null} voir={voir} />
          </div>
        </Partie>
      </div>
    </div>
  );
}

const TITRES: Record<string, string> = { commit: "Commit refusé", pousser: "L'envoi n'est pas parti", recuperer: "Récupération impossible", verifier: "Lecture du serveur impossible" };

/** Ce qu'il faut savoir avant d'agir : un refus, une opération restée en cours, l'agent au travail. Rien quand tout va. */
function Etats({ session: { id }, depot, refus, c }: { session: SessionSummary; depot: DepotEcran; refus: Refus | null | undefined; c: Contexte }) {
  return (
    <>
      {refus && (
        <div className="gn mal" role="alert">
          <Picto nom="alerte" />
          <p>
            {TITRES[refus.geste] ?? "Geste refusé"}
            <small>{refus.texte}</small>
          </p>
          <button type="button" className="gd" onClick={() => oublierRefus(id)}>
            Fermer
          </button>
          <button type="button" className="gd" onClick={() => demander(id, `Sur la branche ${depot.branche ?? "(aucune)"}, mon geste git a été refusé : « ${refus.texte} ». Règle la cause sans envoi forcé et sans perdre de travail.`)}>
            Demander à l'agent
          </button>
        </div>
      )}
      {depot.travail && <p className="gi">L'agent travaille : commit et envoi attendent la fin de son tour.</p>}
      {!depot.branche && <p className="gi">Le dépôt n'est sur aucune branche : ni commit ni envoi d'ici.</p>}
      {depot.enCours && (
        <div className="gn">
          <Picto nom="alerte" />
          <p>
            Une opération est restée en cours<small>{depot.enCours}</small>
          </p>
          <button type="button" className="gd" disabled={depot.travail} onClick={() => c.demanderA({ titre: `Abandonner : ${depot.enCours}`, texte: "Le dossier revient à son état d'avant. Ce qui a déjà été réglé dans les fichiers en conflit est perdu.", bouton: "Abandonner", danger: true, faire: () => agir(id, "abandonner") })}>
            Abandonner…
          </button>
        </div>
      )}
      {depot.verification && <p className="gi">Dernière lecture du serveur impossible : {depot.verification}</p>}
      {depot.copie && <Copie depot={depot} />}
    </>
  );
}

/** Sous le commit : ce qui attend côté serveur, en un bouton. */
function Suite({ id, depot, c, occupe, pousser }: { id: string; depot: DepotEcran; c: Contexte; occupe: boolean; pousser: (ancre: HTMLElement) => void }) {
  const choix = useDepot((x) => x.choix[id]);
  const n = depot.envoi?.total ?? 0;
  const seul = !coches(depot.fichiers, choix).length;
  const fort = seul ? "fort" : "";
  if (!depot.distant)
    return depot.head ? (
      <div className="gsu">
        <button type="button" className="gd plein" disabled={occupe} title="Aucun GitHub ou équivalent n'est relié à ce dépôt" onClick={() => lier(c)}>
          <Picto nom="nuage" t={15} />
          Sur ce poste seulement : relier à un serveur…
        </button>
      </div>
    ) : null;
  if (depot.retard) {
    const fusion = n ? reunir(c) : null;
    return (
      <div className="gsu gbt">
        <button type="button" className={`gd plein ${fort}`} disabled={occupe} title={fusion?.detail ?? `Quelqu'un a envoyé du travail sur ${depot.branche}`} onClick={() => (fusion ? fusion.run!() : void recuperer(id))}>
          <Picto nom="prendre" t={14} />
          {fusion ? `Récupérer ${depot.retard} commit${s(depot.retard)} en fusionnant` : `Récupérer ${depot.retard} commit${s(depot.retard)}`}
        </button>
        {seul && <Autres c={c} />}
      </div>
    );
  }
  if (!n) return null;
  return (
    <div className="gsu gbt">
      <button type="button" className={`gd plein ${fort}`} disabled={occupe} title={`Vers ${depot.distant.hote}`} onClick={(e) => pousser(e.currentTarget)}>
        <Picto nom="pousser" t={14} />
        {depot.envoi!.base === null ? `Publier ${depot.branche} : ${n} commit${s(n)}` : `Pousser ${n} commit${s(n)}`}
      </button>
      {seul && <Autres c={c} />}
    </div>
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
