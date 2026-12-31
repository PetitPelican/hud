// L'assemblage : barre latérale, conversation, barre de saisie, panneau latéral.
import { PosteDistant } from "./components/PosteDistant.tsx";
import { direPoste } from "./lib/poste.ts";
import { coupureDeMaj, DIT_MAJ, useEnMaj } from "./lib/maj.ts";
import { ChoixPoste, MarquePosteOuvert } from "./components/MarquePoste.tsx";
import { Marque } from "./components/Marque.tsx";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { BoutonBascule } from "./components/Bascule.tsx";
import { GitPanel, Login, Palette, Sidebar } from "./components/Chrome.tsx";
import { PointAttente, useAttenteMasquee } from "./components/Conversations.tsx";
import { ApercuPanneau } from "./components/ApercuPanneau.tsx";
import { Composer, PROVIDER } from "./components/Composer.tsx";
import { FilePanel } from "./components/FilePanel.tsx";
import { PlanPanneau } from "./components/PlanPanneau.tsx";
import { GitOnglet } from "./components/GitOnglet.tsx";
import { FilesPanel } from "./components/FilesPanel.tsx";
import { MoreMenu } from "./components/Menu.tsx";
import { AccueilConnexion } from "./components/Comptes.tsx";
import { AlerteConso } from "./components/AlerteConso.tsx";
import { AvisModele } from "./components/AvisModele.tsx";
import { AgentSheet, AtelierPage, chargerLeReste, FeuilleCreation, PremierLancement, RevoirAccueil, CreateAgentSheet, ImportSheet, RetourAtelier, SettingsSheet, TerminalPanel, UsageSheet, Garde } from "./components/ALaDemande.tsx";
import { reprendreDeparts } from "./lib/reglages-service.ts";
import { UsageGauge } from "./components/Jauge.tsx";
import { BoutonAide, HoteAide } from "./components/aide/BoutonAide.tsx";
import { Visite } from "./components/aide/Visite.tsx";
import { aide } from "./lib/aide-cibles.ts";
import { useAide } from "./lib/aide.ts";
import { aUnAgent, montrerPremierLancement } from "./lib/aide-logique.ts";
import { ouvrirCto, rejoindreCto } from "./lib/cto.ts";
import { AccueilCto } from "./components/aide/Cto.tsx";
import { Rail } from "./components/Rail.tsx";
import { PanneauCasse } from "./components/Panne.tsx";
import { Beside, Thread } from "./components/Thread.tsx";
import { useRelecture } from "./lib/relecture.ts";
import { useEntreeCompte } from "./components/ChoixCompte.tsx";
import { CompteEnTete } from "./components/CompteAgent.tsx";
import { entreeRedemarrer } from "./components/Redemarrer.tsx";
import { announceBackground, fileName, toMarkdown } from "./lib/comfort.ts";
import { railByDefault, useFilCalme, usePick, useStore, type Panel } from "./lib/store.ts";
import { useReleveServices, useServices } from "./lib/services.ts";
import type { HarnaisParcours, ProviderId } from "../../../packages/protocol/src/index.ts";
import { etatParcours } from "./lib/parcours.ts";
import { icone, iconeAccueil } from "./lib/logo.ts";
import { useEntete } from "./lib/entete.ts";
import { suivreFil, useCoupure } from "./lib/retour.ts";

/** Une condition de taille de fenêtre, suivie en direct. */
function useEcran(condition: string): boolean {
  const [vrai, setVrai] = useState(() => window.matchMedia(condition).matches);
  useEffect(() => {
    const m = window.matchMedia(condition);
    const suivre = () => setVrai(m.matches);
    suivre();
    m.addEventListener("change", suivre);
    return () => m.removeEventListener("change", suivre);
  }, [condition]);
  return vrai;
}

export function App() {
  const { rename, archive, pin, step } = usePick("rename", "archive", "pin", "step");
  const [naming, setNaming] = useState<string | null>(null);
  const { utilisables, aucun, etat: etatService } = useServices();
  const { authed, boot, activeId, splitId, sessions, panel, viewing, openFiles, activeFile, centerLayout, sidebar, theme, compact, logo, notice, set, providers, draftProvider, draftChat, toggleRail, connected, sheet, tab, poste, closeAllFiles } = usePick("authed", "boot", "activeId", "splitId", "sessions", "panel", "viewing", "openFiles", "activeFile", "centerLayout", "sidebar", "theme", "compact", "logo", "notice", "set", "providers", "draftProvider", "draftChat", "toggleRail", "connected", "sheet", "tab", "poste", "closeAllFiles");
  const activeHostId = useStore((s) => s.activeHostId);
  const compte = useEntreeCompte(activeId ? sessions[activeId] : null);
  // L'application de bureau le lit : une réponse du poste affiché ne se notifie pas, celle d'un autre si.
  useEffect(() => void (document.documentElement.dataset.poste = activeHostId ?? ""), [activeHostId]);
  // Le mode Atelier : sa page au centre, ni session ni panneau de session.
  const atelier = tab === "atelier" && !poste;
  const causeFil = useStore((s) => s.causeFil);
  const maj = useEnMaj(useStore((s) => s.activeHostId)) && coupureDeMaj(causeFil);
  const nomPoste = useStore((s) => s.remoteHosts.find((h) => h.id === s.activeHostId)?.name ?? "Le poste distant");
  const attente = useAttenteMasquee();
  const [palette, setPalette] = useState(false);
  // Une coupure d'un instant ne se dit pas : le fil se rebranche seul. Au-delà, on le dit.
  // Au retour sur la page, on se rebranche d'abord : la panne ne se dit que si ça ne vient pas.
  const coupure = useCoupure((s) => s.coupure);
  useEffect(() => suivreFil(authed === true && !connected), [connected, authed]);

  useEffect(() => void boot(), [boot]);
  useEffect(() => void (authed && chargerLeReste()), [authed]);
  // Les modèles de départ gardés sur cet appareil passent au service, une fois.
  useEffect(() => void (authed && reprendreDeparts()), [authed]);
  useEffect(() => {
    if (theme === "auto") document.documentElement.removeAttribute("data-theme");
    else document.documentElement.setAttribute("data-theme", theme);
    // Le fond réellement affiché est dit au système : barre d'état du téléphone, boutons de fenêtre de l'application.
    const system = window.matchMedia("(prefers-color-scheme: dark)");
    const tell = () => announceBackground(document, getComputedStyle(document.documentElement).getPropertyValue("--bg"));
    tell();
    system.addEventListener("change", tell);
    return () => system.removeEventListener("change", tell);
  }, [theme]);
  // L'onglet suit le logo choisi : chaque taille reprend l'image dessinée pour elle dans la série de cette version.
  useEffect(() => {
    for (const l of document.querySelectorAll<HTMLLinkElement>('link[rel="icon"][sizes]')) {
      const t = Number.parseInt(l.getAttribute("sizes") ?? "", 10);
      if (t > 0) l.href = icone(t, logo);
    }
    document.querySelector<HTMLLinkElement>('link[rel="apple-touch-icon"]')?.setAttribute("href", iconeAccueil(logo));
  }, [logo]);
  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => set({ notice: null }), 6000);
    return () => clearTimeout(t);
  }, [notice, set]);

  // Les raccourcis de la spec : Ctrl K (palette), Ctrl J (panneau), Ctrl Maj M (fournisseur).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // Alt + flèche : la session d'au-dessus ou d'en dessous dans la barre latérale.
      if (e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey && (e.key === "ArrowUp" || e.key === "ArrowDown")) {
        e.preventDefault();
        return step(e.key === "ArrowDown" ? 1 : -1);
      }
      if (!(e.ctrlKey || e.metaKey)) return;
      const k = e.key.toLowerCase();
      if (k === "k") (e.preventDefault(), setPalette((p) => !p));
      else if (k === ",") (e.preventDefault(), set({ sheet: useStore.getState().sheet === "settings" ? null : "settings" }));
      // Ctrl + accent grave, comme l'app Claude : le terminal de la session.
      else if (e.code === "Backquote") (e.preventDefault(), useStore.getState().toggleTerminal());
      else if (k === "j") (e.preventDefault(), set({ panel: useStore.getState().panel === "diff" ? railByDefault() : "diff" }));
      else if (k === "f" && e.shiftKey) (e.preventDefault(), set({ panel: useStore.getState().panel === "files" ? null : "files" }));
      else if (k === "d" && e.shiftKey) (e.preventDefault(), set({ panel: useStore.getState().panel === "diff" ? null : "diff" }));
      else if (k === "m" && e.shiftKey) {
        e.preventDefault();
        const ok = utilisables.split(" ") as ProviderId[];
        const next = ok[(ok.indexOf(draftProvider) + 1) % ok.length];
        if (next) set({ draftProvider: next });
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [utilisables, draftProvider, set, step]);
  // La session change : un renommage commencé ailleurs ne la suit pas.
  useEffect(() => setNaming(null), [activeId]);

  const session = activeId ? (sessions[activeId] ?? null) : null;
  // Le texte qui s'écrit ne redessine que le fil : l'app ne suit que ce qui change autour.
  const tl = useFilCalme(activeId);
  // Une nouvelle session : on sait qui peut la prendre avant qu'elle ne parte.
  const neuve = Boolean(authed) && !session && !tl.items.length;
  useReleveServices(neuve && !atelier);
  const other = splitId && splitId !== activeId ? (sessions[splitId] ?? null) : null;
  const running = tl.running || session?.status === "running" || session?.status === "waiting_permission";
  // Le panneau des modifications se relit à chaque outil fini et à chaque fin de tour.
  const tick = useMemo(() => tl.items.reduce((n, it) => n + (it.kind === "tools" ? it.tools.filter((t) => t.status === "completed").length : it.kind === "turn_end" ? 1 : 0), 0) + tl.agents.reduce((n, a) => n + a.gestes.filter((t) => t.status === "completed").length, 0), [tl]);
  // Un fichier ouvert vient au milieu, sur la conversation, et la barre de droite ne bouge pas. Placé à côté, il prend la
  // place du Suivi. Sous 1024 px, une seule colonne tient : il la couvre.
  const apercu = Boolean(session && activeFile && openFiles.length) && !atelier;
  const large = useEcran("(width >= 1024px)");
  const auMilieu = apercu && large && centerLayout === "milieu";
  const droit = apercu && !auMilieu && panel === "rail" ? null : panel;
  // Avec un autre panneau en plus, la conversation ne tient à côté qu'à partir de 1400 px.
  const masque = atelier ? "" : auMilieu ? "" : apercu && droit ? "hidden min-[1400px]:flex min-[1400px]:min-w-[20rem]" : apercu ? "hidden lg:flex lg:min-w-[20rem]" : droit ? "hidden lg:flex" : "";
  const etroit = useEcran("(width < 1400px)");
  const { entete, panneauxAuMenu } = useEntete();
  // Étape de parcours en cours pour la session active (bandeau discret sous l'en-tête).
  const [parcours, setParcours] = useState<HarnaisParcours | null>(null);
  const loadHarnaisAgent = useStore((s) => s.loadHarnaisAgent);
  const suivie = session && session.kind !== "chat" ? session.cwd : null;
  useEffect(() => setParcours(null), [suivie]); // celui d'un autre agent ne reste pas affiché le temps de la lecture
  useRelecture(suivie, `${session?.id} ${tick}`, () => loadHarnaisAgent(suivie!), (info) => setParcours(info?.parcours ?? null), 400);

  // La feuille « Vérifier et créer » et la page du premier lancement.
  const feuille = useAide((a) => a.feuille !== null);
  const fait = useAide((a) => a.fait);
  const premier = Boolean(authed) && montrerPremierLancement({ fait, poste: activeHostId, sessions });
  // Un agent existe : la page du premier lancement ne reviendra plus, même s'il disparaît.
  useEffect(() => {
    if (authed && !activeHostId && aUnAgent(sessions)) useAide.getState().finir();
  }, [authed, activeHostId, sessions]);

  // Passé avant d'avoir un compte : le CTO arrive dès qu'un service est prêt, sans prendre la place de ce qui est ouvert.
  const ctoAttendu = useAide((a) => a.ctoAttendu);
  const service = etatService("claude") === "pret" ? "claude" : providers.find((p) => etatService(p.id) === "pret")?.id;
  useEffect(() => {
    if (!authed || !ctoAttendu || activeHostId || !service) return;
    rejoindreCto(service).then(
      (id) => {
        useAide.getState().finir();
        const s = useStore.getState();
        if (id && !s.activeId && s.tab === "code") ouvrirCto(id);
      },
      (e: Error) => set({ notice: `Le CTO n'a pas pu être créé : ${e.message}` }),
    );
  }, [authed, ctoAttendu, activeHostId, service, set]);
  const accueilCto = session?.cto && !session.preview && !running && !tl.pending.length && tl.items.every((it) => it.kind === "harnais") ? session : null;
  // Chaque panneau de droite a sa limite d'erreur : sa panne ne vide pas l'app, et il se ferme ou se quitte par ses onglets.
  const garde = (cle: string, onglet: Exclude<Panel, null | "file"> | null, contenu: ReactNode) => (
    <Garde key={cle} panne={(detail) => <PanneauCasse onglet={onglet} detail={detail} fermer={() => (closeAllFiles(), set({ panel: null }))} />}>
      {contenu}
    </Garde>
  );

  if (authed === null) return <div className="grid h-full place-items-center text-muted">…</div>;
  if (!authed) return <Login />;

  return (
    <div className={`app-root flex h-dvh overflow-hidden ${compact ? "compact" : ""}`}>
      {sidebar && (
        <>
          <div className={`fixed inset-0 z-30 bg-black/30 md:hidden ${poste ? "hidden" : ""}`} onClick={() => set({ sidebar: false })} aria-hidden />
          <div className={`fixed inset-0 z-40 md:static md:inset-auto md:z-auto ${poste ? "max-md:hidden" : ""}`} inert={premier}>
            <Sidebar onSearch={() => setPalette(true)} />
          </div>
        </>
      )}
      <main inert={premier} className={`flex min-w-0 flex-1 flex-col ${masque}`}>
        <header ref={entete} className={`group/tete bar flex shrink-0 items-center gap-2 px-3 max-[400px]:gap-1 max-[400px]:px-1.5 pt-[max(0.5rem,env(safe-area-inset-top))] pb-2 ${atelier && sidebar ? "md:hidden" : ""} ${poste ? "max-md:hidden" : ""}`}>
          {/* Au téléphone, la page d'une entrée de l'atelier ramène à celle d'où l'on vient. */}
          {atelier && (
            <span className="contents md:hidden">
              <RetourAtelier />
            </span>
          )}
          {(!atelier || !sidebar) && (
            <button onClick={() => set({ sidebar: !sidebar })} aria-label={attente ? `Afficher les sessions : ${attente.toLowerCase()}` : "Afficher ou masquer les sessions"} title={attente ?? undefined} aria-expanded={sidebar} className={`relative grid h-9 w-9 shrink-0 place-items-center rounded-lg text-muted hover:bg-surface hover:text-ink max-md:h-11 max-md:w-11 max-md:text-ink ${atelier ? "max-md:hidden" : ""}`}>
              {/* Au téléphone, la liste est l'accueil : on y retourne. */}
              <svg width="22" height="22" viewBox="0 0 18 18" aria-hidden className="md:hidden">
                <path d="M11 3.5 5.5 9l5.5 5.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
              <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden className="max-md:hidden">
                <path d="M3 5h12M3 9h12M3 13h12" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
              </svg>
              {attente && <PointAttente className="absolute top-0.5 right-0.5 max-md:hidden" />}
            </button>
          )}
          {/* L'aide est au pied de la barre de gauche ; en haut au téléphone, et quand la barre est fermée. */}
          {(!session || atelier || poste) && <BoutonAide seul="ordinateur" className={`ml-auto h-11 rounded-full px-2.5 text-ink ${sidebar ? "md:hidden" : ""}`} />}
          {session && !atelier && !poste && (
            <>
              {/* Sous 400 px, sa place va au nom : le service se lit dans son menu, sous la saisie. */}
              <Marque service={session.provider} className="max-[400px]:hidden group-data-[nu]/tete:hidden" />
              {naming === null ? (
                // Au téléphone, le compte passe sous le nom : côte à côte, les deux se coupaient.
                <div className="flex min-w-0 items-center gap-1 max-md:flex-col max-md:items-start max-md:gap-0">
                  <h1 onDoubleClick={() => setNaming(session.title)} title="Double-clic pour renommer" className="max-w-full min-w-0 truncate text-sm font-medium max-md:leading-tight">
                    {session.title}
                  </h1>
                  <CompteEnTete s={session} />
                </div>
              ) : (
                <form
                  className="min-w-0 flex-1"
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (naming.trim() && naming.trim() !== session.title) void rename(session.id, naming);
                    setNaming(null);
                  }}
                >
                  <input autoFocus value={naming} maxLength={120} onChange={(e) => setNaming(e.target.value)} onBlur={() => setNaming(null)} onKeyDown={(e) => e.key === "Escape" && setNaming(null)} aria-label="Nom de la session" className="w-full max-w-md rounded-lg border border-line bg-raised px-2 py-1 text-sm font-medium" />
                </form>
              )}
              <MarquePosteOuvert />
              {session.archived && <span className="shrink-0 rounded-full border border-line px-2 py-0.5 text-xs text-muted">archivée</span>}
              {/* Le « … » à côté du nom, comme dans l'app Claude : les gestes sur la session. */}
              {naming === null && (
                <span className="grid shrink-0" {...aide("menu-session")}>
                <MoreMenu
                  label="Actions sur la session"
                  className="grid h-8 w-8 shrink-0"
                  items={[
                    // En-tête trop étroit pour eux et le nom : les trois panneaux passent ici.
                    ...(panneauxAuMenu && session.kind !== "chat" && !droit
                      ? [
                          { label: "Fichiers", icone: "fichiers" as const, run: () => set({ panel: panel === "files" ? null : "files" }) },
                          { label: "Fichiers modifiés", icone: "modifies" as const, run: () => set({ panel: panel === "diff" ? null : "diff" }) },
                          { label: "Terminal", icone: "terminal" as const, run: () => useStore.getState().toggleTerminal() },
                        ]
                      : []),
                    { label: "Renommer", icone: "renommer", run: () => setNaming(session.title) },
                    ...(session.kind === "chat" ? [] : [{ label: "Réglages de l'agent…", aide: aide("reglages-agent"), icone: "reglages" as const, run: () => set({ sheet: "agent", reglagesAgent: { cwd: session.cwd, partie: null } }) }]),
                    ...compte,
                    ...(session.kind === "chat" ? [] : [entreeRedemarrer(session, session.title)]),
                    { label: tl.queuePaused ? "Reprendre la file d'attente" : "Mettre la file d'attente en pause", icone: tl.queuePaused ? "reprendre" : "pause", run: () => useStore.getState().pauseQueue(!tl.queuePaused) },
                    ...(session.provider === "claude"
                      ? [
                          // Le service ne sait pas si l'accès est ouvert dans cette session : deux gestes, pas un interrupteur qui devinerait.
                          {
                            label: "Accès à distance",
                            icone: "distance" as const,
                            submenu: [
                              { label: "Activer", icone: "distance" as const, run: () => void useStore.getState().send("/remote-control") },
                              { label: "Couper", icone: "couper" as const, run: () => void useStore.getState().send("/remote-control off") },
                            ],
                          },
                        ]
                      : []),
                    { label: session.pinned ? "Désépingler" : "Épingler", icone: "epingler", run: () => void pin(session.id, !session.pinned) },
                    { label: session.archived ? "Ressortir des archives" : "Archiver", icone: session.archived ? "ressortir" : "archiver", run: () => void archive(session.id, !session.archived) },
                    {
                      label: "Exporter la conversation",
                      icone: "exporter",
                      run: () => {
                        const a = document.createElement("a");
                        a.href = URL.createObjectURL(new Blob([toMarkdown(session, useStore.getState().timelines[session.id] ?? tl)], { type: "text/markdown;charset=utf-8" }));
                        a.download = fileName(session.title);
                        a.click();
                        setTimeout(() => URL.revokeObjectURL(a.href), 2000);
                      },
                    },
                  ]}
                />
                </span>
              )}
              <span className="ml-auto flex shrink-0 items-center">
                <BoutonBascule session={session} />
                <BoutonAide seul className={`h-11 w-11 justify-center rounded-full text-ink ${sidebar ? "md:hidden" : "md:h-9 md:w-9 md:rounded-lg md:hover:bg-surface"}`} />
                {/* Au téléphone, la consommation reste à portée dans une session aussi. */}
                <UsageGauge className="md:hidden" />
              </span>
              {/* Barre ouverte, ils répéteraient ses onglets ; au téléphone, ils prendraient la place du nom. */}
              {session.kind !== "chat" && !droit && (
                <span className="hidden items-center md:flex group-data-[menu]/tete:hidden">
                  <button
                    onClick={() => set({ panel: panel === "files" ? null : "files" })}
                    aria-pressed={panel === "files"}
                    {...aide("fichiers")}
                    aria-label="Explorateur de fichiers"
                    title="Fichiers (Ctrl+Maj+F)"
                    className={`grid h-9 w-9 shrink-0 place-items-center rounded-lg hover:bg-surface hover:text-ink ${panel === "files" ? "bg-surface text-accent-text" : "text-muted"}`}
                  >
                    <svg width="17" height="17" viewBox="0 0 18 18" aria-hidden>
                      <path d="M2.5 4.5h4.5l1.6 1.8h6.9v7.7h-13V4.5z" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                  </button>
                  <button
                    onClick={() => set({ panel: panel === "diff" ? null : "diff" })}
                    aria-pressed={panel === "diff"}
                    {...aide("modifications")}
                    aria-label="Fichiers modifiés"
                    title="Fichiers modifiés (Ctrl+Maj+D)"
                    className={`grid h-9 w-9 shrink-0 place-items-center rounded-lg hover:bg-surface hover:text-ink ${panel === "diff" ? "bg-surface text-accent-text" : "text-muted"}`}
                  >
                    <svg width="17" height="17" viewBox="0 0 18 18" aria-hidden>
                      <path d="M5 4v10M2.8 6.8h4.4M10.5 6.8h4.5M10.5 11.2h4.5" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                  </button>
                  <button
                    onClick={() => useStore.getState().toggleTerminal()}
                    aria-pressed={panel === "terminal"}
                    aria-label="Afficher ou masquer le terminal"
                    title="Terminal (Ctrl+², la touche sous Échap)"
                    className={`grid h-9 w-9 shrink-0 place-items-center rounded-lg hover:bg-surface hover:text-ink ${panel === "terminal" ? "bg-surface text-accent-text" : "text-muted"}`}
                  >
                    <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden>
                      <path d="M2.5 3.5h13v11h-13zM5.5 7l2.5 2-2.5 2M9.5 11.5h3" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                  </button>
                </span>
              )}
              <button
                onClick={toggleRail}
                aria-pressed={droit === "rail"}
                {...aide("suivi")}
                aria-label="Afficher ou masquer les détails de la session"
                title="Suivi et détails de la session"
                className={`grid h-9 w-9 shrink-0 place-items-center rounded-lg hover:bg-surface hover:text-ink ${droit === "rail" ? "bg-surface text-accent-text" : "text-muted"}`}
              >
                <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden>
                  <path d="M2.5 3.5h13v11h-13zM11.5 3.5v11" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" />
                </svg>
              </button>
            </>
          )}
        </header>
        {parcours && !poste && session && droit !== "rail" && !atelier && (
          <div className="mx-3 mb-1 flex shrink-0 items-center gap-2.5 rounded-lg border border-line/70 bg-surface/70 px-3 py-1 text-2xs">
            <span className={`shrink-0 font-medium tabular-nums ${etatParcours(parcours).fini ? "text-ok" : "text-accent-text"}`}>{etatParcours(parcours).etiquette}</span>
            <span className="min-w-0 flex-1 truncate text-muted" title={etatParcours(parcours).texte}>
              {etatParcours(parcours).texte}
            </span>
            <div className="hidden h-1 w-16 shrink-0 overflow-hidden rounded-full bg-line sm:block" aria-hidden>
              <div
                className={`h-full rounded-full ${etatParcours(parcours).fini ? "bg-ok" : "bg-accent"}`}
                style={{ width: `${Math.round((parcours.done / Math.max(1, parcours.total)) * 100)}%` }}
              />
            </div>
            <button type="button" onClick={() => useStore.getState().voirParallele(null)} className="-my-1 inline-flex min-h-6 shrink-0 items-center px-1 text-muted hover:text-ink pointer-coarse:min-h-11 pointer-coarse:min-w-11 pointer-coarse:justify-center">
              Détails
            </button>
          </div>
        )}
        {coupure && !poste && (
          <div role="status" className={`mx-3 mb-1 shrink-0 rounded-xl border bg-raised px-4 py-2 text-sm ${maj || coupure === "reprise" ? "border-line" : "border-bad/40"}`}>
            <span className={`mr-2 inline-block h-2 w-2 rounded-full ${maj || coupure === "reprise" ? "bg-accent" : "bg-bad"}`} aria-hidden />
            {maj
              ? `${DIT_MAJ}.`
              : coupure === "reprise"
              ? "Reconnexion…"
              : causeFil === "hors-ligne" || causeFil === "non-publie" || causeFil === "muet"
              ? `${direPoste(causeFil, nomPoste).titre}. ${direPoste(causeFil, nomPoste).texte}`
              : "Le service ne répond plus. L'écran se rebranche dès qu'il revient."}
          </div>
        )}
        {poste ? <PosteDistant /> : atelier ? <AtelierPage /> : (
          <div className="flex min-h-0 flex-1 flex-col">
            <div className="relative flex min-h-0 flex-1 flex-col">
            {/* Couverte, la conversation garde sa place de lecture et ne prend plus le clavier. */}
            <div inert={auMilieu} className="flex min-h-0 flex-1 flex-col">
            {accueilCto ? (
              <AccueilCto key={accueilCto.id} session={accueilCto} harnais={tl.items.find((it) => it.kind === "harnais")} />
            ) : session || tl.items.length ? (
              <Thread sessionId={activeId} />
            ) : aucun ? (
              <AccueilConnexion />
            ) : (
              <div className="grid min-h-0 flex-1 place-items-center px-6">
                <div className="max-w-md text-center">
                  <h2 className="text-3xl font-semibold tracking-tight">Bonjour.</h2>
                  <p className="mt-3 leading-relaxed text-muted">
                    {draftChat
                      ? "Pose ta question. L'agent répond sans toucher à tes projets : il n'exécute rien, et n'écrit que dans le dossier de la conversation — ses pages se retrouvent dans l'onglet Pages."
                      : "Écris ce que tu veux faire. Sous la saisie, choisis qui s'en charge et dans quel dossier."}
                  </p>
                  {/* Une conversation n'a pas de bloc : elle suit le poste affiché. */}
                  {!draftChat && <ChoixPoste className="mt-4 justify-center" />}
                  {!draftChat && (
                    <button
                      type="button"
                      onClick={() => set({ sheet: "import" })}
                      className="mt-5 inline-flex items-center gap-2 rounded-full border border-line bg-surface px-4 py-2 text-sm text-ink hover:bg-hover"
                    >
                      Importer des sessions Claude ou Antigravity
                    </button>
                  )}
                </div>
              </div>
            )}
            </div>
            {auMilieu && session && garde("apercu " + activeFile, null, <ApercuPanneau sessionId={session.id} tick={tick} milieu />)}
            </div>
            {!(neuve && aucun) && <Composer session={session} running={Boolean(running)} pending={tl.pending} asks={tl.asks} agents={tl.agents} commandes={tl.commandes} suggestion={tl.suggestion} queued={tl.queued} queuePaused={tl.queuePaused} liveUsage={tl.usage} />}
          </div>
        )}
      </main>
      {other && !panel && !apercu && !atelier && <Beside key={other.id} session={other} />}
      {apercu && !auMilieu && session && garde("apercu " + activeFile, null, <ApercuPanneau sessionId={session.id} tick={tick} seul={Boolean(droit) && etroit} />)}
      {panel === "files" && session && !atelier && garde("files " + session.id, "files", <FilesPanel sessionId={session.id} tick={tick} />)}
      {panel === "diff" && session && !atelier && garde("diff " + session.id, "diff", <GitPanel sessionId={session.id} tick={tick} />)}
      {panel === "git" && session && session.kind !== "chat" && !atelier && garde("git " + session.id, "git", <GitOnglet session={session} />)}
      {droit === "rail" && session && !atelier && garde("rail " + session.id, "rail", <Rail session={session} tl={tl} tick={tick} />)}
      {panel === "plan" && session && !atelier && garde("plan " + session.id, "plan", <PlanPanneau session={session} />)}
      {panel === "terminal" && session && !atelier && garde("terminal " + session.id, "terminal", <TerminalPanel session={session} />)}
      {panel === "file" && session && !atelier && viewing && garde("file " + session.id + viewing, null, <FilePanel sessionId={session.id} path={viewing} tick={tick} />)}
      {palette && <Palette onClose={() => setPalette(false)} />}
      {sheet === "usage" && <UsageSheet />}
      <AlerteConso />
      <AvisModele />
      {sheet?.startsWith("settings") && <SettingsSheet key={sheet} initialTab={sheet === "settings_remote" ? "remote" : sheet === "settings_comptes" ? "comptes" : sheet === "settings_liste" ? "liste" : sheet === "settings_systeme" ? "system" : undefined} />}
      {sheet === "accueil" && <RevoirAccueil />}
      {sheet === "import" && <ImportSheet />}
      {/* Changer de poste repart d'un formulaire neuf : ses dossiers et ses profils sont ceux de l'autre machine. */}
      {sheet === "create_agent" && <CreateAgentSheet key={activeHostId ?? ""} />}
      {sheet === "agent" && <AgentSheet />}
      {premier && <PremierLancement />}
      <HoteAide />
      <Visite />
      {feuille && <FeuilleCreation />}
      {notice && (
        <div role="status" className="fixed top-3 left-1/2 z-50 max-w-[90vw] -translate-x-1/2 rounded-xl border border-line bg-raised px-4 py-2 text-sm shadow-lg">
          {notice}
        </div>
      )}
    </div>
  );
}
