// La carte d'aide (forme validée) : 400 px sans voile, une seule tête, une hauteur constante, la saisie en bas ;
// feuille en bas au téléphone. Elle ne fait que montrer : la conversation est dans lib/aide-conversation.ts, les
// écrans traversés dans lib/aide-pile.ts.
import { useEffect, useRef, useState } from "react";
import { useClicDehors } from "../../lib/clic-dehors.ts";
import { ecranCourant, useAide, useConversation } from "../../lib/aide.ts";
import { nomEcran, PAGES_PAR_ECRAN } from "../../lib/aide-ecran.ts";
import { chemin } from "../../lib/aide-montrer.ts";
import { MOT_AIDE } from "../../lib/aide-logique.ts";
import { ACCUEIL } from "../../lib/aide-pile.ts";
import { chercher, motsDe } from "../../lib/aide-recherche.ts";
import { titreDemande } from "../../lib/demande.ts";
import { usePick, useStore } from "../../lib/store.ts";
import { Indisponible, Panne, Reponses, Saisie } from "./Conversation.tsx";
import { ECRANS, ELEMENTS, PAGES, titrePage } from "./guide.ts";
import { PageDuGuide, Pages, Sommaire } from "./GuideVue.tsx";
import { D, Trait } from "./icones.tsx";
import { LettreN } from "./LettreN.tsx";
import { usePlaceCarte } from "./usePlaceCarte.ts";
import { useBlocage } from "./useBlocage.ts";
import { useEcranNeuf } from "./useEcranNeuf.ts";
import "./aide.css";

const ACCORD = "M8 2.2l4.8 1.7v3.7c0 3-2 5-4.8 6.2-2.8-1.2-4.8-3.2-4.8-6.2V3.9zM8 5.6v2.8M8 10.8h.01";
const MENTION = "Utilise un peu de ton forfait Claude, sans voir tes fichiers.";

/** Au téléphone, la feuille couvre la demande : cette ligne y ramène. Rien ne s'autorise depuis le guide. */
function LigneDemande({ id, nom }: { id: string; nom: string }) {
  const p = useStore((s) => s.timelines[id]?.pending[0]);
  if (!p) return null;
  return (
    <button
      type="button"
      className="ad-dem"
      data-demande-ouverte
      onClick={() => {
        useAide.getState().fermer();
        const s = useStore.getState();
        s.set({ sheet: null });
        if (s.tab === "atelier" || s.sidebar) s.select(id);
      }}
    >
      <Trait d={ACCORD} size={18} />
      <span>
        {nom} attend ton accord
        <small>{p.plan?.title ?? titreDemande(p)}</small>
      </span>
      <em>Voir</em>
    </button>
  );
}

export function CarteAide() {
  const pile = useAide((a) => a.pile);
  const { courante, precedente, reprendre, reessayer, lue } = useConversation();
  const { sessions, activeId, set } = usePick("sessions", "activeId", "set", "timelines", "sheet", "tab");
  const { blocage, phrases } = useBlocage();
  // Une question commencée survit au clic à côté, pas à la croix ni à Échap.
  const [texte, setTexte] = useState(() => useAide.getState().brouillon);
  const boite = useRef<HTMLDivElement>(null);
  const corps = useRef<HTMLDivElement>(null);
  const titre = useRef<HTMLHeadingElement>(null);
  const champ = useRef<HTMLInputElement>(null);
  const ecran = ecranCourant();
  usePlaceCarte(boite);
  useClicDehors(true, () => [boite.current, ...document.querySelectorAll("[data-bouton-aide]")], () => {
    useAide.getState().fermer();
    useAide.setState({ brouillon: texte });
  });
  const { fil, attente, panne, nouvelle } = courante;
  const { demander, retour } = useAide.getState();
  // Quand le guide ne peut pas répondre, c'est son accueil qui le dit, à la place de la conversation.
  const dessus = pile.at(-1)!;
  const vue = blocage && dessus.v === "reponse" ? ACCUEIL : dessus;
  const questions = ECRANS.find((e) => e.ecran === ecran)?.questions ?? [];
  const cherche = texte.trim();
  const derniere = fil.length ? courante : precedente;
  const posee = derniere?.fil.findLast((m) => m.de === "moi")?.texte;
  const voir = (id: string) => {
    setTexte("");
    useAide.getState().voir({ v: "page", id });
  };
  const poser = (q: string) => {
    setTexte("");
    demander(q);
  };
  const nom = vue.v === "reponse" ? "Réponse" : vue.v === "sommaire" ? "Tout le guide" : vue.v === "page" ? titrePage(vue.id) : null;
  const cle = vue.v === "page" ? `page ${vue.id}` : vue.v;
  useEcranNeuf(`${cle} ${vue.v === "reponse" ? fil.filter((m) => m.de === "moi").length : ""} ${Boolean(cherche)}`, corps, window.innerWidth >= 768 ? champ : titre);
  useEffect(() => {
    if (vue.v === "reponse" && !cherche && nouvelle) lue();
  }, [vue.v, cherche, nouvelle, lue]);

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

  let contenu;
  if (cherche) {
    const trouvees = chercher(PAGES, cherche);
    contenu = (
      <>
        {!blocage && (
          <div className="ad-li">
            <button type="button" data-demander disabled={attente} onClick={() => poser(cherche)}>
              <Trait d={D.envoi} />
              <span className="ad-mu">Demander « {cherche} » au guide</span>
              <Trait d={D.droite} size={14} />
            </button>
          </div>
        )}
        {trouvees.length > 0 ? (
          <>
            <p className="ad-lib">Dans le guide</p>
            <Pages ids={trouvees} voir={voir} />
          </>
        ) : (
          motsDe(cherche).length > 0 && <p className="ad-lib">Rien dans le guide pour ces mots.</p>
        )}
      </>
    );
  } else if (vue.v === "page") contenu = <PageDuGuide id={vue.id} voir={voir} />;
  else if (vue.v === "sommaire") contenu = <Sommaire voir={voir} />;
  else if (vue.v === "reponse") {
    const question = fil.findLast((m) => m.de === "moi")?.texte ?? "";
    contenu = (
      <Reponses fil={fil} montrable autre={() => champ.current?.focus()} voirGuide={voir}>
        {attente && (
          <>
            <div className="ad-att" role="status">
              <LettreN pense taille={20} />
              <span>Je cherche, 30 secondes au plus.</span>
            </div>
            <p className="ad-lib">À lire en attendant</p>
            <Pages ids={chercher(PAGES, question, 3, [...PAGES_PAR_ECRAN[ecran], "15"])} voir={voir} />
          </>
        )}
        {panne && <Panne message={panne.message} reessayer={() => void reessayer()} voirGuide={voir} />}
      </Reponses>
    );
  } else if (blocage && phrases) {
    contenu = (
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
        <p className="ad-lib">À lire</p>
        <Pages ids={PAGES_PAR_ECRAN[ecran]} voir={voir} />
      </>
    );
  } else {
    contenu = (
      <>
        {derniere && posee && (
          <>
            <p className="ad-lib">Ta dernière question</p>
            <div className="ad-li">
              <button
                type="button"
                data-reprendre
                onClick={() => {
                  if (derniere === precedente) reprendre();
                  useAide.getState().voir({ v: "reponse" });
                }}
              >
                <span className="ad-mu">{posee}</span>
                {derniere.nouvelle && !derniere.attente ? (
                  <small className="dr">
                    <i className="pt" />
                    Réponse prête
                  </small>
                ) : (
                  <Trait d={D.droite} size={14} />
                )}
              </button>
            </div>
          </>
        )}
        <p className="ad-lib">{nomEcran(ecran, activeId ? (sessions[activeId]?.title ?? null) : null)}</p>
        <div className="ad-li">
          {questions.map((q) => (
            <button type="button" key={q.q} data-question onClick={() => poser(q.q)}>
              <span>{q.q}</span>
              <Trait d={D.droite} size={14} />
            </button>
          ))}
        </div>
        <p className="ad-lib">À lire</p>
        <Pages ids={PAGES_PAR_ECRAN[ecran]} voir={voir} />
      </>
    );
  }

  return (
    <div ref={boite} className="ad ad-carte" role="dialog" aria-label={MOT_AIDE}>
      <div className={`ad-marque ${nom ? "dedans" : ""}`}>
        {nom ? (
          <button
            type="button"
            className="ad-ic"
            data-retour
            aria-label="Retour"
            onClick={() => {
              // Une recherche en cours est par-dessus l'écran : la flèche l'enlève d'abord.
              if (cherche) setTexte("");
              else retour();
            }}
          >
            <Trait d={D.gauche} />
          </button>
        ) : (
          <LettreN taille={26} pense={attente} gris={Boolean(blocage)} />
        )}
        <h2 ref={titre} tabIndex={-1}>
          {nom ?? MOT_AIDE}
        </h2>
        {vue.v !== "sommaire" && (
          <button
            type="button"
            className="ad-ic"
            data-sommaire
            title="Tout le guide"
            aria-label="Tout le guide"
            onClick={() => {
              setTexte("");
              useAide.getState().voir({ v: "sommaire" });
            }}
          >
            <Trait d={D.livre} />
          </button>
        )}
        <button type="button" className="ad-ic" onClick={() => useAide.getState().fermer()} aria-label="Fermer le guide">
          <Trait d={D.non} />
        </button>
      </div>
      {activeId && sessions[activeId] && <LigneDemande id={activeId} nom={sessions[activeId].title} />}
      <div className="ad-de" ref={corps} aria-live="polite">
        {contenu}
      </div>
      <Saisie
        champ={champ}
        texte={texte}
        ecrire={setTexte}
        envoyer={blocage ? undefined : () => poser(cherche)}
        attente={attente}
        placeholder={blocage ? "Chercher dans le guide" : vue.v === "reponse" ? "Une autre question" : vue.v === "page" ? "Une question sur cette page" : "Écris ta question ou un mot"}
        mention={!blocage && !fil.length && vue.v !== "sommaire" ? MENTION : undefined}
      />
    </div>
  );
}
