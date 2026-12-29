// La reprise d'un fil quand il change de moteur : ce que les journaux des agents
// eux-mêmes ont gardé, y compris ce qui s'est écrit hors de HUD.
import { chmodSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { extractClaudeText } from "./claudeapp.ts";

export type Turn = { at: string; role: "Utilisateur" | "Assistant" | "Outil"; text: string };

const lines = (file: string): any[] => {
  let raw = "";
  try {
    raw = readFileSync(file, "utf8");
  } catch {
    return [];
  }
  return raw.split("\n").flatMap((l) => {
    try {
      return l.trim() ? [JSON.parse(l)] : [];
    } catch {
      return [];
    }
  });
};

/** Sans les reprises déjà transmises ni les rappels système : sinon chaque bascule recopie la précédente. */
const clean = (s: string): string =>
  s
    .replace(/<(reprise-conversation|system-reminder|USER_SETTINGS_CHANGE|ADDITIONAL_METADATA)\b[\s\S]*?<\/\1>/g, "")
    .replace(/<\/?USER_REQUEST>/g, "")
    .trim();

const tool = (name: unknown, args: any): string => {
  const what = args && typeof args === "object" ? (args.file_path ?? args.path ?? args.command ?? args.CommandLine ?? args.TargetFile ?? args.AbsolutePath ?? args.description) : undefined;
  return `${String(name)}${typeof what === "string" ? ` : ${what.split("\n")[0]!.slice(0, 200)}` : ""}`;
};

/** Le journal Claude entier : il garde tout, même après un compactage. */
export function claudeTurns(file: string): Turn[] {
  const out: Turn[] = [];
  for (const d of lines(file)) {
    if ((d.type !== "user" && d.type !== "assistant") || d.isMeta || d.isSidechain || d.isCompactSummary) continue;
    const at = String(d.timestamp ?? "");
    const role = d.type === "user" ? "Utilisateur" : "Assistant";
    const text = clean(extractClaudeText(d.message?.content) ?? "");
    if (text) out.push({ at, role, text });
    if (Array.isArray(d.message?.content)) for (const c of d.message.content) if (c?.type === "tool_use") out.push({ at, role: "Outil", text: tool(c.name, c.input) });
  }
  return out;
}

/** Le journal d'un agent Antigravity (agy). */
export function antigravityTurns(brainDir: string, conversationId: string): Turn[] {
  const out: Turn[] = [];
  for (const d of lines(join(brainDir, conversationId, ".system_generated", "logs", "transcript_full.jsonl"))) {
    if (d.type !== "USER_INPUT" && d.type !== "PLANNER_RESPONSE") continue;
    const at = String(d.created_at ?? "");
    const text = typeof d.content === "string" ? clean(d.content) : "";
    if (text) out.push({ at, role: d.type === "USER_INPUT" ? "Utilisateur" : "Assistant", text });
    if (Array.isArray(d.tool_calls)) for (const c of d.tool_calls) out.push({ at, role: "Outil", text: tool(c?.name, c?.args) });
  }
  return out;
}

/** L'historique complet, écrit à côté pour que l'agent le relise ; lisible du seul compte du Mac. */
export function writeHistory(dir: string, sessionId: string, sections: { title: string; turns: { role: string; text: string }[] }[]): string {
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const file = join(dir, `${sessionId}.md`);
  const body = sections
    .filter((s) => s.turns.length)
    .map((s) => `# ${s.title}\n\n${s.turns.map((t) => `[${t.role}] ${t.text}`).join("\n\n")}`)
    .join("\n\n");
  writeFileSync(file, body + "\n", { mode: 0o600 });
  chmodSync(file, 0o600);
  return file;
}
