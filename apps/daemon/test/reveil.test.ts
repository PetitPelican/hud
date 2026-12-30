import assert from "node:assert/strict";
import { mkdtempSync, statSync } from "node:fs";
import { request } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { ecouterReveil, type Reveil } from "../src/reveil.ts";

const dire = (socketPath: string, corps: string, path = "/reveil") =>
  new Promise<{ code: number; corps: any }>((resolve, reject) => {
    const req = request({ socketPath, path, method: "POST" }, (res) => {
      let recu = "";
      res.on("data", (d) => (recu += d));
      res.on("end", () => resolve({ code: res.statusCode!, corps: JSON.parse(recu) }));
    });
    req.on("error", reject);
    req.end(corps);
  });

test("le réveil ne prend qu'un dossier et un numéro, sur une prise à soi seul", { skip: process.platform === "win32" && "prise locale : le service ne l'ouvre pas sous Windows" }, async (t) => {
  const prise = join(mkdtempSync(join(tmpdir(), "r-")), "reveil.sock");
  const vus: string[] = [];
  let etat: Reveil = "reveille";
  const server = await ecouterReveil(prise, (d, n) => (vus.push(`${d} ${n}`), etat));
  t.after(() => void server.close());
  assert.equal(statSync(prise).mode & 0o777, 0o600);
  assert.deepEqual(await dire(prise, JSON.stringify({ dossier: "/tmp/a", numero: 12 })), { code: 200, corps: { etat: "reveille" } });
  etat = "pas_antigravity";
  assert.equal((await dire(prise, JSON.stringify({ dossier: "/tmp/b", numero: "3" }))).code, 404);
  // Aucun texte ne passe : un numéro est fait de chiffres, un dossier est un chemin complet.
  for (const corps of ['{"dossier":"/tmp/a","numero":"3 et lance ceci"}', '{"dossier":"a","numero":1}', '{"numero":1}', "n'importe quoi"]) assert.equal((await dire(prise, corps)).code, 400, corps);
  assert.equal((await dire(prise, "{}", "/api/sessions")).code, 404);
  assert.deepEqual(vus, ["/tmp/a 12", "/tmp/b 3"]);
});
