// Les pièces d'une conversation d'aide : les messages, la carte d'agent proposé, la saisie, et ce qui se lit
// quand l'aide ne peut pas répondre. Leur logique est dans lib/aide-conversation.ts.
import { useState, type Ref } from "react";
import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";
import type { Proposition } from "../../../../../packages/protocol/src/aide.ts";
import { useAide, useConversation } from "../../lib/aide.ts";
import type { Message } from "../../lib/aide-conversation.ts";
import type { Blocage } from "../../lib/aide-logique.ts";
import { chemin } from "../../lib/aide-montrer.ts";
import { ELEMENTS, titrePage } from "./guide.ts";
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
export function Fil({ fil, attente, autre, voirGuide, montrable = false }: { fil: Message[]; attente: boolean; autre: () => void; voirGuide: (page: string) => void; montrable?: boolean }) {
  return (
    <>
      {fil.map((m, k) =>
        m.de === "moi" ? (
          <div key={k} className="ad-moi">
            {m.texte}
          </div>
        ) : (
          <div key={k} className="ad-lui">
            {m.texte && (
              <div className="ad-md">
                <Markdown remarkPlugins={[remarkGfm]} components={{ a: ({ href, children }) => <a href={href} target="_blank" rel="noopener noreferrer">{children}</a>, img: () => null }}>
                  {m.texte}
                </Markdown>
              </div>
            )}
            {m.proposition && <CarteProposition a={m.proposition} creer={() => useAide.setState({ feuille: m.proposition })} autre={autre} />}
            {montrable && m.montrer && <Montrer id={m.montrer} />}
            {m.guide && (
              <button type="button" className="ad-gu" data-guide={m.guide} onClick={() => voirGuide(m.guide!)}>
                <Trait d={D.livre} />
                Guide : {titrePage(m.guide)}
              </button>
            )}
          </div>
        ),
      )}
      {attente && (
        <div className="ad-pt" role="status" aria-label="Le guide écrit">
          <i />
          <i />
          <i />
        </div>
      )}
    </>
  );
}

export function Saisie({ champ, mention }: { champ?: Ref<HTMLInputElement>; mention?: string }) {
  const [texte, setTexte] = useState("");
  const vide = useConversation((a) => !a.courante.fil.length);
  const attente = useConversation((a) => a.courante.attente);
  return (
    <div className="ad-bas">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!texte.trim() || attente) return;
          void useConversation.getState().dire(texte);
          setTexte("");
        }}
      >
        <input ref={champ} value={texte} onChange={(e) => setTexte(e.target.value)} autoComplete="off" enterKeyHint="send" placeholder={vide ? "Écris ta question" : "Répondre"} aria-label="Ta question" maxLength={8000} />
        <button className="ad-en" aria-label="Envoyer" disabled={!texte.trim() || attente}>
          <Trait d={D.envoi} w={1.6} />
        </button>
      </form>
      {vide && mention && <p>{mention}</p>}
    </div>
  );
}
