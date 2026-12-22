// Audit du CTO, 22/12 : le témoin de connexion valait le jeton maître pendant un an. Il porte désormais une
// connexion tirée pour l'appareil, qui expire, se prolonge à l'usage et s'efface à la déconnexion.
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { Connexions } from "../src/connexions.ts";
import { buildServer } from "../src/server.ts";
import { SessionManager } from "../src/sessions.ts";
import { Store } from "../src/store.ts";

const dir = mkdtempSync(join(tmpdir(), "cockpit-connexions-"));
after(() => rmSync(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }));
const JOUR = 24 * 3600 * 1000;

test("une connexion expire, se prolonge passée la moitié de sa vie, survit au redémarrage et se ferme", () => {
  const f = join(dir, "c1");
  let t = 1_000_000;
  const c = new Connexions(f, () => t, 30 * JOUR);
  const { id, maxAge } = c.ouvrir();
  assert.equal(maxAge, 30 * 24 * 3600);
  assert.doesNotMatch(readFileSync(f, "utf8"), new RegExp(id), "le fichier ne garde que l'empreinte");
  assert.deepEqual(c.verifier(id), { ok: true, prolongee: false });
  assert.deepEqual(c.verifier("autre"), { ok: false });
  t += 20 * JOUR;
  assert.deepEqual(c.verifier(id), { ok: true, prolongee: true }, "passée la moitié : repart pour trente jours");
  t += 29 * JOUR;
  // Relue par un service neuf au 49e jour : toujours valable (prolongée au vingtième), et prolongée encore.
  const relue = new Connexions(f, () => t, 30 * JOUR);
  assert.equal(relue.verifier(id).ok, true);
  t += 31 * JOUR; // trente et un jours sans usage
  assert.deepEqual(relue.verifier(id), { ok: false }, "expirée");
  const autre = relue.ouvrir().id;
  relue.fermer(autre);
  assert.deepEqual(relue.verifier(autre), { ok: false }, "fermée");
});

test("un essai en série ne fait pas grossir le fichier sans fin", () => {
  const c = new Connexions(join(dir, "c2"));
  const premiere = c.ouvrir().id;
  for (let i = 0; i < 100; i++) c.ouvrir();
  assert.equal(c.taille, 64);
  assert.equal(c.verifier(premiere).ok, false, "les plus vieilles tombent");
});

async function serveur() {
  const store = new Store(":memory:");
  const token = "jeton-d-essai-0123456789abcdef";
  const data = mkdtempSync(join(dir, "srv-"));
  const app = await buildServer({ config: { dataDir: data, host: "127.0.0.1", port: 0, token, roots: [dir], webDir: null }, manager: new SessionManager(store, { roots: [dir] }), providers: () => [], onStop: () => {} });
  await app.listen({ host: "127.0.0.1", port: 0 });
  const base = `http://127.0.0.1:${(app.server.address() as { port: number }).port}`;
  const fin = async () => {
    await app.close();
    store.close();
  };
  return { token, base, fin };
}

const valeur = (setCookie: string | null) => decodeURIComponent(setCookie!.split(";")[0]!.split("=")[1]!);

test("le témoin de connexion ne porte jamais le jeton maître, et la déconnexion le rend nul", async () => {
  const s = await serveur();
  try {
    const login = await fetch(`${s.base}/api/login`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ token: s.token }) });
    assert.equal(login.status, 200);
    const set = login.headers.get("set-cookie");
    assert.notEqual(valeur(set), s.token);
    assert.match(set!, /Max-Age=2592000/, "trente jours, plus un an");
    const cookie = { cookie: "cockpit_token=" + encodeURIComponent(valeur(set)) };
    assert.equal((await fetch(`${s.base}/api/bootstrap`, { headers: cookie })).status, 200);
    assert.equal((await fetch(`${s.base}/api/logout`, { method: "POST", headers: cookie })).status, 200);
    assert.equal((await fetch(`${s.base}/api/bootstrap`, { headers: cookie })).status, 401, "fermée côté service, pas seulement effacée du navigateur");
  } finally {
    await s.fin();
  }
});

test("un ancien témoin qui portait le jeton maître est échangé dès sa première visite", async () => {
  const s = await serveur();
  try {
    const r = await fetch(`${s.base}/api/bootstrap`, { headers: { cookie: "cockpit_token=" + s.token } });
    assert.equal(r.status, 200);
    const neuf = valeur(r.headers.get("set-cookie"));
    assert.notEqual(neuf, s.token);
    assert.equal((await fetch(`${s.base}/api/bootstrap`, { headers: { cookie: "cockpit_token=" + encodeURIComponent(neuf) } })).status, 200);
  } finally {
    await s.fin();
  }
});

test("une connexion d'appareil n'arrête pas le service : le jeton maître seul le peut", async () => {
  const s = await serveur();
  try {
    const login = await fetch(`${s.base}/api/login`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ token: s.token }) });
    const id = valeur(login.headers.get("set-cookie"));
    const parEntete = { authorization: "Bearer " + id };
    assert.equal((await fetch(`${s.base}/api/bootstrap`, { headers: parEntete })).status, 200, "l'app de bureau branchée à distance passe par l'en-tête");
    const reste = ((await (await fetch(`${s.base}/api/connexion`, { headers: parEntete })).json()) as { reste: number }).reste;
    assert.ok(reste > 30 * 24 * 3600 - 60 && reste <= 30 * 24 * 3600, "l'app de bureau y lit l'échéance de sa connexion");
    assert.equal((await fetch(`${s.base}/api/service/repos`, { headers: parEntete })).status, 403);
    assert.equal((await fetch(`${s.base}/api/service/stop`, { method: "POST", headers: parEntete })).status, 403);
    assert.equal((await fetch(`${s.base}/api/service/repos`, { headers: { authorization: "Bearer " + s.token } })).status, 200);
  } finally {
    await s.fin();
  }
});
