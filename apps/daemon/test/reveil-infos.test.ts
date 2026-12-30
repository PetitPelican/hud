// Les informations entre agents : au repos, un agent les lit tout de suite, sans que l'humain le relance
// (l'humain, 28/12 : « tout de suite si il ne fait rien »), et deux agents ne se réveillent pas sans fin.
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, afterEach, beforeEach, test } from "node:test";
import { REBONDS_INFOS, SessionManager } from "../src/sessions.ts";
import { Store } from "../src/store.ts";

const FAKE = join(import.meta.dirname, "fake-agent.mjs");
const CALME = 500;
const dir = mkdtempSync(join(tmpdir(), "hud-reveil-"));
after(() => rmSync(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }));
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));
let store: Store;
let mgr: SessionManager;
const manager = () => new SessionManager(store, { roots: [dir], command: () => ({ ok: true, cmd: { command: process.execPath, args: [FAKE], env: { ...process.env } } }) });
beforeEach(() => {
  store = new Store(":memory:");
  mgr = manager();
});
afterEach(async () => {
  await mgr.shutdown();
  store.close();
});

const fil = (id: string, type: string) => store.eventsSince(id, 0, "claude").filter((e) => e.type === type);
const lus = (id: string) => fil(id, "user_message").map((e) => (e.payload as { text: string }).text);
const tours = (id: string) => fil(id, "turn_complete").length;
async function jusqua(vrai: () => boolean, quoi: string, ms = 8000): Promise<void> {
  for (const t0 = Date.now(); !vrai(); await pause(10)) if (Date.now() - t0 > ms) assert.fail("jamais vu : " + quoi);
}
async function agent(titre: string): Promise<string> {
  const s = await mgr.create({ provider: "claude", cwd: dir, title: titre });
  mgr.rename(s.id, titre);
  return s.id;
}

test("au repos, l'agent lit une information tout de suite, dans un tour à elle", async () => {
  const [a, b] = [await agent("Archi"), await agent("HUD")];
  assert.equal((await mgr.tell(a, b, "constat", true)).queued, false, "l'envoyeur sait qu'elle est partie");
  await jusqua(() => tours(b) === 1, "le tour de l'information");
  assert.deepEqual(lus(b), ["constat"]);
  assert.equal((fil(b, "user_message")[0]!.payload as { info?: boolean }).info, true, "le fil la montre comme une information");
  assert.equal(store.queueState(b).items.length, 0);
  await pause(CALME);
  assert.equal(tours(b), 1, "un seul tour");
});

test("arrivées pendant un tour où l'agent ne se laisse pas interrompre : lues dès sa fin, toutes en un tour", async () => {
  const [a, b] = [await agent("Archi"), await agent("HUD")];
  await mgr.prompt(b, "lent");
  await jusqua(() => mgr.get(b)!.status === "running", "le tour en cours");
  assert.equal((await mgr.tell(a, b, "constat un", true)).queued, true);
  await mgr.tell(a, b, "constat deux", true);
  await pause(CALME);
  assert.deepEqual(lus(b), ["lent"], "rien ne coupe le tour");
  mgr.cancel(b);
  await jusqua(() => tours(b) === 2, "le tour des informations");
  assert.deepEqual(lus(b), ["lent", "constat un", "constat deux"]);
  await pause(CALME);
  assert.equal(tours(b), 2);
});

/** Chacun répond à l'autre pendant le tour que l'information vient de lancer, jusqu'au dernier rebond permis. Rend [qui travaille, qui se repose]. */
async function rebondir(a: string, b: string): Promise<[string, string]> {
  let [de, vers] = [a, b];
  for (let i = 1; i <= REBONDS_INFOS; i++) {
    const avant = lus(vers).length;
    assert.equal((await mgr.tell(de, vers, `lent rebond ${i}`, true)).queued, false, `rebond ${i} : il réveille`);
    await jusqua(() => lus(vers).length === avant + 1 && mgr.get(vers)!.status === "running", `le tour du rebond ${i}`);
    if (mgr.get(de)!.status === "running") {
      mgr.cancel(de);
      await jusqua(() => mgr.get(de)!.status === "idle", "le tour précédent fini");
    }
    [de, vers] = [vers, de];
  }
  return [de, vers];
}

test("deux agents ne se réveillent pas sans fin : au bout de quelques rebonds, l'information attend un vrai message", async () => {
  const [de, vers] = await rebondir(await agent("Archi"), await agent("HUD"));
  const avant = tours(vers);
  assert.equal((await mgr.tell(de, vers, "bien reçu", true)).queued, true, "l'envoyeur sait qu'elle attend");
  assert.equal(store.queueState(vers).items[0]!.muet, true);
  await pause(CALME);
  assert.equal(tours(vers), avant, "personne n'est réveillé de plus");
  // Une vraie demande passe toujours, et emporte ce qui attendait.
  await mgr.tell(de, vers, "à toi");
  await jusqua(() => tours(vers) === avant + 1, "le tour demandé");
  assert.deepEqual(lus(vers).slice(-2), ["bien reçu", "à toi"]);
});

test("un vrai message remet le compte à zéro : l'agent qu'il fait travailler peut de nouveau en réveiller un autre", async () => {
  const [a, b] = [await agent("Archi"), await agent("HUD")];
  await mgr.tell(a, b, "constat", true);
  await jusqua(() => tours(b) === 1, "le réveil");
  await mgr.prompt(b, "lent travail");
  await jusqua(() => mgr.get(b)!.status === "running", "le tour de l'humain");
  for (let i = 1; i <= REBONDS_INFOS + 1; i++) {
    assert.equal((await mgr.tell(b, a, `point ${i}`, true)).queued, false);
    await jusqua(() => tours(a) === i, `le tour ${i}`);
  }
});

test("après un redémarrage du service, ce qui attendait est lu ; une information muette attend toujours", async () => {
  const [de, vers] = await rebondir(await agent("Archi"), await agent("HUD"));
  await mgr.tell(de, vers, "muette", true);
  assert.equal((await mgr.tell(vers, de, "constat", true)).queued, true, "il travaille : elle attend la fin de son tour");
  const avant = tours(vers);
  await mgr.shutdown();
  mgr = manager();
  mgr.resumeQueues();
  await jusqua(() => lus(de).at(-1) === "constat", "la lecture après le redémarrage");
  await pause(CALME);
  assert.equal(tours(vers), avant);
  assert.equal(store.queueState(vers).items[0]!.muet, true);
});

test("file en pause : rien ne part ; la reprise les fait lire", async () => {
  const [a, b] = [await agent("Archi"), await agent("HUD")];
  mgr.pauseQueue(b, true);
  await mgr.tell(a, b, "constat", true);
  await pause(CALME);
  assert.equal(tours(b), 0);
  mgr.pauseQueue(b, false);
  await jusqua(() => tours(b) === 1, "le tour après la reprise");
});

test("une session rangée n'est pas réveillée ; ressortie, elle lit ce qui l'attendait", async () => {
  const [a, b] = [await agent("Archi"), await agent("HUD")];
  mgr.pauseQueue(b, true);
  await mgr.tell(a, b, "constat", true);
  mgr.archive(b, true);
  mgr.pauseQueue(b, false);
  await pause(CALME);
  assert.equal(tours(b), 0);
  mgr.archive(b, false);
  await jusqua(() => tours(b) === 1, "le tour une fois ressortie");
});
