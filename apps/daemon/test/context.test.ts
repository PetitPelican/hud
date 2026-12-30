// Analyse détaillée de la fenêtre de contexte (Claude `/context`, synthèse Antigravity) et compaction `/compact`.
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { parseClaudeContext, parseTokenCount, summaryContext } from "../src/context.ts";
import { fromUpdate } from "../src/normalize.ts";
import { buildServer } from "../src/server.ts";
import { SessionManager } from "../src/sessions.ts";
import { Store } from "../src/store.ts";

const FAKE = join(import.meta.dirname, "fake-agent.mjs");
const dir = mkdtempSync(join(tmpdir(), "cockpit-ctx-"));
after(() => rmSync(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }));
const faux = () => ({ ok: true as const, cmd: { command: process.execPath, args: [FAKE], env: { ...process.env } } });

test("parseTokenCount relit les formats Claude (k, M, ~, virgule) et rejette l'invalide", () => {
  assert.equal(parseTokenCount("36.1k"), 36100);
  assert.equal(parseTokenCount("350k"), 350000);
  assert.equal(parseTokenCount("1.2M"), 1_200_000);
  assert.equal(parseTokenCount("~220"), 220);
  assert.equal(parseTokenCount("104,5 k"), 104500);
  assert.equal(parseTokenCount("982"), 982);
  assert.equal(parseTokenCount("—"), null);
  assert.equal(parseTokenCount("-5"), null);
});

const SAMPLE = `## Context Usage

**Model:** claude-opus-5-5  
**Tokens:** 36.1k / 350k (10%)

### Estimated usage by category

| Category | Tokens | Percentage |
|----------|--------|------------|
| System prompt | 10.6k | 3.0% |
| System tools | 4.9k | 1.4% |
| MCP tools | 1.6k | 0.5% |
| MCP server instructions | 4.8k | 1.4% |
| MCP tools (deferred) | 200k | 57.1% |
| System tools (deferred) | 34.7k | 9.9% |
| Memory files | 5k | 1.4% |
| Skills | 7.4k | 2.1% |
| Messages | 1.8k | 0.5% |
| Free space | 280.9k | 80.3% |
| Autocompact buffer | 33k | 9.4% |

### MCP Tools

| Tool | Server | Tokens |
|------|--------|--------|
| mcp__aws__list | aws | 67 |
| mcp__figma__get | figma | 1.9k |

### Memory Files

| Type | Path | Tokens |
|------|------|--------|
| User | C:\\Users\\alice\\.claude\\CLAUDE.md | 982 |
| Project | c:\\projet\\CLAUDE.md | 1.8k |

### Skills

| Skill | Source | Tokens |
|-------|--------|--------|
| harnais:parcours | Plugin (harnais) | ~210 |
| pdf | claude.ai sync | ~150 |
`;

test("parseClaudeContext extrait catégories en français, ordre Messages en tête, groupes triés et tampon", () => {
  const r = parseClaudeContext(SAMPLE, { now: 1234 });
  assert.ok(r);
  assert.equal(r.provider, "claude");
  assert.equal(r.detailed, true);
  assert.equal(r.model, "claude-opus-5-5");
  assert.equal(r.used, 36100);
  assert.equal(r.size, 350000);
  assert.equal(r.percent, 10);
  assert.equal(r.tokensBeforeCompact, 280900);
  assert.equal(r.categories[0]?.id, "messages");
  assert.equal(r.categories[0]?.label, "Messages");
  const deferred = r.categories.find((c) => c.id === "mcp_tools_deferred");
  assert.equal(deferred?.role, "deferred");
  assert.equal(deferred?.percent, null);
  assert.equal(deferred?.tokens, 200000);
  const mcp = r.groups.find((g) => g.id === "mcp_tools");
  assert.equal(mcp?.count, 2);
  assert.equal(mcp?.items[0]?.name, "mcp__figma__get"); // trié décroissant par tokens
  assert.equal(mcp?.items[0]?.tokens, 1900);
  const mem = r.groups.find((g) => g.id === "memory_files");
  assert.equal(mem?.items[0]?.name, "c:\\projet\\CLAUDE.md");
  assert.equal(mem?.items[0]?.detail, "Project");
  assert.equal(parseClaudeContext("rien ici"), null);
});

test("parseClaudeContext : un rapport reçu deux fois ne double ni les catégories ni les détails", () => {
  const seul = parseClaudeContext(SAMPLE, { now: 1 });
  // Mesuré le 20/12 sur le service : la capture de `/context` portait le rapport deux fois.
  for (const double of [SAMPLE + "\n" + SAMPLE, SAMPLE + SAMPLE]) {
    const r = parseClaudeContext(double, { now: 1 });
    assert.deepEqual(r, seul);
  }
});

test("summaryContext et compaction_update : repli Antigravity + avis discret de compaction", () => {
  const s = summaryContext({ provider: "antigravity", model: "gemini-4-neon", used: 50000, size: 200000, canCompact: true, note: "synthèse", now: 42 });
  assert.equal(s.detailed, false);
  assert.equal(s.percent, 25);
  assert.equal(s.tokensBeforeCompact, 150000);
  assert.equal(s.categories.length, 2);
  assert.equal(s.canCompact, true);

  assert.deepEqual(fromUpdate({ sessionUpdate: "compaction_update", status: "in_progress" }), []);
  const done = fromUpdate({ sessionUpdate: "compaction_update", status: "completed", summary: "Résumé court" });
  assert.equal(done.length, 1);
  assert.equal(done[0]?.type, "history");
  assert.match((done[0]?.payload as { text: string }).text, /^<compaction>Contexte de la session compacté\./);
});

test("API /context et /compact : sonde silencieuse sans fuite au fil, synthèse Antigravity et compaction", async () => {
  const store = new Store(":memory:");
  const mgr = new SessionManager(store, { roots: [dir], command: faux });
  const token = "jeton-ctx-0123456789abcdef";
  const app = await buildServer({
    config: { dataDir: dir, host: "127.0.0.1", port: 0, token, roots: [dir], webDir: null },
    manager: mgr,
    providers: () => [
      { id: "claude", name: "Claude", available: true },
      { id: "antigravity", name: "Antigravity", available: true },
    ],
  });
  await app.listen({ host: "127.0.0.1", port: 0 });
  const base = `http://127.0.0.1:${(app.server.address() as { port: number }).port}`;
  const auth = { authorization: "Bearer " + token, "content-type": "application/json" };
  try {
    const claude = await mgr.create({ provider: "claude", cwd: dir, title: "Essai Claude" });
    const seqBefore = store.getSession(claude.id)!.lastSeq;
    const ctxRes = (await (await fetch(`${base}/api/sessions/${claude.id}/context`, { headers: auth })).json()) as any;
    assert.equal(ctxRes.detailed, true);
    assert.equal(ctxRes.model, "claude-opus-5-5");
    assert.equal(ctxRes.used, 42500);
    assert.equal(ctxRes.tokensBeforeCompact, 274500);
    // Crucial : la sonde `/context` silencieuse n'a injecté AUCUN message dans le fil !
    assert.equal(store.getSession(claude.id)!.lastSeq, seqBefore);

    // Compaction `/compact` : envoie bien la compaction et met à jour la jauge.
    const finDuTour = () => new Promise<void>((resolve) => {
      const onEv = (ev: any) => {
        if (ev.sessionId === claude.id && ev.type === "turn_complete") {
          mgr.off("event", onEv);
          resolve();
        }
      };
      mgr.on("event", onEv);
    });
    const turnDone = finDuTour();
    const compRes = await fetch(`${base}/api/sessions/${claude.id}/compact`, { method: "POST", headers: auth, body: "{}" });
    assert.equal(compRes.status, 200);
    await turnDone;
    const evs = store.eventsSince(claude.id, seqBefore, "claude");
    const compactions = () => store.eventsSince(claude.id, seqBefore, "claude").filter((e) => e.type === "history" && String((e.payload as any).text).includes("<compaction>"));
    assert.equal(compactions().length, 1, "la fin annoncée deux fois ne s'écrit qu'une fois");
    assert.match(String((compactions()[0]!.payload as any).text), /Conversation compactée\./);
    const seconde = finDuTour();
    await mgr.prompt(claude.id, "/compact");
    await seconde;
    assert.equal(compactions().length, 2, "une autre compaction se dit aussi");
    assert.ok(evs.some((e) => e.type === "context_usage" && (e.payload as any).used === 18000));

    // Antigravity : synthèse propre sans lancer `/context`.
    const agy = await mgr.create({ provider: "antigravity", cwd: dir, title: "Essai AGY" });
    store.appendEvent(agy.id, "antigravity", "context_usage", { used: 30000, size: 100000 });
    const agyCtx = (await (await fetch(`${base}/api/sessions/${agy.id}/context`, { headers: auth })).json()) as any;
    assert.equal(agyCtx.detailed, false);
    assert.equal(agyCtx.percent, 30);
    assert.equal(agyCtx.canCompact, true);
    assert.match(agyCtx.note, /^Antigravity donne le volume total/);
  } finally {
    await mgr.shutdown();
    await app.close();
    store.close();
  }
});

test("la fenêtre du réglage tient quand Claude dit ensuite la taille du modèle entier", async () => {
  const store = new Store(":memory:");
  const mgr = new SessionManager(store, { roots: [dir], command: faux });
  const tour = async (id: string, texte: string) => {
    const fini = new Promise<void>((ok) => {
      const vu = (e: any) => {
        if (e.sessionId !== id || e.type !== "turn_complete") return;
        mgr.off("event", vu);
        ok();
      };
      mgr.on("event", vu);
    });
    await mgr.prompt(id, texte);
    await fini;
    return store.lastEvent(id, "context_usage", "claude")?.payload;
  };
  try {
    const s = await mgr.create({ provider: "claude", cwd: dir, title: "Fenêtre" });
    assert.deepEqual(await tour(s.id, "contexte 100000"), { used: 100000, size: 350000 });
    assert.deepEqual(await tour(s.id, "modèle entier 200000"), { used: 200000, size: 1000000, limit: 350000 });

    // Une jauge d'avant, sans la fenêtre : l'analyse la corrige, une seule fois.
    const vieux = await mgr.create({ provider: "claude", cwd: dir, title: "Avant" });
    assert.deepEqual(await tour(vieux.id, "modèle entier 60000"), { used: 60000, size: 1000000 });
    await mgr.analyzeContext(vieux.id, true);
    assert.deepEqual(store.lastEvent(vieux.id, "context_usage", "claude")?.payload, { used: 60000, size: 1000000, limit: 350000 });
    const seq = store.getSession(vieux.id)!.lastSeq;
    await mgr.analyzeContext(vieux.id, true);
    assert.equal(store.getSession(vieux.id)!.lastSeq, seq);
    assert.deepEqual(await tour(vieux.id, "modèle entier 70000"), { used: 70000, size: 1000000, limit: 350000 });

    // Antigravity dit sa taille telle quelle.
    const agy = await mgr.create({ provider: "antigravity", cwd: dir, title: "Autre" });
    await tour(agy.id, "contexte 100");
    assert.deepEqual(await tour(agy.id, "modèle entier 200"), { used: 200, size: 1000000 });
  } finally {
    await mgr.shutdown();
    store.close();
  }
});
