// Trois entrées de l'Atelier (forme de Designer, lot 2) : Outils, Sauvegarde, Entretien.
import { type FormEvent, useEffect, useMemo, useState } from "react";
import type { ExtrasInfo, HarnaisAgentStatus, HarnaisOverview, HarnaisToolRunRequest, HarnaisToolRunResult, PluginInfo } from "../../../../packages/protocol/src/index.ts";
import { attendUnClic, entretien, groupesAgents, HORS_HUD, misesAJour, nomCourt, outilDit, PAGES, pointsSante, presentation, servicesBranches, suivisMaj, texteUtiliser, trouve } from "../lib/atelier.ts";
import { ecrireTexte, lireTexte } from "../lib/brouillons.ts";
import { skillLabel } from "../lib/harnaisVisuals.ts";
import { useSorteOutils, type Sorte } from "../lib/outils-onglet.ts";
import { lignesSante } from "../lib/sante.ts";
import { lignesSauvegarde } from "../lib/sauvegarde.ts";
import { paquetManque, usePosteLu } from "../lib/harnais-poste.ts";
import { useStore } from "../lib/store.ts";
import { ecrireA, resumeConsignes, useCopie } from "./AtelierAgent.tsx";
import { Bascule, Bloc, DISCRET, Ligne, LignePoint, Liste, PLEIN, Retour, Rond, Tete } from "./AtelierBase.tsx";
import { MonitoringTab } from "./MonitoringTab.tsx";
import "./atelier-agents.css";
import { Picto, Segments, type NomPicto } from "./AtelierVisuel.tsx";
import { NOM } from "./Marque.tsx";
import { SauvegardePanneau } from "./SauvegardePanneau.tsx";
import { Select } from "./Select.tsx";
import { InstallerEntretien, usePosteSansHarnais } from "./aide/CarteInstaller.tsx";

// ── Outils ────────────────────────────────────────────────────────────────────

/** Ces outils ont leur page, ou travaillent seuls : ils ne se demandent pas à un agent. */
const AILLEURS = new Set(["repetitions", "antigravity", "equipe-vue", "outils", "adopte"]);
/** Ceux que HUD lance lui-même, à blanc : ils regardent, sans rien changer. */
const DIAGNOSTICS = new Set(["menage", "curateur"]);

const PICTO_COMPETENCE: Readonly<Record<string, NomPicto>> = { menage: "balai", curateur: "tri", pbi: "rapport", ecart: "compare", parcours: "parcours" };

type Competence = { cle: string; id: string; titre: string; phrase: string; commande: string };

function competencesDe(harnais: HarnaisOverview | null): Competence[] {
  return [
    ...(harnais?.skills ?? []).map((s) => ({ cle: "s:" + s.id, id: s.id, titre: skillLabel(s.id), phrase: s.description, commande: s.command })),
    ...(harnais?.tools ?? [])
      // Un outil qui a sa compétence ne se montre qu'une fois.
      .filter((t) => !AILLEURS.has(t.id) && !harnais?.skills.some((s) => s.id === t.id))
      .map((t) => ({ cle: "t:" + t.id, id: t.id, ...outilDit(t), commande: t.command })),
  ];
}

/** Les services branchés et les extensions du dossier ouvert ; `null` tant qu'ils ne sont pas lus. */
function useExtras() {
  const loadExtras = useStore((s) => s.loadExtras);
  const cwd = useStore((s) => (s.activeId ? s.sessions[s.activeId]?.cwd : null) ?? s.draftCwd);
  const [extras, setExtras] = useState<ExtrasInfo | null>(null);
  useEffect(() => {
    let vivant = true;
    void loadExtras(cwd).then((e) => vivant && setExtras(e));
    return () => {
      vivant = false;
    };
  }, [cwd, loadExtras]);
  return { extras, setExtras, cwd };
}

/** Combien d'outils sur ce poste, pour le sommaire ; `null` tant que tout n'est pas lu. */
export function useNombreOutils(): number | null {
  const harnais = useStore((s) => s.harnais);
  const { extras } = useExtras();
  return harnais && extras ? competencesDe(harnais).length + servicesBranches(extras.connectors).length + extras.plugins.length : null;
}

export function PageOutils() {
  const harnais = useStore((s) => s.harnais);
  const runHarnaisTool = useStore((s) => s.runHarnaisTool);
  const [recherche, setRecherche] = useState("");
  const [pour, setPour] = useState<Competence | null>(null);
  const [rapport, setRapport] = useState(false);
  const [occupe, setOccupe] = useState<string | null>(null);
  const [resultat, setResultat] = useState<{ cle: string; r: HarnaisToolRunResult } | null>(null);
  const { sorte, montrer: setSorte } = useSorteOutils();
  const extras = useExtras();
  const competences = useMemo(() => competencesDe(harnais), [harnais]);
  if (pour) return <ChoisirPour competence={pour} fin={() => setPour(null)} />;
  const vues = competences.filter((c) => trouve(recherche, c.titre, c.phrase, c.commande));
  const regarder = async (c: Competence) => {
    setOccupe(c.cle);
    setResultat({ cle: c.cle, r: await runHarnaisTool({ tool: c.id as "menage" | "curateur", apply: false }) });
    setOccupe(null);
  };
  const services = servicesBranches(extras.extras?.connectors ?? []).filter((x) => trouve(recherche, x.nom, x.phrase));
  const plugins = (extras.extras?.plugins ?? []).filter((p) => trouve(recherche, p.name, p.description ?? ""));
  const onglets: { id: Sorte; nom: string; n: number | null }[] = [
    { id: "competences", nom: "Compétences", n: harnais ? vues.length : null },
    { id: "services", nom: "Services branchés", n: extras.extras ? services.length : null },
    { id: "extensions", nom: "Extensions", n: extras.extras ? plugins.length : null },
  ];
  const opencode = useStore((s) => s.providers.some((p) => p.id === "opencode" && p.available));
  const compte = sorte === "competences" ? vues.length : sorte === "services" ? services.length : plugins.length;
  const lu = sorte === "competences" ? Boolean(harnais) : Boolean(extras.extras);
  return (
    <div>
      <Tete titre={PAGES.outils.titre} phrase={PAGES.outils.phrase} />
      <div className="atv-barre">
        <span className="atv-seg" role="group" aria-label="Sorte d'outil">
          {onglets.map((o) => (
            <button key={o.id} type="button" data-sorte={o.id} aria-pressed={sorte === o.id} onClick={() => setSorte(o.id)}>
              {o.nom}
              {o.n !== null && <i>{o.n}</i>}
            </button>
          ))}
        </span>
        <label className="atv-champ">
          <Picto nom="cherche" />
          <input type="search" value={recherche} onChange={(e) => setRecherche(e.target.value)} placeholder="Chercher un outil" aria-label="Chercher un outil" />
        </label>
      </div>
      {opencode && sorte !== "competences" && <p className="mx-1 mt-3 text-[13px] text-muted">{HORS_HUD[sorte]}</p>}
      {!lu ? (
        <p className="py-8 text-sm text-muted">Lecture des outils…</p>
      ) : !compte ? (
        <p className="py-8 text-sm text-muted">{recherche.trim() ? `Rien ne répond à « ${recherche.trim()} ».` : "Rien de ce genre sur ce poste."}</p>
      ) : sorte === "competences" ? (
        <>
          {rapport && (
            <div className="atv-ca mt-3.5 overflow-hidden">
              <Rapports />
            </div>
          )}
          {resultat && (
            <div className="atv-ca mt-3.5 overflow-hidden">
              <Resultat r={resultat.r} fin={() => setResultat(null)} />
            </div>
          )}
          <div className="atv-liste atv-grille mt-3.5">
            {vues.map((c) => (
              <div key={c.cle} className="atv-rang atv-oc" title={c.commande} data-outil={c.cle}>
                <span className="atv-pic">
                  <Picto nom={PICTO_COMPETENCE[c.id] ?? "bloc"} />
                </span>
                <h3>{c.titre}</h3>
                <p>{c.phrase}</p>
                <span className="bas">
                  {c.cle === "t:pbi" && (
                    <button type="button" aria-expanded={rapport} onClick={() => setRapport((v) => !v)} className={DISCRET}>
                      {rapport ? "Fermer" : "Ouvrir un rapport"}
                    </button>
                  )}
                  {c.cle.startsWith("t:") && DIAGNOSTICS.has(c.id) ? (
                    <button type="button" disabled={Boolean(occupe)} title="Regarde sans rien changer" onClick={() => void regarder(c)} className={DISCRET}>
                      {occupe === c.cle ? "Analyse…" : "Analyser"}
                    </button>
                  ) : (
                    <button type="button" onClick={() => setPour(c)} className={DISCRET}>
                      {c.cle === "t:pbi" ? "Demander à un agent" : "Utiliser"}
                    </button>
                  )}
                </span>
              </div>
            ))}
          </div>
        </>
      ) : sorte === "services" ? (
        <div className="atv-liste atv-grille mt-3.5">
          {services.map((x) => (
            <div key={x.nom} className="atv-rang atv-oc" title={x.technique}>
              <span className="atv-pic">
                <Picto nom="prise" />
              </span>
              <h3>{x.nom}</h3>
              <p>{x.phrase}</p>
            </div>
          ))}
        </div>
      ) : (
        <Extensions plugins={plugins} extras={extras} />
      )}
    </div>
  );
}

/** « Utiliser » demande à qui : le texte s'écrit dans sa saisie, l'humain le complète et l'envoie. */
function ChoisirPour({ competence, fin }: { competence: Competence; fin: () => void }) {
  const agents = useStore((s) => s.harnais?.agents);
  const instructions = useStore((s) => s.harnais?.instructions);
  const choisir = (a: HarnaisAgentStatus) =>
    ecrireA(a, (id) => {
      // Ce qu'il avait commencé d'écrire reste, après la commande.
      ecrireTexte(id, texteUtiliser(competence.commande) + lireTexte(id));
    });
  return (
    <div>
      <Tete titre="Quel agent s'en sert ?" phrase={`${competence.titre}. Le début du message s'écrit dans sa session, tu le complètes et tu l'envoies.`} retour={<Retour vers="outils" onClick={fin} />} />
      <div className="mt-2 md:hidden">
        <Retour vers="outils" onClick={fin} />
      </div>
      {groupesAgents(agents ?? []).map((g) => (
        <Bloc key={g.nom} titre={g.nom}>
          <Liste>
            {g.liste.map((a) => (
              <Ligne key={a.cwd} titre={nomCourt(a)} phrase={presentation(resumeConsignes(instructions ?? [], a.cwd), a.profileClass)} onOuvrir={() => void choisir(a)} />
            ))}
          </Liste>
        </Bloc>
      ))}
    </div>
  );
}

function Resultat({ r, fin }: { r: HarnaisToolRunResult; fin: () => void }) {
  return (
    <div className="border-t border-line px-4 py-3">
      <div className="flex items-center gap-3 text-[13px] text-muted">
        <span className="flex-1">{r.ok ? "Rien n'a été changé." : "L'analyse n'a pas abouti."}</span>
        <button type="button" onClick={fin} className="hover:text-ink">
          Fermer
        </button>
      </div>
      {r.error && (
        <p role="alert" className="mt-1.5 text-[13px] text-bad">
          {r.error}
        </p>
      )}
      {r.output && <pre className="mt-2 max-h-72 overflow-auto rounded-lg bg-surface p-3 font-mono text-xs leading-relaxed whitespace-pre-wrap [overflow-wrap:anywhere]">{r.output}</pre>}
    </div>
  );
}

/** Un rapport de l'éditeur BI, lu en texte : sa carte, sa connexion, où sert une mesure. Lecture seule. */
function Rapports() {
  const agents = useStore((s) => s.harnais?.agents) ?? [];
  const runHarnaisTool = useStore((s) => s.runHarnaisTool);
  const [cwd, setCwd] = useState("");
  const [mot, setMot] = useState("");
  const [occupe, setOccupe] = useState(false);
  const [r, setR] = useState<HarnaisToolRunResult | null>(null);
  const lancer = async (tool: HarnaisToolRunRequest["tool"], query?: string) => {
    setOccupe(true);
    setR(await runHarnaisTool({ tool, cwd: cwd || undefined, query, apply: false }));
    setOccupe(false);
  };
  const chercher = (e: FormEvent) => {
    e.preventDefault();
    if (mot.trim()) void lancer("pbi_cherche", mot.trim());
  };
  return (
    <div className="border-t border-line">
      <div className="flex flex-wrap items-center gap-2 px-4 py-3">
        <Select aria-label="Dossier du rapport" value={cwd} onChange={setCwd} className="min-w-[11rem]" options={[{ value: "", label: "Tout l'atelier" }, ...agents.map((a) => ({ value: a.cwd, label: a.name }))]} />
        <button type="button" disabled={occupe} onClick={() => void lancer("pbi_carte")} className={DISCRET}>
          Voir ce qu'il contient
        </button>
        <button type="button" disabled={occupe} onClick={() => void lancer("pbi_connexion")} className={DISCRET}>
          Voir sa connexion
        </button>
        <form onSubmit={chercher} className="flex min-w-[15rem] flex-1 gap-2">
          <input value={mot} onChange={(e) => setMot(e.target.value)} placeholder="Où sert ce chiffre ?" aria-label="Une mesure ou une colonne à chercher" className="min-w-0 flex-1 rounded-lg border border-line bg-surface px-3 py-1.5 text-[13px] placeholder:text-muted focus:border-muted/50 focus:outline-none max-md:text-base" />
          <button type="submit" disabled={!mot.trim() || occupe} className={DISCRET}>
            Chercher
          </button>
        </form>
      </div>
      {occupe ? <p className="px-4 pb-3 text-[13px] text-muted">Lecture…</p> : r && <Resultat r={r} fin={() => setR(null)} />}
    </div>
  );
}

/** Les extensions s'allument et s'éteignent ; les services branchés n'ont ni interrupteur ni état : HUD ne les mesure pas. */
function Extensions({ plugins, extras }: { plugins: PluginInfo[]; extras: ReturnType<typeof useExtras> }) {
  const togglePlugin = useStore((s) => s.togglePlugin);
  const [occupe, setOccupe] = useState<string | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const basculer = async (p: PluginInfo) => {
    setOccupe(p.provider + p.id);
    const r = await togglePlugin(p.provider, p.id, !p.enabled, extras.cwd);
    setErreur(r.ok ? null : r.error);
    if (r.ok) extras.setExtras(r.extras);
    setOccupe(null);
  };
  return (
    <>
      {erreur && (
        <p role="alert" className="mx-1 mt-3 text-[13px] text-bad">
          {erreur}
        </p>
      )}
      <div className="atv-liste atv-grille mt-3.5">
        {plugins.map((p) => (
          <div key={p.provider + p.id} className="atv-rang atv-oc" title={`${p.id}${p.version ? ` ${p.version}` : ""}`}>
            <span className="atv-pic">
              <Picto nom="bloc" />
            </span>
            <h3>{p.name}</h3>
            <p>{p.description ?? `Pour ${NOM[p.provider]}.`}</p>
            <span className="bas">
              <Bascule nom={p.name} on={p.enabled} disabled={occupe !== null} onChange={() => void basculer(p)} />
              {p.enabled ? "Allumée" : "Éteinte"}
            </span>
          </div>
        ))}
      </div>
    </>
  );
}

// ── Sauvegarde ────────────────────────────────────────────────────────────────

export function PageSauvegarde() {
  const { inventaire, etat, erreur, garder, basculer } = useCopie(true);
  const relit = useStore((s) => s.sauvegardeRelit);
  const suivreEnvoi = useStore((s) => s.suivreEnvoi);
  const ouverte = etat?.fenetre === "ouverte";
  useEffect(() => {
    if (ouverte) void suivreEnvoi();
  }, [ouverte, suivreEnvoi]);
  const inv = inventaire?.inventaire ?? null;
  // Le bouton n'apparaît que si une version plus récente attend.
  const maj = useEntretien(0, true).maj.find((p) => p.geste?.fait.quoi === "maj")?.geste ?? null;
  const lignes = useMemo(() => (inv ? lignesSauvegarde(inv) : []), [inv]);
  return (
    <div>
      <Tete titre={PAGES.sauvegarde.titre} phrase={PAGES.sauvegarde.phrase} />
      <SauvegardePanneau etat={etat} lignes={lignes} lu={inv !== null} lecture={!inventaire ? "Première lecture des agents, une vingtaine de secondes…" : relit ? "Relecture…" : null} onBascule={(cle) => void basculer(cle)} onGarde={(choix) => void garder(choix)} />
      {!erreur && inventaire?.etat === "ancien" ? (
        <div className="mt-3">
          <Liste>
            <LignePoint p={{ cle: "ancien", ton: "accent", titre: "Les outils partagés de ce poste sont trop anciens", phrase: "Mets-les à jour pour voir ce qui part.", geste: maj }} />
          </Liste>
        </div>
      ) : (erreur ?? inventaire?.error) && (
        <p role="alert" className="mx-1 mt-3 text-sm text-bad">
          {erreur ?? inventaire?.error}
        </p>
      )}
      <p className="sv-j" title={inv?.jamais.join("\n")}>
        Ne partent jamais : les mots de passe, les conversations, le code.
      </p>
    </div>
  );
}

// ── Entretien ─────────────────────────────────────────────────────────────────

/** Ce que l'entretien, l'accueil et les pastilles partagent. Lire ne lance aucune vérification. */
export function useEntretien(maintenant: number, groupe = false) {
  const monitoring = useStore((s) => s.monitoring);
  const sante = useStore((s) => s.sante);
  const harnais = useStore((s) => s.harnais);
  const sessions = useStore((s) => s.sessions);
  const suivi = useStore((s) => s.suiviMaj);
  const distant = useStore((s) => Boolean(s.activeHostId));
  const sansHarnais = usePosteLu((p) => paquetManque(p.lu)) && !distant;
  return useMemo(() => {
    const maj = misesAJour(harnais, sessions, suivi, groupe);
    const e = entretien(monitoring, maintenant, suivisMaj(harnais, sessions, suivi));
    const points = [...e.points, ...pointsSante(sante?.mesure ? lignesSante(sante.mesure) : [])];
    // Le compteur compte ce qui attend un clic, sur la page comme sur l'accueil.
    return { ...e, points, maj, attendent: sansHarnais ? 1 : points.length + misesAJour(harnais, sessions, suivi).filter(attendUnClic).length };
  }, [sansHarnais, monitoring, sante, harnais, sessions, suivi, groupe, maintenant]);
}

/** À l'ouverture : les versions relues, elles changent aussi hors de HUD ; en partant, « à jour » a été lu. */
export function useVersionsFraiches(): void {
  const hote = useStore((s) => s.activeHostId);
  useEffect(() => {
    void useStore.getState().loadHarnais();
    return () => useStore.getState().oublierMajFaites();
  }, [hote]);
}

/** Chaque vérification, ses écarts et leur envoi : replié, le résumé au-dessus suffit le plus souvent. */
function DetailVerifications() {
  const monitoring = useStore((s) => s.monitoring);
  const relire = useStore((s) => s.loadMonitoring);
  const [ouvert, setOuvert] = useState(false);
  const [maintenant, setMaintenant] = useState(() => Date.now());
  useEffect(() => {
    if (!ouvert) return;
    const t = setInterval(() => setMaintenant(Date.now()), 1000);
    return () => clearInterval(t);
  }, [ouvert]);
  return (
    <section className="atv-bl">
      <button type="button" className="dz-t" aria-expanded={ouvert} onClick={() => (setMaintenant(Date.now()), setOuvert(!ouvert))}>
        <Picto nom="car" taille={13} className={ouvert ? "rotate-90" : ""} />
        Détail des vérifications
      </button>
      {ouvert && <MonitoringTab rep={monitoring} recharger={async () => void (await relire())} maintenant={maintenant} />}
    </section>
  );
}

/** Un segment par vérification, de la couleur de son résultat ; le compte au centre. */
function Cadran({ e, verification, onTout }: { e: ReturnType<typeof useEntretien>; verification: { fait: number; total: number } | null; onTout: () => void }) {
  const tons = [...e.bons.map(() => "var(--ok)"), ...e.points.map((p) => (p.ton === "bad" ? "var(--bad)" : "var(--accent)")), ...e.demandes.map(() => "var(--accent)"), ...e.jamais.map(() => "var(--piste)")];
  const bons = e.bons.length;
  const rouges = e.points.filter((p) => p.ton === "bad").length;
  const ambre = e.points.length - rouges + e.demandes.length;
  const tout = tons.length > 0 && bons === tons.length;
  const aFaire = rouges + ambre;
  const titre = !tons.length ? "Rien n'a encore été vérifié" : tout ? "Tout va bien" : rouges ? `${rouges} point${rouges > 1 ? "s" : ""} à corriger` : ambre ? `${ambre} point${ambre > 1 ? "s" : ""} à revoir` : "Vérifications à lancer";
  return (
    <div className="atv-ca atv-cad">
      <div className="r">
        <svg viewBox="0 0 100 100" role="img" aria-label={`${bons} bonnes sur ${tons.length}`}>
          {tons.length > 0 ? <Segments n={tons.length} rayon={45} epais={7} trait={(k) => ({ stroke: tons[k]! })} /> : <Segments n={1} rayon={45} epais={7} trait={() => ({ stroke: "var(--piste)" })} />}
        </svg>
        <div>
          {aFaire > 0 ? <Picto nom="al" taille={26} className={rouges ? "text-bad" : "text-accent-text"} /> : <Picto nom={tout ? "ok" : "tir"} taille={26} className={tout ? "text-ok" : "text-muted"} />}
        </div>
      </div>
      <div className="atv-cad-dit">
        <h2>{titre}</h2>
        <p className="text-[13px] text-muted">{e.dernier ? `Dernier passage ${e.dernier}.` : "Aucun passage pour l'instant."}</p>
        <div className="leg3">
          <span>
            <Picto nom="ok" className="text-ok" />
            {bons} {bons > 1 ? "bonnes" : "bonne"} sur {tons.length}
          </span>
          {rouges > 0 && (
            <span>
              <Picto nom="al" className="text-bad" />
              {rouges} à corriger
            </span>
          )}
          {ambre > 0 && (
            <span>
              <Picto nom="heure" className="text-accent-text" />
              {ambre} à revoir
            </span>
          )}
          {e.jamais.length > 0 && (
            <span>
              <Picto nom="tir" />
              {e.jamais.length} jamais {e.jamais.length > 1 ? "vérifiées" : "vérifiée"}
            </span>
          )}
        </div>
        <div className="atv-cad-geste">
          <button type="button" disabled={Boolean(verification)} onClick={onTout} className={PLEIN + " max-md:min-h-11"}>
            {verification ? `Vérification ${Math.min(verification.fait + 1, verification.total)} sur ${verification.total}…` : "Tout vérifier"}
          </button>
        </div>
      </div>
    </div>
  );
}

export function PageEntretien({ maintenant }: { maintenant: number }) {
  useVersionsFraiches();
  const sansHarnais = usePosteSansHarnais();
  const monitoring = useStore((s) => s.monitoring);
  const sante = useStore((s) => s.sante);
  const verification = useStore((s) => s.verification);
  const verifier = useStore((s) => s.verifier);
  const e = useEntretien(maintenant);
  const livrees = monitoring?.liste.filter((v) => v.livree).map((v) => v.nom) ?? [];
  const panne = monitoring?.error ?? (sante && !sante.mesure ? sante.error : null);
  if (sansHarnais)
    return (
      <div>
        <Tete titre={PAGES.entretien.titre} phrase={PAGES.entretien.phrase} />
        <InstallerEntretien poste={sansHarnais} />
      </div>
    );
  return (
    <div>
      <Tete titre={PAGES.entretien.titre} phrase={PAGES.entretien.phrase} />
      {monitoring && (
        <Cadran e={e} verification={verification} onTout={() => void verifier(livrees, true)} />
      )}
      {panne && (
        <p role="alert" className="mt-4 text-sm text-bad">
          {panne}
        </p>
      )}
      {!monitoring && <p className="py-8 text-sm text-muted">Lecture des derniers résultats…</p>}
      {e.maj.length > 0 && (
        <Bloc titre="Mises à jour">
          <Liste>
            {e.maj.map((p) => (
              <LignePoint key={p.cle} p={p} />
            ))}
          </Liste>
        </Bloc>
      )}
      {e.points.length > 0 && (
        <Bloc titre="À corriger" n={e.points.length}>
          <Liste>
            {e.points.map((p) => (
              <LignePoint key={p.cle} p={p} />
            ))}
          </Liste>
        </Bloc>
      )}
      {e.demandes.length > 0 && (
        <Bloc titre="Déjà demandé" n={e.demandes.length}>
          <Liste>
            {e.demandes.map((p) => (
              <LignePoint key={p.cle} p={p} />
            ))}
          </Liste>
        </Bloc>
      )}
      {e.jamais.length > 0 && (
        <Bloc titre="Jamais vérifié" n={e.jamais.length}>
          <Liste>
            {e.jamais.map((v) => (
              <LignePoint key={v.nom} p={{ cle: v.nom, ton: "muted", titre: v.libelle, phrase: "Une vérification prend quelques secondes.", technique: `harnais verifie ${v.nom}`, geste: { texte: "Vérifier", fait: { quoi: "verifier", noms: [v.nom] } } }} />
            ))}
          </Liste>
        </Bloc>
      )}
      {e.bons.length > 0 && (
        <Bloc titre="Tout va bien">
          <div className="atv-bons">
            {e.bons.map((v) => (
              <span key={v.nom} title={`${v.quand ? `Vérifié ${v.quand}. ` : ""}harnais verifie ${v.nom}`}>
                <Picto nom="ok" />
                {v.libelle}
              </span>
            ))}
          </div>
        </Bloc>
      )}
      {monitoring && <DetailVerifications />}
    </div>
  );
}
