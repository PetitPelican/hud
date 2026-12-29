// Audit du CTO, 22/12 : un adaptateur figé laissait sa session « au travail » pour toujours, et sa file bloquée.
// HUD guette le silence de l'agent pendant un tour : passé le délai, il interrompt ; sans effet, il ferme la liaison.
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, beforeEach, test } from "node:test";
import { SessionManager } from "../src/sessions.ts";
import { Store } from "../src/store.ts";
import type { NormalizedEvent } from "../../../packages/protocol/src/index.ts";

const FAKE = join(import.meta.dirname, "fake-agent.mjs");
let dir: string;
let store: Store;
let mgr: SessionManager | undefined;
let events: NormalizedEvent[];

function manager(o: { turnSilenceMs?: number; turnKillMs?: number; questionDeferMs?: number }): SessionManager {
  const m = new SessionManager(store, {
    roots: [dir],
    initTimeoutMs: 10000,
    ...o,
    command: () => ({ ok: true, cmd: { command: process.execPath, args: [FAKE], env: { ...process.env } } }),
  });
  m.on("event", (e: NormalizedEvent) => events.push(e));
  return m;
}
function until(pred: (e: NormalizedEvent) => boolean, ms = 8000): Promise<NormalizedEvent> {
  return new Promise((resolve, reject) => {
    const t0 = Date.now();
    const tick = () => {
      const f = events.find(pred);
      if (f) return resolve(f);
      if (Date.now() - t0 > ms) return reject(new Error("événement attendu jamais venu ; reçus : " + events.map((e) => e.type).join(", ")));
      setTimeout(tick, 10);
    };
    tick();
  });
}
const of = (type: string) => (e: NormalizedEvent) => e.type === type;
const silence = (e: NormalizedEvent) => e.type === "error" && /Aucun signe de l'agent/.test(String((e.payload as any).message));
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

before(() => {
  dir = mkdtempSync(join(tmpdir(), "cockpit-fige-"));
});
beforeEach(async () => {
  await mgr?.shutdown();
  mgr = undefined;
  try {
    store?.close();
  } catch {
    /* déjà fermée */
  }
  events = [];
  store = new Store(":memory:");
});
after(async () => {
  await mgr?.shutdown();
  try {
    store?.close();
  } catch {
    /* déjà fermée */
  }
  rmSync(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
});

test("un agent qui se tait trop longtemps est interrompu, et le dit au fil", async () => {
  mgr = manager({ turnSilenceMs: 300, turnKillMs: 5000 });
  const s = await mgr.create({ provider: "claude", cwd: dir });
  await mgr.prompt(s.id, "lent");
  const fin = (await until(of("turn_complete"))) as any;
  assert.equal(fin.payload.stopReason, "cancelled");
  const avis = await until(silence);
  assert.ok(avis.seq < fin.seq);
  assert.equal(mgr.get(s.id)!.status, "idle");
});

test("un agent figé, sourd même à l'interruption : la liaison est fermée et le message en file part", async () => {
  mgr = manager({ turnSilenceMs: 300, turnKillMs: 300 });
  const s = await mgr.create({ provider: "claude", cwd: dir });
  await mgr.prompt(s.id, "figé");
  await mgr.prompt(s.id, "après");
  await until(of("message_queued"));
  await until(silence);
  const parti = (await until((e) => e.type === "message_unqueued" && (e.payload as any).reason === "sent")) as any;
  await until((e) => e.type === "turn_complete" && e.seq > parti.seq);
  assert.equal(mgr.get(s.id)!.status, "idle");
});

test("une question ouverte attend l'humain : son silence ne compte pas", async () => {
  mgr = manager({ turnSilenceMs: 200, turnKillMs: 200, questionDeferMs: 0 });
  const s = await mgr.create({ provider: "claude", cwd: dir });
  await mgr.prompt(s.id, "question");
  const q = (await until(of("question_request"))) as any;
  await pause(800);
  assert.equal(events.filter(silence).length, 0);
  assert.equal(mgr.get(s.id)!.status, "waiting_question");
  mgr.resolveQuestion(s.id, q.payload.requestId, [{ selected: ["Vert"] }]);
  await until(of("turn_complete"));
  assert.equal(events.filter(silence).length, 0);
});

test("un agent qui parle ne se fait jamais couper, même au-delà du délai", async () => {
  mgr = manager({ turnSilenceMs: 300, turnKillMs: 300 });
  const s = await mgr.create({ provider: "claude", cwd: dir });
  await mgr.prompt(s.id, "flot");
  await pause(1200);
  assert.equal(events.filter(silence).length, 0);
  assert.equal(mgr.get(s.id)!.status, "running");
  mgr.cancel(s.id);
  await until(of("turn_complete"));
});

test("Antigravity : après annulation sur silence, HUD recycle le processus pour le tour suivant", async () => {
  let spawns = 0;
  mgr = new SessionManager(store, {
    roots: [dir],
    initTimeoutMs: 10000,
    turnSilenceMs: 300,
    turnKillMs: 5000,
    command: () => {
      spawns++;
      return { ok: true, cmd: { command: process.execPath, args: [FAKE], env: { ...process.env } } };
    },
  });
  mgr.on("event", (e: NormalizedEvent) => events.push(e));
  const s = await mgr.create({ provider: "antigravity", cwd: dir });
  assert.equal(spawns, 2);
  await mgr.prompt(s.id, "lent");
  const fin = (await until(of("turn_complete"))) as any;
  assert.equal(fin.payload.stopReason, "cancelled");
  await pause(100);
  // Le message suivant rouvre un processus neuf sur la même conversation et réussit.
  await mgr.prompt(s.id, "tu es là ?");
  const fin2 = (await until((e) => e.type === "turn_complete" && e.seq > fin.seq)) as any;
  assert.equal(fin2.payload.stopReason, "end_turn");
  assert.equal(spawns, 3);
});

test("Antigravity : sur « executor has not processed the previous input yet », HUD recycle et retente une fois", async () => {
  const wedged = join(dir, "wedged-agy.mjs");
  writeFileSync(
    wedged,
    `
import { createInterface } from "node:readline";
const rl = createInterface({ input: process.stdin });
const failFirst = process.env.FAIL_FIRST === "1";
const out = (m) => process.stdout.write(JSON.stringify({ jsonrpc: "2.0", ...m }) + "\\n");
rl.on("line", (line) => {
  const msg = JSON.parse(line);
  if (msg.method === "initialize") return out({ id: msg.id, result: { protocolVersion: 1, agentCapabilities: { loadSession: true } } });
  if (msg.method === "session/new") return out({ id: msg.id, result: { sessionId: "agy-conv-1" } });
  if (msg.method === "session/load") return out({ id: msg.id, result: { sessionId: msg.params.sessionId } });
  if (msg.method === "session/prompt") {
    if (failFirst) return out({ id: msg.id, error: { code: -32000, message: "Failed to send user message: executor has not processed the previous input yet" } });
    out({ method: "session/update", params: { sessionId: msg.params.sessionId, update: { sessionUpdate: "agent_message_chunk", content: { type: "text", text: "Je suis là !" } } } });
    return out({ id: msg.id, result: { stopReason: "end_turn" } });
  }
});
`,
  );
  let spawns = 0;
  mgr = new SessionManager(store, {
    roots: [dir],
    initTimeoutMs: 10000,
    command: () => {
      spawns++;
      return { ok: true, cmd: { command: process.execPath, args: [wedged], env: { ...process.env, FAIL_FIRST: spawns <= 2 ? "1" : "0" } } };
    },
  });
  mgr.on("event", (e: NormalizedEvent) => events.push(e));
  const s = await mgr.create({ provider: "antigravity", cwd: dir });
  assert.equal(spawns, 2);
  await mgr.prompt(s.id, "tu es là ?");
  const fin = (await until(of("turn_complete"))) as any;
  assert.equal(fin.payload.stopReason, "end_turn");
  assert.equal(spawns, 3);
  assert.equal(events.filter(of("error")).length, 0);
  const text = events
    .filter(of("assistant_text_delta"))
    .map((e: any) => e.payload.text)
    .join("");
  assert.equal(text, "Je suis là !");
});

test("commande longue en fond : le garde-fou passe au délai long au lieu de couper au délai court", async () => {
  const bgAgent = join(dir, "bg-agent.mjs");
  writeFileSync(
    bgAgent,
    `import readline from "node:readline";
const out = (o) => process.stdout.write(JSON.stringify(o) + "\\n");
readline.createInterface({ input: process.stdin }).on("line", (line) => {
  if (!line.trim()) return;
  const msg = JSON.parse(line);
  if (msg.method === "initialize") return out({ id: msg.id, result: { protocolVersion: 1, agentCapabilities: { loadSession: true } } });
  if (msg.method === "session/new") return out({ id: msg.id, result: { sessionId: "bg-1" } });
  if (msg.method === "session/prompt") {
    const sid = msg.params.sessionId;
    out({ method: "session/update", params: { sessionId: sid, update: { sessionUpdate: "tool_call", toolCallId: "bg-cmd", title: "essais-swift.sh", kind: "execute", status: "in_progress" } } });
    out({ method: "session/update", params: { sessionId: sid, update: { sessionUpdate: "agent_message_chunk", content: { type: "text", text: "Essais en cours." } } } });
    setTimeout(() => {
      out({ method: "session/update", params: { sessionId: sid, update: { sessionUpdate: "tool_call_update", toolCallId: "bg-cmd", status: "completed" } } });
      out({ id: msg.id, result: { stopReason: "end_turn" } });
    }, 550);
  }
});
`,
  );
  mgr = new SessionManager(store, {
    roots: [dir],
    initTimeoutMs: 10000,
    turnSilenceMs: 200,
    turnBgSilenceMs: 1500,
    turnKillMs: 300,
    command: () => ({ ok: true, cmd: { command: process.execPath, args: [bgAgent] } }),
  });
  mgr.on("event", (e: NormalizedEvent) => events.push(e));
  const s = await mgr.create({ provider: "antigravity", cwd: dir });
  await mgr.prompt(s.id, "lance les essais");
  const fin = (await until(of("turn_complete"))) as any;
  assert.equal(fin.payload.stopReason, "end_turn");
  assert.equal(events.filter(silence).length, 0);
});
