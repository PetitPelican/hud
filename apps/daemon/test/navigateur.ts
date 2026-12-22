// Un navigateur abonné aux notifications, pour les essais : sa paire de clés et
// son secret sont tirés à l'exécution, comme `pushManager.subscribe` les crée.
import assert from "node:assert/strict";
import { createDecipheriv, createECDH, hkdfSync, randomBytes } from "node:crypto";
import type { Subscription } from "../src/push.ts";

export const b64u = (b: Uint8Array): string => Buffer.from(b).toString("base64url");

export function navigateur(endpoint = "https://fcm.googleapis.com/fcm/send/abonne-1") {
  const ecdh = createECDH("prime256v1");
  ecdh.generateKeys();
  const auth = randomBytes(16);
  const sub: Subscription = { endpoint, p256dh: b64u(ecdh.getPublicKey()), auth: b64u(auth) };
  /** Le déchiffrement côté navigateur, écrit d'après la RFC 8291 (section 3.4), indépendamment de l'envoi. */
  const lire = (body: Buffer): string => {
    const salt = body.subarray(0, 16);
    const taille = body.readUInt32BE(16);
    const idlen = body.readUInt8(20);
    const asPublic = body.subarray(21, 21 + idlen);
    const chiffre = body.subarray(21 + idlen);
    assert.equal(taille, 4096);
    assert.equal(idlen, 65);
    const partage = ecdh.computeSecret(asPublic);
    const info = Buffer.concat([Buffer.from("WebPush: info\0"), ecdh.getPublicKey(), asPublic]);
    const ikm = Buffer.from(hkdfSync("sha256", partage, auth, info, 32));
    const cle = Buffer.from(hkdfSync("sha256", ikm, salt, Buffer.from("Content-Encoding: aes128gcm\0"), 16));
    const nonce = Buffer.from(hkdfSync("sha256", ikm, salt, Buffer.from("Content-Encoding: nonce\0"), 12));
    const d = createDecipheriv("aes-128-gcm", cle, nonce);
    d.setAuthTag(chiffre.subarray(chiffre.length - 16));
    const clair = Buffer.concat([d.update(chiffre.subarray(0, chiffre.length - 16)), d.final()]);
    assert.equal(clair[clair.length - 1], 2); // la marque de fin du dernier bloc
    return clair.subarray(0, clair.length - 1).toString("utf8");
  };
  return { sub, lire };
}
