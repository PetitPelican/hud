// La page Agents de l'Atelier (formes de Designer du 30/12, validées par l'humain) : deux onglets, « Tes agents » et
// « Réglages par défaut » ; on coche des agents pour changer leur moteur, leur modèle ou leurs sous-agents.
import { useEffect, useMemo, useState } from "react";
import type { HarnaisAgentStatus, OutputStyle, ProviderId, SessionSummary } from "../../../../packages/protocol/src/index.ts";
import type { AgentRegle, ReglagesEtat } from "../../../../packages/protocol/src/reglages.ts";
import { etatAgent, groupesAgents, nomCourt, normPath, presentation } from "../lib/atelier.ts";
import { useChangement } from "../lib/changement.ts";
import { compteSuivant } from "../lib/comptes.ts";
import { useDossiers } from "../lib/dossiers.ts";
import { moteurAgent, passeMoteur, valeursAgent, type Coche as AgentCoche } from "../lib/moteurs.ts";
import { celuiDu, ditEffort, ditModele, MOTEURS, NOMS_SERVICE, passe, ROLES, type Filtre } from "../lib/reglage-defaut.ts";
import { useReglages } from "../lib/reglages-service.ts";
import { useStore } from "../lib/store.ts";
import { ouvrirSession, resumeConsignes, sessionDe } from "./AtelierAgent.tsx";
import { Bascule, DISCRET, ouvrirPage, PLEIN, Tete } from "./AtelierBase.tsx";
import { BarreChangement } from "./AtelierChangement.tsx";
import { AvisDossier, DossiersDeCote, FenetresDossiers, MenuDossier } from "./AtelierDossiers.tsx";
import { CLASSES, Marquee, TableMoteurs, TableRoles, type Classe } from "./AtelierMoteurs.tsx";
import { Avatar, JaugeContexte, Picto } from "./AtelierVisuel.tsx";
import { useComptesClaude } from "./ChoixCompte.tsx";
import { Select } from "./Select.tsx";
import "./atelier-agents.css";

export const STYLES: readonly { value: OutputStyle; label: string; hint: string }[] = [
  { value: "default", label: "Naturel", hint: "Style naturel de l'agent" },
  { value: "concise", label: "Concis", hint: "Court, direct, faits d'abord" },
  { value: "explanatory", label: "Explicatif", hint: "Explique le pourquoi et les choix" },
  { value: "learning", label: "Apprentissage", hint: "Guide pas à pas pour comprendre" },
  { value: "proactive", label: "Proactif", hint: "Anticipe les risques et la suite" },
];

/** Les conversations réglées à la main que les moteurs et les rôles ne touchent pas. */
function Gardees({ n }: { n: number }) {
  const occupe = useReglages((s) => s.occupe);
  return (
    <div className="atv-com" data-gardees={n}>
      <span className="text-muted">{n > 1 ? `${n} conversations ouvertes gardent leur propre modèle ou effort.` : `${n} conversation ouverte garde son propre modèle ou effort.`}</span>
      <span className="fin">
        <button type="button" disabled={occupe} onClick={() => void useReglages.getState().suivre()} className={DISCRET}>
          {n > 1 ? "Les faire suivre" : "La faire suivre"}
        </button>
      </span>
    </div>
  );
}

/** Ce qui vient de changer, et « Annuler ». `nomDe` : pour dire l'agent d'une case écartée. */
export function Bandeau({ nomDe }: { nomDe: (cle: string) => string }) {
  const fait = useReglages((s) => s.fait);
  const occupe = useReglages((s) => s.occupe);
  if (!fait) return null;
  return (
    <div className="atv-lot" role="status" data-lot="fait">
      <span className="n">
        {fait.texte}
        <span className="text-muted">{fait.detail}</span>
        {fait.ignores.map((i) => (
          <span key={i.cle + i.champ} className="text-accent-text">
            {nomDe(i.cle)} : {i.raison}
          </span>
        ))}
      </span>
      <span className="fin">
        {fait.annulation && (
          <button type="button" disabled={occupe} onClick={() => void useReglages.getState().annuler()} className={DISCRET}>
            Annuler
          </button>
        )}
        <button type="button" aria-label="Fermer" onClick={() => useReglages.getState().oublier()} className="grid h-9 w-9 place-items-center rounded-lg text-muted hover:text-ink">
          <Picto nom="x" />
        </button>
      </span>
    </div>
  );
}

/** Sous les règles : le style de réponse, les sous-agents en parallèle, et ce qui a sa page. */
function Commun() {
  const prefs = useStore((s) => s.agentPrefs);
  const sauver = useStore((s) => s.saveAgentPrefs);
  return (
    <div className="atv-com">
      <span>
        <span className="text-muted">Style de réponse</span>
        <Select aria-label="Style de réponse" value={prefs.outputStyle} onChange={(v) => void sauver({ outputStyle: v as OutputStyle })} options={[...STYLES]} menuMinWidth={230} />
      </span>
      <span>
        <span className="text-muted">Sous-agents en parallèle</span>
        <Bascule nom="Sous-agents en parallèle" on={prefs.dynamicWorkflows} onChange={() => void sauver({ dynamicWorkflows: !prefs.dynamicWorkflows })} />
      </span>
      <span className="fin">
        <button type="button" data-aide="atelier-regles" onClick={() => ouvrirPage("regles")} className={DISCRET}>
          Règles communes
        </button>
        <button type="button" data-aide="atelier-roles" onClick={() => ouvrirPage("roles")} className={DISCRET}>
          Autres réglages
        </button>
      </span>
    </div>
  );
}

type Ligne = { agent: HarnaisAgentStatus; regle: AgentRegle | null; session: SessionSummary | null; moteur: ProviderId; ton: "ok" | "accent" | "muted"; classe: Classe; sous: string; groupe: string };

const FILTRES: readonly [Filtre, string][] = [["tous", "Tous"], ["travail", "Au travail"], ["attente", "T'attendent"], ["repos", "Au repos"], ["part", "Réglés à part"]];
const POINT: Partial<Record<Filtre, string>> = { travail: "bg-ok", attente: "bg-accent", repos: "bg-muted" };

/** Les réglages lus à l'ouverture de la page : le service ne prévient pas les autres écrans. */
export function useReglagesLus(): { etat: ReglagesEtat | null; erreur: string | null } {
  const poste = useStore((s) => s.activeHostId);
  useEffect(() => {
    void useReglages.getState().lire();
  }, [poste]);
  return { etat: useReglages((s) => (s.poste === poste ? s.etat : null)), erreur: useReglages((s) => s.lectureErreur) };
}

export function ErreurReglages() {
  const erreur = useReglages((s) => s.erreur);
  const lecture = useReglages((s) => s.lectureErreur);
  const reprise = useReglages((s) => s.repriseErreur);
  const lu = useReglages((s) => s.etat !== null);
  const ancien = useReglages((s) => s.ancien);
  if (ancien)
    return (
      <p role="alert" className="mt-4 text-sm text-muted [overflow-wrap:anywhere]">
        {lecture}
      </p>
    );
  const dit = erreur ? `Le réglage n'a pas été enregistré : ${erreur}` : lecture ? `${lu ? "Les réglages n'ont pas pu être relus" : "Les réglages par défaut n'ont pas pu être lus"} : ${lecture}` : null;
  return (
    <>
      {dit && (
        <div role="alert" className="mt-4 flex flex-wrap items-center gap-3 text-sm text-bad">
          <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{dit}</span>
          <button type="button" onClick={() => (useReglages.setState({ erreur: null }), void useReglages.getState().lire())} className={DISCRET + " text-ink"}>
            Réessayer
          </button>
        </div>
      )}
      {reprise && (
        <p role="alert" className="mt-3 text-[13px] text-bad [overflow-wrap:anywhere]">
          Les modèles choisis avant sur cet appareil n'ont pas pu être repris : {reprise}
        </p>
      )}
    </>
  );
}

export function PageAgents() {
  const harnais = useStore((s) => s.harnais);
  const sessions = useStore((s) => s.sessions);
  const prefere = useStore((s) => s.draftProvider);
  const { etat, erreur } = useReglagesLus();
  const comptes = useComptesClaude();
  const chargerComptes = useStore((s) => s.loadProfileAccount);
  const { choisis, ouvert, cocher, ouvrir: ouvrirBarre, fermer } = useChangement();
  const fait = useReglages((s) => s.fait);
  const [onglet, setOnglet] = useState<"agents" | "defaut">("agents");
  const [filtre, setFiltre] = useState<Filtre>("tous");
  const [moteur, setMoteur] = useState("");
  const [rangement, setRangement] = useState<"role" | "equipe">("role");
  const [recherche, setRecherche] = useState("");
  // Au téléphone, les filtres attendent sous un bouton : les agents viennent d'abord.
  const [filtrer, setFiltrer] = useState(false);
  const filtres = (filtre !== "tous" ? 1 : 0) + (moteur ? 1 : 0);
  const [ouvre, setOuvre] = useState<string | null>(null);
  useEffect(
    () => () => {
      useReglages.getState().oublier();
      useChangement.getState().fermer();
      useDossiers.setState({ avis: null, erreur: null });
    },
    [],
  );
  const tousComptes = comptes.map((p) => p.id).join();
  useEffect(() => {
    for (const id of tousComptes ? tousComptes.split(",") : []) void chargerComptes(id);
  }, [tousComptes, chargerComptes]);

  const lignes = useMemo((): Ligne[] => {
    const regles = new Map((etat?.agents ?? []).map((a) => [normPath(a.chemin), a]));
    return groupesAgents(harnais?.agents ?? []).flatMap((g) =>
      g.liste.map((agent) => {
        const regle = regles.get(normPath(agent.cwd)) ?? null;
        const session = sessionDe(sessions, agent.cwd);
        const ton = etatAgent(session).ton;
        const dit = presentation(resumeConsignes(harnais?.instructions ?? [], agent.cwd), agent.profileClass);
        return { agent, regle, session, moteur: moteurAgent(etat, regle, session, prefere), ton, classe: regle?.classe ?? agent.profileClass, sous: ton !== "muted" && agent.parcours?.current ? agent.parcours.current : dit, groupe: g.nom };
      }),
    );
  }, [harnais, sessions, etat, prefere]);

  const compte = (f: Filtre) => lignes.filter((l) => passe(f, l.ton, Boolean(l.regle?.aPart))).length;
  const mots = recherche.toLowerCase().split(/\s+/).filter(Boolean);
  const vues = lignes.filter(
    (l) =>
      passe(filtre, l.ton, Boolean(l.regle?.aPart)) &&
      passeMoteur(moteur, l.moteur, l.session ? compteSuivant(l.session) : undefined) &&
      mots.every((m) => `${l.agent.name} ${nomCourt(l.agent)} ${l.sous} ${l.groupe}`.toLowerCase().includes(m)),
  );
  const groupes: { cle: string; nom: string; liste: Ligne[] }[] =
    rangement === "role"
      ? CLASSES.map((c) => ({ cle: c, nom: ROLES[c], liste: vues.filter((l) => l.classe === c) }))
      : [...new Set(lignes.map((l) => l.groupe))].map((g) => ({ cle: g, nom: g, liste: vues.filter((l) => l.groupe === g) }));
  const cles = (l: Ligne[]) => l.flatMap((x) => (x.regle ? [x.regle.cle] : []));
  const coches: AgentCoche[] = lignes.flatMap((l) => (l.regle && choisis.has(l.regle.cle) ? [{ cle: l.regle.cle, nom: nomCourt(l.agent), regle: l.regle, session: l.session }] : []));
  const parRole = Object.fromEntries(CLASSES.map((c) => [c, lignes.filter((l) => l.classe === c).length])) as Record<Classe, number>;
  const aPart = Object.fromEntries(CLASSES.map((c) => [c, lignes.filter((l) => l.classe === c && l.regle?.aPart).length])) as Record<Classe, number>;
  const parMoteur = Object.fromEntries(MOTEURS.map((s) => [s, lignes.filter((l) => l.moteur === s).length])) as Record<ProviderId, number>;
  const voirAPart = (c: Classe) => {
    setOnglet("agents");
    setFiltre("part");
    setRangement("role");
    requestAnimationFrame(() => document.querySelector(`[data-groupe="${c}"]`)?.scrollIntoView({ block: "center" }));
  };
  const ouvrir = async (a: HarnaisAgentStatus) => {
    setOuvre(a.cwd);
    await ouvrirSession(a);
    setOuvre(null);
  };
  const tes = onglet === "agents";

  return (
    <div>
      <Tete
        titre="Agents"
        phrase={tes ? "Ouvre-les, règle-les, change leur moteur." : "Ce que tes agents suivent tant que tu ne les règles pas à part."}
        geste={
          <button type="button" data-aide="creer-agent" onClick={() => useStore.getState().set({ sheet: "create_agent" })} className={PLEIN + " gap-[7px] max-md:min-h-11"}>
            <Picto nom="plus" taille={15} />
            Créer un agent
          </button>
        }
      />
      <div className="ms-tete">
        <div className="atv-seg ms-on" role="tablist" aria-label="La page Agents">
          <button type="button" role="tab" aria-selected={tes} aria-pressed={tes} onClick={() => setOnglet("agents")}>
            Tes agents <i>{lignes.length}</i>
          </button>
          <button type="button" role="tab" data-aide="atelier-defauts" aria-selected={!tes} aria-pressed={!tes} onClick={() => setOnglet("defaut")}>
            Réglages par défaut
          </button>
        </div>
        {tes && etat && lignes.length > 0 && (
          <button type="button" aria-pressed={ouvert} onClick={() => (ouvert ? fermer() : ouvrirBarre())} className={DISCRET + " ms-changer"}>
            <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden className="mr-[7px]">
              <path d="M4 8h13M13 4l4 4-4 4M20 16H7M11 12l-4 4 4 4" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            Changer plusieurs agents
          </button>
        )}
      </div>
      <ErreurReglages />
      {!tes && !etat && !erreur && <p className="mt-5 text-sm text-muted">Lecture des réglages…</p>}
      {!tes && etat && (
        <>
          <TableMoteurs etat={etat} parMoteur={parMoteur} />
          <TableRoles
            etat={etat}
            parRole={parRole}
            aPart={aPart}
            voirAPart={voirAPart}
            pied={
              <>
                {etat.conversationsGardees > 0 && <Gardees n={etat.conversationsGardees} />}
                <Commun />
              </>
            }
          />
        </>
      )}

      {tes && (
        <section aria-label="Tes agents">
          <div className={`atv-barre ms-barre ${filtrer ? "ouverte" : ""}`}>
            <div className="ms-cherche">
              <label className="atv-champ">
                <Picto nom="cherche" taille={16} />
                <input type="search" value={recherche} onChange={(e) => setRecherche(e.target.value)} placeholder="Chercher un agent" aria-label="Chercher un agent" className="max-md:text-base" />
              </label>
              <button type="button" aria-expanded={filtrer} onClick={() => setFiltrer(!filtrer)} className={DISCRET + " ms-filtrer"}>
                Filtrer{filtres ? ` (${filtres})` : ""}
              </button>
            </div>
            <div className="atv-seg" role="group" aria-label="Filtrer par état">
              {FILTRES.filter(([f]) => f !== "part" || etat !== null).map(([f, nom]) => (
                <button key={f} type="button" aria-pressed={filtre === f} onClick={() => setFiltre(f)}>
                  {POINT[f] && <span aria-hidden className={`h-2 w-2 rounded-full ${POINT[f]}`} />}
                  {nom} <i>{compte(f)}</i>
                </button>
              ))}
            </div>
            <div className="atv-seg" role="group" aria-label="Ranger">
              <button type="button" aria-pressed={rangement === "role"} onClick={() => setRangement("role")}>
                Par rôle
              </button>
              <button type="button" aria-pressed={rangement === "equipe"} onClick={() => setRangement("equipe")}>
                Par équipe
              </button>
            </div>
            <Select
              aria-label="Filtrer par moteur"
              value={moteur}
              onChange={setMoteur}
              menuMinWidth={220}
              className="ms-fi"
              options={[
                { value: "", label: "Tous les moteurs" },
                ...MOTEURS.map((s) => ({ value: `moteur:${s}`, label: NOMS_SERVICE[s] })),
                ...(comptes.length > 1 ? comptes.map((p) => ({ value: `compte:${p.id}`, label: p.label, groupe: "Compte Claude" })) : []),
              ]}
            />
          </div>
          {!harnais && <p className="py-8 text-sm text-muted">Lecture des agents…</p>}
          {harnais && !vues.length && <p className="mt-5 text-[13px] text-muted">{lignes.length ? "Aucun agent ici." : "Aucun agent sur ce poste."}</p>}
          {groupes.filter((g) => g.liste.length > 0).map((g, rang) =>
            (
              <div key={g.cle} className="atv-grp" data-groupe={g.cle}>
                <h3>
                  <Coche nom={`Choisir tout le groupe ${g.nom}`} on={cles(g.liste).length > 0 && cles(g.liste).every((c) => choisis.has(c))} disabled={!cles(g.liste).length} onChange={(on) => cocher(cles(g.liste), on)} />
                  {g.nom} <span className="tabular-nums text-muted">{g.liste.length}</span>
                </h3>
                <div className="atv-liste">
                  {rang === 0 && (
                    <div className="atv-tb atv-th atv-li2 atv-li-th" aria-hidden>
                      <span>Agent</span>
                      <span>Modèle</span>
                      <span>Effort</span>
                      <span>Contexte</span>
                      <span />
                    </div>
                  )}
                  {g.liste.map((l) => (
                    <LigneAgent key={l.agent.cwd} l={l} etat={etat} equipe={rangement === "role" && l.groupe.startsWith("Équipe ") ? l.groupe.slice(7) : null} choisi={Boolean(l.regle && choisis.has(l.regle.cle))} onChoix={(on) => l.regle && cocher([l.regle.cle], on)} ouvre={ouvre} onOuvrir={() => void ouvrir(l.agent)} />
                  ))}
                </div>
              </div>
            ),
          )}
        </section>
      )}
      {tes && <DossiersDeCote />}
      <FenetresDossiers />
      {tes && etat && ouvert ? <BarreChangement etat={etat} coches={coches} agents={lignes.flatMap((l) => (l.regle && choisis.has(l.regle.cle) ? [l.agent] : []))} visibles={cles(vues)} /> : fait ? <Bandeau nomDe={(cle) => etat?.agents.find((a) => a.cle === cle)?.nom ?? cle} /> : <AvisDossier />}
    </div>
  );
}

function Coche({ nom, on, disabled, onChange }: { nom: string; on: boolean; disabled?: boolean; onChange: (on: boolean) => void }) {
  return (
    <label className="atv-co">
      <input type="checkbox" aria-label={nom} checked={on} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      <i>
        <Picto nom="ok" />
      </i>
    </label>
  );
}

function LigneAgent({ l, etat, equipe, choisi, onChoix, ouvre, onOuvrir }: { l: Ligne; etat: ReglagesEtat | null; equipe: string | null; choisi: boolean; onChoix: (on: boolean) => void; ouvre: string | null; onOuvrir: () => void }) {
  const a = l.agent;
  const r = l.regle;
  const s = l.moteur;
  const nom = nomCourt(a);
  const vu = etat && r ? valeursAgent(etat, r, s) : null;
  const propre = (aPart: boolean | undefined) => (aPart ? "propre" : "");
  const attend = l.session?.status.startsWith("waiting");
  const bouton = attend ? "Répondre" : l.session ? "Ouvrir" : "Démarrer";
  return (
    <div data-agent={nom} className={`atv-tb atv-li2 ${choisi ? "pris" : ""}`}>
      <span className="atv-ro">
        <Coche nom={`Choisir ${nom}`} on={choisi} disabled={!r} onChange={onChoix} />
        <Avatar nom={nom} ton={l.ton} parcours={a.parcours} taille={28} />
        <span className="atv-txt">
          <button type="button" title={l.sous ? `${l.sous}\n${a.cwd}` : a.cwd} onClick={() => ouvrirPage("agent", { cwd: a.cwd, partie: null })} className="atv-nom text-left font-medium [overflow-wrap:anywhere]">
            {nom}
          </button>
          {equipe && <span className="ms-eq">{equipe}</span>}
          {a.dossiers?.length ? <span className="dz-n">{a.dossiers.length + 1} dossiers</span> : null}
          {r?.aPart && <span className="atv-apart">réglé à part</span>}
        </span>
      </span>
      <span className="atv-mo">
        <span className={propre(vu?.modeleAPart)}>
          <Marquee s={s}>{etat && vu?.modele ? ditModele(etat, { service: s, id: vu.modele }) : celuiDu(s)}</Marquee>
        </span>
      </span>
      <span className="atv-ef">
        <span className={propre(vu?.effortAPart)}>{etat && vu?.effort ? ditEffort(etat, s, vu.effort) : r?.effort.applique === null && s === r.service ? "Aucun effort" : celuiDu(s)}</span>
      </span>
      <span className="atv-ctx">
        <JaugeContexte nom={nom} contexte={r?.contexte} plafond={r?.plafond.valeur ?? null} />
      </span>
      <span className="atv-fin">
        <button type="button" disabled={ouvre !== null} onClick={onOuvrir} aria-label={`${bouton} : ${nom}`} className={(attend ? PLEIN : DISCRET) + " min-w-[92px]"}>
          {ouvre === a.cwd ? "Ouverture…" : bouton}
        </button>
        <MenuDossier agent={a} />
      </span>
    </div>
  );
}
