// Le premier lancement (maquette de Designer) : connecter un compte, deux portes, puis l'arrivée chez le
// nouvel agent. Il ne se montre que tant qu'aucun agent n'existe.
import { useEffect, useState } from "react";
import { useAide, useConversation } from "../../lib/aide.ts";
import { aller, type VueGrande } from "../../lib/aide-pile.ts";
import { PREMIER_MESSAGE } from "../../lib/creation.ts";
import { compteDe } from "../../lib/comptes.ts";
import { useReleveServices, useServices } from "../../lib/services.ts";
import { usePick, useStore } from "../../lib/store.ts";
import type { ProviderId } from "../../../../../packages/protocol/src/index.ts";
import { Connexion } from "../Comptes.tsx";
import { HudWord } from "../Logo.tsx";
import { Marque } from "../Marque.tsx";
import { useBlocage } from "./useBlocage.ts";
import { Besoin, GuideEnGrand } from "./EnGrand.tsx";
import { D, METIERS, Trait } from "./icones.tsx";
import "./aide.css";
import { PrerequisPoste } from "./PrerequisPoste.tsx";
import { AvantDeCommencer } from "./AvantDeCommencer.tsx";
import { ouvrirCto, rejoindreCto } from "../../lib/cto.ts";

/** « Avant de commencer » se lit une fois par appareil ; il se retrouve dans le guide. */
const AVANT = "cockpit.avantDeCommencer";

const SERVICES: { id: ProviderId; nom: string; avec: string }[] = [
  { id: "claude", nom: "Claude", avec: "Avec ton abonnement Claude." },
  { id: "antigravity", nom: "Antigravity", avec: "Avec ton compte Google. Modèles Gemini. Les gardes du harnais, qui arrêtent un geste risqué, n'y valent que si son pont est installé." },
  { id: "opencode", nom: "OpenCode", avec: "Avec ton compte OpenCode. Les gardes du harnais, qui arrêtent un geste risqué, s'y posent à part, depuis la page d'un agent." },
];
const AIDE_INSTALL: Record<ProviderId, string> = { claude: "https://code.claude.com/docs/fr/setup", antigravity: "https://antigravity.google/download", opencode: "https://opencode.ai/docs/" };

function LigneService({ id, nom, avec }: (typeof SERVICES)[number]) {
  const { accountProfiles, profileAccounts, loadProfileAccount, profileAccount, loadUsage } = usePick("accountProfiles", "profileAccounts", "loadProfileAccount", "profileAccount", "loadUsage");
  const { etat } = useServices();
  const compte = compteDe(id, accountProfiles?.active);
  const s = profileAccounts[compte];
  const [occupe, setOccupe] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const cours = s?.login?.status === "waiting";
  const arrive = s?.login?.status === "done" && s.connected !== true;
  // La page validée, le service relit le compte : on le suit jusqu'à ce qu'il se dise connecté.
  useEffect(() => {
    if (!cours && !arrive) return;
    const t = setInterval(() => void loadProfileAccount(compte), 1500);
    return () => {
      clearInterval(t);
      if (useStore.getState().profileAccounts[compte]?.connected === true) void loadUsage(true);
    };
  }, [cours, arrive, compte, loadProfileAccount, loadUsage]);
  const absent = etat(id) === "absent";
  const echec = erreur ?? (s?.login?.status === "failed" && !s.connected ? s.login.message : null);
  const connecte = etat(id) === "pret";
  return (
    <div className="ad-sl" data-service={id}>
      <span className="ad-ma">
        <Marque service={id} />
      </span>
      <div>
        <b>{nom}</b>
        <small className={cours ? "ad-am" : ""}>{cours ? "Valide sur la page de connexion, puis reviens ici." : absent ? "Pas installé sur ce poste." : connecte ? "Connecté." : !s ? "Vérification…" : avec}</small>
      </div>
      {!cours && (
        <span className="g">
          {absent ? (
            <a className="ad-cr" href={AIDE_INSTALL[id]} target="_blank" rel="noopener noreferrer">
              Voir comment l'installer
            </a>
          ) : (
            !connecte && (
              <button
                type="button"
                className="ad-cr"
                data-connecter={id}
                disabled={occupe || arrive}
                aria-label={`Se connecter à ${nom}`}
                onClick={async () => {
                  setOccupe(true);
                  setErreur(await profileAccount(compte, "login"));
                  setOccupe(false);
                }}
              >
                Se connecter
              </button>
            )
          )}
        </span>
      )}
      {cours && s && (
        <div className="ad-cx">
          <Connexion large id={compte} s={s} ajout={false} onAnnule={async () => setErreur(await profileAccount(compte, "cancel"))} />
        </div>
      )}
      {echec && (
        <p role="alert" className="ad-note ad-rate">
          {echec}
        </p>
      )}
    </div>
  );
}

/** Le nombre de sessions déjà là ; `null` : pas compté, et on ne montre aucun chiffre. */
function useSessionsAilleurs(actif: boolean): number | null {
  const { importClaudeApp, listAntigravityImports } = usePick("importClaudeApp", "listAntigravityImports");
  const [n, setN] = useState<number | null>(null);
  useEffect(() => {
    if (!actif) return;
    let la = true;
    void Promise.all([importClaudeApp(true), listAntigravityImports()]).then(([c, a]) => {
      const claude = c.ok && "nouvelles" in c.result ? (c.result.nouvelles ?? 0) : c.ok && "sessions" in c.result && typeof c.result.sessions === "number" ? c.result.sessions : null;
      const agy = a.ok ? a.conversations.filter((x) => !x.imported).length : null;
      if (la) setN(claude === null && agy === null ? null : (claude ?? 0) + (agy ?? 0));
    });
    return () => {
      la = false;
    };
  }, [actif, importClaudeApp, listAntigravityImports]);
  return n;
}

function Portes({ pret, raison, versBesoin, versConnexion, versGuide, importer }: { pret: ProviderId; raison: string | null; versBesoin: () => void; versConnexion: () => void; versGuide: () => void; importer: () => void }) {
  const { blocage, phrases } = useBlocage();
  const [besoin, setBesoin] = useState("");
  const sessions = useSessionsAilleurs(true);
  const envoyer = () => {
    if (!besoin.trim()) return;
    useConversation.getState().neuve();
    void useConversation.getState().dire(besoin);
    versBesoin();
  };
  return (
    <div className="ad-in lar">
      <span className="ad-fait">
        <i />
        {SERVICES.find((s) => s.id === pret)?.nom} est connecté
      </span>
      <h1>Que veux-tu faire en premier ?</h1>
      {raison && (
        <p role="alert" className="ad-note ad-rate">
          Le CTO n'a pas pu être créé : {raison}
        </p>
      )}
      <PrerequisPoste />
      <div className="ad-po">
        <section className="ad-p">
          <h2>Expliquer mon besoin</h2>
          {blocage && phrases ? (
            <>
              <p>{phrases.texte}</p>
              <div className="ad-ac">
                <button type="button" className="ad-cr" onClick={versConnexion}>
                  {phrases.geste}
                </button>
                <button type="button" className="ad-tx" onClick={versGuide}>
                  Ouvrir le guide
                </button>
              </div>
            </>
          ) : (
            <>
              <p>Dis-le avec tes mots. Le guide te propose l'agent qui convient, tu vérifies, tu le crées.</p>
              <form
                className="ad-sa"
                onSubmit={(e) => {
                  e.preventDefault();
                  envoyer();
                }}
              >
                <textarea
                  value={besoin}
                  onChange={(e) => setBesoin(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !e.shiftKey) {
                      e.preventDefault();
                      envoyer();
                    }
                  }}
                  maxLength={8000}
                  aria-label="Ton besoin"
                  placeholder="Je suis fleuriste et je veux suivre mes factures impayées."
                />
                <div className="b">
                  <button className="ad-en" aria-label="Envoyer" disabled={!besoin.trim()}>
                    <Trait d={D.envoi} w={1.6} />
                  </button>
                </div>
              </form>
              <p className="n">Utilise un peu de ton forfait Claude.</p>
            </>
          )}
        </section>
        <section className="ad-p">
          <h2>Créer mon premier agent</h2>
          <p>Tu sais ce qu'il te faut ? Choisis son métier.</p>
          <div className="ad-me">
            {METIERS.map((m) => (
              <button type="button" key={m.id} data-metier={m.id} onClick={() => useAide.setState({ feuille: { forme: "seul", nom: "", profil: m.id, objectif: "", premier_message: PREMIER_MESSAGE } })}>
                <Trait d={m.d} />
                <span>
                  <b>{m.nom}</b>
                  <small>{m.note}</small>
                </span>
              </button>
            ))}
          </div>
        </section>
      </div>
      {sessions !== 0 && (
        <div className="ad-pie">
          {sessions !== null && <span>{sessions > 1 ? `${sessions} sessions existent déjà sur ce poste.` : "Une session existe déjà sur ce poste."}</span>}
          <button type="button" className="ad-tx ad-fort" data-importer onClick={importer}>
            {sessions === null ? "Importer des sessions existantes" : sessions > 1 ? "Les importer" : "L'importer"}
          </button>
        </div>
      )}
    </div>
  );
}

/** « Revoir la page d'accueil », depuis les Réglages : ce qu'il faut, et ce qui est là maintenant. Ne crée rien. */
export function RevoirAccueil() {
  const { providers, logo, set, profileAccounts } = usePick("providers", "logo", "set", "profileAccounts");
  const { etat } = useServices();
  useReleveServices(true);
  const cto = useStore((s) => Object.values(s.sessions).some((x) => x.cto && !x.archived));
  const fermer = () => set({ sheet: "settings_systeme" });
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === "Escape" && useStore.getState().set({ sheet: "settings_systeme" });
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, []);
  const connecte = providers.some((p) => etat(p.id) === "pret");
  const relu = !providers.some((p) => p.available) || Object.keys(profileAccounts).length > 0;
  return (
    <div className="ad ad-page" role="dialog" aria-label="Page d'accueil" data-premier="revue">
      <div className="ad-hb">
        <span className="lg">
          <HudWord logo={logo} height={26} />
        </span>
        <button type="button" className="ad-tx hb-x" data-passer aria-label="Fermer" onClick={fermer}>
          <Trait d="M3.5 3.5l9 9M12.5 3.5l-9 9" size={18} />
        </button>
      </div>
      <AvantDeCommencer continuer={fermer} revue={{ compte: connecte || (relu ? false : null), cto }} />
    </div>
  );
}

export function PremierLancement() {
  const { providers, logo, set, profileAccounts } = usePick("providers", "logo", "set", "profileAccounts");
  const { etat } = useServices();
  useReleveServices(true);
  const [vue, setVue] = useState<"avant" | "auto" | "connexion">(() => (localStorage.getItem(AVANT) ? "auto" : "avant"));
  // Le besoin et le guide se lisent en grand, par-dessus la vue en cours ; la flèche remonte la pile.
  const [pile, setPile] = useState<VueGrande[]>([]);
  const grand = pile.at(-1);
  const voir = (v: VueGrande) => setPile((p) => aller(p, v));
  const voirPage = (id: string) => voir({ v: "page", id });
  const sommaire = () => voir({ v: "sommaire" });
  const reculer = () => {
    if (grand?.v === "besoin") useConversation.getState().neuve();
    setPile((p) => p.slice(0, -1));
  };
  const claudePret = etat("claude") === "pret";
  const pret = claudePret ? "claude" : (providers.map((p) => p.id).find((id) => etat(id) === "pret") ?? null);
  // Un compte est prêt : on arrive chez le CTO. Les deux portes restent pour le poste où HUD n'en crée pas.
  const [sansCto, setSansCto] = useState<{ raison: string | null } | null>(null);
  const versCto = vue === "auto" && !grand && !sansCto ? pret : null;
  useEffect(() => {
    if (!versCto) return;
    let la = true;
    rejoindreCto(versCto).then(
      (id) => {
        if (!la) return;
        if (!id) return setSansCto({ raison: null });
        ouvrirCto(id);
        useAide.getState().finir();
      },
      (e: Error) => la && setSansCto({ raison: e.message }),
    );
    return () => {
      la = false;
    };
  }, [versCto]);
  const continuer = () => {
    localStorage.setItem(AVANT, "vu");
    setVue("auto");
  };
  // Parti connecter Claude depuis les portes : on y revient dès qu'il est là.
  useEffect(() => {
    if (claudePret) setVue((v) => (v === "connexion" ? "auto" : v));
  }, [claudePret]);
  const relu = Object.keys(profileAccounts).length > 0;
  const passer = () => (pret ? useAide.getState().finir() : useAide.getState().passer());
  const importer = () => {
    passer();
    set({ sheet: "import" });
  };
  const connexion = vue === "connexion" || !pret;
  return (
    <div className="ad ad-page" data-premier={vue === "avant" ? "avant" : grand ? (grand.v === "besoin" ? "besoin" : "guide") : connexion ? "connexion" : versCto ? "cto" : "portes"}>
      <div className="ad-hb">
        <span className="lg">
          <HudWord logo={logo} height={26} />
        </span>
        <button type="button" className="ad-tx" data-passer onClick={vue === "avant" ? continuer : passer}>
          Passer
        </button>
      </div>
      {vue === "avant" ? (
        <AvantDeCommencer continuer={continuer} />
      ) : grand?.v === "besoin" ? (
        <Besoin
          retour={reculer}
          versConnexion={() => {
            setPile([]);
            setVue("connexion");
          }}
          voirGuide={voirPage}
          sommaire={sommaire}
        />
      ) : grand ? (
        <GuideEnGrand vue={grand} voir={voirPage} retour={reculer} />
      ) : !pret && !relu && providers.some((p) => p.available) ? (
        <div className="ad-co">
          <p className="ad-in ad-gris" role="status">
            Vérification des comptes…
          </p>
        </div>
      ) : versCto ? (
        <div className="ad-co">
          <p className="ad-in ad-gris" role="status">
            Ton premier agent arrive…
          </p>
        </div>
      ) : (
        <div className="ad-co">
          {connexion ? (
            <div className="ad-in">
              <h1>Bienvenue dans HUD.</h1>
              <p className="ch">Ici, tu parles à des agents : des assistants qui travaillent dans un dossier de ton ordinateur. Pour commencer, connecte le service que tu as déjà. Un seul suffit.</p>
              <div className="ad-sv">
                {SERVICES.map((s) => (
                  <LigneService key={s.id} {...s} />
                ))}
              </div>
              <div className="ad-pie">
                <button type="button" className="ad-tx" data-lire onClick={sommaire}>
                  Lire le guide d'abord
                </button>
                <button type="button" className="ad-tx" data-importer onClick={importer}>
                  Importer des sessions existantes
                </button>
                {pret && (
                  <button type="button" className="ad-tx" onClick={() => setVue("auto")}>
                    Retour
                  </button>
                )}
              </div>
            </div>
          ) : (
            <Portes pret={pret} raison={sansCto?.raison ?? null} versBesoin={() => voir({ v: "besoin" })} versConnexion={() => setVue("connexion")} versGuide={sommaire} importer={importer} />
          )}
        </div>
      )}
    </div>
  );
}
