// Le mode Atelier, rangé par tâches (forme de Designer, lot 2, validée par l'humain) : la barre
// latérale est le sommaire, la page choisie s'ouvre au centre. Au téléphone, le sommaire est
// l'accueil de l'onglet : ce qui attend un geste, puis les entrées.
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { aFaire, aideDe, attendUnClic, AVANCE, dernierAFaire, entreeDuSommaire, etatAgent, garderAFaire, groupesAgents, nomCourt, normPath, PAGES, presentation, SOMMAIRE, type Copie, type Entree } from "../lib/atelier.ts";
import { lirePoste } from "../lib/harnais-poste.ts";
import { entete } from "../lib/sauvegarde.ts";
import { useStore, type PartieAgent } from "../lib/store.ts";
import { Accueil } from "./AtelierAccueil.tsx";
import { Lecteur, PageAgent, resumeConsignes, sessionDe } from "./AtelierAgent.tsx";
import { PageAgents } from "./AtelierAgents.tsx";
import { Picto, type NomPicto } from "./AtelierVisuel.tsx";
import { Automatismes, GestesRepetes, Mesures } from "./AtelierAvance.tsx";
import { copieGithub } from "../lib/github.ts";
import { Bloc, Ligne, Liste, ouvrirPage, Pastille, Retour, Rond, Tete } from "./AtelierBase.tsx";
import { PageEntretien, PageOutils, PageSauvegarde, useEntretien, useNombreOutils } from "./AtelierTaches.tsx";
import { PageConsommation } from "./AtelierConso.tsx";
import { Modeles } from "./Modeles.tsx";
import { DefautsAgents, GitReposSettingsTab } from "./Sheets.tsx";

/** L'heure, à la demi-minute : assez pour « depuis 12 min ». */
function useMaintenant(): number {
  const [t, setT] = useState(() => Date.now());
  useEffect(() => {
    const i = setInterval(() => setT(Date.now()), 30_000);
    return () => clearInterval(i);
  }, []);
  return t;
}

/** Ce qui attend un geste. Lire ne lance rien : ni vérification, ni mesure, ni inventaire. */
export function useAFaire(maintenant: number) {
  const hote = useStore((s) => s.activeHostId);
  const sessions = useStore((s) => s.sessions);
  const sauvegarde = useStore((s) => s.sauvegardeEtat);
  const [copieLue, setCopieLue] = useState<string | null | undefined>(undefined);
  // Une chaîne, pour ne redessiner que si une question change et non à chaque mot d'un fil.
  const lues = useStore((s) => JSON.stringify(Object.values(s.sessions).flatMap((x) => (x.status === "waiting_question" && s.timelines[x.id]?.asks[0]?.questions[0] ? [[x.id, s.timelines[x.id]!.asks[0]!.questions[0]!.question]] : []))));
  useEffect(() => {
    const st = useStore.getState();
    if (!hote) void lirePoste();
    if (!st.harnais) void st.loadHarnais();
    if (!st.monitoring) void st.loadMonitoring();
    // Un échec se compte comme une lecture : la carte de la copie manquera, le reste se montre.
    if (!st.sauvegardeEtat) void st.loadSauvegardeEtat().then(() => setCopieLue(hote));
  }, [hote]);
  const e = useEntretien(maintenant, true);
  const frais = useMemo(() => {
    const copie: Copie = sauvegarde && { jamais: !sauvegarde.envoi, github: copieGithub(sauvegarde) };
    return aFaire({ maintenant, sessions: Object.values(sessions), questions: Object.fromEntries(JSON.parse(lues) as [string, string][]), entretien: e.points, maj: e.maj, copie });
  }, [maintenant, sessions, lues, e, sauvegarde]);
  const lu = useStore((s) => Boolean(s.harnais && s.monitoring)) && (sauvegarde !== null || copieLue === hote);
  useEffect(() => {
    if (lu) garderAFaire(hote, frais);
  }, [lu, hote, frais]);
  // Tant que tout n'est pas lu, le dernier « À faire » connu tient la place ; `null` : jamais lu ici.
  const avant = useMemo(() => dernierAFaire(hote), [hote]);
  return { points: lu ? frais : (avant ?? []), corriger: e.attendent, calme: !e.maj.length, lu, connu: lu || avant !== null };
}

const TITRE_PICTO: Partial<Record<Entree, NomPicto>> = { accueil: "accueil", agents: "agents", outils: "outils", modeles: "modeles", consommation: "consommation", sauvegarde: "sauvegarde", entretien: "entretien", avance: "avance" };

/** Ce que le sommaire montre de vivant, à côté de chaque entrée : ce qui n'est pas lu ne se montre pas. */
export function useIndicateurs(maintenant: number): Partial<Record<Entree, ReactNode>> {
  const { points, corriger } = useAFaire(maintenant);
  const harnais = useStore((s) => s.harnais);
  const sessions = useStore((s) => s.sessions);
  const sauvegarde = useStore((s) => s.sauvegardeEtat);
  const monitoring = useStore((s) => s.monitoring);
  const { jamais } = useEntretien(maintenant);
  const outils = useNombreOutils();
  const travail = groupesAgents(harnais?.agents ?? []).flatMap((g) => g.liste).filter((a) => etatAgent(sessionDe(sessions, a.cwd)).ton === "ok").length;
  const refus = sauvegarde ? entete(sauvegarde, sauvegarde.choix.length).ton === "mauvais" : false;
  const signe = (nom: NomPicto, couleur: string, dit: string) => (
    <span role="img" aria-label={dit} title={dit} className={`flex ${couleur}`}>
      <Picto nom={nom} taille={15} />
    </span>
  );
  return {
    accueil: <Pastille n={points.filter(attendUnClic).length} />,
    agents: harnais && (
      <span title={`${travail} au travail`} className="flex items-center gap-1.5 text-[12.5px] text-muted tabular-nums">
        <Rond ton="ok" />
        {travail}
      </span>
    ),
    outils: outils !== null && <span className="text-[12.5px] text-muted tabular-nums">{outils}</span>,
    sauvegarde: sauvegarde && (refus ? signe("ok", "text-accent-text", "Le dernier envoi a été refusé") : !sauvegarde.envoi ? signe("al", "text-accent-text", "Pas encore de copie") : signe("ok", "text-ok", "Une copie est envoyée")),
    entretien: corriger ? <Pastille n={corriger} /> : monitoring && !monitoring.error && !jamais.length ? signe("ok", "text-ok", "Rien à corriger") : null,
  };
}

/** Le sommaire, dans la barre latérale ; au téléphone, l'accueil entier. */
export function AtelierSommaire() {
  const entree = useStore((s) => s.atelierEntree);
  const maintenant = useMaintenant();
  const indicateurs = useIndicateurs(maintenant);
  const choisie = entreeDuSommaire(entree);
  return (
    <>
      <nav aria-label="Sommaire de l'atelier" className="hidden min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto px-2.5 pt-1 pb-2.5 md:flex">
        {SOMMAIRE.map((x) => {
          const on = choisie === x.id;
          return (
            <button key={x.id} type="button" data-aide={aideDe(x.id)} onClick={() => ouvrirPage(x.id)} aria-current={on ? "page" : undefined} title={x.mot} className={`flex min-h-10 w-full shrink-0 items-center gap-2.5 rounded-[9px] px-2.5 text-left transition-colors ${on ? "bg-sel" : "hover:bg-hover"}`}>
              <Picto nom={TITRE_PICTO[x.id]!} className={on ? "text-ink" : "text-muted"} />
              <span className="min-w-0 flex-1 truncate text-sm font-medium">{PAGES[x.id].titre}</span>
              {indicateurs[x.id]}
            </button>
          );
        })}
      </nav>
      <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-32 md:hidden">
        <div className="atv">
          <Accueil maintenant={maintenant} />
        </div>
      </div>
    </>
  );
}

/** Le retour de la page ouverte, pour la barre du téléphone : la page d'où l'on vient, sinon le sommaire. */
export function RetourAtelier() {
  const entree = useStore((s) => s.atelierEntree);
  const agent = useStore((s) => s.atelierAgent);
  const nom = useStore((s) => (agent ? s.harnais?.agents.find((a) => normPath(a.cwd) === normPath(agent.cwd)) : undefined));
  if (entree === "agent" && agent?.partie) return <Retour vers="agent" nom={nom ? nomCourt(nom) : "Agent"} onClick={() => ouvrirPage("agent", { cwd: agent.cwd, partie: null })} />;
  const parent = PAGES[entree === "abonnements" ? "agents" : entree].parent;
  if (parent && parent !== "accueil") return <Retour vers={parent} />;
  return <Retour vers="accueil" nom="Atelier" onClick={() => useStore.getState().set({ sidebar: true })} />;
}

/** La page de l'entrée choisie, au centre. */
export function AtelierPage() {
  const entree = useStore((s) => s.atelierEntree);
  const partie = useStore((s) => s.atelierAgent?.partie);
  const hote = useStore((s) => s.activeHostId);
  const maintenant = useMaintenant();
  useEffect(() => {
    if (!useStore.getState().harnais) void useStore.getState().loadHarnais();
  }, [hote]);
  return (
    // Une page neuve s'ouvre en haut.
    <div key={`${entree}:${partie ?? ""}`} className="min-h-0 flex-1 overflow-y-auto [scrollbar-gutter:stable]">
      <div className={`atv mx-auto w-full px-4 pt-3 pb-12 md:px-10 md:pt-[26px] ${entree === "agents" || entree === "abonnements" ? "max-w-[1240px]" : "max-w-[1060px]"}`}>
        <Contenu entree={entree} maintenant={maintenant} />
      </div>
    </div>
  );
}

function Contenu({ entree, maintenant }: { entree: Entree; maintenant: number }) {
  const agentVu = useStore((s) => s.atelierAgent);
  switch (entree) {
    case "accueil":
      return <Accueil maintenant={maintenant} />;
    // « Abonnements » a disparu dans « Tes agents » : un ancien lien y mène.
    case "abonnements":
    case "agents":
      return <PageAgents />;
    case "agent":
      return <PageAgent vu={agentVu} />;
    case "regles":
      return <Regles />;
    case "choisir-savoir":
      return <ChoisirAgent entree={entree} partie={null} />;
    case "choisir-outils":
      return <ChoisirAgent entree={entree} partie="outils" />;
    case "outils":
      return <PageOutils />;
    case "sauvegarde":
      return <PageSauvegarde />;
    case "entretien":
      return <PageEntretien maintenant={maintenant} />;
    case "avance":
      return (
        <div>
          <Tete titre={PAGES.avance.titre} phrase={PAGES.avance.phrase} />
          <div className="atv-liste atv-grille mt-5">
            {AVANCE.map((x) => (
              <button key={x} type="button" onClick={() => ouvrirPage(x)} className="atv-rang atv-avc">
                <span className="atv-pic">
                  <Picto nom={AVANCE_PICTO[x]!} />
                </span>
                <b>{PAGES[x].titre}</b>
                <p>{PAGES[x].phrase}</p>
              </button>
            ))}
          </div>
        </div>
      );
    case "automatismes":
      return <Sous entree={entree}><Automatismes /></Sous>;
    case "gestes":
      return <Sous entree={entree}><GestesRepetes /></Sous>;
    case "mesures":
      return <Sous entree={entree}><Mesures /></Sous>;
    case "depots":
      return (
        <Sous entree={entree}>
          <div className="mt-4">
            <GitReposSettingsTab />
          </div>
        </Sous>
      );
    case "roles":
      return (
        <Sous entree={entree}>
          <div className="mt-3">
            <DefautsAgents />
          </div>
        </Sous>
      );
    case "modeles":
      return <Modeles />;
    case "consommation":
      return <PageConsommation />;
  }
}

function Sous({ entree, children }: { entree: Entree; children: ReactNode }) {
  const p = PAGES[entree];
  return (
    <div>
      <Tete titre={p.titre} phrase={p.phrase} retour={<Retour vers={p.parent ?? "accueil"} />} />
      {children}
    </div>
  );
}

const AVANCE_PICTO: Partial<Record<Entree, NomPicto>> = { automatismes: "eclair", gestes: "boucle", depots: "branche", mesures: "mesure" };

function Initiale({ nom }: { nom: string }) {
  return (
    <span aria-hidden className="grid h-[26px] w-[26px] shrink-0 place-items-center rounded-[7px] bg-sel text-xs font-semibold">
      {nom.charAt(0).toUpperCase()}
    </span>
  );
}

/** Avant de changer ce que sait un agent, ou ses outils : lequel ? */
function ChoisirAgent({ entree, partie }: { entree: Entree; partie: PartieAgent | null }) {
  const agents = useStore((s) => s.harnais?.agents);
  const instructions = useStore((s) => s.harnais?.instructions);
  return (
    <Sous entree={entree}>
      {!agents && <p className="py-8 text-sm text-muted">Lecture des agents…</p>}
      {groupesAgents(agents ?? []).map((g) => (
        <Bloc key={g.nom} titre={g.nom}>
          <Liste>
            {g.liste.map((a) => (
              <Ligne key={a.cwd} avant={<Initiale nom={nomCourt(a)} />} titre={nomCourt(a)} phrase={presentation(resumeConsignes(instructions ?? [], a.cwd), a.profileClass)} onOuvrir={() => ouvrirPage("agent", { cwd: a.cwd, partie })} />
            ))}
          </Liste>
        </Bloc>
      ))}
    </Sous>
  );
}

const TITRE_REGLES: Readonly<Record<string, string>> = { global_user: "Pour tout ce poste", global_atelier: "Pour tout l'atelier" };

function Regles() {
  const instructions = useStore((s) => s.harnais?.instructions);
  const documents = useMemo(() => (instructions ?? []).filter((i) => TITRE_REGLES[i.level]).map((i) => ({ path: i.path, titre: TITRE_REGLES[i.level]!, phrase: i.summary })), [instructions]);
  return <Sous entree="regles">{instructions ? <Lecteur documents={documents} vide="Tes agents n'ont pas de règles communes." /> : <p className="py-8 text-sm text-muted">Lecture…</p>}</Sous>;
}

