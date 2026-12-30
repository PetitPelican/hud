// La page Sauvegarde (forme de Designer, 30/12) : un bandeau dit où on en est, avec un seul bouton, et une liste à
// cases dit ce qui part et ce qui reste. Seul le bandeau change selon l'état. « Envoyer » recopie les agents dans le
// dépôt local, puis ouvre la fenêtre d'envoi sur le poste : c'est elle qui demande l'accord et qui envoie, jamais le
// service ni cette page (avis d'Archi, garde d.1).
import { Fragment, type ReactNode, useState } from "react";
import type { SauvegardeEtat } from "../../../../packages/protocol/src/index.ts";
import { alerteAcces } from "../lib/github.ts";
import { avecListe } from "../lib/mentions-dit.ts";
import { agentsDits, bloques, entete, envoiPossible, type Equipe, groupesSauvegarde, type LigneSauvegarde, partageChoix, resteCourt, resteDit, totalDit } from "../lib/sauvegarde.ts";
import { usePick } from "../lib/store.ts";
import { Chevron } from "./AtelierBase.tsx";
import { Picto } from "./AtelierVisuel.tsx";
import { Marque } from "./Marque.tsx";
import { FormulaireMentions, LigneMentions, MarqueInvisible, MentionsAilleurs, useMentions, useSaisieMentions } from "./MentionsSauvegarde.tsx";

/** Les fichiers montrés avant « et N autres ». */
const MONTRES = 4;

export function SauvegardePanneau({
  etat,
  lignes,
  lu,
  lecture,
  onBascule,
  onGarde,
}: {
  etat: SauvegardeEtat | null;
  lignes: LigneSauvegarde[];
  /** L'inventaire a été lu : sans lui, aucun agent coché n'est jugé absent. */
  lu: boolean;
  /** Une lecture des agents en cours, à dire. */
  lecture: string | null;
  onBascule: (cle: string) => void;
  onGarde: (choix: string[]) => void;
}) {
  const { preparerSauvegarde, loadSauvegardeEtat, ouvrirEnvoi } = usePick("preparerSauvegarde", "loadSauvegardeEtat", "ouvrirEnvoi");
  const [occupe, setOccupe] = useState<null | "prepare" | "ouvre">(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const choix = etat?.choix ?? [];
  const { presents, absents } = partageChoix(choix, lu ? lignes.flatMap((l) => (l.cle ? [l.cle] : [])) : null);
  const mentions = useMentions();
  const saisie = useSaisieMentions(mentions);
  const t = avecListe(entete(etat, presents.length), mentions.etat);
  const alerte = alerteAcces(etat);
  const depot = etat?.relie?.depot?.full_name;

  const agir = async (geste: "ouvrir" | "envoyer") => {
    setErreur(null);
    if (geste === "envoyer") {
      setOccupe("prepare");
      const r = await preparerSauvegarde(true);
      const e = await loadSauvegardeEtat();
      const possible = envoiPossible(r, etat?.fenetre ?? "impossible");
      if (!possible.ok) {
        // Le service garde la raison, et le bandeau la dit ; si on ne peut pas le relire, elle se dit ici.
        if ("error" in e || e.preparation?.quand !== r.quand || r.ok) setErreur(possible.pourquoi);
        return setOccupe(null);
      }
    }
    setOccupe("ouvre");
    setErreur(await ouvrirEnvoi());
    setOccupe(null);
  };

  // Les agents en cause d'un refus, pour le dire à côté de leur nom.
  const refuses = new Map(t.aCorriger && etat?.preparation?.preparation ? bloques(etat.preparation.preparation).flatMap((b) => (b.cle !== null && choix.includes(b.cle) ? [[b.cle, b.secret ? `${b.chemins.length} secret${b.chemins.length > 1 ? "s" : ""}` : "à corriger"] as const] : [])) : []);
  const { seuls, equipes, comptes } = groupesSauvegarde(lignes);
  const toutes = lignes.flatMap((l) => (l.cle !== null && !l.exclu ? [l.cle] : []));
  const commun = { choix, pret: etat !== null, refuses, onBascule, onGarde };

  const texte = t.titre === depot && depot ? <LienDepot nom={depot} /> : t.titre;
  const [avant, apres] = depot && t.detail.includes(depot) ? [t.detail.slice(0, t.detail.indexOf(depot)), t.detail.slice(t.detail.indexOf(depot) + depot.length)] : [null, null];

  return (
    <section aria-label="Sauvegarde">
      <div className={`sv-h ${t.ton === "mauvais" ? "ko" : t.ton === "attention" ? "am" : ""}`} {...(t.mots ? { "data-mentions": mentions.etat?.etat } : {})}>
        <Marque service="github" size={22} />
        <div className="sv-dit" role="status">
          <h2>{texte}</h2>
          <p>
            {occupe === "prepare" ? (
              "HUD rassemble ce qui part…"
            ) : avant !== null ? (
              <>
                {avant}
                <LienDepot nom={depot!} />
                {apres}
              </>
            ) : (
              t.detail
            )}
          </p>
        </div>
        {t.mots ? (
          !saisie.saisie &&
          (mentions.etat?.etat === "illisible" ? (
            <button type="button" onClick={() => void mentions.relire()} className="sv-p cr">
              Relire
            </button>
          ) : (
            <button type="button" data-mentions-ouvrir disabled={saisie.occupe} onClick={() => void saisie.ouvrir()} className="sv-p">
              Écrire mes mots
            </button>
          ))
        ) : (
          t.bouton && (
            <button type="button" data-sauvegarde={t.bouton.geste} disabled={t.bouton.eteint || occupe !== null} onClick={() => void agir(t.bouton!.geste)} className={`sv-p ${t.bouton.plein ? "" : "cr"}`}>
              {occupe === "prepare" ? "Préparation…" : occupe === "ouvre" ? "Ouverture…" : t.bouton.texte}
            </button>
          )
        )}
        {t.aCorriger && (
          <ul className="sv-s sv-e">
            {t.aCorriger.map((b) => (
              <li key={b.nom ?? b.chemins[0]}>
                <span>{b.nom ?? "À corriger"}</span>
                <div>
                  {b.chemins.map((c) => (
                    <code key={c}>{c}</code>
                  ))}
                </div>
              </li>
            ))}
          </ul>
        )}
        {(alerte || erreur) && (
          <p role="alert" className="sv-s text-bad">
            {erreur ?? alerte}
          </p>
        )}
        {absents.map((cle) => (
          <div key={cle} className="sv-s sv-abs">
            <div>
              <b>{cle}</b>
              <span>Introuvable : déplacé ou retiré.</span>
            </div>
            <button type="button" onClick={() => onGarde(choix.filter((c) => c !== cle))} className="sv-p cr">
              Décocher
            </button>
          </div>
        ))}
        <MentionsAilleurs />
        {t.mots && !saisie.saisie && saisie.refus && (
          <p role="alert" className="sv-s text-bad">
            {saisie.refus}
          </p>
        )}
        {t.mots && <MarqueInvisible etat={mentions.etat} />}
        <FormulaireMentions s={saisie} etat={mentions.etat} />
      </div>

      <div className="sv-t">
        <h2>Ce qui part</h2>
        {lu && <span title={totalDit(lignes, choix)}>{agentsDits(lignes, choix)}</span>}
        {lecture && (
          <span role="status" className="sv-lecture">
            {lecture}
          </span>
        )}
        {lu && toutes.length > 0 && (
          <button type="button" disabled={!etat || toutes.every((c) => choix.includes(c))} onClick={() => onGarde([...new Set([...choix, ...toutes])].sort((a, b) => a.localeCompare(b, "fr")))}>
            Tout choisir
          </button>
        )}
      </div>

      {lignes.length > 0 && (
        <div className="atv-liste sv">
          <div className="sv-l sv-th" aria-hidden>
            <span />
            <span>Agent</span>
            <span>Part</span>
            <span className="sv-r">Reste sur ce poste</span>
            <span />
          </div>
          {seuls.map((l) => (
            <Ligne key={l.key} l={l} {...commun} />
          ))}
          {equipes.map((e) => (
            <LignesEquipe key={e.tete.key} e={e} {...commun} />
          ))}
          {comptes.map((l) => (
            <Ligne key={l.key} l={l} nom="Réglages du poste" {...commun} />
          ))}
        </div>
      )}

      {/* La liste des mots : sous la liste, sauf quand le bandeau la demande ou qu'elle est ouverte. */}
      {!t.mots && !saisie.saisie && <LigneMentions mentions={mentions} s={saisie} />}
    </section>
  );
}

function LienDepot({ nom }: { nom: string }) {
  return (
    <a href={`https://github.com/${nom}`} target="_blank" rel="noreferrer noopener" className="underline-offset-2 hover:underline">
      {nom}
    </a>
  );
}

type Commun = { choix: string[]; pret: boolean; refuses: ReadonlyMap<string, string>; onBascule: (cle: string) => void; onGarde: (choix: string[]) => void };

function Case({ nom, on, partiel = false, disabled, onChange }: { nom: string; on: boolean; partiel?: boolean; disabled: boolean; onChange: () => void }) {
  return (
    <label className="sv-c">
      <input
        type="checkbox"
        aria-label={`Sauvegarder ${nom}`}
        checked={on}
        disabled={disabled}
        onChange={onChange}
        ref={(el) => {
          if (el) el.indeterminate = partiel;
        }}
      />
      <i aria-hidden>
        <Picto nom="ok" />
      </i>
    </label>
  );
}

type RangeeProps = {
  agent: string;
  nom: string;
  /** La case, ou le cadenas. */
  signe: ReactNode;
  secret: boolean;
  refus?: string;
  compte?: string;
  part: string;
  taille?: string;
  reste: string;
  resteLong?: string;
  dedans?: boolean;
  ouvert: boolean;
  onOuvrir?: () => void;
};

function Rangee({ agent, nom, signe, secret, refus, compte, part, taille, reste, resteLong, dedans, ouvert, onOuvrir }: RangeeProps) {
  const titre = (
    <>
      {secret && <i className="sv-pt" role="img" aria-label="Un secret reste sur ce poste" title="Un secret reste sur ce poste" />}
      <b>{nom}</b>
      {refus && <span className="sv-ko">{refus}</span>}
      {compte && <span className="sv-m">{compte}</span>}
    </>
  );
  return (
    <div data-agent={agent} className={`sv-l ${dedans ? "sv-in" : ""}`}>
      {signe}
      {onOuvrir ? (
        // Le bouton s'étire sur toute la ligne ; la case passe au-dessus.
        <button type="button" aria-expanded={ouvert} onClick={onOuvrir} className="sv-n">
          {titre}
        </button>
      ) : (
        <div className="sv-n">{titre}</div>
      )}
      <span className="sv-m" title={taille}>
        {part}
      </span>
      <span className={`sv-m sv-r ${secret ? "sv-s2" : ""}`} title={resteLong}>
        {reste}
      </span>
      {onOuvrir ? <Chevron className={`sv-f ${ouvert ? "rotate-90" : ""}`} /> : <span />}
    </div>
  );
}

const fichiers = (n: number) => `${n} fichier${n > 1 ? "s" : ""}`;
const cadenas = (
  <span className="sv-cad">
    <Picto nom="cadenas" />
  </span>
);

function Ligne({ l, nom = l.sorte === "équipe" ? `Équipe ${l.nom}` : l.nom, dedans, choix, pret, refuses, onBascule }: { l: LigneSauvegarde; nom?: string; dedans?: boolean } & Commun) {
  const [ouvert, setOuvert] = useState(false);
  const depliable = !l.exclu && (l.chemins.length > 0 || l.restent.length > 0);
  return (
    <>
      <Rangee
        agent={l.cle ?? l.nom}
        nom={nom}
        signe={l.exclu ? cadenas : l.cle ? <Case nom={dedans ? l.nom : nom} on={choix.includes(l.cle)} disabled={!pret} onChange={() => onBascule(l.cle!)} /> : <span />}
        secret={!l.exclu && l.secret}
        refus={l.cle ? refuses.get(l.cle) : undefined}
        part={l.exclu ? "Reste toujours ici" : fichiers(l.fichiers)}
        taille={l.exclu ? undefined : l.taille}
        reste={l.exclu ? "" : resteCourt(l.restent)}
        resteLong={l.exclu ? undefined : resteDit(l) || undefined}
        dedans={dedans}
        ouvert={ouvert}
        onOuvrir={depliable ? () => setOuvert(!ouvert) : undefined}
      />
      {ouvert && <Depli l={l} dedans={dedans} />}
    </>
  );
}

/** La ligne d'une équipe coche tout le monde d'un coup ; dépliée, chacun se coche à part. */
function LignesEquipe({ e, ...commun }: { e: Equipe } & Commun) {
  const [ouvert, setOuvert] = useState(false);
  const { choix, pret, refuses, onGarde } = commun;
  const tous = [e.tete, ...e.membres.map((m) => m.l)].filter((l) => !l.exclu);
  const cles = tous.flatMap((l) => (l.cle ? [l.cle] : []));
  const coches = cles.filter((c) => choix.includes(c)).length;
  const tout = cles.length > 0 && coches === cles.length;
  const membres = e.membres.filter((m) => !m.l.exclu);
  const restent = tous.flatMap((l) => l.restent);
  const refus = cles.flatMap((c) => refuses.get(c) ?? []);
  return (
    <>
      <Rangee
        agent={`équipe ${e.tete.nom}`}
        nom={e.tete.nom}
        signe={cles.length ? <Case nom={`l'équipe ${e.tete.nom}`} on={tout} partiel={!tout && coches > 0} disabled={!pret} onChange={() => onGarde(tout ? choix.filter((c) => !cles.includes(c)) : [...new Set([...choix, ...cles])].sort((a, b) => a.localeCompare(b, "fr")))} /> : cadenas}
        secret={tous.some((l) => l.secret)}
        refus={ouvert || !refus.length ? undefined : refus.length > 1 ? `${refus.length} à corriger` : refus[0]}
        compte={`${membres.filter((m) => m.l.cle !== null && choix.includes(m.l.cle)).length} sur ${membres.length}`}
        part={fichiers(tous.reduce((n, l) => n + l.fichiers, 0))}
        reste={resteCourt(restent)}
        ouvert={ouvert}
        onOuvrir={() => setOuvert(!ouvert)}
      />
      {ouvert && (
        <>
          <Ligne l={e.tete} nom="Mémoire commune" dedans {...commun} />
          {e.membres.map((m) => (
            <Ligne key={m.l.key} l={m.l} nom={m.nom} dedans {...commun} />
          ))}
        </>
      )}
    </>
  );
}

function Depli({ l, dedans }: { l: LigneSauvegarde; dedans?: boolean }) {
  const [groupe] = l.restent;
  const seul = l.restent.length === 1;
  return (
    <div className={`sv-dep ${dedans ? "sv-in" : ""}`}>
      <div>
        <p>Partent</p>
        {l.chemins.length ? <Chemins chemins={l.chemins} /> : <span>Rien.</span>}
      </div>
      {groupe && (
        <div>
          <p>{seul ? `Restent, ${groupe.raison}` : "Restent"}</p>
          {l.restent.map((g) => (
            <Fragment key={g.raison}>
              {!seul && <p className="sv-raison">{g.raison}</p>}
              <Chemins chemins={g.chemins} />
            </Fragment>
          ))}
        </div>
      )}
    </div>
  );
}

function Chemins({ chemins }: { chemins: string[] }) {
  const [tout, setTout] = useState(false);
  // Un seul fichier de plus se montre : « et 1 autre » prendrait la même ligne.
  const vus = tout || chemins.length <= MONTRES + 1 ? chemins : chemins.slice(0, MONTRES);
  return (
    <div>
      {vus.map((c) => (
        <code key={c}>{c}</code>
      ))}
      {vus.length < chemins.length && (
        <button type="button" onClick={() => setTout(true)} className="sv-plus">
          et {chemins.length - vus.length} autres
        </button>
      )}
    </div>
  );
}
