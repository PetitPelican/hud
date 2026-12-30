// Modifier un message en file d'attente, images comprises (l'humain, 28/12 : « chaque question/message éditable
// un à un, avec ses images »).
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { imagePath } from "../src/attachments.ts";
import { SessionManager } from "../src/sessions.ts";
import { Store } from "../src/store.ts";

const FAKE = join(import.meta.dirname, "fake-agent.mjs");
const dir = mkdtempSync(join(tmpdir(), "cockpit-file-images-"));
const images = join(dir, "images");
after(() => rmSync(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }));
const faux = () => ({ ok: true as const, cmd: { command: process.execPath, args: [FAKE], env: { ...process.env } } });
const png = (n: number) => ({ mimeType: "image/png", data: Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from(`image-${n}`)]).toString("base64"), name: `n${n}.png` });

test("file d'attente : retirer une image, en ajouter une, garder l'ordre ; l'image retirée quitte le disque", async () => {
  const store = new Store(":memory:");
  const mgr = new SessionManager(store, { roots: [dir], command: faux, attachmentsDir: images });
  try {
    const s = await mgr.create({ provider: "claude", cwd: dir, title: "Images" });
    mgr.pauseQueue(s.id, true);
    await mgr.prompt(s.id, "regarde ces deux captures", [png(1), png(2)]);
    const [item] = store.queueState(s.id).items;
    const [a1, a2] = item!.attachments as { id: string }[];
    assert.ok(a1 && a2);

    // On garde la 2e, on retire la 1re, on en ajoute une 3e : ordre [2, 3].
    mgr.editQueued(s.id, item!.queueId, "regarde plutôt celle-ci", [a2.id], [png(3)]);
    const [apres] = store.queueState(s.id).items;
    const ids = (apres!.attachments as { id: string; name?: string }[]).map((a) => a.id);
    assert.equal(apres!.text, "regarde plutôt celle-ci");
    assert.equal(ids.length, 2);
    assert.equal(ids[0], a2.id);
    assert.equal((apres!.attachments as { name?: string }[])[1]!.name, "n3.png");
    assert.equal(imagePath(images, s.id, a1.id), null, "l'image retirée n'est plus sur le disque");
    assert.ok(imagePath(images, s.id, ids[1]!), "l'image ajoutée est gardée");

    // Sans `keep`, les images restent (l'ancien écran ne modifiait que le texte).
    mgr.editQueued(s.id, item!.queueId, "texte seul");
    assert.equal(store.queueState(s.id).items[0]!.attachments!.length, 2);

    // Le message part avec ses images modifiées.
    const parti = new Promise<any>((resolve) => {
      const on = (ev: any) => {
        if (ev.sessionId === s.id && ev.type === "user_message") (mgr.off("event", on), resolve(ev));
      };
      mgr.on("event", on);
    });
    mgr.pauseQueue(s.id, false);
    const ev = await parti;
    assert.deepEqual(
      ev.payload.attachments.map((a: { id: string }) => a.id),
      ids,
    );
  } finally {
    await mgr.shutdown();
    store.close();
  }
});

test("file d'attente : une image d'un autre message n'est jamais adoptée ; plus de 6 refusé ; vide refusé ; une image illisible n'abîme rien", async () => {
  const store = new Store(":memory:");
  const mgr = new SessionManager(store, { roots: [dir], command: faux, attachmentsDir: images });
  try {
    const s = await mgr.create({ provider: "claude", cwd: dir, title: "Gardes" });
    mgr.pauseQueue(s.id, true);
    await mgr.prompt(s.id, "un", [png(1)]);
    await mgr.prompt(s.id, "deux", [png(2)]);
    const [q1, q2] = store.queueState(s.id).items;
    const etrangere = (q2!.attachments as { id: string }[])[0]!.id;
    const sienne = (q1!.attachments as { id: string }[])[0]!.id;

    mgr.editQueued(s.id, q1!.queueId, "un", [etrangere, sienne]);
    assert.deepEqual((store.queueState(s.id).items[0]!.attachments as { id: string }[]).map((a) => a.id), [sienne]);
    assert.ok(imagePath(images, s.id, etrangere), "l'image de l'autre message est intacte");

    assert.throws(() => mgr.editQueued(s.id, q1!.queueId, "un", [sienne], [png(3), png(4), png(5), png(6), png(7), png(8)]), /6 images au plus/);
    assert.throws(() => mgr.editQueued(s.id, q1!.queueId, "  ", []), /message vide/);

    const avant = store.queueState(s.id).items[0]!;
    assert.throws(() => mgr.editQueued(s.id, q1!.queueId, "un", [], [png(9), { mimeType: "image/png", data: Buffer.from("pas une image").toString("base64") }]), /pas une image reconnue/);
    const apres = store.queueState(s.id).items[0]!;
    assert.deepEqual(apres, avant, "un échec ne change rien au message");
    assert.ok(existsSync(imagePath(images, s.id, sienne)!), "l'image gardée est toujours là");
  } finally {
    await mgr.shutdown();
    store.close();
  }
});
