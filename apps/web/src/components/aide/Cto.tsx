// Le CTO dans sa conversation (forme validée) : son accueil avant le premier message, la carte du harnais, et
// l'agent qu'il propose.
import { useEffect, useRef, useState } from "react";
import type { ProviderId, SessionSummary } from "../../../../../packages/protocol/src/index.ts";
import { useAide } from "../../lib/aide.ts";
import { lireTexte } from "../../lib/brouillons.ts";
import { agentCree, DEMANDES, lireProposition, NOMS_SERVICES, porteProposition, poserDemande, reessayerHarnais, sansBloc, useCrees, type Lue } from "../../lib/cto.ts";
import { paquetDe, posteComplet, usePoste } from "../../lib/harnais-poste.ts";
import { useStore } from "../../lib/store.ts";
import type { Item } from "../../lib/timeline.ts";
import { CopierDetail } from "../Panne.tsx";
import { InstallerChezCto, Rond } from "./CarteInstaller.tsx";
import { CarteProposition } from "./Conversation.tsx";
import { ALERTE, BOUCLIER_POSE, COCHE, Trait } from "./icones.tsx";
import "./aide.css";
import "./cto.css";

const BOUCLIER = "M8 1.9l5 1.8v3.9c0 3.1-2.1 5.2-5 6.5-2.9-1.3-5-3.4-5-6.5V3.7zM8 5.2v3.2M8 10.8h.01";
type Harnais = Extract<Item, { kind: "harnais" }>;

/** La saisie, le curseur au bout de ce qu'elle contient : la suite s'écrit derrière une demande posée. */
const saisir = () =>
  requestAnimationFrame(() => {
    const t = document.querySelector<HTMLTextAreaElement>("textarea[aria-label=\"Message à l'agent\"]");
    t?.focus();
    t?.setSelectionRange(t.value.length, t.value.length);
  });

/** Après son nom, dans la liste. */
export const PetitEcran = () => (
  <span className="shrink-0 text-muted" title="Installé avec HUD">
    <Trait d="M2 3.2h12v7.4H2zM5.6 13.2h4.8M8 10.6v2.6" size={13} w={1.2} />
    <span className="sr-only">, installé avec HUD</span>
  </span>
);

export function AccueilCto({ session, harnais }: { session: SessionSummary; harnais: Harnais | undefined }) {
  const poste = usePoste();
  // « Déjà écrite en bas » suit ce que la saisie contient vraiment.
  const rendue = useStore((s) => s.saisieRendue);
  const [ecrit, setEcrit] = useState(() => lireTexte(session.id));
  useEffect(() => {
    const relire = () => setEcrit(lireTexte(session.id));
    relire();
    const apres = () => setTimeout(relire);
    document.addEventListener("input", apres);
    return () => document.removeEventListener("input", apres);
  }, [session.id, rendue]);
  // Une pose n'est partie que Python et Git là : elle le dit quand la lecture manque.
  const pret = posteComplet(poste) ?? (harnais ? true : null);
  // Sur OpenCode, le service dit si les gardes y sont vues chargées ; Antigravity n'en a qu'avec son pont.
  const sansGardes = session.provider !== "claude" && !(session.provider === "opencode" && !session.gardesManquantes);
  // La pose a démarré sous les yeux de la personne : sa carte va jusqu'au bout. Sinon, posé veut dire « rien à faire ».
  const [suivie, setSuivie] = useState(false);
  useEffect(() => {
    if (harnais?.etat === "en_cours" || harnais?.etat === "echec") setSuivie(true);
  }, [harnais]);
  const paquet = paquetDe(poste);
  const montree = harnais && harnais.etat !== "en_place" && (harnais.etat !== "pose" || suivie) ? harnais : null;
  const bouton = !harnais && paquet && paquet.etat !== "installe" && poste !== null && poste !== "erreur" ? <InstallerChezCto poste={poste} provider={session.provider} classe="hb-h" /> : null;
  const carte = montree ? (
    <div className="ct-ha">
      <CarteHarnais it={montree} provider={session.provider} />
    </div>
  ) : (
    bouton
  );
  const phrase = !pret
    ? "Il prépare ton ordinateur, puis t'aide à créer tes agents. Rien ne s'installe sans ton accord."
    : bouton && paquet?.etat !== "en_cours"
      ? "Python et Git sont déjà là. Installe le harnais, puis dis-lui ce que tu veux faire : il te propose l'agent qui convient."
      : `${carte ? "Python et Git sont déjà là." : "Tout est déjà installé."} Dis-lui ce que tu veux faire, il te propose l'agent qui convient.`;
  return (
    <div className="ad ct-co" data-accueil-cto={pret === null ? "" : pret ? "pret" : "manque"}>
      <div className="ct-in">
        <h2>Voici le CTO, ton premier agent.</h2>
        <p className="ch">{phrase}</p>
        {pret && carte}
        <h3>Tes trois premières demandes</h3>
        <ol className="ct-de">
          {DEMANDES.map((d, i) => {
            const faite = i === 0 && pret === true;
            return (
              <li key={d.lue}>
                <button type="button" data-demande={i + 1} onClick={() => (poserDemande(session.id, i), saisir())}>
                  <i aria-hidden>{i + 1}</i>
                  <span className={faite ? "f" : ""}>{d.lue}</span>
                  {faite ? (
                    <em className="ok">
                      <Trait d={COCHE} />
                      <span className="sr-only">déjà fait</span>
                    </em>
                  ) : (
                    ecrit.trim() === d.saisie.trim() && <em className="e">Déjà écrite en bas</em>
                  )}
                </button>
              </li>
            );
          })}
        </ol>
        {(pret !== true || sansGardes) && poste !== null && !(pret === false && bouton) && (
          <p className="ct-av" role="note">
            <Trait d={BOUCLIER} />
            <span>
              {pret === false ? "Tant que Python ou Git manque, les protections ne sont pas en place." : pret === null ? "Python et Git n'ont pas pu être vérifiés." : `Avec ${NOMS_SERVICES[session.provider]}, un geste risqué n'est pas arrêté avant d'être fait.`} Lis chaque demande avant d'accepter.
            </span>
          </p>
        )}
        {!pret && carte}
      </div>
    </div>
  );
}

export function CarteHarnais({ it, provider, side = false }: { it: Harnais; provider: ProviderId; side?: boolean }) {
  const [refus, setRefus] = useState<string | null>(null);
  const [parti, setParti] = useState(false);
  const boite = useRef<HTMLDivElement>(null);
  const relance = useRef(false);
  useEffect(() => {
    setParti(false);
    // Relancée d'ici, elle est partie en bas du fil : l'écran la suit.
    if (relance.current && it.etat === "en_cours") boite.current?.scrollIntoView({ block: "nearest" });
  }, [it]);
  const claude = provider === "claude";
  const [titre, texte] =
    it.etat === "en_cours"
      ? ["Mise en place du harnais…", claude ? "La mémoire et les protections de ton CTO. Tu n'as rien à faire." : "La mémoire et les règles de ton CTO. Tu n'as rien à faire."]
      : it.etat === "pose"
        ? ["Presque prêt", claude ? "Envoie un message à ton CTO : les protections s'activent à sa réponse." : "Envoie un message à ton CTO : la mémoire s'active à sa réponse."]
        : it.etat === "en_place"
          ? ["Ton ordinateur est prêt", claude ? "Le harnais est en place : ton CTO se souvient de ton travail, et un geste risqué est arrêté avant d'être fait." : `Le harnais est en place. Avec ${NOMS_SERVICES[provider]}, un geste risqué n'est pas arrêté avant d'être fait : lis chaque demande avant d'accepter.`]
          : ["Le harnais n'a pas pu être mis en place", "Ton CTO répond, mais sans mémoire ni protections. Lis chaque demande avant d'accepter."];
  return (
    <div ref={boite} className="ad ct-ca" role="status" data-harnais={it.etat}>
      {it.etat === "en_cours" ? (
        <Rond />
      ) : (
        <span className={it.etat === "en_place" ? "ok" : it.etat === "echec" ? "ko" : ""}>
          <Trait d={it.etat === "en_place" ? COCHE : it.etat === "pose" ? BOUCLIER_POSE : ALERTE} />
        </span>
      )}
      <div>
        <b>{titre}</b>
        <p>{texte}</p>
        {it.etat === "echec" && it.raison && <p className="ct-cause">Cause : {it.raison}.</p>}
        {refus && (
          <p role="alert" className="ad-rate">
            {refus}
          </p>
        )}
      </div>
      {it.etat === "echec" && !side && (
        <div className="ct-g">
          {it.raison && <CopierDetail texte={[`Cause : ${it.raison}.`, it.detail].filter(Boolean).join("\n")} />}
          <button
            type="button"
            className="ad-cr"
            disabled={parti}
            onClick={() => {
              relance.current = true;
              setParti(true);
              setRefus(null);
              reessayerHarnais().catch((e: Error) => (setRefus(e.message), setParti(false)));
            }}
          >
            Réessayer
          </button>
        </div>
      )}
    </div>
  );
}

/** Sous la fin d'une réponse du CTO qui propose un agent. Illisible, il ne reste que son texte. */
export function PropositionCto({ cle, texte }: { cle: string; texte: string }) {
  const [lue, setLue] = useState<Lue | null>(null);
  useEffect(() => {
    let la = true;
    if (porteProposition(texte)) lireProposition(texte).then((l) => la && setLue(l), (e: Error) => console.warn("proposition du CTO non lue :", e.message));
    return () => {
      la = false;
    };
  }, [texte]);
  const crees = useCrees((c) => c.crees);
  const sessions = useStore((s) => s.sessions);
  if (!lue) return null;
  const p = lue.proposition;
  if (!p) return sansBloc(texte).trim() ? null : <p className="text-muted">{lue.texte}</p>;
  const cree = agentCree(cle, p, crees, sessions);
  return (
    <div className="ad mt-3">
      <CarteProposition a={p} cree={cree && { nom: cree.title, ouvrir: () => useStore.getState().select(cree.id) }} creer={() => useAide.setState({ feuille: { ...p, origine: cle } })} autre={saisir} />
    </div>
  );
}
