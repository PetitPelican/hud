// « Installer le harnais » (forme validée) : la même carte chez le CTO et dans l'Entretien de l'Atelier.
import { Fragment, useEffect, useState } from "react";
import type { EtatCto, Prerequis } from "../../../../../packages/protocol/src/aide.ts";
import type { ProviderId } from "../../../../../packages/protocol/src/index.ts";
import { NOMS_SERVICES, reessayerHarnais } from "../../lib/cto.ts";
import { demander, installerHarnais, lirePoste, paquetDe, paquetManque, programmesManquants, usePoste, usePosteLu } from "../../lib/harnais-poste.ts";
import { useStore } from "../../lib/store.ts";
import { ouvrirPage } from "../AtelierBase.tsx";
import { CopierDetail } from "../Panne.tsx";
import { ALERTE, BOUCLIER_POSE, COCHE, Trait } from "./icones.tsx";
import "./aide.css";
import "./cto.css";

export const Rond = () => (
  <svg className="tourne" width="16" height="16" viewBox="0 0 16 16" aria-hidden>
    <path d="M8 2.2A5.8 5.8 0 1 1 2.2 8" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
  </svg>
);

const EnCours = ({ classe }: { classe: string }) => (
  <div className={`ad ct-ca ${classe}`} role="status" data-installer="en_cours">
    <Rond />
    <div>
      <b>Installation du harnais…</b>
      <p>Tu peux continuer à travailler, tes agents ne s'arrêtent pas.</p>
    </div>
  </div>
);

/** Le bouton, et ce qui manque pour qu'il serve. */
function Installer({ poste, provider, liens = false, occupe, refus, installer, classe }: { poste: Prerequis; provider?: ProviderId; liens?: boolean; occupe: boolean; refus: string | null; installer: () => void; classe: string }) {
  const manque = programmesManquants(poste);
  return (
    <div className={`ad ct-ca ${classe}`} data-installer={manque.length ? "manque" : "pret"}>
      <span>
        <Trait d={BOUCLIER_POSE} />
      </span>
      <div>
        <b>Le harnais</b>
        <p>Il donne à tes agents une mémoire et des protections. Téléchargé depuis GitHub.</p>
        {manque.length > 0 && (
          <p className="hb-m">
            Il manque{" "}
            {manque.map((m, i) => (
              <Fragment key={m.nom}>
                {i > 0 && " et "}
                {m.nom}
                {liens && (
                  <>
                    {" "}
                    <span className="hb-n">
                      (
                      <a href={m.lien} target="_blank" rel="noopener noreferrer">
                        {m.site}
                      </a>
                      ){i === manque.length - 1 && "."}
                    </span>
                  </>
                )}
              </Fragment>
            ))}
            {!liens && (provider && provider !== "claude" ? `. Avec ${NOMS_SERVICES[provider]}, lis toujours chaque demande avant d'accepter.` : ". D'ici là, lis chaque demande avant d'accepter.")}
          </p>
        )}
        {refus && (
          <p role="alert" className="ad-rate">
            {refus}
          </p>
        )}
      </div>
      <div className="ct-g">
        <button type="button" className="ad-pl" disabled={manque.length > 0 || occupe} onClick={installer}>
          Installer le harnais
        </button>
      </div>
    </div>
  );
}

/** Chez le CTO : un seul clic télécharge le paquet et le pose chez lui. Son fil dit la suite. */
export function InstallerChezCto({ poste, provider, classe = "" }: { poste: Prerequis; provider: ProviderId; classe?: string }) {
  const [refus, setRefus] = useState<string | null>(null);
  const [parti, setParti] = useState(false);
  if (paquetDe(poste)?.etat === "en_cours") return <EnCours classe={classe} />;
  return (
    <Installer
      poste={poste}
      provider={provider}
      classe={classe}
      refus={refus}
      occupe={parti}
      installer={() => {
        setParti(true);
        setRefus(null);
        reessayerHarnais()
          .then(() => lirePoste())
          .catch((e: Error) => setRefus(e.message))
          .finally(() => setParti(false));
      }}
    />
  );
}

/** Au bout du fil du CTO, tant que le harnais n'est pas chez lui. Le service le confirme : un long fil ne montre que sa fin. */
export function InstallerDansLeFil({ provider }: { provider: ProviderId }) {
  const poste = usePoste();
  const [cto, setCto] = useState<EtatCto | null>(null);
  useEffect(() => {
    let la = true;
    demander<EtatCto>("/api/cto").then(
      (c) => la && setCto(c),
      (e: Error) => console.warn("état du CTO non lu :", e.message),
    );
    return () => {
      la = false;
    };
  }, []);
  if (cto?.harnais !== "absent" || cto.pose.etat === "en_cours" || poste === null || poste === "erreur") return null;
  return <InstallerChezCto poste={poste} provider={provider} classe="hb-f" />;
}

/** L'Entretien sans harnais : cette carte à la place du cadran, jusqu'à la prochaine ouverture de la page. */
export function InstallerEntretien({ poste }: { poste: Prerequis }) {
  const { refus, parti } = usePosteLu();
  const paquet = paquetDe(poste)!;
  const suite = <p className="hb-s">HUD vérifiera tes agents ici une fois le harnais installé.</p>;
  if (paquet.etat === "installe")
    return (
      <div className="ad ct-ca hb-e" role="status" data-installer="fait">
        <span className="ok">
          <Trait d={COCHE} />
        </span>
        <div>
          <b>Le harnais est installé</b>
          <p>Il reste à le donner à chaque agent, depuis sa page.</p>
        </div>
        <div className="ct-g">
          <button type="button" className="ad-pl" onClick={() => ouvrirPage("agents")}>
            Voir mes agents
          </button>
        </div>
      </div>
    );
  if (paquet.etat === "en_cours")
    return (
      <>
        <EnCours classe="hb-e" />
        {suite}
      </>
    );
  if (paquet.etat === "echec" && !programmesManquants(poste).length)
    return (
      <>
        <div className="ad ct-ca hb-e" role="status" data-installer="echec">
          <span className="ko">
            <Trait d={ALERTE} />
          </span>
          <div>
            <b>Le harnais n'a pas pu être installé</b>
            <p>Tes agents répondent, mais sans mémoire ni protections. Lis chaque demande avant d'accepter.</p>
            {paquet.raison && <p className="ct-cause">Cause : {paquet.raison}.</p>}
            {refus && (
              <p role="alert" className="ad-rate">
                {refus}
              </p>
            )}
          </div>
          <div className="ct-g">
            {paquet.raison && <CopierDetail texte={[`Cause : ${paquet.raison}.`, paquet.detail].filter(Boolean).join("\n")} />}
            <button type="button" className="ad-cr" disabled={parti} onClick={() => void installerHarnais()}>
              Réessayer
            </button>
          </div>
        </div>
        {suite}
      </>
    );
  return (
    <>
      <Installer poste={poste} liens classe="hb-e" refus={refus} occupe={parti} installer={() => void installerHarnais()} />
      {suite}
    </>
  );
}

/** Le poste à montrer dans l'Entretien à la place du cadran ; `null` : le cadran. */
export function usePosteSansHarnais(): Prerequis | null {
  const distant = useStore((s) => Boolean(s.activeHostId));
  const poste = usePoste(!distant);
  const manque = !distant && paquetManque(poste);
  // Installé sous les yeux de la personne : la page le dit, le cadran reviendra à l'ouverture suivante.
  const [vu, setVu] = useState(false);
  useEffect(() => {
    if (manque) setVu(true);
  }, [manque]);
  return !distant && poste !== null && poste !== "erreur" && (manque || (vu && paquetDe(poste) !== null)) ? poste : null;
}
