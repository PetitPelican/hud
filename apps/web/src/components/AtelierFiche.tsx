// La fiche d'un agent (forme de Designer, « Atelier visuel ») : son étape en cours, ce qu'il sait en trois
// dessins, ses outils en grille, ses réglages avec ce que son rôle lui donne, son état.
import { useEffect, useMemo, useState, type ReactNode } from "react";
import type { AgentMemoryResponse, HarnaisAgentStatus, ProviderId, SessionSummary } from "../../../../packages/protocol/src/index.ts";
import type { AgentRegle, PatchAgent, ReglagesEtat } from "../../../../packages/protocol/src/reglages.ts";
import { duree, etatAgent, nomCourt, normPath, phraseTravail, presentation, versionAgent } from "../lib/atelier.ts";
import { poidsOutils } from "../lib/atelier-visuel.ts";
import { modeKey } from "../lib/comfort.ts";
import { modeLabel } from "../lib/reglages.ts";
import { clePour, COMME_AGENT, ditAuto, ditEffort, ditInactivite, ditJetons, ditModele, effortParDefaut, INACTIVITES, lireCle, modeleParDefaut, nombreVersValeur, optionsNombre, PAS_MESURE, PLAFONDS, sousReglable, SUIT, UN_ROLE, valeurVersNombre, type Option } from "../lib/reglage-defaut.ts";
import { useReglages } from "../lib/reglages-service.ts";
import { useStore, type PartieAgent } from "../lib/store.ts";
import { CopieAgent, ecrireA, ouvrirSession, PARTIES, resumeConsignes, sessionDe, useOutils } from "./AtelierAgent.tsx";
import { Bandeau, Case, ErreurReglages, NOTE_SOUS_AGENTS, optionsDeModele, optionsEffort, useReglagesLus } from "./AtelierAgents.tsx";
import { ouvrirPage, PLEIN, Rond } from "./AtelierBase.tsx";
import { ProfilAgent } from "./AtelierProfil.tsx";
import { LigneVersion } from "./Redemarrer.tsx";
import { Avatar, Etapes, JaugeContexte, Picto, type NomPicto } from "./AtelierVisuel.tsx";
import { Select } from "./Select.tsx";

const pl = (n: number, mot: string) => `${n} ${mot}${n > 1 ? "s" : ""}`;

const PICTO_OUTIL: Readonly<Record<string, NomPicto>> = {
  "recherche web": "cherche",
  "sous-agents": "clones",
  "envoi de fichiers": "envoi",
  navigateur: "nav",
  "navigateur de l'utilisateur": "chrome",
  "pages publiées": "page",
  "sessions:ouvrir": "ouvre",
  "sessions:gérer": "conv",
  terminal: "term",
  "schémas": "schema",
  "shell du système": "code",
  "flux multi-agents": "flux",
  "réveil programmé": "heure",
  suggestions: "etoile",
  "guide d'accueil": "bouss",
  "rapport de revue": "revue",
};

function SesOutils({ agent }: { agent: HarnaisAgentStatus }) {
  const { types, actifs, occupe, erreur, basculer } = useOutils(agent);
  const poids = poidsOutils(types, actifs);
  return (
    <section className="atv-bl">
      <h2 className="atv-h2">
        Ses outils{" "}
        <span className="tabular-nums">
          {actifs.length} sur {types.length}
        </span>
      </h2>
      <div className="atv-ca p-4">
        {poids && (
          <div className="atv-poids">
            <span className="text-muted">Poids à chaque tour</span>
            <span className="atv-piste" aria-hidden>
              <i style={{ width: `${Math.max(2, Math.round(poids.part * 100))}%` }} />
            </span>
            <b className="min-w-[52px] text-right font-medium">{poids.mot}</b>
          </div>
        )}
        <div className="atv-og">
          {types.map((t) => {
            const on = actifs.includes(t.id);
            return (
              <button key={t.id} type="button" role="switch" aria-checked={on} disabled={occupe} title={`${t.description}${t.estimatedTokens >= 6000 ? " Ralentit l'agent." : ""}`} onClick={() => void basculer(t.id)}>
                <Picto nom={PICTO_OUTIL[t.id] ?? "bloc"} />
                {t.label}
                {on && <Picto nom="ok" className="marque" />}
              </button>
            );
          })}
        </div>
        {erreur && (
          <p role="alert" className="mt-3 text-[13px] text-bad">
            {erreur}
          </p>
        )}
        <p className="mt-3 flex flex-wrap items-center justify-between gap-2 text-[12.5px] text-muted">
          <span>Moins il en a, plus il est rapide. Effet à sa prochaine session.</span>
          <button type="button" onClick={() => ouvrirPage("agent", { cwd: agent.cwd, partie: "outils" })} className="min-h-6 text-ink hover:underline pointer-coarse:min-h-11">
            Voir le détail
          </button>
        </p>
      </div>
    </section>
  );
}

/** Les trois dessins de « Ce qu'il sait ». */
function Dessin({ k }: { k: 0 | 1 | 2 }) {
  const fond = { fill: "var(--sel)", stroke: "var(--piste)", strokeWidth: 1.5 };
  const trait = { stroke: "var(--muted)", strokeWidth: 2, strokeLinecap: "round" as const, fill: "none" };
  return (
    <svg viewBox="0 0 52 56" aria-hidden>
      {k === 0 && (
        <>
          <rect x="6" y="3" width="40" height="50" rx="6" {...fond} />
          <path d="M14 14h13" stroke="var(--accent)" strokeWidth="3" strokeLinecap="round" />
          <path d="M14 23h24M14 30h20M14 37h24M14 44h14" {...trait} />
        </>
      )}
      {k === 1 && (
        <>
          <rect x="12" y="4" width="28" height="30" rx="5" {...fond} />
          <rect x="8" y="11" width="36" height="30" rx="5" {...fond} />
          <rect x="4" y="19" width="44" height="33" rx="6" {...fond} />
          <circle cx="14" cy="30" r="3" fill="var(--accent)" />
          <path d="M22 30h17M12 41h26" {...trait} />
        </>
      )}
      {k === 2 && (
        <>
          <path d="M4 14a5 5 0 0 1 5-5h10l5 6h19a5 5 0 0 1 5 5v26a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5z" {...fond} />
          <rect x="13" y="25" width="26" height="4" rx="2" fill="var(--accent)" />
          <path d="M14 37h17" {...trait} />
        </>
      )}
    </svg>
  );
}

export function Fiche({ agent, memoire, fenetre }: { agent: HarnaisAgentStatus; memoire: AgentMemoryResponse | null; fenetre: boolean }) {
  const sessions = useStore((s) => s.sessions);
  const instructions = useStore((s) => s.harnais?.instructions);
  const version = useStore((s) => s.harnais?.version);
  const suivi = useStore((s) => s.suiviMaj);
  const { etat: reglages } = useReglagesLus();
  useEffect(() => () => useStore.getState().oublierMajFaites(), []);
  // Le bandeau « Annuler » est celui de cet agent : il part avec sa page.
  useEffect(() => () => useReglages.getState().oublier(), [agent.cwd]);
  const session = sessionDe(sessions, agent.cwd);
  const etat = etatAgent(session);
  const nom = nomCourt(agent);
  const regle = reglages?.agents.find((a) => normPath(a.chemin) === normPath(agent.cwd)) ?? null;
  const lignesConsignes = (instructions ?? []).find((i) => normPath(i.path) === normPath(agent.cwd) + "/claude.md")?.lines;
  const voir = (partie: PartieAgent) => ouvrirPage("agent", { cwd: agent.cwd, partie });
  const n = memoire?.ok ? memoire.counts : null;
  const attend = memoire && !memoire.ok ? "Impossible à lire." : "Lecture…";
  const depuis = session && etat.ton !== "muted" ? ` depuis ${duree(Date.now() - session.updatedAt)}` : "";
  const p = agent.parcours && agent.parcours.total > 0 ? agent.parcours : null;
  const fini = p !== null && p.done >= p.total;
  const cartes: { partie: Exclude<PartieAgent, "outils">; k: 0 | 1 | 2; dit: string; ouvrable: boolean }[] = [
    { partie: "consignes", k: 0, dit: lignesConsignes ? `Son rôle et ses règles, en ${pl(lignesConsignes, "ligne")}.` : "Son rôle et ses règles.", ouvrable: true },
    { partie: "retenu", k: 1, dit: n ? (n.fact ? `${pl(n.fact, "fiche")} sur le projet.` : PARTIES.retenu.vide) : attend, ouvrable: true },
    { partie: "documents", k: 2, dit: n ? (n.docs ? `${pl(n.docs, "document")}.` : PARTIES.documents.vide) : attend, ouvrable: Boolean(n?.docs) },
  ];
  return (
    <div className="atv">
      {!fenetre && (
        <div className="mb-3.5 flex items-center gap-1.5 text-[13px] text-muted max-md:hidden">
          <button type="button" onClick={() => ouvrirPage("agents")} className="hover:text-ink">
            Agents
          </button>
          <Picto nom="car" taille={13} />
          <b className="font-medium text-ink">{nom}</b>
        </div>
      )}
      <header className="atv-id">
        <Avatar nom={nom} ton={etat.ton} parcours={agent.parcours} taille={84} />
        <div>
          <h1>{nom}</h1>
          <p className="text-muted">{presentation(resumeConsignes(instructions ?? [], agent.cwd), agent.profileClass)}</p>
          <span className="flex items-center gap-[7px] text-[13px] text-muted">
            <Rond ton={etat.ton} />
            {etat.mot + depuis}
          </span>
        </div>
        {!fenetre && (
          <button type="button" onClick={() => void ouvrirSession(agent)} className={PLEIN + " max-md:min-h-11"}>
            {session?.status.startsWith("waiting") ? "Répondre" : session ? "Ouvrir la session" : "Démarrer une session"}
          </button>
        )}
      </header>
      <button type="button" data-partie="travail" onClick={() => voir("travail")} className="atv-ca atv-enc">
        <span className="mb-3.5 flex flex-wrap items-baseline gap-3">
          <b className="min-w-0 flex-1 text-[15px] font-medium [overflow-wrap:anywhere]">{fini ? "Tout est fini" : (p?.current ?? "Rien en cours")}</b>
          <span className="text-muted tabular-nums">{p ? (fini ? `${pl(p.total, "étape")} sur ${p.total}` : `Étape ${Math.min(p.done + 1, p.total)} sur ${p.total}`) : n ? phraseTravail(null, n.mind) : attend}</span>
        </span>
        <Etapes parcours={p} />
      </button>
      <section className="atv-bl">
        <h2 className="atv-h2">Ce qu'il sait</h2>
        <div className="atv-sait">
          {cartes.map((c) => (
            <button key={c.partie} type="button" disabled={!c.ouvrable} data-partie={c.partie} onClick={() => voir(c.partie)} className="atv-ca atv-sa">
              <Dessin k={c.k} />
              <span className="min-w-0">
                <b className="block font-medium">{PARTIES[c.partie].titre}</b>
                <span className="block text-[13px] text-muted">{c.dit}</span>
              </span>
            </button>
          ))}
        </div>
      </section>
      <div className="atv-duo">
        <SesOutils agent={agent} />
        <div className="min-w-0">
          <CommentIlTravaille agent={agent} session={session} reglages={reglages} regle={regle} />
          <section className="atv-bl">
            <h2 className="atv-h2">Son état</h2>
            <div className="atv-ca atv-li overflow-clip">
              <div>
                <Picto nom="mesure" />
                <span className="x">
                  <b>Contexte</b>
                  <JaugeContexte nom={nom} contexte={regle?.contexte} plafond={regle?.plafond.valeur ?? null} />
                </span>
              </div>
              <div className="atv-nu">
                <LigneVersion agent={agent} p={versionAgent(agent, version ?? null, sessions, suivi)} />
              </div>
              <div className="atv-nu">
                <CopieAgent agent={agent} />
              </div>
            </div>
          </section>
        </div>
      </div>
      <Bandeau nomDe={() => nom} />
    </div>
  );
}

/** Ses réglages : rôle, modèle, effort, ses sous-agents, autorisations, et ce que HUD fait des longues conversations. */
function CommentIlTravaille({ agent, session, reglages, regle }: { agent: HarnaisAgentStatus; session: SessionSummary | null; reglages: ReglagesEtat | null; regle: AgentRegle | null }) {
  const sessions = useStore((s) => s.sessions);
  const draftProvider = useStore((s) => s.draftProvider);
  const modes = useStore((s) => s.modes);
  const choisirDepart = useStore((s) => s.choisirDepart);
  const permis = useStore((s) => s.agentPrefs.allowBypassMode);
  const occupe = useReglages((s) => s.occupe);
  const provider: ProviderId = session?.provider ?? regle?.modele.valeur?.service ?? draftProvider;
  // Les autorisations viennent du service lui-même : celles de sa session, sinon de la dernière ouverte avec ce service.
  const connue = useMemo(() => {
    const l = Object.values(sessions).filter((s) => s.provider === provider && s.modes.length > 0).sort((a, b) => b.updatedAt - a.updatedAt);
    return l.find((s) => s.id === session?.id) ?? l[0] ?? null;
  }, [sessions, provider, session?.id]);
  const mode = modes[modeKey(provider, agent.cwd)] ?? "";
  const optModes: Option[] = [{ value: "", label: "Automatique" }, ...(connue?.modes ?? []).filter((m) => !modeLabel(m).danger || permis || m.id === mode).map((m) => ({ value: m.id, label: modeLabel(m).name, hint: modeLabel(m).description ?? undefined }))];
  // Un choix retenu que le service n'annonce plus se montre quand même : il ne disparaît pas en silence.
  if (mode && !optModes.some((o) => o.value === mode)) optModes.push({ value: mode, label: modeLabel({ id: mode, name: mode }).name });
  const profil = <ProfilAgent key={agent.cwd} agent={agent} ecrire={ecrireA} reglages={reglages} regle={regle} />;
  return (
    <section className="atv-bl">
      <h2 className="atv-h2">Comment il travaille</h2>
      <ErreurReglages />
      <div className="atv-ca atv-li overflow-clip">
        {reglages && regle ? (
          <ReglagesAgent nom={nomCourt(agent)} etat={reglages} regle={regle} occupe={occupe} sousRole={profil} />
        ) : (
          <>
            <div className="text-[13px] text-muted">{reglages ? "Ses réglages ne sont pas connus du service." : PAS_MESURE}</div>
            {profil}
          </>
        )}
        <div data-reglage="Autorisations">
          <Picto nom="main" />
          <span className="x">
            <b>Autorisations</b>
            <span className="mu">{connue ? "À ses nouvelles sessions" : "Se choisissent une fois une première session ouverte."}</span>
          </span>
          {connue && <Select aria-label={`Autorisations de ${agent.name}`} value={mode} onChange={(v) => choisirDepart(provider, agent.cwd, { mode: v || null })} align="right" menuMinWidth={250} className="atv-sel" options={optModes} />}
        </div>
      </div>
    </section>
  );
}

const origine = (propre: boolean) => (propre ? "Réglé à part" : "Comme son rôle");

function ReglagesAgent({ nom, etat, regle, occupe, sousRole }: { nom: string; etat: ReglagesEtat; regle: AgentRegle; occupe: boolean; sousRole: ReactNode }) {
  const prefere = useStore((s) => s.draftProvider);
  const propre = etat.reglages.agents[regle.cle] ?? {};
  const role = etat.reglages.roles[regle.classe];
  const { defaut, sousAgents } = etat.reglages;
  const change = (patch: PatchAgent) => void useReglages.getState().changer({ agents: { [regle.cle]: patch } });
  // Ce que son rôle lui donne : la case « suit », dite avec sa valeur.
  const modeleRole = role.modele === SUIT ? modeleParDefaut(etat, prefere) : role.modele;
  const effortRole = role.effort === SUIT ? effortParDefaut(etat, prefere) : role.effort;
  const plafondRole = role.plafond === SUIT ? defaut.plafond : role.plafond;
  const autoRole = role.autocompact === SUIT ? defaut.autocompact : role.autocompact;
  const inactRole = role.inactivite === SUIT ? defaut.inactivite : role.inactivite;
  const comme = (label: string): Option => ({ value: SUIT, label, hint: "Comme son rôle" });
  const modele = propre.modele ?? modeleRole;
  const eff = optionsEffort(etat, modele, propre.effort ?? null);
  const sousM = sousAgents.modele === SUIT ? modeleRole : sousAgents.modele === COMME_AGENT ? null : sousAgents.modele;
  const sousE = sousAgents.effort === SUIT ? effortRole : sousAgents.effort === COMME_AGENT ? null : sousAgents.effort;
  const sousModele = propre.sousModele;
  const sousEffort = propre.sousEffort;
  const effSous = optionsEffort(etat, typeof sousModele === "object" ? sousModele : (sousM ?? modele), sousEffort && sousEffort !== COMME_AGENT ? sousEffort : null);
  const service = modele?.service ?? null;
  const reglableM = sousReglable(etat, service, "modele");
  const reglableE = sousReglable(etat, service, "effort");
  const vautSousM = sousAgents.modele === COMME_AGENT ? "Comme leur agent" : ditModele(etat, sousM);
  const vautSousE = sousAgents.effort === COMME_AGENT ? "Comme leur agent" : ditEffort(etat, sousM?.service ?? service, sousE);
  const ligne = (picto: NomPicto, titre: string, dit: string, champ: ReactNode) => (
    <div data-reglage={titre}>
      <Picto nom={picto} />
      <span className="x">
        <b>{titre}</b>
        <span className="mu">{dit}</span>
      </span>
      {champ}
    </div>
  );
  return (
    <>
      {ligne(
        "role",
        "Rôle",
        regle.classe === regle.classeDetectee ? "Reconnu à ses consignes" : "Changé à la main",
        <Select aria-label={`Rôle de ${nom}`} disabled={occupe} value={regle.classe} onChange={(v) => change({ classe: v === regle.classeDetectee ? SUIT : (v as typeof regle.classe) })} align="right" className="atv-sel" options={Object.entries(UN_ROLE).map(([value, label]) => ({ value, label }))} />,
      )}
      {sousRole}
      {ligne(
        "puce",
        "Modèle",
        origine(propre.modele !== undefined),
        <Case nom={`Modèle de ${nom}`} value={propre.modele ? clePour(propre.modele) : SUIT} options={[comme(ditModele(etat, modeleRole)), ...optionsDeModele(etat, prefere, propre.modele ?? null)]} disabled={occupe} onChange={(v) => change({ modele: v === SUIT ? SUIT : lireCle(v) })} />,
      )}
      {ligne(
        "eclair",
        "Effort",
        origine(propre.effort !== undefined),
        <Case nom={`Effort de ${nom}`} value={propre.effort ?? SUIT} options={[comme(ditEffort(etat, service, effortRole)), ...eff.options]} fige={eff.fige} disabled={occupe} onChange={(v) => change({ effort: v })} />,
      )}
      <div className="atv-deux" data-reglage="Ses sous-agents">
        <Picto nom="clones" />
        <span className="x">
          <b>Ses sous-agents</b>
          <span className="mu" title={NOTE_SOUS_AGENTS}>
            {sousModele !== undefined || sousEffort !== undefined ? "Réglé à part" : "Comme la règle"}. {NOTE_SOUS_AGENTS}
          </span>
        </span>
        <span>
          <Case
            nom={`Modèle des sous-agents de ${nom}`}
            value={sousModele === undefined ? SUIT : sousModele === COMME_AGENT ? COMME_AGENT : clePour(sousModele)}
            options={[{ value: SUIT, label: vautSousM, hint: "Comme la règle" }, { value: COMME_AGENT, label: "Comme leur agent" }, ...optionsDeModele(etat, prefere, typeof sousModele === "object" ? sousModele : null)]}
            fige={reglableM ? undefined : "Choisi par le service"}
            disabled={occupe}
            onChange={(v) => change({ sousModele: v === SUIT || v === COMME_AGENT ? v : lireCle(v) })}
          />
          <Case
            nom={`Effort des sous-agents de ${nom}`}
            value={sousEffort ?? SUIT}
            options={[{ value: SUIT, label: vautSousE, hint: "Comme la règle" }, { value: COMME_AGENT, label: "Comme leur agent" }, ...effSous.options]}
            fige={reglableE ? effSous.fige : "Choisi par le service"}
            disabled={occupe}
            onChange={(v) => change({ sousEffort: v })}
          />
        </span>
      </div>
      {ligne(
        "mesure",
        "Plafond de contexte",
        origine(propre.plafond !== undefined),
        <Case nom={`Plafond de contexte de ${nom}`} value={propre.plafond === undefined ? SUIT : nombreVersValeur(propre.plafond)} options={[comme(ditJetons(plafondRole)), ...optionsNombre(PLAFONDS, propre.plafond, ditJetons)]} disabled={occupe} onChange={(v) => change({ plafond: v === SUIT ? SUIT : valeurVersNombre(v) })} />,
      )}
      {ligne(
        "plie",
        "Autocompactage",
        origine(propre.autocompact !== undefined),
        <Case nom={`Autocompactage de ${nom}`} value={propre.autocompact === undefined ? SUIT : propre.autocompact ? "oui" : "non"} options={[comme(ditAuto(autoRole)), { value: "oui", label: ditAuto(true) }, { value: "non", label: ditAuto(false) }]} disabled={occupe} onChange={(v) => change({ autocompact: v === SUIT ? SUIT : v === "oui" })} />,
      )}
      {ligne(
        "heure",
        "Après inactivité",
        origine(propre.inactivite !== undefined),
        <Case nom={`Compacter après inactivité, ${nom}`} value={propre.inactivite === undefined ? SUIT : nombreVersValeur(propre.inactivite)} options={[comme(ditInactivite(inactRole)), ...optionsNombre(INACTIVITES, propre.inactivite, ditInactivite)]} disabled={occupe} onChange={(v) => change({ inactivite: v === SUIT ? SUIT : valeurVersNombre(v) })} />,
      )}
    </>
  );
}
