// Ce qui part vers un écran : les miettes de texte groupées, l'ordre gardé, un écran trop lent jamais noyé.
// Et l'écran lui-même : compressé, gardé quand son nom porte son contenu, revérifié sinon. Audit d'Archi, M9 et M11.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { get } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { brotliCompressSync, brotliDecompressSync } from "node:zlib";
import type { NormalizedEvent, ServerMessage } from "../../../packages/protocol/src/index.ts";
import { Envoi, GROUPE_MS, RETARD_OCTETS, TROP_OCTETS, type Prise } from "../src/envoi.ts";
import { buildServer } from "../src/server.ts";
import { SessionManager } from "../src/sessions.ts";
import { Store } from "../src/store.ts";

const pause = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
let seq = 0;
const ev = (type: string, sessionId = "a", payload: unknown = { text: "x" }) => ({ id: "e" + ++seq, seq, sessionId, provider: "claude", type, timestamp: 1, payload }) as unknown as NormalizedEvent;
function prise() {
  const recus: ServerMessage[] = [];
  const p = { readyState: 1, bufferedAmount: 0, send: (s: string) => void recus.push(JSON.parse(s)), ferme: 0, close: (c: number) => void (p.ferme = c) };
  return { p: p as Prise & { ferme: number }, recus };
}
const lots = (p: Prise) => Object.assign(new Envoi(p), { parLots: true });
const suite = (recus: ServerMessage[]): (number | string)[] => recus.flatMap((m): (number | string)[] => (m.type === "event" ? [m.event.seq] : m.type === "events" ? m.events.map((e) => e.seq) : [m.type]));

test("les miettes de texte partent groupées, par session, dans l'ordre", async () => {
  const { p, recus } = prise();
  const e = lots(p);
  const tous = [ev("assistant_text_delta"), ev("assistant_text_delta"), ev("thinking_delta", "b"), ev("assistant_text_delta")];
  for (const x of tous) e.evenement(x);
  assert.equal(recus.length, 0);
  await pause(GROUPE_MS * 3);
  assert.deepEqual(recus.map((m) => m.type), ["events", "event", "event"]);
  assert.deepEqual(suite(recus), tous.map((x) => x.seq));
});

test("tout autre message part tout de suite, après les miettes reçues avant lui", () => {
  const { p, recus } = prise();
  const e = lots(p);
  const [a, b, fin] = [ev("assistant_text_delta"), ev("assistant_text_delta"), ev("turn_complete")];
  e.evenement(a);
  e.evenement(b);
  e.evenement(fin);
  e.message({ type: "error", message: "x" });
  assert.deepEqual(suite(recus), [a.seq, b.seq, fin.seq, "error"]);
  assert.equal(recus[1]!.type, "event", "un événement qui compte n'est jamais dans un lot : l'écran agit dessus");
});

test("un écran en retard reçoit les miettes plus tard, en un seul lot ; un écran noyé est fermé", async () => {
  const { p, recus } = prise();
  const e = lots(p);
  p.bufferedAmount = RETARD_OCTETS + 1;
  e.evenement(ev("assistant_text_delta"));
  await pause(GROUPE_MS * 2);
  e.evenement(ev("assistant_text_delta"));
  assert.equal(recus.length, 0);
  p.bufferedAmount = 0;
  await pause(GROUPE_MS * 8);
  assert.deepEqual(recus.map((m) => m.type), ["events"]);
  p.bufferedAmount = TROP_OCTETS + 1;
  e.evenement(ev("turn_complete"));
  assert.equal(p.ferme, 1013);
  assert.equal(recus.length, 1);
});

test("un écran qui n'a pas demandé de lots reçoit chaque miette seule, tout de suite", () => {
  const { p, recus } = prise();
  const e = new Envoi(p);
  e.evenement(ev("assistant_text_delta"));
  e.evenement(ev("assistant_text_delta"));
  assert.deepEqual(recus.map((m) => m.type), ["event", "event"]);
});

test("un écran parti ne garde ni minuteur ni miettes", async () => {
  const { p, recus } = prise();
  const e = lots(p);
  e.evenement(ev("assistant_text_delta"));
  e.fin();
  await pause(GROUPE_MS * 3);
  assert.equal(recus.length, 0);
});

test("l'écran part compressé ; ses morceaux se gardent, sa page se revérifie, sa politique reste", async () => {
  const dir = mkdtempSync(join(tmpdir(), "hud-envoi-"));
  const web = join(dir, "web");
  mkdirSync(join(web, "assets"), { recursive: true });
  const page = "<!doctype html><title>HUD</title>" + " ".repeat(2000);
  const script = "console.log(1);".repeat(200);
  for (const [f, t] of [["index.html", page], ["assets/index-abc.js", script]] as const) {
    writeFileSync(join(web, f), t);
    writeFileSync(join(web, f + ".br"), brotliCompressSync(t));
  }
  writeFileSync(join(web, "sw.js"), "1");
  const store = new Store(":memory:");
  const mgr = new SessionManager(store, { roots: [dir], command: () => ({ ok: false, reason: "aucun" }) });
  const app = await buildServer({ config: { dataDir: dir, host: "127.0.0.1", port: 0, token: "jeton-d-essai-0123456789abcdef", roots: [dir], webDir: web }, manager: mgr, providers: () => [] });
  await app.listen({ host: "127.0.0.1", port: 0 });
  const port = (app.server.address() as { port: number }).port;
  const lire = (path: string, br = true) =>
    new Promise<{ h: Record<string, unknown>; corps: Buffer }>((ok, ko) =>
      get({ host: "127.0.0.1", port, path, agent: false, headers: br ? { "accept-encoding": "br" } : {} }, (r) => {
        const m: Buffer[] = [];
        r.on("data", (d) => m.push(d)).on("end", () => ok({ h: r.headers, corps: Buffer.concat(m) }));
      }).on("error", ko),
    );
  try {
    const js = await lire("/assets/index-abc.js");
    assert.equal(js.h["content-encoding"], "br");
    assert.match(String(js.h["content-type"]), /javascript/);
    assert.match(String(js.h["cache-control"]), /immutable/);
    assert.equal(brotliDecompressSync(js.corps).toString(), script);
    for (const adresse of ["/", "/une/adresse/de/l-ecran"]) {
      const r = await lire(adresse);
      assert.equal(r.h["content-encoding"], "br", adresse);
      assert.match(String(r.h["content-type"]), /text\/html/);
      assert.equal(r.h["cache-control"], "no-cache");
      assert.ok(r.h["content-security-policy"], "la page compressée garde sa politique de contenu");
      assert.equal(brotliDecompressSync(r.corps).toString(), page);
    }
    const nu = await lire("/", false);
    assert.equal(nu.h["content-encoding"], undefined);
    assert.equal(nu.corps.toString(), page);
    assert.equal((await lire("/sw.js")).h["cache-control"], "no-cache");
  } finally {
    await app.close();
    await mgr.shutdown();
    store.close();
    rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
});
