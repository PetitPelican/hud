import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { Store } from "../src/store.ts";
import {
  claudeContextEnv,
  DEFAULT_CONTEXT_POLICY,
  detectProfileClass,
  listAgentProfiles,
  loadContextPolicy,
  resolveAgentPolicy,
  saveContextPolicy,
} from "../src/profiles.ts";

describe("profils d'agents, plafonds de contexte et auto-compactage", () => {
  it("détecte Conseillers vs Exécutants depuis le nom de rôle et CLAUDE.md", () => {
    const dir = mkdtempSync(join(tmpdir(), "hud-prof-"));
    try {
      assert.equal(detectProfileClass("CTO", dir), "conseiller");
      assert.equal(detectProfileClass("ALPHA · QA", dir), "conseiller");
      assert.equal(detectProfileClass("ALPHA · OPS", dir), "executant");
      assert.equal(detectProfileClass("ALPHA · PBI", dir), "executant");
      assert.equal(detectProfileClass("ProjetLibre", dir), "autre");

      writeFileSync(join(dir, "CLAUDE.md"), "# Agent\nTon métier : claude-profils/harness.md\n");
      assert.equal(detectProfileClass("ProjetLibre", dir), "conseiller");

      writeFileSync(join(dir, "CLAUDE.md"), "# Agent\nClasse : exécutant\n");
      assert.equal(detectProfileClass("ProjetLibre", dir), "executant");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("persiste la politique en base SQLite et résout héritage + surcharge par agent", () => {
    const store = new Store(":memory:");
    try {
      const initial = loadContextPolicy(store);
      assert.equal(initial.categories.conseiller.maxContextTokens, DEFAULT_CONTEXT_POLICY.categories.conseiller.maxContextTokens);
      assert.equal(initial.categories.executant.maxContextTokens, 250_000);

      const dirA = join(tmpdir(), "agent-cto");
      const dirB = join(tmpdir(), "agent-ops");
      const saved = saveContextPolicy(store, {
        categories: {
          conseiller: { maxContextTokens: 350_000, autoCompact: true, idleCompactMinutes: 30 },
          executant: { maxContextTokens: 200_000, autoCompact: false, idleCompactMinutes: 15 },
          autre: { maxContextTokens: null, autoCompact: true, idleCompactMinutes: null },
        },
        agents: {
          [dirA]: { maxContextTokens: 500_000, autoCompact: false, idleCompactMinutes: 60 },
        },
      });

      const reloaded = loadContextPolicy(store);
      assert.deepEqual(reloaded, saved);

      const list = listAgentProfiles(reloaded, [
        { name: "CTO", path: dirA, git: true },
        { name: "ALPHA · OPS", path: dirB, git: true },
      ]);
      assert.equal(list.length, 2);
      // CTO surchargé individuellement
      assert.equal(list[0]!.profileClass, "conseiller");
      assert.equal(list[0]!.maxContextTokens, 500_000);
      assert.equal(list[0]!.autoCompact, false);
      assert.equal(list[0]!.idleCompactMinutes, 60);
      // OPS hérite d'Exécutant
      assert.equal(list[1]!.profileClass, "executant");
      assert.equal(list[1]!.maxContextTokens, 200_000);
      assert.equal(list[1]!.autoCompact, false);
      assert.equal(list[1]!.idleCompactMinutes, 15);
    } finally {
      store.close();
    }
  });

  it("génère les bonnes variables d'environnement Claude sans modifier le disque", () => {
    assert.deepEqual(claudeContextEnv({ maxContextTokens: 350_000, autoCompact: true }, "claude-opus-4-6-1m"), {
      CLAUDE_AUTOCOMPACT_PCT_OVERRIDE: "35",
      DISABLE_AUTO_COMPACT: undefined,
    });
    assert.deepEqual(claudeContextEnv({ maxContextTokens: 250_000, autoCompact: false }, "claude-opus-4-6-1m"), {
      DISABLE_AUTO_COMPACT: "1",
      CLAUDE_AUTOCOMPACT_PCT_OVERRIDE: undefined,
    });
    assert.deepEqual(claudeContextEnv({ maxContextTokens: null, autoCompact: true }, null), {
      DISABLE_AUTO_COMPACT: undefined,
    });
    // Modèle 200k borné proprement à 95%
    assert.deepEqual(claudeContextEnv({ maxContextTokens: 250_000, autoCompact: true }, "claude-sonnet-200k"), {
      CLAUDE_AUTOCOMPACT_PCT_OVERRIDE: "95",
      DISABLE_AUTO_COMPACT: undefined,
    });
  });

  it("permet de reclasser un agent dans une autre catégorie et d'hériter de ses valeurs", () => {
    const dir = join(tmpdir(), "agent-special");
    const r = resolveAgentPolicy(
      {
        categories: {
          conseiller: { maxContextTokens: 400_000, autoCompact: true, idleCompactMinutes: null },
          executant: { maxContextTokens: 250_000, autoCompact: false, idleCompactMinutes: 30 },
          autre: { maxContextTokens: null, autoCompact: true, idleCompactMinutes: null },
        },
        agents: {
          [dir.toLowerCase().replace(/\\/g, "/")]: { profileClass: "executant" },
        },
      },
      dir,
      "MonAgent",
    );
    assert.equal(r.detectedClass, "autre");
    assert.equal(r.profileClass, "executant");
    assert.equal(r.maxContextTokens, 250_000);
    assert.equal(r.autoCompact, false);
  });
});
