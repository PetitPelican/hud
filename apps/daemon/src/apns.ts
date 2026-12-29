// Les alertes de l'app iPhone, par le service d'Apple (APNs). Contrairement au navigateur, Apple lit ce qu'on
// lui confie : le nom de la session, la commande demandée ou la question voyagent donc scellés d'une clé que
// l'iPhone a tirée et donnée à HUD ; l'alerte en clair ne dit que « un agent ». L'extension de l'app l'ouvre.
//
// Le réglage (clé du compte développeur, identifiants) vit dans « apns.json » du dossier de données, jamais
// dans le dépôt. Sans lui, rien n'est envoyé.
import { createCipheriv, createPrivateKey, randomBytes, sign } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { connect, type ClientHttp2Session } from "node:http2";
import { join } from "node:path";

export type ApnsConfig = { keyFile: string; keyId: string; teamId: string; topic: string };
export type ApnsRequest = { deviceToken: string; sandbox: boolean; topic: string; collapseId: string; jwt: string; payload: object };
export type ApnsResult = "ok" | "gone" | "failed";
export type ApnsTransport = (r: ApnsRequest) => Promise<ApnsResult>;

export function loadApns(dir: string): ApnsConfig | null {
  const file = join(dir, "apns.json");
  if (!existsSync(file)) return null;
  try {
    const c = JSON.parse(readFileSync(file, "utf8"));
    if ([c.keyFile, c.keyId, c.teamId, c.topic].every((v) => typeof v === "string" && v) && existsSync(c.keyFile)) return c;
  } catch {
    /* illisible : comme absent */
  }
  return null;
}

const part = (o: object) => Buffer.from(JSON.stringify(o)).toString("base64url");

export function apnsJwt(c: ApnsConfig, now: number = Date.now()): string {
  const unsigned = part({ alg: "ES256", kid: c.keyId }) + "." + part({ iss: c.teamId, iat: Math.floor(now / 1000) });
  const sig = sign("sha256", Buffer.from(unsigned), { key: createPrivateKey(readFileSync(c.keyFile)), dsaEncoding: "ieee-p1363" });
  return `${unsigned}.${sig.toString("base64url")}`;
}

/** AES-256-GCM, rangé « nonce, chiffré, sceau » : la forme que CryptoKit ouvre d'un coup. */
export function seal(content: object, key: string, iv: Buffer = randomBytes(12)): string {
  const c = createCipheriv("aes-256-gcm", Buffer.from(key, "base64url"), iv);
  const body = Buffer.concat([c.update(JSON.stringify(content), "utf8"), c.final()]);
  return Buffer.concat([iv, body, c.getAuthTag()]).toString("base64");
}

export function checkDevice(input: unknown): { endpoint: string; p256dh: string; auth: string } {
  const d = input as { token?: unknown; key?: unknown; sandbox?: unknown } | null;
  if (typeof d?.token !== "string" || !/^[0-9a-f]{64,200}$/i.test(d.token)) throw new Error("jeton d'appareil illisible");
  if (typeof d.key !== "string" || Buffer.from(d.key, "base64url").length !== 32) throw new Error("clé d'appareil illisible");
  return { endpoint: "apns:" + d.token.toLowerCase(), p256dh: d.key, auth: d.sandbox === true ? "sandbox" : "production" };
}

/** L'envoi réel : une liaison HTTP/2 par hôte, gardée tant qu'elle sert. */
export function http2Transport(): ApnsTransport {
  const open = new Map<string, ClientHttp2Session>();
  const session = (host: string): ClientHttp2Session => {
    const have = open.get(host);
    if (have && !have.closed && !have.destroyed) return have;
    const s = connect(host);
    s.on("error", () => s.destroy());
    s.on("close", () => open.delete(host));
    s.setTimeout(10 * 60_000, () => s.close());
    s.unref();
    open.set(host, s);
    return s;
  };
  return (r) =>
    new Promise((resolve) => {
      try {
        const req = session(r.sandbox ? "https://api.sandbox.push.apple.com" : "https://api.push.apple.com").request({
          ":method": "POST",
          ":path": "/3/device/" + r.deviceToken,
          authorization: "bearer " + r.jwt,
          "apns-topic": r.topic,
          "apns-push-type": "alert",
          "apns-priority": "10",
          "apns-expiration": String(Math.floor(Date.now() / 1000) + 3600),
          "apns-collapse-id": r.collapseId.slice(0, 64),
        });
        let status = 0;
        let body = "";
        req.setTimeout(10_000, () => (req.close(), resolve("failed")));
        req.on("response", (h) => (status = Number(h[":status"])));
        req.on("data", (d) => (body += d));
        req.on("end", () => resolve(status === 200 ? "ok" : status === 410 || body.includes("BadDeviceToken") ? "gone" : "failed"));
        req.on("error", () => resolve("failed"));
        req.end(JSON.stringify(r.payload));
      } catch {
        resolve("failed");
      }
    });
}
