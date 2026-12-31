// Ce qu'un agent de terminal laisse tourner en fond (un programme, un autre agent), relu dans son journal :
// l'app Claude dit « 1 running task », HUD doit le dire aussi (25/12).
import { closeSync, openSync, readSync, statSync } from "node:fs";

export type Tache = { id: string; kind: "shell" | "agent" | "serve"; title: string; since: number };

const LANCE = new Set(["Bash", "Agent", "Task", "Monitor"]);
/** Les lignes qui peuvent parler d'une tâche : les autres ne se décodent même pas. */
const UTILE = /"(backgroundTaskId|async_launched|persistent|task_type)"|task-notification|"name": ?"(Bash|Agent|Task|Monitor)"/;
/** Une commande qui sert une page (installation, aperçu, serveur local) plutôt qu'un travail en cours. */
const PAGE_SERVIE = /(?:^|[\s/])(page\.py|live-server|http\.server)\b|\btailscale\s+serve\b|\b(?:npx|pnpm|yarn|bunx)\s+serve\b|\b(?:next\s+dev|astro\s+dev|quarto\s+preview|dev:web)\b|(?:^|[;&|(\/]\s*|\b(?:npx|pnpm|yarn|bunx)\s+(?:--?[\w-]+\s+)*)vite(?![\w.\/-])(?!\s+(?:build|optimize)\b)|\b(?:npm|pnpm|yarn|bun)\s+(?:run\s+)?dev\b/im;
const ESSAI = /\b(essai\.sh|vitest|jest|pytest|xcodebuild|node\s+--test|npm\s+test)\b/i;

/** La commande sert une page : elle reste allumée, personne n'en attend la fin. */
export const sertUnePage = (cmd: string): boolean => PAGE_SERVIE.test(cmd) && !ESSAI.test(cmd);

export class Taches {
  private appels = new Map<string, { title: string; serve: boolean }>();
  private ouvertes = new Map<string, Tache>();

  read(line: string): void {
    if (!UTILE.test(line)) return;
    let e: any;
    try {
      e = JSON.parse(line);
    } catch {
      return;
    }
    if (e?.isSidechain === true) return;
    const avis = avisDeFin(e);
    if (avis) {
      for (const id of avis) this.ouvertes.delete(id);
      return;
    }
    const blocks: any[] = Array.isArray(e?.message?.content) ? e.message.content : [];
    for (const b of blocks) {
      if (b?.type === "tool_use" && LANCE.has(b.name)) {
        const cmd = String(b.input?.command ?? "");
        const dit = b.input?.description || cmd.split("\n")[0];
        this.appels.set(b.id, { title: String(dit || "Tâche de fond").slice(0, 120), serve: b.name === "Bash" && sertUnePage(cmd) });
        // Les appels sans suite ne s'accumulent pas.
        if (this.appels.size > 200) this.appels.delete(this.appels.keys().next().value!);
      }
      if (b?.type !== "tool_result") continue;
      const r = e.toolUseResult;
      if (!r || typeof r !== "object") continue;
      if (typeof r.task_id === "string" && r.task_type) this.ouvertes.delete(r.task_id);
      const id = r.backgroundTaskId ?? (r.status === "async_launched" ? r.agentId : "persistent" in r ? r.taskId : undefined);
      if (typeof id !== "string") continue;
      const at = Date.parse(e.timestamp);
      const appel = this.appels.get(b.tool_use_id);
      const kind: Tache["kind"] = r.status === "async_launched" ? "agent" : appel?.serve ? "serve" : "shell";
      this.ouvertes.set(id, { id, kind, title: appel?.title ?? "Tâche de fond", since: Number.isFinite(at) ? at : Date.now() });
    }
  }

  /** La fiche dit qu'il ne reste aucun programme allumé : ceux qu'on croyait tourner sont finis. */
  noShell(): void {
    for (const t of this.ouvertes.values()) if (t.kind !== "agent") this.ouvertes.delete(t.id);
  }

  list(): Tache[] {
    return [...this.ouvertes.values()];
  }

  /** La fin d'un journal, pour retrouver ce qui a été lancé avant qu'on le suive. */
  load(path: string, max = 64 << 20): void {
    let text: string;
    try {
      const size = statSync(path).size;
      const fd = openSync(path, "r");
      try {
        const buf = Buffer.alloc(Math.min(size, max));
        text = buf.toString("utf8", 0, readSync(fd, buf, 0, buf.length, size - buf.length));
      } finally {
        closeSync(fd);
      }
    } catch {
      return;
    }
    for (const line of text.split("\n")) if (line) this.read(line);
  }
}

/** Les tâches qu'un avis de Claude Code déclare finies. Le même texte cité ailleurs ne compte pas. */
function avisDeFin(e: any): string[] | null {
  const text =
    e?.type === "queue-operation" && e.operation === "enqueue" ? e.content
    : e?.type === "attachment" && e.attachment?.commandMode === "task-notification" ? e.attachment.prompt
    : e?.type === "user" && e.origin?.kind === "task-notification" ? e.message?.content
    : null;
  if (typeof text !== "string") return null;
  // Un « Monitor » envoie aussi des avis en cours de route : sans état, la tâche continue.
  return [...text.matchAll(/<task-notification>([\s\S]*?)<\/task-notification>/g)].flatMap((m) => {
    const id = /<task-id>([\w-]+)<\/task-id>/.exec(m[1]!)?.[1];
    return id && /<status>(completed|failed|killed|stopped)<\/status>/.test(m[1]!) ? [id] : [];
  });
}
