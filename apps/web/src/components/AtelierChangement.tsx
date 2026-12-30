// La barre « Changer plusieurs agents » (forme de Designer du 30/12, validée par l'humain) : moteur, compte, modèle et
// effort, sous-agents. La phrase dit ce que le geste fera, à la place d'une fenêtre de confirmation.
import { useEffect, useState } from "react";
import type { ProviderId } from "../../../../packages/protocol/src/index.ts";
import type { ReglagesEtat } from "../../../../packages/protocol/src/reglages.ts";
import { useChangement } from "../lib/changement.ts";
import { ditAvance, planChangement, suivi, type Coche } from "../lib/moteurs.ts";
import {
  agentsDits, clePour, COMME_AGENT, ditEffort, ditModele, effortCher, lireCle, LOT_VIDE, MOTEURS, niveaux, niveauxReunis,
  NOMS_SERVICE, optionEffort, optionsModeles, SUIT, type ChoixLot, type Option,
} from "../lib/reglage-defaut.ts";
import { useReglages } from "../lib/reglages-service.ts";
import { useServices } from "../lib/services.ts";
import { PLEIN } from "./AtelierBase.tsx";
import { Case } from "./AtelierMoteurs.tsx";
import { Picto } from "./AtelierVisuel.tsx";
import { effet } from "./Bascule.tsx";
import { useComptesClaude } from "./ChoixCompte.tsx";
import { Marque } from "./Marque.tsx";

const RIEN: Option = { value: "", label: "Ne pas changer" };
/** La valeur que tous partagent, sinon `null`. */
const commune = <T,>(l: T[]): T | null => (l.length && l.every((x) => x === l[0]) ? l[0]! : null);

export function BarreChangement({ etat, coches, visibles }: { etat: ReglagesEtat; coches: Coche[]; /** Les clés des agents affichés. */ visibles: string[] }) {
  const { cours, echecs, cocher, fermer, appliquer } = useChangement();
  const fait = useReglages((s) => s.fait);
  const occupe = useReglages((s) => s.occupe);
  const { etat: branche } = useServices();
  const comptes = useComptesClaude();
  const [cible, setCible] = useState<ProviderId | null>(null);
  const [compte, setCompte] = useState("");
  const [choix, setChoix] = useState<ChoixLot>(LOT_VIDE);
  const n = coches.length;
  useEffect(() => {
    if (!n) {
      setCible(null);
      setCompte("");
      setChoix(LOT_VIDE);
    }
  }, [n]);

  const tout = visibles.length > 0 && visibles.every((c) => coches.some((x) => x.cle === c));
  const moteurDe = (c: Coche) => c.session?.provider ?? c.regle.service;
  const moteurs = cible ? [cible] : MOTEURS.filter((s) => coches.some((c) => moteurDe(c) === s));
  const dit = (s: ProviderId) => (branche(s) === "a-connecter" ? "pas connecté" : branche(s) === "absent" ? "pas installé" : null);
  const comptesVus = comptes.length > 1 && (cible ? cible === "claude" : n > 0 && coches.every((c) => moteurDe(c) === "claude"));

  // « Comme leur rôle » se dit avec sa valeur quand tous les agents choisis suivent la même sur le moteur visé.
  const suiviModele = cible ? commune(coches.map((c) => suivi(etat, c.regle.classe, cible).modele)) : null;
  const suiviEffort = cible ? commune(coches.map((c) => suivi(etat, c.regle.classe, cible).effort)) : null;
  const commeRole = (valeur: string | null): Option => (valeur ? { value: SUIT, label: valeur, hint: "Comme leur rôle" } : { value: SUIT, label: "Comme leur rôle" });
  const vises = (lu: string) => (lu && lu !== SUIT && lu !== COMME_AGENT ? [lireCle(lu)] : coches.flatMap((c) => {
    const s = cible ?? moteurDe(c);
    const id = suivi(etat, c.regle.classe, s).modele;
    return id ? [{ service: s, id }] : [];
  }));
  const fige = (lu: string) => {
    const l = vises(lu);
    return l.length && l.every((m) => niveaux(etat, m).sorte === "fixe") ? "Fixé par le modèle" : undefined;
  };
  const figeEffort = fige(choix.modele);
  const figeSous = fige(choix.sousModele);
  const reglable = (champ: "modele" | "effort") => moteurs.some((s) => etat.catalogue[s]?.sousAgents[champ] ?? s !== "antigravity");
  const envoye: ChoixLot = { modele: choix.modele, effort: figeEffort ? "" : choix.effort, sousModele: reglable("modele") ? choix.sousModele : "", sousEffort: reglable("effort") && !figeSous ? choix.sousEffort : "" };
  const plan = planChangement({ coches, cible, compte: comptesVus && compte ? compte : null, choix: envoye });

  const choisirMoteur = (s: ProviderId) => {
    const vers = cible === s ? null : s;
    setCible(vers);
    setCompte("");
    // Un moteur choisi pose son modèle et son effort, à changer si l'on veut.
    setChoix(vers ? { ...LOT_VIDE, modele: SUIT, effort: SUIT } : LOT_VIDE);
  };
  const champ = (nom: string, cle: keyof ChoixLot, options: Option[], fixe?: string) => (
    <Case nom={nom} value={choix[cle]} options={options} fige={fixe} onChange={(v) => setChoix((c) => ({ ...c, [cle]: v }))} />
  );
  const modeles = cible ? optionsModeles(etat, [cible]) : optionsModeles(etat, moteurs);
  const travaillent = plan.passent.filter((c) => c.session!.status === "running" || c.session!.status === "waiting_permission").map((c) => c.nom);
  const phrase = [
    travaillent.length ? `${travaillent.join(", ")} ${travaillent.length > 1 ? "travaillent" : "travaille"} : le moteur ne changera qu'après la fin du tour.` : "",
    plan.passent.length ? effet(plan.passent.map((c) => c.session!), cible!) : plan.changentCompte.length ? "Au prochain message, les conversations restent." : "",
    plan.sansSession ? `${agentsDits(plan.sansSession)} sans conversation : le moteur se choisit à la première.` : "",
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <div className="atv-lot ms-lot" role="region" aria-label="Changer plusieurs agents" data-lot={cours ? "cours" : "choix"}>
      <div className="ms-h">
        <b aria-live="polite">{cours ? ditAvance(cours.fait, cours.total) : n ? `${agentsDits(n)} choisi${n > 1 ? "s" : ""}` : "Coche les agents à changer"}</b>
        {!cours && (
          <>
            {visibles.length > 0 && (
              <button type="button" className="l" onClick={() => cocher(visibles, !tout)}>
                {tout ? "Ne rien choisir" : "Tout choisir"}
              </button>
            )}
            <button type="button" className="x" aria-label="Fermer" onClick={fermer}>
              <Picto nom="x" />
            </button>
          </>
        )}
      </div>
      {!cours && n > 0 && (
        <div className="ms-c">
          <fieldset>
            <legend>Moteur</legend>
            <div className="atv-seg" role="group" aria-label="Moteur">
              {MOTEURS.map((s) => (
                <button key={s} type="button" aria-pressed={cible === s} disabled={dit(s) !== null} title={dit(s) ? `${NOMS_SERVICE[s]} : ${dit(s)}` : undefined} onClick={() => choisirMoteur(s)}>
                  <Marque service={s} />
                  {NOMS_SERVICE[s]}
                </button>
              ))}
            </div>
            {MOTEURS.some(dit) && <p className="ms-non">{MOTEURS.filter(dit).map((s) => `${NOMS_SERVICE[s]} : ${dit(s)}`).join(" · ")}</p>}
          </fieldset>
          {comptesVus && (
            <fieldset>
              <legend>Compte Claude</legend>
              <div>
                <Case nom="Compte Claude" value={compte} options={[RIEN, ...comptes.map((p) => ({ value: p.id, label: p.label }))]} onChange={setCompte} />
              </div>
            </fieldset>
          )}
          <fieldset>
            <legend>Modèle et effort</legend>
            <div>
              {champ("Modèle des agents choisis", "modele", [RIEN, commeRole(suiviModele && cible ? ditModele(etat, { service: cible, id: suiviModele }) : null), ...modeles])}
              {champ("Effort des agents choisis", "effort", [RIEN, commeRole(suiviEffort ? ditEffort(etat, cible, suiviEffort) : null), ...niveauxReunis(etat, vises(choix.modele)).map(optionEffort)], figeEffort)}
            </div>
          </fieldset>
          <fieldset>
            <legend>Leurs sous-agents</legend>
            <div>
              {!reglable("modele") && !reglable("effort") ? (
                <span className="ms-mot">Choisis par {moteurs.map((s) => NOMS_SERVICE[s]).join(", ")}</span>
              ) : (
                <>
                  {champ("Modèle de leurs sous-agents", "sousModele", [RIEN, { value: SUIT, label: "Comme la règle" }, { value: COMME_AGENT, label: "Comme leur agent" }, ...modeles], reglable("modele") ? undefined : "Choisi par le moteur")}
                  {champ("Effort de leurs sous-agents", "sousEffort", [RIEN, { value: SUIT, label: "Comme la règle" }, { value: COMME_AGENT, label: "Comme leur agent" }, ...niveauxReunis(etat, vises(choix.sousModele)).map(optionEffort)], reglable("effort") ? figeSous : "Choisi par le moteur")}
                </>
              )}
            </div>
          </fieldset>
        </div>
      )}
      {echecs.length > 0 && !cours && (
        <ul role="alert" className="ms-ko">
          {echecs.map((e) => (
            <li key={e.cle}>
              {e.nom} : {e.raison}
            </li>
          ))}
        </ul>
      )}
      {echecs.length > 0 && !cours && fait && (
        <p role="status" className="ms-non">
          {fait.texte}
        </p>
      )}
      {(cours || n > 0) && (
        <div className="ms-f">
          <p>
            {cours ? cours.dit : phrase || "Choisis ce qui change. Le reste ne bouge pas."}
            {!cours && (effortCher(envoye.effort) || effortCher(envoye.sousEffort)) && <span className="block text-accent-text">Cet effort consomme beaucoup plus</span>}
          </p>
          {!cours && (
            <button type="button" disabled={!plan.possible || occupe} onClick={() => void appliquer(plan)} className={PLEIN}>
              {plan.bouton}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
