import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { groupPages } from "../src/lib/pages.ts";
import type { PageEntry, SessionSummary } from "../../../../packages/protocol/src/index.ts";

function sess(id: string, title: string, cwd: string): SessionSummary {
  return {
    id,
    provider: "claude",
    kind: "code",
    title,
    cwd,
    model: null,
    mode: null,
    status: "idle",
    createdAt: 1,
    updatedAt: 1,
    lastSeq: 1,
    models: [],
    modes: [],
    options: [],
    commands: [],
    worktree: null,
    archived: false,
    pinned: false,
    preview: null,
    parentId: null,
    sectionId: null,
    origin: null,
  };
}

function page(sessionId: string, path: string, updatedAt: number, title?: string): PageEntry {
  const name = path.split("/").pop() ?? path;
  return { sessionId, path, name, title: title ?? null, updatedAt };
}

describe("regroupement de l'onglet Pages par agent", () => {
  it("réunit les pages d'un agent, quel que soit leur sous-dossier, la plus récente d'abord", () => {
    const sessions = {
      d: sess("d", "Designer", "C:/Atelier/Designer"),
      b: sess("b", "Outils", "C:/Atelier/Outils"),
    };
    const list = [
      page("d", "livrables/vitrine/a.html", 100, "A"),
      page("b", "outils/carnet.html", 200, "Carnet"),
      page("d", "livrables/jeux/j1.html", 300, "Jeu 1"),
      page("d", "livrables/jeux/j2.html", 250, "Jeu 2"),
      page("d", "planche.html", 50),
    ];
    const groups = groupPages(list, sessions, []);
    assert.deepEqual(
      groups.map((g) => [g.label, g.pages.length]),
      [
        ["Designer", 4],
        ["Outils", 1],
      ],
    );
    assert.deepEqual(
      groups[0]!.pages.map((p) => p.title),
      ["Jeu 1", "Jeu 2", "A", null],
    );
  });
});
