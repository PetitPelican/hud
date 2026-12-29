// Vue visuelle « Outils & Atelier » — style Tube néon HUD :
// 1. Super-outils & Skills (cartes néon colorées + grille compacte de slash-commandes)
// 2. Hooks & Scripts (tout ce qui s'exécute automatiquement sur les agents)
// 3. Consignes CLAUDE.md (génériques du PC + projets + agents enfants, avec liseuse intégrée)
// 4. Parc & Régime d'outils (jauge + éditeur inline néon)
// 5. Veilleur répétitions
// 6. Mises à jour du parc
import { type CSSProperties, useEffect, useMemo, useState } from "react";
import { Abonnements } from "./Bascule.tsx";
import { Select } from "./Select.tsx";
import { type CommandItem, CommandList } from "./CommandList.tsx";
import { HOOK_KIND_VISUAL, skillLabel, skillVisual, toolVisual } from "../lib/harnaisVisuals.ts";
import { useStore } from "../lib/store.ts";
import type {
  HarnaisAgentStatus,
  HarnaisHookEntry,
  HarnaisInstructionFile,
  HarnaisRepetitionsReport,
  HarnaisTool,
  HarnaisToolRunResult,
} from "../../../../packages/protocol/src/index.ts";

type AtelierTab = "abonnements" | "outils" | "hooks" | "consignes" | "parc" | "veilleur" | "maj";

const TABS: { id: AtelierTab; label: string; color: string; icon: string }[] = [
  { id: "abonnements", label: "Abonnements", color: "#f59e0b", icon: "M3 5.5h8M8.5 3l2.5 2.5L8.5 8M13 10.5H5M7.5 8 5 10.5 7.5 13" },
  { id: "outils", label: "Super-outils & Skills", color: "#f59e0b", icon: "M8.8 2.2 3.5 9h4.2l-.7 4.8L12.5 7H8.2l.6-4.8z" },
  { id: "hooks", label: "Hooks & Scripts", color: "#ef4444", icon: "M8 2.2 3 4.2v3.6c0 3 2.1 5.2 5 6 2.9-.8 5-3 5-6V4.2z" },
  { id: "consignes", label: "Consignes CLAUDE.md", color: "#a78bfa", icon: "M3.5 2.5h9v11h-9zM5.8 5.5h4.4M5.8 8h4.4M5.8 10.5h2.6" },
  { id: "parc", label: "Parc & Régime", color: "#10b981", icon: "M3 5h10M6 3.5v3M3 11h10M10 9.5v3" },
  { id: "veilleur", label: "Veilleur répétitions", color: "#06b6d4", icon: "M8 2.5a5.5 5.5 0 1 0 5.5 5.5M8 5a3 3 0 1 0 3 3M8 8l3.8-3.8" },
  { id: "maj", label: "Mises à jour", color: "#38bdf8", icon: "M3 7.5A5 5 0 0 1 12 4.8M12 2.5v2.5H9.5M13 8.5A5 5 0 0 1 4 11.2M4 13.5V11h2.5" },
];

const EVENT_GROUPS: { event: string; title: string; color: string; desc: string }[] = [
  { event: "SessionStart", title: "Au démarrage de la session", color: "#f59e0b", desc: "S'exécute dès l'ouverture d'un agent." },
  { event: "UserPromptSubmit", title: "À chaque message envoyé", color: "#eab308", desc: "Prépare le contexte et rappelle les faits avant que le modèle réponde." },
  { event: "PreToolUse", title: "Avant chaque action sensible (gardes bloquantes)", color: "#ef4444", desc: "Vérifie chaque commande, lecture ou écriture avant qu'elle ne passe." },
  { event: "PostToolUse", title: "Après chaque action", color: "#38bdf8", desc: "Journalise les commits, surveille les secrets et mesure la mémoire utile." },
  { event: "Stop", title: "À la fin de chaque tour", color: "#10b981", desc: "Contrôle la todo, les preuves de test et les questions avant de te rendre la main." },
  { event: "PermissionDenied", title: "Sur refus automatique", color: "#f97316", desc: "Retient ce qui a été bloqué pour te le signaler clairement." },
  { event: "Notification", title: "Notifications & blocages", color: "#a78bfa", desc: "Alerte quand un agent attend ton feu vert." },
  { event: "Script local", title: "Scripts locaux de projets (.claude/hooks/)", color: "#ec4899", desc: "Scripts Python/Shell propres à un dossier ou un agent précis." },
];

const WORKFLOW_IDS = new Set(["pbi", "ecart", "repetitions", "parcours", "maj"]);

function pluriel(n: number, mot: string): string {
  return `${n} ${mot}${n > 1 ? "s" : ""}`;
}

function fmtK(tokens: number): string {
  if (tokens >= 1_000_000) return `${(tokens / 1_000_000).toFixed(1)} M`;
  if (tokens >= 1000) return `${(tokens / 1000).toFixed(1).replace(/\.0$/, "")} k`;
  return String(tokens);
}

function weightBadge(tokens: number): { label: string; cls: string } {
  if (tokens >= 6000) return { label: "Lourd", cls: "border-bad/40 bg-bad/10 text-bad" };
  if (tokens >= 2000) return { label: "Moyen", cls: "border-transparent bg-sel text-accent-text" };
  return { label: "Léger", cls: "border-transparent text-ok" };
}

export function AtelierSheet() {
  const { harnais, loadHarnais, loadRepetitions, runHarnaisTool, updateAgentTools, readHarnaisDoc, set, activeId, send } = useStore();
  const [tab, setTab] = useState<AtelierTab>("outils");
  const [loading, setLoading] = useState(false);
  const [copied, setCopied] = useState<string | null>(null);

  const [hookSourceFilter, setHookSourceFilter] = useState<"all" | "harnais" | "project" | "user">("all");
  const [hookQuery, setHookQuery] = useState("");
  const [docQuery, setDocQuery] = useState("");
  const [docViewer, setDocViewer] = useState<{ title: string; path: string; content: string; truncated: boolean; loading?: boolean; error?: string } | null>(null);

  const [repScope, setRepScope] = useState<string>("");
  const [repDays, setRepDays] = useState<number>(30);
  const [repBusy, setRepBusy] = useState(false);
  const [repReport, setRepReport] = useState<HarnaisRepetitionsReport | null>(null);

  const [toolCwd, setToolCwd] = useState<string>("");
  const [pbiQuery, setPbiQuery] = useState<string>("");
  const [pbiOpen, setPbiOpen] = useState(false);
  const [toolBusy, setToolBusy] = useState<string | null>(null);
  const [toolResult, setToolResult] = useState<HarnaisToolRunResult | null>(null);

  const [editingCwd, setEditingCwd] = useState<string | null>(null);
  const [editingEnabled, setEditingEnabled] = useState<string[]>([]);
  const [savingTools, setSavingTools] = useState(false);

  const close = () => set({ sheet: null });

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (docViewer) setDocViewer(null);
      else close();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [docViewer]);

  useEffect(() => {
    setLoading(true);
    void loadHarnais().finally(() => setLoading(false));
  }, [loadHarnais]);

  const copyText = (text: string) => {
    void navigator.clipboard?.writeText(text).then(() => {
      setCopied(text);
      setTimeout(() => setCopied((c) => (c === text ? null : c)), 1800);
    });
  };

  const openDoc = async (title: string, path: string) => {
    setDocViewer({ title, path, content: "", truncated: false, loading: true });
    const res = await readHarnaisDoc(path);
    if (!res.ok) {
      setDocViewer({ title, path, content: "", truncated: false, error: res.error ?? "Lecture impossible." });
    } else {
      setDocViewer({ title, path: res.path, content: res.content, truncated: res.truncated });
    }
  };

  const runVeilleur = async () => {
    setRepBusy(true);
    const data = await loadRepetitions({ cwd: repScope || undefined, days: repDays });
    setRepReport(data);
    setRepBusy(false);
  };

  const execTool = async (
    tool: "pbi_carte" | "pbi_cherche" | "pbi_connexion" | "parcours_range" | "menage" | "curateur" | "aligne",
    opts: { cwd?: string; query?: string; apply?: boolean } = {},
  ) => {
    setToolBusy(tool);
    const res = await runHarnaisTool({ tool, cwd: opts.cwd, query: opts.query, apply: opts.apply ?? false });
    setToolResult(res);
    setToolBusy(null);
    if (opts.apply && res.ok) void loadHarnais();
  };

  const openToolsEditor = (a: HarnaisAgentStatus) => {
    if (editingCwd === a.cwd) {
      setEditingCwd(null);
      return;
    }
    const denied = new Set(a.deniedTools);
    const enabled = (harnais?.toolTypes ?? [])
      .filter((t) => !t.tools.every((tool) => denied.has(tool)))
      .map((t) => t.id);
    setEditingCwd(a.cwd);
    setEditingEnabled(enabled);
  };

  const saveAgentTools = async (cwd: string) => {
    setSavingTools(true);
    const res = await updateAgentTools({ cwd, enabledToolTypes: editingEnabled });
    setSavingTools(false);
    if (res.ok) {
      setEditingCwd(null);
      set({ notice: `Outils mis à jour (~${fmtK(res.savedTokensEstimate)} jetons/tour économisés).` });
    } else {
      set({ notice: res.error ?? "Impossible de mettre à jour les outils." });
    }
  };


  const hooks = harnais?.hooks ?? [];
  const filteredHooks = useMemo(() => {
    const hq = hookQuery.trim().toLowerCase();
    return hooks.filter((h) => {
      if (hookSourceFilter !== "all" && h.source !== hookSourceFilter) return false;
      if (!hq) return true;
      return `${h.name} ${h.summary} ${h.event} ${h.matcher ?? ""} ${h.scope} ${h.command}`.toLowerCase().includes(hq);
    });
  }, [hooks, hookSourceFilter, hookQuery]);

  const hooksByEvent = useMemo(() => {
    const map = new Map<string, HarnaisHookEntry[]>();
    for (const h of filteredHooks) {
      const list = map.get(h.event) ?? [];
      list.push(h);
      map.set(h.event, list);
    }
    return map;
  }, [filteredHooks]);

  const instructions = harnais?.instructions ?? [];
  const filteredDocs = useMemo(() => {
    const dq = docQuery.trim().toLowerCase();
    if (!dq) return instructions;
    return instructions.filter((d) => `${d.label} ${d.appliesTo} ${d.path} ${d.summary} ${d.headings.join(" ")}`.toLowerCase().includes(dq));
  }, [instructions, docQuery]);

  const globalDocs = useMemo(
    () => filteredDocs.filter((d) => d.level === "global_user" || d.level === "global_atelier"),
    [filteredDocs],
  );

  // Regroupe les CLAUDE.md de projet avec leurs agents enfants (`agents/PO`, `QA`, `OPS`…) juste en dessous.
  const projectDocGroups = useMemo(() => {
    const projects = filteredDocs.filter((d) => d.level === "project");
    const children = filteredDocs.filter((d) => d.level === "agent");
    const byParent = new Map<string, HarnaisInstructionFile[]>();
    const orphans: HarnaisInstructionFile[] = [];
    const projectNames = new Set(projects.map((p) => p.label.toLowerCase()));
    for (const c of children) {
      const key = c.parentProject?.toLowerCase();
      if (key && projectNames.has(key)) {
        const list = byParent.get(key) ?? [];
        list.push(c);
        byParent.set(key, list);
      } else {
        orphans.push(c);
      }
    }
    return { projects, byParent, orphans };
  }, [filteredDocs]);

  const agents = harnais?.agents ?? [];
  const toolTypes = harnais?.toolTypes ?? [];
  const maxCatalogTokens = useMemo(() => toolTypes.reduce((s, t) => s + t.estimatedTokens, 0) || 45000, [toolTypes]);
  const totalSaved = agents.reduce((acc, a) => acc + a.savedTokensEstimate, 0);
  const outdated = agents.filter((a) => a.upToDate === false);
  const withHarnais = agents.filter((a) => a.harnaisDeclared || a.hasMemory);

  const toolRun = (t: HarnaisTool): CommandItem["run"] => {
    if (t.id === "repetitions")
      return {
        label: "Ouvrir",
        onRun: () => {
          setTab("veilleur");
          if (!repReport && !repBusy) void runVeilleur();
        },
      };
    if (t.id === "pbi") return { label: pbiOpen ? "Masquer" : "Explorer", onRun: () => setPbiOpen((v) => !v) };
    if (t.id === "maj") return { label: "Voir le parc", onRun: () => setTab("maj") };
    if (t.id === "menage" || t.id === "curateur") {
      const key = t.id;
      return { label: toolBusy === key ? "Analyse…" : "Diagnostic", onRun: () => void execTool(key), disabled: Boolean(toolBusy) };
    }
    return undefined;
  };

  const allTools = harnais?.tools ?? [];
  const asItem = (t: HarnaisTool): CommandItem => ({
    key: `outil-${t.id}`,
    name: t.name,
    description: t.summary,
    command: t.command,
    icon: toolVisual(t.id).icon,
    run: toolRun(t),
  });
  const commandGroups = [
    { title: "Super-outils & workflows", note: "0 jeton fixe", items: allTools.filter((t) => WORKFLOW_IDS.has(t.id)).map(asItem) },
    { title: "Maintenance de l'atelier", note: "hors contexte, 0 jeton", items: allTools.filter((t) => !WORKFLOW_IDS.has(t.id)).map(asItem) },
    {
      title: "Compétences guidées",
      items: (harnais?.skills ?? []).map(
        (s): CommandItem => ({
          key: `skill-${s.id}`,
          name: skillLabel(s.id),
          description: s.description,
          command: s.command,
          icon: skillVisual(s.id).icon,
          run: activeId
            ? {
                label: "Lancer",
                onRun: () => {
                  close();
                  void send(s.command);
                },
              }
            : undefined,
        }),
      ),
    },
  ];

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/65 backdrop-blur-[3px] md:items-center md:p-6" onMouseDown={close}>
      <div
        role="dialog"
        aria-label="Outils et Atelier"
        onMouseDown={(e) => e.stopPropagation()}
        className="flex h-[90dvh] w-full flex-col overflow-hidden rounded-t-3xl border border-line bg-surface shadow-2xl md:h-[86dvh] md:max-w-5xl md:rounded-2xl"
      >
        {/* En-tête */}
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-line px-5 py-4">
          <div className="flex min-w-0 items-center gap-2.5">
            <h2 className="truncate text-base font-semibold">Outils & Atelier</h2>
            {harnais?.version && (
              <span className="truncate tabular-nums text-xs text-muted">
                harnais {harnais.version}
                {harnais.available && (
                  <span className="hidden sm:inline">
                    {" "}· {pluriel(hooks.filter((h) => h.kind === "block").length, "garde")} · {pluriel(instructions.length, "consigne")}
                  </span>
                )}
              </span>
            )}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => set({ sheet: "create_agent" })}
              className="hud-btn-neon rounded-lg px-3 py-1.5 text-xs font-medium"
            >
              + Créer agent / équipe
            </button>
            <button
              type="button"
              onClick={() => {
                setLoading(true);
                void loadHarnais().finally(() => setLoading(false));
              }}
              disabled={loading}
              className="rounded-lg border border-line bg-raised px-2.5 py-1.5 text-xs text-muted hover:text-ink disabled:opacity-40"
            >
              {loading ? "…" : "Actualiser"}
            </button>
            <button type="button" onClick={close} aria-label="Fermer" className="grid h-8 w-8 place-items-center rounded-lg text-muted hover:bg-hover hover:text-ink">
              <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden>
                <path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
              </svg>
            </button>
          </div>
        </div>

        <div className="flex min-h-0 flex-1 flex-col md:flex-row">
          {/* Navigation latérale avec micro-icônes néon */}
          <nav aria-label="Rubriques Atelier" className="flex shrink-0 gap-1 overflow-x-auto border-b border-line bg-bg/45 p-2 md:w-60 md:flex-col md:border-r md:border-b-0 md:p-3">
            {TABS.map((t) => {
              const active = tab === t.id;
              const badge =
                t.id === "hooks"
                  ? hooks.length
                  : t.id === "consignes"
                    ? instructions.length
                    : t.id === "maj" && outdated.length > 0
                      ? outdated.length
                      : null;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => {
                    setTab(t.id);
                    setToolResult(null);
                    setDocViewer(null);
                  }}
                  className={`flex items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-left text-xs whitespace-nowrap transition-colors ${
                    active ? "bg-sel font-medium text-ink" : "text-muted hover:bg-hover hover:text-ink"
                  }`}
                >
                  <span className="flex items-center gap-2.5">
                    {/* Ni anneau ni lueur : le pictogramme seul, ambre quand l'onglet est choisi. */}
                    <span className={`grid h-6 w-6 shrink-0 place-items-center transition-colors ${active ? "text-accent-text" : "text-muted"}`}>
                      <svg width="13" height="13" viewBox="0 0 16 16" aria-hidden>
                        <path d={t.icon} fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                      </svg>
                    </span>
                    <span>{t.label}</span>
                  </span>
                  {badge !== null && badge > 0 && (
                    <span
                      className={`rounded-full px-1.5 py-0.5 tabular-nums text-2xs ${
                        t.id === "maj" ? "bg-accent/20 text-accent-text" : "bg-surface text-muted"
                      }`}
                    >
                      {badge}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>

          {/* Contenu principal */}
          <div className="min-h-0 flex-1 overflow-y-auto p-4 md:p-5">
            {tab === "abonnements" && <Abonnements />}
            {!harnais && loading && tab !== "abonnements" && <p className="py-8 text-center text-sm text-muted">Lecture du harnais…</p>}

            {/* Liseuse intégrée pour CLAUDE.md ou script de hook */}
            {docViewer && (
              <div className="mb-4 space-y-2.5 rounded-2xl border border-line bg-bg/90 p-4 shadow-lg">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line pb-2.5">
                  <div className="min-w-0">
                    <div className="truncate text-sm font-medium text-ink">{docViewer.title}</div>
                    <div className="truncate font-mono text-2xs text-muted">{docViewer.path}</div>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    {docViewer.content && (
                      <button
                        type="button"
                        onClick={() => copyText(docViewer.content)}
                        className="rounded-lg border border-line bg-surface px-2.5 py-1 text-2xs text-muted hover:text-ink"
                      >
                        {copied === docViewer.content ? "Copié ✓" : "Copier le texte"}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setDocViewer(null)}
                      className="rounded-lg border border-line bg-surface px-2.5 py-1 text-2xs text-ink hover:bg-hover"
                    >
                      Fermer la lecture
                    </button>
                  </div>
                </div>
                {docViewer.loading && <p className="text-xs text-muted">Lecture du fichier…</p>}
                {docViewer.error && <p className="text-xs text-bad">{docViewer.error}</p>}
                {docViewer.content && (
                  <pre className="max-h-[52vh] overflow-auto whitespace-pre-wrap rounded-xl bg-surface p-3.5 font-mono text-xs leading-relaxed text-ink/90 [overflow-wrap:anywhere]">
                    {docViewer.content}
                  </pre>
                )}
                {docViewer.truncated && (
                  <p className="text-2xs text-muted">Aperçu tronqué à 64 Ko.</p>
                )}
              </div>
            )}

            {/* ── ONGLET 1 : SUPER-OUTILS & COMPÉTENCES (STYLE TUBE NÉON HUD) ── */}
            {harnais && tab === "outils" && (
              <CommandList
                groups={commandGroups}
                copied={copied}
                onCopy={copyText}
                extra={
                  <>
                    {pbiOpen && (
                      <div className="space-y-3 rounded-2xl border border-line bg-raised p-4">
                        <div className="flex items-center justify-between gap-2">
                          <div>
                            <span className="text-sm font-medium text-ink">Explorateur de rapports BI (lecture seule)</span>
                            <p className="text-2xs text-muted">Lit la structure d'un rapport en texte, sans ouvrir l'éditeur, et rappelle sa connexion.</p>
                          </div>
                          <button type="button" onClick={() => setPbiOpen(false)} className="text-xs text-muted hover:text-ink">
                            Fermer
                          </button>
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          <Select
                            aria-label="Dossier du rapport"
                            value={toolCwd}
                            onChange={setToolCwd}
                            size="sm"
                            className="min-w-[11rem]"
                            options={[
                              { value: "", label: "Racine atelier" },
                              ...agents.map((a) => ({ value: a.cwd, label: a.name })),
                            ]}
                          />
                          <button
                            type="button"
                            disabled={Boolean(toolBusy)}
                            onClick={() => void execTool("pbi_carte", { cwd: toolCwd || undefined })}
                            className="hud-btn-neon rounded-lg px-3 py-1.5 text-xs font-medium disabled:opacity-40"
                          >
                            {toolBusy === "pbi_carte" ? "Lecture…" : "Carte du rapport"}
                          </button>
                          <button
                            type="button"
                            disabled={Boolean(toolBusy)}
                            onClick={() => void execTool("pbi_connexion", { cwd: toolCwd || undefined })}
                            className="rounded-lg border border-line bg-surface px-3 py-1.5 text-xs text-ink hover:bg-hover disabled:opacity-40"
                          >
                            {toolBusy === "pbi_connexion" ? "…" : "Connexion"}
                          </button>
                        </div>
                        <form
                          className="flex gap-2"
                          onSubmit={(e) => {
                            e.preventDefault();
                            if (pbiQuery.trim()) void execTool("pbi_cherche", { cwd: toolCwd || undefined, query: pbiQuery.trim() });
                          }}
                        >
                          <input
                            value={pbiQuery}
                            onChange={(e) => setPbiQuery(e.target.value)}
                            placeholder="Chercher où sert une mesure ou colonne (ex. Total net)…"
                            className="min-w-0 flex-1 rounded-lg border border-line bg-surface px-3 py-1.5 text-xs placeholder:text-muted focus:border-muted/50 focus:outline-none"
                          />
                          <button
                            type="submit"
                            disabled={!pbiQuery.trim() || Boolean(toolBusy)}
                            className="rounded-lg border border-line bg-surface px-3 py-1.5 text-xs text-ink hover:bg-hover disabled:opacity-40"
                          >
                            Chercher
                          </button>
                        </form>
                      </div>
                    )}

                    {toolResult && (
                      <div className="space-y-2 rounded-xl border border-line bg-bg/75 p-3.5">
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <span className="font-medium text-ink">
                            Résultat · {toolResult.tool} {toolResult.dryRun ? "(à blanc)" : ""}
                          </span>
                          <button type="button" onClick={() => setToolResult(null)} className="text-2xs text-muted hover:text-ink">
                            Effacer
                          </button>
                        </div>
                        {toolResult.error && <p className="text-xs text-bad">{toolResult.error}</p>}
                        {toolResult.output && (
                          <pre className="max-h-64 overflow-auto whitespace-pre-wrap rounded-lg bg-surface p-3 font-mono text-2xs leading-relaxed text-ink/90">
                            {toolResult.output}
                          </pre>
                        )}
                      </div>
                    )}
                  </>
                }
              />
            )}

            {/* ── ONGLET 2 : HOOKS, SCRIPTS & AUTOMATISATIONS ────────────── */}
            {harnais && tab === "hooks" && (
              <div className="space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap gap-1.5">
                    {[
                      { id: "all" as const, label: `Tous (${hooks.length})` },
                      { id: "harnais" as const, label: `Harnais (${hooks.filter((h) => h.source === "harnais").length})` },
                      { id: "project" as const, label: `Scripts locaux (${hooks.filter((h) => h.source === "project").length})` },
                      { id: "user" as const, label: `Global PC (${hooks.filter((h) => h.source === "user").length})` },
                    ].map((f) => (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() => setHookSourceFilter(f.id)}
                        className={`rounded-full px-3 py-1 text-xs font-medium transition-colors ${
                          hookSourceFilter === f.id
                            ? "bg-sel text-ink ring-1 ring-line"
                            : "border border-line/70 bg-raised/50 text-muted hover:text-ink"
                        }`}
                      >
                        {f.label}
                      </button>
                    ))}
                  </div>
                  <input
                    type="search"
                    value={hookQuery}
                    onChange={(e) => setHookQuery(e.target.value)}
                    placeholder="Filtrer un hook ou script…"
                    className="w-56 rounded-xl border border-line bg-raised px-3 py-1.5 text-xs placeholder:text-muted focus:border-muted/50 focus:outline-none"
                  />
                </div>

                {filteredHooks.length === 0 ? (
                  <p className="py-6 text-center text-sm text-muted">Aucun hook ou script pour ce filtre.</p>
                ) : (
                  <div className="space-y-5">
                    {EVENT_GROUPS.map((grp) => {
                      const items = hooksByEvent.get(grp.event);
                      if (!items || items.length === 0) return null;
                      return (
                        <section key={grp.event} className="space-y-2.5">
                          <div className="flex flex-wrap items-baseline justify-between gap-2">
                            <div className="flex items-center gap-2">
                              <h3 className="text-meta font-medium text-muted">
                                {grp.title}
                              </h3>
                              <span className="tabular-nums text-2xs text-muted">({items.length})</span>
                            </div>
                            <span className="text-2xs text-muted">{grp.desc}</span>
                          </div>

                          <div className="grid gap-2.5 sm:grid-cols-2">
                            {items.map((h) => {
                              const kv = HOOK_KIND_VISUAL[h.kind];
                              return (
                                <div
                                  key={h.id}
                                  style={{ "--c": kv.color } as CSSProperties}
                                  className="hud-neon-card flex flex-col justify-between rounded-[10px] p-3.5"
                                >
                                  <div className="flex items-start gap-2.5">
                                    <div className="hud-neon-ring grid h-8 w-8 shrink-0 place-items-center rounded-full">
                                      <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden>
                                        <path d={kv.icon} fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                                      </svg>
                                    </div>
                                    <div className="min-w-0 flex-1">
                                      <div className="flex flex-wrap items-center justify-between gap-1.5">
                                        <span className="truncate text-xs font-medium text-ink">{h.name}</span>
                                        <span className={`shrink-0 text-2xs font-medium ${h.kind === "block" ? "text-bad" : "text-muted"}`}>{kv.label}</span>
                                      </div>
                                      <p className="mt-1 text-2xs leading-relaxed text-muted">{h.summary}</p>
                                    </div>
                                  </div>
                                  <div className="mt-2.5 flex flex-wrap items-center justify-between gap-1.5 border-t border-line/50 pt-2 text-2xs">
                                    <div className="flex flex-wrap items-center gap-1.5">
                                      {h.matcher && (
                                        <code className="rounded-md border border-line bg-surface px-1.5 py-0.5 font-mono text-ink/85">
                                          {h.matcher}
                                        </code>
                                      )}
                                      <span className="rounded-md border border-line/70 bg-surface/70 px-1.5 py-0.5 text-muted">
                                        {h.engines === "both" ? "Claude + Antigravity" : h.engines === "claude" ? "Claude" : "Antigravity"}
                                      </span>
                                      {h.source !== "harnais" && (
                                        <span className="rounded-md border border-transparent bg-sel px-1.5 py-0.5 text-accent-text">
                                          {h.scope}
                                        </span>
                                      )}
                                    </div>
                                    {h.path && /\.(py|sh|ps1|mjs|js|ts)$/i.test(h.path) && (
                                      <button
                                        type="button"
                                        onClick={() => void openDoc(`${h.name} (${h.scope})`, h.path!)}
                                        className="rounded-md border border-line bg-surface px-2 py-0.5 text-2xs text-ink hover:bg-hover"
                                      >
                                        Lire
                                      </button>
                                    )}
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        </section>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {/* ── ONGLET 3 : CONSIGNES CLAUDE.MD (HIÉRARCHIE DU PC) ─────── */}
            {harnais && tab === "consignes" && (
              <div className="space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-xs text-muted">
                      Ordre d'application : les consignes <strong className="text-ink">génériques</strong> s'appliquent partout en premier, puis celles du <strong className="text-ink">projet</strong> et enfin celles de <strong className="text-ink">l'agent</strong>.
                    </div>
                  </div>
                  <input
                    type="search"
                    value={docQuery}
                    onChange={(e) => setDocQuery(e.target.value)}
                    placeholder="Rechercher un CLAUDE.md ou une règle…"
                    className="w-64 rounded-xl border border-line bg-raised px-3 py-1.5 text-xs placeholder:text-muted focus:border-muted/50 focus:outline-none"
                  />
                </div>

                {/* Niveau 1 & 2 : Génériques (s'appliquent partout) */}
                <section className="space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-meta font-medium text-muted">
                      Génériques — appliqués à tous les agents ({globalDocs.length})
                    </h3>
                    <span className="rounded-full border border-transparent bg-sel px-2.5 py-0.5 text-2xs text-accent-text">
                      Hérités partout (Claude + Antigravity)
                    </span>
                  </div>
                  {globalDocs.length === 0 ? (
                    <p className="text-xs text-muted">Aucun fichier générique trouvé.</p>
                  ) : (
                    <div className="grid gap-3 sm:grid-cols-2">
                      {globalDocs.map((d) => (
                          <div
                            key={d.id}
                            data-selected="true"
                            className="hud-neon-card flex flex-col justify-between rounded-[10px] p-4"
                          >
                            <div>
                              <div className="flex items-start gap-3">
                                <div className="hud-neon-ring grid h-9 w-9 shrink-0 place-items-center rounded-full">
                                  <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden>
                                    <path
                                      d={
                                        d.level === "global_user"
                                          ? "M8 2.2a5.8 5.8 0 1 0 0 11.6A5.8 5.8 0 0 0 8 2.2zM2.5 8h11"
                                          : "M3.5 2.5h9v11h-9zM5.8 5.5h4.4M5.8 8h4.4M5.8 10.5h2.6"
                                      }
                                      fill="none"
                                      stroke="currentColor"
                                      strokeWidth="1.5"
                                      strokeLinecap="round"
                                      strokeLinejoin="round"
                                    />
                                  </svg>
                                </div>
                                <div className="min-w-0 flex-1">
                                  <div className="truncate text-sm font-medium text-ink">{d.label}</div>
                                  <div className="text-2xs font-medium text-accent-text">{d.appliesTo}</div>
                                </div>
                              </div>
                              <p className="mt-2.5 line-clamp-2 text-xs leading-relaxed text-muted">{d.summary}</p>
                              {d.headings.length > 0 && (
                                <div className="mt-2.5 flex flex-wrap gap-1">
                                  {d.headings.slice(0, 4).map((h) => (
                                    <span key={h} className="rounded-md border border-line/70 bg-surface/80 px-1.5 py-0.5 text-2xs text-muted">
                                      {h}
                                    </span>
                                  ))}
                                </div>
                              )}
                            </div>
                            <div className="mt-3 flex items-center justify-between gap-2 border-t border-line/60 pt-2.5 text-2xs">
                              <span className="tabular-nums text-muted ">
                                {d.lines} lignes · ~{fmtK(d.estimatedTokens)} jetons
                              </span>
                              <button
                                type="button"
                                onClick={() => void openDoc(d.label, d.path)}
                                className="hud-btn-neon rounded-lg px-2.5 py-1 text-2xs font-medium"
                              >
                                Lire CLAUDE.md
                              </button>
                            </div>
                          </div>
                      ))}
                    </div>
                  )}
                </section>

                {/* Niveau 3 & 4 : Projets & Agents enfants */}
                <section className="space-y-2.5">
                  <h3 className="text-meta font-medium text-muted">
                    Par projet & par agent ({projectDocGroups.projects.length + projectDocGroups.orphans.length})
                  </h3>
                  <div className="grid gap-3 sm:grid-cols-2">
                    {projectDocGroups.projects.map((p) => {
                      const kids = projectDocGroups.byParent.get(p.label.toLowerCase()) ?? [];
                      const color = kids.length > 0 ? "#38bdf8" : "#10b981";
                      return (
                        <div
                          key={p.id}
                          style={{ "--c": color } as CSSProperties}
                          className="hud-neon-card flex flex-col justify-between rounded-[10px] p-3.5"
                        >
                          <div>
                            <div className="flex items-start justify-between gap-2">
                              <div className="flex min-w-0 items-center gap-2.5">
                                <div className="hud-neon-ring grid h-8 w-8 shrink-0 place-items-center rounded-full">
                                  <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden>
                                    <path
                                      d={
                                        kids.length > 0
                                          ? "M8 3.5a2 2 0 1 0 0 4 2 2 0 0 0 0-4zM3.5 12.5a2 2 0 1 1 4 0M8.5 12.5a2 2 0 1 1 4 0M8 7.5v2"
                                          : "M3.5 2.5h9v11h-9zM5.8 5.5h4.4M5.8 8h4.4"
                                      }
                                      fill="none"
                                      stroke="currentColor"
                                      strokeWidth="1.5"
                                      strokeLinecap="round"
                                      strokeLinejoin="round"
                                    />
                                  </svg>
                                </div>
                                <div className="min-w-0">
                                  <div className="truncate text-xs font-medium text-ink">{p.label}</div>
                                  <div className="tabular-nums text-2xs text-muted ">
                                    {p.lines} lignes · ~{fmtK(p.estimatedTokens)} jetons
                                  </div>
                                </div>
                              </div>
                              <button
                                type="button"
                                onClick={() => void openDoc(`CLAUDE.md · ${p.label}`, p.path)}
                                className="shrink-0 rounded-lg border border-line bg-surface px-2.5 py-1 text-2xs font-medium text-ink hover:bg-hover"
                              >
                                Lire
                              </button>
                            </div>
                            <p className="mt-2 line-clamp-2 text-2xs leading-relaxed text-muted">{p.summary}</p>

                            {kids.length > 0 && (
                              <div className="mt-2.5 space-y-1 border-t border-line/50 pt-2">
                                <div className="text-[10px] font-medium text-muted">
                                  Agents qui héritent de {p.label}
                                </div>
                                <div className="flex flex-wrap gap-1.5">
                                  {kids.map((k) => {
                                    const short = k.label.replace(`${p.label} · `, "");
                                    const kColor =
                                      short === "PO"
                                        ? "#f59e0b"
                                        : short === "QA"
                                          ? "#38bdf8"
                                          : short === "OPS"
                                            ? "#22c55e"
                                            : "#a78bfa";
                                    return (
                                      <button
                                        key={k.id}
                                        type="button"
                                        onClick={() => void openDoc(`CLAUDE.md · ${k.label}`, k.path)}
                                        className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-surface px-2 py-1 text-2xs text-ink hover:bg-hover"
                                        title={`${k.path} (${k.lines} lignes)`}
                                      >
                                        <span className="h-2 w-2 rounded-full" style={{ background: kColor, boxShadow: `0 0 6px ${kColor}` }} />
                                        <span className="font-medium">{short}</span>
                                        <span className="tabular-nums text-muted">{k.lines}l</span>
                                      </button>
                                    );
                                  })}
                                </div>
                              </div>
                            )}
                          </div>
                        </div>
                      );
                    })}

                    {projectDocGroups.orphans.map((o) => (
                      <div
                        key={o.id}
                        style={{ "--c": "#818cf8" } as CSSProperties}
                        className="hud-neon-card flex items-start justify-between gap-2 rounded-[10px] p-3.5"
                      >
                        <div className="min-w-0">
                          <div className="truncate text-xs font-medium text-ink">{o.label}</div>
                          <div className="font-mono text-2xs text-muted">
                            {o.lines} lignes · ~{fmtK(o.estimatedTokens)} jetons
                          </div>
                          <p className="mt-1 line-clamp-2 text-2xs text-muted">{o.summary}</p>
                        </div>
                        <button
                          type="button"
                          onClick={() => void openDoc(`CLAUDE.md · ${o.label}`, o.path)}
                          className="shrink-0 rounded-lg border border-line bg-surface px-2.5 py-1 text-2xs text-ink hover:bg-hover"
                        >
                          Lire
                        </button>
                      </div>
                    ))}
                  </div>
                </section>
              </div>
            )}

            {/* ── ONGLET 4 : PARC & RÉGIME D'OUTILS PAR AGENT ──────────── */}
            {harnais && tab === "parc" && (
              <div className="space-y-4">
                <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                  <div className="rounded-xl border border-line bg-raised/70 p-3">
                    <div className="text-2xs text-muted">Agents détectés</div>
                    <div className="mt-1 text-lg font-medium tabular-nums">{agents.length}</div>
                  </div>
                  <div className="rounded-xl border border-line bg-raised/70 p-3">
                    <div className="text-2xs text-muted">Sous harnais</div>
                    <div className="mt-1 text-lg font-medium tabular-nums">{withHarnais.length}</div>
                  </div>
                  <div className="rounded-xl border border-line bg-raised/70 p-3">
                    <div className="text-2xs text-muted">À mettre à jour</div>
                    <div className={`mt-1 text-lg font-medium tabular-nums ${outdated.length > 0 ? "text-accent-text" : ""}`}>{outdated.length}</div>
                  </div>
                  <div className="rounded-xl border border-line bg-raised/70 p-3">
                    <div className="text-2xs text-muted">Contexte économisé / tour</div>
                    <div className="mt-1 text-lg font-medium text-ok tabular-nums">{totalSaved > 0 ? `~${fmtK(totalSaved)}` : "0"}</div>
                  </div>
                </div>

                {toolResult && (
                  <div className="space-y-2 rounded-xl border border-line bg-bg/70 p-3.5">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-medium text-accent-text">Rangement todo {toolResult.dryRun ? "(à blanc)" : "(appliqué)"}</span>
                      <button type="button" onClick={() => setToolResult(null)} className="text-2xs text-muted hover:text-ink">
                        Fermer
                      </button>
                    </div>
                    {toolResult.error && <p className="text-xs text-bad">{toolResult.error}</p>}
                    {toolResult.output && (
                      <pre className="max-h-48 overflow-auto whitespace-pre-wrap rounded-lg bg-surface p-2.5 font-mono text-2xs text-ink/90">
                        {toolResult.output}
                      </pre>
                    )}
                  </div>
                )}

                <div className="divide-y divide-line/60 overflow-hidden rounded-xl border border-line bg-raised/60">
                  {agents.map((a) => {
                    const isEditing = editingCwd === a.cwd;
                    const activeCost = Math.max(0, maxCatalogTokens - a.savedTokensEstimate);
                    const costPct = Math.min(100, Math.round((activeCost / maxCatalogTokens) * 100));
                    const regime =
                      activeCost <= 10000
                        ? { label: "Léger", bar: "bg-ok", txt: "text-ok" }
                        : activeCost <= 22000
                          ? { label: "Modéré", bar: "bg-accent", txt: "text-accent-text" }
                          : { label: "Non filtré", bar: "bg-bad/80", txt: "text-bad" };

                    const editActiveTokens = toolTypes.filter((t) => editingEnabled.includes(t.id)).reduce((s, t) => s + t.estimatedTokens, 0);
                    const editPct = Math.min(100, Math.round((editActiveTokens / maxCatalogTokens) * 100));
                    const editBar = editActiveTokens <= 8000 ? "bg-ok" : editActiveTokens <= 18000 ? "bg-accent" : "bg-bad";

                    return (
                      <div key={a.cwd} className="space-y-2 px-4 py-3.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex min-w-0 items-center gap-2">
                            <span className="truncate text-sm font-medium text-ink">{a.name}</span>
                            {a.profileName && (
                              <span className="rounded-md border border-line bg-surface px-1.5 py-0.5 text-2xs text-muted">{a.profileName}</span>
                            )}
                            <span className="rounded-md border border-line bg-surface px-1.5 py-0.5 text-2xs text-muted">
                              {a.harnaisProfil === "expert" ? "Expert" : a.profileClass === "conseiller" ? "Conseiller" : a.profileClass === "executant" ? "Exécutant" : "Standard"}
                            </span>
                          </div>
                          <div className="flex shrink-0 items-center gap-2">
                            <div className="hidden items-center gap-2 sm:flex" title={`~${fmtK(activeCost)} jetons/tour de définitions d'outils`}>
                              <div className="h-1.5 w-16 overflow-hidden rounded-full bg-surface">
                                <div className={`h-full rounded-full ${regime.bar}`} style={{ width: `${Math.max(costPct, 6)}%` }} />
                              </div>
                              <span className={`w-16 text-right text-2xs font-medium ${regime.txt}`}>{regime.label}</span>
                            </div>
                            <button
                              type="button"
                              onClick={() => openToolsEditor(a)}
                              className={`rounded-lg border px-2.5 py-1 text-2xs font-medium ${
                                isEditing ? "border-transparent bg-sel text-accent-text" : "border-line bg-surface text-ink hover:bg-hover"
                              }`}
                            >
                              {isEditing ? "Fermer" : "Alléger / Outils"}
                            </button>
                            {a.harnaisVersion && (
                              <span className={`rounded-full px-2 py-0.5 tabular-nums text-2xs ${a.upToDate === false ? "bg-accent/15 text-accent-text" : " text-ok"}`}>
                                {a.harnaisVersion}
                              </span>
                            )}
                          </div>
                        </div>

                        {a.parcours && (
                          <div className="flex items-center justify-between gap-2 rounded-lg border border-line/70 bg-surface/80 px-2.5 py-1.5 text-xs">
                            <div className="min-w-0 truncate">
                              <span className="font-medium text-accent-text">
                                Parcours ({a.parcours.done}/{a.parcours.total})
                              </span>{" "}
                              <span className="text-muted">— {a.parcours.current ?? a.parcours.title}</span>
                            </div>
                            <button
                              type="button"
                              disabled={Boolean(toolBusy)}
                              onClick={() => void execTool("parcours_range", { cwd: a.cwd, apply: false })}
                              className="shrink-0 rounded-md border border-line bg-raised px-2 py-0.5 text-2xs text-muted hover:text-ink"
                            >
                              Ranger todo
                            </button>
                          </div>
                        )}

                        {isEditing && (
                          <div className="mt-2 space-y-3 rounded-xl border border-line bg-bg/70 p-3.5">
                            <div className="space-y-1.5">
                              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                                <span className="font-medium text-ink">Budget contexte des capacités pour {a.name}</span>
                                <span className="font-mono text-2xs text-ink">
                                  ~{fmtK(editActiveTokens)} jetons/tour ·{" "}
                                  <span className="text-ok">~{fmtK(Math.max(0, maxCatalogTokens - editActiveTokens))} économisés</span>
                                </span>
                              </div>
                              <div className="h-2 w-full overflow-hidden rounded-full bg-surface">
                                <div className={`h-full rounded-full transition-all ${editBar}`} style={{ width: `${Math.max(editPct, 3)}%` }} />
                              </div>
                              <p className="text-2xs text-muted">
                                Décoche tout ce dont cet agent n'a pas besoin : effet appliqué dès sa prochaine session (tes règles de sécurité personnalisées restent intactes).
                              </p>
                            </div>
                            <div className="grid gap-2 sm:grid-cols-2">
                              {toolTypes.map((t) => {
                                const checked = editingEnabled.includes(t.id);
                                const b = weightBadge(t.estimatedTokens);
                                const vis = toolVisual(t.id);
                                return (
                                  <button
                                    key={t.id}
                                    type="button"
                                    onClick={() =>
                                      setEditingEnabled((cur) => (cur.includes(t.id) ? cur.filter((x) => x !== t.id) : [...cur, t.id]))
                                    }
                                    data-selected={checked ? "true" : "false"}
                                    className="hud-neon-card flex items-start justify-between gap-2 rounded-xl p-2.5 text-left text-xs"
                                  >
                                    <span className="flex min-w-0 items-start gap-2">
                                      <span className="hud-neon-ring grid h-7 w-7 shrink-0 place-items-center rounded-full">
                                        <svg width="13" height="13" viewBox="0 0 16 16" aria-hidden>
                                          <path d={vis.icon} fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                                        </svg>
                                      </span>
                                      <span className="min-w-0">
                                        <span className="flex items-center gap-1.5 font-medium text-ink">
                                          <span className="truncate">{t.label}</span>
                                          {checked && (
                                            <span className="grid h-3.5 w-3.5 shrink-0 place-items-center rounded-full bg-accent text-[9px] font-medium text-bg">
                                              ✓
                                            </span>
                                          )}
                                        </span>
                                        {t.description && <span className="block line-clamp-1 text-2xs text-muted">{t.description}</span>}
                                      </span>
                                    </span>
                                    <span className={`shrink-0 rounded border px-1.5 py-0.5 text-2xs ${b.cls}`}>+{fmtK(t.estimatedTokens)}</span>
                                  </button>
                                );
                              })}
                            </div>
                            <div className="flex justify-end gap-2">
                              <button type="button" onClick={() => setEditingCwd(null)} className="rounded-lg px-2.5 py-1.5 text-xs text-muted hover:text-ink">
                                Annuler
                              </button>
                              <button
                                type="button"
                                disabled={savingTools}
                                onClick={() => void saveAgentTools(a.cwd)}
                                className="hud-btn-neon rounded-lg px-3.5 py-1.5 text-xs font-medium"
                              >
                                {savingTools ? "Enregistrement…" : "Enregistrer ce régime"}
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                  {agents.length === 0 && <p className="p-4 text-sm text-muted">Aucun dossier d'agent détecté.</p>}
                </div>
              </div>
            )}

            {/* ── ONGLET 5 : VEILLEUR DE RÉPÉTITIONS ────────────────────── */}
            {harnais && tab === "veilleur" && (
              <div className="space-y-4">
                <div className="rounded-2xl border border-line bg-raised/75 p-4">
                  <div className="text-sm font-medium text-ink">Veilleur de tâches répétitives (100 % lecture seule)</div>
                  <p className="mt-1 text-xs leading-relaxed text-muted">
                    Observe la forme des gestes que tes agents refont d'une session à l'autre (scripts réécrits, commandes répétées, captures relues) pour repérer les futurs super-outils à créer. Aucune donnée sensible ne sort.
                  </p>
                  <div className="mt-3.5 flex flex-wrap items-center gap-2">
                    <Select
                      aria-label="Périmètre du veilleur"
                      value={repScope}
                      onChange={setRepScope}
                      size="sm"
                      className="min-w-[11rem]"
                      options={[
                        { value: "", label: "Tout le poste" },
                        ...agents.map((a) => ({ value: a.cwd, label: a.name })),
                      ]}
                    />
                    <Select
                      aria-label="Fenêtre en jours"
                      value={String(repDays)}
                      onChange={(v) => setRepDays(Number(v))}
                      size="sm"
                      menuMinWidth={150}
                      options={[
                        { value: "7", label: "7 derniers jours" },
                        { value: "14", label: "14 derniers jours" },
                        { value: "30", label: "30 derniers jours" },
                      ]}
                    />
                    <button
                      type="button"
                      onClick={() => void runVeilleur()}
                      disabled={repBusy || !harnais.pythonAvailable}
                      className="hud-btn-neon rounded-lg px-3.5 py-1.5 text-xs font-medium"
                    >
                      {repBusy ? "Analyse en cours…" : "Lancer l'analyse"}
                    </button>
                  </div>
                </div>

                {repReport?.error && (
                  <div className="rounded-xl border border-bad/40 bg-raised p-3.5 text-xs text-bad">{repReport.error}</div>
                )}

                {repReport && !repReport.error && (
                  <div className="space-y-2.5">
                    {repReport.rawSummary && <div className="text-xs text-muted">{repReport.rawSummary}</div>}
                    {repReport.items.length === 0 ? (
                      <div className="rounded-xl border border-line bg-raised/60 p-4 text-sm text-muted">
                        Aucune répétition notable détectée sur cette période.
                      </div>
                    ) : (
                      <div className="divide-y divide-line/60 overflow-hidden rounded-xl border border-line bg-raised/60">
                        {repReport.items.map((it, idx) => (
                          <div key={idx} className="space-y-1 px-4 py-3">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex items-center gap-2">
                                <span className="rounded-md border border-line bg-surface px-1.5 py-0.5 text-meta font-medium text-accent-text">
                                  {it.family}
                                </span>
                                <span className="text-xs font-medium text-ink">{it.target || "Geste"}</span>
                              </div>
                              <div className="text-2xs text-muted tabular-nums">
                                {it.count} fois · {it.sessions} session(s) · ~{fmtK(it.estimatedTokens)} jetons
                              </div>
                            </div>
                            <div className="font-mono text-2xs text-ink/80">{it.label}</div>
                            {it.folder && <div className="text-2xs text-muted">Agents : {it.folder}</div>}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* ── ONGLET 6 : MISES À JOUR & ALIGNEMENT ──────────────────── */}
            {harnais && tab === "maj" && (
              <div className="space-y-5">
                <div className="space-y-2.5 rounded-2xl border border-line bg-raised/75 p-4">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-medium text-ink">Mise à jour et alignement du parc</span>
                    <span className="rounded-full border border-transparent bg-sel px-2.5 py-0.5 tabular-nums text-xs text-muted">
                      référence {harnais.version ?? "—"}
                    </span>
                  </div>
                  <p className="text-xs leading-relaxed text-muted">
                    Les mises à jour du parc n'interrompent jamais un agent au travail ni une question qui attend ta réponse. Pour le détail de chaque garde automatique, ouvre l'onglet <strong>Hooks & Scripts</strong>.
                  </p>
                  <div className="flex flex-wrap gap-2 pt-1">
                    <button
                      type="button"
                      disabled={Boolean(toolBusy)}
                      onClick={() => void execTool("aligne", { apply: false })}
                      className="hud-btn-neon rounded-lg px-3 py-1.5 text-xs font-medium"
                    >
                      {toolBusy === "aligne" ? "Vérification…" : "Vérifier les écarts (à blanc)"}
                    </button>
                    {outdated.length > 0 && (
                      <button
                        type="button"
                        disabled={Boolean(toolBusy)}
                        onClick={() => void execTool("aligne", { apply: true })}
                        className="rounded-lg border border-transparent bg-sel px-3 py-1.5 text-xs font-medium text-accent-text hover:bg-accent/25 disabled:opacity-40"
                      >
                        Aligner le registre ({outdated.length})
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => copyText("agents maj")}
                      className="rounded-lg border border-line bg-surface px-3 py-1.5 font-mono text-xs text-muted hover:text-ink"
                    >
                      {copied === "agents maj" ? "Copié ✓" : "Copier : agents maj"}
                    </button>
                  </div>
                </div>

                {toolResult && toolResult.tool === "aligne" && (
                  <div className="space-y-2 rounded-xl border border-line bg-bg/70 p-3.5">
                    <div className="text-xs font-medium text-accent-text">
                      Alignement {toolResult.dryRun ? "(à blanc)" : "(appliqué)"}
                    </div>
                    {toolResult.error && <p className="text-xs text-bad">{toolResult.error}</p>}
                    {toolResult.output && (
                      <pre className="max-h-56 overflow-auto whitespace-pre-wrap rounded-lg bg-surface p-2.5 font-mono text-2xs text-ink/90">
                        {toolResult.output}
                      </pre>
                    )}
                  </div>
                )}

                {outdated.length > 0 ? (
                  <div className="space-y-2">
                    <h3 className="text-meta font-medium text-muted">Agents en retard ({outdated.length})</h3>
                    <div className="divide-y divide-line/60 overflow-hidden rounded-xl border border-line bg-raised/60">
                      {outdated.map((a) => (
                        <div key={a.cwd} className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm">
                          <span className="truncate font-medium">{a.name}</span>
                          <span className="shrink-0 font-mono text-xs text-accent-text">
                            {a.harnaisVersion} → {harnais.version}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                ) : (
                  <div className="rounded-xl border border-line bg-raised/60 p-4 text-sm text-muted">
                    Tous les agents inscrits sont alignés sur la version {harnais.version ?? "courante"}.
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
