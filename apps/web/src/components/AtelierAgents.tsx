// La page Agents de l'Atelier (forme de Designer du 29/12, validée par l'humain) : en haut les règles pour tous
// (« Par défaut », les rôles, les sous-agents), puis les agents sur la même grille, qu'on choisit à plusieurs.
import { useEffect, useMemo, useState } from "react";
import type { HarnaisAgentStatus, OutputStyle, ProviderId } from "../../../../packages/protocol/src/index.ts";
import type { AgentRegle, LigneRole, ModeleChoisi, ReglagesEtat, ReglagesPatch } from "../../../../packages/protocol/src/reglages.ts";
import { etatAgent, groupesAgents, nomCourt, normPath, presentation } from "../lib/atelier.ts";
import {
  agentsDits, avecActuel, clePour, COMME_AGENT, corpsLot, ditAuto, ditEffort, ditInactivite, ditJetons, ditModele, effortCher, effortParDefaut,
  INACTIVITES, lireCle, LOT_VIDE, lotPret, modeleParDefaut, niveaux, niveauxReunis, nombreVersValeur, optionEffort, optionsModeles, optionsNombre,
  passe, PAS_MESURE, PLAFONDS, ROLES, serviceDeBase, sousReglable, SUIT, valeurVersNombre, type ChoixLot, type Filtre, type Option,
} from "../lib/reglage-defaut.ts";
import { useReglages } from "../lib/reglages-service.ts";
import { useStore } from "../lib/store.ts";
import { ouvrirSession, resumeConsignes, sessionDe } from "./AtelierAgent.tsx";
import { Bascule, DISCRET, ouvrirPage, PLEIN, Tete } from "./AtelierBase.tsx";
import { Avatar, JaugeContexte, Picto, type NomPicto } from "./AtelierVisuel.tsx";
import { Select } from "./Select.tsx";

type Classe = "conseiller" | "executant" | "autre";
const CLASSES: readonly Classe[] = ["conseiller", "executant", "autre"];
const PICTO_ROLE: Record<Classe, NomPicto> = { conseiller: "bouss", executant: "outils", autre: "agents" };
export const NOTE_SOUS_AGENTS = "Un sous-agent qui demande son propre modèle ou effort le garde.";
export const STYLES: readonly { value: OutputStyle; label: string; hint: string }[] = [
  { value: "default", label: "Naturel", hint: "Style naturel de l'agent" },
  { value: "concise", label: "Concis", hint: "Court, direct, faits d'abord" },
  { value: "explanatory", label: "Explicatif", hint: "Explique le pourquoi et les choix" },
  { value: "learning", label: "Apprentissage", hint: "Guide pas à pas pour comprendre" },
  { value: "proactive", label: "Proactif", hint: "Anticipe les risques et la suite" },
];
const AUTOS: Option[] = [{ value: "oui", label: ditAuto(true) }, { value: "non", label: ditAuto(false) }];

/** Une case de réglage : gris et sans cadre quand elle suit, à l'encre et encadrée quand elle s'en écarte. */
export function Case({ nom, value, options, suit = false, disabled, fige, onChange, className = "" }: { nom: string; value: string; options: Option[]; suit?: boolean; disabled?: boolean; /** Rien à choisir : dit à la place du choix. */ fige?: string; onChange: (v: string) => void; className?: string }) {
  if (fige) {
    return <Select aria-label={nom} value="" onChange={() => {}} options={[]} placeholder={fige} title={fige} disabled className={`atv-sel ${className}`} />;
  }
  return <Select aria-label={nom} value={value} onChange={onChange} options={options} placeholder="Inconnu" title={value ? undefined : PAS_MESURE} disabled={disabled} variant={suit ? "ghost" : "field"} menuMinWidth={210} className={`atv-sel ${suit ? "atv-suit" : ""} ${className}`} />;
}

/** « Par défaut » en tête d'une liste, avec ce qu'il vaut en petit dessous. */
export const suitDefaut = (vaut: string, label = "Par défaut"): Option => ({ value: SUIT, label, hint: vaut });

export function optionsEffort(etat: ReglagesEtat, m: ModeleChoisi | null, actuel: string | null): { fige?: string; options: Option[] } {
  const n = niveaux(etat, m);
  if (n.sorte === "fixe") return { fige: "Fixé par le modèle", options: [] };
  const options = n.sorte === "liste" ? n.choix.map(optionEffort) : [];
  return { options: actuel ? avecActuel(options, actuel, ditEffort(etat, m?.service ?? null, actuel)) : options };
}

export function optionsDeModele(etat: ReglagesEtat, prefere: ProviderId, actuel: ModeleChoisi | null): Option[] {
  const options = optionsModeles(etat, prefere);
  return actuel ? avecActuel(options, clePour(actuel), ditModele(etat, actuel)) : options;
}

/** Ce qui s'applique à un agent, dit ; rien de réglé : ce qu'on voit en service. */
export function ditApplique(etat: ReglagesEtat, a: AgentRegle, prefere: ProviderId): { modele: string; effort: string } {
  const service = a.modele.valeur?.service ?? serviceDeBase(etat, prefere);
  const vu = etat.enService[service];
  return {
    modele: a.modele.valeur ? ditModele(etat, a.modele.valeur) : (vu?.modele?.name ?? PAS_MESURE),
    effort: ditEffort(etat, service, a.effort.valeur ?? vu?.effort?.id ?? null),
  };
}

const geste = (patch: ReglagesPatch) => void useReglages.getState().changer(patch);

function CellulePlafond({ nom, value, taille, options, suit, occupe, onChange }: { nom: string; value: string; taille: number | null; options: Option[]; suit: boolean; occupe: boolean; onChange: (v: string) => void }) {
  return (
    <span className="atv-cel atv-pl" data-l="Plafond de contexte">
      <span className="atv-piste" aria-hidden>
        <i style={{ width: `${Math.min(100, ((taille ?? 1_000_000) / 1_000_000) * 100)}%` }} />
      </span>
      <Case nom={nom} value={value} options={options} suit={suit} disabled={occupe} onChange={onChange} />
    </span>
  );
}

function EnTeteRegle({ picto, titre, sous, court, ouvert, onPlie }: { picto: NomPicto; titre: string; sous: string; court: string; ouvert: boolean; onPlie: () => void }) {
  return (
    <>
      <span className="atv-ro">
        <span className="atv-pic">
          <Picto nom={picto} />
        </span>
        <span>
          <b className="block font-medium">{titre}</b>
          <span className="atv-sub atv-pc">{sous}</span>
          <span className="atv-sub atv-tel">{court}</span>
        </span>
      </span>
      <button type="button" className="atv-dep" aria-expanded={ouvert} aria-label={`Régler : ${titre}`} onClick={onPlie}>
        <Picto nom="bas" />
      </button>
    </>
  );
}

function Regles({ etat, parRole, aPart, total, voirAPart }: { etat: ReglagesEtat; parRole: Record<Classe, number>; aPart: Record<Classe, number>; total: number; voirAPart: (c: Classe) => void }) {
  const prefere = useStore((s) => s.draftProvider);
  const occupe = useReglages((s) => s.occupe);
  const [ouvert, setOuvert] = useState<string | null>(null);
  const plie = (id: string) => () => setOuvert((v) => (v === id ? null : id));
  const { defaut, roles, sousAgents } = etat.reglages;
  const modeleDf = modeleParDefaut(etat, prefere);
  const effortDf = effortParDefaut(etat, prefere);
  const effDf = optionsEffort(etat, modeleDf, effortDf);
  const ditModeleDf = ditModele(etat, modeleDf);
  const ditEffortDf = ditEffort(etat, modeleDf?.service ?? null, effortDf);
  const resume = (m: string, e: string) => `${m}, ${e.toLowerCase()}`;
  const reglableM = sousReglable(etat, modeleDf?.service ?? null, "modele");
  const reglableE = sousReglable(etat, modeleDf?.service ?? null, "effort");
  return (
    <div className="atv-ca">
      <div className="atv-tb atv-th">
        <span>Rôle</span>
        <span>Modèle</span>
        <span>Effort</span>
        <span>
          Plafond<span className="lg"> de contexte</span>
        </span>
        <span>Autocompactage</span>
        <span>Inactivité</span>
        <span>Réglés à part</span>
      </div>
      <div data-regle="defaut" className={`atv-tb atv-rg ${ouvert === "df" ? "ouv" : ""}`}>
        <EnTeteRegle picto="avance" titre="Par défaut" sous={agentsDits(total)} court={resume(ditModeleDf, ditEffortDf)} ouvert={ouvert === "df"} onPlie={plie("df")} />
        <span className="atv-cel" data-l="Modèle">
          <Case nom="Modèle par défaut" value={modeleDf ? clePour(modeleDf) : ""} options={optionsDeModele(etat, prefere, modeleDf)} disabled={occupe} onChange={(v) => geste({ defaut: { modele: lireCle(v) } })} />
        </span>
        <span className="atv-cel" data-l="Effort">
          <Case nom="Effort par défaut" value={effortDf ?? ""} options={effDf.options} fige={effDf.fige} disabled={occupe} onChange={(v) => geste({ defaut: { effort: v } })} />
        </span>
        <CellulePlafond nom="Plafond de contexte par défaut" value={nombreVersValeur(defaut.plafond)} taille={defaut.plafond} options={optionsNombre(PLAFONDS, defaut.plafond, ditJetons)} suit={false} occupe={occupe} onChange={(v) => geste({ defaut: { plafond: valeurVersNombre(v) } })} />
        <span className="atv-cel" data-l="Autocompactage">
          <Case nom="Autocompactage par défaut" value={defaut.autocompact ? "oui" : "non"} options={AUTOS} disabled={occupe} onChange={(v) => geste({ defaut: { autocompact: v === "oui" } })} />
        </span>
        <span className="atv-cel" data-l="Après inactivité">
          <Case nom="Compacter après inactivité, par défaut" value={nombreVersValeur(defaut.inactivite)} options={optionsNombre(INACTIVITES, defaut.inactivite, ditInactivite)} disabled={occupe} onChange={(v) => geste({ defaut: { inactivite: valeurVersNombre(v) } })} />
        </span>
      </div>
      {CLASSES.map((c) => {
        const r: LigneRole = roles[c];
        const modele = r.modele === SUIT ? modeleDf : r.modele;
        const effort = r.effort === SUIT ? effortDf : r.effort;
        const eff = optionsEffort(etat, modele, r.effort === SUIT ? null : r.effort);
        const plafond = r.plafond === SUIT ? defaut.plafond : r.plafond;
        const inact = r.inactivite === SUIT ? defaut.inactivite : r.inactivite;
        const nom = ROLES[c].toLowerCase();
        const change = (patch: Partial<LigneRole>) => geste({ roles: { [c]: patch } });
        return (
          <div key={c} data-regle={c} className={`atv-tb atv-rg ${ouvert === c ? "ouv" : ""}`}>
            <EnTeteRegle
              picto={PICTO_ROLE[c]}
              titre={ROLES[c]}
              sous={agentsDits(parRole[c])}
              court={r.modele === SUIT && r.effort === SUIT ? "Par défaut" : resume(ditModele(etat, modele), ditEffort(etat, modele?.service ?? null, effort))}
              ouvert={ouvert === c}
              onPlie={plie(c)}
            />
            <span className="atv-cel" data-l="Modèle">
              <Case nom={`Modèle des ${nom}`} value={r.modele === SUIT ? SUIT : clePour(r.modele)} suit={r.modele === SUIT} options={[suitDefaut(ditModeleDf), ...optionsDeModele(etat, prefere, r.modele === SUIT ? null : r.modele)]} disabled={occupe} onChange={(v) => change({ modele: v === SUIT ? SUIT : lireCle(v) })} />
            </span>
            <span className="atv-cel" data-l="Effort">
              <Case nom={`Effort des ${nom}`} value={r.effort} suit={r.effort === SUIT} options={[suitDefaut(ditEffortDf), ...eff.options]} fige={eff.fige} disabled={occupe} onChange={(v) => change({ effort: v })} />
            </span>
            <CellulePlafond
              nom={`Plafond de contexte des ${nom}`}
              value={r.plafond === SUIT ? SUIT : nombreVersValeur(r.plafond)}
              taille={plafond}
              suit={r.plafond === SUIT}
              options={[suitDefaut(ditJetons(defaut.plafond)), ...optionsNombre(PLAFONDS, r.plafond === SUIT ? undefined : r.plafond, ditJetons)]}
              occupe={occupe}
              onChange={(v) => change({ plafond: v === SUIT ? SUIT : valeurVersNombre(v) })}
            />
            <span className="atv-cel" data-l="Autocompactage">
              <Case nom={`Autocompactage des ${nom}`} value={r.autocompact === SUIT ? SUIT : r.autocompact ? "oui" : "non"} suit={r.autocompact === SUIT} options={[suitDefaut(ditAuto(defaut.autocompact)), ...AUTOS]} disabled={occupe} onChange={(v) => change({ autocompact: v === SUIT ? SUIT : v === "oui" })} />
            </span>
            <span className="atv-cel" data-l="Après inactivité">
              <Case
                nom={`Compacter après inactivité, ${nom}`}
                value={r.inactivite === SUIT ? SUIT : nombreVersValeur(r.inactivite)}
                suit={r.inactivite === SUIT}
                options={[suitDefaut(ditInactivite(defaut.inactivite)), ...optionsNombre(INACTIVITES, r.inactivite === SUIT ? undefined : inact, ditInactivite)]}
                disabled={occupe}
                onChange={(v) => change({ inactivite: v === SUIT ? SUIT : valeurVersNombre(v) })}
              />
            </span>
            <span className="atv-cel atv-apa" data-l="Réglés à part">
              {aPart[c] ? (
                <button type="button" onClick={() => voirAPart(c)} className={DISCRET}>
                  {agentsDits(aPart[c])}
                </button>
              ) : (
                <span className="text-[13px] text-muted">Aucun</span>
              )}
            </span>
          </div>
        );
      })}
      <div data-regle="sous-agents" className={`atv-tb atv-rg ${ouvert === "sa" ? "ouv" : ""}`}>
        <EnTeteRegle
          picto="clones"
          titre="Sous-agents"
          sous="Tous rôles"
          court={sousAgents.modele === SUIT && sousAgents.effort === SUIT ? "Par défaut" : "Réglés à part"}
          ouvert={ouvert === "sa"}
          onPlie={plie("sa")}
        />
        <span className="atv-cel" data-l="Modèle">
          <Case
            nom="Modèle des sous-agents"
            value={typeof sousAgents.modele === "string" ? sousAgents.modele : clePour(sousAgents.modele)}
            suit={sousAgents.modele === SUIT}
            fige={reglableM ? undefined : "Choisi par le service"}
            options={[suitDefaut(ditModeleDf), { value: COMME_AGENT, label: "Comme leur agent" }, ...optionsDeModele(etat, prefere, typeof sousAgents.modele === "string" ? null : sousAgents.modele)]}
            disabled={occupe}
            onChange={(v) => geste({ sousAgents: { modele: v === SUIT || v === COMME_AGENT ? v : lireCle(v) } })}
          />
        </span>
        <span className="atv-cel" data-l="Effort">
          {(() => {
            const m = typeof sousAgents.modele === "string" ? modeleDf : sousAgents.modele;
            const eff = optionsEffort(etat, m, sousAgents.effort === SUIT || sousAgents.effort === COMME_AGENT ? null : sousAgents.effort);
            return (
              <Case
                nom="Effort des sous-agents"
                value={sousAgents.effort}
                suit={sousAgents.effort === SUIT}
                fige={reglableE ? eff.fige : "Choisi par le service"}
                options={[suitDefaut(ditEffortDf), { value: COMME_AGENT, label: "Comme leur agent" }, ...eff.options]}
                disabled={occupe}
                onChange={(v) => geste({ sousAgents: { effort: v } })}
              />
            );
          })()}
        </span>
        <span className="atv-note">{NOTE_SOUS_AGENTS}</span>
      </div>
      {etat.conversationsGardees > 0 && <Gardees n={etat.conversationsGardees} occupe={occupe} />}
      <Commun />
    </div>
  );
}

/** Les conversations réglées à la main que « Par défaut » et les rôles ne touchent pas. */
function Gardees({ n, occupe }: { n: number; occupe: boolean }) {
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
        <button type="button" disabled={occupe} onClick={() => void useReglages.getState().annuler()} className={DISCRET}>
          Annuler
        </button>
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
        <button type="button" onClick={() => ouvrirPage("abonnements")} className={DISCRET}>
          Abonnements
        </button>
        <button type="button" data-aide="atelier-roles" onClick={() => ouvrirPage("roles")} className={DISCRET}>
          Autres réglages
        </button>
      </span>
    </div>
  );
}

type Ligne = { agent: HarnaisAgentStatus; regle: AgentRegle | null; ton: "ok" | "accent" | "muted"; classe: Classe; sous: string; groupe: string };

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
  const [filtre, setFiltre] = useState<Filtre>("tous");
  const [rangement, setRangement] = useState<"role" | "equipe">("role");
  const [recherche, setRecherche] = useState("");
  const [choisis, setChoisis] = useState<ReadonlySet<string>>(new Set());
  const [ouvre, setOuvre] = useState<string | null>(null);
  useEffect(() => () => useReglages.getState().oublier(), []);

  const lignes = useMemo((): Ligne[] => {
    const regles = new Map((etat?.agents ?? []).map((a) => [normPath(a.chemin), a]));
    return groupesAgents(harnais?.agents ?? []).flatMap((g) =>
      g.liste.map((agent) => {
        const regle = regles.get(normPath(agent.cwd)) ?? null;
        const ton = etatAgent(sessionDe(sessions, agent.cwd)).ton;
        const dit = presentation(resumeConsignes(harnais?.instructions ?? [], agent.cwd), agent.profileClass);
        return { agent, regle, ton, classe: regle?.classe ?? agent.profileClass, sous: ton !== "muted" && agent.parcours?.current ? agent.parcours.current : dit, groupe: g.nom };
      }),
    );
  }, [harnais, sessions, etat]);

  const compte = (f: Filtre) => lignes.filter((l) => passe(f, l.ton, Boolean(l.regle?.aPart))).length;
  const mots = recherche.toLowerCase().split(/\s+/).filter(Boolean);
  const vues = lignes.filter((l) => passe(filtre, l.ton, Boolean(l.regle?.aPart)) && mots.every((m) => `${l.agent.name} ${nomCourt(l.agent)} ${l.sous} ${l.groupe}`.toLowerCase().includes(m)));
  const groupes: { cle: string; nom: string; liste: Ligne[] }[] =
    rangement === "role"
      ? CLASSES.map((c) => ({ cle: c, nom: ROLES[c], liste: vues.filter((l) => l.classe === c) }))
      : [...new Set(lignes.map((l) => l.groupe))].map((g) => ({ cle: g, nom: g, liste: vues.filter((l) => l.groupe === g) }));
  const cles = (l: Ligne[]) => l.flatMap((x) => (x.regle ? [x.regle.cle] : []));
  const coche = (liste: string[], on: boolean) => {
    useReglages.getState().oublier();
    setChoisis((avant) => {
      const n = new Set(avant);
      for (const c of liste) on ? n.add(c) : n.delete(c);
      return n;
    });
  };
  const choisies = lignes.flatMap((l) => (l.regle && choisis.has(l.regle.cle) ? [l.regle] : []));
  const toutes = cles(vues);
  const tout = toutes.length > 0 && toutes.every((c) => choisis.has(c));
  const parRole = Object.fromEntries(CLASSES.map((c) => [c, lignes.filter((l) => l.classe === c).length])) as Record<Classe, number>;
  const aPart = Object.fromEntries(CLASSES.map((c) => [c, lignes.filter((l) => l.classe === c && l.regle?.aPart).length])) as Record<Classe, number>;
  const voirAPart = (c: Classe) => {
    setFiltre("part");
    setRangement("role");
    requestAnimationFrame(() => document.querySelector(`[data-groupe="${c}"]`)?.scrollIntoView({ block: "center" }));
  };
  const ouvrir = async (a: HarnaisAgentStatus) => {
    setOuvre(a.cwd);
    await ouvrirSession(a);
    setOuvre(null);
  };

  return (
    <div>
      <Tete
        titre="Agents"
        phrase="Le réglage par défaut, ce que chaque rôle en change, puis tes agents."
        geste={
          <button type="button" data-aide="creer-agent" onClick={() => useStore.getState().set({ sheet: "create_agent" })} className={PLEIN + " gap-[7px] max-md:min-h-11"}>
            <Picto nom="plus" taille={15} />
            Créer un agent
          </button>
        }
      />
      <ErreurReglages />
      <section className="atv-bl" aria-label="Règles pour tous">
        <h2 className="atv-h2">Règles pour tous</h2>
        {etat ? <Regles etat={etat} parRole={parRole} aPart={aPart} total={lignes.length} voirAPart={voirAPart} /> : !erreur && <p className="text-sm text-muted">Lecture des réglages…</p>}
      </section>

      <section className="atv-bl" aria-label="Tes agents">
        <div className="flex items-center justify-between gap-3">
          <h2 className="atv-h2 !mb-0">
            Tes agents <span className="tabular-nums">{lignes.length}</span>
          </h2>
          {toutes.length > 0 && (
            <button type="button" onClick={() => coche(toutes, !tout)} className={DISCRET}>
              {tout ? "Ne rien choisir" : "Tout choisir"}
            </button>
          )}
        </div>
        <div className="atv-barre">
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
          <label className="atv-champ">
            <Picto nom="cherche" taille={16} />
            <input type="search" value={recherche} onChange={(e) => setRecherche(e.target.value)} placeholder="Chercher un agent" aria-label="Chercher un agent" className="max-md:text-base" />
          </label>
        </div>
        {!harnais && <p className="py-8 text-sm text-muted">Lecture des agents…</p>}
        {harnais && !vues.length && <p className="mt-[22px] text-[13px] text-muted">{lignes.length ? "Aucun agent ici." : "Aucun agent sur ce poste."}</p>}
        {groupes.map((g) =>
          g.liste.length ? (
            <div key={g.cle} className="atv-grp" data-groupe={g.cle}>
              <h3>
                <Coche nom={`Choisir tout le groupe ${g.nom}`} on={cles(g.liste).length > 0 && cles(g.liste).every((c) => choisis.has(c))} disabled={!cles(g.liste).length} onChange={(on) => coche(cles(g.liste), on)} />
                {g.nom} <span className="tabular-nums text-muted">{g.liste.length}</span>
              </h3>
              <div className="atv-ca overflow-clip">
                {g.liste.map((l) => (
                  <LigneAgent key={l.agent.cwd} l={l} etat={etat} prefere={prefere} choisi={Boolean(l.regle && choisis.has(l.regle.cle))} onChoix={(on) => l.regle && coche([l.regle.cle], on)} ouvre={ouvre} onOuvrir={() => void ouvrir(l.agent)} session={sessionDe(sessions, l.agent.cwd)} />
                ))}
              </div>
            </div>
          ) : null,
        )}
        {etat && <Lot etat={etat} choisies={choisies} vider={() => setChoisis(new Set())} />}
      </section>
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

function LigneAgent({ l, etat, prefere, choisi, onChoix, ouvre, onOuvrir, session }: { l: Ligne; etat: ReglagesEtat | null; prefere: ProviderId; choisi: boolean; onChoix: (on: boolean) => void; ouvre: string | null; onOuvrir: () => void; session: { status: string } | null }) {
  const a = l.agent;
  const r = l.regle;
  const nom = nomCourt(a);
  const applique = etat && r ? ditApplique(etat, r, prefere) : null;
  const propre = (origine: string | undefined) => (origine === "agent" ? "propre" : "");
  const attend = session?.status.startsWith("waiting");
  const bouton = attend ? "Répondre" : session ? "Ouvrir" : "Démarrer";
  return (
    <div data-agent={nom} className={`atv-tb atv-li2 ${choisi ? "pris" : ""}`}>
      <span className="atv-ro">
        <Coche nom={`Choisir ${nom}`} on={choisi} disabled={!r} onChange={onChoix} />
        <Avatar nom={nom} ton={l.ton} parcours={a.parcours} taille={42} />
        <span>
          <button type="button" title={a.cwd} onClick={() => ouvrirPage("agent", { cwd: a.cwd, partie: null })} className="atv-nom text-left font-medium [overflow-wrap:anywhere]">
            {nom}
          </button>
          {r?.aPart && <span className="atv-apart ml-2 text-[12.5px]">réglé à part</span>}
          <span className="atv-sub" title={l.sous}>
            {l.sous}
          </span>
        </span>
      </span>
      <span className="atv-mo">
        <span className={propre(r?.modele.origine)}>{applique?.modele ?? PAS_MESURE}</span>
      </span>
      <span className="atv-ef">
        <span className={propre(r?.effort.origine)}>{applique?.effort ?? PAS_MESURE}</span>
      </span>
      <span className="atv-ctx">
        <JaugeContexte nom={nom} contexte={r?.contexte} plafond={r?.plafond.valeur ?? null} />
      </span>
      <span className="atv-ac">{r ? <span className={propre(r.autocompact.origine)}>{ditAuto(r.autocompact.valeur)}</span> : PAS_MESURE}</span>
      <span className="atv-ina">{r ? <span className={propre(r.inactivite.origine)}>{ditInactivite(r.inactivite.valeur)}</span> : PAS_MESURE}</span>
      <span className="atv-fin">
        <button type="button" disabled={ouvre !== null} onClick={onOuvrir} aria-label={`${bouton} : ${nom}`} className={(attend ? PLEIN : DISCRET) + " min-w-[92px]"}>
          {ouvre === a.cwd ? "Ouverture…" : bouton}
        </button>
      </span>
    </div>
  );
}

/** Le même réglage pour plusieurs agents : rien ne change avant « Appliquer », et ça se défait. */
function Lot({ etat, choisies, vider }: { etat: ReglagesEtat; choisies: AgentRegle[]; vider: () => void }) {
  const prefere = useStore((s) => s.draftProvider);
  const fait = useReglages((s) => s.fait);
  const occupe = useReglages((s) => s.occupe);
  const [choix, setChoix] = useState<ChoixLot>(LOT_VIDE);
  const n = choisies.length;
  useEffect(() => {
    if (!n) setChoix(LOT_VIDE);
  }, [n]);
  if (fait) return <Bandeau nomDe={(cle) => etat.agents.find((a) => a.cle === cle)?.nom ?? cle} />;
  if (!n) return null;
  const defautM = modeleParDefaut(etat, prefere);
  const modelesDe = (lu: string, sous: boolean): (ModeleChoisi | null)[] => {
    if (lu && lu !== SUIT && lu !== COMME_AGENT) return [lireCle(lu)];
    return choisies.map((a) => (sous && a.sousModele.valeur && a.sousModele.valeur !== COMME_AGENT ? a.sousModele.valeur : (a.modele.valeur ?? defautM)));
  };
  const modeles = optionsModeles(etat, prefere);
  const rien: Option = { value: "", label: "Ne pas changer" };
  const reglable = (champ: "modele" | "effort") => choisies.some((a) => sousReglable(etat, a.modele.valeur?.service ?? defautM?.service ?? null, champ));
  const champ = (nom: string, cle: keyof ChoixLot, options: Option[], fige?: string) => (
    <Case nom={nom} value={choix[cle]} options={options} fige={fige} onChange={(v) => setChoix((c) => ({ ...c, [cle]: v }))} />
  );
  const appliquer = async () => {
    const ok = await useReglages.getState().lot(corpsLot(choisies.map((a) => a.cle), choix), `Réglage appliqué à ${agentsDits(n)}`);
    if (ok) vider();
  };
  return (
    <div className="atv-lot" role="region" aria-label="Régler les agents choisis" data-lot="choix">
      <span className="n">
        {agentsDits(n)} choisi{n > 1 ? "s" : ""}
        {(effortCher(choix.effort) || effortCher(choix.sousEffort)) && <span className="text-accent-text">Cet effort consomme beaucoup plus</span>}
      </span>
      <fieldset>
        <legend>Modèle et effort</legend>
        <div>
          {champ("Modèle des agents choisis", "modele", [rien, { value: SUIT, label: "Comme leur rôle" }, ...modeles])}
          {champ("Effort des agents choisis", "effort", [rien, { value: SUIT, label: "Comme leur rôle" }, ...niveauxReunis(etat, modelesDe(choix.modele, false)).map(optionEffort)])}
        </div>
      </fieldset>
      <fieldset>
        <legend>Leurs sous-agents</legend>
        <div>
          {champ("Modèle de leurs sous-agents", "sousModele", [rien, { value: SUIT, label: "Comme la règle" }, { value: COMME_AGENT, label: "Comme leur agent" }, ...modeles], reglable("modele") ? undefined : "Choisi par le service")}
          {champ("Effort de leurs sous-agents", "sousEffort", [rien, { value: SUIT, label: "Comme la règle" }, { value: COMME_AGENT, label: "Comme leur agent" }, ...niveauxReunis(etat, modelesDe(choix.sousModele, true)).map(optionEffort)], reglable("effort") ? undefined : "Choisi par le service")}
        </div>
      </fieldset>
      <span className="fin">
        <button type="button" disabled={!lotPret(choix) || occupe} onClick={() => void appliquer()} className={PLEIN}>
          {occupe ? "Application…" : "Appliquer"}
        </button>
        <button type="button" aria-label="Ne plus choisir" title="Ne plus choisir" onClick={vider} className="grid h-9 w-9 place-items-center rounded-lg text-muted hover:text-ink">
          <Picto nom="x" />
        </button>
      </span>
    </div>
  );
}
