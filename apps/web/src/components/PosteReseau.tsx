// La page d'un poste qui se joint par le réseau privé : on relie ce PC d'ici, et le poste s'ouvre dès que c'est fait.
import { useEffect, useRef, type RefObject } from "react";
import { lienDeConnexion } from "../../../../packages/protocol/src/reseau.ts";
import { direReseau, ETAPES_RESEAU, RANG_RESEAU } from "../lib/poste.ts";
import { basculerReseau } from "../lib/reseauPrive.ts";
import { useStore } from "../lib/store.ts";
import { CADRE, PagePoste, PLEIN } from "./PosteDistant.tsx";
import { useReseauSuivi } from "./ReseauPrive.tsx";

const Etapes = ({ rang, fini }: { rang: number; fini: boolean }) => (
  // Au téléphone, les quatre ne tiennent pas sur une ligne : seulement celle en cours.
  <ol aria-label="Étapes de la connexion" className="mt-4 flex justify-between gap-x-3 text-xs whitespace-nowrap max-md:text-sm">
    {ETAPES_RESEAU.map((e, i) => (
      <li key={e} aria-current={i === rang ? "step" : undefined} className={`flex items-center gap-1.5 ${i === rang ? "font-medium text-ink" : "text-muted max-md:hidden"}`}>
        <span className={`h-[7px] w-[7px] rounded-full ${i < rang || fini ? "bg-ok" : i === rang ? "bg-accent" : "bg-line"}`} aria-hidden />
        {e}
      </li>
    ))}
  </ol>
);

/** Le réseau vient d'être relié d'ici : le poste s'ouvre. */
export const OuverturePoste = ({ nom }: { nom: string }) => (
  <PagePoste titre="Réseau privé relié" texte={`Ouverture de ${nom}.`}>
    <Etapes rang={3} fini />
  </PagePoste>
);

/** `rouvert` : le poste a déjà été rouvert depuis que le réseau est relié ; gardé par la page, qui reste montée. */
export function PosteReseau({ nom, avant, rouvert }: { nom: string; avant?: (() => Promise<void>) | undefined; rouvert: RefObject<boolean> }) {
  const { etat, erreur } = useReseauSuivi();
  const { boot, switchHost } = useStore.getState();
  const plein = useRef<HTMLButtonElement & HTMLAnchorElement>(null);
  // Relié (même avant d'arriver ici) : le poste se rouvre, une seule fois. S'il ne s'ouvre pas, c'est à l'humain de réessayer.
  const pret = etat?.phase === "relie" || etat?.phase === "installe";
  useEffect(() => {
    if (!etat) return;
    if (!pret) rouvert.current = false;
    else if (!rouvert.current) {
      rouvert.current = true;
      void boot();
    }
  }, [etat, pret, boot, rouvert]);
  useEffect(() => plein.current?.focus({ preventScroll: true }), [etat?.phase]);

  const local = (
    <button type="button" onClick={() => void switchHost(null)} className={CADRE}>
      Revenir en local
    </button>
  );
  if (!etat) return <PagePoste titre={`${nom} est sur ton réseau privé`} texte={erreur ?? "Lecture de l'état du réseau privé…"} boutons={local} />;
  if (pret && rouvert.current)
    return (
      <PagePoste
        titre={`${nom} ne s'est pas ouvert`}
        texte="Le réseau privé est relié. Réessaie dans un instant."
        boutons={
          <>
            <button ref={plein} type="button" onClick={() => void boot()} className={PLEIN}>
              Réessayer
            </button>
            {local}
          </>
        }
      />
    );
  const { titre, texte, geste } = direReseau(etat, nom);
  const rang = RANG_RESEAU[etat.phase];
  const lien = etat.phase === "lien" ? lienDeConnexion(etat.lien) : null;
  const relier = async () => {
    await avant?.();
    await basculerReseau(true);
  };
  return (
    <PagePoste
      titre={titre}
      texte={texte}
      boutons={
        geste === "annuler" ? (
          <>
            {lien && (
              <a ref={plein} href={lien} target="_blank" rel="noreferrer noopener" className={`${PLEIN} grid place-items-center`}>
                Ouvrir la page de connexion
              </a>
            )}
            <button type="button" onClick={() => void basculerReseau(false)} className={CADRE}>
              Annuler
            </button>
          </>
        ) : geste ? (
          <>
            <button ref={plein} type="button" onClick={() => void relier()} className={PLEIN}>
              {geste === "relier" ? "Relier" : "Réessayer"}
            </button>
            {local}
          </>
        ) : null
      }
    >
      {rang !== undefined && <Etapes rang={rang} fini={etat.phase === "relie"} />}
      {(erreur || (etat.phase === "lien" && !lien)) && (
        <p role="alert" className="mt-3 text-[13px] text-bad [overflow-wrap:anywhere] max-md:text-sm">
          {erreur ?? "Le lien reçu ne mène pas à la page de connexion de Tailscale : ne l'ouvre pas. Annule, puis relie de nouveau."}
        </p>
      )}
    </PagePoste>
  );
}
