// « Réglages par défaut » de la page Agents (forme de Designer du 30/12, validée par l'humain) : une ligne par moteur
// pour ce qui dépend de lui, puis les rôles pour ce qui vaut partout.
import { useState, type ReactNode } from "react";
import type { ProviderId } from "../../../../packages/protocol/src/index.ts";
import type { LigneMoteur, LigneRole, ModeleChoisi, ReglagesEtat, ReglagesPatch } from "../../../../packages/protocol/src/reglages.ts";
import { apercuRole, listeRole, nomAutorisation, patchModeles, suivi } from "../lib/moteurs.ts";
import {
  agentsDits, avecActuel, choixModeles, COMME_AGENT, ditAuto, ditEffort, ditInactivite, ditJetons, ditModele, effortMoteur, INACTIVITES, modeleMoteur,
  modelesDe, MOTEURS, niveaux, niveauxReunis, NOMS_SERVICE, nombreVersValeur, optionEffort, optionsNombre, celuiDu, cellesDu, PAS_MESURE, PLAFONDS, ROLES, SUIT, valeurVersNombre, type Option,
} from "../lib/reglage-defaut.ts";
import { useReglages } from "../lib/reglages-service.ts";
import { useReleveServices, useServices } from "../lib/services.ts";
import { useStore } from "../lib/store.ts";
import { DISCRET } from "./AtelierBase.tsx";
import { Picto, type NomPicto } from "./AtelierVisuel.tsx";
import { Marque } from "./Marque.tsx";
import { Select } from "./Select.tsx";
import "./atelier-agents.css";

export type Classe = "conseiller" | "executant" | "autre";
export const CLASSES: readonly Classe[] = ["conseiller", "executant", "autre"];
const PICTO_ROLE: Record<Classe, NomPicto> = { conseiller: "bouss", executant: "outils", autre: "agents" };
export const NOTE_SOUS_AGENTS = "Un sous-agent qui demande son propre modèle ou effort le garde.";
export const NOTE_PROJET = "Ceux du projet gardent le leur";
export const NOTE_REGLES = "Les règles du projet gardent la main";
const AUTOS: Option[] = [{ value: "oui", label: ditAuto(true) }, { value: "non", label: ditAuto(false) }];

/** Une case de réglage : gris et sans cadre quand elle suit, à l'encre et encadrée quand elle s'en écarte. */
export function Case({ nom, value, options, suit = false, disabled, fige, onChange, pied, marque, className = "" }: { nom: string; value: string; options: Option[]; suit?: boolean; disabled?: boolean; /** Rien à choisir : dit à la place du choix. */ fige?: string; onChange: (v: string) => void; pied?: string; /** La marque du moteur devant le choix. */ marque?: ProviderId; className?: string }) {
  if (fige) {
    return <Select aria-label={nom} value="" onChange={() => {}} options={[]} placeholder={fige} title={fige} disabled className={`atv-sel ${className}`} />;
  }
  const choisi = options.find((o) => o.value === value)?.label;
  return (
    <Select
      aria-label={nom}
      value={value}
      onChange={onChange}
      options={options}
      placeholder={PAS_MESURE}
      title={choisi ?? PAS_MESURE}
      disabled={disabled}
      variant={suit ? "ghost" : "field"}
      menuMinWidth={230}
      pied={pied}
      recherche={options.length > 14 ? "Chercher" : undefined}
      contenu={marque && choisi ? <Marquee s={marque}>{choisi}</Marquee> : undefined}
      className={`atv-sel ${suit ? "atv-suit" : ""} ${className}`}
    />
  );
}

/** La marque d'un moteur devant son mot. */
export function Marquee({ s, children }: { s: ProviderId; children: ReactNode }) {
  return (
    <span className="mo-v">
      <Marque service={s} />
      <span>{children}</span>
    </span>
  );
}

export function optionsEffort(etat: ReglagesEtat, m: ModeleChoisi | null, actuel: string | null): { fige?: string; options: Option[] } {
  const n = niveaux(etat, m);
  if (n.sorte === "fixe") return { fige: "Fixé par le modèle", options: [] };
  const options = n.sorte === "liste" ? n.choix.map(optionEffort) : [];
  return { options: actuel ? avecActuel(options, actuel, ditEffort(etat, m?.service ?? null, actuel)) : options };
}

/** Les modèles d'un moteur, la valeur retenue comprise même quand il ne l'annonce plus. */
export function optionsDuMoteur(etat: ReglagesEtat, s: ProviderId, actuel: string | null): Option[] {
  const options = choixModeles(etat, s);
  return actuel ? avecActuel(options, actuel, ditModele(etat, { service: s, id: actuel })) : options;
}

const geste = (patch: ReglagesPatch) => void useReglages.getState().changer(patch);

function EnTeteRegle({ signe, titre, sous, court, ouvert, onPlie }: { signe: ReactNode; titre: string; sous: string; court: string; ouvert: boolean; onPlie?: () => void }) {
  return (
    <>
      <span className="atv-ro">
        <span className="atv-pic">{signe}</span>
        <span className="atv-txt">
          <b>{titre}</b>
          <span className="atv-pc">{sous}</span>
          <span className="atv-tel">{court}</span>
        </span>
      </span>
      {onPlie && (
        <button type="button" className="atv-dep" aria-expanded={ouvert} aria-label={`Régler : ${titre}`} onClick={onPlie}>
          <Picto nom="bas" />
        </button>
      )}
    </>
  );
}

const Cel = ({ l, children }: { l: string; children: ReactNode }) => (
  <span className="atv-cel" data-l={l}>
    {children}
  </span>
);

/** Une ligne par moteur. `parMoteur` : combien d'agents y sont. */
export function TableMoteurs({ etat, parMoteur }: { etat: ReglagesEtat; parMoteur: Record<ProviderId, number> }) {
  const occupe = useReglages((s) => s.occupe);
  const [ouvert, setOuvert] = useState<ProviderId | null>(null);
  useReleveServices(true);
  const { etat: branche } = useServices();
  const connecte = (s: ProviderId) => branche(s) === "pret" || branche(s) === "inconnu";
  const { nouveaux } = etat.reglages;
  return (
    <section className="atv-bl" aria-label="Moteurs">
      <div className="mo-tit">
        <h2 className="atv-h2">Moteurs</h2>
        <span className="mo-nv">
          Nouveaux agents sur
          <Select
            aria-label="Moteur des nouveaux agents"
            value={nouveaux ?? ""}
            onChange={(v) => geste({ nouveaux: (v || null) as ProviderId | null })}
            disabled={occupe}
            align="right"
            menuMinWidth={220}
            className="atv-sel"
            contenu={nouveaux ? <Marquee s={nouveaux}>{NOMS_SERVICE[nouveaux]}</Marquee> : undefined}
            options={[{ value: "", label: "Celui de la saisie" }, ...MOTEURS.map((s) => ({ value: s, label: NOMS_SERVICE[s], disabled: !connecte(s), ...(connecte(s) ? {} : { hint: "Pas connecté" }) }))]}
          />
        </span>
      </div>
      <div className="atv-ca">
        <div className="atv-tb atv-th mo">
          <span>Moteur</span>
          <span>Modèle</span>
          <span>Effort</span>
          <span>Sous-agents</span>
          <span>Leur effort</span>
          <span>Autorisations</span>
        </div>
        {MOTEURS.map((s) => (
          <LigneDeMoteur key={s} etat={etat} s={s} pret={connecte(s)} agents={parMoteur[s]} occupe={occupe} ouvert={ouvert === s} onPlie={() => setOuvert((v) => (v === s ? null : s))} />
        ))}
      </div>
    </section>
  );
}

function LigneDeMoteur({ etat, s, pret, agents, occupe, ouvert, onPlie }: { etat: ReglagesEtat; s: ProviderId; pret: boolean; agents: number; occupe: boolean; ouvert: boolean; onPlie: () => void }) {
  const nom = NOMS_SERVICE[s];
  const ligne = etat.reglages.moteurs[s];
  const catalogue = etat.catalogue[s];
  const change = (patch: Partial<LigneMoteur>) => geste({ moteurs: { [s]: patch } });
  const modele = modeleMoteur(etat, s);
  const choisi = modele ? { service: s, id: modele } : null;
  const effort = effortMoteur(etat, s);
  const eff = optionsEffort(etat, choisi, effort);
  const court = !pret ? "Pas connecté" : modele ? `${ditModele(etat, choisi)}${effort ? `, ${ditEffort(etat, s, effort).toLowerCase()}` : ""}` : celuiDu(s);

  // Les sous-agents : rien de réglé, Claude garde les siens ; ceux d'OpenCode suivent leur agent.
  const claude = s === "claude";
  const sousModele = ligne.sousModele ?? (claude ? "" : COMME_AGENT);
  const sousEffort = ligne.sousEffort ?? (claude ? "" : COMME_AGENT);
  const idSous = ligne.sousModele && ligne.sousModele !== COMME_AGENT ? ligne.sousModele : modele;
  const effSous = optionsEffort(etat, idSous ? { service: s, id: idSous } : null, ligne.sousEffort && ligne.sousEffort !== COMME_AGENT ? ligne.sousEffort : null);
  const piedSous = claude ? NOTE_SOUS_AGENTS : NOTE_PROJET;
  const sous = catalogue?.sousAgents ?? { modele: s !== "antigravity", effort: s !== "antigravity" };

  const autorisation = ligne.autorisations ?? etat.enService[s]?.autorisations ?? "";
  const modes = catalogue?.autorisations;
  const optAut: Option[] = [...(claude ? [{ value: "", label: `Celles de ${nom}` }] : []), ...(modes ?? []).map((m) => ({ value: m, label: nomAutorisation(s, m) }))];

  return (
    <div data-moteur={s} className={`atv-tb atv-rg mo ${ouvert ? "ouv" : ""}`}>
      <EnTeteRegle signe={<Marque service={s} size={15} />} titre={nom} sous={agentsDits(agents)} court={court} ouvert={ouvert} onPlie={pret ? onPlie : undefined} />
      {!pret ? (
        <span className="mo-hors">
          <span className="text-muted">Pas connecté</span>
          <button type="button" onClick={() => useStore.getState().set({ sheet: "settings_comptes" })} className={DISCRET}>
            Connecter
          </button>
        </span>
      ) : (
        <>
          <Cel l="Modèle">
            <Case nom={`Modèle sur ${nom}`} value={modele ?? ""} options={optionsDuMoteur(etat, s, modele)} fige={!modele && !modelesDe(etat, s).length ? celuiDu(s) : undefined} disabled={occupe} onChange={(v) => change({ modele: v })} />
          </Cel>
          <Cel l="Effort">
            <Case nom={`Effort sur ${nom}`} value={effort ?? ""} options={eff.options} fige={eff.fige ?? (!effort && !eff.options.length ? celuiDu(s) : undefined)} disabled={occupe} onChange={(v) => change({ effort: v })} />
          </Cel>
          {!sous.modele && !sous.effort ? (
            <span className="mo-dit" data-l="Sous-agents">
              Choisis par {nom}
            </span>
          ) : (
            <>
              <Cel l="Sous-agents">
                <Case
                  nom={`Sous-agents sur ${nom}`}
                  value={sousModele}
                  suit={ligne.sousModele === null}
                  fige={sous.modele ? undefined : `Choisis par ${nom}`}
                  options={[...(claude ? [{ value: "", label: `Ceux de ${nom}` }] : []), { value: COMME_AGENT, label: "Comme l'agent" }, ...optionsDuMoteur(etat, s, sousModele && sousModele !== COMME_AGENT ? sousModele : null)]}
                  pied={piedSous}
                  disabled={occupe}
                  onChange={(v) => change({ sousModele: v || null })}
                />
              </Cel>
              <Cel l="Leur effort">
                <Case
                  nom={`Effort des sous-agents sur ${nom}`}
                  value={sousEffort}
                  suit={ligne.sousEffort === null}
                  fige={sous.effort ? effSous.fige : `Choisi par ${nom}`}
                  options={[...(claude ? [{ value: "", label: `Celui de ${nom}` }] : []), { value: COMME_AGENT, label: "Le même" }, ...effSous.options]}
                  pied={piedSous}
                  disabled={occupe}
                  onChange={(v) => change({ sousEffort: v || null })}
                />
              </Cel>
            </>
          )}
          <Cel l="Autorisations">
            <Case
              nom={`Autorisations sur ${nom}`}
              value={autorisation}
              options={autorisation ? avecActuel(optAut, autorisation, nomAutorisation(s, autorisation)) : optAut}
              fige={modes ? (modes.length ? undefined : `Réglées par ${nom}`) : cellesDu(s)}
              pied={s === "opencode" ? NOTE_REGLES : undefined}
              disabled={occupe}
              onChange={(v) => change({ autorisations: v || null })}
            />
          </Cel>
        </>
      )}
    </div>
  );
}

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

const suitDefaut = (vaut: string): Option => ({ value: SUIT, label: vaut, hint: "Comme tous les rôles" });

export function TableRoles({ etat, parRole, aPart, voirAPart, pied }: { etat: ReglagesEtat; parRole: Record<Classe, number>; aPart: Record<Classe, number>; voirAPart: (c: Classe) => void; pied: ReactNode }) {
  const occupe = useReglages((s) => s.occupe);
  const [ouvert, setOuvert] = useState<string | null>(null);
  const plie = (id: string) => () => setOuvert((v) => (v === id ? null : id));
  const { tous, roles } = etat.reglages;
  return (
    <section className="atv-bl" aria-label="Rôles">
      <h2 className="atv-h2">Rôles</h2>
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
        <div data-regle="tous" className={`atv-tb atv-rg ${ouvert === "tous" ? "ouv" : ""}`}>
          <EnTeteRegle signe={<Picto nom="avance" />} titre="Tous les rôles" sous="" court={`${ditJetons(tous.plafond)}, ${ditAuto(tous.autocompact).toLowerCase()}`} ouvert={ouvert === "tous"} onPlie={plie("tous")} />
          <span className="mo-dit" data-l="Modèle et effort">
            Ceux du moteur
          </span>
          <CellulePlafond nom="Plafond de contexte de tous les rôles" value={nombreVersValeur(tous.plafond)} taille={tous.plafond} options={optionsNombre(PLAFONDS, tous.plafond, ditJetons)} suit={false} occupe={occupe} onChange={(v) => geste({ tous: { plafond: valeurVersNombre(v) } })} />
          <Cel l="Autocompactage">
            <Case nom="Autocompactage de tous les rôles" value={tous.autocompact ? "oui" : "non"} options={AUTOS} disabled={occupe} onChange={(v) => geste({ tous: { autocompact: v === "oui" } })} />
          </Cel>
          <Cel l="Après inactivité">
            <Case nom="Compacter après inactivité, tous les rôles" value={nombreVersValeur(tous.inactivite)} options={optionsNombre(INACTIVITES, tous.inactivite, ditInactivite)} disabled={occupe} onChange={(v) => geste({ tous: { inactivite: valeurVersNombre(v) } })} />
          </Cel>
        </div>
        {CLASSES.map((c) => {
          const r: LigneRole = roles[c];
          const nom = ROLES[c].toLowerCase();
          const change = (patch: Partial<Pick<LigneRole, "effort" | "plafond" | "autocompact" | "inactivite">>) => geste({ roles: { [c]: patch } });
          const { options, coches } = listeRole(etat, r);
          const vu = apercuRole(etat, r);
          // Les niveaux des modèles que ce rôle aura sur chaque moteur.
          const modeles = MOTEURS.flatMap((s) => {
            const id = suivi(etat, c, s).modele;
            return id ? [{ service: s, id }] : [];
          });
          const reunis = niveauxReunis(etat, modeles).map(optionEffort);
          const fige = modeles.length > 0 && modeles.every((m) => niveaux(etat, m).sorte === "fixe");
          const plafond = r.plafond === SUIT ? tous.plafond : r.plafond;
          return (
            <div key={c} data-regle={c} className={`atv-tb atv-rg ${ouvert === c ? "ouv" : ""}`}>
              <EnTeteRegle
                signe={<Picto nom={PICTO_ROLE[c]} />}
                titre={ROLES[c]}
                sous={agentsDits(parRole[c])}
                court={vu.marques.length ? `${vu.texte}${vu.marques.length === 1 ? ` sur ${NOMS_SERVICE[vu.marques[0]!]}` : ""}` : "Comme tous les rôles"}
                ouvert={ouvert === c}
                onPlie={plie(c)}
              />
              <Cel l="Modèle">
                <Select
                  multiple
                  plusieurs="modèles"
                  aria-label={`Modèle des ${nom}`}
                  values={coches}
                  onChange={(v) => geste({ roles: { [c]: { modeles: patchModeles(v) } } })}
                  options={options.map((o) => ({ ...o, ...(o.groupe ? { marque: <Marque service={o.value.slice(0, o.value.indexOf("|")) as ProviderId} /> } : {}) }))}
                  disabled={occupe}
                  menuMinWidth={236}
                  variant={vu.marques.length ? "field" : "ghost"}
                  title={vu.texte}
                  recherche={options.length > 14 ? "Chercher un modèle" : undefined}
                  className={`atv-sel ${vu.marques.length ? "" : "atv-suit"}`}
                  contenu={
                    <span className="mo-v">
                      {vu.marques.map((s) => (
                        <Marque key={s} service={s} />
                      ))}
                      <span>{vu.texte}</span>
                    </span>
                  }
                />
              </Cel>
              <Cel l="Effort">
                <Case
                  nom={`Effort des ${nom}`}
                  value={r.effort}
                  suit={r.effort === SUIT}
                  options={[{ value: SUIT, label: "Par défaut", hint: "Celui de chaque moteur" }, ...(r.effort === SUIT ? reunis : avecActuel(reunis, r.effort, ditEffort(etat, null, r.effort)))]}
                  fige={fige ? "Fixé par le modèle" : undefined}
                  disabled={occupe}
                  onChange={(v) => change({ effort: v })}
                />
              </Cel>
              <CellulePlafond
                nom={`Plafond de contexte des ${nom}`}
                value={r.plafond === SUIT ? SUIT : nombreVersValeur(r.plafond)}
                taille={plafond}
                suit={r.plafond === SUIT}
                options={[suitDefaut(ditJetons(tous.plafond)), ...optionsNombre(PLAFONDS, r.plafond === SUIT ? undefined : r.plafond, ditJetons)]}
                occupe={occupe}
                onChange={(v) => change({ plafond: v === SUIT ? SUIT : valeurVersNombre(v) })}
              />
              <Cel l="Autocompactage">
                <Case nom={`Autocompactage des ${nom}`} value={r.autocompact === SUIT ? SUIT : r.autocompact ? "oui" : "non"} suit={r.autocompact === SUIT} options={[suitDefaut(ditAuto(tous.autocompact)), ...AUTOS]} disabled={occupe} onChange={(v) => change({ autocompact: v === SUIT ? SUIT : v === "oui" })} />
              </Cel>
              <Cel l="Après inactivité">
                <Case
                  nom={`Compacter après inactivité, ${nom}`}
                  value={r.inactivite === SUIT ? SUIT : nombreVersValeur(r.inactivite)}
                  suit={r.inactivite === SUIT}
                  options={[suitDefaut(ditInactivite(tous.inactivite)), ...optionsNombre(INACTIVITES, r.inactivite === SUIT ? undefined : r.inactivite, ditInactivite)]}
                  disabled={occupe}
                  onChange={(v) => change({ inactivite: v === SUIT ? SUIT : valeurVersNombre(v) })}
                />
              </Cel>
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
        {pied}
      </div>
    </section>
  );
}
