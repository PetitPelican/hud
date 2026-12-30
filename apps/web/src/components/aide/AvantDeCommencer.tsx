// « Avant de commencer » (forme validée) : le tout premier écran, vu une fois, puis revu depuis les Réglages. Rien n'y bloque ; l'état de Python et
// de Git est celui du poste, jamais supposé.
import type { ReactNode } from "react";
import type { Prerequis } from "../../../../../packages/protocol/src/aide.ts";
import { installerHarnais, paquetDe, posteComplet, usePoste, usePosteLu, type Lu } from "../../lib/harnais-poste.ts";
import { Rond } from "./CarteInstaller.tsx";
import { COCHE, Trait } from "./icones.tsx";
import "./cto.css";

const HABITUDES = ["Explique ce que tu veux à la fin.", "Demande-lui comment il compte s'y prendre.", "Ne demande pas tout d'un coup.", "Vérifie toi-même.", "N'attends pas pour l'arrêter."];
const PRECAUTIONS = [
  ["Lis avant d'autoriser.", "Dans le doute, refuse et demande pourquoi."],
  ["Garde de quoi revenir en arrière.", "Une copie de tes fichiers importants."],
  ["N'écris jamais un mot de passe.", "Ni dans une conversation, ni dans un fichier."],
] as const;

const Ligne = ({ nom, note, droite, id }: { nom: string; note: ReactNode; droite: ReactNode; id?: string }) => (
  <li data-besoin={id}>
    <div>
      <b>{nom}</b>
      <small>{note}</small>
    </div>
    <span className="d">{droite}</span>
  </li>
);

const Installe = () => (
  <>
    <Trait d={COCHE} />
    Installé
  </>
);

const Programme = ({ nom, note, la, site, lien, cto }: { nom: string; note: string; la: boolean | null | "erreur"; site: string; lien: string; cto: boolean }) => (
  <Ligne
    id={nom}
    nom={nom}
    note={
      la === false && cto ? (
        <>
          <span className="max-md:hidden">Le CTO, un agent déjà là, l'installe avec toi.</span>
          <span className="md:hidden">Le CTO l'installe avec toi.</span>
        </>
      ) : (
        note
      )
    }
    droite={
      la === true ? (
        <Installe />
      ) : la === false ? (
        <a href={lien} target="_blank" rel="noopener noreferrer">
          {site}
        </a>
      ) : la === "erreur" ? (
        "Pas vérifié"
      ) : (
        "Vérification…"
      )
    }
  />
);

/** Le harnais s'installe d'ici ; « Continuer » n'attend pas. */
function LigneHarnais({ poste }: { poste: Lu }) {
  const { refus, parti } = usePosteLu();
  const paquet = paquetDe(poste);
  const complet = posteComplet(poste);
  const rate = complet === true && !parti && (refus !== null || paquet?.etat === "echec");
  return (
    <Ligne
      id="Harnais"
      nom="Le harnais"
      note={rate ? <span role="alert">{refus ?? "Le téléchargement a échoué."} Tu peux continuer sans.</span> : "Donne à tes agents une mémoire et des protections."}
      droite={
        poste === null ? (
          "Vérification…"
        ) : !paquet ? (
          "Pas vérifié"
        ) : paquet.etat === "installe" ? (
          <Installe />
        ) : paquet.etat === "en_cours" || parti ? (
          <>
            <Rond />
            Installation…
          </>
        ) : !complet ? (
          "Après Python et Git"
        ) : (
          <button type="button" className="hb-i" onClick={() => void installerHarnais()}>
            {rate ? "Réessayer" : "Installer"}
          </button>
        )
      }
    />
  );
}

/** `revue` : la page rouverte depuis les Réglages ; elle dit l'état du compte, et ne mène à rien d'autre qu'à sa fermeture. */
export function AvantDeCommencer({ continuer, revue }: { continuer: () => void; revue?: { compte: boolean | null; cto: boolean } }) {
  const poste = usePoste();
  const cto = revue?.cto ?? true;
  const lu = (ok: (p: Prerequis) => boolean) => (poste === null || poste === "erreur" ? poste : ok(poste));
  const phrase = "Un ordinateur allumé tant que tes agents travaillent. Pas besoin de savoir coder.";
  return (
    <div className="av">
      <div className="av-co">
        <div className="av-in">
          <h1>Avant de commencer</h1>
          <div className="av-deux">
            <section>
              <h2>Ce qu'il te faut</h2>
              <ul className="av-li">
                <Ligne
                  id="Compte"
                  nom="Un compte chez un service"
                  note="Claude, Antigravity ou OpenCode."
                  droite={
                    !revue ? (
                      "Juste après"
                    ) : revue.compte ? (
                      <>
                        <Trait d={COCHE} />
                        Connecté
                      </>
                    ) : revue.compte === null ? (
                      "Vérification…"
                    ) : (
                      "Pas connecté"
                    )
                  }
                />
                <Programme nom="Python" note="Fait tourner le harnais." cto={cto} la={lu((p) => p.python.etat === "ok")} site="python.org" lien="https://www.python.org/downloads/" />
                <Programme nom="Git" note="Garde l'historique, pour revenir en arrière." cto={cto} la={lu((p) => p.git === "ok")} site="git-scm.com" lien="https://git-scm.com/downloads" />
                <LigneHarnais poste={poste} />
                <Ligne nom="Un compte GitHub" note="Pour une copie en ligne." droite="Facultatif" />
              </ul>
              <p className="av-ph av-tel">{phrase}</p>
            </section>
            <section>
              <h2>Cinq habitudes qui changent tout</h2>
              <ol className="av-ha">
                {HABITUDES.map((h, i) => (
                  <li key={h}>
                    <i aria-hidden>{i + 1}</i>
                    {h}
                  </li>
                ))}
              </ol>
            </section>
          </div>
          <section className="av-pr">
            <h2>Trois précautions</h2>
            <ul>
              {PRECAUTIONS.map(([b, s]) => (
                <li key={b}>
                  <b>{b}</b>
                  <small>{s}</small>
                </li>
              ))}
            </ul>
          </section>
        </div>
      </div>
      <div className="av-pied">
        <button type="button" onClick={continuer}>
          {revue ? "Fermer" : "Continuer"}
        </button>
        <p className="av-ph av-ord">{phrase}</p>
      </div>
    </div>
  );
}
