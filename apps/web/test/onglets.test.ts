// Les trois onglets : le code, les conversations, les pages.
import assert from "node:assert/strict";
import { test } from "node:test";
import { toMarkdown, when } from "../src/lib/comfort.ts";
import { archivedRows, chatRows, groupSessions, pinnedRows, rowLabel } from "../src/lib/groups.ts";
import { reduceAll } from "../src/lib/timeline.ts";
import type { EventType, NormalizedEvent, Project, SessionSummary } from "../../../packages/protocol/src/index.ts";

const base = { provider: "claude", kind: "code", title: "t", model: null, mode: null, status: "idle", createdAt: 0, updatedAt: 1, lastSeq: 0, models: [], modes: [], options: [], commands: [], worktree: null, archived: false, pinned: false, preview: null } as const;
const projects: Project[] = [{ name: "Alpha", path: "/p/Atelier/Alpha", git: false }];
const s = (id: string, over: Partial<SessionSummary> = {}): SessionSummary => ({ ...base, id, cwd: "/p/Atelier/Alpha", ...over });
const c = (id: string, over: Partial<SessionSummary> = {}): SessionSummary => s(id, { kind: "chat", cwd: "/donnees/conversations/" + id, ...over });

test("les conversations ne se rangent pas avec le code : elles ont leur liste, la plus récente d'abord", () => {
  const toutes = [s("a"), c("x", { title: "Recette", updatedAt: 5 }), c("y", { title: "Voyage", updatedAt: 9 }), c("z", { title: "Rangée", archived: true }), c("p", { title: "Gardée", pinned: true })];
  assert.deepEqual(groupSessions(toutes, projects).map((g) => [g.name, g.rows.map((r) => r.s.id)]), [["Atelier", ["a"]]]);
  assert.deepEqual(chatRows(toutes).map((r) => [r.s.id, r.label]), [["y", "Voyage"], ["x", "Recette"]]);
  // Épinglée ou rangée, une conversation garde son titre pour nom : son dossier ne dit rien.
  assert.deepEqual(pinnedRows(toutes, projects).map((r) => r.label), ["Gardée"]);
  assert.deepEqual(archivedRows(toutes, projects).map((r) => r.label), ["Rangée"]);
  assert.equal(rowLabel(s("a"), projects), "Alpha");
  assert.equal(rowLabel(c("x", { title: "Recette" }), projects), "Recette");
  assert.deepEqual(chatRows([s("a")]), []);
});

test("une demande refusée d'office par le cockpit : une ligne au fil, rien qui attende", () => {
  let seq = 0;
  const ev = (type: EventType, payload: unknown): NormalizedEvent => ({ seq: ++seq, sessionId: "s", provider: "claude", timestamp: seq, type, payload });
  const options = [{ optionId: "deny", name: "Deny", kind: "reject_once" }];
  const tl = reduceAll([
    ev("permission_request", { requestId: "r", title: "Bash", detail: "rm -rf /", refused: "une conversation n'exécute aucune commande", options }),
    ev("permission_resolved", { requestId: "r", optionId: "deny", outcome: "selected" }),
    ev("permission_request", { requestId: "w", title: "Write", options }),
  ]);
  assert.deepEqual(tl.items.map((i) => (i.kind === "refused" ? [i.kind, i.message, i.title] : [i.kind])), [["refused", "une conversation n'exécute aucune commande", "rm -rf /"]]);
  assert.deepEqual(tl.pending.map((p) => p.requestId), ["w"]); // seule la demande ordinaire attend l'humain
  const sans = reduceAll([ev("permission_request", { requestId: "x", title: "Write", refused: "hors du dossier", options })]);
  assert.equal((sans.items[0] as { title: string }).title, "Write"); // sans détail : le nom du geste
  assert.match(toMarkdown({ title: "Conv", provider: "claude", model: null, cwd: "/c", createdAt: 0 } as never, tl), /> Refusé par HUD : une conversation n'exécute aucune commande \(rm -rf \/\)/);
});

test("le moment d'une page : l'heure aujourd'hui, « hier », la date avant, l'année si elle change", () => {
  const now = new Date(2026, 11, 9, 15, 30).getTime();
  assert.equal(when(new Date(2026, 11, 9, 8, 5).getTime(), now), "08:05");
  assert.equal(when(new Date(2026, 11, 8, 23, 59).getTime(), now), "hier");
  assert.equal(when(new Date(2026, 11, 7, 12, 0).getTime(), now), "7 déc.");
  assert.equal(when(new Date(2025, 11, 9, 12, 0).getTime(), now), "9 déc. 2025");
  // Le premier du mois : hier est le dernier jour du mois d'avant.
  assert.equal(when(new Date(2026, 10, 30, 22, 0).getTime(), new Date(2026, 11, 1, 1, 0).getTime()), "hier");
});
