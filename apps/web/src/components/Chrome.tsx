// Ce qui entoure la conversation : barre latérale, panneau des modifications,
// palette de commandes, écran de connexion.
import { Component, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode, Fragment } from "react";
import { PROVIDER } from "./Composer.tsx";
import { Marque, NOM } from "./Marque.tsx";
import { HudWord } from "./Logo.tsx";
import { MoreMenu } from "./Menu.tsx";
import { D, Trait } from "./Pictos.tsx";
import { when } from "../lib/comfort.ts";
import { rowLabel, signeAgent, SIDE_DEFAULT, SIDE_MAX, SIDE_MIN, sideWidth, sousNom, type TreeMeta } from "../lib/groups.ts";
import { attendHumain, avancer, DOUBLE_CLIC_MS, etatsTenus, finTenue, MOTS, ordreSuivi, type Etat, type Suivi } from "../lib/a-suivre.ts";
import { groupPages } from "../lib/pages.ts";
import { RangementMenu } from "./Rangement.tsx";
import { useEntreeCompte } from "./ChoixCompte.tsx";
import { MarqueCompte, useBloque } from "./CompteAgent.tsx";
import { LignePostes } from "./LignePostes.tsx";
import { entreeRedemarrer } from "./Redemarrer.tsx";
import { AtelierSommaire } from "./ALaDemande.tsx";
import { railByDefault, usePick, useStore, type Tab } from "../lib/store.ts";
import { DIT_MAJ, useEnMaj } from "../lib/maj.ts";
import { useCoupure } from "../lib/retour.ts";
import { ONGLETS_TRAVAIL } from "../lib/conversations.ts";
import { EnTeteConversations, LigneConversations } from "./Conversations.tsx";
import { pointPoste } from "../lib/poste.ts";
import { useReseau } from "../lib/reseauPrive.ts";
import { useServices } from "../lib/services.ts";
import { useRelecture } from "../lib/relecture.ts";
import { arretQuota, sousAgentsSeuls } from "../lib/etat.ts";
import { ActivityGlyph } from "./ActivityGlyph.tsx";
import { PetitEcran } from "./aide/Cto.tsx";
import { BlocsPostes, ListePoste } from "./ListePoste.tsx";
import { Marque as MarqueDePoste } from "./MarquePoste.tsx";
import { ouvrir, usePalettePostes, useVueTous, type Gestes } from "../lib/postes-magasin.ts";
import { ligneCto } from "../lib/cto.ts";
import { useGesteCalme } from "../lib/geste-calme.ts";
import { UsageGauge } from "./Jauge.tsx";
import { BoutonAide } from "./aide/BoutonAide.tsx";
import { aide } from "../lib/aide-cibles.ts";
import { LARGEUR_PANNEAU, PoigneePanneau, RightPanelBar } from "./RightPanelBar.tsx";
import { useDepot } from "../lib/depot.ts";
import type { GitState, SearchHit, Section, SessionSummary } from "../../../../packages/protocol/src/index.ts";

const STATUS: Record<string, string> = { running: "en cours", waiting_permission: "attend ton autorisation", waiting_question: "te pose une question", error: "erreur", closed: "fermée", idle: "" };

const ACTION = "flex min-w-0 w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-sm whitespace-nowrap hover:bg-hover";

/** La largeur de la liste des sessions, sur grand écran : tirée par l'humain, gardée sur l'appareil. */
const SIDE_KEY = "cockpit.sideWidth";
function readSideWidth(): number {
  try {
    return sideWidth(Number(localStorage.getItem(SIDE_KEY) ?? SIDE_DEFAULT));
  } catch {
    return SIDE_DEFAULT;
  }
}
function saveSideWidth(w: number): void {
  try {
    localStorage.setItem(SIDE_KEY, String(w));
  } catch {
    /* navigation privée : la largeur vaut pour la visite */
  }
}

/**
 * Qui est « à suivre », et dans quel ordre on le montre. Rien ne bouge pendant un geste de la souris ou du doigt sur la
 * liste : l'ordre est gardé, seuls les états de ses lignes changent. Il se remet à jour dès que la main s'en va, ou
 * se calme : retenu dix secondes, un agent au travail restait dans sa section sous les yeux de l'humain (29/12).
 * Une conversation lue puis quittée, elle, part sans attendre la souris.
 */
export function useASuivre(list: SessionSummary[], nom: (s: SessionSummary) => string, lues?: boolean): { ids: string[]; etats: Record<string, Etat>; main: React.HTMLAttributes<HTMLDivElement> } {
  const { seen, activeId, splitId, sidebar, sessionsLues: luesIci } = usePick("seen", "activeId", "splitId", "sidebar", "sessionsLues");
  // Sous « Tous », chaque bloc dit si la liste de SON poste est lue : changer le poste affiché ne la vide pas.
  const sessionsLues = lues ?? luesIci;
  // Au téléphone, revenir à la liste, c'est quitter la conversation.
  const quittee = sidebar && window.innerWidth < 768;
  const [suivi, setSuivi] = useState<Suivi | null>(null);
  const [heure, setHeure] = useState(0);
  useLayoutEffect(() => {
    // D'un poste à l'autre, on repart de zéro : ses agents déjà au travail y sont d'emblée, comme à l'ouverture.
    if (!sessionsLues) return setSuivi(null);
    const { suivi: suite, prochain } = avancer(suivi, list, seen, quittee ? [] : [activeId, splitId], Date.now());
    if (suite !== suivi) setSuivi(suite);
    if (prochain === null) return;
    const t = setTimeout(() => setHeure((n) => n + 1), Math.max(0, prochain - Date.now()));
    return () => clearTimeout(t);
  }, [sessionsLues, suivi, list, seen, activeId, splitId, quittee, heure]);
  const etats = suivi?.etats ?? {};
  const ids = ordreSuivi(etats, list, nom);
  const [tenue, setTenue] = useState<{ ids: string[]; etats: Record<string, Etat> } | null>(null);
  const repos = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(repos.current), []);
  const debut = useRef<number | null>(null);
  const lacher = () => (clearTimeout(repos.current), (debut.current = null), setTenue(null));
  const tenir = () => {
    clearTimeout(repos.current);
    const now = Date.now();
    debut.current ??= now;
    repos.current = setTimeout(lacher, Math.max(0, finTenue(debut.current, now) - now));
    setTenue((t) => t ?? { ids, etats });
  };
  const main = {
    onPointerMove: (e: React.PointerEvent) => e.pointerType === "mouse" && tenir(),
    onPointerDown: tenir,
    onPointerUp: (e: React.PointerEvent) => e.pointerType !== "mouse" && lacher(),
    onPointerCancel: lacher,
    onPointerLeave: lacher,
  };
  // La souris encore sur la liste ne retient pas celle du poste d'avant.
  useLayoutEffect(() => {
    if (!sessionsLues) lacher();
  }, [sessionsLues]);
  const parties = tenue ? tenue.ids.filter((id) => !etats[id]).join() : "";
  useEffect(() => {
    if (!parties) return;
    const t = setTimeout(() => setTenue((x) => x && { ...x, ids: x.ids.filter((id) => !parties.split(",").includes(id)) }), DOUBLE_CLIC_MS);
    return () => clearTimeout(t);
  }, [parties]);
  if (!tenue) return { ids, etats, main };
  const la = new Set(list.map((s) => s.id)); // supprimée ou archivée entre-temps : sa ligne part quand même
  return { ids: tenue.ids.filter((id) => la.has(id)), etats: etatsTenus(tenue.etats, etats), main };
}

/** Quand `cle` change, chaque ligne glisse de son ancienne place à la nouvelle, en 150 ms ; rien si Windows coupe les animations. */
export class Glissement extends Component<{ cle: string; className: string; children: ReactNode; main: React.HTMLAttributes<HTMLDivElement> }> {
  private boite: HTMLDivElement | null = null;
  private places(): Map<string, number> {
    const haut = this.boite!.getBoundingClientRect().top - this.boite!.scrollTop;
    return new Map(Array.from(this.boite!.querySelectorAll<HTMLElement>("[data-sid]"), (x) => [x.dataset.sid!, x.getBoundingClientRect().top - haut]));
  }
  override getSnapshotBeforeUpdate(avant: { cle: string }): Map<string, number> | null {
    return avant.cle !== this.props.cle && this.boite && !matchMedia("(prefers-reduced-motion: reduce)").matches ? this.places() : null;
  }
  override componentDidUpdate(_p: unknown, _s: unknown, avant: Map<string, number> | null): void {
    if (!avant) return;
    const apres = this.places();
    for (const x of this.boite!.querySelectorAll<HTMLElement>("[data-sid]")) {
      const de = avant.get(x.dataset.sid!);
      const ecart = de === undefined ? 0 : de - apres.get(x.dataset.sid!)!;
      if (ecart) x.animate([{ transform: `translateY(${ecart}px)` }, { transform: "none" }], { duration: 150, easing: "ease-out" });
    }
  }
  override render() {
    return (
      <div ref={(el) => void (this.boite = el)} className={this.props.className} {...this.props.main}>
        {this.props.children}
      </div>
    );
  }
}

export function Sidebar({ onSearch }: { onSearch: () => void }) {
  const phaseReseau = useReseau((r) => r.etat?.phase ?? null);
  const { set, connected, tab, start, logo, picked, clearPick, remoteHosts, activeHostId, switchHost, poste } = usePick("set", "connected", "tab", "start", "logo", "picked", "clearPick", "remoteHosts", "activeHostId", "switchHost", "poste");
  // « Tous » : un bloc par poste, à l'onglet Code. Les autres onglets restent sur un poste à la fois.
  const tous = useVueTous();
  const vueTous = tous && tab === "code";
  /** Sous « Tous », on crée sur ce poste, avant que le geste s'exécute ; la fenêtre ouverte en propose un autre. */
  const iciDAbord = () => void (vueTous && switchHost(null));
  const maj = useEnMaj(activeHostId);
  const atelierEntree = useStore((s) => s.atelierEntree);
  const coupure = useCoupure((s) => s.coupure);
  const panne = coupure === "panne" && !maj;
  const ditCoupure = maj ? DIT_MAJ : panne ? "Service injoignable" : "Reconnexion…";
  // Échap vide la sélection de plusieurs sessions.
  useEffect(() => {
    if (!picked.sel.length) return;
    const k = (e: KeyboardEvent) => e.key === "Escape" && clearPick();
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [picked.sel.length, clearPick]);
  const chat = tab === "chat";
  const [width, setWidth] = useState(readSideWidth);
  const drag = useRef<{ x: number; w: number } | null>(null);
  const resize = (w: number, save = false) => {
    const v = sideWidth(w);
    setWidth(v);
    if (save) saveSideWidth(v);
  };
  return (
    <nav aria-label="Sessions" style={{ "--side-w": `${width}px` } as React.CSSProperties} className="relative flex h-full w-full shrink-0 flex-col bg-surface pt-[env(safe-area-inset-top)] md:w-[var(--side-w)] md:border-r md:border-line">
      {/* La largeur se tire au bord, comme dans l'app Claude ; un double clic la remet ; les flèches la règlent au clavier. */}
      <div
        role="separator"
        aria-orientation="vertical"
        aria-label="Largeur de la liste des sessions"
        aria-valuemin={SIDE_MIN}
        aria-valuemax={SIDE_MAX}
        aria-valuenow={width}
        tabIndex={0}
        title="Tirer pour élargir ; double clic pour revenir"
        onPointerDown={(e) => {
          e.preventDefault();
          e.currentTarget.setPointerCapture(e.pointerId);
          drag.current = { x: e.clientX, w: width };
        }}
        onPointerMove={(e) => drag.current && resize(drag.current.w + e.clientX - drag.current.x)}
        onPointerUp={(e) => {
          if (drag.current) resize(drag.current.w + e.clientX - drag.current.x, true);
          drag.current = null;
        }}
        onPointerCancel={() => (drag.current = null)}
        onDoubleClick={() => resize(SIDE_DEFAULT, true)}
        onKeyDown={(e) => {
          if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
            e.preventDefault();
            resize(width + (e.key === "ArrowRight" ? 16 : -16), true);
          }
        }}
        className="absolute inset-y-0 -right-1 z-20 hidden w-2 cursor-col-resize touch-none after:absolute after:inset-y-0 after:left-1/2 after:w-px after:-translate-x-1/2 after:bg-accent after:opacity-0 after:transition-opacity hover:after:opacity-60 focus-visible:outline-none focus-visible:after:opacity-100 md:block"
      />
      {/* Au téléphone : la liste est l'accueil, comme l'app Claude — un grand titre, deux boutons ronds. */}
      <div className="bar flex items-center justify-between px-3 pt-3 md:hidden">
        <span title={connected ? "Relié au service" : ditCoupure} className={`ml-2 h-2.5 w-2.5 rounded-full ${connected ? "bg-ok" : panne ? "bg-bad" : "bg-accent"}`} />
        <div className="flex items-center rounded-full border border-line bg-raised shadow-sm">
          {/* La consommation, dès l'accueil : pas besoin d'ouvrir une session pour la voir. */}
          <UsageGauge />
          {tab !== "pages" && tab !== "atelier" && <RangementMenu className="h-11 w-11 rounded-full text-ink" />}
          <button onClick={onSearch} {...aide("rechercher")} aria-label="Rechercher" className="grid h-11 w-11 place-items-center rounded-full text-ink">
            <Glyph d="M7 11.5a4.5 4.5 0 1 0 0-9 4.5 4.5 0 0 0 0 9zM10.5 10.5l3 3" size={20} />
          </button>
          <BoutonAide className="h-11 px-2.5 rounded-full text-ink" />
          <button onClick={() => set({ sheet: "settings" })} {...aide("reglages")} aria-label="Réglages" className="grid h-11 w-11 place-items-center rounded-full text-ink">
            <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden>
              <circle cx="4.5" cy="10" r="1.5" fill="currentColor" />
              <circle cx="10" cy="10" r="1.5" fill="currentColor" />
              <circle cx="15.5" cy="10" r="1.5" fill="currentColor" />
            </svg>
          </button>
        </div>
      </div>
      {/* L'Atelier porte son titre dans sa page, qui défile avec elle : un second au-dessus le répétait. */}
      {(tab !== "atelier" || poste) && <h1 className="px-5 pt-4 pb-1 text-3xl font-medium tracking-tight md:hidden">{TAB_NAME[tab]}</h1>}

      {/* Sur grand écran, comme l'app Claude : le nom, puis les onglets en petite pilule d'icônes (leur nom au survol). Au téléphone, en bas de l'écran. */}
      <div className="hidden min-w-0 items-center gap-2 overflow-hidden px-3.5 pt-4 pb-2 md:flex">
        <span className="shrink-0">
          <HudWord logo={logo} height={22} />
        </span>
        <div role="tablist" aria-label="Onglets" className="ml-auto flex shrink-0 rounded-lg border border-line/60 bg-bg/70 p-0.5">
          {ONGLETS_TRAVAIL.map((t) => (
            <button
              key={t}
              {...cibleOnglet(t)}
              role="tab"
              aria-selected={tab === t}
              aria-label={TAB_NAME[t]}
              title={TAB_NAME[t]}
              onClick={() => set({ tab: t })}
              className={`grid h-6 w-8 place-items-center rounded-md transition-all ${
                tab === t
                  ? "border border-transparent bg-accent/22 text-accent-text"
                  : "border border-transparent text-muted hover:text-ink"
              }`}
            >
              <TabIcon t={t} size={15} />
            </button>
          ))}
        </div>
        {/* Un poste pas encore ouvert n'a pas de quota à montrer : l'anneau garde sa place, sinon toute la barre remonte. */}
        <span className={`-mr-1 flex shrink-0 ${poste ? "invisible" : ""}`}>
          <UsageGauge className="hover:bg-hover" />
        </span>
      </div>
      {chat && <EnTeteConversations />}
      {/* Quel poste est affiché ; les conversations disent le leur en tête, l'Atelier au téléphone sous son titre. */}
      {!chat && <LignePostes tous={tab === "code" || (tab === "atelier" && atelierEntree === "consommation")} className={`shrink-0 px-2.5 pb-1 md:px-2 ${tab === "atelier" ? "max-md:hidden" : ""}`} />}
      <div className="hidden min-w-0 overflow-hidden px-2 pb-2 md:block">
        {tab === "atelier" ? null : tab !== "pages" ? (
          <div className="flex min-w-0 items-center gap-0.5">
            <button data-aide="nouvelle-session" onClickCapture={iciDAbord} onClick={() => start(chat)} disabled={Boolean(poste) && !vueTous} className={`${ACTION} disabled:pointer-events-none disabled:opacity-50`}>
              {/* Le crayon dans un carré de l'app Claude. */}
              <Glyph d="M13.5 8.5v3.5a1.5 1.5 0 0 1-1.5 1.5H4a1.5 1.5 0 0 1-1.5-1.5V4A1.5 1.5 0 0 1 4 2.5h3.5M11.8 2.2l2 2L8.6 9.4l-2.6.6.6-2.6z" plain />
              <span className="min-w-0 truncate">{chat ? "Nouvelle conversation" : "Nouvelle session"}</span>
            </button>
            <button
              type="button"
              onClick={onSearch}
              {...aide("rechercher")}
              title="Rechercher (Ctrl+K)"
              aria-label="Rechercher (Ctrl+K)"
              className="grid h-9 w-9 shrink-0 place-items-center rounded-lg text-muted transition-colors hover:bg-hover hover:text-ink"
            >
              <svg width="15" height="15" viewBox="0 0 16 16" aria-hidden>
                <path d="M7 11.5a4.5 4.5 0 1 0 0-9 4.5 4.5 0 0 0 0 9zM10.5 10.5l3 3" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </button>
            {/* Ranger la liste, comme le bouton à trois traits de l'app Claude. */}
            <RangementMenu className="h-9 w-9 shrink-0" />
          </div>
        ) : (
          <button onClick={onSearch} className={ACTION} {...aide("rechercher")}>
            <Glyph d="M7 11.5a4.5 4.5 0 1 0 0-9 4.5 4.5 0 0 0 0 9zM10.5 10.5l3 3" />
            <span className="min-w-0 truncate">Rechercher</span>
            <kbd className="ml-auto shrink-0 font-mono text-2xs text-muted">Ctrl K</kbd>
          </button>
        )}
        {/* Toujours ici, sous « Nouvelle session » : l'humain y tient (28/12), même si l'Atelier sait aussi en créer un. */}
        {tab === "code" && (
          <button onClick={() => set({ sheet: "create_agent" })} onClickCapture={iciDAbord} data-aide="creer-agent" disabled={Boolean(poste) && !vueTous} className={`${ACTION} disabled:pointer-events-none disabled:opacity-50`}>
            <Glyph d="M8 3.5v9M3.5 8h9" />
            <span className="min-w-0 truncate">Créer agent / équipe</span>
          </button>
        )}
      </div>
      {vueTous ? null : poste ? (
        // Pas la dernière liste connue : des agents grisés feraient croire à un état qu'on ne connaît pas.
        <p className="min-h-0 flex-1 px-3.5 py-4 text-xs leading-[1.5] text-muted [overflow-wrap:anywhere] max-md:hidden">
          {pointPoste(poste, phaseReseau) === "ouverture" ? "Lecture des agents…" : `Les agents de ${remoteHosts.find((h) => h.id === activeHostId)?.name ?? "ce poste"} s'afficheront ici une fois le poste relié.`}
        </p>
      ) : tab === "pages" ? (
        <Pages />
      ) : tab === "atelier" ? (
        <AtelierSommaire />
      ) : null}
      {/* La liste du poste affiché, ou un bloc par poste sous « Tous ». */}
      {vueTous ? <BlocsPostes /> : <ListePoste key={activeHostId ?? "ici"} visible={!poste && tab !== "pages" && tab !== "atelier"} />}
      <LigneConversations icone={<TabIcon t="chat" size={16} />} />
      <div data-pied className="hidden border-t border-line px-2 py-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] text-meta md:block">
        {/* L'état du service ne se dit que quand il manque. */}
        {!poste && !connected && (coupure || maj) && (
          <p role="status" className="flex items-center gap-2 px-2 pb-1.5 text-muted">
            <span aria-hidden className={`h-2 w-2 shrink-0 rounded-full ${panne ? "bg-bad" : "bg-accent"}`} />
            {ditCoupure}
          </p>
        )}
        <div className="flex items-center justify-between gap-1">
          <button {...aide("reglages")} className="flex h-[34px] min-w-0 items-center gap-2 rounded-lg px-2 font-medium text-ink hover:bg-hover" onClick={() => set({ sheet: "settings" })} title="Réglages (Ctrl+,)">
            <svg width="17" height="17" viewBox="0 0 24 24" aria-hidden className="shrink-0 text-muted">
              <path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
              <circle cx="12" cy="12" r="3" fill="none" stroke="currentColor" strokeWidth="1.9" />
            </svg>
            Réglages
          </button>
          <BoutonAide className="h-[34px] rounded-lg px-2 text-ink hover:bg-hover" />
        </div>
      </div>
      {tab !== "pages" && tab !== "atelier" && <StartBar chat={chat} />}
      <TabBar />
    </nav>
  );
}

/** L'identifiant sous lequel l'aide éclaire un onglet. */
const cibleOnglet = (t: Tab) => (t === "chat" ? aide("conversations") : t === "atelier" ? aide("atelier") : {});
const TAB_NAME: Record<Tab, string> = { code: "Code", chat: "Conversations", pages: "Pages", atelier: "Atelier" };
/**
 * Les icônes des onglets, pleines comme celles de l'app Claude (grille de 24) :
 * le code dans un carré, une bulle, deux pages l'une sur l'autre. Les creux sont
 * de vrais trous (masques) : l'icône se pose sur n'importe quel fond.
 */
function TabIcon({ t, size = 24 }: { t: Tab; size?: number }) {
  const m = "onglet-" + useId().replace(/[^a-zA-Z0-9_-]/g, "");
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden className="shrink-0">
      {t === "code" && (
        <>
          <mask id={m}>
            <rect width="24" height="24" fill="white" />
            <path d="M10.2 9.2 7.4 12l2.8 2.8M13.8 9.2l2.8 2.8-2.8 2.8" fill="none" stroke="black" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
          </mask>
          <rect x="2.5" y="4" width="19" height="16" rx="4.5" fill="currentColor" mask={`url(#${m})`} />
        </>
      )}
      {t === "chat" && (
        <>
          <mask id={m}>
            <rect width="24" height="24" fill="white" />
            <path d="M9.6 3.4c3.9 0 7 2.6 7 5.9 0 3.2-3.1 5.8-7 5.8-.8 0-1.6-.1-2.3-.33L3.6 16.3l1-2.8C3.6 12.4 2.6 11 2.6 9.3c0-3.3 3.1-5.9 7-5.9z" fill="black" stroke="black" strokeWidth="3.2" strokeLinejoin="round" />
          </mask>
          {/* Deux bulles : la seconde, derrière, échancrée par la première. */}
          <path d="M15.6 8.6c3.3 0 5.9 2.2 5.9 4.9 0 1.4-.7 2.6-1.7 3.5l.8 2.5-3.2-1.2c-.6.17-1.2.25-1.8.25-3.3 0-5.9-2.2-5.9-5 0-2.7 2.6-4.9 5.9-4.9z" fill="currentColor" mask={`url(#${m})`} />
          <path d="M9.6 3.4c3.9 0 7 2.6 7 5.9 0 3.2-3.1 5.8-7 5.8-.8 0-1.6-.1-2.3-.33L3.6 16.3l1-2.8C3.6 12.4 2.6 11 2.6 9.3c0-3.3 3.1-5.9 7-5.9z" fill="currentColor" />
        </>
      )}
      {t === "pages" && (
        <>
          <mask id={m}>
            <rect width="24" height="24" fill="white" />
            <rect x="3.5" y="6.5" width="12" height="15" rx="2.6" fill="black" stroke="black" strokeWidth="3" transform="rotate(-8 9.5 14)" />
          </mask>
          {/* Deux pages : celle de derrière, inclinée, échancrée par celle de devant. */}
          <rect x="8.5" y="2.5" width="12" height="15" rx="2.6" fill="currentColor" transform="rotate(8 14.5 10)" mask={`url(#${m})`} />
          <rect x="3.5" y="6.5" width="12" height="15" rx="2.6" fill="currentColor" transform="rotate(-8 9.5 14)" />
        </>
      )}
      {/* La clé de l'atelier (Designer, 28/12), du même poids que les trois autres. */}
      {t === "atelier" && (
        <path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z" fill="currentColor" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" />
      )}
    </svg>
  );
}

/**
 * Au téléphone, en bas de l'écran : les trois onglets de travail, un trait, puis
 * les conversations ; l'icône et son nom dessous, l'onglet ouvert en ambre (Designer, 28/12).
 */
function TabBar() {
  const { tab, set } = usePick("tab", "set");
  return (
    <div role="tablist" aria-label="Onglets" className="absolute inset-x-0 bottom-0 z-10 grid grid-cols-[1fr_1fr_1fr_14px_1.25fr] border-t border-line bg-surface px-1.5 pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] md:hidden">
      {[...ONGLETS_TRAVAIL, "chat" as const].map((t) => (
        <Fragment key={t}>
          {t === "chat" && <span aria-hidden className="h-[30px] w-px self-center justify-self-center bg-line" />}
          <button
            {...cibleOnglet(t)}
            role="tab"
            aria-selected={tab === t}
            aria-label={TAB_NAME[t]}
            title={TAB_NAME[t]}
            onClick={() => set({ tab: t })}
            className={`flex min-w-0 flex-col items-center gap-[3px] text-[11px] font-medium transition-colors ${tab === t ? "text-accent-text" : "text-muted active:text-ink"}`}
          >
            <TabIcon t={t} size={22} />
            <span className="max-w-full truncate">{TAB_NAME[t]}</span>
          </button>
        </Fragment>
      ))}
    </div>
  );
}

/** L'onglet « Pages » : les pages écrites par les agents, regroupées par projet / sous-projet, les plus récentes d'abord. */
function Pages() {
  const { pages, pagesPartielles, loadPages, sessions, openPage, activeId, viewing, projects } = usePick("pages", "pagesPartielles", "loadPages", "sessions", "openPage", "activeId", "viewing", "projects");
  const [closed, setClosed] = useState<Record<string, boolean>>({});
  // La liste se relit à l'ouverture de l'onglet et à chaque fin de tour d'un agent.
  const beat = useMemo(() => Object.values(sessions).map((s) => s.status).join(), [sessions]);
  useEffect(() => void loadPages(), [loadPages, beat]);
  // Le service range encore les anciennes sessions : on relit jusqu'à ce que la liste soit complète.
  useEffect(() => {
    if (!pagesPartielles) return;
    const t = setInterval(() => void loadPages(), 3000);
    return () => clearInterval(t);
  }, [pagesPartielles, loadPages]);
  const groups = useMemo(() => (pages ? groupPages(pages, sessions, projects) : []), [pages, sessions, projects]);
  if (pages === null) return <p className="px-5 py-6 text-sm text-muted">Lecture…</p>;
  return (
    <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-2 max-md:pb-24">
      {pagesPartielles && <p className="px-3 py-2 text-xs text-muted">HUD range encore les anciennes sessions : la liste se complète.</p>}
      {pages.length === 0 && !pagesPartielles && <p className="px-3 py-6 text-sm text-muted">Aucune page pour l'instant. Quand un agent écrit une page HTML ou un artefact, elle apparaît ici, et s'ouvre sans quitter HUD.</p>}
      {groups.map((g) => {
        const isClosed = Boolean(closed[g.id]);
        return (
          <section key={g.id} className={isClosed ? "mb-1" : "mb-2.5 rounded-xl border border-line/70 bg-raised/55 p-1"}>
            <button
              type="button"
              onClick={() => setClosed((c) => ({ ...c, [g.id]: !c[g.id] }))}
              aria-expanded={!isClosed}
              className={`flex w-full items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-left text-xs font-medium transition-colors hover:bg-hover hover:text-ink ${isClosed ? "text-muted" : "text-ink/80"}`}
            >
              <span className="truncate">{g.label}</span>
              <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden className={`shrink-0 text-muted transition-transform ${isClosed ? "-rotate-90" : ""}`}>
                <path d="M2 3.5 5 6.5 8 3.5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
              <span className="ml-auto text-2xs font-normal text-muted tabular-nums">{g.pages.length}</span>
            </button>
            {!isClosed && (
              <div className="space-y-0.5">
                {g.pages.map((p) => {
                  const open = activeId === p.sessionId && viewing === p.path;
                  return (
                    <button
                      key={p.sessionId + p.path}
                      onClick={() => openPage(p.sessionId, p.path)}
                      aria-current={open ? "true" : undefined}
                      className={`flex min-h-10 w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left active:bg-sel ${open ? "md:bg-sel" : "md:hover:bg-hover"}`}
                    >
                      <span className="grid h-7 w-7 shrink-0 place-items-center rounded-md border border-line bg-raised text-muted">
                        <TabIcon t="pages" size={14} />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm max-md:text-base">{p.title ?? p.name}</span>
                        <span className="block truncate text-2xs text-muted max-md:text-xs" title={p.path}>
                          {[p.title ? p.name : null, when(p.updatedAt)].filter(Boolean).join(" · ")}
                        </span>
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </section>
        );
      })}
    </div>
  );
}

export const SECTION = "px-3 py-1.5 text-meta text-muted max-md:px-3 max-md:pt-4 max-md:pb-1";

/**
 * Au téléphone, au-dessus des onglets : écrire ici démarre tout de suite une
 * session (avec l'agent et le dossier de la dernière fois) ou une conversation ;
 * « + » ouvre l'écran où choisir.
 */
function StartBar({ chat }: { chat: boolean }) {
  const { start, send, projects, draftCwd, providers, draftProvider } = usePick("start", "send", "projects", "draftCwd", "providers", "draftProvider");
  const [text, setText] = useState("");
  const where = chat ? null : (projects.find((p) => p.path === draftCwd)?.name ?? null);
  const who = providers.find((p) => p.id === draftProvider)?.name ?? null;
  const label = chat ? "Nouvelle conversation" : "Démarrer une session";
  const { aucun } = useServices();
  const vueTous = useVueTous() && !chat;
  const go = () => {
    const t = text.trim();
    if (!t) return;
    setText("");
    start(chat);
    void send(t);
  };
  return (
    // Le bouton plein repose sur un fond opaque, jusque sous la barre du bas : la liste ne se lit pas au travers.
    <div className={`pointer-events-none absolute inset-x-0 z-[5] px-3 md:hidden ${aucun ? "bottom-0 bg-surface pt-3 pb-[calc(4rem+max(0.5rem,env(safe-area-inset-bottom)))]" : "bottom-[calc(3.25rem+max(0.5rem,env(safe-area-inset-bottom)))] bg-gradient-to-t from-surface from-60% to-transparent pt-8 pb-3"}`}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          go();
        }}
        // Sous « Tous les postes », on crée sur celui-ci, comme à l'ordinateur.
        onFocusCapture={() => void (vueTous && useStore.getState().switchHost(null))}
        className={`pointer-events-auto flex items-center gap-1.5 rounded-full border border-line bg-raised p-1.5 shadow-lg ${aucun ? "hidden" : ""}`}
      >
        <button type="button" {...aide("nouvelle-session")} onClick={() => start(chat)} aria-label={chat ? "Nouvelle conversation : choisir l'agent" : "Nouvelle session : choisir l'agent et le dossier"} className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-surface text-ink">
          <Glyph d="M8 3.5v9M3.5 8h9" size={20} />
        </button>
        <input
          value={text}
          onChange={(e) => setText(e.target.value)}
          enterKeyHint="send"
          aria-label={label}
          placeholder={where ? `${label} · ${where}` : label}
          title={who ? (where ? `${who}, dans ${where}` : who) : undefined}
          className="sans-contour min-w-0 flex-1 bg-transparent px-1 text-base outline-none placeholder:text-muted"
        />
        <button type="submit" disabled={!text.trim()} aria-label="Démarrer" className="hud-btn-neon-round grid h-11 w-11 shrink-0 place-items-center rounded-full">
          <Glyph d="M8 12.5v-9M4.5 7 8 3.5 11.5 7" size={20} plain />
        </button>
      </form>
      {/* Personne pour prendre la demande : la barre mène aux cartes de connexion. */}
      {aucun && (
        <button type="button" onClick={() => start(chat)} className="pointer-events-auto min-h-12 w-full rounded-full bg-ink px-5 text-base font-medium text-bg shadow-lg">
          Connecter un service
        </button>
      )}
    </div>
  );
}

function Glyph({ d, size = 16, plain = false }: { d: string; size?: number; plain?: boolean }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" aria-hidden className={`shrink-0 ${plain ? "" : "text-muted"}`}>
      <path d={d} fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/**
 * Pastille devant le nom d'un agent (façon Claude) :
 * `fixe` : l'agent est ouvert, il bouge déjà dans son fil.
 * rien au repos déjà lu, gris animé en cours de travail, bleu terminé (non lu), orange en attente de question/autorisation, rouge en erreur.
 */
function StatusDot({ s, fresh = false, fixe = false }: { s: SessionSummary; fresh?: boolean; fixe?: boolean }) {
  const signe = signeAgent(s, fresh);
  const geste = useGesteCalme(s.doing ?? "think");
  const bloque = useBloque(s);
  if (!signe) return null;
  // Ce qui reste en fond pendant que l'agent travaille se lit au survol et au pied du fil, jamais en seconde animation.
  const fond = s.tasks?.length && signe !== "task" ? ` · ${s.tasks.length} en fond` : "";
  // Le fil ne montre la tâche de fond que d'une session ouverte hors de HUD ; sinon rien n'y bouge, et le signe bouge ici, même ouvert.
  const fondDansLeFil = Boolean(s.outside && s.tasks?.some((t) => t.kind !== "serve"));
  const seuls = sousAgentsSeuls(s);
  const dansLeFil = !seuls || fondDansLeFil;
  if (signe === "running") return <ActivityGlyph moteur={s.provider} kind={seuls ? "sous" : geste} suite={fond} fixe={fixe && dansLeFil} liste />;
  if (signe === "task") return <ActivityGlyph moteur={s.provider} kind={signe} fixe={fixe && fondDansLeFil} />;
  const [couleur, mots] = signe === "waiting" ? ["bg-accent", STATUS[s.status] || "attend une réponse"] : signe === "done" ? ["bg-live", "terminé, pas encore lu"] : signe === "quota" ? ["bg-bad", `arrêté, quota atteint${bloque ? ` : ${bloque[0]!.toLowerCase()}${bloque.slice(1)}` : ""}`] : ["bg-bad", "erreur"];
  return <span className={`h-2 w-2 shrink-0 rounded-full ${couleur}`} role="img" aria-label={mots + fond} title={mots[0]!.toUpperCase() + mots.slice(1) + fond} />;
}

/** Micro-glyphe du moteur IA à droite de chaque agent. */
function StateIcon({ s }: { s: SessionSummary }) {
  return (
    <span title={NOM[s.provider]} className="hidden shrink-0 items-center opacity-80 md:inline-flex">
      <Marque service={s.provider} />
    </span>
  );
}

/** Rattache une session sous une autre, ou l'en détache ; un refus du service se dit en clair. */
async function attach(id: string, parentId: string | null): Promise<void> {
  const st = useStore.getState();
  const e = await st.place(id, { parentId });
  if (e) st.set({ notice: e });
}

/**
 * Choisir la session mère : toutes les sessions de code, de n'importe quel agent,
 * sauf elle-même et ses descendantes (le service le refuserait). Une fois
 * rattachées, elles se voient par leurs outils « cockpit » et s'écrivent.
 */
export function AttachDialog({ s, onClose }: { s: SessionSummary; onClose: () => void }) {
  const { sessions, projects } = usePick("sessions", "projects");
  const [q, setQ] = useState("");
  const [i, setI] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => input.current?.focus(), []);
  const options = useMemo(() => {
    const all = Object.values(sessions);
    const below = new Set<string>([s.id]);
    for (let grew = true; grew; ) {
      grew = false;
      for (const x of all) if (x.parentId && below.has(x.parentId) && !below.has(x.id)) (below.add(x.id), (grew = true));
    }
    const n = q.trim().toLowerCase();
    return all
      .filter((x) => x.kind !== "chat" && !x.archived && !below.has(x.id) && x.id !== s.parentId)
      .map((x) => ({ x, label: rowLabel(x, projects) }))
      .filter(({ x, label }) => !n || (label + " " + x.title + " " + PROVIDER[x.provider].name).toLowerCase().includes(n))
      .sort((a, b) => b.x.updatedAt - a.x.updatedAt);
  }, [sessions, projects, s, q]);
  useEffect(() => setI(0), [q]);
  const pick = (k: number) => {
    const o = options[k];
    if (!o) return;
    onClose();
    void attach(s.id, o.x.id);
  };
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-black/30 p-4 pt-[12vh]" onMouseDown={onClose}>
      <div role="dialog" aria-label="Rattacher à une session" className="w-full max-w-lg overflow-hidden rounded-2xl border border-line bg-raised shadow-2xl" onMouseDown={(e) => e.stopPropagation()}>
        <p className="border-b border-line px-4 pt-3 pb-2 text-meta text-muted">
          Rattacher <span className="text-ink">{s.title}</span> ({PROVIDER[s.provider].name}) sous une autre session. Elles deviennent mère et fille, et peuvent s'écrire, même d'un agent à l'autre.
        </p>
        <input
          ref={input}
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Escape") onClose();
            else if (e.key === "ArrowDown") (e.preventDefault(), setI((x) => Math.min(options.length - 1, x + 1)));
            else if (e.key === "ArrowUp") (e.preventDefault(), setI((x) => Math.max(0, x - 1)));
            else if (e.key === "Enter") pick(i);
          }}
          placeholder="Chercher la session mère…"
          aria-label="Chercher la session mère"
          className="w-full border-b border-line bg-transparent px-4 py-3 outline-none placeholder:text-muted"
        />
        <ul className="max-h-80 overflow-x-hidden overflow-y-auto p-1.5">
          {options.length === 0 && <li className="px-3 py-3 text-sm text-muted">Aucune session à qui la rattacher.</li>}
          {options.map(({ x, label }, k) => (
            <li key={x.id}>
              <button onClick={() => pick(k)} onMouseEnter={() => setI(k)} className={`flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-sm ${k === i ? "bg-surface" : ""}`}>
                <Marque service={x.provider} />
                <span className="min-w-0 flex-1 truncate">{label}</span>
                <span className="max-w-[45%] shrink-0 truncate text-xs text-muted">{label === x.title ? PROVIDER[x.provider].name : `${x.title} · ${PROVIDER[x.provider].name}`}</span>
              </button>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

/** Range une session dans une section, ou l'en sort ; un refus du service se dit en clair. */
async function move(id: string, sectionId: string | null): Promise<void> {
  const st = useStore.getState();
  const e = await st.place(id, { sectionId });
  if (e) st.set({ notice: e });
}

const TREE_STEP = 16;
const TREE_GUTTER = 18;

/** Graphe Git néon : nœud anneau sur le parent + courbes nettes en gouttière dédiée, illuminé en ambre au survol ou à l'ouverture. */
function TreeBranches({ tree, lit }: { tree: TreeMeta; lit: boolean }) {
  if (tree.depth === 0 && !tree.hasChildren) return null;
  const xOf = (col: number) => col * TREE_STEP + 12;
  return (
    <span
      aria-hidden
      className={`pointer-events-none absolute inset-y-0 left-0 transition-[color,filter] duration-150 ${
        lit ? "text-accent" : "text-muted/40"
      }`}
    >
      {/* Rails verticaux des colonnes ancêtres qui continuent sous cette ligne */}
      {tree.rails.map((keep, col) =>
        keep ? <span key={col} style={{ left: xOf(col) - 0.65 }} className="absolute inset-y-0 w-[1.3px] bg-current" /> : null,
      )}
      {/* Branche propre de cette ligne (courbe nette + point plein) */}
      {tree.depth > 0 && (
        <>
          {!tree.isLast && <span style={{ left: xOf(tree.depth - 1) - 0.65 }} className="absolute inset-y-0 w-[1.3px] bg-current" />}
          <svg
            width="24"
            height="28"
            viewBox="0 0 24 28"
            style={{ left: xOf(tree.depth - 1) - 0.65 }}
            className="absolute top-0 hidden overflow-visible md:block"
          >
            <path d="M 0.65 0 L 0.65 8 Q 0.65 14 7 14 L 17.5 14" fill="none" stroke="currentColor" strokeWidth="1.35" strokeLinecap="round" />
            <circle cx="19.5" cy="14" r="2.2" fill="currentColor" />
          </svg>
          <svg
            width="24"
            height="36"
            viewBox="0 0 24 36"
            style={{ left: xOf(tree.depth - 1) - 0.65 }}
            className="absolute top-0 overflow-visible md:hidden"
          >
            <path d="M 0.65 0 L 0.65 14 Q 0.65 21 7 21 L 17.5 21" fill="none" stroke="currentColor" strokeWidth="1.35" strokeLinecap="round" />
            <circle cx="19.5" cy="21" r="2.3" fill="currentColor" />
          </svg>
        </>
      )}
      {/* Nœud anneau du parent + tronc descendant dans la gouttière dédiée (zéro chevauchement avec le sous-titre) */}
      {tree.hasChildren && (
        <>
          <span
            style={{ left: xOf(tree.depth) - 4 }}
            className="absolute top-[16px] z-[1] h-2 w-2 rounded-full border-[1.6px] border-current bg-raised md:top-[10px]"
          />
          <span
            style={{ left: xOf(tree.depth) - 0.65 }}
            className="absolute top-[24px] bottom-0 w-[1.3px] bg-current md:top-[18px]"
          />
        </>
      )}
    </span>
  );
}

export function SessionRow({ s, label, depth = 0, tree, familyLit = false, onFamilyHover, active, side, fresh = false, meta = true, suivi, section, drag, dropPos = null, held = false, picked = false, ailleurs, sections, muet, partage = false, poste, onOpen, onAttach, onBeside, onRemove }: { s: SessionSummary; label: string; depth?: number; tree?: TreeMeta; familyLit?: boolean; onFamilyHover?: (id: string | null) => void; active: boolean; side: boolean; fresh?: boolean; meta?: boolean; suivi?: { etat: Etat; section: string }; section?: string; drag?: React.HTMLAttributes<HTMLDivElement> & { draggable?: boolean }; dropPos?: "before" | "inside" | "after" | null; held?: boolean; picked?: boolean;
  /** La ligne vit sur un poste qui n'est pas affiché : seuls les gestes qui savent le viser sont proposés. */
  ailleurs?: Gestes;
  /** Les sections de son poste, pour « Déplacer vers ». */
  sections: Section[];
  /** Son poste ne répond plus : ce qu'on dit à la place de son état. */
  muet?: string;
  /** Une autre ligne porte le même nom : son titre les distingue. */
  partage?: boolean;
  /** Sous « Tous » : le poste de cette ligne, pour lire son compte dans la bonne liste. */
  poste?: string;
  onOpen: (e?: React.MouseEvent) => void; onAttach?: () => void; onBeside: (() => void) | null; onRemove: () => void }) {
  const [renaming, setRenaming] = useState(false);
  const [draftTitle, setDraftTitle] = useState(s.title);
  const statusBadges = useStore((st) => st.agentPrefs.statusBadges);
  const waiting = s.status === "waiting_permission" || s.status === "waiting_question";
  const hasDot = signeAgent(s, fresh) !== null;
  const dessous = meta || waiting || muet !== undefined ? sousNom(s, { label, partage, etats: statusBadges ? STATUS : {}, ligne: s.cto ? ligneCto(s) : null, muet }) : { etat: "", titre: "" };
  const d = tree ? tree.depth : Math.min(depth, 4);
  const inFamily = Boolean(tree && (tree.depth > 0 || tree.hasChildren));
  const indentPx = inFamily ? d * TREE_STEP + TREE_GUTTER : d ? d * TREE_STEP + 9 : 0;
  // Les comptes connus sont ceux du poste affiché.
  const compte = useEntreeCompte(ailleurs ? null : s);
  const startRename = () => {
    setDraftTitle(s.title);
    setRenaming(true);
  };
  const commitRename = () => {
    const next = draftTitle.trim();
    setRenaming(false);
    if (!next || next === s.title) return;
    if (ailleurs) ailleurs.renommer(s.id, next);
    else void useStore.getState().rename(s.id, next);
  };
  // « À suivre » : qui attend l'humain est une carte, qui travaille une ligne nue ; même contour, rien ne bouge de l'une à l'autre.
  const carte = suivi && attendHumain(suivi.etat);
  // Sur un autre poste, le relancer d'ici viserait le mauvais service.
  const relancable = !ailleurs && !muet && arretQuota(s);
  const CARTE = "bg-[color-mix(in_srgb,var(--accent)_4%,var(--raised))]";
  const fond = dropPos === "inside" ? "bg-accent/12" : picked ? "bg-sel" : active ? `${carte ? CARTE : ""} md:bg-sel` : side ? "bg-sel/70" : carte ? `${CARTE} md:hover:bg-[color-mix(in_srgb,var(--accent)_8%,var(--raised))]` : "md:hover:bg-hover";
  return (
    <div
      {...(renaming ? {} : drag)}
      onMouseEnter={onFamilyHover && tree?.familyId ? () => onFamilyHover(tree.familyId) : undefined}
      onMouseLeave={onFamilyHover && tree?.familyId ? () => onFamilyHover(null) : undefined}
      // Lâcher une session dessus : elle s'allume, et deviendra sa fille. Celle qu'on tient pâlit.
      title={drag && !renaming ? "Glisser haut/bas pour réordonner, au centre pour rattacher dessous" : undefined}
      className={`group relative ${suivi ? `rounded-xl border ${carte ? "border-line" : "border-transparent"}` : "rounded-md"} ${fond} ${held ? "opacity-50" : ""}`}
      style={indentPx ? { paddingLeft: `${indentPx}px` } : undefined}
      data-depth={depth || undefined}
      data-sid={s.id}
    >
      {dropPos === "before" && (
        <span aria-hidden className="pointer-events-none absolute inset-x-1.5 -top-px z-[2] flex items-center">
          <span className="h-1.5 w-1.5 rounded-full bg-accent" />
          <span className="h-[2px] flex-1 rounded-full bg-accent" />
        </span>
      )}
      {dropPos === "after" && (
        <span aria-hidden className="pointer-events-none absolute inset-x-1.5 -bottom-px z-[2] flex items-center">
          <span className="h-1.5 w-1.5 rounded-full bg-accent" />
          <span className="h-[2px] flex-1 rounded-full bg-accent" />
        </span>
      )}
      {tree && <TreeBranches tree={tree} lit={familyLit} />}
      {renaming ? (
        <div className="px-2 py-1">
          <input
            autoFocus
            value={draftTitle}
            onChange={(e) => setDraftTitle(e.target.value)}
            onBlur={commitRename}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                commitRename();
              } else if (e.key === "Escape") {
                e.preventDefault();
                setRenaming(false);
              }
            }}
            aria-label="Nouveau nom de la session"
            className="w-full rounded-md border border-muted/50 bg-bg px-2 py-0.5 text-[13px] text-ink outline-none"
          />
        </div>
      ) : (
        <>
          {/* Ctrl ou Cmd ajoute la ligne à la sélection, Maj prend toutes celles d'entre deux. */}
          <button
            onClick={(e) => onOpen(e)}
            onDoubleClick={(e) => {
              e.preventDefault();
              startRename();
            }}
            onMouseDown={(e) => e.shiftKey && e.preventDefault()}
            aria-current={active ? "true" : undefined}
            aria-pressed={picked || undefined}
            className={`block w-full rounded-[inherit] px-2.5 text-left active:bg-sel max-md:min-h-11 max-md:px-3 max-md:py-2.5 md:min-h-[28px] md:py-[5px] ${suivi ? (relancable ? "!pr-20" : "") : "md:pr-14"}`}
          >
            {suivi && (
              <span className="flex items-center gap-2.5">
                <span className="grid w-3.5 shrink-0 place-items-center">
                  {suivi.etat === "lu" ? <Trait d={D.ok} taille={12} className="text-muted" /> : <StatusDot s={s} fresh={suivi.etat === "fini"} fixe={active || side} />}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-1.5">
                    <span className="min-w-0 truncate text-[13px] leading-snug max-md:text-base">{label}</span>
                  {s.cto && <PetitEcran />}
                    {s.pinned && <span className="sr-only">, épinglé</span>}
                  </span>
                  <span className="flex items-baseline gap-2 text-[11px] leading-tight max-md:text-sm">
                    <span className={`shrink-0 ${MOTS[suivi.etat].ton}`}>{MOTS[suivi.etat].texte}</span>
                    <MarqueCompte s={s} poste={poste} className="max-w-[60%] shrink-0" />
                    {/* La section d'origine se coupe la première, et laisse la place au « … » de la ligne survolée, ou à « Relancer ». */}
                    {!relancable && <span className={`ml-auto min-w-0 truncate text-muted md:group-focus-within:invisible md:group-hover:invisible ${active ? "md:invisible" : ""}`}>{suivi.section}</span>}
                  </span>
                </span>
              </span>
            )}
            {!suivi && (
              <span className="flex items-center gap-2">
                <StatusDot s={s} fresh={fresh} fixe={active || side} />
                <span className="flex min-w-0 flex-1 items-center gap-1.5">
                  <span className="min-w-0 truncate text-[13px] leading-snug max-md:text-base">{label}</span>
                  {s.cto && <PetitEcran />}
                  {s.pinned && <span className="sr-only">, épinglé</span>}
                  {section && <span className={`ml-auto max-w-[50%] shrink-0 truncate pl-2 text-[11px] text-muted max-md:text-sm md:group-focus-within:invisible md:group-hover:invisible ${active ? "md:invisible" : ""}`}>{section}</span>}
                </span>
              </span>
            )}
            {/* Sous le nom : l'état s'il apprend quelque chose, le compte, et le titre entre homonymes. Rien à dire : pas de ligne. */}
            {!suivi && (
              <span className={`flex min-w-0 items-center gap-2 text-[11px] leading-tight text-muted empty:hidden max-md:text-sm ${hasDot ? "pl-4" : ""}`}>
                {dessous.etat && <span className={`min-w-0 truncate ${waiting ? "font-medium text-accent-text" : ""}`}>{dessous.etat}</span>}
                <MarqueCompte s={s} poste={poste} className="max-w-[60%] shrink-0" />
                {dessous.titre && <span className="min-w-0 truncate">{dessous.titre}</span>}
              </span>
            )}
          </button>
          <span className="pointer-events-none absolute top-1/2 right-2.5 -translate-y-1/2 max-md:right-4">
            {!suivi && <StateIcon s={s} />}
          </span>
          {suivi && relancable && (
            <RelancerQuota ids={[s.id]} className="absolute inset-y-0 right-2.5 text-[11px] font-medium max-md:right-3 max-md:text-sm">
              Relancer
            </RelancerQuota>
          )}
          {/* Le « … » de l'app Claude, sur la ligne survolée ou ouverte : renommer, à côté, épingler, archiver, supprimer. */}
          <span className={`absolute inset-y-0 ${suivi ? (relancable ? "right-16" : "right-1.5") : "right-7"} hidden items-center md:group-focus-within:flex md:group-hover:flex md:has-[[aria-expanded=true]]:flex ${active ? "md:flex" : ""}`}>
            <MoreMenu
              label={`Actions sur ${label} — ${s.title}`}
              className="grid h-6 w-6"
              items={[
                { label: "Renommer", icone: "renommer", run: startRename },
                ...(relancable ? [{ label: "Relancer", icone: "redemarrer" as const, run: () => void useStore.getState().resumeQuotaStopped([s.id]) }] : []),
                ...(s.kind === "chat" || ailleurs ? [] : [{ label: "Réglages de l'agent…", icone: "reglages" as const, run: () => useStore.getState().set({ sheet: "agent", reglagesAgent: { cwd: s.cwd, partie: null } }) }]),
                ...compte,
                ...(s.kind === "chat" || ailleurs ? [] : [entreeRedemarrer(s, label)]),
                ...(onBeside ? [{ label: side ? "Fermer la vue à côté" : "Ouvrir à côté", icone: side ? ("fermer" as const) : ("acote" as const), run: onBeside }] : []),
                { label: s.pinned ? "Désépingler" : "Épingler", icone: "epingler", run: () => (ailleurs ? ailleurs.epingler(s.id, !s.pinned) : void useStore.getState().pin(s.id, !s.pinned)) },
                // Une seule entrée « Déplacer vers › » avec sous-menu des sections + création inline.
                ...(s.kind === "chat"
                  ? []
                  : [
                      {
                        label: "Déplacer vers",
                        icone: "deplacer" as const,
                        submenu: [
                          ...sections.filter((x) => x.id !== s.sectionId).map((x) => ({ label: x.name, run: () => (ailleurs ? ailleurs.ranger(s.id, x.id) : void move(s.id, x.id)) })),
                          ...(s.sectionId ? [{ label: "Sortir de la section", icone: "sortir" as const, run: () => (ailleurs ? ailleurs.ranger(s.id, null) : void move(s.id, null)) }] : []),
                        ],
                        createAction: ailleurs ? undefined : {
                          label: "Nouvelle section",
                          placeholder: "Nom de la section…",
                          onCreate: async (secName: string) => {
                            const st = useStore.getState();
                            const err = await st.section("create", undefined, { name: secName });
                            if (err) {
                              st.set({ notice: err });
                              return;
                            }
                            const created = useStore.getState().sections.find((x) => x.name.toLowerCase() === secName.toLowerCase());
                            if (created) await move(s.id, created.id);
                          },
                        },
                      },
                    ]),
                // Rattacher sous une autre session (de n'importe quel agent) : elles deviennent mère et fille, et peuvent se parler.
                ...(s.kind === "chat" || !onAttach ? [] : [{ label: s.parentId ? "Rattacher à une autre session…" : "Rattacher à une session…", icone: "rattacher" as const, run: onAttach }]),
                ...(s.parentId ? [{ label: "Détacher de sa session mère", icone: "detacher" as const, run: () => (ailleurs ? ailleurs.detacher(s.id) : void attach(s.id, null)) }] : []),
                { label: s.archived ? "Ressortir des archives" : "Archiver", icone: s.archived ? "ressortir" : "archiver", run: () => (ailleurs ? ailleurs.archiver(s.id, !s.archived) : void useStore.getState().archive(s.id, !s.archived)) },
                { label: "Supprimer", icone: "supprimer", danger: true, confirm: "Supprimer pour de bon ?", run: onRemove },
              ]}
            />
          </span>
        </>
      )}
    </div>
  );
}

// ── le panneau des modifications ────────────────────────────────────────

function splitDiff(diff: string): { path: string; lines: string[] }[] {
  const files: { path: string; lines: string[] }[] = [];
  for (const l of diff.split("\n")) {
    if (l.startsWith("diff --git ")) {
      const m = l.match(/ b\/(.+)$/);
      files.push({ path: m ? m[1]! : l.slice(11), lines: [] });
    } else if (files.length && !/^(index |--- |\+\+\+ |new file|deleted file|similarity|rename |old mode|new mode)/.test(l)) {
      files[files.length - 1]!.lines.push(l);
    }
  }
  return files;
}

export function GitPanel({ sessionId, tick }: { sessionId: string; tick: number }) {
  const git = useStore((s) => s.git);
  const close = () => useStore.getState().set({ panel: railByDefault() });
  const [state, setState] = useState<GitState | null | "loading">("loading");
  useRelecture(sessionId, tick, () => git(sessionId), setState);
  const files = useMemo(() => (state && state !== "loading" ? splitDiff(state.diff) : []), [state]);
  // Un fichier cliqué dans l'onglet Git : on l'amène à l'écran.
  const vise = useDepot((s) => s.vise);
  const liste = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!vise || state === "loading") return;
    const el = [...(liste.current?.querySelectorAll<HTMLDetailsElement>("details[data-fichier]") ?? [])].find((d) => d.dataset.fichier === vise);
    if (el) {
      el.open = true;
      el.scrollIntoView({ block: "start" });
    }
    // Lu une fois : un fichier absent (diff coupé) ne fera pas sauter la liste plus tard.
    useDepot.setState({ vise: null });
  }, [vise, files, state]);
  return (
    <aside aria-label="Fichiers modifiés" className={`relative flex h-full w-full flex-col border-l border-line bg-bg pt-[env(safe-area-inset-top)] lg:shrink-0 ${LARGEUR_PANNEAU}`}>
      <PoigneePanneau />
      <RightPanelBar active="diff" onClose={() => useStore.getState().set({ panel: null })} />
      {state && state !== "loading" && state.repo && (
        <div className="flex items-center gap-3 border-b border-line/70 px-4 py-2 font-mono text-meta">
          <span className="text-ok">+{state.added}</span>
          <span className="text-bad">−{state.removed}</span>
          {state.branch && <span className="ml-auto truncate text-muted">{state.branch}</span>}
        </div>
      )}
      <div ref={liste} className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4">
        {state === "loading" && <p className="text-sm text-muted">Lecture…</p>}
        {state === null && <p className="text-sm text-bad">Impossible de lire l'état du dossier.</p>}
        {state && state !== "loading" && !state.repo && <p className="text-sm text-muted">Ce dossier n'est pas un dépôt git : rien à comparer.</p>}
        {state && state !== "loading" && state.repo && state.files.length === 0 && <p className="text-sm text-muted">Aucune modification en attente.</p>}
        {files.map((f) => (
          <details key={f.path} data-fichier={f.path} open className="rounded-xl border border-line">
            <summary className="cursor-pointer px-3 py-2 font-mono text-xs select-none">{f.path}</summary>
            <pre className="overflow-x-auto border-t border-line py-2 font-mono text-xs leading-[1.55]">
              {f.lines.map((l, i) => (
                <div key={i} className={`px-3 ${l.startsWith("+") ? "diff-add" : l.startsWith("-") ? "diff-del" : l.startsWith("@@") ? "text-muted" : ""}`}>
                  {l || " "}
                </div>
              ))}
            </pre>
          </details>
        ))}
      </div>
    </aside>
  );
}

// ── la palette ──────────────────────────────────────────────────────────

export function Palette({ onClose }: { onClose: () => void }) {
  const { sessions, projects, providers, select, set, search, start } = usePick("sessions", "projects", "providers", "select", "set", "search", "start");
  const ailleurs = usePalettePostes();
  const [q, setQ] = useState("");
  const [i, setI] = useState(0);
  // Au-delà des titres : ce qui s'est dit dans les conversations, cherché par le service après une courte pause.
  const [hits, setHits] = useState<SearchHit[]>([]);
  const [partiel, setPartiel] = useState(false);
  const [loin, setLoin] = useState<Awaited<ReturnType<typeof ailleurs.chercher>>>([]);
  useEffect(() => {
    const n = q.trim();
    if (n.length < 3) return setHits([]), setPartiel(false), setLoin([]);
    let stale = false;
    const t = setTimeout(() => {
      void search(n).then((r) => !stale && (setHits(r.hits), setPartiel(r.partiel)));
      void ailleurs.chercher(n).then((r) => !stale && setLoin(r));
    }, 250);
    return () => {
      stale = true;
      clearTimeout(t);
    };
  }, [q, search, ailleurs.cle]);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => input.current?.focus(), []);
  const items = useMemo(() => {
    const all: { label: string; hint: string; poste?: { nom: string; distant: boolean }; run: () => void }[] = [
      { label: "Nouvelle session", hint: "Code", run: () => start(false) },
      { label: "Nouvelle conversation", hint: "Sans projet", run: () => start(true) },
    ];
    for (const s of Object.values(sessions).sort((a, b) => b.updatedAt - a.updatedAt)) all.push({ label: s.title, hint: (s.kind === "chat" ? "Conversation · " : "") + PROVIDER[s.provider].name, poste: ailleurs.ici, run: () => select(s.id) });
    for (const x of ailleurs.sessions) all.push({ label: x.s.title, hint: PROVIDER[x.s.provider].name, poste: x.marque, run: () => void ouvrir(x.cle, x.s.id) });
    for (const p of providers.filter((x) => x.available)) all.push({ label: `Nouvelle session avec ${p.name}`, hint: "Fournisseur", run: () => (set({ draftProvider: p.id }), start(false)) });
    for (const p of projects) all.push({ label: `Ouvrir dans ${p.name}`, hint: "Dossier", run: () => (set({ draftCwd: p.path }), start(false)) });
    const n = q.trim().toLowerCase();
    const named = n ? all.filter((x) => (x.label + " " + x.hint + " " + (x.poste?.nom ?? "")).toLowerCase().includes(n)) : all;
    const said = hits.filter((h) => sessions[h.sessionId]).map((h) => ({ label: h.excerpt, hint: `${h.role === "user" ? "Toi" : "L'agent"} · ${sessions[h.sessionId]!.title}`, poste: ailleurs.ici, run: () => select(h.sessionId) }));
    const ditAilleurs = loin.flatMap((r) =>
      r.hits.flatMap((h) => {
        const x = ailleurs.sessions.find((y) => y.cle === r.cle && y.s.id === h.sessionId);
        return x ? [{ label: h.excerpt, hint: `${h.role === "user" ? "Toi" : "L'agent"} · ${x.s.title}`, poste: x.marque, run: () => void ouvrir(x.cle, h.sessionId) }] : [];
      }),
    );
    return [...named, ...said, ...ditAilleurs];
  }, [q, hits, loin, sessions, projects, providers, select, set, start, ailleurs]);
  useEffect(() => setI(0), [q]);
  const run = (k: number) => {
    items[k]?.run();
    onClose();
  };
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-black/30 p-4 pt-[12vh]" onMouseDown={onClose}>
      <div role="dialog" aria-label="Palette de commandes" className="w-full max-w-lg overflow-hidden rounded-2xl border border-line bg-raised shadow-2xl" onMouseDown={(e) => e.stopPropagation()}>
        <input
          ref={input}
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Escape") onClose();
            else if (e.key === "ArrowDown") (e.preventDefault(), setI((x) => Math.min(items.length - 1, x + 1)));
            else if (e.key === "ArrowUp") (e.preventDefault(), setI((x) => Math.max(0, x - 1)));
            else if (e.key === "Enter") run(i);
          }}
          placeholder="Session, dossier, fournisseur, ou un mot d'une conversation…"
          aria-label="Chercher"
          className="w-full border-b border-line bg-transparent px-4 py-3 outline-none placeholder:text-muted"
        />
        {/* Huit lignes entières de 36 px et la marge : jamais une ligne coupée au bas de la liste. */}
        <ul className="max-h-[calc(8*2.25rem+0.75rem)] snap-y scroll-py-1.5 overflow-x-hidden overflow-y-auto p-1.5">
          {items.length === 0 && !partiel && <li className="px-3 py-3 text-sm text-muted">Rien ne correspond.</li>}
          {(partiel || loin.some((r) => r.partiel)) && <li className="px-3 py-2 text-xs text-muted">HUD range encore les anciennes sessions : la recherche sera complète dans un instant.</li>}
          {items.map((x, k) => (
            <li key={k} className="snap-start">
              <button onClick={() => run(k)} onMouseEnter={() => setI(k)} className={`flex h-9 w-full items-center justify-between gap-3 rounded-lg px-3 py-2 text-left text-sm ${k === i ? "bg-surface" : ""}`}>
                <span className="truncate">{x.label}</span>
                <span className="flex max-w-[45%] shrink-0 items-center gap-2 text-xs text-muted">
                  {x.poste && <MarqueDePoste {...x.poste} className="max-w-32" />}
                  <span className="truncate">{x.hint}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

// ── la connexion ────────────────────────────────────────────────────────

export function Login() {
  const login = useStore((s) => s.login);
  const logo = useStore((s) => s.logo);
  const [token, setToken] = useState("");
  const [bad, setBad] = useState(false);
  const [busy, setBusy] = useState(false);
  return (
    <main className="grid h-full place-items-center p-6">
      <form
        className="w-full max-w-sm space-y-4"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setBad(!(await login(token.trim())));
          setBusy(false);
        }}
      >
        <h1>
          <HudWord logo={logo} height={40} />
        </h1>
        <p className="text-sm leading-relaxed text-muted">Colle le jeton d'accès du service. Il se trouve sur la machine qui héberge les agents, dans le dossier de données de HUD.</p>
        <input
          type="password"
          autoComplete="current-password"
          value={token}
          onChange={(e) => (setToken(e.target.value), setBad(false))}
          placeholder="Jeton d'accès"
          aria-label="Jeton d'accès"
          aria-invalid={bad}
          className="w-full rounded-xl border border-line bg-raised px-4 py-3 outline-none focus:border-muted/50"
        />
        {bad && (
          <p role="alert" className="text-sm text-bad">
            Ce jeton n'est pas le bon.
          </p>
        )}
        <button disabled={!token.trim() || busy} className="hud-btn-neon w-full rounded-xl px-4 py-3 font-medium">
          Entrer
        </button>
      </form>
    </main>
  );
}

/** Relancer un agent arrêté par son quota, ou plusieurs d'un coup : il reprend sa file, sinon son sujet. */
export function RelancerQuota({ ids, className, children }: { ids: string[]; className: string; children: ReactNode }) {
  const [busy, setBusy] = useState(false);
  return (
    <button
      type="button"
      disabled={busy}
      onClick={async () => {
        setBusy(true);
        await useStore.getState().resumeQuotaStopped(ids);
        setBusy(false);
      }}
      className={`${className} text-accent-text hover:text-ink disabled:opacity-40`}
    >
      {busy ? "Relance…" : children}
    </button>
  );
}
