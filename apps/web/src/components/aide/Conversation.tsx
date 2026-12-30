// Les pièces d'une conversation d'aide : la question en titre et sa réponse, les questions d'avant repliées, la
// carte d'agent proposé, la saisie, la panne et ce qui se lit quand l'aide ne peut pas répondre. Leur logique est
// dans lib/aide-conversation.ts.
import { useState, type ReactNode, type Ref } from "react";
import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";
import type { Proposition } from "../../../../../packages/protocol/src/aide.ts";
import { useAide } from "../../lib/aide.ts";
import type { Message } from "../../lib/aide-conversation.ts";
import type { Blocage } from "../../lib/aide-logique.ts";
import { chemin } from "../../lib/aide-montrer.ts";
import { ELEMENTS } from "./guide.ts";
import { Pages } from "./GuideVue.tsx";
import { D, METIERS, Trait } from "./icones.tsx";
import type { Phrases } from "./useBlocage.ts";

export function Indisponible({ blocage, phrases, vers }: { blocage: Blocage; phrases: Phrases; vers: () => void }) {
  return (
    <div className="ad-av" data-blocage={blocage}>
      <b>{phrases.titre}</b>
      <p>{phrases.texte}</p>
      <div className="ad-ac">
        <button type="button" className="ad-cr" onClick={vers}>
          {phrases.geste}
        </button>
      </div>
    </div>
  );
}

/** Le service n'a pas répondu : la même question repart d'un geste, et deux pages se lisent en attendant. */
export function Panne({ message, reessayer, voirGuide }: { message: string; reessayer: () => void; voirGuide: (page: string) => void }) {
  return (
    <>
      <div className="ad-av" role="alert">
        <b>Pas de réponse</b>
        <p>{message}</p>
        <div className="ad-ac">
          <button type="button" className="ad-cr" data-reessayer onClick={reessayer}>
            Réessayer
          </button>
        </div>
      </div>
      <p className="ad-lib">À lire en attendant</p>
      <Pages ids={["15", "09"]} voir={voirGuide} />
    </>
  );
}

/** `cree` : l'agent existe déjà, le bouton l'ouvre. */
export function CarteProposition({ a, creer, autre, cree }: { a: Proposition; creer: () => void; autre: () => void; cree?: { nom: string; ouvrir: () => void } | null }) {
  const equipe = a.forme === "equipe";
  const metier = METIERS.find((m) => m.id === a.profil)?.nom ?? a.profil;
  return (
    <div className="ad-ag" data-proposition={a.forme}>
      <div className="t">
        <span>
          <Trait d={equipe ? D.equipe : D.seul} size={20} w={1.2} />
        </span>
        <div>
          <b>{a.nom}</b>
          <small>{equipe ? "Équipe de trois agents" : `Agent seul, ${metier}`}</small>
        </div>
      </div>
      {a.objectif && <p className="o">{a.objectif}</p>}
      {equipe && (
        <div className="ad-mb">
          <div>
            <b>PO</b>
            <span>cadre le besoin et les priorités</span>
          </div>
          <div>
            <b>QA</b>
            <span>vérifie le travail des autres</span>
          </div>
          <div>
            <b>OPS</b>
            <span>met en ligne, avec ton accord</span>
          </div>
        </div>
      )}
      {a.premier_message && (
        <div className="ad-ci">
          <small>Ton premier message, à envoyer toi-même</small>
          {a.premier_message}
        </div>
      )}
      <div className="ad-ac">
        <button type="button" className="ad-pl" data-creer={cree ? "fait" : ""} onClick={cree ? cree.ouvrir : creer}>
          {cree ? `Ouvrir ${cree.nom}` : "Vérifier et créer"}
        </button>
        <button type="button" className="ad-tx" onClick={autre}>
          Demander autre chose
        </button>
      </div>
    </div>
  );
}

/** Le chemin écrit, et « Montre-le-moi » qui l'éclaire. */
function Montrer({ id }: { id: string }) {
  const etapes = chemin(ELEMENTS, id);
  if (!etapes) return null;
  return (
    <>
      <div className="ad-chemin">
        {etapes.map((e, k) => (
          <span key={e.id}>
            {k > 0 && <Trait d={D.droite} size={14} />}
            <b>{e.nom}</b>
          </span>
        ))}
      </div>
      <button type="button" className="ad-pl" data-montre onClick={() => useAide.getState().montrer(etapes)}>
        Montre-le-moi
      </button>
    </>
  );
}

/** `montrable` : faux au premier lancement, où l'écran à montrer est couvert. */
type Gestes = { autre: () => void; voirGuide: (page: string) => void; montrable?: boolean };

function Texte({ m, autre, voirGuide, montrable }: Gestes & { m: Extract<Message, { de: "aide" }> }) {
  return (
    <div className="ad-lui">
      {m.texte && (
        <div className="ad-md">
          <Markdown remarkPlugins={[remarkGfm]} components={{ a: ({ href, children }) => <a href={href} target="_blank" rel="noopener noreferrer">{children}</a>, img: () => null }}>
            {m.texte}
          </Markdown>
        </div>
      )}
      {m.proposition && <CarteProposition a={m.proposition} creer={() => useAide.setState({ feuille: m.proposition })} autre={autre} />}
      {montrable && m.montrer && <Montrer id={m.montrer} />}
      {m.guide && <Pages ids={[m.guide]} voir={voirGuide} />}
    </div>
  );
}

type Echange = { question: string; reponses: Extract<Message, { de: "aide" }>[] };

const echanges = (fil: Message[]): Echange[] =>
  fil.reduce<Echange[]>((l, m) => (m.de === "moi" ? [...l, { question: m.texte, reponses: [] }] : [...l.slice(0, -1), { question: l.at(-1)?.question ?? "", reponses: [...(l.at(-1)?.reponses ?? []), m] }]), []);

/** La dernière question en titre, sa réponse dessous (`children` : l'attente ou la panne) ; celles d'avant, repliées. */
export function Reponses({ fil, children, ...gestes }: Gestes & { fil: Message[]; children?: ReactNode }) {
  const [ouvertes, setOuvertes] = useState<number[]>([]);
  const tous = echanges(fil);
  const dernier = tous.at(-1);
  if (!dernier) return null;
  const avant = tous.slice(0, -1);
  return (
    <>
      {avant.length > 0 && (
        <div className="ad-li ad-avant">
          {avant.map((e, k) => {
            const ouverte = ouvertes.includes(k);
            return (
              <div key={k}>
                <button type="button" data-avant aria-expanded={ouverte} onClick={() => setOuvertes(ouverte ? ouvertes.filter((x) => x !== k) : [...ouvertes, k])}>
                  <span className="ad-mu">{e.question}</span>
                  <Trait d={D.bas} size={14} />
                </button>
                {ouverte && (
                  <div className="ad-repli">
                    {e.reponses.length ? e.reponses.map((m, j) => <Texte key={j} m={m} {...gestes} />) : <p className="ad-gris">Pas de réponse.</p>}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
      <h3 className="ad-qu">{dernier.question}</h3>
      {dernier.reponses.map((m, k) => (
        <Texte key={`${tous.length}-${k}`} m={m} {...gestes} />
      ))}
      {children}
    </>
  );
}

/** `envoyer` absent : la saisie ne fait que chercher (le guide ne peut pas répondre). */
export function Saisie(p: { champ?: Ref<HTMLInputElement>; texte: string; ecrire: (t: string) => void; envoyer?: () => void; attente?: boolean; placeholder: string; mention?: string }) {
  return (
    <div className="ad-bas">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (p.texte.trim() && !p.attente) p.envoyer?.();
        }}
      >
        <input ref={p.champ} value={p.texte} onChange={(e) => p.ecrire(e.target.value)} autoComplete="off" enterKeyHint={p.envoyer ? "send" : "search"} placeholder={p.placeholder} aria-label={p.envoyer ? "Ta question" : "Chercher dans le guide"} maxLength={p.envoyer ? 8000 : 200} />
        {p.envoyer && (
          <button className="ad-en" aria-label="Envoyer" disabled={!p.texte.trim() || p.attente}>
            <Trait d={D.envoi} w={1.6} />
          </button>
        )}
      </form>
      {p.mention && <p>{p.mention}</p>}
    </div>
  );
}
