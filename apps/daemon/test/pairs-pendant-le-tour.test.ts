// Un message d'agent à une session qui travaille : glissé dans son tour quand son agent le permet, au lieu
// d'attendre la fin du tour (l'humain, 28/12 : « il faut que les agents puissent communiquer entre eux sans que
// j'intervienne »). Sinon, le chemin d'avant : la file.
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { wrapFor } from "../src/relay.ts";
import { SessionManager } from "../src/sessions.ts";
import { Store } from "../src/store.ts";
import type { NormalizedEvent } from "../../../packages/protocol/src/index.ts";

const FAKE = join(import.meta.dirname, "fake-agent.mjs");
const dir = mkdtempSync(join(tmpdir(), "cockpit-pairs-"));
const ouverts: { mgr: SessionManager; store: Store }[] = [];

function service(steer: boolean) {
  const store = new Store(":memory:");
  const env = { ...process.env, ...(steer ? { FAKE_STEER: "1" } : {}) };
  const mgr = new SessionManager(store, { roots: [dir], command: () => ({ ok: true, cmd: { command: process.execPath, args: [FAKE], env } }) });
  const events: NormalizedEvent[] = [];
  mgr.on("event", (e: NormalizedEvent) => events.push(e));
  ouverts.push({ mgr, store });
  return { mgr, events };
}

after(async () => {
  for (const { mgr, store } of ouverts) {
    for (const s of mgr.list()) {
      const conn = (mgr as any).live.get(s.id)?.conn;
      await mgr.remove(s.id);
      if (conn) await conn.done;
    }
    store.close();
  }
  rmSync(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
});

const until = async (cond: () => boolean, ms = 8000) => {
  const end = Date.now() + ms;
  while (!cond()) {
    if (Date.now() > end) throw new Error("trop long");
    await new Promise((r) => setTimeout(r, 15));
  }
};

/** Deux agents : « Designer » écrit à « HUD », qui est lancé dans un long tour. */
async function deux(mgr: SessionManager, events: NormalizedEvent[]) {
  const envoyeuse = await mgr.create({ provider: "claude", cwd: dir, title: "Designer" });
  mgr.rename(envoyeuse.id, "Designer");
  const dest = await mgr.create({ provider: "claude", cwd: dir, title: "HUD" });
  mgr.rename(dest.id, "HUD");
  await mgr.prompt(dest.id, "lent");
  await until(() => events.some((e) => e.sessionId === dest.id && e.type === "assistant_text_delta"));
  return { de: envoyeuse.id, a: dest.id };
}
const de = (events: NormalizedEvent[], id: string, type: string) => events.filter((e) => e.sessionId === id && e.type === type);
const texte = (events: NormalizedEvent[], id: string) =>
  de(events, id, "assistant_text_delta")
    .map((e) => (e.payload as { text?: string }).text ?? "")
    .join("");

test("l'agent le permet : le message entre dans le tour en cours, sans file ni nouveau tour", async () => {
  const { mgr, events } = service(true);
  const { de: envoyeuse, a } = await deux(mgr, events);
  const r = await mgr.tell(envoyeuse, a, "la forme est prête");
  assert.equal(r.queued, false);
  await until(() => texte(events, a).includes("glissé en cours"));
  assert.ok(texte(events, a).includes(wrapFor({ id: envoyeuse, title: "Designer", kind: "message" }, "la forme est prête")), "balisé, à son nom");
  // Le fil le montre à son nom, au moment où il est entré ; rien n'attend en file, le tour continue.
  const dits = de(events, a, "user_message").map((e) => e.payload as { text: string; from?: { id: string } });
  assert.ok(dits.some((p) => p.text === "la forme est prête" && p.from?.id === envoyeuse));
  assert.equal(de(events, a, "message_queued").length, 0);
  assert.equal(de(events, a, "turn_complete").length, 0);
  assert.equal(mgr.get(a)?.status, "running");
});

test("l'agent ne l'annonce pas : le message attend la fin du tour, comme avant", async () => {
  const { mgr, events } = service(false);
  const { de: envoyeuse, a } = await deux(mgr, events);
  const r = await mgr.tell(envoyeuse, a, "à lire après");
  assert.equal(r.queued, true);
  assert.equal(de(events, a, "message_queued").length, 1);
  assert.ok(!texte(events, a).includes("glissé en cours"));
});

test("une information se glisse aussi dans le tour en cours : elle n'attend pas qu'on relance l'agent", async () => {
  const { mgr, events } = service(true);
  const { de: envoyeuse, a } = await deux(mgr, events);
  assert.equal((await mgr.tell(envoyeuse, a, "pour info", true)).queued, false);
  await until(() => texte(events, a).includes("glissé en cours"));
  assert.equal(de(events, a, "message_queued").length, 0);
  const dit = de(events, a, "user_message").map((e) => e.payload as { text: string; info?: boolean }).find((p) => p.text === "pour info");
  assert.equal(dit?.info, true, "le fil la montre comme une information");
});

test("une file en pause : rien ne se glisse, information comprise", async () => {
  const { mgr, events } = service(true);
  const { de: envoyeuse, a } = await deux(mgr, events);
  mgr.pauseQueue(a, true);
  const info = await mgr.tell(envoyeuse, a, "pour info", true);
  assert.equal(info.queued, true);
  const enPause = await mgr.tell(envoyeuse, a, "pendant la pause");
  assert.equal(enPause.queued, true);
  assert.equal(de(events, a, "message_queued").length, 2);
  assert.ok(!texte(events, a).includes("glissé en cours"));
});

test("la destinataire au repos : le message lance son tour, comme avant", async () => {
  const { mgr, events } = service(true);
  const envoyeuse = await mgr.create({ provider: "claude", cwd: dir, title: "Designer" });
  const dest = await mgr.create({ provider: "claude", cwd: dir, title: "HUD" });
  const r = await mgr.tell(envoyeuse.id, dest.id, "bonjour");
  assert.equal(r.queued, false);
  await until(() => de(events, dest.id, "turn_complete").length === 1);
  assert.ok(texte(events, dest.id).includes("reçu"));
  assert.ok(!texte(events, dest.id).includes("glissé en cours"));
});
