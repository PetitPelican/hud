// Le panneau d'un fichier ouvert : à droite, à la place du Suivi, ou en plein écran. Une barre (Aperçu ou Code,
// titre et son menu, Copier, Plein écran, « … », Fermer) ; tout le reste des gestes est dans « … ».
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Md } from "./Thread.tsx";
import { AllerAFichier } from "./AllerAFichier.tsx";
import { ApercuMenu, POINTS, type Entree } from "./ApercuMenu.tsx";
import { Icone, LIGNE } from "./Menu.tsx";
import { EnvoiAvis, useAvis, useMontres } from "./Avis.tsx";
import { copier, MenuFichier } from "./MenuFichier.tsx";
import { D, M, Trait } from "./Pictos.tsx";
import { joindreFichier } from "../lib/brouillons.ts";
import { cleFichier } from "../lib/fil.ts";
import { fileSize, looksLike, type FileView } from "../lib/files.ts";
import { adresseFenetre } from "../lib/liens.ts";
import { bornePanneau, lisLargeur } from "../lib/largeur.ts";
import { CLE_LARGEUR_APERCU, livrable, sorte, titrePage, VAR_LARGEUR_APERCU } from "../lib/apercu-panneau.ts";
import { railByDefault, useFilCalme, usePick, useStore } from "../lib/store.ts";
import { cheminAbsolu, indentation, lireReglages, morceaux, sommaire, type Reglages } from "../lib/visionneuse.ts";

type State = { view: FileView } | { error: string };

const CLE_REGLAGES = "cockpit.visionneuse";

function lireReglagesGardes(): Reglages {
  try {
    return lireReglages(localStorage.getItem(CLE_REGLAGES));
  } catch {
    return lireReglages(null);
  }
}

const I = {
  oeil: "M1.5 8S4 3.5 8 3.5 14.5 8 14.5 8 12 12.5 8 12.5 1.5 8 1.5 8ZM8 6.2a1.8 1.8 0 1 0 0 3.6 1.8 1.8 0 0 0 0-3.6",
  code: "M5.5 4.5 2 8l3.5 3.5M10.5 4.5 14 8l-3.5 3.5",
  copie: "M5.5 5.5h8v8h-8zM10.5 5.5v-3h-8v8h3",
  cote: "M2.5 3h11v10h-11zM8.5 3v10",
  milieu: "M2.5 3h11v10h-11zM5 5.5h6v5H5z",
  plein: "M9.5 2.5h4v4M13.5 2.5 9 7M6.5 13.5h-4v-4M2.5 13.5 7 9",
  reduire: "M6 2.5V6H2.5M10 13.5V10h3.5M10 2.5V6h3.5M6 13.5V10H2.5",
  bas: "M4 6l4 4 4-4",
  tele: "M8 2.5v7.5M4.8 7 8 10.2 11.2 7M3 13.2h10",
  dossier: "M2 4.5h4.5L8 6h6v6.5H2z",
};

/** Le pictogramme d'un fichier dans le menu du titre. */
const picto = (path: string, plan: boolean): string => {
  if (plan) return D.read;
  const genre = looksLike(path);
  return genre === "page" ? D.page : genre === "image" ? D.image : D.file;
};

const nomDe = (path: string): string => path.split(/[\\/]/).pop() ?? path;

/** Les blancs d'une ligne, montrés par un point (espace) ou une flèche (tabulation), sans changer leur largeur. */
function Blancs({ s }: { s: string }) {
  return (
    <>
      {[...s].map((c, i) => (
        <span key={i} className="relative">
          {c}
          <span aria-hidden className={`pointer-events-none absolute top-0 select-none text-muted/50 ${c === "\t" ? "left-0" : "inset-x-0 text-center"}`}>
            {c === "\t" ? "→" : "·"}
          </span>
        </span>
      ))}
    </>
  );
}

function LigneSource({ texte, n, r }: { texte: string; n: number; r: Reglages }) {
  const rendre = (s: string): ReactNode => (r.espaces ? morceaux(s).map((m, i) => (m.blanc ? <Blancs key={i} s={m.s} /> : m.s)) : s);
  const { fin } = r.reperes ? indentation(texte, r.tabulation) : { fin: 0 };
  return (
    <div data-ligne={n} className="flex px-3 hover:bg-surface/60">
      <span className="w-10 shrink-0 select-none pr-3 text-right text-muted/45 tabular-nums">{n}</span>
      <span className={`min-w-0 flex-1 ${r.retour ? "whitespace-pre-wrap [overflow-wrap:anywhere]" : "whitespace-pre"}`}>
        {fin > 0 && (
          // Un trait fin à chaque arrêt de tabulation, sur la largeur du retrait.
          <span style={{ backgroundImage: `repeating-linear-gradient(to right, rgb(128 128 128 / 0.28) 0 1px, transparent 1px ${r.tabulation}ch)` }}>
            {rendre(texte.slice(0, fin))}
          </span>
        )}
        {rendre(texte.slice(fin)) || (fin > 0 ? null : " ")}
      </span>
    </div>
  );
}

/** La largeur gardée, posée sur la page : sans elle, le panneau prend 46 % de la fenêtre. */
function poseLargeur(px: number | null): void {
  if (px === null) document.documentElement.style.removeProperty(VAR_LARGEUR_APERCU);
  else document.documentElement.style.setProperty(VAR_LARGEUR_APERCU, `${bornePanneau(px, window.innerWidth)}px`);
}

/** Le bord gauche : glisser (ou les flèches) règle la largeur, double-clic la remet d'origine. */
function Poignee() {
  const [glisse, setGlisse] = useState(false);
  const garder = (px: number | null) => {
    poseLargeur(px);
    try {
      if (px === null) localStorage.removeItem(CLE_LARGEUR_APERCU);
      else localStorage.setItem(CLE_LARGEUR_APERCU, String(bornePanneau(px, window.innerWidth)));
    } catch {
      /* stockage fermé : la largeur vaut pour cette ouverture seulement */
    }
  };
  // Le bord droit du panneau : un autre panneau (l'arborescence) peut le suivre.
  const debut = (e: React.MouseEvent) => {
    e.preventDefault();
    const droite = e.currentTarget.parentElement!.getBoundingClientRect().right;
    setGlisse(true);
    const bouge = (ev: MouseEvent) => poseLargeur(droite - ev.clientX);
    const fin = (ev: MouseEvent) => {
      garder(droite - ev.clientX);
      setGlisse(false);
      window.removeEventListener("mousemove", bouge);
      window.removeEventListener("mouseup", fin);
    };
    window.addEventListener("mousemove", bouge);
    window.addEventListener("mouseup", fin);
  };
  return (
    <>
      {/* Pendant le glissement, le cadre de la page ne doit pas prendre la souris. */}
      {glisse && <div className="fixed inset-0 z-50 cursor-col-resize" />}
      <div
        role="separator"
        tabIndex={0}
        aria-orientation="vertical"
        aria-label="Ajuster la largeur de l'aperçu"
        title="Glisser pour ajuster la largeur (double-clic pour la largeur d'origine)"
        onMouseDown={debut}
        onDoubleClick={() => garder(null)}
        onKeyDown={(e) => {
          if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
          e.preventDefault();
          garder(e.currentTarget.parentElement!.getBoundingClientRect().width + (e.key === "ArrowLeft" ? 24 : -24));
        }}
        className="absolute inset-y-0 left-0 z-10 hidden w-1.5 -translate-x-1/2 cursor-col-resize transition-colors hover:bg-accent/50 focus-visible:bg-accent/50 focus-visible:outline-none lg:block"
      />
    </>
  );
}

const action = "grid h-8 w-8 shrink-0 place-items-center rounded-lg hover:bg-hover hover:text-ink focus-visible:outline-2 focus-visible:outline-accent aria-expanded:bg-hover aria-expanded:text-ink max-md:h-10 max-md:w-10";

/** `milieu` : posé sur la conversation ; `seul` : elle est masquée, le panneau prend la place qui reste. */
export function ApercuPanneau({ sessionId, tick, seul = false, milieu = false }: { sessionId: string; tick: number; seul?: boolean; milieu?: boolean }) {
  const { openFiles, activeFile, centerLayout, setCenterLayout, apercuPlein: plein, setApercuPlein, openFile, closeFile, closeAllFiles, file, revealFile, openInEditor, panel, set, sessions } = usePick("openFiles", "activeFile", "centerLayout", "setCenterLayout", "apercuPlein", "setApercuPlein", "openFile", "closeFile", "closeAllFiles", "file", "revealFile", "openInEditor", "panel", "set", "sessions");
  const { items, queued, notes } = useFilCalme(sessionId);
  const [lu, setLu] = useState<{ pour: string; r: State } | null>(null);
  const [source, setSource] = useState(false);
  const [turn, setTurn] = useState(0);
  const [ctxMenu, setCtxMenu] = useState<{ path: string; x: number; y: number } | null>(null);
  const [menu, setMenu] = useState<"titre" | "plus" | null>(null);
  const [aller, setAller] = useState(false);
  const [copie, setCopie] = useState(false);
  const [r, setR] = useState<Reglages>(lireReglagesGardes);
  const [titresVus, setTitresVus] = useState<{ niveau: number; titre: string; el: Element }[]>([]);
  const contenu = useRef<HTMLDivElement>(null);
  const boutonTitre = useRef<HTMLButtonElement>(null);
  const boutonPlus = useRef<HTMLButtonElement>(null);
  const fermerMenu = useCallback(() => setMenu(null), []);
  const cwd = sessions[sessionId]?.cwd ?? "";

  const regler = (patch: Partial<Reglages>) =>
    setR((cur) => {
      const next = { ...cur, ...patch };
      try {
        localStorage.setItem(CLE_REGLAGES, JSON.stringify(next));
      } catch {
        /* navigation privée : le réglage vaut pour la visite */
      }
      return next;
    });

  useLayoutEffect(() => {
    let gardee: number | null = null;
    try {
      gardee = lisLargeur(localStorage.getItem(CLE_LARGEUR_APERCU));
    } catch {
      /* stockage fermé : largeur d'origine */
    }
    poseLargeur(gardee);
  }, []);

  const state = lu && lu.pour === activeFile ? lu.r : null;
  useEffect(() => {
    if (!activeFile) return;
    let alive = true;
    // Un autre fichier se lit tout de suite ; le même, relu après un geste de l'agent, attend qu'il ait fini d'écrire.
    const wait = setTimeout(
      () =>
        void file(sessionId, activeFile).then((res) => {
          if (!alive) return;
          setLu({ pour: activeFile, r: res });
          setTurn((n) => n + 1);
        }),
      lu?.pour === activeFile ? 350 : 0,
    );
    return () => {
      alive = false;
      clearTimeout(wait);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionId, activeFile, tick, file]);

  const view = state && "view" in state ? state.view : null;

  // Chaque fichier s'ouvre dans son mode : une page HTML en aperçu ou en source selon le réglage, le reste en aperçu.
  const kindVu = view?.kind;
  useEffect(() => {
    if (kindVu) setSource(kindVu === "html" && !r.htmlApercu);
    setMenu(null);
    setCopie(false);
  }, [activeFile, kindVu, r.htmlApercu]);

  useEffect(() => {
    if (!copie) return;
    const t = setTimeout(() => setCopie(false), 1500);
    return () => clearTimeout(t);
  }, [copie]);

  // Ctrl+Maj+\ plein écran, Échap ferme le menu (ApercuMenu) puis le panneau, Ctrl+P aller à un fichier, Ctrl+Maj+Y l'arborescence.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const ctrl = e.ctrlKey || e.metaKey;
      if (ctrl && e.shiftKey && (e.key === "\\" || e.key === "|" || e.code === "Backslash")) {
        e.preventDefault();
        setApercuPlein(!useStore.getState().apercuPlein);
      } else if (ctrl && !e.shiftKey && !e.altKey && e.code === "KeyP") {
        e.preventDefault();
        setAller(true);
      } else if (ctrl && e.shiftKey && !e.altKey && e.code === "KeyY") {
        e.preventDefault();
        set({ panel: useStore.getState().panel === "files" ? railByDefault() : "files" });
      } else if (e.key === "Escape" && !e.defaultPrevented) {
        const el = e.target as HTMLElement | null;
        if (ctxMenu || aller || useStore.getState().sheet || el?.closest("input, textarea, [contenteditable=true], [role=menu], [role=listbox]") || document.querySelector("[role=dialog]")) return;
        e.preventDefault();
        closeAllFiles();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [ctxMenu, aller, set, setApercuPlein, closeAllFiles]);

  const montres = useMontres(sessionId, items, queued, notes);
  const montre = activeFile ? montres.get(cleFichier(activeFile, cwd)) : null;
  const avis = useAvis(montre, sessionId, montres);

  if (!activeFile || openFiles.length === 0) return null;

  const fiche = (p: string) => livrable(p, cwd, items);
  const actif = fiche(activeFile);
  const titre = actif.titre ?? (view?.kind === "html" ? titrePage(view.text ?? "") : null) ?? nomDe(activeFile);
  const laSorte = view ? sorte(view.kind, actif.planApprouve) : actif.planApprouve ? "Plan approuvé" : null;
  const rich = view?.kind === "html" || view?.kind === "markdown";
  const lisible = rich || view?.kind === "text";
  const enSource = view?.kind === "text" || (rich && source);
  const autreVue = view?.kind === "html" ? "Code" : "Texte brut";

  const openPopout = () => {
    if (!view) return;
    window.open(adresseFenetre(view.raw, view.kind), "_blank", "noopener,noreferrer,width=1200,height=840");
  };

  const octets = async (raw: string): Promise<Response> => {
    const rep = await fetch(raw);
    if (!rep.ok) throw new Error(rep.status === 413 ? "Fichier trop gros pour être lu en entier." : "Lecture du fichier impossible.");
    return rep;
  };

  // Tout le contenu : le texte reçu, ou le fichier entier quand seul son début a été montré.
  const copierContenu = async () => {
    if (!view) return;
    try {
      setCopie(await copier(view.truncated ? await (await octets(view.raw)).text() : (view.text ?? "")));
    } catch (e) {
      set({ notice: (e as Error).message });
    }
  };

  const telecharger = async () => {
    if (!view) return;
    try {
      const a = document.createElement("a");
      a.href = URL.createObjectURL(await (await octets(view.raw)).blob());
      a.download = view.name;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    } catch (e) {
      set({ notice: (e as Error).message });
    }
  };

  // Le sommaire : en source, les titres du texte et leur ligne ; en aperçu, les titres affichés.
  const lireTitres = () => {
    if (!enSource && contenu.current) {
      setTitresVus([...contenu.current.querySelectorAll("h1, h2, h3, h4, h5, h6")].map((el) => ({ niveau: Number(el.tagName[1]), titre: el.textContent ?? "", el })));
    }
  };
  const titres =
    view?.kind === "markdown" && enSource
      ? sommaire(view.text ?? "").map((t) => ({ niveau: t.niveau, titre: t.titre, aller: () => contenu.current?.querySelector(`[data-ligne="${t.ligne}"]`)?.scrollIntoView({ block: "start" }) }))
      : titresVus.map((t) => ({ niveau: t.niveau, titre: t.titre, aller: () => t.el.scrollIntoView({ block: "start" }) }));
  const haut = Math.min(...titres.map((t) => t.niveau), 6);

  const reglages: Entree[] = [
    ...(
      [
        ["retour", "Retour à la ligne automatique"],
        ["reperes", "Repères d'indentation"],
        ["espaces", "Afficher les espaces"],
        ["auDela", "Défilement au-delà de la fin"],
        ["htmlApercu", "Ouvrir le HTML en aperçu"],
      ] as const
    ).map(([k, label]): Entree => ({ label, coche: r[k], reste: true, run: () => regler({ [k]: !r[k] }) })),
    { sep: "tab" },
    ...([2, 4, 8] as const).map((t): Entree => ({ label: `Tabulation : ${t}`, coche: r.tabulation === t, choix: true, reste: true, run: () => regler({ tabulation: t }) })),
  ];

  const gestes: Entree[] = [
    ...(lisible ? [{ label: "Copier", icone: I.copie, seulTelephone: true, run: () => void copierContenu() } satisfies Entree] : []),
    ...(view
      ? [
          { label: "Télécharger", icone: I.tele, run: () => void telecharger() },
          { label: "Ouvrir dans une fenêtre", icone: M.ouvrir, run: openPopout },
        ]
      : []),
    { label: "Montrer dans le dossier", icone: I.dossier, run: () => void revealFile(sessionId, activeFile) },
    { sep: "fichier" },
    {
      label: "Copier le chemin",
      icone: M.copier,
      sub: [
        ...(cwd ? [{ label: "Chemin absolu", run: () => void copier(cheminAbsolu(cwd, activeFile)) }] : []),
        { label: "Chemin relatif", run: () => void copier(activeFile) },
        { label: "Nom du fichier", run: () => void copier(nomDe(activeFile)) },
      ],
    },
    { label: "Ouvrir dans VS Code", icone: I.code, run: () => void openInEditor(sessionId, activeFile) },
    {
      label: "Joindre comme contexte",
      icone: M.joindre,
      run: () => {
        joindreFichier(sessionId, activeFile);
        set({ joindre: { sessionId, path: activeFile, n: Date.now() } });
      },
    },
    { sep: "lecture" },
    ...(view?.kind === "markdown"
      ? [
          {
            label: "Sommaire",
            icone: D.read,
            ouvrir: lireTitres,
            sub: titres.length
              ? titres.map((t): Entree => ({ label: t.titre, retrait: (t.niveau - haut) * 12, run: t.aller }))
              : [{ note: "Aucun titre dans ce fichier." }],
          } satisfies Entree,
        ]
      : []),
    ...(lisible ? [{ label: "Lecture", icone: M.reglages, sub: reglages } satisfies Entree] : []),
    { label: "Accéder à un fichier…", icone: D.search, kbd: "Ctrl+P", run: () => setAller(true) },
    { label: panel === "files" ? "Masquer l'arborescence" : "Voir l'arborescence", icone: M.arborescence, kbd: "Ctrl+Maj+Y", run: () => set({ panel: panel === "files" ? railByDefault() : "files" }) },
    { label: "Afficher dans l'arborescence", icone: M.section, run: () => set({ panel: "files", arbo: { path: activeFile, n: Date.now() } }) },
    { label: "Réduire tous les dossiers", run: () => set({ arbo: { replier: true, n: Date.now() } }) },
    ...(openFiles.length > 1 ? [{ sep: "onglet" }, { label: "Fermer ce fichier", icone: M.fermer, run: () => closeFile(activeFile) }] : []),
    { sep: "chemin" },
    {
      note: (
        <>
          {view?.path ?? activeFile}
          {view && (
            <span className="block">
              {laSorte} · {fileSize(view.size)}
            </span>
          )}
        </>
      ),
    },
  ];

  const fichiers: Entree[] = openFiles.map((p) => {
    const f = fiche(p);
    return {
      label: p === activeFile ? titre : (f.titre ?? nomDe(p)),
      icone: picto(p, f.planApprouve),
      coche: p === activeFile,
      choix: true,
      run: () => openFile(p),
      contexte: (e: React.MouseEvent) => {
        e.preventDefault();
        e.stopPropagation();
        setMenu(null);
        setCtxMenu({ path: p, x: e.clientX, y: e.clientY });
      },
    };
  });

  const lines = view && enSource ? (view.text ?? "").split("\n") : null;
  const auDela = r.auDela && (lines !== null || (view?.kind === "markdown" && !source));

  return (
    <aside
      aria-label="Fichier ouvert"
      data-apercu={plein ? "plein" : milieu ? "milieu" : "droite"}
      className={
        plein
          ? "fixed inset-0 z-40 flex h-full w-full flex-col bg-bg pt-[env(safe-area-inset-top)]"
          : milieu
          ? "absolute inset-0 z-20 flex min-w-0 flex-col border-y border-line bg-bg"
          : `relative flex h-full min-w-0 flex-col border-line bg-bg pt-[env(safe-area-inset-top)] max-md:fixed max-md:inset-0 max-md:z-40 md:border-l ${
              seul ? "flex-1" : "flex-1 lg:w-[var(--apercu-w,46vw)] lg:max-w-[70vw] lg:min-w-[20rem] lg:flex-[0_1_auto]"
            }`
      }
    >
      {!plein && !seul && !milieu && <Poignee />}
      <div className="bar flex h-14 shrink-0 items-center gap-2.5 border-b border-line pr-3 pl-3.5 text-muted">
        {rich && (
          <div role="tablist" aria-label="Façon de montrer" className="flex shrink-0 rounded-[9px] bg-sel p-0.5">
            {[false, true].map((s) => (
              <button
                key={String(s)}
                type="button"
                role="tab"
                aria-selected={source === s}
                aria-label={s ? autreVue : "Aperçu"}
                title={s ? autreVue : "Aperçu"}
                onClick={() => setSource(s)}
                className={`grid h-7 w-8 place-items-center rounded-[7px] focus-visible:outline-2 focus-visible:outline-accent max-md:h-[34px] max-md:w-[38px] ${source === s ? "bg-raised text-ink shadow-[0_0_0_1px_var(--line)]" : "hover:text-ink"}`}
              >
                <Trait d={s ? I.code : I.oeil} />
              </button>
            ))}
          </div>
        )}
        <button
          ref={boutonTitre}
          type="button"
          aria-haspopup="menu"
          aria-expanded={menu === "titre"}
          aria-label={`Changer de fichier : ${titre}`}
          title={laSorte ? `${laSorte} : ${activeFile}` : activeFile}
          onClick={() => setMenu((m) => (m === "titre" ? null : "titre"))}
          onContextMenu={(e) => {
            e.preventDefault();
            e.stopPropagation();
            setMenu(null);
            setCtxMenu({ path: activeFile, x: e.clientX, y: e.clientY });
          }}
          className="flex h-8 min-w-0 items-center gap-[7px] rounded-lg px-2 text-sm font-medium text-ink hover:bg-hover focus-visible:outline-2 focus-visible:outline-accent aria-expanded:bg-hover max-md:h-10"
        >
          <span className="truncate">{titre}</span>
          <Trait d={I.bas} className="text-muted" />
        </button>
        <div className="ml-auto flex shrink-0 gap-0.5">
          {lisible && (
            <button type="button" onClick={() => void copierContenu()} aria-label={copie ? "Copié" : "Copier"} title={copie ? "Copié" : "Copier"} className={`${action} max-md:hidden`}>
              <Trait d={copie ? D.ok : I.copie} />
            </button>
          )}
          <button
            type="button"
            onClick={() => setCenterLayout(centerLayout === "milieu" ? "droite" : "milieu")}
            aria-label={centerLayout === "milieu" ? "À côté de la conversation" : "Au milieu"}
            title={centerLayout === "milieu" ? "À côté de la conversation" : "Au milieu, sur la conversation"}
            className={`${action} max-lg:hidden`}
          >
            <Trait d={centerLayout === "milieu" ? I.cote : I.milieu} />
          </button>
          <button
            type="button"
            onClick={() => setApercuPlein(!plein)}
            aria-label={plein ? "Quitter le plein écran" : "Plein écran"}
            aria-pressed={plein}
            title={`${plein ? "Quitter le plein écran" : "Plein écran"} (Ctrl+Maj+\\)`}
            className={`${action} max-md:hidden`}
          >
            <Trait d={plein ? I.reduire : I.plein} />
          </button>
          <button ref={boutonPlus} type="button" onClick={() => setMenu((m) => (m === "plus" ? null : "plus"))} aria-label="Plus" title="Plus" aria-haspopup="menu" aria-expanded={menu === "plus"} className={action}>
            <Trait d={POINTS} trait={2.4} />
          </button>
          <button type="button" onClick={closeAllFiles} aria-label="Fermer" title="Fermer (Échap)" className={action}>
            <Trait d={D.non} />
          </button>
        </div>
      </div>

      {menu === "titre" && <ApercuMenu label="Fichiers ouverts" ancre={boutonTitre} entrees={fichiers} fermer={fermerMenu} />}
      {menu === "plus" && <ApercuMenu label="Plus d'options" ancre={boutonPlus} entrees={gestes} fermer={fermerMenu} />}

      {ctxMenu && (
        <MenuFichier sessionId={sessionId} path={ctxMenu.path} x={ctxMenu.x} y={ctxMenu.y} fermer={() => setCtxMenu(null)} dansArborescence={() => set({ panel: "files", arbo: { path: ctxMenu.path, n: Date.now() } })}>
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              closeFile(ctxMenu.path);
              setCtxMenu(null);
            }}
            className={`${LIGNE} rounded-lg py-1.5 pr-2.5 text-ink`}
          >
            <Icone nom="fermer" />
            Fermer ce fichier
          </button>
        </MenuFichier>
      )}

      {aller && <AllerAFichier sessionId={sessionId} fermer={() => setAller(false)} />}

      <div ref={contenu} className="min-h-0 flex-1 overflow-auto" style={auDela ? { containerType: "size" } : undefined}>
        {state === null && <p className="p-4 text-sm text-muted">Lecture…</p>}
        {state && "error" in state && <p className="p-4 text-sm text-bad">{state.error}</p>}
        {view && view.kind === "html" && !source && (
          // Isolé : la page n'a ni l'origine du cockpit ni son témoin de connexion. Fond blanc, comme dans un navigateur.
          <iframe key={turn} title={view.name} src={view.raw} sandbox="allow-scripts allow-forms allow-modals" referrerPolicy="no-referrer" className="block h-full w-full border-0 bg-white" />
        )}
        {view && view.kind === "markdown" && !source && (
          <div className="mx-auto max-w-[640px] px-7 py-8 max-md:px-5 max-md:py-6">
            <Md text={view.text ?? ""} />
          </div>
        )}
        {lines && (
          <div className={`min-h-full py-[18px] font-mono text-[12.5px] leading-[1.65] ${r.retour ? "" : "w-max min-w-full"}`} style={{ tabSize: r.tabulation }}>
            {lines.map((ln, idx) => (
              <LigneSource key={idx} texte={ln} n={idx + 1} r={r} />
            ))}
          </div>
        )}
        {view && view.truncated && (view.kind === "text" || source || view.kind === "markdown") && (
          <p className="border-t border-line px-4 py-2 text-meta text-muted">Le fichier est plus long : seul son début est montré ici.</p>
        )}
        {auDela && <div aria-hidden style={{ height: "calc(100cqh - 3rem)" }} />}
        {view && view.kind === "image" && (
          <div className="grid min-h-full place-items-center p-4">
            <img key={turn} src={view.raw} alt={view.name} className="max-h-full max-w-full rounded-lg border border-line bg-white" />
          </div>
        )}
        {view && (view.kind === "pdf" || view.kind === "binary") && (
          <div className="p-5 text-sm">
            <p className="text-muted">{view.kind === "pdf" ? "Un PDF ne s'affiche pas ici." : "Ce fichier binaire n'a pas d'aperçu texte."}</p>
            <button type="button" onClick={openPopout} className="hud-btn-neon mt-3 rounded-lg px-3 py-1.5 text-xs font-medium">
              Ouvrir dans une fenêtre
            </button>
          </div>
        )}
      </div>
      {/* Les mêmes boutons que sur la carte, une fois regardé. */}
      {avis && (avis.gestes || avis.mot) && (
        <footer className="@container flex shrink-0 flex-col gap-2 border-t border-line px-4 pt-3 pb-[max(12px,env(safe-area-inset-bottom))] doigt:[&_form_button]:flex-1">
          <div className="flex">{avis.mot ?? avis.gestes}</div>
          {/* Au téléphone l'aperçu couvre le fil : la ligne d'envoi vient ici, et l'envoi ramène au fil. */}
          {montre && sessionId && <EnvoiAvis sid={sessionId} reponse={montre.reponse} apercu={{ tous: montres, parti: closeAllFiles }} />}
        </footer>
      )}
    </aside>
  );
}
