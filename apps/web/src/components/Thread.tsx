// Le fil de conversation : messages, réflexion repliée, et — le point clé — les
// appels d'outils regroupés en une ligne discrète qu'on déplie pour le détail.
import { createContext, memo, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import Markdown from "react-markdown";
import rehypeHighlight from "rehype-highlight";
import remarkGfm from "remark-gfm";
import { attachmentUrl } from "../lib/compose.ts";
import { dropEnvoi, remoteUrl, retryEnvoi, useStore } from "../lib/store.ts";
import { nextRevealLength } from "../lib/stream.ts";
import { commandFamily } from "../lib/term.ts";
import { Tasks } from "./Composer.tsx";
import { ActivityGlyph, VERB } from "./ActivityGlyph.tsx";
import { HudLoader } from "./HudLoader.tsx";
import { ImageLightbox } from "./ImageLightbox.tsx";
import { IconeAuteur, libelleAuteur } from "./Auteur.tsx";
import type { Attachment, SessionSummary } from "../../../../packages/protocol/src/index.ts";
import { bundle, bundleLabel, noticeLabel, summarize, thinkingSeconds, toolLabel, type From, type Item, type Shown, type Timeline, type Tool } from "../lib/timeline.ts";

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
  const btn = "grid h-7 w-7 place-items-center rounded-md text-muted hover:bg-bg hover:text-ink";
  return (
    <div className="group/code relative">
      <pre {...p}>{children}</pre>
      <div className="absolute top-1.5 right-1.5 flex items-center gap-0.5 rounded-lg bg-surface/90 opacity-70 group-hover/code:opacity-100 focus-within:opacity-100">
        {canRun && (
          <button onClick={() => void useStore.getState().runCommand(id!, text)} aria-label="Lancer dans le terminal" title="Lancer dans le terminal de la session" className={btn}>
            <svg width="13" height="13" viewBox="0 0 14 14" aria-hidden>
              <path d="M4 2.5v9l7.5-4.5z" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" />
            </svg>
          </button>
        )}
        <button
          onClick={() => {
            void navigator.clipboard?.writeText(text).then(() => {
              setCopied(true);
              setTimeout(() => setCopied(false), 1500);
            });
          }}
          aria-label={copied ? "Copié" : "Copier"}
          title={copied ? "Copié" : "Copier"}
          className={btn}
        >
          {copied ? (
            <svg width="13" height="13" viewBox="0 0 14 14" aria-hidden>
              <path d="M3 7.5 6 10.5l5-6" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          ) : (
            <svg width="13" height="13" viewBox="0 0 14 14" aria-hidden>
              <path d="M4.5 4.5h7v7h-7zM2.5 9.5v-7h7" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round" />
            </svg>
          )}
        </button>
      </div>
    </div>
  );
}

function localFileHref(href: string): string | null {
  if (!href || /^(https?:|mailto:|#)/i.test(href)) return null;
  let p = href;
  if (/^file:\/\//i.test(p)) {
    try {
      p = decodeURIComponent(p.replace(/^file:\/{2,3}/i, ""));
    } catch {
      p = p.replace(/^file:\/{2,3}/i, "");
    }
  }
  p = p.replace(/#.*$/, "").trim();
  return p || null;
}

export const Md = memo(function Md({ text }: { text: string }) {
  const { side } = useContext(Where);
  return (
    <div className="prose-msg">
      <Markdown
        remarkPlugins={[remarkGfm]}
        rehypePlugins={[[rehypeHighlight, { detect: false, ignoreMissing: true }]]}
        components={{
          pre: CodeBlock,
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
        }}
      >
        {text}
      </Markdown>
    </div>
  );
});

/** Révèle progressivement un texte en cours de streaming à 60 i/s pour éviter l'effet par à-coups. */
function useSmoothText(text: string, active: boolean): { shown: string; revealing: boolean } {
  const [len, setLen] = useState(() => (active ? 0 : text.length));
  const lenRef = useRef(len);
  const textRef = useRef(text);
  textRef.current = text;

  useEffect(() => {
    const reduced = typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    if (!active || reduced || text.length < lenRef.current) {
      lenRef.current = text.length;
      setLen(text.length);
      return;
    }
    if (lenRef.current >= text.length) return;
    let raf = 0;
    const tick = () => {
      const target = textRef.current;
      const next = nextRevealLength(lenRef.current, target.length, target);
      lenRef.current = next;
      setLen(next);
      if (next < target.length) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [text, active]);

  if (!active || len >= text.length) return { shown: text, revealing: false };
  return { shown: text.slice(0, len), revealing: true };
}

function SmoothMd({ text, streaming }: { text: string; streaming: boolean }) {
  const { shown, revealing } = useSmoothText(text, streaming);
  const live = streaming || revealing;
  return (
    <div className={live ? "stream-live" : undefined}>
      <Md text={shown} />
    </div>
  );
}

function Thinking({ it }: { it: Extract<Item, { kind: "thinking" }> }) {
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
  return (
    <div className="text-sm text-muted">
      <button onClick={() => setOpen(!open)} aria-expanded={open} className="flex items-center gap-2 rounded-md px-1 py-0.5 hover:text-ink">
        {live ? <HudLoader size={16} /> : <Caret open={open} />}
        <span className={live ? "shimmer-text" : undefined}>
          {live ? `Réflexion · ${secs} s` : `Réflexion · ${secs} s`}
        </span>
        {live && <Caret open={open} />}
      </button>
      {open && <div className="mt-1.5 ml-[5px] border-l border-line/80 pl-3.5 text-xs whitespace-pre-wrap leading-relaxed text-muted/90">{shown}</div>}
    </div>
  );
}

const GLYPH: Record<string, string> = { completed: "✓", failed: "✕", pending: "·", in_progress: "·" };

/** Un diff avant/après, ligne à ligne (simple : lignes retirées puis ajoutées autour du commun). */
export function DiffView({ oldText, newText }: { oldText: string | null; newText: string }) {
  const a = (oldText ?? "").split("\n");
  const b = newText.split("\n");
  let head = 0;
  while (head < a.length && head < b.length && a[head] === b[head]) head++;
  let tail = 0;
  while (tail < a.length - head && tail < b.length - head && a[a.length - 1 - tail] === b[b.length - 1 - tail]) tail++;
  const ctx = 2;
  const rows: { sign: " " | "-" | "+"; text: string }[] = [];
  for (const l of a.slice(Math.max(0, head - ctx), head)) rows.push({ sign: " ", text: l });
  for (const l of a.slice(head, a.length - tail)) rows.push({ sign: "-", text: l });
  for (const l of b.slice(head, b.length - tail)) rows.push({ sign: "+", text: l });
  for (const l of b.slice(b.length - tail, b.length - tail + ctx)) rows.push({ sign: " ", text: l });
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

function ToolRow({ t }: { t: Tool }) {
  const { side } = useContext(Where);
  const [open, setOpen] = useState(false);
  const has = Boolean(t.output || t.diff || t.input);
  const live = t.status === "pending" || t.status === "in_progress";
  // Un fichier lu ou écrit par l'agent s'ouvre à côté du fil.
  const file = (t.kind === "read" || t.kind === "edit") && t.status === "completed" ? (t.diff?.path ?? t.paths[0]) : undefined;
  return (
    <div>
      <div className="flex items-center gap-1">
        <button
          onClick={() => has && setOpen(!open)}
          aria-expanded={has ? open : undefined}
          className={`flex min-w-0 flex-1 items-center gap-2 rounded px-1 py-0.5 text-left ${has ? "hover:text-ink" : "cursor-default"}`}
        >
          <span className={`w-3 shrink-0 text-center ${t.status === "failed" ? "text-bad" : live ? "dot-live text-live" : "text-ok"}`}>{GLYPH[t.status]}</span>
          <span className="truncate font-mono text-xs" title={t.paths[0] ?? t.title}>{toolLabel(t.kind, t.title, t.paths)}</span>
        </button>
        {file && !side && (
          <button onClick={() => useStore.getState().openFile(file)} className="shrink-0 rounded px-1.5 py-0.5 text-xs text-muted hover:bg-surface hover:text-ink">
            Ouvrir
          </button>
        )}
      </div>
      {open && (
        <div className="mt-1 mb-2 ml-5 space-y-2">
          {t.diff && (
            <div>
              <div className="mb-1 font-mono text-xs text-muted">{t.diff.path}</div>
              <DiffView oldText={t.diff.oldText} newText={t.diff.newText} />
            </div>
          )}
          {t.output && (
            <pre className="max-h-72 overflow-auto rounded-lg border border-line bg-surface p-3 font-mono text-xs leading-[1.55] whitespace-pre-wrap">{t.output}</pre>
          )}
          {!t.diff && !t.output && t.input !== undefined && (
            <pre className="max-h-48 overflow-auto rounded-lg border border-line bg-surface p-3 font-mono text-xs whitespace-pre-wrap">
              {typeof t.input === "string" ? t.input : JSON.stringify(t.input, null, 2)}
            </pre>
          )}
        </div>
      )}
    </div>
  );
}

function isAntigravityArtifact(path: string, input: unknown): boolean {
  const norm = path.replace(/\\/g, "/");
  const meta = input && typeof input === "object" ? (input as Record<string, any>).ArtifactMetadata : null;
  if (meta && typeof meta === "object") return meta.UserFacing !== false;
  const marker = "/.gemini/antigravity-cli/brain/";
  const idx = norm.indexOf(marker);
  if (idx < 0) return false;
  const rest = norm.slice(idx + marker.length);
  const slash = rest.indexOf("/");
  if (slash < 0) return false;
  const rel = rest.slice(slash + 1);
  if (!rel || rel.startsWith(".system_generated/") || rel.startsWith("scratch/") || rel.includes("/.system_generated/") || rel.includes("/scratch/")) return false;
  return /\.(?:md|markdown)$/i.test(rel);
}

function htmlPagesInTools(tools: Tool[]): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const t of tools) {
    if (t.kind !== "edit" || t.status !== "completed") continue;
    const inp = t.input && typeof t.input === "object" ? (t.input as Record<string, any>) : null;
    const p = t.diff?.path ?? t.paths[0] ?? (typeof inp?.Path === "string" ? inp.Path : typeof inp?.path === "string" ? inp.path : undefined);
    if (!p || (!/\.html?$/i.test(p) && !isAntigravityArtifact(p, t.input))) continue;
    const key = p.replace(/\\/g, "/").toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(p);
  }
  return out;
}

/** Carte interactive directe dans le fil dès qu'un agent crée/modifie une page HTML ou maquette. */
function HtmlPreviewCards({ paths }: { paths: string[] }) {
  const { side } = useContext(Where);
  if (!paths.length || side) return null;
  return (
    <div className="mt-2 space-y-1.5">
      {paths.map((p) => {
        const clean = p.replace(/\\/g, "/");
        const name = clean.split("/").pop() ?? clean;
        return (
          <button
            key={p}
            type="button"
            onClick={() => useStore.getState().openFile(p)}
            className="group/page flex w-full items-center gap-3 rounded-xl border border-line bg-raised px-3.5 py-2.5 text-left transition-colors hover:border-muted/50 hover:bg-hover"
          >
            <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg border border-transparent bg-sel text-accent-text">
              <svg width="15" height="15" viewBox="0 0 16 16" aria-hidden>
                <path d="M3 2.5h6.5L13 6v7.5H3zM9.5 2.5V6H13" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-medium text-ink">{name}</span>
              <span className="block truncate font-mono text-2xs text-muted">{clean}</span>
            </span>
            <span className="shrink-0 rounded-lg border border-line bg-surface px-2.5 py-1 text-xs font-medium text-ink group-hover/page:border-muted/50 group-hover/page:text-accent-text">
              Ouvrir l'aperçu →
            </span>
          </button>
        );
      })}
    </div>
  );
}

function Tools({ it, inBundle = false }: { it: Extract<Item, { kind: "tools" }>; inBundle?: boolean }) {
  const transcriptView = useStore((s) => s.agentPrefs.transcriptView);
  const [open, setOpen] = useState(transcriptView === "detailed");
  useEffect(() => {
    setOpen(transcriptView === "detailed");
  }, [transcriptView]);
  const s = summarize(it.tools);
  const htmlPages = inBundle ? [] : htmlPagesInTools(it.tools);
  return (
    <div className="text-sm text-muted">
      <button onClick={() => setOpen(!open)} aria-expanded={open} className="flex items-center gap-2 rounded px-1 py-0.5 text-left hover:text-ink">
        <Caret open={open} />
        <span>{s.text}</span>
        {s.running && <span className="dot-live h-1.5 w-1.5 rounded-full bg-live" aria-hidden />}
      </button>
      {open && (
        <div className="mt-1 ml-[5px] space-y-0.5 border-l border-line pl-3">
          {it.tools.map((t) => (
            <ToolRow key={t.id} t={t} />
          ))}
        </div>
      )}
      <HtmlPreviewCards paths={htmlPages} />
    </div>
  );
}

/** Une question passée, en une ligne par question : ce qui a été demandé, ce qui a été répondu. */
function Answered({ it }: { it: Extract<Item, { kind: "question" }> }) {
  const r = it.resolved;
  if (!r) return null; // encore ouverte : sa carte est au-dessus de la barre de saisie
  return (
    <div className="rounded-xl border border-line px-4 py-2.5 text-sm">
      {it.questions.map((q, i) => {
        const a = r.answers?.[i];
        const said = a ? [...a.selected, ...(a.other ? [a.other] : [])].join(" · ") : r.outcome === "cancelled" ? "annulée" : "écartée";
        return (
          <div key={i} className="flex flex-wrap gap-x-2 py-0.5 leading-relaxed">
            <span className="text-muted [overflow-wrap:anywhere]">{q.header ?? q.question}</span>
            <span className={`[overflow-wrap:anywhere] ${a ? "font-medium" : "text-muted italic"}`}>{said}</span>
          </div>
        );
      })}
    </div>
  );
}

const STOP: Record<string, string> = { cancelled: "Interrompu", max_tokens: "Limite de longueur atteinte", refusal: "Refus du modèle", max_turn_requests: "Limite d'étapes atteinte" };

/** Les images jointes à un message : vignettes cliquables ouvrant la visionneuse plein écran (zoom, copie, téléchargement). */
export function Attachments({ list }: { list: Attachment[] }) {
  const { id } = useContext(Where);
  const [previewIdx, setPreviewIdx] = useState<number | null>(null);
  if (!id) return null;
  const items = list.map((a) => ({ src: remoteUrl(attachmentUrl(id, a.id)), name: a.name ?? "image.png" }));
  return (
    <>
      <div className="flex flex-wrap justify-end gap-2">
        {list.map((a, i) => (
          <button
            key={a.id}
            type="button"
            onClick={() => setPreviewIdx(i)}
            title={a.name ? `${a.name} — cliquer pour agrandir` : "Cliquer pour agrandir"}
            className="block cursor-zoom-in overflow-hidden rounded-xl border border-line bg-surface transition-colors hover:border-muted/50"
          >
            <img src={remoteUrl(attachmentUrl(id, a.id))} alt={a.name ?? "image jointe"} loading="lazy" className="block max-h-44 max-w-[14rem] object-contain" />
          </button>
        ))}
      </div>
      {previewIdx !== null && <ImageLightbox images={items} startIndex={previewIdx} onClose={() => setPreviewIdx(null)} />}
    </>
  );
}

/** Le chevron des lignes repliées : vers la droite fermé, vers le bas ouvert. */
function Chevron({ open }: { open: boolean }) {
  return (
    <svg width="12" height="12" viewBox="0 0 16 16" aria-hidden className={`shrink-0 transition-transform ${open ? "rotate-90" : ""}`}>
      <path d="M6 3.5 10.5 8 6 12.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/**
 * Ce qu'une autre session a dit à celle-ci : le rapport de fin de tour d'une
 * fille, ou le message d'une session de sa famille. Replié sur une ligne, comme
 * dans l'app Claude ; il se déplie pour le lire. Toucher le nom ouvre la session.
 */
function FromCard({ it, from }: { it: Extract<Item, { kind: "user" }>; from: From }) {
  const known = useStore((s) => Boolean(s.sessions[from.id]));
  const [open, setOpen] = useState(false);
  const toggle = () => setOpen(!open);
  return (
    <div data-from={from.kind} className="min-w-0 [overflow-wrap:anywhere]">
      <div className="flex items-center gap-1.5 text-meta text-muted">
        <button onClick={toggle} aria-expanded={open} className="flex items-center gap-1.5 hover:text-ink">
          <IconeAuteur kind={from.kind} />
          <span>{libelleAuteur(from.kind)}</span>
        </button>
        {known ? (
          <button onClick={() => useStore.getState().select(from.id)} className="font-medium text-ink underline-offset-2 hover:underline">
            {from.title}
          </button>
        ) : (
          <span className="font-medium text-ink">{from.title}</span>
        )}
        <button onClick={toggle} aria-label={open ? "Replier" : "Déplier"} className="rounded p-0.5 hover:text-ink">
          <Chevron open={open} />
        </button>
      </div>
      {open && (
        <div className="mt-2 rounded-2xl border border-line bg-surface px-4 py-3">
          <Md text={it.text} />
        </div>
      )}
    </div>
  );
}

/** Un avis glissé dans la conversation (session liée, commande, hook) : une ligne, qui se déplie sur son texte brut. */
function NoticeLine({ it }: { it: Extract<Item, { kind: "notice" }> }) {
  const [open, setOpen] = useState(false);
  return (
    <div data-notice={it.tag} className="min-w-0">
      <button onClick={() => setOpen(!open)} aria-expanded={open} className="flex items-center gap-1.5 text-meta text-muted hover:text-ink">
        <span>{noticeLabel(it.tag, it.text)}</span>
        <Chevron open={open} />
      </button>
      {open && <pre className="mt-2 max-h-80 overflow-auto rounded-xl border border-line bg-surface px-3 py-2 font-mono text-xs whitespace-pre-wrap text-muted [overflow-wrap:anywhere]">{it.text.trim()}</pre>}
    </div>
  );
}

/** Plusieurs choses dites en passant, réunies en une ligne grise qui se déplie sur chacune. */
function Bundle({ items }: { items: Item[] }) {
  const transcriptView = useStore((s) => s.agentPrefs.transcriptView);
  const [open, setOpen] = useState(transcriptView === "detailed");
  useEffect(() => {
    setOpen(transcriptView === "detailed");
  }, [transcriptView]);
  const l = bundleLabel(items);
  const htmlPages = useMemo(() => {
    const allTools: Tool[] = [];
    for (const it of items) if (it.kind === "tools") allTools.push(...it.tools);
    return htmlPagesInTools(allTools);
  }, [items]);
  return (
    <div className="text-sm text-muted">
      <button onClick={() => setOpen(!open)} aria-expanded={open} className="flex items-center gap-2 rounded px-1 py-0.5 text-left hover:text-ink">
        <Caret open={open} />
        <span>{l.text}</span>
        {l.running && <span className="dot-live h-1.5 w-1.5 rounded-full bg-live" aria-hidden />}
      </button>
      {open && (
        <div className="mt-1.5 ml-[5px] space-y-2 border-l border-line pl-3">
          {items.map((it) => (
            <Row key={it.key} it={it} inBundle />
          ))}
        </div>
      )}
      <HtmlPreviewCards paths={htmlPages} />
    </div>
  );
}

/** Bulle utilisateur : les longs messages (> 6 lignes ou > 360 caractères) se replient automatiquement façon Antigravity. */
function UserBubble({ it }: { it: Extract<Item, { kind: "user" }> }) {
  const isLong = Boolean(it.text && (it.text.length > 360 || it.text.split("\n").length > 6));
  const [expanded, setExpanded] = useState(false);
  const clamped = isLong && !expanded;
  return (
    <div className="flex flex-col items-end gap-1.5">
      {/* Un message jamais parti a perdu ses images avec lui : on dit seulement combien il en portait. */}
      {it.attachments && !it.lost && <Attachments list={it.attachments} />}
      {(it.text || it.lost) && (
        <div
          onClick={clamped ? () => setExpanded(true) : undefined}
          className={`relative max-w-[85%] rounded-xl px-4 py-2.5 text-base leading-relaxed whitespace-pre-wrap [overflow-wrap:anywhere] ${it.lost ? "border border-dashed border-line text-muted" : "border border-line/80 bg-user"} ${clamped ? "max-h-[10.5rem] cursor-pointer overflow-hidden" : ""}`}
        >
          {it.text || (it.attachments ? `${it.attachments.length} image${it.attachments.length > 1 ? "s" : ""}` : "")}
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

function Row({ it, streaming = false, inBundle = false }: { it: Shown; streaming?: boolean; inBundle?: boolean }) {
  const transcriptView = useStore((s) => s.agentPrefs.transcriptView);
  if (transcriptView === "focus" && !inBundle) {
    if (it.kind === "thinking" || it.kind === "notice") return null;
    if (it.kind === "tools") {
      const htmlPages = htmlPagesInTools(it.tools);
      return htmlPages.length ? <HtmlPreviewCards paths={htmlPages} /> : null;
    }
    if (it.kind === "bundle") {
      const allTools: Tool[] = [];
      for (const sub of it.items) if (sub.kind === "tools") allTools.push(...sub.tools);
      const htmlPages = htmlPagesInTools(allTools);
      return htmlPages.length ? <HtmlPreviewCards paths={htmlPages} /> : null;
    }
  }
  switch (it.kind) {
    case "bundle":
      return <Bundle items={it.items} />;
    case "user":
      // Écrit par une autre session : une carte à gauche, qui dit qui parle et mène à elle.
      if (it.from) return <FromCard it={it} from={it.from} />;
      return <UserBubble it={it} />;
    case "assistant":
      return streaming ? <SmoothMd text={it.text} streaming /> : <Md text={it.text} />;
    case "notice":
      return <NoticeLine it={it} />;
    case "thinking":
      return <Thinking it={it} />;
    case "said_in_thought":
      // Sa réponse est restée dans sa réflexion : on la lit comme une parole, en le disant.
      return (
        <div>
          <div className="mb-1 text-xs text-muted">Dit dans sa réflexion, avant sa question</div>
          <Md text={it.text} />
        </div>
      );
    case "tools":
      return <Tools it={it} inBundle={inBundle} />;
    case "error":
      return (
        <div role="alert" className="rounded-xl border border-bad/40 bg-bad/10 px-4 py-2.5 text-sm text-bad">
          {it.message}
        </div>
      );
    case "refused":
      return (
        <div className="flex items-start gap-2 text-sm text-muted">
          <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden className="mt-0.5 shrink-0">
            <path d="M8 1.8 13 3.6v4c0 3-2.2 5.4-5 6.6-2.8-1.2-5-3.6-5-6.6v-4zM5.8 5.8l4.4 4.4M10.2 5.8l-4.4 4.4" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          <span className="min-w-0 [overflow-wrap:anywhere]">
            Refusé par HUD : {it.message}. <span className="font-mono text-xs">{it.title}</span>
          </span>
        </div>
      );
    case "question":
      return <Answered it={it} />;
    case "turn_end":
      return STOP[it.stopReason] ? <div className="text-xs text-muted">{STOP[it.stopReason]}</div> : null;
  }
}

const PAGE = 60;

export function Thread({ tl, sessionId, side = false }: { tl: Timeline; sessionId: string | null; side?: boolean }) {
  const where = useMemo(() => ({ id: sessionId, side }), [sessionId, side]);
  const isLoading = useStore((s) => Boolean(sessionId && s.loading[sessionId]));
  const autoOpenFiles = useStore((s) => s.agentPrefs.autoOpenFiles);
  const busy = useStore((s) => Boolean(sessionId && s.sessions[sessionId]?.status === "running"));
  const doing = useStore((s) => (sessionId ? s.sessions[sessionId]?.doing : undefined));
  const tasks = useStore((s) => (sessionId ? s.sessions[sessionId]?.tasks : undefined));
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
  const anchorHeight = useRef<number | null>(null);
  const [visible, setVisible] = useState(PAGE);
  useEffect(() => {
    setVisible(PAGE);
    stick.current = true;
    anchorHeight.current = null;
  }, [sessionId]);
  const shown = useMemo(() => bundle(tl.items), [tl.items]);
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
      el.scrollTop = el.scrollHeight;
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
      if (stick.current && anchorHeight.current === null) el.scrollTop = el.scrollHeight;
    });
    follow.observe(content);
    follow.observe(el);
    return () => follow.disconnect();
  }, []);
  const last = tl.items[tl.items.length - 1];
  // L'agent travaille sans rien montrer encore : après un message, ou après une réponse à sa question.
  const waiting = tl.running && tl.pending.length === 0 && (!last || last.kind === "user" || last.kind === "turn_end" || (last.kind === "question" && Boolean(last.resolved)));
  return (
    <Where.Provider value={where}>
      <div
        ref={box}
        onScroll={(e) => {
          const el = e.currentTarget;
          stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
          if (hiddenCount > 0 && el.scrollTop < 120) loadMore();
        }}
        className="min-h-0 flex-1 overflow-y-auto"
      >
        <div ref={inner} className="mx-auto max-w-3xl space-y-4 px-4 pt-6 pb-10 sm:px-6" aria-live="polite">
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
              <HudLoader size={24} />
              Chargement de l'historique…
            </div>
          )}
          {slice.map((it, idx) => (
            <Row key={it.key} it={it} streaming={tl.running && idx === slice.length - 1 && it.kind === "assistant"} />
          ))}
          {/* La liste de tâches de l'agent, sous son dernier message. */}
          {tl.plan && <Tasks plan={tl.plan} />}
          {(waiting || (busy && tl.pending.length === 0 && tl.asks.length === 0)) && (
            <div className="flex items-center gap-2.5 pt-1 text-sm" role="status">
              <ActivityGlyph kind={doing ?? "think"} size={20} />
              <span className="shimmer-text">{VERB[doing ?? "think"]}…</span>
            </div>
          )}
          {tasks?.length ? <TasksLine tasks={tasks} /> : null}
          {sessionId && <Waiting sessionId={sessionId} />}
        </div>
      </div>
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
            <span className="line-clamp-2">{e.text || `${e.images?.length ?? 0} image(s)`}</span>
            {e.refused && <span className="block text-xs text-accent">Refusé : {e.refused}</span>}
          </span>
          {e.refused && <button onClick={() => retryEnvoi(e.clientId)} className="text-xs font-medium hover:text-ink">Renvoyer</button>}
          <button onClick={() => dropEnvoi(e.clientId)} aria-label="Retirer" className="px-2 text-muted hover:text-ink">✕</button>
        </div>
      ))}
    </div>
  );
}

/** Le programme que l'agent a laissé tourner : une ligne sous le fil, qui se déplie sur son nom et sa durée. */
function TasksLine({ tasks }: { tasks: NonNullable<SessionSummary["tasks"]> }) {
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
        <ActivityGlyph kind={onlyServe ? "serve" : "task"} size={20} />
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
export function Beside({ session, tl }: { session: SessionSummary; tl: Timeline }) {
  const { select, unsplit } = useStore();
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
        <span className="ml-1 h-2 w-2 shrink-0 rounded-full" style={{ background: session.provider === "claude" ? "var(--accent)" : "#4a8fd6" }} />
        <h2 className="min-w-0 truncate text-sm font-medium">{session.title}</h2>
        <button onClick={unsplit} aria-label="Fermer la vue à côté" title="Fermer la vue à côté" className="ml-auto grid h-9 w-9 shrink-0 place-items-center rounded-lg text-muted hover:bg-surface hover:text-ink">
          ×
        </button>
      </header>
      <Thread tl={tl} sessionId={session.id} side />
      <div className="shrink-0 px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
        <button onClick={() => select(session.id)} className={`flex min-h-11 w-full items-center justify-center gap-2 rounded-3xl border px-4 py-2 text-sm ${state.call ? "border-transparent bg-sel font-medium text-accent-text" : "border-line bg-raised text-muted hover:text-ink"}`}>
          {(state.call || tl.running) && <span className={`h-2 w-2 rounded-full ${state.call ? "bg-accent" : "dot-live bg-live"}`} aria-hidden />}
          {state.text}
        </button>
      </div>
    </section>
  );
}
