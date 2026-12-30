// En grand, au premier lancement : la conversation « Expliquer mon besoin » et le guide page par page.
import { useEffect, useRef, type ReactNode } from "react";
import { useConversation } from "../../lib/aide.ts";
import { Fil, Indisponible, Saisie } from "./Conversation.tsx";
import { useBlocage } from "./useBlocage.ts";
import { PageDuGuide, Sommaire } from "./GuideVue.tsx";
import { D, Trait } from "./icones.tsx";

function Cadre({ retour, mot, defile, children, pied }: { retour: () => void; mot: string; defile: unknown; children: ReactNode; pied?: ReactNode }) {
  const corps = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // Une page se lit du haut ; une conversation se suit par le bas.
    if (corps.current) corps.current.scrollTop = pied ? corps.current.scrollHeight : 0;
  }, [defile]);
  return (
    <div className="ad-gr">
      <div className="ad-ti">
        <button type="button" className="ad-ret r" onClick={retour}>
          <Trait d={D.gauche} />
          {mot}
        </button>
      </div>
      <div className="ad-de" ref={corps} aria-live="polite">
        {children}
      </div>
      {pied}
    </div>
  );
}

export function GuideEnGrand({ page, voir, retour, mot = "Retour" }: { page: string | null; voir: (page: string | null) => void; retour: () => void; mot?: string }) {
  return (
    <Cadre retour={page ? () => voir(null) : retour} mot={page ? "Le guide" : mot} defile={page}>
      {page ? <PageDuGuide id={page} voir={voir} /> : <Sommaire voir={voir} />}
    </Cadre>
  );
}

export function Besoin({ retour, versConnexion, voirGuide }: { retour: () => void; versConnexion: () => void; voirGuide: (page: string | null) => void }) {
  const { fil, attente, panne } = useConversation((a) => a.courante);
  const { blocage, phrases } = useBlocage();
  const champ = useRef<HTMLInputElement>(null);
  return (
    <Cadre retour={retour} mot="Retour" defile={`${fil.length} ${attente} ${panne?.message}`} pied={blocage ? undefined : <Saisie champ={champ} />}>
      <Fil fil={fil} attente={attente} autre={() => champ.current?.focus()} voirGuide={voirGuide} />
      {blocage && phrases ? (
        <>
          <Indisponible blocage={blocage} phrases={phrases} vers={versConnexion} />
          <div className="ad-ac">
            <button type="button" className="ad-tx" onClick={() => voirGuide(null)}>
              Ouvrir le guide
            </button>
          </div>
        </>
      ) : (
        panne && (
          <div className="ad-av" role="alert">
            <p>{panne.message}</p>
          </div>
        )
      )}
    </Cadre>
  );
}
