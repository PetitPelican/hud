// Comment le relais atteint un poste distant : en direct, ou par le passage HTTP du réseau privé pour les seuls postes
// qui le demandent (HTTP et WebSocket). Rien d'autre de HUD n'y passe.
import { Agent as AgentHttp, request as demandeHttp, type IncomingMessage } from "node:http";
import { Agent as AgentHttps, request as demandeHttps } from "node:https";
import { connect as connecterTcp, isIP, type Socket } from "node:net";
import type { Duplex } from "node:stream";
import { connect as connecterTls } from "node:tls";
import type { RemoteHostSecret } from "./hosts.ts";
import type { ReseauPrive } from "./reseau-prive.ts";
import type { CauseReseau } from "../../../packages/protocol/src/reseau.ts";

export class ErreurReseau extends Error {
  readonly cause_reseau: CauseReseau;
  constructor(cause: CauseReseau, message: string) {
    super(message);
    this.cause_reseau = cause;
  }
}

export const MESSAGES: Record<CauseReseau, string> = {
  "reseau-eteint": "réseau privé non connecté : allume-le dans Réglages, Accès distant",
  "hors-ligne": "poste hors ligne sur le réseau privé : vérifie qu'il est allumé et connecté au même réseau",
  "non-publie": "le poste répond sur le réseau privé mais HUD n'y est pas publié : sur ce poste, lance HUD puis `tailscale serve --bg 4400`",
  muet: "le poste est en ligne sur le réseau privé mais HUD n'y répond pas à temps : le poste peut être en veille, ou une règle du réseau ou un pare-feu bloque la connexion",
};

/** Rien n'est revenu dans le délai, à la différence d'un refus : le code de Node, le nom d'un signal, ou les mots de `ws`. */
export function tropLong(e: unknown): boolean {
  const { name, code, message, cause } = (e ?? {}) as { name?: string; code?: string; message?: string; cause?: unknown };
  if (name === "TimeoutError" || code === "ETIMEDOUT" || code === "UND_ERR_CONNECT_TIMEOUT") return true;
  return message === "Opening handshake has timed out" || (cause !== undefined && cause !== e && tropLong(cause));
}

/**
 * Un tunnel CONNECT à travers le passage local, puis TLS si l'adresse le demande. Le délai court jusqu'à la poignée
 * TLS comprise, et la demande abandonnée emporte la connexion : un poste muet ne la garde pas ouverte.
 */
function tunnel(portMandataire: number, hote: string, port: number, tls: boolean, signal?: AbortSignal): Promise<Duplex> {
  const cible = `${isIP(hote) === 6 ? `[${hote}]` : hote}:${port}`;
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(signal.reason);
    const s: Socket = connecterTcp(portMandataire, "127.0.0.1");
    let recu = Buffer.alloc(0);
    const finir = () => {
      clearTimeout(delai);
      signal?.removeEventListener("abort", abandonner);
    };
    const rater = (m: string, code?: string) => (finir(), s.destroy(), reject(Object.assign(new Error(m), code ? { code } : {})));
    const reussir = (flux: Duplex) => (finir(), resolve(flux));
    const abandonner = () => (finir(), s.destroy(), reject(signal!.reason));
    const delai = setTimeout(() => rater("pas de réponse à travers le réseau privé", "ETIMEDOUT"), 8000);
    signal?.addEventListener("abort", abandonner, { once: true });
    s.once("error", (e) => rater(e.message));
    s.once("connect", () => s.write(`CONNECT ${cible} HTTP/1.1\r\nHost: ${cible}\r\n\r\n`));
    const lire = (bloc: Buffer) => {
      recu = Buffer.concat([recu, bloc]);
      const fin = recu.indexOf("\r\n\r\n");
      if (fin < 0) return recu.length > 16_384 ? void rater("réponse illisible du passage") : undefined;
      s.off("data", lire);
      const statut = recu.subarray(0, recu.indexOf("\r\n")).toString();
      if (!/^HTTP\/1\.[01] 200\b/.test(statut)) return void rater(`le réseau privé n'atteint pas ce poste (${statut.slice(9)})`);
      // En HTTP comme en TLS, c'est nous qui parlons les premiers : rien ne doit suivre la réponse du passage.
      if (recu.length > fin + 4) return void rater("réponse illisible du passage");
      if (!tls) return void reussir(s);
      const t = connecterTls({ socket: s, ...(isIP(hote) ? {} : { servername: hote }), host: hote });
      t.once("secureConnect", () => reussir(t));
      t.once("error", (e) => rater(e.message));
    };
    s.on("data", lire);
  });
}

type Options = { host?: string | null; hostname?: string | null; port?: number | string | null };
type Suite = (e: Error | null, s?: Duplex) => void;

/** Un agent HTTP(S) dont chaque connexion passe par le tunnel. */
export function agentMandataire(portMandataire: number, url: string, signal?: AbortSignal): AgentHttp {
  const tls = /^(https|wss):/i.test(url);
  const agent = tls ? new AgentHttps() : new AgentHttp();
  (agent as unknown as { createConnection: (o: Options, suite: Suite) => void }).createConnection = (o, suite) => {
    tunnel(portMandataire, String(o.hostname || o.host), Number(o.port) || (tls ? 443 : 80), tls, signal).then(
      (s) => suite(null, s),
      (e: Error) => suite(e),
    );
  };
  return agent;
}

/** `fetch` par le passage : mêmes en-têtes et même réponse, sans jamais suivre un renvoi. */
export function fetchParMandataire(portMandataire: number, url: string, init: RequestInit): Promise<Response> {
  const demander = url.startsWith("https:") ? demandeHttps : demandeHttp;
  return new Promise((resolve, reject) => {
    const req = demander(url, { method: init.method ?? "GET", headers: init.headers as Record<string, string>, agent: agentMandataire(portMandataire, url, init.signal ?? undefined), signal: init.signal ?? undefined });
    req.on("response", (res: IncomingMessage) => {
      const blocs: Buffer[] = [];
      res.on("data", (b: Buffer) => blocs.push(b));
      res.on("error", reject);
      res.on("end", () => {
        const entetes = new Headers();
        for (let i = 0; i < res.rawHeaders.length; i += 2) entetes.append(res.rawHeaders[i]!, res.rawHeaders[i + 1]!);
        const vide = [101, 204, 205, 304].includes(res.statusCode!);
        resolve(new Response(vide ? null : Buffer.concat(blocs), { status: res.statusCode!, headers: entetes }));
      });
    });
    req.on("error", reject);
    req.end(typeof init.body === "string" ? init.body : undefined);
  });
}

export class AccesReseau {
  private readonly reseau: ReseauPrive | null;
  constructor(reseau: ReseauPrive | null) {
    this.reseau = reseau;
  }

  /** Le port du passage pour ce poste ; `null` : en direct. */
  async mandataire(h: RemoteHostSecret): Promise<number | null> {
    if (!h.reseauPrive) return null;
    const p = (await this.reseau?.passage()) ?? { type: "ferme" as const };
    if (p.type === "ferme") throw new ErreurReseau("reseau-eteint", MESSAGES["reseau-eteint"]);
    return p.type === "mandataire" ? p.port : null;
  }

  /** La cause d'un échec sur un poste du réseau privé, demandée au réseau lui-même. */
  async expliquer(h: RemoteHostSecret, e: Error, ouverture = true): Promise<Error> {
    if (!h.reseauPrive || e instanceof ErreurReseau || !this.reseau) return e;
    let enLigne: boolean;
    try {
      enLigne = await this.reseau.enLigne(new URL(h.url).hostname);
    } catch {
      return e; // l'état du réseau ne se lit pas : l'erreur d'origine dit plus vrai qu'une cause devinée
    }
    // Un poste en ligne qui tarde sur une demande, HUD déjà ouvert : lent, pas « non publié ».
    if (enLigne && !ouverture && (tropLong(e) || e.name === "AbortError")) return e;
    const cause: CauseReseau = !enLigne ? "hors-ligne" : tropLong(e) ? "muet" : "non-publie";
    return new ErreurReseau(cause, `${MESSAGES[cause]} (${e.message})`);
  }

  protected async joindre(h: RemoteHostSecret, url: string, init: RequestInit): Promise<Response> {
    const port = await this.mandataire(h);
    return port === null ? fetch(url, init) : fetchParMandataire(port, url, init);
  }

  /**
   * Tailscale publie HUD en HTTPS sans port, mais on tape volontiers le port local (`:4400`). Si HUD répond à la même
   * machine, à cette adresse-là, elle est rendue. La question part sans jeton ni accès.
   */
  async adressePubliee(h: RemoteHostSecret): Promise<string | null> {
    const u = new URL(h.url);
    const url = `https://${u.hostname}`;
    if (!h.reseauPrive || !u.hostname.endsWith(".ts.net") || u.origin === url) return null;
    try {
      const r = await this.joindre(h, `${url}/api/health`, { redirect: "manual", signal: AbortSignal.timeout(5000) });
      const dit = r.ok ? ((await r.json()) as { name?: unknown } | null) : null;
      return dit?.name === "agent-cockpit" ? url : null;
    } catch {
      return null; // rien n'y répond : la cause d'origine reste la bonne
    }
  }

  async fetch(h: RemoteHostSecret, url: string, init: RequestInit): Promise<Response> {
    try {
      return await this.joindre(h, url, init);
    } catch (e) {
      throw await this.expliquer(h, e as Error, url === `${h.url}/api/login`);
    }
  }
}
