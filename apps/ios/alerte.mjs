// Essais : une alerte scellée comme le fait le service, poussée au simulateur.
// usage : node alerte.mjs <jeton de connexion> <session> <catégorie> <clé base64> > alerte.json
import { randomBytes } from "node:crypto";
import { seal } from "../daemon/src/apns.ts";

const [ticket, sessionId, category, key] = process.argv.slice(2);
const content = { title: "Alerte d'essai", body: category === "HUD_DONE" ? "a fini" : "echo bonjour", sessionId };
if (category === "HUD_PERMISSION" || category === "HUD_QUESTION") {
  const type = category === "HUD_PERMISSION" ? "permission_request" : "question_request";
  const ws = new WebSocket("ws://127.0.0.1:4477/ws", { headers: { authorization: `Bearer ${ticket}` } });
  const ask = await new Promise((done, fail) => {
    ws.onopen = () => ws.send(JSON.stringify({ type: "subscribe", sessionId, lastSeq: 0, batch: true }));
    ws.onmessage = (m) => {
      const msg = JSON.parse(m.data);
      const found = (msg.events ?? []).find((e) => e.type === type);
      if (found) done(found.payload);
    };
    setTimeout(() => fail(new Error("pas de demande en attente")), 5000);
  });
  ws.close();
  if (category === "HUD_PERMISSION") Object.assign(content, { requestId: ask.requestId, allow: ask.options.find((o) => o.kind === "allow_once").optionId, reject: ask.options.find((o) => o.kind === "reject_once").optionId });
  else Object.assign(content, { body: ask.questions[0].question, requestId: ask.requestId, choices: ask.questions[0].options.map((o) => o.label) });
}
const hud = seal(content, Buffer.from(key, "base64").toString("base64url"), randomBytes(12));
const body = { HUD_DONE: "Un agent a fini", HUD_QUESTION: "Un agent attend ta réponse" }[category] ?? "Un agent attend ton autorisation";
console.log(JSON.stringify({ aps: { alert: { title: "HUD", body }, sound: "default", category, "thread-id": sessionId, "mutable-content": 1 }, hud }));
