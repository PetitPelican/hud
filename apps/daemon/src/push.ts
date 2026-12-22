// Les notifications poussées : prévenir le téléphone quand l'écran est fermé.
//
// Le navigateur s'abonne auprès du service de notification de son éditeur
// (Google, Apple, Mozilla, Microsoft) et nous donne une adresse et deux clés.
// Pour prévenir, on chiffre le message pour CE navigateur (RFC 8291) et on le
// dépose à cette adresse, signé de notre paire de clés (RFC 8292). Le service
// de l'éditeur ne voit que du chiffré : ni titre de session, ni texte.
// Aucune bibliothèque : tout est dans la boîte à outils de Node.
import { createCipheriv, createECDH, createPrivateKey, hkdfSync, randomBytes, sign } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export type Subscription = { endpoint: string; p256dh: string; auth: string };
export type Vapid = { publicKey: string; privateKey: string };
export type PushMessage = { title: string; body: string; tag: string; sessionId?: string };

const b64u = (b: Uint8Array | ArrayBuffer): string => Buffer.from(b as ArrayBuffer).toString("base64url");
const raw = (s: string): Buffer => Buffer.from(s, "base64url");

/** Une paire de clés neuve : la publique est celle que le navigateur reçoit pour s'abonner. */
export function newVapid(): Vapid {
  const ecdh = createECDH("prime256v1");
  ecdh.generateKeys();
  return { publicKey: b64u(ecdh.getPublicKey()), privateKey: b64u(ecdh.getPrivateKey()) };
}

/** La paire de clés du service : tirée une fois, gardée dans son dossier de données, hors de tout dépôt. */
export function loadVapid(dir: string): Vapid {
  const file = join(dir, "push-keys.json");
  if (existsSync(file)) {
    try {
      const v = JSON.parse(readFileSync(file, "utf8"));
      if (typeof v?.publicKey === "string" && typeof v?.privateKey === "string" && raw(v.publicKey).length === 65 && raw(v.privateKey).length === 32) return v;
    } catch {
      /* illisible : on en tire une neuve, les abonnements d'avant tomberont d'eux-mêmes */
    }
  }
  mkdirSync(dir, { recursive: true });
  const v = newVapid();
  writeFileSync(file, JSON.stringify(v) + "\n", { mode: 0o600 });
  try {
    chmodSync(file, 0o600);
  } catch {
    /* Windows : les droits du dossier de l'utilisateur suffisent */
  }
  return v;
}

/**
 * Les services de notification à qui l'on accepte de parler. L'adresse vient du
 * navigateur : sans cette liste, quiconque tient le jeton ferait écrire le
 * service où il veut.
 */
export function knownPushService(endpoint: string): boolean {
  let u: URL;
  try {
    u = new URL(endpoint);
  } catch {
    return false;
  }
  return u.protocol === "https:" && !u.username && /(^|\.)(fcm\.googleapis\.com|push\.services\.mozilla\.com|notify\.windows\.com|push\.apple\.com)$/.test(u.hostname);
}

/** Un abonnement tel que le navigateur le donne, vérifié : une adresse connue, deux clés de la bonne taille. */
export function checkSubscription(input: unknown, allow: (endpoint: string) => boolean = knownPushService): Subscription {
  const s = input as any;
  const endpoint = typeof s?.endpoint === "string" ? s.endpoint : "";
  const p256dh = typeof s?.keys?.p256dh === "string" ? s.keys.p256dh : typeof s?.p256dh === "string" ? s.p256dh : "";
  const auth = typeof s?.keys?.auth === "string" ? s.keys.auth : typeof s?.auth === "string" ? s.auth : "";
  if (!endpoint || endpoint.length > 2000 || !allow(endpoint)) throw new Error("ce service de notification n'est pas reconnu");
  if (raw(p256dh).length !== 65 || raw(p256dh)[0] !== 4 || raw(auth).length !== 16) throw new Error("abonnement illisible");
  return { endpoint, p256dh, auth };
}

const info = (label: string): Buffer => Buffer.from(label + "\0", "utf8");

/**
 * Le message chiffré pour un navigateur (RFC 8291, « aes128gcm »). `seed` fixe
 * le sel et la clé éphémère, pour les essais ; en service ils sont tirés au sort.
 */
export function encrypt(payload: string, sub: Subscription, seed?: { salt: Buffer; privateKey: Buffer }): Buffer {
  const uaPublic = raw(sub.p256dh);
  const ecdh = createECDH("prime256v1");
  if (seed) ecdh.setPrivateKey(seed.privateKey);
  else ecdh.generateKeys();
  const asPublic = ecdh.getPublicKey();
  const shared = ecdh.computeSecret(uaPublic);
  const ikm = Buffer.from(hkdfSync("sha256", shared, raw(sub.auth), Buffer.concat([info("WebPush: info"), uaPublic, asPublic]), 32));
  const salt = seed?.salt ?? randomBytes(16);
  const key = Buffer.from(hkdfSync("sha256", ikm, salt, info("Content-Encoding: aes128gcm"), 16));
  const nonce = Buffer.from(hkdfSync("sha256", ikm, salt, info("Content-Encoding: nonce"), 12));
  const cipher = createCipheriv("aes-128-gcm", key, nonce);
  // L'octet 2 marque la fin du dernier (et seul) bloc.
  const body = Buffer.concat([cipher.update(Buffer.concat([Buffer.from(payload, "utf8"), Buffer.from([2])])), cipher.final(), cipher.getAuthTag()]);
  const header = Buffer.alloc(21);
  salt.copy(header, 0);
  header.writeUInt32BE(4096, 16);
  header.writeUInt8(asPublic.length, 20);
  return Buffer.concat([header, asPublic, body]);
}

/** La signature qui dit au service de notification que le message vient bien de nous (RFC 8292). */
export function vapidHeader(endpoint: string, vapid: Vapid, contact: string, now: number = Date.now()): string {
  const pub = raw(vapid.publicKey);
  const key = createPrivateKey({ format: "jwk", key: { kty: "EC", crv: "P-256", d: vapid.privateKey, x: b64u(pub.subarray(1, 33)), y: b64u(pub.subarray(33, 65)) } });
  const part = (o: object) => b64u(Buffer.from(JSON.stringify(o)));
  const unsigned = part({ typ: "JWT", alg: "ES256" }) + "." + part({ aud: new URL(endpoint).origin, exp: Math.floor(now / 1000) + 12 * 3600, sub: contact });
  const sig = sign("sha256", Buffer.from(unsigned), { key, dsaEncoding: "ieee-p1363" });
  return `vapid t=${unsigned}.${b64u(sig)}, k=${vapid.publicKey}`;
}

export type SendDeps = { fetch?: typeof fetch; allow?: (endpoint: string) => boolean; contact?: string };

/** L'adresse de contact que le service de notification exige ; aucune adresse personnelle n'y entre d'office. */
export const pushContact = (): string => process.env.COCKPIT_PUSH_CONTACT || "https://localhost/agent-cockpit";

/**
 * Dépose un message chez le service de notification d'un abonné.
 * Rend « gone » quand l'abonnement n'existe plus (à oublier), « ok », ou « failed ».
 */
export async function sendPush(sub: Subscription, msg: PushMessage, vapid: Vapid, deps: SendDeps = {}): Promise<"ok" | "gone" | "failed"> {
  const allow = deps.allow ?? knownPushService;
  if (!allow(sub.endpoint)) return "gone";
  try {
    const r = await (deps.fetch ?? fetch)(sub.endpoint, {
      method: "POST",
      headers: {
        "content-encoding": "aes128gcm",
        "content-type": "application/octet-stream",
        ttl: "3600",
        urgency: "high",
        // Un même sujet remplace le message d'avant resté en attente : une session ne s'empile pas.
        topic: msg.tag.replace(/[^A-Za-z0-9_-]/g, "").slice(0, 32) || "cockpit",
        authorization: vapidHeader(sub.endpoint, vapid, deps.contact ?? pushContact()),
      },
      body: new Uint8Array(encrypt(JSON.stringify(msg), sub)),
      signal: AbortSignal.timeout(10000),
    });
    if (r.status === 404 || r.status === 410) return "gone";
    return r.ok ? "ok" : "failed";
  } catch {
    return "failed";
  }
}

// ── quand prévenir ──────────────────────────────────────────────────────

/** Ce qu'un changement d'état d'une session mérite de dire ; `null` : rien. */
export function worthTelling(before: string | undefined, now: string): string | null {
  if (now === before) return null;
  if (now === "waiting_permission") return "attend ton autorisation";
  if (now === "waiting_question") return "te pose une question";
  if (now === "error" && before === "running") return "s'est arrêté sur une erreur";
  if (now === "idle" && before === "running") return "a terminé";
  return null;
}
