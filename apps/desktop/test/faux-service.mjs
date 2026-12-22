// Un service de remplacement pour les essais de l'application : il répond à la
// route de santé comme le vrai, et obéit au canal de son parent.
// FAUX_MODE : « sourd » ignore la demande d'arrêt ; « meurt » sort avant de répondre ;
// « muet » ne répond jamais ; « autre » se présente sous un autre nom.
import { createServer } from "node:http";

const mode = process.env.FAUX_MODE || "";
if (mode === "meurt") {
  console.error("je ne démarre pas");
  process.exit(7);
}
const token = process.env.FAUX_JETON || "";
const server = createServer((req, res) => {
  const send = (code, body) => {
    res.writeHead(code, { "content-type": "application/json" });
    res.end(JSON.stringify(body));
  };
  if (req.url === "/api/health") return send(200, { ok: true, name: mode === "autre" ? "autre-chose" : "agent-cockpit", version: "0" });
  if (req.url === "/api/sessions") return req.headers.authorization === "Bearer " + token ? send(200, []) : send(401, { error: "jeton manquant ou faux" });
  send(404, { error: "inconnu" });
});
if (mode !== "muet") server.listen(Number(process.env.COCKPIT_PORT), "127.0.0.1", () => console.log("faux service prêt\nseconde ligne"));
process.on("message", (m) => {
  if (m === "stop" && mode !== "sourd") server.close(() => process.exit(0));
});
process.on("disconnect", () => process.exit(3));
