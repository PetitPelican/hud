// La carte d'un livrable, la seule du fil : titre, sorte, et la miniature coupée par le bas (Designer, `fil-pro`).
import { useContext, useEffect, useMemo, useRef, useState } from "react";
import type { FileView } from "../lib/files.ts";
import { cleFichier, NOM_SORTE, premieresLignes, sorteDeNom, titreDuTexte, type Livrable, type Sorte } from "../lib/fil.ts";
import { documentMiniature, MINIATURE_MAX } from "../lib/miniature.ts";
import { useStore } from "../lib/store.ts";
import { baseName } from "../lib/timeline.ts";
import { Montres, useAvis } from "./Avis.tsx";
import { D, Trait } from "./Pictos.tsx";

const IMAGE_MAX = 4_000_000;
/** Les fiches déjà lues : une carte qui revient à l'écran se redessine tout de suite, puis se relit. */
const lues = new Map<string, FileView | "rate">();

/** La carte est-elle à l'écran ou près de l'être ? Loin, sa miniature se démonte : peu de cadres vivent à la fois. */
function useProche(ref: React.RefObject<HTMLDivElement | null>): boolean {
  const [proche, setProche] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const o = new IntersectionObserver((e) => setProche(e.at(-1)!.isIntersecting), { root: el.closest("[data-fil]"), rootMargin: "300px 0px" });
    o.observe(el);
    return () => o.disconnect();
  }, [ref]);
  return proche;
}

function useFiche(sid: string | null, path: string | undefined, proche: boolean): FileView | "rate" | undefined {
  const hote = useStore((s) => s.activeHostId);
  const cle = sid && path ? `${hote ?? ""}|${sid}|${path}` : "";
  const [, redire] = useState(0);
  useEffect(() => {
    if (!proche || !cle) return;
    let vivant = true;
    void useStore.getState().file(sid!, path!).then((r) => {
      lues.set(cle, "view" in r ? r.view : "rate");
      if (vivant) redire((n) => n + 1);
    });
    return () => {
      vivant = false;
    };
  }, [proche, cle, sid, path]);
  return lues.get(cle);
}

const PICTO: Record<Sorte, string> = { page: D.page, image: D.image, document: D.read, pdf: D.file, plan: D.read, fichier: D.file };

function Lignes({ texte }: { texte: string }) {
  return (
    <div className="h-full overflow-hidden px-3 py-2 text-[6.5px] leading-[1.55] whitespace-nowrap text-muted">
      {premieresLignes(texte).map((l, i) => (
        <div key={i} className={`overflow-hidden ${l.genre === "titre" ? "text-[9px] font-semibold text-ink" : l.genre === "section" ? "mt-0.5 font-semibold text-ink" : ""}`}>
          {l.texte}
        </div>
      ))}
    </div>
  );
}

function Miniature({ sorte, fiche, plan }: { sorte: Sorte; fiche: FileView | "rate" | undefined; plan?: string }) {
  const [casse, setCasse] = useState(false);
  const view = fiche && fiche !== "rate" ? fiche : null;
  const page = useMemo(
    () => (view?.kind === "html" && !view.truncated && view.size <= MINIATURE_MAX ? documentMiniature(view.text ?? "", new URL(view.raw, location.href).href) : null),
    [view],
  );
  const picto = (
    <div className="grid h-full place-items-center text-muted">
      <Trait d={PICTO[sorte]} taille={20} />
    </div>
  );
  if (plan !== undefined) return <Lignes texte={plan} />;
  if (!view) return picto;
  if (page) return <iframe title="" aria-hidden tabIndex={-1} sandbox="" referrerPolicy="no-referrer" srcDoc={page} className="pointer-events-none block h-[264px] w-[592px] origin-top-left scale-25 border-0 bg-white" />;
  if (view.kind === "image" && view.size <= IMAGE_MAX && !casse) return <img src={view.raw} alt="" onError={() => setCasse(true)} className="block w-[148px] max-w-none" />;
  if ((view.kind === "markdown" || view.kind === "text") && view.text?.trim()) return <Lignes texte={view.text} />;
  return picto;
}

export function CarteLivrable({ l, sid }: { l: Livrable; sid: string | null }) {
  const ref = useRef<HTMLDivElement>(null);
  const proche = useProche(ref);
  const fiche = useFiche(sid, l.plan === undefined ? l.path : undefined, proche);
  const ouverte = useStore((s) => Boolean(l.path && s.activeFile && cleFichier(s.activeFile, sid ? s.sessions[sid]?.cwd : undefined) === l.cle));
  // Un plan sans fichier se lit sous sa carte : rien à ouvrir à droite.
  const [deplie, setDeplie] = useState(false);
  const view = fiche && fiche !== "rate" ? fiche : null;
  const sorte: Sorte = l.plan !== undefined ? "plan" : view ? (view.kind === "html" ? "page" : view.kind === "markdown" || view.kind === "text" ? "document" : view.kind === "binary" ? "fichier" : view.kind) : sorteDeNom(l.path!);
  const titre = l.titre ?? (view?.text ? titreDuTexte(view.text, sorte) : undefined) ?? baseName(l.path ?? "Plan");
  const montres = useContext(Montres);
  const m = l.montre ? montres.get(l.cle) : undefined;
  // Seule la dernière version montrée d'un fichier porte les boutons.
  const avis = useAvis(m?.montre === l.montre ? m : null, sid, montres);
  return (
    <div className="@container min-w-0">
      <div ref={ref} data-livrable className={`group/lv relative w-full overflow-hidden rounded-[14px] border bg-raised transition-colors ${ouverte ? "border-ink/22" : "border-line hover:border-ink/22"}`}>
        <button
          type="button"
          aria-label={`Ouvrir ${titre}`}
          aria-expanded={l.path ? undefined : deplie}
          onClick={() => (l.path ? useStore.getState().openFile(l.path) : setDeplie(!deplie))}
          className="absolute inset-0 cursor-pointer rounded-[14px] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent"
        />
        {/* Large : titre, avis, miniature sur une ligne. Colonne étroite ou téléphone : les avis passent dessous. */}
        <div className="pointer-events-none grid grid-cols-[minmax(0,1fr)_auto] items-center @min-[560px]:grid-cols-[minmax(0,1fr)_auto_auto]">
          <div className="flex h-[82px] min-w-0 flex-col justify-center pr-4 pl-[18px] max-md:h-[86px] max-md:pr-3 max-md:pl-4">
            <div className="truncate text-[15px] leading-[22px] font-medium text-ink max-md:text-[16px]">{titre}</div>
            <div className="truncate text-[13px] leading-5 text-muted max-md:text-[14px]">{NOM_SORTE[sorte]}</div>
          </div>
          {/* Colonne étroite (aperçu et arborescence ouverts) : le titre garde la place. */}
          <div className="flex h-full items-end overflow-hidden @max-[330px]:hidden @min-[560px]:col-start-3">
            <div className={`mr-[18px] h-[66px] w-[148px] shrink-0 overflow-hidden rounded-t-lg border border-b-0 border-line bg-bg transition-transform duration-200 ease-out motion-reduce:translate-y-0 motion-reduce:transition-none max-md:mr-3.5 max-md:h-[68px] max-md:w-[108px] ${ouverte ? "" : "translate-y-1 group-focus-within/lv:translate-y-0 group-hover/lv:translate-y-0"}`}>
              {(proche || l.plan !== undefined) && <Miniature sorte={sorte} fiche={fiche} plan={l.plan} />}
            </div>
          </div>
          {avis?.gestes && <div className="pointer-events-auto relative col-span-2 flex border-t border-line px-3 py-2.5 doigt:pb-3 @min-[560px]:col-span-1 @min-[560px]:col-start-2 @min-[560px]:row-start-1 @min-[560px]:border-0 @min-[560px]:py-0 @min-[560px]:pr-4 @min-[560px]:pl-0">{avis.gestes}</div>}
        </div>
        {avis?.mot && <div className="relative border-t border-line px-3.5 py-3 @min-[560px]:border-0 @min-[560px]:pt-0 @min-[560px]:pb-3.5 @min-[560px]:pl-[18px]">{avis.mot}</div>}
      </div>
      {!l.path && deplie && <PlanDeplie texte={l.plan ?? ""} />}
    </div>
  );
}

function PlanDeplie({ texte }: { texte: string }) {
  return <div className="mt-2 max-h-[60vh] overflow-auto rounded-xl border border-line bg-raised px-4 py-3 text-sm whitespace-pre-wrap [overflow-wrap:anywhere]">{texte}</div>;
}
