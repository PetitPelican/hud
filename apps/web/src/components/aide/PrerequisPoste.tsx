// Avant un premier agent : ce qui manque au harnais sur ce poste. On peut continuer sans, mais c'est dit.
import { useEffect, useState } from "react";
import type { Prerequis } from "../../../../../packages/protocol/src/aide.ts";
import { manques } from "../../lib/prerequis.ts";
import { remoteUrl, useStore } from "../../lib/store.ts";
import "./prerequis.css";

export function PrerequisPoste() {
  const [etat, setEtat] = useState<Prerequis | "erreur" | null>(null);
  // Le poste où l'agent sera créé : celui qu'on pilote, et on relit quand il change.
  const poste = useStore((s) => s.activeHostId);
  const [essai, setEssai] = useState(0);
  useEffect(() => {
    let perimee = false;
    setEtat(null);
    fetch(remoteUrl("/api/prerequis"))
      .then(async (r) => (r.ok ? ((await r.json()) as Prerequis) : "erreur"))
      .catch(() => "erreur" as const)
      .then((lu) => perimee || setEtat(lu));
    return () => {
      perimee = true;
    };
  }, [poste, essai]);
  const lire = () => setEssai((n) => n + 1);

  if (!etat) return null;
  const liste = etat === "erreur" ? [] : manques(etat);
  if (etat !== "erreur" && !liste.length) return null;
  return (
    <div className="ad-req" role="status" data-prerequis={etat === "erreur" ? "erreur" : liste.length}>
      {etat === "erreur" ? (
        <p>Python et Git n'ont pas pu être vérifiés.</p>
      ) : (
        <>
          {liste.map((m) => (
            <p key={m.nom}>
              <b>{m.nom}.</b> {m.geste}{" "}
              <a href={m.lien} target="_blank" rel="noreferrer">
                {m.libelle}
              </a>
            </p>
          ))}
          <p className="ad-mu">Le harnais en a besoin. Tu peux continuer sans : ton agent sera alors créé sans harnais.</p>
        </>
      )}
      <button type="button" onClick={lire}>
        Vérifier à nouveau
      </button>
    </div>
  );
}
