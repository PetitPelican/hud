// La carte d'aide (forme validée) : 400 px sans voile, la réponse, la saisie en bas ; feuille en bas au
// téléphone. Elle ne fait que montrer : la conversation est dans lib/aide-conversation.ts.
import { useEffect, useRef, useState } from "react";
import { ecranCourant, useAide, useConversation } from "../../lib/aide.ts";
import { nomEcran, PAGES_PAR_ECRAN } from "../../lib/aide-ecran.ts";
import { chemin } from "../../lib/aide-montrer.ts";
import { chercher } from "../../lib/aide-recherche.ts";
import { usePick } from "../../lib/store.ts";
import { Fil, Indisponible, Saisie } from "./Conversation.tsx";
import { ECRANS, ELEMENTS, PAGES, titrePage } from "./guide.ts";
import { PageDuGuide, Sommaire } from "./GuideVue.tsx";
import { D, Trait } from "./icones.tsx";
import { LettreN } from "./LettreN.tsx";
import { useAuDessus } from "./useAuDessus.ts";
import { useBlocage } from "./useBlocage.ts";
import "./aide.css";

function Pages({ ids, voir }: { ids: string[]; voir: (id: string) => void }) {
  return (
    <div className="ad-li">
      {ids.map((id) => (
        <button type="button" key={id} data-guide={id} onClick={() => voir(id)}>
          <Trait d={D.livre} />
          <span>{titrePage(id)}</span>
          <Trait d={D.droite} size={14} />
        </button>
      ))}
    </div>
  );
}

export function CarteAide() {
  const page = useAide((a) => a.page);
  const { courante, precedente, reprendre, dire } = useConversation();
  const { sessions, activeId, set } = usePick("sessions", "activeId", "set", "timelines", "sheet", "tab");
  const { blocage, phrases } = useBlocage();
  const [recherche, setRecherche] = useState("");
  const boite = useRef<HTMLDivElement>(null);
  const champ = useRef<HTMLInputElement>(null);
  const ecran = ecranCourant();
  useAuDessus(boite, ecran === "demande");
  const { fil, attente, panne } = courante;
  const voir = (id: string | null) => useAide.setState({ page: id });
  const derniere = fil.map((m) => m.de).lastIndexOf("moi");
  const echange = derniere < 0 ? [] : fil.slice(derniere);
  const questions = ECRANS.find((e) => e.ecran === ecran)?.questions ?? [];

  useEffect(() => {
    if (window.innerWidth >= 768) champ.current?.focus();
    // En capture : quand l'aide a la main, Échap la ferme sans interrompre l'agent derrière.
    const touche = (e: KeyboardEvent) => {
      const actif = document.activeElement;
      const ici = actif === document.body || boite.current?.contains(actif) || actif?.hasAttribute("data-bouton-aide");
      if (e.key !== "Escape" || !ici || useAide.getState().feuille) return;
      e.stopPropagation();
      useAide.getState().fermer();
      // Le bouton existe en version large et étroite : le foyer revient à celle qui est affichée.
      [...document.querySelectorAll<HTMLElement>("[data-bouton-aide]")].find((b) => b.getClientRects().length)?.focus();
    };
    window.addEventListener("keydown", touche, true);
    return () => window.removeEventListener("keydown", touche, true);
  }, []);

  const montrer = (id: string) => {
    const etapes = chemin(ELEMENTS, id);
    if (etapes) useAide.getState().montrer(etapes);
  };

  let corps;
  if (page !== null) corps = page ? <PageDuGuide id={page} voir={voir} /> : <Sommaire voir={voir} />;
  else if (blocage && phrases) {
    const trouvees = recherche ? chercher(PAGES, recherche) : [...PAGES_PAR_ECRAN[ecran]];
    corps = (
      <>
        <Indisponible
          blocage={blocage}
          phrases={phrases}
          vers={() => {
            useAide.getState().fermer();
            set({ sheet: "settings_comptes" });
          }}
        />
        <div className="ad-li">
          {questions.filter((q) => q.montre).map((q) => (
            <button type="button" key={q.q} data-question={q.montre} onClick={() => montrer(q.montre!)}>
              <span>{q.q}</span>
              <Trait d={D.droite} size={14} />
            </button>
          ))}
        </div>
        <p className="ad-lib">{recherche ? (trouvees.length ? "Dans le guide" : "Rien dans le guide pour ces mots.") : "Guide"}</p>
        <Pages ids={trouvees} voir={voir} />
      </>
    );
  } else if (attente) {
    const question = echange[0]?.texte ?? "";
    corps = (
      <>
        <p className="ad-q">{question}</p>
        <div className="ad-att" role="status">
          <LettreN pense taille={20} />
          <span>Je cherche. Une réponse peut prendre jusqu'à 30 secondes.</span>
        </div>
        <p className="ad-lib">À lire en attendant</p>
        <Pages ids={chercher(PAGES, question, 3, [...PAGES_PAR_ECRAN[ecran], "15"])} voir={voir} />
      </>
    );
  } else if (echange.length) {
    corps = (
      <>
        <Fil fil={echange} attente={false} montrable autre={() => champ.current?.focus()} voirGuide={voir} />
        {panne && (
          <div className="ad-av" role="alert">
            <p>{panne.message}</p>
          </div>
        )}
      </>
    );
  } else {
    corps = (
      <>
        <p className="ad-lib">{nomEcran(ecran, activeId ? (sessions[activeId]?.title ?? null) : null)}</p>
        <div className="ad-li">
          {precedente && (
            <button type="button" data-reprendre onClick={reprendre}>
              <Trait d={D.reprise} />
              <span className="ad-mu">Reprendre : {precedente.fil.find((m) => m.de === "moi")?.texte}</span>
            </button>
          )}
          {questions.map((q) => (
            <button type="button" key={q.q} data-question onClick={() => void dire(q.q)}>
              <span>{q.q}</span>
              <Trait d={D.droite} size={14} />
            </button>
          ))}
        </div>
        <p className="ad-lib">Guide</p>
        <Pages ids={[...PAGES_PAR_ECRAN[ecran]]} voir={voir} />
        <button type="button" className="ad-tx" data-sommaire onClick={() => voir("")}>
          Tout le guide
        </button>
      </>
    );
  }

  return (
    <div ref={boite} className="ad ad-carte" role="dialog" aria-label="Aide HUD">
      <div className="ad-marque">
        <LettreN taille={26} pense={attente} gris={Boolean(blocage)} />
        <b>Aide HUD</b>
        {page !== null && (
          <button type="button" className="ad-ret" onClick={() => voir(page ? "" : null)}>
            <Trait d={D.gauche} />
            {page ? "Le guide" : "Retour"}
          </button>
        )}
        <button type="button" className="ad-ic" onClick={() => useAide.getState().fermer()} aria-label="Fermer l'aide">
          <Trait d={D.non} />
        </button>
      </div>
      <div className="ad-de" aria-live="polite">
        {corps}
      </div>
      {blocage ? (
        <div className="ad-bas">
          <form onSubmit={(e) => e.preventDefault()}>
            <input ref={champ} value={recherche} onChange={(e) => (setRecherche(e.target.value), voir(null))} placeholder="Chercher dans le guide" aria-label="Chercher dans le guide" maxLength={200} />
          </form>
        </div>
      ) : (
        <Saisie champ={champ} mention="L'aide utilise un peu de ton forfait Claude. Elle ne voit pas tes fichiers." />
      )}
    </div>
  );
}
