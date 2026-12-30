// L'historique gardé condensé : le même fil qu'en relisant le journal, d'où qu'on reprenne, et jamais périmé.
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { reduceAll, type Timeline } from "../../web/src/lib/timeline.ts";
import type { NormalizedEvent, ServerMessage } from "../../../packages/protocol/src/index.ts";
import { Envoi, TROP_OCTETS } from "../src/envoi.ts";
import { Store } from "../src/store.ts";
import { TAILLE } from "../src/tranches.ts";

const vu = (t: Timeline) => ({ ...t, items: t.items.map(({ key: _k, ...r }) => r) });
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

test("les tranches rangées rejouent le fil entier, reprises au milieu comprises, et suivent un effacement du journal", async () => {
  const dir = mkdtempSync(join(tmpdir(), "tranches-"));
  const base = join(dir, "s.db");
  const store = new Store(base);
  store.createSession({ id: "a", provider: "claude", title: "t", cwd: dir });
  const db = new DatabaseSync(base);
  const n = TAILLE * 2 + 300;
  const ins = db.prepare("INSERT INTO events (session_id, seq, ts, type, payload) VALUES ('a', ?, ?, ?, ?)");
  db.exec("BEGIN");
  for (let i = 1; i <= n; i++) {
    const t = `t${Math.floor(i / 7)}`;
    const [type, p] = i % 7 === 0 ? ["tool_use_start", { toolCallId: t, title: "x", kind: "execute", status: "pending", paths: [] }] : i % 7 < 4 ? ["tool_use_update", { toolCallId: t, output: "s" + i }] : ["assistant_text_delta", { text: `m${i} ` }];
    ins.run(i, i, type as string, JSON.stringify(p));
  }
  db.prepare("UPDATE sessions SET last_seq = ? WHERE id = 'a'").run(n);
  db.exec("COMMIT");
  const rangees = () => Number((db.prepare("SELECT COUNT(*) AS n FROM tranches").get() as { n: number }).n);
  const lus = (de: number): NormalizedEvent[] => store.historiqueDepuis("a", de, "claude").flatMap((l) => JSON.parse(l));
  try {
    const entier = vu(reduceAll(store.eventsSince("a", 0, "claude")));
    assert.deepEqual(vu(reduceAll(lus(0))), entier, "avant tout rangement");
    store.preparerIndex();
    for (let i = 0; i < 200 && rangees() < 2; i++) await pause(20);
    assert.equal(rangees(), 2);
    assert.deepEqual(vu(reduceAll(lus(0))), entier);
    for (const k of [1, 6, TAILLE - 1, TAILLE, TAILLE + 1, TAILLE * 2 + 5, n]) {
      const debut = reduceAll(store.eventsSince("a", 0, "claude").filter((e) => e.seq <= k));
      assert.deepEqual(vu(reduceAll(lus(k), debut)), entier, `repris après ${k}`);
    }
    db.exec("DELETE FROM events WHERE session_id = 'a' AND seq > 100");
    assert.equal(rangees(), 0);
    assert.equal(lus(0).at(-1)!.seq, 100);
  } finally {
    db.close();
    store.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("un long historique ne fait pas fermer la connexion ; un écran vraiment trop lent, si", () => {
  const recus: ServerMessage[] = [];
  const ws = { readyState: 1, bufferedAmount: 0, ferme: 0, send(s: string) { this.bufferedAmount += s.length; recus.push(JSON.parse(s)); }, close(c: number) { this.ferme = c; } };
  const e = new Envoi(ws);
  const lot = JSON.stringify([{ seq: 1, payload: "x".repeat(5_000_000) }]);
  for (let i = 0; i < 6; i++) e.rejeu("a", lot);
  e.message({ type: "replay_done", sessionId: "a", lastSeq: 1 });
  assert.equal(ws.ferme, 0);
  assert.deepEqual(recus.map((m) => m.type), [...Array(6).fill("events"), "replay_done"]);
  ws.bufferedAmount = 0; // tout est parti
  e.message({ type: "pong" });
  ws.bufferedAmount = TROP_OCTETS + 1;
  e.message({ type: "pong" });
  assert.equal(ws.ferme, 1013);
});
