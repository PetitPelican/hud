import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { buildPrefsDirective, DEFAULT_AGENT_PREFS, loadAgentPrefs, normalizeBranchPrefix, saveAgentPrefs } from "../src/prefs.ts";
import { Store } from "../src/store.ts";

test("buildPrefsDirective renvoie null aux valeurs neutres et construit les consignes actives", () => {
  assert.equal(buildPrefsDirective(DEFAULT_AGENT_PREFS), null);

  const concise = buildPrefsDirective({ ...DEFAULT_AGENT_PREFS, outputStyle: "concise" });
  assert.ok(concise && concise.includes("CONCIS") && concise.includes("<hud-preferences>"));

  const combined = buildPrefsDirective({
    ...DEFAULT_AGENT_PREFS,
    outputStyle: "proactive",
    turnSummary: true,
    dynamicWorkflows: false,
  });
  assert.ok(combined);
  assert.match(combined, /PROACTIF/);
  assert.match(combined, /prochaines étapes/);
  assert.match(combined, /sous-agents en parallèle/);
});

test("normalizeBranchPrefix formate proprement le préfixe Git", () => {
  assert.equal(normalizeBranchPrefix("claude"), "claude/");
  assert.equal(normalizeBranchPrefix("hud/"), "hud/");
  assert.equal(normalizeBranchPrefix("  /feat//dev "), "feat/dev/");
  assert.equal(normalizeBranchPrefix("   ", "hud/"), "hud/");
});

test("loadAgentPrefs et saveAgentPrefs persistent les préférences dans SQLite", () => {
  const dir = mkdtempSync(join(tmpdir(), "hud-prefs-"));
  const store = new Store(join(dir, "db.sqlite"));
  try {
    assert.deepEqual(loadAgentPrefs(store), DEFAULT_AGENT_PREFS);
    const saved = saveAgentPrefs(store, {
      ...DEFAULT_AGENT_PREFS,
      outputStyle: "concise",
      transcriptView: "focus",
      branchPrefix: "claude",
      turnSummary: true,
      autoOpenFiles: true,
    });
    assert.equal(saved.outputStyle, "concise");
    assert.equal(loadAgentPrefs(store).outputStyle, "concise");
    assert.equal(loadAgentPrefs(store).transcriptView, "focus");
    assert.equal(loadAgentPrefs(store).branchPrefix, "claude");
    assert.equal(loadAgentPrefs(store).autoOpenFiles, true);
  } finally {
    store.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
