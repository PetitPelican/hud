// Les pièces communes aux pages de l'Atelier (forme de Designer, lot 2) : la tête d'une page,
// une liste, une ligne, un bouton, un interrupteur, et l'exécution du geste d'un point.
import { useEffect, useState, type ReactNode } from "react";
import { PAGES, type Entree, type Fait, type Point, type Ton } from "../lib/atelier.ts";
import { useStore } from "../lib/store.ts";

export const DISCRET =
  "inline-flex shrink-0 items-center justify-center whitespace-nowrap rounded-full border border-line bg-surface px-3 py-1.5 text-[13px] hover:bg-hover disabled:opacity-50 max-md:min-h-10 max-md:px-4 max-md:text-sm";
export const PLEIN =
  "inline-flex shrink-0 items-center justify-center whitespace-nowrap rounded-full bg-ink px-[15px] py-[7px] text-[13px] font-medium text-bg hover:opacity-90 disabled:opacity-50 max-md:min-h-10 max-md:text-sm";

const POINT: Record<"bad" | "accent" | "muted" | "ok", string> = { bad: "bg-bad", accent: "bg-accent", ok: "bg-ok", muted: "bg-muted" };
export function Rond({ ton }: { ton: keyof typeof POINT }) {
  return <span aria-hidden className={`h-2 w-2 shrink-0 rounded-full ${POINT[ton]}`} />;
}

export function Coche() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden className="shrink-0 text-ok">
      <path d="m5 12.5 4.5 4.5L19 7.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** Ce qui précède un point : une pastille, un cercle qui tourne pendant le travail, une coche quand c'est fait. */
function Signe({ ton }: { ton: Ton }) {
  if (ton !== "cours" && ton !== "fait") return <Rond ton={ton} />;
  return <span className="-mx-1 grid w-4 shrink-0 place-items-center">{ton === "fait" ? <Coche /> : <span aria-hidden className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-line border-t-ink" />}</span>;
}

export function Chevron({ retour = false, className = "" }: { retour?: boolean; className?: string }) {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" aria-hidden className={`shrink-0 ${className}`}>
      <path d={retour ? "m15 6-6 6 6 6" : "m9 6 6 6-6 6"} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** Ouvre une page de l'Atelier ; au téléphone, le sommaire lui laisse l'écran. */
export function ouvrirPage(entree: Entree, agent?: Parameters<ReturnType<typeof useStore.getState>["set"]>[0]["atelierAgent"]): void {
  const st = useStore.getState();
  // La page de l'agent, ouverte en fenêtre au-dessus de sa session : on y reste ; une autre page mène à l'Atelier.
  if (st.sheet === "agent") {
    if (entree === "agent") return st.set({ reglagesAgent: agent ?? null });
    st.set({ sheet: null, tab: "atelier" });
  }
  useStore.getState().set({ atelierEntree: entree, ...(agent !== undefined ? { atelierAgent: agent } : {}), ...(window.innerWidth < 768 ? { sidebar: false } : {}) });
}

/** Le retour à la page d'où l'on vient : au-dessus du titre sur PC, dans la barre au téléphone. */
export function Retour({ vers, nom, onClick, className = "" }: { vers: Entree; nom?: string; onClick?: () => void; className?: string }) {
  return (
    <button type="button" onClick={onClick ?? (() => ouvrirPage(vers))} className={`-ml-1 inline-flex min-h-6 min-w-0 items-center gap-1 text-[13px] text-muted hover:text-ink max-md:min-h-11 max-md:text-[15px] max-md:text-accent-text ${className}`}>
      <Chevron retour />
      <span className="truncate">{nom ?? PAGES[vers].titre}</span>
    </button>
  );
}

export function Tete({ titre, phrase, geste, retour }: { titre: string; phrase?: ReactNode; geste?: ReactNode; retour?: ReactNode }) {
  return (
    <header>
      {retour && <div className="mb-1.5 max-md:hidden">{retour}</div>}
      <div className="flex items-center gap-x-5 gap-y-3 max-md:flex-col max-md:items-stretch">
        <div className="min-w-0 flex-1">
          <h1 className="text-[20px] font-semibold tracking-[-0.015em] [overflow-wrap:anywhere] max-md:text-[24px]">{titre}</h1>
          {phrase && <p className="text-sm text-muted">{phrase}</p>}
        </div>
        {geste}
      </div>
    </header>
  );
}

export function Bloc({ titre, n, children, className = "" }: { titre?: string; n?: number; children: ReactNode; className?: string }) {
  return (
    <section className={`mt-5 ${className}`}>
      {titre && (
        <h2 className="mx-1 mb-[7px] flex gap-[7px] text-[13px] font-medium text-muted">
          {titre}
          {n !== undefined && <span className="text-ink tabular-nums">{n}</span>}
        </h2>
      )}
      {children}
    </section>
  );
}

export function Liste({ children }: { children: ReactNode }) {
  return <div className="atv-liste">{children}</div>;
}

type LigneProps = {
  titre: ReactNode;
  phrase?: ReactNode;
  avant?: ReactNode;
  /** Le geste à droite. Au téléphone, `dessous` le met sous le texte : un bouton n'écrase pas la phrase. */
  apres?: ReactNode;
  dessous?: boolean;
  technique?: string;
  /** Toute la ligne ouvre quelque chose ; ses boutons à droite gardent leur geste. */
  onOuvrir?: () => void;
};
export function Ligne({ titre, phrase, avant, apres, dessous = false, technique, onOuvrir }: LigneProps) {
  // Le nom et sa phrase sur la même ligne ; au téléphone, la phrase passe dessous.
  const texte = (
    <span className="atv-txt">
      <b>{titre}</b>
      {phrase && <span>{phrase}</span>}
    </span>
  );
  return (
    <div title={technique} className={`atv-rang relative ${dessous ? "max-md:flex-wrap" : ""} ${onOuvrir ? "hover:bg-hover" : ""}`}>
      {avant}
      {onOuvrir ? (
        // Le bouton s'étire sur toute la ligne ; ce qui est à droite passe au-dessus.
        <button type="button" onClick={onOuvrir} className={`min-w-0 flex-1 text-left after:absolute after:inset-0 ${dessous ? "max-md:basis-[75%]" : ""}`}>
          {texte}
        </button>
      ) : (
        <div className={`min-w-0 flex-1 ${dessous ? "max-md:basis-[75%]" : ""}`}>{texte}</div>
      )}
      {apres && <div className={`relative flex shrink-0 items-center gap-3 ${dessous ? "max-md:ml-auto" : ""}`}>{apres}</div>}
      {onOuvrir && <Chevron className="text-muted" />}
    </div>
  );
}

export function Bascule({ on, onChange, nom, disabled = false }: { on: boolean; onChange: () => void; nom: string; disabled?: boolean }) {
  return (
    <button type="button" role="switch" aria-checked={on} aria-label={nom} disabled={disabled} onClick={onChange} className={`relative h-[21px] w-9 shrink-0 rounded-full transition-colors after:absolute after:-inset-3 disabled:opacity-50 ${on ? "bg-accent" : "bg-muted/45"}`}>
      <span className={`absolute top-0.5 h-[17px] w-[17px] rounded-full bg-white transition-[left] ${on ? "left-[17px]" : "left-0.5"}`} />
    </button>
  );
}

export function Pastille({ n }: { n: number }) {
  return n > 0 ? <span className="grid h-[18px] min-w-[18px] place-items-center rounded-full bg-accent/20 px-[5px] text-[11px] font-semibold text-accent-text tabular-nums">{n}</span> : null;
}

/** Le geste d'un point, fait d'ici : répondre, demander à l'agent, vérifier, mettre à jour, redémarrer, se connecter. */
/** `court` : au téléphone, les deux longs boutons se disent en un mot. */
export function useGeste(p: Pick<Point, "geste">, court = false) {
  const verification = useStore((s) => s.verification);
  const [occupe, setOccupe] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const fait = p.geste?.fait;
  const erreurVerif = useStore((s) => (fait?.quoi === "verifier" ? fait.noms.map((n) => s.verifErreurs[n]).find(Boolean) : undefined));
  const enCours = fait?.quoi === "verifier" && Boolean(verification && fait.noms.some((n) => verification.noms.includes(n)));
  const agir = async (f: Fait) => {
    const st = useStore.getState();
    setErreur(null);
    if (f.quoi === "session") return st.select(f.id);
    if (f.quoi === "page") return ouvrirPage(f.entree);
    if (f.quoi === "verifier") return st.verifier(f.noms);
    if (f.quoi === "maj") return st.mettreAJour(f.cwds);
    if (f.quoi === "redemarrer") return st.redemarrerAgents(f.cwds);
    setOccupe(true);
    try {
      if (f.quoi === "github") {
        ouvrirPage("sauvegarde");
        const r = await st.ouvrirEnvoi();
        if (r) st.set({ notice: r });
      } else {
        const r = await st.envoyerEcart(f.nom, f.rang, f.quand);
        if (!r.ok) setErreur(r.error);
        await st.loadMonitoring();
      }
    } catch (e) {
      st.set({ notice: (e as Error).message });
    } finally {
      setOccupe(false);
    }
  };
  const mot = !court ? null : fait?.quoi === "github" ? "Relier" : fait?.quoi === "ecart" ? "Demander" : null;
  const texte = mot ? (
    <>
      <span className="max-md:hidden">{p.geste!.texte}</span>
      <span className="md:hidden">{mot}</span>
    </>
  ) : (
    p.geste?.texte
  );
  return {
    dit: erreur ?? erreurVerif,
    bouton: p.geste && (
      <button type="button" disabled={occupe || (fait?.quoi === "verifier" && Boolean(verification))} onClick={() => void agir(p.geste!.fait)} className={p.geste.plein ? PLEIN : DISCRET}>
        {enCours ? "Vérification…" : occupe ? "…" : texte}
      </button>
    ),
  };
}

/** Un point et son geste, en ligne. */
export function LignePoint({ p, autre }: { p: Omit<Point, "ton"> & { ton: Ton | null }; autre?: ReactNode }) {
  const { dit, bouton } = useGeste(p);
  return (
    <Ligne
      dessous={!p.court}
      avant={p.court ? <span aria-hidden className="w-2 shrink-0" /> : p.ton && <Signe ton={p.ton} />}
      titre={p.titre}
      phrase={
        <>
          {p.phrase}
          {dit && <span className="block text-bad">{dit}</span>}
        </>
      }
      technique={p.technique}
      apres={
        (bouton || autre) && (
          <>
            {bouton}
            {autre}
          </>
        )
      }
    />
  );
}
