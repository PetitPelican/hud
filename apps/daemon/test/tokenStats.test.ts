import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { Store } from "../src/store.ts";
import { computeTokenStats } from "../src/tokenStats.ts";
import { buildServer } from "../src/server.ts";
import { SessionManager } from "../src/sessions.ts";

const dir = mkdtempSync(join(tmpdir(), "hud-token-stats-"));
after(() => rmSync(dir, { recursive: true, force: true }));

test("computeTokenStats agrège Antigravity (SQLite) et Claude (JSONL dédoublonné, symlink, tours réels) sans double-comptage", () => {
  const store = new Store(":memory:");
  try {
    const now = Date.now();
    const agy = store.createSession({ id: "s-agy", provider: "antigravity", title: "PO", cwd: "/tmp/po" });
    const claude = store.createSession({ id: "s-cl", provider: "claude", title: "CTO", cwd: "/tmp/cto" });

    // 1. Tour Antigravity récent (thoughtTokens est inclus dans outputTokens, ne doit pas être recompté)
    store.appendEvent(agy.id, "antigravity", "turn_complete", {
      stopReason: "end_turn",
      usage: { inputTokens: 1000, outputTokens: 500, cachedReadTokens: 8000, cachedWriteTokens: 0, thoughtTokens: 200, totalTokens: 9500 },
    });

    // 1b. Même si HUD a un turn_complete partiel pour une session Claude, le `.jsonl` complet prime sans trou de couverture.
    store.appendEvent(claude.id, "claude", "turn_complete", {
      stopReason: "end_turn",
      usage: { inputTokens: 10, outputTokens: 20, cachedReadTokens: 100, cachedWriteTokens: 0, totalTokens: 130 },
    });

    // 2. Journal Claude Code + un lien symbolique vers le même dossier (simule ~/.claude-pro/projects -> ~/.claude/projects)
    const projRoot = join(dir, "projects");
    const symlinkRoot = join(dir, "projects-pro-link");
    const slug = "/tmp/cto".replace(/[/.]/g, "-");
    const projDir = join(projRoot, slug);
    mkdirSync(projDir, { recursive: true });
    symlinkSync(projRoot, symlinkRoot, "junction"); // une jonction : Windows la crée sans droit particulier

    const lines = [
      // Un seul tour réel avec 2 appels modèle (msg_1/req_1 streaming + msg_2/req_2) et 1 turn_duration.
      JSON.stringify({
        type: "user",
        timestamp: new Date(now - 6 * 60 * 1000).toISOString(),
        message: { role: "user", content: "Vérifie les stats" },
      }),
      JSON.stringify({
        timestamp: new Date(now - 5 * 60 * 1000).toISOString(),
        requestId: "req_1",
        message: { id: "msg_1", usage: { input_tokens: 100, output_tokens: 50, cache_read_input_tokens: 2000, cache_creation_input_tokens: 500, output_tokens_details: { thinking_tokens: 30 } } },
      }),
      // Mise à jour finale du même (message.id, requestId) : remplace la ligne précédente.
      JSON.stringify({
        timestamp: new Date(now - 5 * 60 * 1000).toISOString(),
        requestId: "req_1",
        message: { id: "msg_1", usage: { input_tokens: 100, output_tokens: 250, cache_read_input_tokens: 2000, cache_creation_input_tokens: 500, output_tokens_details: { thinking_tokens: 120 } } },
      }),
      // Deuxième appel modèle dans le même tour (même message.id, autre requestId) : compté à part, mais toujours 1 tour !
      JSON.stringify({
        timestamp: new Date(now - 4 * 60 * 1000).toISOString(),
        requestId: "req_2",
        message: { id: "msg_1", usage: { input_tokens: 50, output_tokens: 100, cache_read_input_tokens: 1000, cache_creation_input_tokens: 0 } },
      }),
      JSON.stringify({
        type: "system",
        subtype: "turn_duration",
        timestamp: new Date(now - 4 * 60 * 1000).toISOString(),
      }),
      // Ancien tour (il y a 3 jours) : hors 1h et 24h, inclus dans 7d.
      JSON.stringify({
        timestamp: new Date(now - 3 * 24 * 60 * 60 * 1000).toISOString(),
        requestId: "req_old",
        message: { id: "msg_old", usage: { input_tokens: 1000, output_tokens: 500, cache_read_input_tokens: 10000, cache_creation_input_tokens: 0 } },
      }),
      JSON.stringify({
        type: "system",
        subtype: "turn_duration",
        timestamp: new Date(now - 3 * 24 * 60 * 60 * 1000).toISOString(),
      }),
    ];
    writeFileSync(join(projDir, "conv-1.jsonl"), lines.join("\n") + "\n");

    // Passer les deux racines (vraie + symlink) ne doit PAS doubler les chiffres Claude !
    const r1h = computeTokenStats(store, { period: "1h", provider: "all", claudeProjectRoots: [projRoot, symlinkRoot], now });
    assert.equal(r1h.agents.length, 2);
    assert.equal(r1h.byProvider.antigravity.freshTokens, 1500); // 1000 + 500 (pas de double-comptage thoughtTokens)
    assert.equal(r1h.byProvider.antigravity.totalTokens, 9500);
    assert.equal(r1h.byProvider.claude.freshTokens, 1000); // (100+250+500) + (50+100) — pas de double-comptage thinking ni symlink
    assert.equal(r1h.byProvider.claude.cachedReadTokens, 3000); // 2000 + 1000
    assert.equal(r1h.byProvider.claude.totalTokens, 4000);
    assert.equal(r1h.byProvider.claude.turns, 1); // 1 tour réel (turn_duration), pas 2 appels modèle
    assert.equal(r1h.totals.freshTokens, 2500);
    assert.equal(r1h.totals.totalTokens, 13500);

    const r7dClaude = computeTokenStats(store, { period: "7d", provider: "claude", claudeProjectRoots: [projRoot, symlinkRoot], now });
    assert.equal(r7dClaude.agents.length, 1);
    assert.equal(r7dClaude.agents[0]!.name, claude.title);
    assert.equal(r7dClaude.totals.freshTokens, 1000 + 1500);
    assert.equal(r7dClaude.totals.totalTokens, 4000 + 11500);
    assert.equal(r7dClaude.totals.turns, 2);

    const r1hAgy = computeTokenStats(store, { period: "1h", provider: "antigravity", claudeProjectRoots: [projRoot, symlinkRoot], now });
    assert.equal(r1hAgy.agents.length, 1);
    assert.equal(r1hAgy.agents[0]!.name, agy.title);
  } finally {
    store.close();
  }
});

test("un tour d'OpenCode compte pour OpenCode, jamais pour Antigravity", () => {
  const store = new Store(":memory:");
  try {
    const oc = store.createSession({ id: "s-oc", provider: "opencode", title: "QA", cwd: "/tmp/qa" });
    store.appendEvent(oc.id, "opencode", "turn_complete", { stopReason: "end_turn", usage: { inputTokens: 300, outputTokens: 200, totalTokens: 500 } });

    const tous = computeTokenStats(store, { period: "1h", provider: "all" });
    assert.equal(tous.byProvider.opencode.totalTokens, 500);
    assert.equal(tous.byProvider.antigravity.totalTokens, 0);
    assert.deepEqual(tous.agents.map((a) => a.provider), ["opencode"]);
    assert.equal(computeTokenStats(store, { period: "1h", provider: "opencode" }).totals.totalTokens, 500);
    assert.equal(computeTokenStats(store, { period: "1h", provider: "antigravity" }).totals.totalTokens, 0);
  } finally {
    store.close();
  }
});

test("/api/harnais/token-stats filtre aussi sur OpenCode, sans rendre tous les moteurs", async () => {
  const store = new Store(":memory:");
  const manager = new SessionManager(store, { roots: [dir], claudeProjectsDir: null });
  const token = "jeton-consommation-0123456789abcdef";
  const app = await buildServer({ config: { dataDir: dir, host: "127.0.0.1", port: 0, token, roots: [dir], webDir: null }, manager, providers: () => [] });
  try {
    const res = await app.inject({ url: "/api/harnais/token-stats?provider=opencode", headers: { authorization: "Bearer " + token } });
    assert.equal(res.json().provider, "opencode");
  } finally {
    await app.close();
    store.close();
  }
});
