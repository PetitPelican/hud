// Le fil de conversation : messages, réflexion repliée, et — le point clé — les
// appels d'outils regroupés en une ligne discrète qu'on déplie pour le détail.
import { lignesDiff } from "../lib/demande.ts";
import { useArret } from "../lib/arret.ts";
import { createContext, Fragment, memo, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import Markdown from "react-markdown";
import rehypeHighlight from "rehype-highlight";
import remarkGfm from "remark-gfm";
import { attachmentUrl } from "../lib/compose.ts";
import { imageDuFil, localFileHref } from "../lib/liens.ts";
import { dropEnvoi, remoteUrl, retryEnvoi, useFil, useFilCalme, usePick, useStore } from "../lib/store.ts";
import { decoupe } from "../lib/blocs.ts";
import { avance, type Ecriture } from "../lib/stream.ts";
import { commandFamily } from "../lib/term.ts";
import { Tasks } from "./Composer.tsx";
import { ActivityGlyph, VERB } from "./ActivityGlyph.tsx";
import { Brique } from "./Collage.tsx";
import { deballer } from "../lib/collages.ts";
import { useGesteCalme } from "../lib/geste-calme.ts";
import { HudLoader } from "./HudLoader.tsx";
import { ImageLightbox } from "./ImageLightbox.tsx";
import { IconeAuteur, libelleAuteur } from "./Auteur.tsx";
import type { Attachment, ProviderId, SessionSummary } from "../../../../packages/protocol/src/index.ts";
import { noticeLabel, thinkingSeconds, type From, type Item, type PlanDoc } from "../lib/timeline.ts";
import { decoupeErreur, memeRangee, nomLangage, rangees, suitLeBas, type Livrable, type Rangee } from "../lib/fil.ts";
import { aJuger } from "../lib/avis.ts";
import { comptesAvis } from "../../../../packages/protocol/src/avis.ts";
import { dureeCourte } from "../lib/parallele.ts";
import { LigneGestes } from "./Gestes.tsx";
import { Ligne } from "./Ligne.tsx";
import { Marque } from "./Marque.tsx";
import { EnvoiAvis, Montres, useMontres } from "./Avis.tsx";
import { CarteLivrable } from "./Livrable.tsx";
import { LigneLancement } from "./Parallele.tsx";
import { CarteHarnais, PropositionCto } from "./aide/Cto.tsx";
import { InstallerDansLeFil } from "./aide/CarteInstaller.tsx";
import { porteProposition, sansBloc } from "../lib/cto.ts";
import { D, M, Trait } from "./Pictos.tsx";
import { pluriel } from "../../../../packages/protocol/src/mots.ts";

/** La session dont ce fil est le fil, et s'il est montré à côté (où l'on regarde sans agir). */
const Where = createContext<{ id: string | null; side: boolean }>({ id: null, side: false });

const Caret = ({ open }: { open: boolean }) => (
  <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden className={`shrink-0 transition-transform ${open ? "rotate-90" : ""}`}>
    <path d="M3 1.5 7 5 3 8.5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

/** Le texte d'un nœud du document (un bloc de code et ses couleurs), tel quel. */
function hastText(n: unknown): string {
  const x = n as { type?: string; value?: string; children?: unknown[] } | null;
  if (!x) return "";
  if (x.type === "text") return x.value ?? "";
  return (x.children ?? []).map(hastText).join("");
}

/**
 * Un bloc de code au fil : de quoi le copier, et pour une commande, de quoi la
 * lancer dans le terminal de la session, comme dans l'app Claude.
 */
function CodeBlock({ node, children, ...p }: { node?: unknown; children?: React.ReactNode } & React.HTMLAttributes<HTMLPreElement>) {
  const { id, side } = useContext(Where);
  const code = (node as { children?: { tagName?: string; properties?: { className?: unknown } }[] } | undefined)?.children?.find((c) => c.tagName === "code");
  const cls = Array.isArray(code?.properties?.className) ? code.properties.className.join(" ") : String(code?.properties?.className ?? "");
  const text = hastText(code).replace(/\n$/, "");
  const family = commandFamily(cls);
  const isCode = useStore((s) => Boolean(id && !side && family && s.sessions[id]?.kind === "code"));
  const shell = useStore((s) => (id ? s.termShell[id] : undefined));
  // Le shell du terminal se lit une fois, à la première commande montrée ; tant qu'on ne le sait pas, pas de « Lancer ».
  useEffect(() => {
    if (isCode && id && shell === undefined) void useStore.getState().loadTerminals(id);
  }, [isCode, id, shell]);
  const canRun = isCode && shell === family;
  const [copied, setCopied] = useState(false);
  const langage = nomLangage(cls);
  const bouton = "flex h-7 shrink-0 items-center gap-[7px] rounded-[7px] px-2 hover:bg-hover hover:text-ink max-md:h-[34px]";
  return (
    <div className="bloc-code">
      <div className="flex h-[38px] items-center justify-end gap-1 pr-2 pl-4 text-[13px] text-muted">
        <span className="mr-auto min-w-0 truncate">{langage}</span>
        {canRun && (
          <button type="button" onClick={() => void useStore.getState().runCommand(id!, text)} aria-label="Lancer dans le terminal" title="Lancer dans le terminal de la session" className={bouton}>
            <Trait d={D.execute} />
          </button>
        )}
        <button type="button" onClick={() => copier(text, setCopied)} className={bouton}>
          <Trait d={copied ? D.ok : M.copier} />
          <span aria-live="polite">{copied ? "Copié" : "Copier"}</span>
        </button>
      </div>
      <pre {...p}>{children}</pre>
    </div>
  );
}

/** Copie, et dit « Copié » un instant ; un refus du navigateur se dit. */
function copier(texte: string, dire: (fait: boolean) => void) {
  const ecrire = navigator.clipboard?.writeText(texte) ?? Promise.reject(new Error("presse-papiers indisponible sur cette adresse"));
  void ecrire.then(
    () => {
      dire(true);
      setTimeout(() => dire(false), 1500);
    },
    (e: Error) => useStore.setState({ notice: `Copie impossible : ${e.message}` }),
  );
}

/** `live` : le texte s'écrit encore ; un code pas fermé se colore une fois fini. */
export const Md = memo(function Md({ text, live = false }: { text: string; live?: boolean }) {
  const { blocs, ouvert } = useMemo(() => decoupe(text), [text]);
  return (
    <div className="prose-msg">
      {/* Un bloc fini garde son rang et son texte : il n'est ni relu ni redessiné. */}
      {blocs.map((b, i) => (
        <BlocMd key={i} text={b} couleur={!(live && ouvert && i === blocs.length - 1)} />
      ))}
    </div>
  );
});

const GFM = [remarkGfm];
// Les langages se préparent une fois : le faire à chaque bloc coûtait la moitié de sa lecture.
const colorer = rehypeHighlight({ detect: false });
const COULEUR: React.ComponentProps<typeof Markdown>["rehypePlugins"] = [() => colorer];

const BlocMd = memo(function BlocMd({ text, couleur }: { text: string; couleur: boolean }) {
  const { side } = useContext(Where);
  return (
    <Markdown
      remarkPlugins={GFM}
      rehypePlugins={couleur ? COULEUR : undefined}
      components={{
        pre: CodeBlock,
        // Trop large, un tableau défile dans son propre cadre.
        table: ({ node: _n, ...p }) => (
          <div className="tableau">
            <table {...p} />
          </div>
        ),
        a: ({ node: _n, href, children, ...p }) => {
          if (href && /^(https?:|mailto:)/i.test(href)) {
            return (
              <a {...p} href={href} target="_blank" rel="noreferrer noopener">
                {children}
              </a>
            );
          }
          const local = href ? localFileHref(href) : null;
          if (local && !side) {
            return (
              <button
                type="button"
                onClick={() => useStore.getState().openFile(local)}
                title={`Ouvrir dans HUD : ${local}`}
                className="inline font-mono text-[0.92em] text-accent-text underline decoration-accent/50 underline-offset-2 hover:decoration-accent"
              >
                {children}
              </button>
            );
          }
          return <span className="font-mono text-[0.92em]">{children}</span>;
        },
        img: ({ src, alt }) => {
          const image = typeof src === "string" ? imageDuFil(src) : null;
          const nom = alt?.trim() || "image";
          if (image?.genre === "distante") {
            return (
              <a href={image.href} target="_blank" rel="noreferrer noopener" title={image.href}>
                {nom} (image sur {image.hote})
              </a>
            );
          }
          if (image && !side) {
            return (
              <button
                type="button"
                onClick={() => useStore.getState().openFile(image.chemin)}
                title={`Ouvrir dans HUD : ${image.chemin}`}
                className="inline text-accent-text underline decoration-accent/50 underline-offset-2 hover:decoration-accent"
              >
                {nom}
              </button>
            );
          }
          return <span>{nom}</span>;
        },
      }}
    >
      {text}
    </Markdown>
  );
});

/** Un dessin qui coûte plus que cela ne tient pas à chaque image : le texte se redessine alors quinze fois par seconde. */
const CHER_MS = 9;
const PAS_MS = 66;
/** Un texte déjà long quand on arrive dessus (un fil ouvert en plein milieu d'une réponse) se montre d'emblée. */
const DEJA = 240;

/** Écrit un texte à mesure qu'il arrive, à un débit régulier, et le finit au même pas une fois la réponse terminée. */
function useSmoothText(text: string, active: boolean): { shown: string; revealing: boolean } {
  const [len, setLen] = useState(() => (active && text.length < DEJA ? 0 : text.length));
  const etat = useRef<Ecriture>({ len, v: 0 });
  const textRef = useRef(text);
  textRef.current = text;
  const montre = useRef(0);
  const depart = useRef(0);
  const cout = useRef(0);
  useLayoutEffect(() => {
    // Lissé : un seul dessin lent (un bloc de code qui se ferme) ne change pas le rythme.
    if (depart.current) cout.current += (performance.now() - depart.current - cout.current) * 0.3;
    depart.current = 0;
  }, [len]);

  const fini = len >= text.length;
  useEffect(() => {
    const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    if (reduced || text.length < etat.current.len) {
      etat.current = { len: text.length, v: 0 };
      setLen(text.length);
      return;
    }
    if (fini) return;
    let raf = 0;
    let avant = 0;
    const tick = (t: number) => {
      const cible = textRef.current.length;
      // Une image longue (onglet revenu, écran occupé) ne fait pas sauter tout le texte d'un coup.
      etat.current = avance(etat.current, cible, avant ? Math.min(t - avant, 100) : 16);
      avant = t;
      const n = Math.floor(etat.current.len);
      if (n >= cible || t - montre.current >= (cout.current > CHER_MS ? PAS_MS : 0)) {
        montre.current = t;
        depart.current = performance.now();
        setLen(n);
      }
      if (n < cible) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
    // Le texte qui s'allonge se lit dans `textRef` : relancer la boucle à chaque bout casserait son pas.
  }, [fini, text.length < len]);

  return fini ? { shown: text, revealing: false } : { shown: text.slice(0, len), revealing: true };
}

function SmoothMd({ text, streaming }: { text: string; streaming: boolean }) {
  const { shown, revealing } = useSmoothText(text, streaming);
  const live = streaming || revealing;
  return (
    <div>
      <Md text={shown} live={live} />
    </div>
  );
}

function Thinking({ it, moteur }: { it: Extract<Item, { kind: "thinking" }>; moteur: ProviderId }) {
  const transcriptView = useStore((s) => s.agentPrefs.transcriptView);
  const live = it.endedAt === null;
  const [open, setOpen] = useState(transcriptView === "reasoning" || transcriptView === "detailed");
  useEffect(() => {
    setOpen(transcriptView === "reasoning" || transcriptView === "detailed");
  }, [transcriptView]);
  const [now, setNow] = useState(Date.now());
  const { shown } = useSmoothText(it.text, live && open);
  useEffect(() => {
    if (!live) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [live]);
  const secs = thinkingSeconds(it, now);
  const texte = <div className="ml-[7px] border-l border-line/80 pl-4 text-xs whitespace-pre-wrap leading-relaxed text-muted/90">{shown}</div>;
  if (!live)
    return (
      <Ligne d={D.other} ouvert={open} basculer={() => setOpen(!open)} detail={texte}>
        Réflexion · {secs} s
      </Ligne>
    );
  return (
    <div className="text-sm text-muted">
      <button onClick={() => setOpen(!open)} aria-expanded={open} className="flex items-center gap-2 rounded-md px-1 py-0.5 hover:text-ink">
        <HudLoader moteur={moteur} size={16} />
        <span>Réflexion · {secs} s</span>
        <Caret open={open} />
      </button>
      {open && <div className="mt-1.5">{texte}</div>}
    </div>
  );
}

const GLYPH_FIN = "M8 5v3.6M8 11h.01M8 2.3a5.7 5.7 0 1 0 0 11.4A5.7 5.7 0 0 0 8 2.3";
const REPONSE = "M6.5 4 3 7.5 6.5 11M3.2 7.5h6.3a3.3 3.3 0 0 1 3.3 3.3v1.4";

/** Un diff avant/après, ligne à ligne (simple : lignes retirées puis ajoutées autour du commun). */
export function DiffView({ oldText, newText }: { oldText: string | null; newText: string }) {
  const rows = lignesDiff(oldText, newText, 2);
  return (
    <pre className="overflow-x-auto rounded-lg border border-line bg-surface py-2 font-mono text-xs leading-[1.55]">
      {rows.map((r, i) => (
        <div key={i} className={`px-3 ${r.sign === "+" ? "diff-add" : r.sign === "-" ? "diff-del" : ""}`}>
          <span className="mr-2 inline-block w-3 select-none text-muted">{r.sign}</span>
          {r.text || " "}
        </div>
      ))}
    </pre>
  );
}

/** Une question passée, en une ligne par question : ce qui a été demandé, ce qui a été répondu. */
function Answered({ it }: { it: Extract<Item, { kind: "question" }> }) {
  const r = it.resolved;
  if (!r || it.ailleurs) return null; // encore ouverte : sa carte est au-dessus de la barre de saisie
  const lu = it.envoi?.texte;
  return (
    <div className="ep">
      {it.questions.map((q, i) => {
        const a = r.answers?.[i];
        const said = a ? [...a.selected, ...(a.other ? [a.other] : [])].join(" · ") : r.outcome === "cancelled" ? "annulée" : "écartée";
        return (
          <Fragment key={i}>
            {/* Partie dans un message (image, réponse tardive) : ce que l'agent a lu se déplie ici, sans bulle à côté. */}
            <Ligne d={REPONSE} renvoi {...(i === 0 && lu ? { detail: <p className="m-0 pl-6 text-sm whitespace-pre-wrap text-muted [overflow-wrap:anywhere]">{lu}</p> } : {})}>
              {q.header ?? q.question} <span className={`ml-1 ${a ? "font-medium text-ink" : "italic"}`}>{said}</span>
            </Ligne>
            {a?.attachments && (
              <div className="py-1 pl-6">
                <Attachments list={a.attachments} start vignette />
              </div>
            )}
          </Fragment>
        );
      })}
      {it.envoi?.etat === "perdu" && <PasPartie requestId={it.requestId} />}
    </div>
  );
}

/** Sa réponse n'a pas atteint l'agent : la même repart d'un geste, images comprises. */
function PasPartie({ requestId }: { requestId: string }) {
  const { id } = useContext(Where);
  const [busy, setBusy] = useState(false);
  const renvoyer = async () => {
    if (!id || busy) return;
    setBusy(true);
    await useStore.getState().renvoyerReponse(id, requestId);
    setBusy(false);
  };
  return (
    <p role="status" className="m-0 flex flex-wrap items-center gap-x-3 pl-6 text-[13px] text-ink">
      Ta réponse n'est pas partie.
      <button type="button" disabled={busy} onClick={() => void renvoyer()} className="inline-flex min-h-8 items-center rounded-md font-medium underline underline-offset-4 hover:no-underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:opacity-45 doigt:min-h-11">
        Renvoyer
      </button>
    </p>
  );
}

const STOP: Record<string, string> = { cancelled: "Interrompu", cancelled_unsent: "Interrompu avant le départ : l'agent n'a pas reçu ce message", service_stopped: "Tour coupé : HUD s'est arrêté pendant que l'agent travaillait", max_tokens: "Limite de longueur atteinte", refusal: "Refus du modèle", max_turn_requests: "Limite d'étapes atteinte" };

/** Les images jointes à un message : vignettes cliquables ouvrant la visionneuse plein écran (zoom, copie, téléchargement). */
/**
 * Les images d'un message. En vignettes (`vignette`), une boîte fixe de 56×40, l'image recadrée dedans ; sinon des
 * aperçus, jamais plus petits que cette boîte : une image minuscule ne flotte plus à sa taille naturelle (Designer, 28/12).
 */
export function Attachments({ list, start = false, vignette = false }: { list: Attachment[]; start?: boolean; vignette?: boolean }) {
  const { id } = useContext(Where);
  const [previewIdx, setPreviewIdx] = useState<number | null>(null);
  if (!id) return null;
  const items = list.map((a) => ({ src: remoteUrl(attachmentUrl(id, a.id)), name: a.name ?? "image.png" }));
  return (
    <>
      <div className={`flex flex-wrap gap-2 ${start ? "justify-start" : "justify-end"}`}>
        {list.map((a, i) => (
          <button
            key={a.id}
            type="button"
            onClick={() => setPreviewIdx(i)}
            title={a.name ? `${a.name} — cliquer pour agrandir` : "Cliquer pour agrandir"}
            className={`block cursor-zoom-in overflow-hidden border border-line bg-surface transition-colors hover:border-muted/50 ${vignette ? "rounded-md" : "rounded-xl"}`}
          >
            <img
              src={remoteUrl(attachmentUrl(id, a.id))}
              alt={a.name ?? "image jointe"}
              loading="lazy"
              className={vignette ? "block h-10 w-14 object-cover" : "block min-h-10 min-w-14 max-h-44 max-w-[14rem] object-contain"}
            />
          </button>
        ))}
      </div>
      {previewIdx !== null && <ImageLightbox images={items} startIndex={previewIdx} onClose={() => setPreviewIdx(null)} />}
    </>
  );
}

/**
 * Ce qu'une autre session a dit à celle-ci : le rapport de fin de tour d'une fille, ou le message d'une session de sa
 * famille. Une ligne, qui se déplie sur le message entier ; de là, on ouvre la session.
 */
function FromCard({ it, from }: { it: Extract<Item, { kind: "user" }>; from: From }) {
  const known = useStore((s) => Boolean(s.sessions[from.id]));
  return (
    <div className="ep" data-from={from.kind}>
      <Ligne
        d={D.message}
        detail={
          <div className="rounded-xl border border-line bg-raised px-4 py-3 text-ink">
            <Md text={it.text} />
            {known && (
              <button type="button" onClick={() => useStore.getState().select(from.id)} className="mt-2 text-xs text-muted underline underline-offset-2 hover:text-ink max-md:min-h-10">
                Ouvrir la session
              </button>
            )}
          </div>
        }
      >
        {libelleAuteur(from.kind)} <b className="font-medium text-ink">{from.title}</b> <span className="ml-1">{it.text.replace(/\s+/g, " ").trim().slice(0, 200)}</span>
      </Ligne>
    </div>
  );
}

/** Un avis du harnais (session liée, commande, hook) : une ligne, qui se déplie sur son texte, sans la balise qui l'entoure. */
function NoticeLine({ it }: { it: Extract<Item, { kind: "notice" }> }) {
  return (
    <div className="ep" data-notice={it.tag}>
      <Ligne d={GLYPH_FIN} detail={<pre className="max-h-80 overflow-auto rounded-xl border border-line bg-raised px-3 py-2 font-mono text-xs whitespace-pre-wrap text-muted [overflow-wrap:anywhere]">{it.text.trim().replace(/^<([\w-]+)>([\s\S]*)<\/\1>$/, "$2").trim()}</pre>}>
        {noticeLabel(it.tag, it.text)}
      </Ligne>
    </div>
  );
}

/** Un plan renvoyé à l'agent ; approuvé, c'est un livrable, en carte. */
function PlanLine({ plan }: { plan: PlanDoc }) {
  return (
    <div className="ep">
      <Ligne
        d={D.read}
        detail={
          <div className="max-h-[60vh] overflow-auto rounded-xl border border-line bg-raised px-4 py-3 text-sm text-ink">
            <Md text={plan.content} />
          </div>
        }
      >
        Plan renvoyé <span className="ml-1 text-ink">{plan.title.replace(/^plan\s*:\s*/i, "")}</span>
      </Ligne>
    </div>
  );
}

/** La fin d'une réponse : la copier, et la durée du tour. */
function FinReponse({ texte, durationMs }: { texte: string; durationMs: number | null }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="fin -ml-1.5 flex items-center gap-1 text-[13px] text-muted">
      <button type="button" onClick={() => copier(texte, setCopied)} aria-label={copied ? "Réponse copiée" : "Copier la réponse"} title="Copier la réponse" className="grid h-7 w-7 place-items-center rounded-[7px] hover:bg-hover hover:text-ink max-md:h-9 max-md:w-9">
        <Trait d={copied ? D.ok : M.copier} />
      </button>
      {durationMs !== null && <span className="tabular-nums">{dureeCourte(Math.max(1000, durationMs))}</span>}
    </div>
  );
}

function Erreur({ message, enCours }: { message: string; enCours?: boolean }) {
  const e = decoupeErreur(message, enCours);
  return (
    <div role="alert" className="flex gap-3 rounded-[14px] border border-line bg-raised px-4 py-3.5 text-[14px] leading-5 max-md:text-[15px]">
      <Trait d={GLYPH_FIN} className="mt-0.5 text-bad" />
      <div className="min-w-0">
        <div className="font-medium text-ink">{e.titre}</div>
        <div className="whitespace-pre-line text-muted">{e.suite}</div>
      </div>
    </div>
  );
}

/** Bulle utilisateur : les longs messages (> 6 lignes ou > 360 caractères) se replient automatiquement façon Antigravity. */
function UserBubble({ it }: { it: Extract<Item, { kind: "user" }> }) {
  // Plusieurs demandes parties ensemble : une seule bulle, chacune en bloc, son numéro (celui de la file) puis son
  // texte, ses vignettes dessous ; un espace entre les blocs, pas de filet (forme de Designer, 28/12).
  if (it.blocs && it.blocs.length > 1) return <LotBubble blocs={it.blocs} />;
  const { colles, reste } = deballer(it.text ?? "");
  const isLong = Boolean(reste && (reste.length > 360 || reste.split("\n").length > 6));
  const [expanded, setExpanded] = useState(false);
  const clamped = isLong && !expanded;
  return (
    <div className="flex flex-col items-end gap-1.5">
      {/* Un message jamais parti a perdu ses images avec lui : on dit seulement combien il en portait. */}
      {it.attachments && !it.lost && <Attachments list={it.attachments} />}
      {colles.map((t, k) => (
        <Brique key={k} texte={t} />
      ))}
      {(reste || (it.lost && !colles.length)) && (
        <div
          onClick={clamped ? () => setExpanded(true) : undefined}
          className={`relative max-w-[85%] rounded-xl px-4 py-2.5 text-base leading-relaxed whitespace-pre-wrap [overflow-wrap:anywhere] ${it.lost ? "border border-dashed border-line text-muted" : "border border-line/80 bg-user"} ${clamped ? "max-h-[10.5rem] cursor-pointer overflow-hidden" : ""}`}
        >
          {reste || (it.attachments ? `${it.attachments.length} image${it.attachments.length > 1 ? "s" : ""}` : "")}
          {clamped && (
            <div className="pointer-events-none absolute inset-x-0 bottom-0 flex items-end justify-end bg-gradient-to-t from-user via-user/90 to-transparent px-3 pt-8 pb-1.5">
              <span className="pointer-events-auto rounded-md border border-line bg-raised/90 px-2 py-0.5 text-xs font-medium text-muted hover:text-ink">
                Afficher tout
              </span>
            </div>
          )}
        </div>
      )}
      {isLong && expanded && (
        <button type="button" onClick={() => setExpanded(false)} className="px-1 text-2xs text-muted hover:text-ink">
          Replier le message
        </button>
      )}
      {it.lost && <div className="text-xs text-muted">Jamais parti : ce message attendait son tour quand l'agent s'est arrêté.</div>}
    </div>
  );
}

function TexteDuBloc({ texte }: { texte: string }) {
  const { colles, reste } = deballer(texte);
  return (
    <>
      {colles.map((t, k) => (
        <Brique key={k} texte={t} />
      ))}
      {reste && <div className="whitespace-pre-wrap [overflow-wrap:anywhere]">{reste}</div>}
    </>
  );
}

function LotBubble({ blocs }: { blocs: NonNullable<Extract<Item, { kind: "user" }>["blocs"]> }) {
  return (
    <div className="flex flex-col items-end gap-1">
      <ol aria-label={`${blocs.length} demandes envoyées ensemble`} className="max-w-[85%] space-y-3 rounded-xl border border-line/80 bg-user px-4 py-3 text-base leading-relaxed">
        {blocs.map((b) => (
          <li key={b.rang} className="flex gap-3">
            <span className="w-4 shrink-0 pt-[3px] text-xs text-muted tabular-nums">{b.rang}</span>
            <div className="min-w-0 flex-1 space-y-2">
              <TexteDuBloc texte={b.text} />
              {b.attachments && <Attachments list={b.attachments} start vignette />}
            </div>
          </li>
        ))}
      </ol>
      <span className="text-[11.5px] text-muted">{blocs.length} demandes, parties en un message</span>
    </div>
  );
}

/** L'envoi groupé se pose sous la dernière carte montrée de la réponse. */
function SuiteAvis({ liste, sid }: { liste: Livrable[]; sid: string | null }) {
  const tous = useContext(Montres);
  const ici = liste.map((l) => tous.get(l.cle)).find((m) => m && liste.some((l) => l.montre === m.montre));
  if (!sid || !ici) return null;
  const derniere = aJuger(tous.values(), ici.reponse).at(-1);
  return derniere && liste.some((l) => l.montre === derniere.montre) ? <EnvoiAvis sid={sid} reponse={ici.reponse} /> : null;
}

function Lancement({ id, title }: { id: string; title: string }) {
  const { id: sid, side } = useContext(Where);
  return <LigneLancement id={id} titre={title} sid={sid} cote={side} />;
}

/** Une ligne finie ne se redessine plus pendant que la dernière s'écrit. */
const Row = memo(function Row({ it, streaming = false }: { it: Rangee; streaming?: boolean }) {
  const transcriptView = useStore((s) => s.agentPrefs.transcriptView);
  const { id, side } = useContext(Where);
  const cwd = useStore((s) => (id ? s.sessions[id]?.cwd : undefined));
  const provider = useStore((s) => (id ? s.sessions[id]?.provider : undefined)) ?? "claude";
  const cto = useStore((s) => Boolean(id && s.sessions[id]?.cto));
  if (transcriptView === "focus" && (it.kind === "thinking" || it.kind === "notice" || it.kind === "gestes")) return null;
  switch (it.kind) {
    case "harnais":
      return <CarteHarnais it={it} provider={provider} side={side} />;
    case "vidage":
      // Visible aussi en lecture resserrée : c'est la frontière de ce que l'agent sait.
      return (
        <div role="separator" data-vidage className="flex items-center gap-3 py-2 text-2xs text-muted">
          <span className="h-px flex-1 bg-line" aria-hidden />
          <span className="shrink-0 text-center">
            <span className="font-medium text-ink">Conversation vidée</span> · l'agent ne garde rien de ce qui précède
          </span>
          <span className="h-px flex-1 bg-line" aria-hidden />
        </div>
      );
    case "gestes":
      return (
        <div className="ep">
          <LigneGestes
            gestes={it.groupes.flat()}
            sid={id}
            cwd={cwd}
            cote={side}
            detaille={transcriptView === "detailed"}
            avant={it.reflexions.length ? <div className="mb-1.5">{it.reflexions.map((r) => <Thinking key={r.key} it={r} moteur={provider} />)}</div> : undefined}
          />
        </div>
      );
    case "livrables":
      // Dans la vue à côté, on regarde sans agir : rien à ouvrir.
      return side ? null : (
        <div className="lv grid grid-cols-1 gap-2">
          {it.liste.map((l) => (
            <CarteLivrable key={l.cle} l={l} sid={id} />
          ))}
          <SuiteAvis liste={it.liste} sid={id} />
        </div>
      );
    case "fin":
      if (!cto || !porteProposition(it.texte)) return <FinReponse texte={it.texte} durationMs={it.durationMs} />;
      return (
        <div>
          <FinReponse texte={sansBloc(it.texte)} durationMs={it.durationMs} />
          {!side && <PropositionCto cle={`${id} ${it.key}`} texte={it.texte} />}
        </div>
      );
    case "user":
      // Écrit par une autre session : une ligne à gauche, qui dit qui parle.
      if (it.from) return <FromCard it={it} from={it.from} />;
      return <UserBubble it={it} />;
    case "assistant":
      return <SmoothMd text={cto ? sansBloc(it.text) : it.text} streaming={streaming} />;
    case "notice":
      return <NoticeLine it={it} />;
    case "avis": {
      // Sous le message qu'ils accompagnaient : le texte joint n'a pas été tapé par l'humain, il ne s'affiche pas.
      const n = comptesAvis(it.text);
      return (
        <div data-avis-joints className="flex items-center justify-end gap-1.5 text-meta text-muted">
          <Trait d={D.ok} taille={13} trait={1.6} />
          {n > 1 ? `Avec tes ${n} validations` : "Avec ta validation"}
        </div>
      );
    }
    case "plan":
      return <PlanLine plan={it.plan} />;
    case "thinking":
      return (
        <div className="ep">
          <Thinking it={it} moteur={provider} />
        </div>
      );
    case "said_in_thought":
      // Sa réponse est restée dans sa réflexion : on la lit comme une parole, en le disant.
      return (
        <div>
          <div className="mb-1 text-xs text-muted">Dit dans sa réflexion, avant sa question</div>
          <Md text={it.text} />
        </div>
      );
    case "subagent":
      return (
        <div className="ep">
          <Lancement id={it.id} title={it.title} />
        </div>
      );
    case "lancements":
      return (
        <div className="ep grid gap-1 justify-items-start">
          {it.items.map((x) => (
            <Lancement key={x.key} id={x.id} title={x.title} />
          ))}
        </div>
      );
    case "error":
      return <Erreur message={it.message} enCours={it.enCours} />;
    case "refused":
      return (
        <div className="ep">
          <Ligne d={D.garde} detail={<BlocRefus commande={it.title} />}>
            Bloqué : {it.message}
          </Ligne>
        </div>
      );
    case "question":
      return <Answered it={it} />;
    case "turn_end":
      return STOP[it.stopReason] ? (
        <div className="ep">
          <Ligne d={GLYPH_FIN} renvoi>
            {STOP[it.stopReason]}
          </Ligne>
        </div>
      ) : null;
  }
}, (a, b) => a.streaming === b.streaming && memeRangee(a.it, b.it));

const BlocRefus = ({ commande }: { commande: string }) => (
  <pre className="m-0 rounded-xl border border-line bg-raised px-3 py-2.5 font-mono text-xs whitespace-pre-wrap text-ink [overflow-wrap:anywhere]">{commande}</pre>
);

const PAGE = 60;

export function Thread({ sessionId, side = false }: { sessionId: string | null; side?: boolean }) {
  const tl = useFil(sessionId);
  const where = useMemo(() => ({ id: sessionId, side }), [sessionId, side]);
  const isLoading = useStore((s) => Boolean(sessionId && s.loading[sessionId]));
  const autoOpenFiles = useStore((s) => s.agentPrefs.autoOpenFiles);
  const busy = useStore((s) => Boolean(sessionId && s.sessions[sessionId]?.status === "running"));
  const doing = useStore((s) => (sessionId ? s.sessions[sessionId]?.doing : undefined));
  // Mené par HUD, ses commandes sont au-dessus de la saisie et dans Suivi : pas une troisième fois.
  const tasks = useStore((s) => (sessionId && s.sessions[sessionId]?.outside ? s.sessions[sessionId]?.tasks : undefined));
  const lastOpenedWrite = useRef<{ sid: string | null; id: string | null }>({ sid: null, id: null });
  useEffect(() => {
    // Trouver le dernier fichier écrit terminé dans la session ; au changement de session, mémoriser sans ouvrir.
    let latestId: string | null = null;
    let latestPath: string | null = null;
    for (let i = tl.items.length - 1; i >= 0 && !latestId; i--) {
      const it = tl.items[i]!;
      if (it.kind !== "tools") continue;
      for (let j = it.tools.length - 1; j >= 0; j--) {
        const t = it.tools[j]!;
        if (t.kind === "edit" && t.status === "completed") {
          const p = t.diff?.path ?? t.paths[0];
          if (p) {
            latestId = t.id;
            latestPath = p;
            break;
          }
        }
      }
    }
    if (lastOpenedWrite.current.sid !== sessionId) {
      lastOpenedWrite.current = { sid: sessionId, id: latestId };
      return;
    }
    if (autoOpenFiles && !side && tl.running && latestId && latestPath && latestId !== lastOpenedWrite.current.id) {
      lastOpenedWrite.current = { sid: sessionId, id: latestId };
      useStore.getState().openFile(latestPath);
    } else if (latestId) {
      lastOpenedWrite.current = { sid: sessionId, id: latestId };
    }
  }, [tl.items, tl.running, sessionId, autoOpenFiles, side]);
  const box = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  const dernierHaut = useRef(0);
  const allerEnBas = (el: HTMLElement) => {
    el.scrollTop = el.scrollHeight;
    dernierHaut.current = el.scrollTop;
  };
  const anchorHeight = useRef<number | null>(null);
  const [visible, setVisible] = useState(PAGE);
  useEffect(() => {
    setVisible(PAGE);
    stick.current = true;
    anchorHeight.current = null;
  }, [sessionId]);
  const transcriptView = useStore((s) => s.agentPrefs.transcriptView);
  const cwd = useStore((s) => (sessionId ? s.sessions[sessionId]?.cwd : undefined));
  const reflexionSeule = transcriptView === "reasoning" || transcriptView === "detailed";
  const shown = useMemo(() => rangees(tl.items, { cwd, reflexionSeule, running: tl.running }), [tl.items, cwd, reflexionSeule, tl.running]);
  const montres = useMontres(side ? null : sessionId, tl.items, tl.queued, tl.notes);
  const hiddenCount = Math.max(0, shown.length - visible);
  const slice = hiddenCount > 0 ? shown.slice(hiddenCount) : shown;
  const loadMore = () => {
    const el = box.current;
    if (el) anchorHeight.current = el.scrollHeight - el.scrollTop;
    setVisible((v) => v + PAGE);
  };
  // On suit le bas tant que l'humain n'a pas remonté le fil ; au chargement vers le haut, on garde sa position exacte.
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    if (anchorHeight.current !== null) {
      el.scrollTop = Math.max(0, el.scrollHeight - anchorHeight.current);
      anchorHeight.current = null;
    } else if (stick.current) {
      allerEnBas(el);
    }
  }, [tl, visible]);
  // Le fil grandit aussi sans événement : une image qui finit de se charger, un bloc qui se déplie, la saisie
  // qui change de hauteur. Collé en bas, on y reste ; sinon l'image arrivée se cache sous la saisie (22/12).
  const inner = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = box.current;
    const content = inner.current;
    if (!el || !content || typeof ResizeObserver === "undefined") return;
    const follow = new ResizeObserver(() => {
      if (stick.current && anchorHeight.current === null) allerEnBas(el);
    });
    follow.observe(content);
    follow.observe(el);
    return () => follow.disconnect();
  }, []);
  // Chez le CTO, à la fin d'un tour, tant qu'aucune pose n'est partie : jamais pendant qu'il travaille ou attend un accord.
  const chezCto = useStore((s) => Boolean(sessionId && !s.activeHostId && s.sessions[sessionId]?.cto && s.sessions[sessionId]?.status === "idle"));
  const provider = useStore((s) => (sessionId ? s.sessions[sessionId]?.provider : undefined)) ?? "claude";
  const installer = chezCto && !side && !isLoading && !tl.running && !tl.pending.length && !tl.asks.length && !tl.queued.length && !tl.items.some((it) => it.kind === "harnais");
  const last = tl.items[tl.items.length - 1];
  // Tant que l'agent travaille, quelque chose bouge en bas du fil : ce témoin s'effaçait dès son premier mot, et une
  // longue commande ne laissait rien voir (demandé le 28/12). Seules sa réflexion en cours (elle a le sien) et une
  // demande qui attend l'humain le remplacent.
  const geste = useGesteCalme(doing);
  const arret = useArret(sessionId);
  const waiting = tl.running && tl.pending.length === 0 && tl.asks.every((a) => a.deferred !== undefined) && !(last?.kind === "thinking" && last.endedAt === null);
  const fait = last?.kind === "assistant" ? "Écrit…" : last?.kind === "tools" && last.tools.some((t) => t.status === "pending" || t.status === "in_progress") ? "Travaille…" : "Réfléchit…";
  return (
    <Where.Provider value={where}>
      <Montres.Provider value={montres}>
      <div
        ref={box}
        onScroll={(e) => {
          const el = e.currentTarget;
          stick.current = suitLeBas(stick.current, dernierHaut.current, el);
          dernierHaut.current = el.scrollTop;
          if (hiddenCount > 0 && el.scrollTop < 120) loadMore();
        }}
        data-fil
        className="min-h-0 flex-1 overflow-y-auto"
      >
        {/* Tout texte du fil se coupe au besoin, même un mot sans espace : une erreur de 258 caractères
            d'un seul tenant élargissait le fil et le faisait défiler de côté (Harness, 27/12). Les blocs
            de code gardent leur propre défilement. */}
        <div ref={inner} className="fil mx-auto max-w-3xl min-w-0 px-4 pt-6 pb-10 [overflow-wrap:anywhere] sm:px-6" aria-live="polite">
          {hiddenCount > 0 && (
            <div className="flex justify-center pb-1">
              <button
                type="button"
                onClick={loadMore}
                className="rounded-full border border-line bg-surface px-3.5 py-1 text-xs text-muted hover:bg-hover hover:text-ink"
              >
                Afficher les messages plus anciens ({hiddenCount} de plus)
              </button>
            </div>
          )}
          {isLoading && shown.length === 0 && (
            <div className="flex items-center justify-center gap-2.5 py-8 text-sm text-muted">
              <HudLoader moteur={provider} size={24} />
              Chargement de l'historique…
            </div>
          )}
          {slice.map((it, idx) => (
            <Row key={it.key} it={it} streaming={tl.running && idx === slice.length - 1 && it.kind === "assistant"} />
          ))}
          {/* La liste de tâches de l'agent, sous son dernier message. */}
          {tl.plan && <Tasks plan={tl.plan} />}
          {(waiting || (busy && !tl.running && tl.pending.length === 0 && tl.asks.length === 0)) && (
            <div className="flex items-center gap-2.5 pt-1 text-sm text-muted" role="status" aria-label="L'agent travaille">
              <ActivityGlyph moteur={provider} kind={geste ?? "think"} size={20} />
              <span>{arret === "demande" ? "Interruption…" : arret ? "L'agent tarde à s'arrêter" : geste ? `${VERB[geste]}…` : fait}</span>
            </div>
          )}
          {tasks?.length ? <TasksLine tasks={tasks} moteur={provider} fixe={tl.running || busy || waiting} /> : null}
          {sessionId && <Waiting sessionId={sessionId} />}
          {installer && <InstallerDansLeFil provider={provider} />}
        </div>
      </div>
      </Montres.Provider>
    </Where.Provider>
  );
}

/** Écrit et pas encore reçu par le service : affiché jusqu'au retour du réseau. */
function Waiting({ sessionId }: { sessionId: string }) {
  const envois = useStore((s) => s.envois);
  const host = useStore((s) => s.activeHostId);
  const connected = useStore((s) => s.connected);
  const mine = envois.filter((e) => e.sessionId === sessionId && e.host === host);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!mine.length) return;
    setNow(Date.now());
    const tick = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(tick);
  }, [mine.length]);
  // Parti à l'instant et la liaison est là : pas encore la peine de le dire en attente.
  const shown = mine.filter((e) => !connected || e.refused || now - e.at > 3000);
  if (!shown.length) return null;
  return (
    <div className="ml-auto w-full max-w-md rounded-2xl border border-line bg-raised/55 text-sm" role="status">
      <p className="px-3.5 py-2 text-xs font-medium text-muted">{shown.length === 1 ? "1 message en attente du réseau" : `${shown.length} messages en attente du réseau`}</p>
      {shown.map((e) => (
        <div key={e.clientId} className="flex items-center gap-2.5 border-t border-line/70 py-1.5 pl-3.5 pr-2">
          <span className="min-w-0 flex-1">
            <span className="line-clamp-2">{e.text || pluriel(e.images?.length ?? 0, "image")}</span>
            {e.refused && <span className="block text-xs text-accent-text">Refusé : {e.refused}</span>}
          </span>
          {e.refused && <button onClick={() => retryEnvoi(e.clientId)} className="text-xs font-medium hover:text-ink">Renvoyer</button>}
          <button onClick={() => dropEnvoi(e.clientId)} aria-label="Retirer" className="px-2 text-muted hover:text-ink">✕</button>
        </div>
      ))}
    </div>
  );
}

/** Le programme que l'agent a laissé tourner : une ligne sous le fil, qui se déplie sur son nom et sa durée. Immobile quand l'agent travaille : une seule animation. */
function TasksLine({ tasks, moteur, fixe }: { moteur: ProviderId; tasks: NonNullable<SessionSummary["tasks"]>; fixe: boolean }) {
  const [open, setOpen] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!open) return;
    setNow(Date.now());
    const tick = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(tick);
  }, [open]);
  const spent = (since: number) => {
    const s = Math.max(0, Math.floor((now - since) / 1000));
    if (s < 60) return `${s} s`;
    return s < 3600 ? `${Math.floor(s / 60)} min ${String(s % 60).padStart(2, "0")}` : `${Math.floor(s / 3600)} h ${String(Math.floor(s / 60) % 60).padStart(2, "0")}`;
  };
  const onlyServe = tasks.every((t) => t.kind === "serve");
  const label = onlyServe
    ? tasks.length === 1 ? "1 page servie" : `${tasks.length} pages servies`
    : tasks.length === 1 ? "1 tâche de fond" : `${tasks.length} tâches de fond`;
  return (
    <div className="pt-1 text-sm text-muted">
      <button onClick={() => setOpen(!open)} aria-expanded={open} className="flex items-center gap-2.5 hover:text-ink">
        <ActivityGlyph moteur={moteur} kind={onlyServe ? "serve" : "task"} size={20} fixe={fixe} />
        <span>{label}</span>
        <Caret open={open} />
      </button>
      {open && (
        <ul className="mt-1.5 space-y-1.5 pl-[30px]">
          {tasks.map((t) => (
            <li key={t.id}>
              <span className="block text-ink/90">{t.title}</span>
              <span className="text-2xs tabular-nums">{t.kind === "agent" ? "Sous-agent" : t.kind === "serve" ? "Page servie" : "Programme"} · {spent(t.since)}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Une seconde session, suivie à côté de la principale : on la regarde vivre, et un geste y porte la saisie. */
export function Beside({ session }: { session: SessionSummary }) {
  const tl = useFilCalme(session.id);
  const { select, unsplit } = usePick("select", "unsplit");
  const state =
    tl.pending.length > 0 || session.status === "waiting_permission"
      ? { text: "Attend ton autorisation — répondre", call: true }
      : tl.asks.length > 0 || session.status === "waiting_question"
        ? { text: "Te pose une question — répondre", call: true }
        : tl.running || session.status === "running"
          ? { text: "Travaille… — écrire ici", call: false }
          : { text: "Écrire dans cette session", call: false };
  return (
    <section aria-label={`À côté : ${session.title}`} className="hidden min-w-0 flex-1 flex-col border-l border-line lg:flex">
      <header className="bar flex shrink-0 items-center gap-2 px-3 pt-[max(0.5rem,env(safe-area-inset-top))] pb-2">
        <Marque service={session.provider} className="ml-1" />
        <h2 className="min-w-0 truncate text-sm font-medium">{session.title}</h2>
        <button onClick={unsplit} aria-label="Fermer la vue à côté" title="Fermer la vue à côté" className="ml-auto grid h-9 w-9 shrink-0 place-items-center rounded-lg text-muted hover:bg-surface hover:text-ink">
          ×
        </button>
      </header>
      <Thread sessionId={session.id} side />
      <div className="shrink-0 px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
        <button onClick={() => select(session.id)} className={`flex min-h-11 w-full items-center justify-center gap-2 rounded-3xl border px-4 py-2 text-sm ${state.call ? "border-transparent bg-sel font-medium text-accent-text" : "border-line bg-raised text-muted hover:text-ink"}`}>
          {(state.call || tl.running) && <span className={`h-2 w-2 rounded-full ${state.call ? "bg-accent" : "bg-live"}`} aria-hidden />}
          {state.text}
        </button>
      </div>
    </section>
  );
}
