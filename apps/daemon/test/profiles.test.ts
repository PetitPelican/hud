import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { Store } from "../src/store.ts";
import { agentKey,
  antigravityContextEnv,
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
      assert.equal(initial.categories.conseiller.maxContextTokens, 300_000);
      assert.equal(initial.categories.executant.maxContextTokens, 300_000);
      assert.equal(initial.categories.autre.maxContextTokens, 300_000);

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
    const env = (maxContextTokens: number | null, autoCompact: boolean) => claudeContextEnv({ maxContextTokens, autoCompact }, "claude-opus-4-6-1m");
    // La fenêtre dit le plafond ; aucun pourcentage ne s'y ajoute.
    assert.deepEqual(env(300_000, true), { CLAUDE_AUTOCOMPACT_PCT_OVERRIDE: undefined, DISABLE_AUTO_COMPACT: undefined, CLAUDE_CODE_AUTO_COMPACT_WINDOW: "300000" });
    assert.deepEqual(env(250_000, false), { CLAUDE_AUTOCOMPACT_PCT_OVERRIDE: undefined, DISABLE_AUTO_COMPACT: "1", CLAUDE_CODE_AUTO_COMPACT_WINDOW: undefined });
    assert.deepEqual(env(null, true), { CLAUDE_AUTOCOMPACT_PCT_OVERRIDE: undefined, DISABLE_AUTO_COMPACT: undefined, CLAUDE_CODE_AUTO_COMPACT_WINDOW: undefined });
  });

  it("génère AGY_CLI_AUTO_COMPACT_OVERRIDE pour Antigravity selon le plafond actif", () => {
    assert.deepEqual(antigravityContextEnv({ maxContextTokens: 300_000, autoCompact: true }), {
      AGY_CLI_AUTO_COMPACT_OVERRIDE: "300000",
    });
    assert.deepEqual(antigravityContextEnv({ maxContextTokens: 300_000, autoCompact: false }), {
      AGY_CLI_AUTO_COMPACT_OVERRIDE: undefined,
    });
    assert.deepEqual(antigravityContextEnv({ maxContextTokens: null, autoCompact: true }), {
      AGY_CLI_AUTO_COMPACT_OVERRIDE: undefined,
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
          [agentKey(dir)]: { profileClass: "executant" },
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
