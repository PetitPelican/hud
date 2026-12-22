// Vue dédiée « Agents & Mémoire » :
// explorateur 3 colonnes de tous les agents du poste et de leurs fichiers .md
// (Consignes CLAUDE.md, mémoire durable brain/fact/, mémoire de travail brain/mind/, docs).
import { useEffect, useMemo, useState } from "react";
import { Md } from "./Thread.tsx";
import { fileSize } from "../lib/files.ts";
import { useStore } from "../lib/store.ts";
import type { AgentMemoryFile, AgentMemoryResponse, HarnaisAgentStatus, HarnaisInstructionFile } from "../../../../packages/protocol/src/index.ts";

const GLOBAL_ID = "__global__";

type AgentFilter = "all" | "memory" | "conseiller" | "executant";

const GROUPS: {
  id: AgentMemoryFile["group"];
  title: string;
  subtitle: string;
  empty: string;
  icon: string;
}[] = [
  {
    id: "identity",
    title: "Identité & Consignes",
    subtitle: "CLAUDE.md · AGENTS.md",
    empty: "Aucune consigne locale.",
    icon: "M3.5 2.5h9v11h-9zM5.8 5.5h4.4M5.8 8h4.4M5.8 10.5h2.6",
  },
  {
    id: "fact",
    title: "Mémoire durable · brain/fact",
    subtitle: "Faits stables, cap, architecture, règles",
    empty: "Aucun fichier dans brain/fact.",
    icon: "M3 4.5C3 3.4 5.2 2.5 8 2.5s5 .9 5 2v7c0 1.1-2.2 2-5 2s-5-.9-5-2v-7zM3 4.5c0 1.1 2.2 2 5 2s5-.9 5-2M3 8c0 1.1 2.2 2 5 2s5-.9 5-2",
  },
  {
    id: "mind",
    title: "Mémoire de travail · brain/mind",
    subtitle: "Todo, parcours en cours, opérations",
    empty: "Aucun fichier dans brain/mind.",
    icon: "M8 2.5a5.5 5.5 0 1 0 5.5 5.5A5.5 5.5 0 0 0 8 2.5zm0 2.5v3.2l2.3 1.4",
  },
  {
    id: "docs",
    title: "Autres fichiers .md",
    subtitle: "README, docs/",
    empty: "Aucun autre document Markdown.",
    icon: "M4 2.5h5.5L12.5 5.5v8h-8.5zM9.5 2.5v3h3",
  },
];

function teamOf(cwd: string): string | null {
  const parts = cwd.replace(/\\/g, "/").split("/").filter(Boolean);
  if (parts.length >= 3 && parts[parts.length - 2]!.toLowerCase() === "agents") {
    return parts[parts.length - 3]!;
  }
  return null;
}

function normPath(p: string): string {
  return p.replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase();
}

export function AgentsMemorySheet() {
  const { harnais, loadHarnais, loadAgentMemory, readHarnaisDoc, sessions, activeId, select, openAgentSession, draftProvider, set } = useStore();
  const [loadingList, setLoadingList] = useState(false);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<AgentFilter>("all");
  const [selectedCwd, setSelectedCwd] = useState<string | null>(null);
  const [memory, setMemory] = useState<AgentMemoryResponse | null>(null);
  const [loadingMemory, setLoadingMemory] = useState(false);
  const [selectedFile, setSelectedFile] = useState<AgentMemoryFile | null>(null);
  const [docContent, setDocContent] = useState<{ text: string; truncated: boolean; loading: boolean; error?: string } | null>(null);
  const [sourceMode, setSourceMode] = useState(false);
  const [copied, setCopied] = useState<"content" | "path" | null>(null);

  const close = () => set({ sheet: null });

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    setLoadingList(true);
    void loadHarnais().finally(() => setLoadingList(false));
  }, [loadHarnais]);

  // Seuls les dossiers contenant un CLAUDE.md sont considérés comme des agents.
  const agents = useMemo(() => (harnais?.agents ?? []).filter((a) => a.hasClaudeMd), [harnais]);
  const globalInstructions = useMemo(
    () => (harnais?.instructions ?? []).filter((i) => i.level === "global_user" || i.level === "global_atelier"),
    [harnais],
  );
  const fileNameOf = (p: string) => p.split(/[\\/]/).pop() ?? "CLAUDE.md";
  const instructionToFile = (inst: HarnaisInstructionFile): AgentMemoryFile => ({
    path: inst.path,
    relPath: inst.label,
    name: fileNameOf(inst.path),
    group: "identity",
    shared: true,
    sizeBytes: inst.sizeBytes,
    lines: inst.lines,
    updatedAt: 0,
    summary: inst.summary || inst.appliesTo,
  });

  // Présélectionne l'agent de la session active si disponible, sinon le premier agent avec mémoire.
  useEffect(() => {
    if (selectedCwd || !agents.length) return;
    const activeCwd = activeId ? sessions[activeId]?.cwd : null;
    if (activeCwd) {
      const match = agents.find((a) => normPath(a.cwd) === normPath(activeCwd));
      if (match) {
        setSelectedCwd(match.cwd);
        return;
      }
    }
    const firstMem = agents.find((a) => a.hasMemory) ?? agents[0]!;
    setSelectedCwd(firstMem.cwd);
  }, [agents, selectedCwd, activeId, sessions]);

  const filteredAgents = useMemo(() => {
    const q = query.trim().toLowerCase();
    return agents.filter((a) => {
      if (filter === "memory" && !a.hasMemory) return false;
      if (filter === "conseiller" && a.profileClass !== "conseiller") return false;
      if (filter === "executant" && a.profileClass !== "executant") return false;
      if (!q) return true;
      const hay = `${a.name} ${a.cwd} ${a.profileName ?? ""} ${teamOf(a.cwd) ?? ""}`.toLowerCase();
      return hay.includes(q);
    });
  }, [agents, query, filter]);

  const groupedAgents = useMemo(() => {
    const teams = new Map<string, HarnaisAgentStatus[]>();
    const solos: HarnaisAgentStatus[] = [];
    for (const a of filteredAgents) {
      const t = teamOf(a.cwd);
      if (t) {
        const list = teams.get(t) ?? [];
        list.push(a);
        teams.set(t, list);
      } else {
        solos.push(a);
      }
    }
    const teamEntries = Array.from(teams.entries())
      .map(([name, list]) => ({ name, list: list.sort((a, b) => a.name.localeCompare(b.name, "fr")) }))
      .sort((a, b) => a.name.localeCompare(b.name, "fr"));
    solos.sort((a, b) => Number(b.hasMemory) - Number(a.hasMemory) || a.name.localeCompare(b.name, "fr"));
    return { teamEntries, solos };
  }, [filteredAgents]);

  const selectedAgent = useMemo(
    () => agents.find((a) => a.cwd === selectedCwd) ?? null,
    [agents, selectedCwd],
  );

  // Charge l'inventaire des fichiers .md de l'agent sélectionné.
  useEffect(() => {
    if (!selectedCwd || selectedCwd === GLOBAL_ID) {
      setMemory(null);
      setLoadingMemory(false);
      if (!selectedCwd) {
        setSelectedFile(null);
        setDocContent(null);
      }
      return;
    }
    let alive = true;
    setLoadingMemory(true);
    setSelectedFile(null);
    setDocContent(null);
    void loadAgentMemory(selectedCwd).then((res) => {
      if (!alive) return;
      setMemory(res);
      setLoadingMemory(false);
      // Ouvre automatiquement le premier fichier clé (CLAUDE.md ou premier fait).
      const first =
        res.files.find((f) => f.group === "identity" && !f.shared) ??
        res.files.find((f) => f.group === "fact") ??
        res.files.find((f) => f.group === "mind") ??
        res.files[0] ??
        null;
      if (first) setSelectedFile(first);
    });
    return () => {
      alive = false;
    };
  }, [selectedCwd, loadAgentMemory]);

  // Charge le contenu du fichier sélectionné.
  useEffect(() => {
    if (!selectedFile) {
      setDocContent(null);
      return;
    }
    let alive = true;
    setDocContent({ text: "", truncated: false, loading: true });
    void readHarnaisDoc(selectedFile.path).then((res) => {
      if (!alive) return;
      if (!res.ok) {
        setDocContent({ text: "", truncated: false, loading: false, error: res.error ?? "Lecture impossible." });
      } else {
        setDocContent({ text: res.content, truncated: res.truncated, loading: false });
      }
    });
    return () => {
      alive = false;
    };
  }, [selectedFile, readHarnaisDoc]);

  const copy = (kind: "content" | "path", text: string) => {
    void navigator.clipboard?.writeText(text).then(() => {
      setCopied(kind);
      setTimeout(() => setCopied((c) => (c === kind ? null : c)), 1600);
    });
  };

  const openAgent = () => {
    if (!selectedAgent) return;
    const existing = Object.values(sessions).find((s) => !s.archived && s.kind !== "chat" && normPath(s.cwd) === normPath(selectedAgent.cwd));
    close();
    if (existing) select(existing.id);
    else void openAgentSession(selectedAgent.cwd, draftProvider, selectedAgent.name);
  };

  const renderAgentItem = (a: HarnaisAgentStatus, compact = false) => {
    const active = a.cwd === selectedCwd;
    return (
      <button
        key={a.cwd}
        type="button"
        onClick={() => setSelectedCwd(a.cwd)}
        className={`flex w-full items-center gap-2 rounded-lg border px-2.5 text-left transition-all ${compact ? "py-1.5" : "py-2"} ${
          active
            ? "border-transparent bg-sel text-ink"
            : "border-transparent bg-transparent text-ink/85 hover:bg-hover hover:text-ink"
        }`}
      >
        <span
          className={`h-1.5 w-1.5 shrink-0 rounded-full ${a.hasMemory ? "bg-accent" : "bg-white/20"}`}
          title={a.hasMemory ? "Mémoire brain/ présente" : "Sans mémoire brain/"}
        />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[13px] font-medium leading-tight">{a.name}</span>
          <span className="mt-0.5 flex items-center gap-1.5 truncate text-[10.5px] text-muted">
            <span>{a.profileName ?? (a.profileClass === "conseiller" ? "Conseiller" : "Exécutant")}</span>
            {a.harnaisVersion && <span className="text-muted/65">· v{a.harnaisVersion}</span>}
          </span>
        </span>
      </button>
    );
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-3 backdrop-blur-[2px] md:p-6" onMouseDown={close}>
      <div
        role="dialog"
        aria-label="Agents et mémoire"
        className="flex h-[90vh] w-[min(94vw,1440px)] flex-col overflow-hidden rounded-2xl border border-line bg-raised shadow-2xl"
        onMouseDown={(e) => e.stopPropagation()}
      >
        {/* En-tête */}
        <header className="flex shrink-0 items-center justify-between gap-3 border-b border-line px-5 py-3.5">
          <div className="min-w-0">
            <div className="flex items-center gap-2.5">
              <h2 className="text-base font-semibold tracking-tight text-ink">Agents & Mémoire</h2>
              <span className="rounded-full border border-line bg-bg px-2 py-0.5 text-[11px] text-muted tabular-nums">
                {agents.length} agent{agents.length > 1 ? "s" : ""} · {agents.filter((a) => a.hasMemory).length} avec mémoire
              </span>
            </div>
            <p className="mt-0.5 truncate text-xs text-muted">
              Tout ce qui fait chaque agent du poste : consignes, faits durables (<span className="font-mono text-ink/80">brain/fact</span>), travail en cours (<span className="font-mono text-ink/80">brain/mind</span>) et documents <span className="font-mono text-ink/80">.md</span>.
            </p>
          </div>
          <button
            type="button"
            onClick={close}
            aria-label="Fermer"
            className="grid h-8 w-8 shrink-0 place-items-center rounded-lg text-muted hover:bg-hover hover:text-ink"
          >
            <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden>
              <path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
            </svg>
          </button>
        </header>

        {/* Corps 3 colonnes */}
        <div className="flex min-h-0 flex-1 divide-x divide-line overflow-hidden max-md:flex-col max-md:divide-x-0 max-md:divide-y">
          {/* Colonne 1 : Liste des agents du poste */}
          <aside className="flex w-[265px] shrink-0 flex-col bg-surface/60 max-md:h-[32%] max-md:w-full">
            <div className="space-y-2 border-b border-line/70 p-3">
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Filtrer un agent ou projet…"
                aria-label="Filtrer les agents"
                className="w-full rounded-lg border border-line bg-bg px-2.5 py-1.5 text-xs text-ink outline-none placeholder:text-muted focus:border-muted/50"
              />
              <div className="flex flex-wrap gap-1">
                {([
                  ["all", "Tous"],
                  ["memory", "Mémoire"],
                  ["conseiller", "Conseillers"],
                  ["executant", "Exécutants"],
                ] as const).map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setFilter(id)}
                    className={`rounded-md border px-2 py-0.5 text-[11px] transition-colors ${
                      filter === id
                        ? "border-transparent bg-sel text-accent-text"
                        : "border-line/70 bg-bg/50 text-muted hover:text-ink"
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
            <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-2">
              {globalInstructions.length > 0 && (
                <div className="rounded-xl border border-transparent bg-sel p-1.5">
                  <div className="flex items-center justify-between px-2 py-1 text-[11px] font-medium text-accent-text">
                    <span className="truncate">Consignes globales</span>
                    <span className="text-[10px] font-normal text-muted">Héritées · {globalInstructions.length}</span>
                  </div>
                  <div className="mt-0.5 space-y-0.5">
                    {globalInstructions.map((inst) => {
                      const active = selectedCwd === GLOBAL_ID && selectedFile?.path === inst.path;
                      return (
                        <button
                          key={inst.path}
                          type="button"
                          onClick={() => {
                            setSelectedCwd(GLOBAL_ID);
                            setSelectedFile(instructionToFile(inst));
                          }}
                          className={`flex w-full items-center gap-2 rounded-lg border px-2.5 py-1.5 text-left transition-all ${
                            active
                              ? "border-transparent bg-sel text-ink"
                              : "border-transparent bg-transparent text-ink/85 hover:bg-hover hover:text-ink"
                          }`}
                        >
                          <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-accent" />
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-[12.5px] font-medium leading-tight">{inst.label}</span>
                            <span className="mt-0.5 block truncate font-mono text-[10px] text-muted">{fileNameOf(inst.path)}</span>
                          </span>
                          <span className="shrink-0 text-[10px] text-muted tabular-nums">{inst.lines} l.</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {loadingList && !agents.length && <p className="px-2 py-4 text-xs text-muted">Scan des agents du poste…</p>}
              {!loadingList && filteredAgents.length === 0 && <p className="px-2 py-4 text-xs text-muted">Aucun agent ne correspond.</p>}

              {groupedAgents.teamEntries.map((team) => (
                <div key={team.name} className="rounded-xl border border-line/60 bg-raised/45 p-1.5">
                  <div className="flex items-center justify-between px-2 py-1 text-[11px] font-medium text-ink/75">
                    <span className="truncate">{team.name}</span>
                    <span className="text-[10px] font-normal text-muted">Équipe · {team.list.length}</span>
                  </div>
                  <div className="mt-0.5 space-y-0.5">{team.list.map((a) => renderAgentItem(a, true))}</div>
                </div>
              ))}

              {groupedAgents.solos.length > 0 && (
                <div className="space-y-0.5">
                  {groupedAgents.teamEntries.length > 0 && (
                    <div className="px-2 pt-1 pb-0.5 text-[10.5px] font-medium text-muted">Agents autonomes</div>
                  )}
                  {groupedAgents.solos.map((a) => renderAgentItem(a))}
                </div>
              )}
            </div>
          </aside>

          {/* Colonne 2 : Fichiers .md de l'agent ou consignes globales sélectionnées */}
          <section className="flex w-[320px] shrink-0 flex-col bg-bg/40 max-md:h-[30%] max-md:w-full">
            {selectedCwd === GLOBAL_ID ? (
              <>
                <div className="shrink-0 border-b border-line/70 p-3.5">
                  <h3 className="text-sm font-medium text-ink">Consignes globales</h3>
                  <p className="mt-0.5 text-xs text-muted">
                    Fichiers <span className="font-mono text-ink/85">CLAUDE.md</span> hérités automatiquement par tous les agents du poste.
                  </p>
                </div>
                <div className="min-h-0 flex-1 space-y-1.5 overflow-y-auto p-3">
                  {globalInstructions.map((inst) => {
                    const isSel = selectedFile?.path === inst.path;
                    return (
                      <button
                        key={inst.path}
                        type="button"
                        onClick={() => setSelectedFile(instructionToFile(inst))}
                        className={`block w-full rounded-lg border px-2.5 py-2 text-left transition-all ${
                          isSel
                            ? "border-transparent bg-sel"
                            : "border-line/50 bg-raised/50 hover:border-line hover:bg-hover"
                        }`}
                      >
                        <div className="flex items-center gap-1.5">
                          <span className={`truncate font-mono text-[12px] font-medium ${isSel ? "text-accent-text" : "text-ink"}`}>
                            {fileNameOf(inst.path)}
                          </span>
                          <span className="shrink-0 rounded border border-transparent bg-sel px-1 py-px text-[9.5px] text-accent-text">
                            {inst.level === "global_user" ? "PC" : "Atelier"}
                          </span>
                          <span className="ml-auto shrink-0 text-[10px] text-muted tabular-nums">{inst.lines} l.</span>
                        </div>
                        <p className="mt-0.5 truncate text-[11px] font-medium text-ink/80">{inst.label}</p>
                        <p className="mt-0.5 line-clamp-1 font-mono text-[10px] text-muted" title={inst.path}>{inst.path}</p>
                      </button>
                    );
                  })}
                </div>
              </>
            ) : selectedAgent ? (
              <>
                <div className="shrink-0 border-b border-line/70 p-3.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h3 className="truncate text-sm font-medium text-ink">{selectedAgent.name}</h3>
                      <p className="mt-0.5 truncate font-mono text-[10.5px] text-muted" title={selectedAgent.cwd}>
                        {selectedAgent.cwd}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={openAgent}
                      className="hud-btn-neon shrink-0 rounded-lg px-2.5 py-1 text-[11px] font-medium"
                    >
                      Ouvrir
                    </button>
                  </div>
                  <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[10.5px]">
                    <span className="rounded-md border border-line bg-raised px-1.5 py-0.5 text-ink/85">
                      {selectedAgent.profileClass === "conseiller" ? "Conseiller" : "Exécutant"}
                    </span>
                    {selectedAgent.profileName && (
                      <span className="rounded-md border border-line bg-raised px-1.5 py-0.5 text-muted">
                        Fiche : {selectedAgent.profileName}
                      </span>
                    )}
                    {selectedAgent.parcours && (
                      <span className="rounded-md border border-transparent bg-sel px-1.5 py-0.5 text-accent-text">
                        Parcours {selectedAgent.parcours.done}/{selectedAgent.parcours.total}
                      </span>
                    )}
                  </div>
                </div>

                <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-3">
                  {loadingMemory && <p className="text-xs text-muted">Lecture de la mémoire…</p>}
                  {!loadingMemory && memory && !memory.ok && (
                    <p className="rounded-lg border border-bad/40 bg-bad/10 px-3 py-2 text-xs text-bad">{memory.error ?? "Impossible de lire cet agent."}</p>
                  )}
                  {!loadingMemory && memory?.ok && GROUPS.map((g) => {
                    const list = memory.files.filter((f) => f.group === g.id);
                    return (
                      <div key={g.id}>
                        <div className="mb-1.5 flex items-center gap-1.5 px-1">
                          <svg width="13" height="13" viewBox="0 0 16 16" aria-hidden className={list.length > 0 && (g.id === "fact" || g.id === "mind") ? "shrink-0 text-accent" : "shrink-0 text-muted"}>
                            <path d={g.icon} fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
                          </svg>
                          <span className="text-[11.5px] font-medium text-ink/90">{g.title}</span>
                          <span className="ml-auto text-[10.5px] text-muted tabular-nums">{list.length}</span>
                        </div>
                        {list.length === 0 ? (
                          <p className="px-2 py-1 text-[11px] italic text-muted/75">{g.empty}</p>
                        ) : (
                          <div className="space-y-1">
                            {list.map((f) => {
                              const isSel = selectedFile?.path === f.path;
                              return (
                                <button
                                  key={f.path}
                                  type="button"
                                  onClick={() => setSelectedFile(f)}
                                  className={`block w-full rounded-lg border px-2.5 py-2 text-left transition-all ${
                                    isSel
                                      ? "border-transparent bg-sel"
                                      : "border-line/50 bg-raised/50 hover:border-line hover:bg-hover"
                                  }`}
                                >
                                  <div className="flex items-center gap-1.5">
                                    <span className={`truncate font-mono text-[12px] font-medium ${isSel ? "text-accent-text" : "text-ink"}`}>
                                      {f.name}
                                    </span>
                                    {f.shared && (
                                      <span className="shrink-0 rounded border border-line bg-bg px-1 py-px text-[9.5px] text-muted">
                                        équipe
                                      </span>
                                    )}
                                    <span className="ml-auto shrink-0 text-[10px] text-muted tabular-nums">{f.lines} l.</span>
                                  </div>
                                  <p className="mt-0.5 line-clamp-1 text-[11px] text-muted">{f.summary}</p>
                                </button>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </>
            ) : (
              <div className="grid flex-1 place-items-center p-6 text-center text-xs text-muted">
                Sélectionne un agent à gauche pour inspecter sa mémoire.
              </div>
            )}
          </section>

          {/* Colonne 3 : Liseuse Markdown */}
          <main className="flex min-w-0 flex-1 flex-col bg-bg">
            {selectedFile ? (
              <>
                <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-line/70 px-4 py-2.5">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="truncate font-mono text-xs font-medium text-ink">{selectedFile.relPath}</span>
                      <span className="shrink-0 text-[11px] text-muted tabular-nums">
                        {selectedFile.lines} lignes · {fileSize(selectedFile.sizeBytes)}
                      </span>
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <div className="flex rounded-lg border border-line/70 bg-surface p-0.5 text-[11px]">
                      <button
                        type="button"
                        onClick={() => setSourceMode(false)}
                        className={`rounded-md px-2 py-0.5 transition-colors ${!sourceMode ? "bg-accent/15 text-accent-text" : "text-muted hover:text-ink"}`}
                      >
                        Aperçu
                      </button>
                      <button
                        type="button"
                        onClick={() => setSourceMode(true)}
                        className={`rounded-md px-2 py-0.5 transition-colors ${sourceMode ? "bg-accent/15 text-accent-text" : "text-muted hover:text-ink"}`}
                      >
                        Source
                      </button>
                    </div>
                    <button
                      type="button"
                      onClick={() => docContent?.text && copy("content", docContent.text)}
                      className="rounded-lg border border-line/70 bg-raised px-2 py-1 text-[11px] text-muted hover:text-ink"
                    >
                      {copied === "content" ? "Copié ✓" : "Copier"}
                    </button>
                    <button
                      type="button"
                      onClick={() => copy("path", selectedFile.path)}
                      title={selectedFile.path}
                      className="rounded-lg border border-line/70 bg-raised px-2 py-1 text-[11px] text-muted hover:text-ink"
                    >
                      {copied === "path" ? "Chemin copié ✓" : "Chemin"}
                    </button>
                  </div>
                </div>

                <div className="min-h-0 flex-1 overflow-y-auto px-6 py-5">
                  {docContent?.loading && <p className="text-xs text-muted">Chargement…</p>}
                  {docContent?.error && (
                    <p className="rounded-lg border border-bad/40 bg-bad/10 px-3 py-2 text-xs text-bad">{docContent.error}</p>
                  )}
                  {docContent && !docContent.loading && !docContent.error && (
                    <>
                      {docContent.truncated && (
                        <p className="mb-3 rounded-lg border border-transparent bg-sel px-3 py-1.5 text-[11px] text-accent-text">
                          Aperçu tronqué aux 64 premiers Ko.
                        </p>
                      )}
                      {sourceMode ? (
                        <pre className="whitespace-pre-wrap break-words font-mono text-[12px] leading-relaxed text-ink/90">
                          {docContent.text}
                        </pre>
                      ) : (
                        <div className="prose-sm max-w-none text-sm leading-relaxed text-ink/95">
                          <Md text={docContent.text} />
                        </div>
                      )}
                    </>
                  )}
                </div>
              </>
            ) : (
              <div className="grid flex-1 place-items-center p-6 text-center text-xs text-muted">
                Clique sur un fichier <span className="mx-1 font-mono text-ink/80">.md</span> pour lire son contenu.
              </div>
            )}
          </main>
        </div>
      </div>
    </div>
  );
}
