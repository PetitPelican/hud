// L'interrupteur du réseau privé (Réglages, Accès distant). Windows : allumer, suivre les étapes, ouvrir le lien.
// Ailleurs : pas d'interrupteur, seulement comment publier ce HUD.
import { useEffect } from "react";
import { basculerReseau, lireReseau, useReseau } from "../lib/reseauPrive.ts";
import { ETAPES_RESEAU, RANG_RESEAU } from "../lib/poste.ts";
import { Row, Section, Toggle } from "./Sheets.tsx";
import { lienDeConnexion, type EtatReseau } from "../../../../packages/protocol/src/reseau.ts";

const EN_COURS: EtatReseau["phase"][] = ["telechargement", "verification", "demarrage", "lien", "approbation", "arret"];

function resume(e: EtatReseau): string {
  switch (e.phase) {
    case "eteint":
      return "Éteint. Relie HUD à ton réseau privé, sans installation ni droits administrateur. Rien n'est téléchargé avant que tu l'allumes.";
    case "installe":
      return "Tailscale est déjà installé et connecté sur ce PC : HUD s'en sert tel quel.";
    case "telechargement":
      return e.progres === undefined ? "Téléchargement du programme officiel…" : `Téléchargement du programme officiel : ${Math.floor(e.progres * 100)} %`;
    case "verification":
      return "Vérification du programme : empreinte et signature…";
    case "demarrage":
      return "Démarrage…";
    case "lien":
      return "Ouvre le lien et connecte ce PC avec ton compte.";
    case "approbation":
      return "En attente : approuve ce PC dans la console d'administration de ton réseau.";
    case "relie":
      return `Relié sous le nom ${e.nom}. Personne ne peut entrer vers ce PC par ce réseau.`;
    case "arret":
      return "Extinction…";
    case "erreur":
      return "Éteint après une erreur.";
  }
}

/** L'état, relu tant qu'on le regarde. */
export function useReseauSuivi() {
  const { etat, erreur } = useReseau();
  const enCours = etat !== null && EN_COURS.includes(etat.phase);
  useEffect(() => {
    void lireReseau();
    const t = setInterval(() => void lireReseau(), enCours ? 1000 : 5000);
    return () => clearInterval(t);
  }, [enCours]);
  return { etat, erreur };
}

/** L'interrupteur, ses étapes, le lien à ouvrir et l'erreur : pour les réglages. */
function Interrupteur({ etat, erreur }: { etat: EtatReseau; erreur: string | null }) {
  const allume = !["eteint", "erreur", "arret"].includes(etat.phase);
  const rang = RANG_RESEAU[etat.phase];
  const lien = lienDeConnexion(etat.lien);
  return (
    <>
      <Row label="Relier HUD au réseau privé" hint={resume(etat)}>
        <Toggle label="Relier HUD au réseau privé" on={allume} disabled={etat.phase === "arret"} onChange={() => void basculerReseau(!allume)} />
      </Row>
      {rang !== undefined && (
        <ol aria-label="Étapes de la connexion" className="flex flex-wrap gap-x-4 gap-y-1 px-4 py-2.5 text-xs">
          {ETAPES_RESEAU.map((nom, i) => (
            <li key={nom} aria-current={i === rang ? "step" : undefined} className={`flex items-center gap-1.5 ${i === rang ? "font-medium text-ink" : "text-muted"}`}>
              <span className={`h-2 w-2 rounded-full ${i < rang || etat.phase === "relie" ? "bg-ok" : i === rang ? "bg-accent" : "bg-line"}`} aria-hidden />
              {nom}
            </li>
          ))}
        </ol>
      )}
      {etat.phase === "lien" && lien && (
        <div className="flex flex-wrap items-center gap-2 px-4 py-2.5">
          <a href={lien} target="_blank" rel="noreferrer noopener" className="hud-btn-neon rounded-full px-3.5 py-1.5 text-sm font-medium">
            Ouvrir le lien de connexion
          </a>
        </div>
      )}
      {etat.phase === "lien" && !lien && (
        <p role="alert" className="bg-bad/10 px-4 py-2.5 text-sm text-bad">
          Le lien reçu ne mène pas à la page de connexion de Tailscale : ne l'ouvre pas. Éteins puis rallume.
        </p>
      )}
      {(erreur ?? etat.message) && (
        <p role="alert" className="bg-bad/10 px-4 py-2.5 text-sm text-bad [overflow-wrap:anywhere]">
          {erreur ?? etat.message}
        </p>
      )}
    </>
  );
}

export function ReseauPrive({ adresse }: { adresse: string | null }) {
  const { etat, erreur } = useReseauSuivi();

  return (
    <div data-reseau-prive>
      <Section title="Réseau privé (Tailscale)">
        {!etat ? (
          <p className="px-4 py-3 text-sm text-muted">{erreur ?? "Lecture de l'état du réseau privé…"}</p>
        ) : etat.plateforme !== "windows" ? (
          <div className="space-y-1.5 px-4 py-3 text-sm">
            <p>Ici, HUD se publie avec Tailscale installé sur ce poste. HUD ne sait pas encore lire s'il y est publié.</p>
            <p className="text-muted">Pour le publier, dans un terminal de ce poste :</p>
            <code className="block rounded-lg border border-line bg-surface px-3 py-2 font-mono text-xs [overflow-wrap:anywhere] select-all">tailscale serve --bg {etat.portHud}</code>
            {adresse && <p className="text-muted [overflow-wrap:anywhere]">Il sera alors à l'adresse https://{adresse}</p>}
          </div>
        ) : (
          <>
            <Interrupteur etat={etat} erreur={erreur} />
            <p className="px-4 py-2.5 text-xs leading-relaxed text-muted">
              Seul HUD passe par ce réseau, pour les postes qui le demandent. Tant qu'il est allumé, d'autres programmes de ce PC peuvent emprunter ce passage. Il s'éteint avec HUD.
              {etat.version && etat.phase !== "installe" && ` Programme officiel de Tailscale, version ${etat.version}.`}
            </p>
          </>
        )}
      </Section>
    </div>
  );
}
