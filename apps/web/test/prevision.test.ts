// Ce que l'humain vient de faire se voit tout de suite, une seule fois, et le fil réel a toujours le dernier mot.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { NormalizedEvent } from "../../../packages/protocol/src/index.ts";
import { ajouteEnvoi, ajouteGeste, confirme, gesteCase, gestePause, gesteRang, gesteRetire, gesteTexte, prevoir, retireEnvoi, retireGestes } from "../src/lib/prevision.ts";
import { emptyTimeline, reduceAll } from "../src/lib/timeline.ts";

let seq = 0;
const ev = (type: string, payload: unknown) => ({ seq: ++seq, sessionId: "a", provider: "claude", type, timestamp: seq, payload }) as unknown as NormalizedEvent;
const file = (tl: ReturnType<typeof emptyTimeline>) => tl.queued.map((q) => q.text + (q.seul ? "!" : ""));

test("agent libre : la bulle paraît tout de suite, puis le vrai message la remplace sans doublon", () => {
  const tl = emptyTimeline();
  const p = ajouteEnvoi(undefined, "c1", "salut", [{ mimeType: "image/png", data: "QQ==" }], false);
  const vu = prevoir(tl, p);
  assert.deepEqual(vu.items.map((i) => [i.kind, (i as any).text, (i as any).attachments[0].id]), [["user", "salut", "data:image/png;base64,QQ=="]]);
  assert.equal(vu.running, true);
  assert.equal(tl.items.length, 0, "le fil réel n'est pas touché");
  assert.equal(prevoir(tl, p), vu, "même objet tant que rien ne change");
  const lu = [ev("user_message", { text: "salut", clientId: "c1" })];
  const reel = reduceAll(lu, tl);
  assert.equal(confirme(p, lu, reel), undefined);
});

test("agent au travail : le message attend, devant ceux des agents ; « tout de suite » le met en tête", () => {
  const tl = reduceAll([ev("user_message", { text: "x" }), ev("message_queued", { queueId: "h", text: "h" }), ev("message_queued", { queueId: "g", text: "agent", from: { id: "z", title: "Z", kind: "message" } })]);
  assert.deepEqual(file(prevoir(tl, ajouteEnvoi(undefined, "c", "n", [], false))), ["h", "n", "agent"]);
  assert.deepEqual(file(prevoir(tl, ajouteEnvoi(undefined, "c", "n", [], true))), ["n", "h", "agent"]);
  // Un autre message arrive : la prévision reste ; le sien arrive : elle s'en va.
  const p = ajouteEnvoi(undefined, "c", "n", [], false);
  const autre = [ev("message_queued", { queueId: "q", text: "q", clientId: "d" })];
  assert.equal(confirme(p, autre, reduceAll(autre, tl)), p);
  assert.equal(retireEnvoi(p, "c"), undefined);
});

test("case, ordre, texte, retrait, pause : visibles aussitôt, effacés quand le service l'a fait, rendus s'il refuse", () => {
  const tl = reduceAll([ev("user_message", { text: "x" }), ...["a", "b", "c"].map((k) => ev("message_queued", { queueId: k, text: k }))]);
  assert.deepEqual(file(prevoir(tl, ajouteGeste(undefined, gesteCase("b", false)))), ["a", "b!", "c"]);
  assert.deepEqual(file(prevoir(tl, ajouteGeste(undefined, gesteRang("c", 0)))), ["c", "a", "b"]);
  assert.deepEqual(file(prevoir(tl, ajouteGeste(undefined, gesteTexte("a", " A2 ", undefined)))), ["A2", "b", "c"]);
  assert.deepEqual(file(prevoir(tl, ajouteGeste(undefined, gesteRetire("a")))), ["b", "c"]);
  assert.equal(prevoir(tl, ajouteGeste(undefined, gestePause(true))).queuePaused, true);
  // Deux cases cochées coup sur coup : la première confirmation ne fait pas revenir la seconde en arrière.
  const p = ajouteGeste(ajouteGeste(undefined, gesteCase("a", false)), gesteCase("b", false));
  const un = [ev("queue_updated", { queued: [{ queueId: "a", text: "a", seul: true }, { queueId: "b", text: "b" }, { queueId: "c", text: "c" }] })];
  const reel = reduceAll(un, tl);
  const reste = confirme(p, un, reel);
  assert.equal(reste?.gestes.length, 1);
  assert.deepEqual(file(prevoir(reel, reste)), ["a!", "b!", "c"]);
  assert.equal(retireGestes(reste), undefined);
});
