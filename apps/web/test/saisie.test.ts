// La saisie riche côté écran : citer un fichier par « @ », joindre des images,
// et ce que le fil montre d'un message en attente, parti, retiré ou perdu.
import assert from "node:assert/strict";
import { test } from "node:test";
import { applyMention, attachmentUrl, dataBody, fit, imageObstacle, KEEP_BYTES, KEEP_SIDE, MAX_BYTES, mentionQuery, mustShrink, splitPath, stillMatching } from "../src/lib/compose.ts";
import { emptyTimeline, reduce, reduceAll } from "../src/lib/timeline.ts";
import type { EventType, NormalizedEvent } from "../../../packages/protocol/src/index.ts";

let seq = 0;
const ev = (type: EventType, payload: unknown): NormalizedEvent => ({ seq: ++seq, sessionId: "s", provider: "claude", timestamp: 1000 + seq, type, payload });

test("« @ » ouvre la liste quand il commence un mot, et la recherche est ce qui le suit jusqu'au curseur", () => {
  assert.deepEqual(mentionQuery("@", 1), { start: 0, query: "" });
  assert.deepEqual(mentionQuery("regarde @src/ap", 15), { start: 8, query: "src/ap" });
  assert.deepEqual(mentionQuery("regarde @src/app.ts et dis-moi", 12), { start: 8, query: "src" }); // le curseur au milieu du mot
  assert.deepEqual(mentionQuery("ligne\n@lis", 10), { start: 6, query: "lis" });
  // Une adresse de courriel n'ouvre rien ; une espace après le « @ » non plus.
  assert.equal(mentionQuery("ecris a moi@exemple", 19), null);
  assert.equal(mentionQuery("regarde @src puis", 17), null);
  assert.equal(mentionQuery("@ ", 2), null);
  assert.equal(mentionQuery("rien ici", 8), null);
  assert.equal(mentionQuery("@abc", 0), null); // le curseur avant le « @ »
  assert.equal(mentionQuery("@" + "a".repeat(121), 122), null);
  // Le dernier « @ » avant le curseur fait foi.
  assert.deepEqual(mentionQuery("@un.ts et @de", 13), { start: 10, query: "de" });
});

test("choisir un fichier écrit son chemin à la place de la recherche, suivi d'une seule espace", () => {
  const texte = "regarde @src/ap et dis-moi";
  const m = mentionQuery(texte, 15)!;
  assert.deepEqual(applyMention(texte, 15, m, "src/app.ts"), { text: "regarde @src/app.ts et dis-moi", caret: 20 });
  assert.deepEqual(applyMention("@", 1, { start: 0 }, "LISEZMOI.md"), { text: "@LISEZMOI.md ", caret: 13 });
  // Le curseur au milieu du mot : seule la partie avant lui est remplacée.
  assert.deepEqual(applyMention("@srcXY", 4, { start: 0 }, "src/a.ts"), { text: "@src/a.ts XY", caret: 10 });
  assert.deepEqual(splitPath("apps/web/src/main.tsx"), { name: "main.tsx", dir: "apps/web/src" });
  assert.deepEqual(splitPath("LISEZMOI.md"), { name: "LISEZMOI.md", dir: "" });
  // Le temps que le service réponde, la liste d'avant ne garde que ce qui répond encore à la frappe.
  const avant = ["agents/OPS/notes.md", "agents/OPS/taches.txt"];
  assert.deepEqual(stillMatching(avant, ""), avant);
  assert.deepEqual(stillMatching(avant, "NOT"), ["agents/OPS/notes.md"]);
  assert.deepEqual(stillMatching(avant, "ops/"), avant);
  assert.deepEqual(stillMatching(avant, "abc"), []);
});

test("une image trop lourde ou trop grande est réduite ; un GIF jamais ; les proportions sont gardées", () => {
  const img = (over: Partial<{ type: string; size: number; width: number; height: number }>) => ({ type: "image/png", size: 1000, width: 800, height: 600, ...over });
  assert.equal(mustShrink(img({})), false);
  assert.equal(mustShrink(img({ size: KEEP_BYTES })), false);
  assert.equal(mustShrink(img({ size: KEEP_BYTES + 1 })), true);
  assert.equal(mustShrink(img({ width: KEEP_SIDE })), false);
  assert.equal(mustShrink(img({ height: KEEP_SIDE + 1 })), true);
  assert.equal(mustShrink(img({ type: "image/gif", size: KEEP_BYTES + 1, width: 9000 })), false);
  assert.deepEqual(fit(4000, 3000), { width: 2000, height: 1500 });
  assert.deepEqual(fit(3000, 6000, 1500), { width: 750, height: 1500 });
  assert.deepEqual(fit(800, 600), { width: 800, height: 600 }); // jamais agrandie
  assert.deepEqual(fit(10000, 2), { width: 2000, height: 1 }); // jamais un côté nul
});

test("ce qui ne se joint pas est dit en clair", () => {
  assert.equal(imageObstacle({ type: "image/png", size: 10 }, 0), null);
  assert.equal(imageObstacle({ type: "image/webp", size: 10 }, 3), null);
  assert.match(imageObstacle({ type: "image/svg+xml", size: 10 }, 0)!, /Seules les images/);
  assert.match(imageObstacle({ type: "application/pdf", size: 10 }, 0)!, /Seules les images/);
  assert.match(imageObstacle({ type: "image/png", size: 10 }, 6)!, /6 images au plus/);
  assert.match(imageObstacle({ type: "image/gif", size: MAX_BYTES + 1 }, 0)!, /GIF est trop gros/);
  assert.equal(imageObstacle({ type: "image/gif", size: MAX_BYTES }, 0), null);
  assert.equal(imageObstacle({ type: "image/png", size: MAX_BYTES * 3 }, 0), null); // elle sera réduite
  assert.equal(attachmentUrl("s 1", "abc/def.png"), "/api/sessions/s%201/attachments/abc%2Fdef.png");
  assert.equal(dataBody("data:image/png;base64,QUJD"), "QUJD");
});

test("un message porte ses images au fil ; sans image, rien de plus", () => {
  seq = 0;
  const a = [{ id: "abcdefghijkl.png", mimeType: "image/png", size: 68 }];
  const tl = reduceAll([ev("user_message", { text: "regarde", attachments: a }), ev("turn_complete", { stopReason: "end_turn", durationMs: 1 }), ev("user_message", { text: "bonjour" }), ev("user_message", { text: "vide", attachments: [] })]);
  assert.deepEqual(tl.items.filter((i) => i.kind === "user"), [
    { kind: "user", key: "e1", text: "regarde", attachments: a },
    { kind: "user", key: "e3", text: "bonjour" },
    { kind: "user", key: "e4", text: "vide" },
  ]);
});

test("un message en attente n'entre au fil que parti ; retiré, il disparaît ; perdu, il reste marqué", () => {
  seq = 0;
  const a = [{ id: "abcdefghijkl.png", mimeType: "image/png", size: 68 }];
  let tl = reduceAll([ev("user_message", { text: "premier" }), ev("message_queued", { queueId: "q1", text: "deux", attachments: a }), ev("message_queued", { queueId: "q2", text: "trois" }), ev("message_queued", { queueId: "q3", text: "quatre" })]);
  assert.deepEqual(tl.queued, [{ queueId: "q1", text: "deux", attachments: a }, { queueId: "q2", text: "trois" }, { queueId: "q3", text: "quatre" }]);
  assert.equal(tl.items.length, 1);
  assert.equal(tl.running, true); // attendre n'arrête ni ne lance rien
  // Retiré : plus rien.
  tl = reduce(tl, ev("message_unqueued", { queueId: "q2", reason: "cancelled" }));
  assert.deepEqual(tl.queued.map((q) => q.queueId), ["q1", "q3"]);
  assert.equal(tl.items.length, 1);
  // Parti : il sort de l'attente, et c'est le message ordinaire qui suit qui entre au fil.
  tl = reduce(tl, ev("turn_complete", { stopReason: "end_turn", durationMs: 1 }));
  tl = reduce(tl, ev("message_unqueued", { queueId: "q1", reason: "sent" }));
  assert.deepEqual(tl.queued.map((q) => q.queueId), ["q3"]);
  assert.equal(tl.items.filter((i) => i.kind === "user").length, 1);
  tl = reduce(tl, ev("user_message", { text: "deux", attachments: a }));
  assert.equal(tl.items.filter((i) => i.kind === "user").length, 2);
  // Perdu : il reste lisible, marqué comme jamais parti.
  tl = reduce(tl, ev("message_unqueued", { queueId: "q3", reason: "lost" }));
  assert.deepEqual(tl.queued, []);
  assert.deepEqual(tl.items[tl.items.length - 1], { kind: "user", key: "e" + seq, text: "quatre", lost: true });
  // Un retrait qu'on ne connaît pas ne casse rien.
  const avant = tl.items.length;
  tl = reduce(tl, ev("message_unqueued", { queueId: "inconnu", reason: "lost" }));
  assert.equal(tl.items.length, avant);
  assert.deepEqual(emptyTimeline().queued, []);
});
