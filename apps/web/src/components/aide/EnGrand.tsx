// En grand, au premier lancement : la conversation « Expliquer mon besoin » et le guide page par page.
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useConversation } from "../../lib/aide.ts";
import type { VueGrande } from "../../lib/aide-pile.ts";
import { Indisponible, Panne, Reponses, Saisie } from "./Conversation.tsx";
import { useBlocage } from "./useBlocage.ts";
import { useEcranNeuf } from "./useEcranNeuf.ts";
import { PageDuGuide, Sommaire } from "./GuideVue.tsx";
import { LettreN } from "./LettreN.tsx";
import { titrePage } from "./guide.ts";
import { D, Trait } from "./icones.tsx";

function Cadre({ retour, titre, ecran, children, pied }: { retour: () => void; titre: string; ecran: string; children: ReactNode; pied?: ReactNode }) {
  const corps = useRef<HTMLDivElement>(null);
  const tete = useRef<HTMLHeadingElement>(null);
  useEcranNeuf(ecran, corps, tete);
  return (
    <div className="ad-gr">
      <div className="ad-ti">
        <button type="button" className="ad-ic" data-retour aria-label="Retour" onClick={retour}>
          <Trait d={D.gauche} />
        </button>
        <h2 ref={tete} tabIndex={-1}>
          {titre}
        </h2>
      </div>
      <div className="ad-de" ref={corps} aria-live="polite">
        {children}
      </div>
      {pied}
    </div>
  );
}

export function GuideEnGrand({ vue, voir, retour }: { vue: Exclude<VueGrande, { v: "besoin" }>; voir: (page: string) => void; retour: () => void }) {
  return (
    <Cadre retour={retour} titre={vue.v === "page" ? titrePage(vue.id) : "Tout le guide"} ecran={vue.v === "page" ? vue.id : vue.v}>
      {vue.v === "page" ? <PageDuGuide id={vue.id} voir={voir} /> : <Sommaire voir={voir} colonnes />}
    </Cadre>
  );
}

export function Besoin({ retour, versConnexion, voirGuide, sommaire }: { retour: () => void; versConnexion: () => void; voirGuide: (page: string) => void; sommaire: () => void }) {
  const { fil, attente, panne, nouvelle } = useConversation((a) => a.courante);
  // La réponse se lit ici : le guide ne la dira pas « prête » ensuite.
  useEffect(() => {
    if (nouvelle) useConversation.getState().lue();
  }, [nouvelle]);
  const { blocage, phrases } = useBlocage();
  const champ = useRef<HTMLInputElement>(null);
  const [texte, setTexte] = useState("");
  const envoyer = () => {
    void useConversation.getState().dire(texte);
    setTexte("");
  };
  // Chaque question neuve se lit en tête de sa réponse.
  const questions = fil.filter((m) => m.de === "moi").length;
  return (
    <Cadre retour={retour} titre="Expliquer mon besoin" ecran={`besoin ${questions}`} pied={blocage ? undefined : <Saisie champ={champ} texte={texte} ecrire={setTexte} envoyer={envoyer} attente={attente} placeholder="Une autre question" />}>
      <Reponses fil={fil} autre={() => champ.current?.focus()} voirGuide={voirGuide}>
        {attente && (
          <div className="ad-att" role="status">
            <LettreN pense taille={20} />
            <span>Je cherche, 30 secondes au plus.</span>
          </div>
        )}
        {panne && !blocage && <Panne message={panne.message} reessayer={() => void useConversation.getState().reessayer()} voirGuide={voirGuide} />}
      </Reponses>
      {blocage && phrases && (
        <>
          <Indisponible blocage={blocage} phrases={phrases} vers={versConnexion} />
          <div className="ad-ac">
            <button type="button" className="ad-tx" onClick={sommaire}>
              Ouvrir le guide
            </button>
          </div>
        </>
      )}
    </Cadre>
  );
}
