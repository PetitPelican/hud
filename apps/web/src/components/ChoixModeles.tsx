// Le menu des longues listes de modèles (note de Designer, 28/12) : un seul panneau avec sa recherche, ses groupes
// qui se plient, l'étoile des favoris et l'effort du modèle en cours. Au téléphone, une feuille depuis le bas.
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type KeyboardEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { usePick, useStore } from "../lib/store.ts";
import { checkedModel, costly, defaultEffortLabel, effortName, isEffort, isOrchestrator, splitModels, toggle } from "../lib/reglages.ts";
import { couper, groupes, serviceCourt, type Groupe, type Ligne } from "../lib/modeles.ts";
import { changerFavori, useModeles } from "../lib/modeles-service.ts";
import { NOM } from "./Marque.tsx";
import { D, M, Trait } from "./Pictos.tsx";
import type { SessionOption, SessionSummary } from "../../../../packages/protocol/src/index.ts";

const ETROIT = "(max-width: 767px)";
const useEtroit = () =>
  useSyncExternalStore(
    (f) => {
      const m = window.matchMedia(ETROIT);
      m.addEventListener("change", f);
      return () => m.removeEventListener("change", f);
    },
    () => window.matchMedia(ETROIT).matches,
  );

type At = { left: number; width: number; bottom: number; maxHeight: number };
/** L'effort tient sur une ligne. */
const LARGEUR = 460;
const placer = (btn: HTMLElement): At => {
  const r = btn.getBoundingClientRect();
  const width = Math.min(LARGEUR, window.innerWidth - 16);
  return { left: Math.max(8, Math.min(r.left, window.innerWidth - width - 8)), width, bottom: window.innerHeight - r.top + 6, maxHeight: Math.max(220, Math.min(560, r.top - 16)) };
};

/** L'effort que la session annonce, à choix : le menu le porte en bas, la barre n'a plus son bouton. */
export const effortDuMenu = (session: SessionSummary) => session.options.find((o) => isEffort(o) && o.choices.length > 1);

/** Ce que l'agent règle en plus de l'effort (Ultracode, mode rapide…) : dans le menu du modèle, jamais un bouton à part (l'humain, 30/12/2026). */
export const autresReglages = (session: SessionSummary) => session.options.filter((o) => !isEffort(o) && o.choices.length > 1);

/** Sur le bouton du modèle : un point quand l'un d'eux est allumé, sans quoi rien ne le dirait menu fermé. */
export function PointReglages({ session }: { session: SessionSummary }) {
  const on = autresReglages(session).filter((o) => o.value === toggle(o)?.on);
  if (!on.length) return null;
  const dit = on.map((o) => o.name).join(", ") + " activé";
  return <span role="img" aria-label={dit} title={dit} className="h-1.5 w-1.5 shrink-0 rounded-full bg-live" />;
}

const LIGNE_REGLAGE = "flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left text-sm hover:bg-hover focus-visible:bg-hover focus-visible:outline-none pointer-coarse:min-h-11";
/** Leurs lignes : un interrupteur pour un marche/arrêt, sinon ses choix, repliés sous celui en cours : un paquet peut en apporter dix. */
export function LignesReglages({ session, dansMenu }: { session: SessionSummary; /** Dans un menu, et non dans le panneau, qui est un dialogue. */ dansMenu?: boolean }) {
  const setOption = useStore((s) => s.setOption);
  const [deplie, setDeplie] = useState<string | null>(null);
  const ligne = (o: SessionOption) => {
    const t = toggle(o);
    if (t) {
      const on = o.value === t.on;
      return (
        <button key={o.id} type="button" role={dansMenu ? "menuitemcheckbox" : "switch"} aria-checked={on} data-item onClick={() => setOption(o.id, on ? t.off : t.on)} className={LIGNE_REGLAGE}>
          <span className="flex-1">{o.name}</span>
          <span className={`relative h-5 w-9 shrink-0 rounded-full transition-colors ${on ? "bg-live" : "bg-line"}`} aria-hidden>
            <span className={`absolute top-0.5 h-4 w-4 rounded-full bg-white shadow transition-[left] ${on ? "left-[1.125rem]" : "left-0.5"}`} />
          </span>
        </button>
      );
    }
    return (
      <div key={o.id} role={dansMenu ? "group" : "radiogroup"} aria-label={o.name}>
        <button type="button" role={dansMenu ? "menuitem" : undefined} aria-expanded={deplie === o.id} data-item onClick={() => setDeplie(deplie === o.id ? null : o.id)} className={LIGNE_REGLAGE}>
          <span className="shrink-0">{o.name}</span>
          <span className="min-w-0 flex-1 truncate text-right text-muted">{o.choices.find((c) => c.id === o.value)?.name}</span>
          <Trait d={D.droite} taille={11} className={`text-muted transition-transform motion-reduce:transition-none ${deplie === o.id ? "rotate-90" : ""}`} />
        </button>
        {deplie === o.id && o.choices.map((c) => (
          <button key={c.id} type="button" role={dansMenu ? "menuitemradio" : "radio"} aria-checked={c.id === o.value} data-item onClick={() => c.id !== o.value && setOption(o.id, c.id)} className={LIGNE_REGLAGE}>
            <span className="flex-1">{c.name}</span>
            {c.id === o.value && <Trait d={D.ok} trait={2.1} className="text-live" />}
          </button>
        ))}
      </div>
    );
  };
  return <>{autresReglages(session).map(ligne)}</>;
}

/**
 * Le bouton de la barre et son panneau. `pied` : une dernière ligne sous l'effort, posée par qui appelle
 * (elle reçoit de quoi fermer le menu).
 */
export function ChoixModeles({ session, disabled, pied }: { session: SessionSummary; disabled: boolean; pied?: (fermer: () => void) => ReactNode }) {
  const [ouvert, setOuvert] = useState(false);
  const btn = useRef<HTMLButtonElement>(null);
  const { label } = splitModels(session.models, session.model);
  const nom = label ? couper(label).nom : "Modèle";
  const effort = effortDuMenu(session);
  const niveau = effort?.choices.find((c) => c.id === effort.value);
  const dit = niveau && niveau.id !== "default" ? effortName(niveau) : null;
  const fermer = () => {
    setOuvert(false);
    btn.current?.focus();
  };
  return (
    <>
      <button
        ref={btn}
        type="button"
        disabled={disabled}
        onClick={() => (ouvert ? fermer() : setOuvert(true))}
        title="Modèle"
        aria-label={`Modèle : ${nom}${dit ? `, effort ${dit}` : ""}`}
        aria-haspopup="dialog"
        aria-expanded={ouvert}
        className={`flex max-w-full min-w-0 items-center gap-1.5 rounded-md px-2 py-1 text-meta text-ink whitespace-nowrap hover:bg-hover disabled:opacity-50 pointer-coarse:min-h-11 ${ouvert ? "bg-hover" : ""}`}
      >
        <span className="truncate font-medium">{nom}</span>
        {dit && <span className="shrink-0 text-muted">{dit}</span>}
        <PointReglages session={session} />
        <Trait d={D.droite} taille={12} className="rotate-90 text-muted" />
      </button>
      {ouvert && btn.current && createPortal(<Panneau session={session} bouton={btn.current} fermer={fermer} pied={pied?.(fermer)} />, document.body)}
    </>
  );
}

/** La ligne visée se reconnaît à son groupe et à son modèle : un même modèle peut être dans deux groupes. */
const cle = (g: Groupe, l: Ligne) => `${g.id}|${l.id}`;

function Panneau({ session, bouton, fermer, pied }: { session: SessionSummary; bouton: HTMLElement; fermer: () => void; pied?: ReactNode }) {
  const { setModel, setOption } = usePick("setModel", "setOption");
  const etat = useModeles((s) => s.etat);
  const hote = useStore((s) => s.activeHostId);
  const etroit = useEtroit();
  const [cherche, setCherche] = useState("");
  const [at, setAt] = useState(() => placer(bouton));
  const [vise, setVise] = useState<string | null>(null);
  /** Ouverts ici seulement : ces groupes repartent repliés à la prochaine ouverture du menu. */
  const [passagers, setPassagers] = useState<Record<string, boolean>>({});
  const panneau = useRef<HTMLDivElement>(null);
  const champ = useRef<HTMLInputElement>(null);
  /** L'étoile cliquée change de groupe : la main la suit, sinon elle tombe hors du menu. */
  const suivre = useRef<string | null>(null);

  const { byDefault } = splitModels(session.models, session.model);
  const courant = checkedModel(session.model, byDefault);
  const liste = groupes({ models: session.models, provider: session.provider, agent: NOM[session.provider], prefs: etat, usage: etat?.usage ?? [], courant, parDefaut: byDefault, cherche });
  const enRecherche = liste[0]?.id === "resultats";
  const estOuvert = (g: Groupe) => enRecherche || ((g.passager ? passagers : etat?.plis)?.[g.id] ?? g.ouvert);
  const plier = (g: Groupe, o: boolean) => (g.passager ? setPassagers((p) => ({ ...p, [g.id]: o })) : void useModeles.getState().changer({ pli: { groupe: g.id, ouvert: o } }));
  const rangs = liste.filter(estOuvert).flatMap((g) => g.lignes.map((l) => ({ k: cle(g, l), l })));
  // Sans ligne visée, ou visant une ligne partie : le modèle en cours, sinon la première.
  const visee = rangs.find((r) => r.k === vise) ?? rangs.find((r) => vise?.endsWith(`|${r.l.id}`)) ?? (enRecherche ? rangs[0] : (rangs.find((r) => r.l.id === courant) ?? rangs[0]));
  const effort = effortDuMenu(session);

  const element = (k: string, quoi: "ligne" | "etoile") => [...(panneau.current?.querySelectorAll<HTMLElement>(`[data-${quoi}]`) ?? [])].find((e) => e.getAttribute(`data-${quoi}`) === k);
  const montrer = (k: string) => element(k, "ligne")?.scrollIntoView({ block: "nearest" });

  useEffect(() => void useModeles.getState().lire(), [hote]);
  // La main entre à l'ouverture : dans la recherche à l'ordinateur ; au téléphone sur le panneau, sans faire monter le clavier.
  useLayoutEffect(() => {
    if (etroit) panneau.current?.focus();
    else champ.current?.focus();
  }, []);
  // Le modèle en cours est montré à l'ouverture, et encore quand les groupes arrivent du service.
  useLayoutEffect(() => {
    if (visee) montrer(visee.k);
  }, [etat === null]);
  useLayoutEffect(() => {
    const id = suivre.current;
    if (id === null || panneau.current?.contains(document.activeElement)) return;
    const r = rangs.find((x) => x.l.id === id);
    if (r) element(r.k, "etoile")?.focus();
    else champ.current?.focus();
  });
  // Le clavier d'un téléphone redimensionne la fenêtre : le menu se replace, il ne se ferme pas.
  useEffect(() => {
    const replacer = () => setAt(placer(bouton));
    window.addEventListener("resize", replacer);
    return () => window.removeEventListener("resize", replacer);
  }, [bouton]);

  const choisir = (id: string) => {
    fermer();
    if (id !== courant) setModel(id);
  };

  const viser = (pas: number, depuisEtoile: boolean) => {
    if (!rangs.length) return;
    const i = rangs.findIndex((r) => r.k === visee?.k);
    const r = rangs[(i + pas + rangs.length) % rangs.length]!;
    setVise(r.k);
    montrer(r.k);
    if (depuisEtoile) element(r.k, "etoile")?.focus();
  };

  const clavier = (e: KeyboardEvent) => {
    const cible = e.target as HTMLElement;
    suivre.current = null;
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      return fermer();
    }
    const dansListe = cible === champ.current || cible === panneau.current || cible.hasAttribute("data-etoile") || cible.hasAttribute("data-ligne");
    if ((e.key === "ArrowDown" || e.key === "ArrowUp") && dansListe) {
      e.preventDefault();
      return viser(e.key === "ArrowDown" ? 1 : -1, cible.hasAttribute("data-etoile"));
    }
    if (e.key === "Enter" && (cible === champ.current || cible === panneau.current)) {
      e.preventDefault();
      if (visee) choisir(visee.l.id);
      return;
    }
    if (e.key !== "Tab") return;
    if (cible === champ.current && !e.shiftKey && visee) {
      e.preventDefault();
      return element(visee.k, "etoile")?.focus();
    }
    // Sortir du menu au clavier le ferme et rend la main à son bouton.
    const atteints = [...panneau.current!.querySelectorAll<HTMLElement>("input, button")].filter((x) => x.tabIndex >= 0);
    if (cible === (e.shiftKey ? atteints[0] : atteints.at(-1))) {
      e.preventDefault();
      fermer();
    }
  };

  return (
    <>
      <div className={`fixed inset-0 z-40 ${etroit ? "bg-black/40" : ""}`} onMouseDown={(e) => (e.preventDefault(), fermer())} />
      <div
        ref={panneau}
        role="dialog"
        aria-label="Choisir un modèle"
        tabIndex={-1}
        onKeyDown={clavier}
        style={etroit ? undefined : at}
        className={`fixed z-50 flex flex-col overflow-hidden border border-line bg-raised text-ink shadow-xl outline-none ${etroit ? "inset-x-0 bottom-0 max-h-[82dvh] rounded-t-[20px] pb-[max(14px,env(safe-area-inset-bottom))]" : "rounded-[14px]"}`}
      >
        {etroit && <span aria-hidden className="mx-auto mt-2 mb-1 h-1 w-9 shrink-0 rounded-full bg-line" />}
        <label className="flex h-[46px] shrink-0 items-center gap-2.5 border-b border-line px-3.5 text-muted focus-within:border-live">
          <Trait d={D.search} />
          <input
            ref={champ}
            value={cherche}
            onChange={(e) => {
              setCherche(e.target.value);
              setVise(null);
              panneau.current?.querySelector("[data-groupes]")?.scrollTo({ top: 0 });
            }}
            placeholder="Chercher un modèle"
            aria-label="Chercher un modèle"
            aria-activedescendant={visee ? `modele-${visee.k}` : undefined}
            autoComplete="off"
            spellCheck={false}
            className="h-full min-w-0 flex-1 bg-transparent text-sm text-ink outline-none placeholder:text-muted max-md:text-base"
          />
        </label>
        <div data-groupes className="min-h-28 flex-1 overflow-x-hidden overflow-y-auto p-1.5 [scrollbar-width:thin]">
          {liste.map((g) => {
            const deplie = estOuvert(g);
            return (
              <div key={g.id} role="group" aria-label={g.titre} className="not-first:mt-1">
                {!enRecherche && (
                  <button
                    type="button"
                    aria-expanded={deplie}
                    onClick={() => plier(g, !deplie)}
                    className="flex h-8 w-full items-center gap-[7px] rounded-lg px-2.5 text-left text-meta text-muted hover:text-ink focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-live max-md:h-10"
                  >
                    <Trait d={D.droite} taille={11} className={`transition-transform motion-reduce:transition-none ${deplie ? "rotate-90" : ""}`} />
                    <span className="min-w-0 truncate">{g.titre}</span>
                    <span className="ml-auto tabular-nums">{g.lignes.length}</span>
                  </button>
                )}
                {deplie &&
                  g.lignes.map((l) => {
                    const k = cle(g, l);
                    const ici = k === visee?.k;
                    const choix = session.models.find((m) => m.id === l.id);
                    const geste = l.favori ? "Retirer des favoris" : "Mettre en favori";
                    return (
                      <div key={l.id} onMouseMove={() => !ici && setVise(k)} className={`group flex items-center rounded-[9px] ${ici ? "bg-sel" : ""}`}>
                        <button
                          type="button"
                          id={`modele-${k}`}
                          data-ligne={k}
                          tabIndex={-1}
                          aria-pressed={l.id === courant}
                          onClick={() => choisir(l.id)}
                          title={[l.nom, l.service, l.description && l.description !== choix?.name ? l.description : null].filter(Boolean).join(", ")}
                          className="flex h-9 min-w-0 flex-1 items-center gap-2 rounded-[9px] pr-1.5 pl-2.5 text-left text-sm focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-live max-md:h-[46px] max-md:text-[15px]"
                        >
                          <span className="min-w-0 truncate font-medium">{l.nom}</span>
                          {g.dit && l.service && <span className="shrink-0 text-meta text-muted">{serviceCourt(l.service, NOM[session.provider])}</span>}
                          {l.id === byDefault && <span className="shrink-0 rounded-md bg-hover px-1.5 py-0.5 text-2xs font-medium text-muted">Par défaut</span>}
                          {choix && isOrchestrator(choix) && <span className="shrink-0 rounded-md bg-hover px-1.5 py-0.5 text-2xs font-medium text-muted">Orchestrateur</span>}
                          {l.id === courant && <Trait d={D.ok} trait={2.1} className="ml-auto text-live" />}
                        </button>
                        <button
                          type="button"
                          data-etoile={k}
                          disabled={!etat}
                          tabIndex={ici ? 0 : -1}
                          aria-pressed={l.favori}
                          aria-label={`${geste} : ${l.nom}`}
                          title={geste}
                          onFocus={() => setVise(k)}
                          onClick={() => {
                            suivre.current = l.id;
                            void changerFavori(session.provider, l.id, !l.favori);
                          }}
                          className={`grid h-9 w-[34px] shrink-0 place-items-center rounded-[9px] focus-visible:opacity-100 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-live max-md:h-[46px] max-md:w-[46px] max-md:opacity-100 pointer-coarse:opacity-100 ${l.favori ? "text-accent-text opacity-100" : `text-muted hover:text-ink ${ici ? "opacity-100" : "opacity-0 group-hover:opacity-100"}`}`}
                        >
                          <Trait d={l.favori ? M.favorite : M.favori} plein={l.favori} />
                        </button>
                      </div>
                    );
                  })}
              </div>
            );
          })}
          {enRecherche && !rangs.length && <p className="px-3 pt-4 pb-5 text-center text-meta text-muted">Aucun modèle à ce nom.</p>}
        </div>
        {effort && (
          <div className="flex shrink-0 items-center gap-2.5 border-t border-line p-2.5 text-meta max-md:flex-col max-md:items-stretch max-md:gap-2 max-md:px-3">
            <span className="pl-1 text-muted">Effort</span>
            <div
              role="radiogroup"
              aria-label="Effort"
              className="flex min-w-0 flex-1 gap-0.5 max-[360px]:gap-0 rounded-[10px] border border-line bg-surface p-0.5"
              onKeyDown={(e) => {
                const pas = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
                if (!pas) return;
                e.preventDefault();
                const tous = [...e.currentTarget.querySelectorAll<HTMLElement>("button")];
                tous[(tous.indexOf(e.target as HTMLElement) + pas + tous.length) % tous.length]?.focus();
              }}
            >
              {effort.choices.map((c) => {
                const coche = c.id === effort.value;
                return (
                  <button
                    key={c.id}
                    type="button"
                    role="radio"
                    aria-checked={coche}
                    title={c.id === "default" ? defaultEffortLabel(session.effortSeen) : costly(c) ? `${effortName(c)} : consomme beaucoup plus` : effortName(c)}
                    onClick={() => !coche && setOption(effort.id, c.id)}
                    className={`h-[26px] flex-1 rounded-[7px] px-1.5 text-center whitespace-nowrap max-[360px]:px-0.5 max-[360px]:text-xs focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-live max-md:h-9 ${coche ? "bg-sel font-medium text-ink" : "text-muted hover:text-ink"}`}
                  >
                    {c.id === "default" ? "Par défaut" : effortName(c)}
                  </button>
                );
              })}
            </div>
          </div>
        )}
        {autresReglages(session).length > 0 && (
          <div className="min-h-12 overflow-y-auto border-t border-line p-1.5 [scrollbar-width:thin]">
            <LignesReglages session={session} />
          </div>
        )}
        {pied}
      </div>
    </>
  );
}
