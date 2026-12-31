// Rouvrir une conversation ne doit jamais la remplacer en silence. Le 28/12, recharger deux longues conversations a
// dépassé 60 s : HUD en a ouvert deux neuves, et l'ancienne, encore en train d'être redite, s'est réécrite dans le fil.
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, test } from "node:test";
import { SessionManager } from "../src/sessions.ts";
import { Store } from "../src/store.ts";

const FAKE = join(import.meta.dirname, "fake-agent.mjs");
const pause = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
let dir: string;
let store: Store;
let mgr: SessionManager;

// Le délai de la reprise se règle à part : serré, il ne doit pas borner aussi le lancement de l'agent, que la charge
// du poste peut retarder de plus d'une seconde (l'essai échouait alors sans avoir rien repris).
const manager = (env: Record<string, string> = {}, repriseTimeoutMs?: number) =>
  new SessionManager(store, { roots: [dir], initTimeoutMs: 10_000, repriseTimeoutMs, command: () => ({ ok: true, cmd: { command: process.execPath, args: [FAKE], env: { ...process.env, ...env } } }) });
const fil = (id: string) => store.eventsSince(id, 0, "claude");
const textes = (id: string, type: string) => fil(id).filter((e) => e.type === type).map((e) => String((e.payload as { text?: string; message?: string }).text ?? (e.payload as { message?: string }).message));
async function jusqua(vrai: () => boolean, quoi: string, ms = 8000): Promise<void> {
  for (const t0 = Date.now(); !vrai(); await pause(10)) if (Date.now() - t0 > ms) assert.fail("jamais vu : " + quoi);
}
/** Une session au repos, dont le service a redémarré avec cet agent-là. */
async function endormie(env: Record<string, string>, repriseTimeoutMs?: number): Promise<{ id: string; conversation: string }> {
  const s = await mgr.create({ provider: "claude", cwd: dir });
  const conversation = store.getSession(s.id)!.providerSessionId!;
  await mgr.shutdown();
  mgr = manager(env, repriseTimeoutMs);
  return { id: s.id, conversation };
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "hud-reprise-"));
  store = new Store(":memory:");
  mgr = manager();
});
afterEach(async () => {
  await mgr.shutdown();
  store.close();
  rmSync(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
});

test("une reprise trop lente échoue et se dit : la conversation reste la même, et rien de l'ancienne ne se réécrit au fil", async () => {
  const { id, conversation } = await endormie({ FAKE_LOAD_ANY: "1", FAKE_LOAD_MS: "3000", FAKE_DEMARRAGE_MS: "1500" }, 1200);
  await mgr.prompt(id, "bonjour");
  await jusqua(() => textes(id, "error").length === 1, "l'échec dit au fil");
  await pause(500); // l'agent parle encore, le temps de s'éteindre
  assert.equal(store.getSession(id)!.providerSessionId, conversation);
  assert.deepEqual(textes(id, "assistant_text_delta"), []);
});

test("une reprise en erreur n'ouvre pas une conversation neuve", async () => {
  const { id, conversation } = await endormie({ FAKE_LOAD_ANY: "1", FAKE_LOAD_ERREUR: "1" });
  await mgr.prompt(id, "bonjour");
  await jusqua(() => textes(id, "error").length === 1, "l'échec dit au fil");
  assert.equal(store.getSession(id)!.providerSessionId, conversation);
});

test("une conversation qui n'existe plus chez le fournisseur : l'agent repart d'une neuve, et le fil le dit", async () => {
  const { id, conversation } = await endormie({});
  await mgr.prompt(id, "bonjour");
  await jusqua(() => fil(id).some((e) => e.type === "turn_complete"), "la fin du tour");
  assert.notEqual(store.getSession(id)!.providerSessionId, conversation);
  assert.match(textes(id, "error").join("\n"), /conversation neuve/);
});

test("un agent qui sait reprendre sans redire reprend ainsi, si longue que soit la conversation", async () => {
  const { id, conversation } = await endormie({ FAKE_LOAD_ANY: "1", FAKE_RESUME: "1", FAKE_LOAD_MS: "3000", FAKE_DEMARRAGE_MS: "1500" }, 1200);
  await mgr.prompt(id, "bonjour");
  await jusqua(() => fil(id).some((e) => e.type === "turn_complete"), "la fin du tour");
  assert.equal(store.getSession(id)!.providerSessionId, conversation);
  assert.deepEqual(textes(id, "error"), []);
  assert.ok(!textes(id, "assistant_text_delta").some((t) => t.includes("REJEU")));
});

// Le 31/12, deux agents en Opus se sont affichés en Haiku sans que personne n'y touche : le modèle de leurs anciens sous-agents.
for (const cas of ["fille passée", "fille passée, dite sous l'agent"])
  test(`${cas} : le modèle d'un sous-agent d'avant la reprise ne devient pas celui de l'agent`, async () => {
    const { id } = await endormie({ FAKE_LOAD_ANY: "1", FAKE_RESUME: "1", FAKE_CONFIG: "1" });
    await mgr.prompt(id, cas);
    await jusqua(() => fil(id).some((e) => e.type === "turn_complete"), "la fin du tour");
    const row = store.getSession(id)!;
    assert.equal(row.model, "petit");
    assert.ok(row.options.some((o) => o.id === "effort"), "ses autres réglages restent");
  });
