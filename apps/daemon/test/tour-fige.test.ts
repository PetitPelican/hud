// Audit du CTO, 22/12 : un adaptateur figé laissait sa session « au travail » pour toujours, et sa file bloquée.
// HUD guette le silence de l'agent pendant un tour : passé le délai, il interrompt ; sans effet, il ferme la liaison.
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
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
