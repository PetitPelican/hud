// Les notifications poussées : le message est chiffré pour le navigateur abonné
// et pour lui seul, signé de notre paire de clés, et ne part que vers un service
// de notification reconnu. Toutes les clés de ces essais sont tirées à l'exécution.
import assert from "node:assert/strict";
import { createECDH, createPublicKey, randomBytes, verify } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { b64u, navigateur } from "./navigateur.ts";
import { checkSubscription, encrypt, knownPushService, loadVapid, newVapid, sendPush, vapidHeader, worthTelling } from "../src/push.ts";

test("le message se déchiffre chez le navigateur abonné, et seulement chez lui", () => {
  const a = navigateur();
  const b = navigateur();
  const texte = JSON.stringify({ title: "Équipe · OPS", body: "Claude attend ton autorisation", tag: "s1" });
  const corps = encrypt(texte, a.sub);
  assert.equal(a.lire(corps), texte);
  // Rien du message ne se lit dans ce qui part.
  assert.equal(corps.includes(Buffer.from("OPS")), false);
  // Un autre navigateur, même abonné, ne le déchiffre pas.
  assert.throws(() => b.lire(corps));
  // Deux envois du même message ne se ressemblent pas : sel et clé éphémère sont tirés à chaque fois.
  const autre = encrypt(texte, a.sub);
  assert.notDeepEqual(autre, corps);
  assert.notDeepEqual(autre.subarray(0, 16), corps.subarray(0, 16)); // le sel
  assert.notDeepEqual(autre.subarray(21, 86), corps.subarray(21, 86)); // la clé éphémère
  // Avec le même tirage, le même résultat : le chiffrement ne dépend de rien d'autre.
  const ephemere = createECDH("prime256v1");
  ephemere.generateKeys();
  const tirage = { salt: randomBytes(16), privateKey: ephemere.getPrivateKey() };
  assert.deepEqual(encrypt(texte, a.sub, tirage), encrypt(texte, a.sub, tirage));
  assert.equal(a.lire(encrypt(texte, a.sub, tirage)), texte);
});

test("l'envoi est signé de notre paire de clés, pour le service visé et pour un temps", () => {
  const v = newVapid();
  const t0 = 1_800_000_000_000;
  const h = vapidHeader("https://fcm.googleapis.com/fcm/send/abc", v, "https://exemple.test/contact", t0);
  const m = /^vapid t=([\w-]+)\.([\w-]+)\.([\w-]+), k=([\w-]+)$/.exec(h);
  assert.ok(m, h);
  const [, tete, corps, signature, cle] = m!;
  assert.equal(cle, v.publicKey);
  assert.deepEqual(JSON.parse(Buffer.from(tete!, "base64url").toString()), { typ: "JWT", alg: "ES256" });
  assert.deepEqual(JSON.parse(Buffer.from(corps!, "base64url").toString()), { aud: "https://fcm.googleapis.com", exp: t0 / 1000 + 12 * 3600, sub: "https://exemple.test/contact" });
  // La signature se vérifie avec la clé publique donnée au navigateur.
  const pub = Buffer.from(v.publicKey, "base64url");
  const publique = createPublicKey({ format: "jwk", key: { kty: "EC", crv: "P-256", x: b64u(pub.subarray(1, 33)), y: b64u(pub.subarray(33, 65)) } });
  assert.equal(verify("sha256", Buffer.from(tete + "." + corps), { key: publique, dsaEncoding: "ieee-p1363" }, Buffer.from(signature!, "base64url")), true);
  assert.equal(verify("sha256", Buffer.from(tete + "." + corps + "x"), { key: publique, dsaEncoding: "ieee-p1363" }, Buffer.from(signature!, "base64url")), false);
});

test("la paire de clés du service est tirée une fois, puis relue", () => {
  const dir = mkdtempSync(join(tmpdir(), "cockpit-push-"));
  try {
    const a = loadVapid(dir);
    assert.equal(Buffer.from(a.publicKey, "base64url").length, 65);
    assert.equal(Buffer.from(a.privateKey, "base64url").length, 32);
    assert.deepEqual(loadVapid(dir), a);
    assert.notEqual(newVapid().publicKey, a.publicKey);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("on ne parle qu'aux services de notification reconnus, en HTTPS", () => {
  for (const ok of ["https://fcm.googleapis.com/fcm/send/x", "https://updates.push.services.mozilla.com/wpush/v2/x", "https://web.push.apple.com/Qx", "https://db5p.notify.windows.com/w/?token=x"]) assert.equal(knownPushService(ok), true, ok);
  for (const non of ["https://fauxfcm.googleapis.com/x", "http://fcm.googleapis.com/x", "https://fcm.googleapis.com.exemple.test/x", "https://exemple.test/fcm.googleapis.com", "https://moi@fcm.googleapis.com/x", "https://localhost:4400/api/sessions", "https://192.0.2.7/x", "pas une adresse", ""]) assert.equal(knownPushService(non), false, non);
});

test("un abonnement se vérifie avant d'être gardé", () => {
  const { sub } = navigateur();
  // Les deux écritures : celle du navigateur (clés à part) et la nôtre (à plat).
  assert.deepEqual(checkSubscription({ endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } }), sub);
  assert.deepEqual(checkSubscription(sub), sub);
  assert.throws(() => checkSubscription({ ...sub, endpoint: "https://exemple.test/x" }), /pas reconnu/);
  assert.throws(() => checkSubscription({ ...sub, auth: b64u(randomBytes(8)) }), /illisible/);
  assert.throws(() => checkSubscription({ ...sub, p256dh: b64u(randomBytes(65)).replace(/^./, "A") }), /illisible/);
  assert.throws(() => checkSubscription({ ...sub, p256dh: b64u(randomBytes(40)) }), /illisible/);
  assert.throws(() => checkSubscription(null), /pas reconnu/);
});

test("l'envoi : ce qui part, où, et ce qu'on en retient", async () => {
  const v = newVapid();
  const n = navigateur();
  const vus: { url: string; init: any }[] = [];
  const repond = (status: number) => (async (url: any, init: any) => (vus.push({ url: String(url), init }), new Response(null, { status }))) as unknown as typeof fetch;
  const msg = { title: "QA", body: "Antigravity a terminé", tag: "une session/42", sessionId: "s42" };
  assert.equal(await sendPush(n.sub, msg, v, { fetch: repond(201) }), "ok");
  const { url, init } = vus[0]!;
  assert.equal(url, n.sub.endpoint);
  assert.equal(init.method, "POST");
  assert.equal(init.headers["content-encoding"], "aes128gcm");
  assert.equal(init.headers.urgency, "high");
  assert.equal(init.headers.topic, "unesession42");
  assert.match(init.headers.authorization, /^vapid t=.+, k=/);
  assert.equal(n.lire(Buffer.from(init.body)), JSON.stringify(msg));
  // L'abonnement n'existe plus chez le service : à oublier.
  assert.equal(await sendPush(n.sub, msg, v, { fetch: repond(410) }), "gone");
  assert.equal(await sendPush(n.sub, msg, v, { fetch: repond(404) }), "gone");
  assert.equal(await sendPush(n.sub, msg, v, { fetch: repond(500) }), "failed");
  assert.equal(await sendPush(n.sub, msg, v, { fetch: (async () => { throw new Error("réseau"); }) as unknown as typeof fetch }), "failed");
  // Une adresse qui n'est pas un service reconnu : rien ne part, l'abonnement est à oublier.
  vus.length = 0;
  assert.equal(await sendPush({ ...n.sub, endpoint: "https://exemple.test/x" }, msg, v, { fetch: repond(201) }), "gone");
  assert.equal(vus.length, 0);
});

test("on prévient quand une session a besoin de l'humain ou vient de finir, pas à chaque changement", () => {
  assert.equal(worthTelling("running", "waiting_permission"), "attend ton autorisation");
  assert.equal(worthTelling("running", "waiting_question"), "te pose une question");
  assert.equal(worthTelling("idle", "waiting_question"), "te pose une question");
  assert.equal(worthTelling("running", "idle"), "a terminé");
  assert.equal(worthTelling("waiting_permission", "running"), null);
  assert.equal(worthTelling("waiting_permission", "waiting_permission"), null);
  assert.equal(worthTelling("waiting_permission", "idle"), null); // interrompue pendant une demande : l'humain était là
  assert.equal(worthTelling(undefined, "idle"), null);
  assert.equal(worthTelling("idle", "running"), null);
  assert.equal(worthTelling("idle", "closed"), null);
});
