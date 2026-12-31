// La demande d'autorisation et la fin d'un plan, posées au-dessus de la saisie (forme de Designer, 29/12/2026).
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { resolvePermissionShortcut } from "../lib/comfort.ts";
import { annonceSuivantes, lignesCommande, lignesDiff, outilMcp, programme, quiDemande, rangerChoix, sorteDe, titreDemande, type Sorte } from "../lib/demande.ts";
import { planOptions } from "../lib/plan.ts";
import { useStore } from "../lib/store.ts";
import type { Permission } from "../lib/timeline.ts";
import { copier } from "./MenuFichier.tsx";
import { D, M, Trait } from "./Pictos.tsx";

const PICTO: Record<Sorte, string> = { commande: D.execute, fichier: D.edit, web: D.web, garde: D.garde, autre: D.other };
/** Neuf lignes se lisent d'un bloc ; au-delà, huit puis « Tout afficher ». */
const LIGNE = 20;
const MARGES = 24;
const LIGNES_MAX = 9;

/** Le cadre commun : pictogramme, titre, qui demande ; à droite, ce qui attend derrière et un geste. */
function Carte({ picto, titre, suite, qui, suivantes, droite, children }: { picto: string; titre: string; /** Après le titre, atténué. */ suite?: string | undefined; qui: string; suivantes: number; droite?: ReactNode; children: ReactNode }) {
  const attente = annonceSuivantes(suivantes);
  return (
    <div role="alertdialog" aria-label={titre} className="@container flex min-h-0 flex-col rounded-2xl border border-line bg-raised p-4 text-sm shadow-[0_8px_24px_rgb(0_0_0/.12)] court:p-3">
      <div className="flex shrink-0 items-start gap-3">
        <Trait d={picto} taille={18} className="mt-0.5 text-accent-text" />
        <div className="min-w-0 flex-1">
          <div className="line-clamp-2 text-[15px] leading-[22px] font-medium [overflow-wrap:anywhere] max-md:text-base" title={titre}>
            {titre}
            {suite && <span className="font-normal text-muted"> {suite}</span>}
          </div>
          <div className="text-[13px] leading-5 text-muted [overflow-wrap:anywhere] max-md:text-sm">{qui}</div>
        </div>
        {attente && <span className="shrink-0 text-[13px] leading-[22px] text-muted max-md:text-sm">{attente}</span>}
        {droite}
      </div>
      {children}
    </div>
  );
}

function Copie({ texte }: { texte: string }) {
  const [fait, setFait] = useState(false);
  useEffect(() => {
    if (!fait) return;
    const t = setTimeout(() => setFait(false), 1500);
    return () => clearTimeout(t);
  }, [fait]);
  return (
    <button type="button" aria-label="Copier" title="Copier" onClick={() => void copier(texte).then(() => setFait(true))} className="absolute top-1.5 right-1.5 grid size-8 place-items-center rounded-lg text-muted hover:bg-hover hover:text-ink max-md:top-0.5 max-md:right-0.5 max-md:size-10">
      <Trait d={fait ? D.ok : M.copier} />
    </button>
  );
}

/** Ce qui va se passer : la commande, l'adresse ou les lignes changées. Long, il se replie, et le dit. */
function Bloc({ copie, diff = false, children }: { copie?: string; diff?: boolean; children: ReactNode }) {
  const pre = useRef<HTMLPreElement>(null);
  const [lignes, setLignes] = useState(0);
  const [ouvert, setOuvert] = useState(false);
  useLayoutEffect(() => {
    const el = pre.current;
    if (!el) return;
    // Comptées à l'écran : une ligne trop large en prend plusieurs, et leur nombre change avec la fenêtre.
    const compter = () => setLignes(Math.round((el.scrollHeight - (diff ? MARGES / 2 : MARGES)) / LIGNE));
    compter();
    const o = new ResizeObserver(compter);
    o.observe(el);
    return () => o.disconnect();
  }, [children, diff]);
  const long = lignes > LIGNES_MAX;
  return (
    <div className={`relative mt-3.5 flex min-h-24 shrink flex-col court:mt-2 court:min-h-11 overflow-hidden rounded-[10px] bg-bg ${diff ? "ring-1 ring-line" : "inset-ring inset-ring-line"}`}>
      <pre
        ref={pre}
        tabIndex={0}
        className={`min-h-0 font-mono text-[12.5px] leading-5 whitespace-pre-wrap [overflow-wrap:anywhere] ${diff ? "py-1.5" : "py-3 pr-11 pl-3.5"} ${long && !ouvert ? "max-h-[172px] overflow-hidden court:max-h-[40vh] court:overflow-y-auto" : "max-h-[40vh] overflow-y-auto"}`}
      >
        {children}
      </pre>
      {copie !== undefined && <Copie texte={copie} />}
      {long && (
        <button type="button" aria-expanded={ouvert} onClick={() => setOuvert(!ouvert)} className="block h-[34px] w-full shrink-0 border-t court:hidden border-line px-3.5 text-left text-[13px] text-muted hover:bg-hover hover:text-ink max-md:h-[42px]">
          {ouvert ? "Réduire" : `Tout afficher (${lignes} lignes)`}
        </button>
      )}
    </div>
  );
}

function Commande({ texte }: { texte: string }) {
  return lignesCommande(texte).map((l, i) => {
    const [tete, reste] = programme(l);
    return (
      <span key={i} className="block min-h-5 pl-[2ch] -indent-[2ch] text-ink/68">
        <b className="font-medium text-ink">{tete}</b>
        {reste}
      </span>
    );
  });
}

function Contenu({ p }: { p: Permission }) {
  if (p.diffs?.length)
    return (
      <Bloc diff>
        {p.diffs.map((d, i) => (
          <span key={i} className="block">
            <span className={`block px-3.5 text-muted ${i ? "mt-2" : ""}`}>{d.path}</span>
            {lignesDiff(d.oldText, d.newText, 0).map((l, j) => (
              <span key={j} className={`block min-h-5 pr-3.5 pl-[calc(14px+2ch)] -indent-[2ch] text-ink ${l.sign === "+" ? "diff-add" : "diff-del"}`}>
                {l.sign === "+" ? "+ " : "− "}
                {l.text}
              </span>
            ))}
            {d.coupe && <span className="block px-3.5 text-accent-text">La suite est trop longue pour être montrée ici.</span>}
          </span>
        ))}
      </Bloc>
    );
  const texte = p.detail ?? p.params;
  if (!texte) return p.title && p.title !== titreDemande(p) ? <Bloc copie={p.title}>{p.title}</Bloc> : null;
  return <Bloc copie={texte}>{p.kind === "execute" ? <Commande texte={texte} /> : <span className="text-ink">{texte}</span>}</Bloc>;
}

const TOUCHE = "text-xs font-normal opacity-[.62] max-md:hidden";
const BOUTON = "flex h-9 items-center justify-center gap-2.5 rounded-[10px] px-3.5 font-medium whitespace-nowrap max-md:h-[46px] max-md:flex-1 max-md:rounded-xl max-md:text-[15px]";

/**
 * La demande en attente : au clic, ou au clavier (Ctrl+Entrée ou Y pour autoriser, A pour toujours, N pour refuser).
 * `ecrit` : un message attend dans la saisie, Ctrl+Entrée est pour lui et la carte ne l'annonce plus. `suivantes` : le
 * nombre de demandes derrière celle-ci.
 */
export function DemandeCarte({ p, nom, ecrit, suivantes }: { p: Permission; nom: string; ecrit: boolean; suivantes: number }) {
  if (p.plan) return <PlanCarte p={p as Permission & { plan: NonNullable<Permission["plan"]> }} nom={nom} suivantes={suivantes} />;
  return <AccordCarte p={p} nom={nom} ecrit={ecrit} suivantes={suivantes} />;
}

function AccordCarte({ p, nom, ecrit, suivantes }: { p: Permission; nom: string; ecrit: boolean; suivantes: number }) {
  const answer = useStore((s) => s.answer);
  const modalOpen = useStore((s) => s.sheet !== null);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // Déjà servi par la saisie : elle vient de se vider en envoyant, la même touche ne doit pas autoriser en plus.
      if (e.isComposing || e.defaultPrevented) return;
      const el = e.target as HTMLElement | null;
      const inEditable = Boolean(el && (el.tagName === "TEXTAREA" || el.tagName === "INPUT" || el.tagName === "SELECT" || el.isContentEditable));
      const editableHasText = Boolean(
        inEditable &&
          el &&
          ("value" in el ? String((el as HTMLInputElement | HTMLTextAreaElement).value).trim().length > 0 : (el.textContent ?? "").trim().length > 0),
      );
      const optionId = resolvePermissionShortcut(p.options, { key: e.key, ctrlKey: e.ctrlKey, metaKey: e.metaKey, altKey: e.altKey, shiftKey: e.shiftKey, inEditable, editableHasText, modalOpen });
      if (optionId) {
        e.preventDefault();
        e.stopPropagation();
        answer(p.requestId, optionId);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [p, answer, modalOpen]);
  const { oui, non, autres } = rangerChoix(p);
  const service = outilMcp(p.title)?.service;
  const premierToujours = p.options.find((o) => o.kind === "allow_always");
  return (
    <Carte
      picto={PICTO[sorteDe(p)]}
      titre={titreDemande(p)}
      suite={service && !p.description ? `de ${service}` : undefined}
      qui={quiDemande(p, nom)}
      suivantes={suivantes}
    >
      {/* Le bloc défile seul ; trop bas pour lui et la garde, c'est leur zone qui défile. Les boutons restent sous les yeux. */}
      <div data-defile className="flex min-h-0 flex-col overflow-y-auto">
        {p.sansMotif && (
          <p role="note" className="mt-2.5 ml-[30px] shrink-0 text-muted court:mt-1">
            OpenCode ne transmet pas à HUD le motif d'une garde du harnais. Si cette demande en vient d'une, refuse pour le connaître : l'agent le reçoit et peut te le dire.
          </p>
        )}
        {p.guard && <p className="mt-2.5 ml-[30px] max-h-[30vh] shrink-0 overflow-y-auto [overflow-wrap:anywhere] whitespace-pre-wrap court:mt-1 court:max-h-none">{p.guard}</p>}
        <Contenu p={p} />
      </div>
      <div className="mt-3.5 flex shrink-0 court:mt-2 items-center gap-2 max-md:flex-wrap">
        {autres.length > 0 && (
          <div className="mr-auto -ml-2.5 min-w-0 max-md:order-3 max-md:m-0 max-md:basis-full">
            {autres.map(({ o, debut, portee }) => (
              <button
                key={o.optionId}
                type="button"
                onClick={() => answer(p.requestId, o.optionId)}
                title={o === premierToujours ? `${o.name} (A)` : o.name}
                className="block min-h-9 max-w-full rounded-[10px] px-2.5 py-1 text-left leading-5 text-muted hover:bg-hover hover:text-ink max-md:min-h-11 max-md:w-full max-md:text-center @max-[619px]:text-[13px] @max-[619px]:leading-[17px]"
              >
                {debut} {portee && <span className="[overflow-wrap:anywhere] @max-[619px]:block">{portee}</span>}
              </button>
            ))}
          </div>
        )}
        {non && (
          <button type="button" onClick={() => answer(p.requestId, non.optionId)} className={`${BOUTON} inset-ring inset-ring-line hover:bg-hover ${autres.length ? "" : "ml-auto max-md:ml-0"}`}>
            Refuser
            <small className={TOUCHE}>N</small>
          </button>
        )}
        {oui && (
          <button type="button" onClick={() => answer(p.requestId, oui.optionId)} title={oui.kind === "allow_once" ? "Autoriser (Ctrl+Entrée ou Y)" : oui.name} className={`${BOUTON} bg-ink text-bg hover:bg-ink/86`}>
            {oui.kind === "allow_once" ? "Autoriser" : "Toujours autoriser"}
            {!ecrit && <small className={TOUCHE}>Ctrl ↵</small>}
          </button>
        )}
      </div>
    </Carte>
  );
}

/** Les plans déjà ouverts d'eux-mêmes : un plan s'ouvre une fois, pas à chaque rendu ni après qu'on l'a fermé. */
const plansOuverts = new Set<string>();

/**
 * La sortie du mode plan, comme dans l'app Claude : le plan s'ouvre de lui-même à côté
 * du fil, et la carte dit ce que chaque « oui » fait ensuite.
 */
function PlanCarte({ p, nom, suivantes }: { p: Permission & { plan: NonNullable<Permission["plan"]> }; nom: string; suivantes: number }) {
  const answer = useStore((s) => s.answer);
  const openFile = useStore((s) => s.openFile);
  const allowBypass = useStore((s) => s.agentPrefs.allowBypassMode);
  const [texte, setTexte] = useState(false);
  const options = planOptions(p.options, allowBypass);
  const path = p.plan.path;
  useEffect(() => {
    if (!path || plansOuverts.has(p.requestId)) return;
    plansOuverts.add(p.requestId);
    openFile(path);
  }, [path, p.requestId, openFile]);
  useEffect(() => {
    // Au clavier : Y le premier « oui », N « continuer à planifier » ; jamais le choix dangereux.
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (e.isComposing || e.ctrlKey || e.metaKey || e.altKey || (el && (el.tagName === "TEXTAREA" || el.tagName === "INPUT" || el.isContentEditable))) return;
      const k = e.key.toLowerCase();
      const o = k === "y" ? options.find((x) => x.kind === "allow_once") : k === "a" ? options.find((x) => x.kind === "allow_always" && !x.danger) : k === "n" ? options.find((x) => x.kind.startsWith("reject")) : undefined;
      if (!o) return;
      e.preventDefault();
      answer(p.requestId, o.optionId);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [options, p.requestId, answer]);
  const y = options.find((x) => x.kind === "allow_once");
  const a = options.find((x) => x.kind === "allow_always" && !x.danger);
  const n = options.find((x) => x.kind.startsWith("reject"));
  return (
    <Carte
      picto={D.read}
      titre={p.plan.title}
      qui={`Le plan est prêt, ${nom} attend ton accord pour s'y mettre`}
      suivantes={suivantes}
      droite={
        <button type="button" onClick={() => (path ? openFile(path) : setTexte(!texte))} aria-expanded={path ? undefined : texte} className="h-8 shrink-0 rounded-[9px] px-3 text-[13px] font-medium inset-ring inset-ring-line hover:bg-hover max-md:h-10">
          {texte ? "Masquer le plan" : "Lire le plan"}
        </button>
      }
    >
      {texte && !path && <Bloc copie={p.plan.content}>{p.plan.content}</Bloc>}
      <div className="mt-3.5 grid shrink-0 gap-0.5 court:mt-2 court:sm:grid-cols-2">
        {options.map((o, i) => (
          <button key={o.optionId} type="button" onClick={() => answer(p.requestId, o.optionId)} className={`flex min-h-10 items-center gap-3 rounded-[10px] px-3 text-left hover:bg-hover max-md:min-h-[46px] max-md:text-[15px] ${i === 0 ? "bg-hover" : ""} ${o.danger ? "text-bad" : ""}`}>
            {o.label}
            {(o === y || o === a || o === n) && <small className="ml-auto text-xs text-muted max-md:hidden">{o === y ? "Y" : o === a ? "A" : "N"}</small>}
          </button>
        ))}
      </div>
    </Carte>
  );
}
