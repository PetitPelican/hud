// La saisie riche : les images jointes (vérifiées, gardées, servies), les fichiers
// qu'on cite par « @ », et le message écrit pendant un tour, qui attend son heure.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, beforeEach, test } from "node:test";
import { imagePath, loadImage, MAX_IMAGE, removeImage, removeImages, saveImage, sniffImage } from "../src/attachments.ts";
import { listFiles, pick, rank, walk } from "../src/filelist.ts";
import { SessionManager } from "../src/sessions.ts";
import { Store } from "../src/store.ts";
import type { NormalizedEvent } from "../../../packages/protocol/src/index.ts";

const FAKE = join(import.meta.dirname, "fake-agent.mjs");
/** Des images d'essai : la signature du genre, puis du remplissage. */
const octets = (debut: number[] | string, taille = 68) => Buffer.concat([typeof debut === "string" ? Buffer.from(debut, "latin1") : Buffer.from(debut), Buffer.alloc(taille)]).subarray(0, taille);
const PNG = octets([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const JPEG = octets([0xff, 0xd8, 0xff, 0xe0]);
const b64 = (b: Buffer) => b.toString("base64");

let dir: string;
let images: string;
let store: Store;
let mgr: SessionManager;
let events: NormalizedEvent[];
let panne = false;
let extraEnv: Record<string, string> = {};

const types = () => events.map((e) => e.type);
function until(pred: (e: NormalizedEvent) => boolean, ms = 8000): Promise<NormalizedEvent> {
  return new Promise((resolve, reject) => {
    const t0 = Date.now();
    const tick = () => {
      const f = events.find(pred);
      if (f) return resolve(f);
      if (Date.now() - t0 > ms) return reject(new Error("événement attendu jamais venu ; reçus : " + types().join(", ")));
      setTimeout(tick, 10);
    };
    tick();
  });
}
const compte = (type: string) => events.filter((e) => e.type === type).length;
const fins = async (n: number) => {
  for (let i = 0; i < 800 && compte("turn_complete") < n; i++) await new Promise((r) => setTimeout(r, 10));
  assert.equal(compte("turn_complete"), n, "tours finis ; reçus : " + types().join(", "));
};

function manager(avecImages = true): SessionManager {
  const m = new SessionManager(store, {
    roots: [dir],
    initTimeoutMs: 10000,
    ...(avecImages ? { attachmentsDir: images } : {}),
    command: () => (panne ? { ok: false, reason: "agent introuvable" } : { ok: true, cmd: { command: process.execPath, args: [FAKE], env: { ...process.env, FAKE_PAUSE: "250", ...extraEnv } } }),
  });
  m.on("event", (e: NormalizedEvent) => events.push(e));
  return m;
}

before(() => {
  dir = mkdtempSync(join(tmpdir(), "cockpit-saisie-"));
  images = join(dir, "donnees", "attachments");
});
beforeEach(async () => {
  await mgr?.shutdown();
  try {
    store?.close();
  } catch {
    /* déjà fermée par l'essai */
  }
  panne = false;
  extraEnv = {};
  events = [];
  rmSync(images, { recursive: true, force: true });
  store = new Store(":memory:");
  mgr = manager();
});
after(async () => {
  await mgr?.shutdown();
  try {
    store.close();
  } catch {
    /* déjà fermée */
  }
  rmSync(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
});

// ── les images jointes ───────────────────────────────────────────────────

test("le genre d'une image se lit dans ses premiers octets, pas dans son étiquette", () => {
  assert.equal(sniffImage(PNG), "image/png");
  assert.equal(sniffImage(JPEG), "image/jpeg");
  assert.equal(sniffImage(octets("GIF89a")), "image/gif");
  assert.equal(sniffImage(octets("GIF87a")), "image/gif");
  assert.equal(sniffImage(Buffer.concat([Buffer.from("RIFF"), Buffer.alloc(4), Buffer.from("WEBP"), Buffer.alloc(20)])), "image/webp");
  assert.equal(sniffImage(Buffer.concat([Buffer.from("RIFF"), Buffer.alloc(4), Buffer.from("WAVE"), Buffer.alloc(20)])), null);
  assert.equal(sniffImage(Buffer.from("<svg xmlns='http://www.w3.org/2000/svg'><script>1</script></svg>")), null);
  assert.equal(sniffImage(Buffer.from("<!doctype html><script>1</script>")), null);
  assert.equal(sniffImage(PNG.subarray(0, 7)), null);
  assert.equal(sniffImage(Buffer.from([0xff, 0xd8])), null);
  assert.equal(sniffImage(Buffer.from([0xff, 0xd8, 0x00, 0x10])), null); // deux octets de JPEG ne suffisent pas
  assert.equal(sniffImage(Buffer.from("GIF90a et la suite")), null);
});

test("une image jointe est gardée sous un nom tiré, avec son vrai genre et un nom d'origine nettoyé", () => {
  const a = saveImage(images, "s-1", { mimeType: "image/png", data: b64(JPEG), name: "  ../../capture d'écran.png  " });
  assert.match(a.id, /^[A-Za-z0-9_-]{12}\.jpg$/); // l'étiquette disait PNG : les octets font foi
  assert.equal(a.mimeType, "image/jpeg");
  assert.equal(a.size, JPEG.length);
  assert.equal(a.name, "....capture d'écran.png");
  assert.deepEqual(readFileSync(join(images, "s-1", a.id)), JPEG);
  assert.equal(imagePath(images, "s-1", a.id), join(images, "s-1", a.id));
  assert.deepEqual(loadImage(images, "s-1", a), { type: "image", mimeType: "image/jpeg", data: b64(JPEG) });
  const sansNom = saveImage(images, "s-1", { mimeType: "image/png", data: b64(PNG) });
  assert.equal("name" in sansNom, false);
  assert.notEqual(sansNom.id, a.id);
  removeImage(images, "s-1", a.id);
  assert.equal(imagePath(images, "s-1", a.id), null);
  assert.equal(loadImage(images, "s-1", a), null);
  assert.notEqual(imagePath(images, "s-1", sansNom.id), null); // l'autre reste
});

test("ce qui n'est pas une image, ou trop gros, n'est pas gardé", () => {
  const refuse = (data: unknown, motif: RegExp) => assert.throws(() => saveImage(images, "s-2", { mimeType: "image/png", data: data as string }), motif);
  refuse("pas du base64 !", /illisible/);
  refuse(42, /illisible/);
  refuse("", /vide/);
  refuse(b64(Buffer.from("<svg><script>alert(1)</script></svg>")), /pas une image reconnue/);
  refuse(b64(octets([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], MAX_IMAGE + 1)), /trop grosse/);
  assert.equal(existsSync(join(images, "s-2")), false);
  // À la limite, elle passe.
  assert.equal(saveImage(images, "s-2", { mimeType: "image/png", data: b64(octets([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], MAX_IMAGE)) }).size, MAX_IMAGE);
});

test("on ne lit dans le dossier des images que les noms qu'on a tirés, et on n'efface que le dossier d'une session", () => {
  const a = saveImage(images, "s-3", { mimeType: "image/png", data: b64(PNG) });
  writeFileSync(join(images, "voisin.png"), PNG);
  writeFileSync(join(images, "s-3", "notes.txt"), "x");
  assert.equal(imagePath(images, "s-3", "../voisin.png"), null);
  assert.equal(imagePath(images, "s-3", "notes.txt"), null);
  assert.equal(imagePath(images, "s-3", "..\\voisin.png"), null);
  assert.equal(imagePath(images, "s-3", "absente12345.png"), null);
  // Un identifiant de session trafiqué ne sort pas du dossier des images.
  assert.equal(imagePath(images, "../s-3", a.id), null);
  assert.equal(imagePath(images, "s-3/..", "voisin.png"), null);
  saveImage(images, "s-4", { mimeType: "image/png", data: b64(PNG) });
  removeImages(images, "s-3");
  assert.equal(existsSync(join(images, "s-3")), false);
  assert.equal(readdirSync(join(images, "s-4")).length, 1);
  removeImages(images, "../.."); // ne désigne aucune session : rien ne part
  removeImages(images, "");
  assert.equal(existsSync(join(images, "voisin.png")), true);
  assert.equal(existsSync(dir), true);
});

test("un message part avec ses images : l'agent les reçoit, le fil les garde, la suppression les efface", async () => {
  const s = await mgr.create({ provider: "claude", cwd: dir });
  await mgr.prompt(s.id, "regarde", [{ mimeType: "image/png", data: b64(PNG), name: "a.png" }, { mimeType: "image/jpeg", data: b64(JPEG) }]);
  await fins(1);
  const u = events.find((e) => e.type === "user_message")!.payload as any;
  assert.equal(u.text, "regarde");
  assert.deepEqual(u.attachments.map((a: any) => [a.mimeType, a.size, a.name]), [["image/png", 68, "a.png"], ["image/jpeg", 68, undefined]]);
  const dit = events.filter((e) => e.type === "assistant_text_delta").map((e) => (e.payload as any).text).join("");
  assert.equal(dit, "2 image(s) reçue(s) : image/png 68 o, image/jpeg 68 o — avec : regarde");
  assert.equal(mgr.attachmentPath(s.id, u.attachments[0].id), join(images, s.id, u.attachments[0].id));
  assert.equal(mgr.attachmentPath("inconnue", u.attachments[0].id), null);
  // Une image seule, sans un mot : le message part quand même, sans bloc de texte vide.
  events.length = 0;
  await mgr.prompt(s.id, "", [{ mimeType: "image/png", data: b64(PNG) }]);
  await fins(1);
  assert.equal(events.filter((e) => e.type === "assistant_text_delta").map((e) => (e.payload as any).text).join(""), "1 image(s) reçue(s) : image/png 68 o");
  // Un message sans image ne porte pas de liste vide.
  events.length = 0;
  await mgr.prompt(s.id, "bonjour");
  await fins(1);
  assert.deepEqual(events.find((e) => e.type === "user_message")!.payload, { text: "bonjour" });
  assert.equal(readdirSync(join(images, s.id)).length, 3);
  await mgr.remove(s.id);
  assert.equal(existsSync(join(images, s.id)), false);
});

test("un message refusé ne laisse rien : ni message, ni image à moitié gardée", async () => {
  const s = await mgr.create({ provider: "claude", cwd: dir });
  const png = { mimeType: "image/png", data: b64(PNG) };
  await assert.rejects(() => mgr.prompt(s.id, "deux", [png, { mimeType: "image/png", data: b64(Buffer.from("du texte")) }]), /pas une image reconnue/);
  assert.deepEqual(existsSync(join(images, s.id)) ? readdirSync(join(images, s.id)) : [], []);
  await assert.rejects(() => mgr.prompt(s.id, "sept", [png, png, png, png, png, png, png]), /6 images au plus/);
  await assert.rejects(() => mgr.prompt(s.id, "   "), /message vide/);
  await assert.rejects(() => mgr.prompt("inconnue", "bonjour"), /session inconnue/);
  assert.deepEqual(types(), []);
  assert.equal(mgr.get(s.id)!.status, "idle");
  // Un service sans dossier d'images n'en accepte pas, et le dit.
  await mgr.shutdown();
  mgr = manager(false);
  const t = await mgr.create({ provider: "claude", cwd: dir });
  events.length = 0;
  await assert.rejects(() => mgr.prompt(t.id, "regarde", [png]), /ne garde pas d'images/);
  assert.equal(mgr.attachmentPath(t.id, "absente12345.png"), null);
  assert.deepEqual(types(), []);
});

test("un agent qui ne lit pas les images : le message ne part pas amputé, c'est dit, et la suite attend son tour", async () => {
  extraEnv = { FAKE_NO_IMAGE: "1" };
  const s = await mgr.create({ provider: "claude", cwd: dir });
  await mgr.prompt(s.id, "regarde", [{ mimeType: "image/png", data: b64(PNG) }]);
  const err = await until((e) => e.type === "error");
  assert.match((err.payload as any).message, /ne lit pas les images/);
  assert.equal(mgr.get(s.id)!.status, "idle");
  assert.equal(compte("assistant_text_delta"), 0);
  // Sans image, le même agent répond.
  await mgr.prompt(s.id, "bonjour");
  await fins(1);
  assert.match(events.filter((e) => e.type === "assistant_text_delta").map((e) => (e.payload as any).text).join(""), /reçu : bonjour/);
});

// ── le message en attente ────────────────────────────────────────────────

test("un message écrit pendant un tour attend, puis part de lui-même, chacun à son tour", async () => {
  const s = await mgr.create({ provider: "claude", cwd: dir });
  // Chaque message de l'humain est décoché : un par tour, c'est ce que cet essai éprouve.
  mgr.on("event", (e: any) => e.type === "message_queued" && !e.payload.from && mgr.setQueuedTogether(e.sessionId, e.payload.queueId, false));
  await mgr.prompt(s.id, "patiente un peu");
  await mgr.prompt(s.id, "deuxième", [{ mimeType: "image/png", data: b64(PNG) }]);
  await mgr.prompt(s.id, "troisième");
  const attente = events.filter((e) => e.type === "message_queued").map((e) => e.payload as any);
  assert.deepEqual(attente.map((q) => q.text), ["deuxième", "troisième"]);
  assert.equal(attente[0].attachments.length, 1);
  assert.equal("attachments" in attente[1], false);
  assert.equal(compte("user_message"), 1); // rien n'est parti tant que l'agent travaille
  assert.equal(compte("turn_complete"), 0);
  await fins(3);
  const suite = events.filter((e) => ["user_message", "message_unqueued", "turn_complete"].includes(e.type)).map((e) => e.type + ":" + ((e.payload as any).text ?? (e.payload as any).queueId ?? ""));
  assert.deepEqual(suite, [
    "user_message:patiente un peu",
    "turn_complete:",
    "message_unqueued:" + attente[0].queueId,
    "user_message:deuxième",
    "turn_complete:",
    "message_unqueued:" + attente[1].queueId,
    "user_message:troisième",
    "turn_complete:",
  ]);
  assert.deepEqual(events.filter((e) => e.type === "message_unqueued").map((e) => (e.payload as any).reason), ["sent", "sent"]);
  // Le message parti porte l'image qu'on lui avait jointe, et l'agent l'a reçue.
  const parti = events.filter((e) => e.type === "user_message")[1]!.payload as any;
  assert.deepEqual(parti.attachments, attente[0].attachments);
  const dit = events.filter((e) => e.type === "assistant_text_delta").map((e) => (e.payload as any).text).join("|");
  assert.match(dit, /1 image\(s\) reçue\(s\) : image\/png 68 o — avec : deuxième/);
  assert.match(dit, /reçu : troisième/);
  assert.equal(mgr.get(s.id)!.status, "idle");
  assert.deepEqual(store.openQueued(s.id), []);
});

test("un message en attente se retire avant de partir, une fois, avec ses images", async () => {
  const s = await mgr.create({ provider: "claude", cwd: dir });
  await mgr.prompt(s.id, "patiente");
  await mgr.prompt(s.id, "à retirer", [{ mimeType: "image/png", data: b64(PNG) }]);
  await mgr.prompt(s.id, "à garder");
  const [a, b] = events.filter((e) => e.type === "message_queued").map((e) => e.payload as any);
  assert.deepEqual(store.openQueued(s.id), [a.queueId, b.queueId]);
  assert.equal(readdirSync(join(images, s.id)).length, 1);
  assert.throws(() => mgr.unqueue(s.id, "inconnu"), /n'attend plus/);
  assert.throws(() => mgr.unqueue("inconnue", a.queueId), /n'attend plus/);
  mgr.unqueue(s.id, a.queueId);
  assert.deepEqual(events.find((e) => e.type === "message_unqueued")!.payload, { queueId: a.queueId, reason: "cancelled" });
  assert.equal(readdirSync(join(images, s.id)).length, 0);
  assert.throws(() => mgr.unqueue(s.id, a.queueId), /n'attend plus/);
  await fins(2);
  assert.deepEqual(events.filter((e) => e.type === "user_message").map((e) => (e.payload as any).text), ["patiente", "à garder"]);
});

test("un tour interrompu laisse partir le message qui attendait", async () => {
  const s = await mgr.create({ provider: "claude", cwd: dir });
  await mgr.prompt(s.id, "lent");
  await until((e) => e.type === "assistant_text_delta");
  await mgr.prompt(s.id, "la suite");
  mgr.cancel(s.id);
  await fins(2);
  assert.equal((events.find((e) => e.type === "turn_complete")!.payload as any).stopReason, "cancelled");
  assert.deepEqual(events.filter((e) => e.type === "user_message").map((e) => (e.payload as any).text), ["lent", "la suite"]);
});

test("on n'empile pas sans fin : au-delà de vingt messages en attente, le suivant est refusé", async () => {
  const s = await mgr.create({ provider: "claude", cwd: dir });
  await mgr.prompt(s.id, "lent");
  for (let i = 0; i < 20; i++) await mgr.prompt(s.id, "message " + i);
  await assert.rejects(() => mgr.prompt(s.id, "de trop", [{ mimeType: "image/png", data: b64(PNG) }]), /trop de messages en attente/);
  assert.equal(compte("message_queued"), 20);
  assert.equal(existsSync(join(images, s.id)) ? readdirSync(join(images, s.id)).length : 0, 0);
  await mgr.remove(s.id); // la session supprimée, plus rien n'attend ni ne part
  await new Promise((r) => setTimeout(r, 100));
  assert.equal(compte("user_message"), 1);
});

// Jusqu'au 28/12, ces messages étaient marqués perdus et leurs images effacées (audit d'Archi, H5).
test("l'agent mort et introuvable : les messages en attente sont gardés en pause, et c'est dit", async () => {
  const s = await mgr.create({ provider: "claude", cwd: dir });
  // Chaque message de l'humain est décoché : un par tour, c'est ce que cet essai éprouve.
  mgr.on("event", (e: any) => e.type === "message_queued" && !e.payload.from && mgr.setQueuedTogether(e.sessionId, e.payload.queueId, false));
  await mgr.prompt(s.id, "patiente puis plante");
  await mgr.prompt(s.id, "premier en attente", [{ mimeType: "image/png", data: b64(PNG) }]);
  await mgr.prompt(s.id, "second en attente");
  panne = true; // l'agent meurt, et ne se relance plus
  await until((e) => e.type === "queue_updated" && (e.payload as any).paused === true);
  await new Promise((r) => setTimeout(r, 100));
  assert.deepEqual(events.filter((e) => e.type === "message_unqueued").map((e) => (e.payload as any).reason), []);
  const erreurs = events.filter((e) => e.type === "error").map((e) => (e.payload as any).message as string);
  assert.equal(erreurs.length, 2); // la mort de l'agent, puis la relance impossible
  assert.match(erreurs[1]!, /2 messages attendent, gardés dans la file/);
  assert.equal(readdirSync(join(images, s.id)).length, 1); // l'image du message gardé
  assert.equal(mgr.get(s.id)!.status, "idle");
  assert.equal(store.openQueued(s.id).length, 2);
});

// Audit du CTO, 22/12 : la file ne vivait qu'en mémoire ; un redémarrage (réinstallation, panne) la perdait.
// Elle est relue dans le fil au démarrage, dans son ordre et avec ses images, et part quand le service est prêt.
test("au redémarrage du service, les messages restés en attente repartent, dans leur ordre, avec leurs images", async () => {
  const s = await mgr.create({ provider: "claude", cwd: dir });
  await mgr.prompt(s.id, "lent");
  await mgr.prompt(s.id, "deuxième", [{ mimeType: "image/png", data: b64(PNG) }]);
  await mgr.prompt(s.id, "premier");
  const ids = events.filter((e) => e.type === "message_queued").map((e) => (e.payload as any).queueId);
  mgr.moveQueued(s.id, ids[1]!, 0); // « premier » passe devant
  await mgr.shutdown();
  assert.deepEqual(store.openQueued(s.id).sort(), [...ids].sort());
  mgr = manager();
  // Rien n'est marqué perdu, rien ne part avant que le service soit prêt.
  assert.equal(store.eventsSince(s.id, 0, "claude").filter((e) => e.type === "message_unqueued").length, 0);
  mgr.resumeQueues();
  await until((e) => e.type === "user_message" && (e.payload as any).text === "deuxième");
  const partis = store.eventsSince(s.id, 0, "claude").filter((e) => e.type === "user_message").map((e) => e.payload as any);
  assert.deepEqual(partis.map((p) => p.text), ["lent", "premier", "deuxième"]);
  assert.equal(partis[2].attachments?.length, 1);
  assert.deepEqual(store.openQueued(s.id), []);
});

test("une file mise en pause le reste après un redémarrage", async () => {
  const s = await mgr.create({ provider: "claude", cwd: dir });
  await mgr.prompt(s.id, "lent");
  await mgr.prompt(s.id, "en pause");
  mgr.pauseQueue(s.id, true);
  await mgr.shutdown();
  mgr = manager();
  mgr.resumeQueues();
  await new Promise((r) => setTimeout(r, 300));
  assert.equal(store.eventsSince(s.id, 0, "claude").filter((e) => e.type === "user_message").length, 1);
  assert.equal(store.openQueued(s.id).length, 1);
});


// ── les fichiers à citer ─────────────────────────────────────────────────

test("le rang d'un fichier : le nom qui commence, le nom qui contient, le chemin qui contient", () => {
  assert.equal(rank("src/App.tsx", "app"), 0);
  assert.equal(rank("src/MonApp.tsx", "app"), 1);
  assert.equal(rank("apps/web/index.html", "app"), 2);
  assert.equal(rank("src/main.ts", "app"), null);
  assert.equal(rank("src/main.ts", ""), 2);
  assert.equal(rank("apps/web/src/main.tsx", "web/src"), 2);
  assert.equal(rank("README.md", "READ"), 0);
});

test("la liste proposée : les plus pertinents, les plus proches de la racine, jamais un fichier de secrets", () => {
  const files = ["apps/web/src/lib/store.ts", "apps/daemon/src/store.ts", "store.md", "docs/histoire.md", "apps/web/restore.ts", ".env", "config/.env.local", "cles/id_rsa", "magasin/stores/a.ts"];
  assert.deepEqual(pick(files, "store"), ["store.md", "apps/daemon/src/store.ts", "apps/web/src/lib/store.ts", "apps/web/restore.ts", "magasin/stores/a.ts"]);
  assert.deepEqual(pick(files, "env"), []);
  assert.deepEqual(pick(files, "id_"), []);
  assert.deepEqual(pick(files, "", 3), ["store.md", "docs/histoire.md", "apps/web/restore.ts"]);
  assert.deepEqual(pick(files, "STORE", 1), ["store.md"]);
  assert.deepEqual(pick(files, "introuvable"), []);
});

test("dans un dossier sans git, on parcourt — sans les dossiers cachés ni les dépendances", async () => {
  const p = join(dir, "sans-git");
  for (const d of ["src/lib", "node_modules/paquet", ".cache", "dist"]) mkdirSync(join(p, d), { recursive: true });
  for (const f of ["LISEZMOI.md", "src/index.ts", "src/lib/outil.ts", "node_modules/paquet/index.js", ".cache/x.bin", "dist/index.js", ".cache.txt"]) writeFileSync(join(p, f), "x");
  assert.deepEqual(walk(p), ["LISEZMOI.md", "src/index.ts", "src/lib/outil.ts"]);
  assert.deepEqual(walk(p, 2), ["LISEZMOI.md", "src/index.ts"]);
  assert.deepEqual(walk(join(p, "absent")), []);
  assert.deepEqual(await listFiles(p, " index "), ["src/index.ts"]);
  assert.deepEqual(await listFiles(p, "", 2), ["LISEZMOI.md", "src/index.ts"]);
});

test("dans un dépôt git, la liste suit git : fichiers suivis et neufs, pas les ignorés", async () => {
  const p = join(dir, "avec-git");
  mkdirSync(join(p, "src"), { recursive: true });
  mkdirSync(join(p, "sortie"), { recursive: true });
  execFileSync("git", ["init", "-q"], { cwd: p });
  writeFileSync(join(p, ".gitignore"), "sortie/\n");
  writeFileSync(join(p, "src", "suivi.ts"), "x");
  execFileSync("git", ["add", "src/suivi.ts"], { cwd: p });
  writeFileSync(join(p, "src", "neuf.ts"), "x");
  writeFileSync(join(p, "sortie", "ignore.ts"), "x");
  assert.deepEqual((await listFiles(p, ".ts")).sort(), ["src/neuf.ts", "src/suivi.ts"]);
  assert.deepEqual(await listFiles(p, "gitignore"), [".gitignore"]); // git le suit comme un autre : on peut le citer
});

// Audit du CTO, 22/12 : une session reprise relit d'abord son historique ; pendant cette attente elle ne paraissait
// pas « en cours », et un second message lançait un second tour à côté du premier.
test("deux messages rapprochés sur une session reprise : un seul tour à la fois, le second attend", async () => {
  const id = "reprise-rapprochee";
  store.createSession({ id, provider: "claude", title: "Reprise", cwd: dir, origin: "claude-app", providerSessionId: "ancienne-conversation" });
  const a = mgr.prompt(id, "premier");
  const b = mgr.prompt(id, "second");
  await Promise.all([a.catch(() => {}), b.catch(() => {})]);
  await fins(2);
  const fil = events.filter((e) => e.sessionId === id && (e.type === "user_message" || e.type === "turn_complete" || e.type === "message_queued")).map((e) => e.type + (e.type === "user_message" ? ":" + (e.payload as any).text : ""));
  // Le second se met en file pendant que le premier relit l'historique, et ne part qu'à la fin du premier tour.
  assert.deepEqual(fil, ["message_queued", "user_message:premier", "turn_complete", "user_message:second", "turn_complete"]);
});
