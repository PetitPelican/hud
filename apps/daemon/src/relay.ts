// Le relais : ce qui laisse un agent parler aux sessions de sa famille (sa mère,
// ses filles, ses sœurs) et en lancer de nouvelles. Chaque agent reçoit un jeton
// à lui, tiré du jeton du service et de l'identifiant de sa session : il ne
// vaut que pour le relais, et que pour cette session.
import { createHmac, timingSafeEqual } from "node:crypto";
import { join } from "node:path";

export function relayToken(secret: string, sessionId: string): string {
  return createHmac("sha256", secret).update("relais:" + sessionId).digest("hex");
}

export function relayTokenOk(secret: string, sessionId: string, given: string): boolean {
  const want = Buffer.from(relayToken(secret, sessionId));
  const got = Buffer.from(given);
  return want.length === got.length && timingSafeEqual(want, got);
}

/** Le programme du serveur d'outils que chaque agent lance. */
export const RELAY_SCRIPT = join(import.meta.dirname, "relay-mcp.ts");

/** D'où vient un message que l'humain n'a pas écrit : une autre session. */
export type From = { id: string; title: string; kind: "report" | "message" };

/** Le texte tel que l'agent le reçoit : balisé, pour qu'il sache qui parle. */
export function wrapFor(from: From, text: string): string {
  const tag = from.kind === "report" ? "rapport-de-session" : "message-de-session";
  const name = from.title.replace(/["<>]/g, "");
  return `<${tag} nom="${name}" id="${from.id}">\n${text}\n</${tag}>`;
}
