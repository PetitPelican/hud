// Analyse de la fenêtre de contexte d'une session : relecture de la sortie `/context`
// de Claude Code (catégories, outils MCP, fichiers mémoire, skills, tampon) et synthèse
// commune pour Antigravity ou en repli. Fonctions pures, sans état ni réseau.
import type { ContextBreakdown, ContextCategory, ContextGroup, ContextItem, ProviderId } from "../../../packages/protocol/src/index.ts";

/** Lit un nombre de tokens tel que Claude Code l'écrit (« 36.1k », « 1.2M », « ~220 », « 982 »). */
export function parseTokenCount(raw: string): number | null {
  const s = raw.trim().replace(/^~\s*/, "").replace(/\s+/g, "").replace(",", ".");
  const m = /^(\d+(?:\.\d+)?)([kKmM])?$/.exec(s);
  if (!m) return null;
  const n = Number(m[1]);
  if (!Number.isFinite(n) || n < 0) return null;
  const unit = m[2]?.toLowerCase();
  if (unit === "k") return Math.round(n * 1000);
  if (unit === "m") return Math.round(n * 1_000_000);
  return Math.round(n);
}

function parsePct(raw: string): number | null {
  const s = raw.trim().replace(",", ".");
  const m = /^(\d+(?:\.\d+)?)\s*%$/.exec(s);
  if (!m) return null;
  const n = Number(m[1]);
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 10) / 10 : null;
}

const CAT_META: Record<string, { id: string; label: string; role: ContextCategory["role"]; order: number }> = {
  messages: { id: "messages", label: "Messages", role: "used", order: 1 },
  "system prompt": { id: "system_prompt", label: "Invite système", role: "used", order: 2 },
  "system tools": { id: "system_tools", label: "Outils système", role: "used", order: 3 },
  "memory files": { id: "memory_files", label: "Fichiers mémoire", role: "used", order: 4 },
  skills: { id: "skills", label: "Skills", role: "used", order: 5 },
  "mcp tools": { id: "mcp_tools", label: "Outils MCP", role: "used", order: 6 },
  "mcp server instructions": { id: "mcp_instructions", label: "Instructions du serveur MCP", role: "used", order: 7 },
  "custom agents": { id: "custom_agents", label: "Sous-agents", role: "used", order: 8 },
  "autocompact buffer": { id: "autocompact_buffer", label: "Tampon de compaction automatique", role: "buffer", order: 20 },
  "free space": { id: "free_space", label: "Espace libre", role: "free", order: 21 },
  "mcp tools (deferred)": { id: "mcp_tools_deferred", label: "Outils MCP (différés)", role: "deferred", order: 30 },
  "system tools (deferred)": { id: "system_tools_deferred", label: "Outils système (différés)", role: "deferred", order: 31 },
};

const GROUP_META: Record<string, { id: string; label: string }> = {
  "mcp tools": { id: "mcp_tools", label: "Outils MCP" },
  "mcp tools (deferred)": { id: "mcp_tools_deferred", label: "Outils MCP (différés)" },
  "memory files": { id: "memory_files", label: "Fichiers mémoire" },
  skills: { id: "skills", label: "Skills" },
  "custom agents": { id: "custom_agents", label: "Sous-agents" },
};

function splitTableRow(line: string): string[] | null {
  const t = line.trim();
  if (!t.startsWith("|") || !t.endsWith("|")) return null;
  const cells = t.slice(1, -1).split("|").map((c) => c.trim());
  if (cells.length < 2) return null;
  // Ligne de séparation markdown `|---|---|`
  if (cells.every((c) => /^:?-+:?$/.test(c))) return null;
  return cells;
}

/** Relit la sortie Markdown de `/context` de Claude Code. Rend `null` si le texte ne contient pas d'analyse. */
export function parseClaudeContext(markdown: string, opts: { canCompact?: boolean; now?: number } = {}): ContextBreakdown | null {
  if (!markdown || !markdown.trim()) return null;
  const lines = markdown.split(/\r?\n/);

  let model: string | null = null;
  let used: number | null = null;
  let size: number | null = null;
  let percent: number | null = null;

  for (const line of lines) {
    if (!model) {
      const mm = /\*\*Model:\*\*\s*(.+)/i.exec(line);
      if (mm) model = mm[1]!.trim();
    }
    if (size === null) {
      const tm = /\*\*Tokens:\*\*\s*([^\s/]+)\s*\/\s*([^\s(]+)(?:\s*\(([\d.,]+)%\))?/i.exec(line);
      if (tm) {
        used = parseTokenCount(tm[1]!);
        size = parseTokenCount(tm[2]!);
        if (tm[3]) percent = parsePct(tm[3] + "%");
      }
    }
  }

  let section = "";
  let seenHeader = false;
  // Un rapport n'a chaque section qu'une fois : une section revue est un rapport répété
  // (la capture de `/context` le porte parfois deux fois), elle ne se relit pas.
  const seenSections = new Set<string>();
  let repeated = false;
  const catRanked: { order: number; cat: ContextCategory }[] = [];
  const groupMap = new Map<string, { id: string; label: string; items: ContextItem[] }>();

  for (const line of lines) {
    const hm = /^###\s+(.+?)\s*$/.exec(line);
    if (hm) {
      section = hm[1]!.trim().toLowerCase();
      repeated = seenSections.has(section);
      seenSections.add(section);
      seenHeader = false;
      continue;
    }
    if (repeated) continue;
    const cells = splitTableRow(line);
    if (!cells) continue;
    // La première ligne d'un tableau est l'en-tête (`Category | Tokens | Percentage`, `Tool | Server | Tokens`…).
    if (!seenHeader) {
      seenHeader = true;
      continue;
    }

    if (section.includes("category") || section.includes("estimated usage")) {
      const rawName = cells[0]!;
      const tokens = parseTokenCount(cells[1] ?? "");
      if (tokens === null) continue;
      const key = rawName.toLowerCase();
      const meta = CAT_META[key];
      const pct = cells[2] ? parsePct(cells[2]) : null;
      const role: ContextCategory["role"] = meta?.role ?? (/deferred/i.test(key) ? "deferred" : /buffer/i.test(key) ? "buffer" : /free/i.test(key) ? "free" : "used");
      catRanked.push({
        order: meta?.order ?? 15,
        cat: {
          id: meta?.id ?? key.replace(/[^a-z0-9]+/g, "_"),
          label: meta?.label ?? rawName,
          tokens,
          percent: role === "deferred" ? null : pct,
          role,
        },
      });
      continue;
    }

    const gm = GROUP_META[section];
    if (gm && cells.length >= 3) {
      const tokens = parseTokenCount(cells[cells.length - 1] ?? "");
      if (tokens === null) continue;
      let name = cells[0]!;
      let detail = cells[1]!;
      // Pour `Memory Files`, la table est `Type | Path | Tokens` : on met le chemin en nom lisible et le type en détail.
      if (gm.id === "memory_files") {
        name = cells[1]!;
        detail = cells[0]!;
      }
      let bucket = groupMap.get(gm.id);
      if (!bucket) {
        bucket = { id: gm.id, label: gm.label, items: [] };
        groupMap.set(gm.id, bucket);
      }
      bucket.items.push({ name, ...(detail ? { detail } : {}), tokens });
    }
  }

  if (size === null && catRanked.length === 0) return null;

  catRanked.sort((a, b) => a.order - b.order);
  const categories = catRanked.map((x) => x.cat);
  const freeCat = categories.find((c) => c.id === "free_space");
  const resolvedUsed = used ?? categories.filter((c) => c.role === "used").reduce((sum, c) => sum + c.tokens, 0);
  const resolvedSize = size ?? categories.filter((c) => c.role !== "deferred").reduce((sum, c) => sum + c.tokens, 0);
  const resolvedPercent = percent ?? (resolvedSize > 0 ? Math.min(100, Math.round((resolvedUsed / resolvedSize) * 1000) / 10) : null);

  const groups: ContextGroup[] = [...groupMap.values()].map((g) => ({
    id: g.id,
    label: g.label,
    count: g.items.length,
    items: g.items.sort((a, b) => b.tokens - a.tokens),
  }));

  return {
    provider: "claude",
    detailed: true,
    model,
    used: resolvedUsed,
    size: resolvedSize,
    percent: resolvedPercent,
    tokensBeforeCompact: freeCat ? freeCat.tokens : null,
    categories,
    groups,
    canCompact: opts.canCompact ?? true,
    note: null,
    checkedAt: opts.now ?? Date.now(),
  };
}

/** Synthèse de contexte sans détail par catégorie (Antigravity, ou session occupée / pas encore démarrée). */
export function summaryContext(opts: {
  provider: ProviderId;
  model: string | null;
  used: number;
  size: number;
  canCompact: boolean;
  note: string | null;
  now?: number;
}): ContextBreakdown {
  const percent = opts.size > 0 ? Math.min(100, Math.round((opts.used / opts.size) * 1000) / 10) : null;
  const free = opts.size > 0 ? Math.max(0, opts.size - opts.used) : 0;
  const categories: ContextCategory[] =
    opts.size > 0
      ? [
          { id: "used", label: "Contexte utilisé", tokens: opts.used, percent, role: "used" },
          { id: "free_space", label: "Espace libre", tokens: free, percent: Math.max(0, Math.round((free / opts.size) * 1000) / 10), role: "free" },
        ]
      : [];
  return {
    provider: opts.provider,
    detailed: false,
    model: opts.model,
    used: opts.used,
    size: opts.size,
    percent,
    tokensBeforeCompact: opts.size > 0 ? free : null,
    categories,
    groups: [],
    canCompact: opts.canCompact,
    note: opts.note,
    checkedAt: opts.now ?? Date.now(),
  };
}
