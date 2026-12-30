// Le logo choisi est gardé par le service, pour que la fenêtre, la barre des tâches et les raccourcis le
// suivent (l'humain, 28/12 : « quand je change le logo inline, est-ce possible de le faire changer de partout ? »).
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import type { FastifyInstance } from "fastify";
import { fichierApparence, garderLogo, lireLogo, LOGO_DU_SERVICE, logoGarde } from "../src/apparence.ts";
import { buildServer } from "../src/server.ts";
import { SessionManager } from "../src/sessions.ts";
import { Store } from "../src/store.ts";

const TOKEN = "jeton-d-essai-0123456789abcdef";
const dir = mkdtempSync(join(tmpdir(), "cockpit-apparence-"));
let app: FastifyInstance;
let base = "";
const appel = (path: string, init: RequestInit = {}) =>
  fetch(base + path, { ...init, headers: { authorization: "Bearer " + TOKEN, ...(init.body ? { "content-type": "application/json" } : {}) } });

before(async () => {
  const mgr = new SessionManager(new Store(":memory:"), { roots: [dir], command: () => ({ ok: false, reason: "aucun" }) as never });
  app = await buildServer({ config: { dataDir: dir, host: "127.0.0.1", port: 0, token: TOKEN, roots: [dir], webDir: null }, manager: mgr, providers: () => [] });
  await app.listen({ host: "127.0.0.1", port: 0 });
  base = `http://127.0.0.1:${(app.server.address() as { port: number }).port}`;
});

after(async () => {
  await app.close();
  rmSync(dir, { recursive: true, force: true });
});

test("le logo se lit d'un réglage propre ; absent ou abîmé, il n'y en a pas", () => {
  assert.equal(lireLogo('{"logo":"inline"}'), "inline");
  assert.equal(lireLogo('{"logo":"large","choisi":true}'), "large");
  assert.equal(lireLogo('{"logo":"large"}'), null); // l'ancien défaut, gardé comme un choix avant le 29/12
  assert.equal(LOGO_DU_SERVICE, "inline"); // ce que suit qui n'a jamais choisi
  assert.equal(lireLogo('{"logo":"autre"}'), null);
  assert.equal(lireLogo("{pas du json"), null);
  assert.equal(lireLogo(null), null);
  const d = mkdtempSync(join(tmpdir(), "cockpit-logo-"));
  try {
    assert.equal(logoGarde(d), null); // personne ne l'a encore choisi
    garderLogo(d, "inline");
    assert.equal(logoGarde(d), "inline");
    assert.deepEqual(readdirSync(d), ["apparence.json"]); // écrit d'un renommage : aucun fichier de passage ne reste
    writeFileSync(fichierApparence(d), "abîmé");
    assert.equal(logoGarde(d), null);
  } finally {
    rmSync(d, { recursive: true, force: true });
  }
});

test("la page donne le logo au service, qui le garde là où la fenêtre et les raccourcis le lisent", async () => {
  assert.deepEqual(await (await appel("/api/apparence")).json(), { logo: null });
  const r = await appel("/api/apparence", { method: "PUT", body: JSON.stringify({ logo: "inline" }) });
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), { logo: "inline" });
  assert.deepEqual(JSON.parse(readFileSync(fichierApparence(dir), "utf8")), { logo: "inline", choisi: true });
  assert.deepEqual(await (await appel("/api/apparence")).json(), { logo: "inline" });
  // Une page d'avant, encore ouverte, envoie son ancien défaut : il ne passe pas pour un choix.
  assert.deepEqual(await (await appel("/api/apparence", { method: "PUT", body: JSON.stringify({ logo: "large" }) })).json(), { logo: "inline" });
  assert.equal(logoGarde(dir), "inline");
  await appel("/api/apparence", { method: "PUT", body: JSON.stringify({ logo: "large", choisi: true }) });
  assert.equal(logoGarde(dir), "large");
});

test("un logo inconnu est refusé et ne change rien ; sans jeton, rien ne se lit ni ne s'écrit", async () => {
  const avant = readFileSync(fichierApparence(dir), "utf8");
  const r = await appel("/api/apparence", { method: "PUT", body: JSON.stringify({ logo: "../../autre" }) });
  assert.equal(r.status, 400);
  assert.equal(readFileSync(fichierApparence(dir), "utf8"), avant);
  const sans = await fetch(base + "/api/apparence", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ logo: "inline" }) });
  assert.equal(sans.status, 401);
  assert.equal((await fetch(base + "/api/apparence")).status, 401);
  assert.equal(readFileSync(fichierApparence(dir), "utf8"), avant);
  assert.ok(existsSync(fichierApparence(dir)));
});
