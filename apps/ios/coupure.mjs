// « Plus de réseau » pour l'essai : un relais devant le service de démonstration, qu'on coupe et qu'on remet.
// Le service, lui, reste debout avec ses agents. usage : node coupure.mjs ; puis GET :4479/coupe ou /remet
import { createServer, connect } from "node:net";
import { createServer as http } from "node:http";

let coupe = false;
const ouvertes = new Set();
createServer((app) => {
  if (coupe) return app.destroy();
  const mac = connect(4477, "127.0.0.1");
  app.pipe(mac).pipe(app);
  for (const s of [app, mac]) {
    ouvertes.add(s);
    s.on("error", () => {});
    s.on("close", () => { ouvertes.delete(s); app.destroy(); mac.destroy(); });
  }
}).listen(4478, "127.0.0.1");
http((q, r) => {
  coupe = q.url === "/coupe";
  if (coupe) for (const s of ouvertes) s.destroy();
  r.end("ok");
}).listen(4479, "127.0.0.1");
