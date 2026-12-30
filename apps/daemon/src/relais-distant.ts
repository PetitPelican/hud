// Le relais vers un autre poste HUD : l'écran d'ici parle au service de là-bas, sans jamais tenir son jeton.
// Trois règles (audit d'Archi, 28/12, M5 et M6) :
//   - seules les routes de l'écran passent ; l'arrêt du service, les postes, le relais des agents restent là-bas ;
//   - le jeton du poste ne sert qu'à ouvrir une connexion d'appareil, comme un téléphone ; c'est elle qui voyage ;
//   - ce qui revient n'est jamais une page de HUD : du JSON ou une image, sous une politique posée ici.
import type { FastifyInstance, FastifyRequest } from "fastify";
import type { WebSocket } from "ws";
import { WebSocket as WsClient } from "ws";
import { previewPolicy } from "./files.ts";
import { cfHeaders, hostWsUrl, type HostStore, type RemoteHostSecret } from "./hosts.ts";
import { AccesReseau, agentMandataire, ErreurReseau } from "./reseau-acces.ts";
import type { ReseauPrive } from "./reseau-prive.ts";
import type { CausePoste } from "../../../packages/protocol/src/reseau.ts";

/** Les familles de routes que l'écran demande à un poste distant (le premier morceau après « /api/ »). */
const RELAYEES = new Set([
  "account-profiles",
  "accounts",
  "agent-prefs",
  "benchmarks",
  "bootstrap",
  "context-policy",
  "dirs",
  "extras",
  "files",
  "git-repos",
  "harnais",
  "import",
  "pages",
  "prerequis",
  "reglages",
  "remote",
  "sauvegarde",
  "search",
  "sections",
  "sessions",
  "terminals",
  "usage",
]);

/** La liste des mots à ne jamais envoyer reste sur son poste : ni lue ni écrite d'ici (audit d'Archi, 29/12). */
const resteAuPoste = ([famille, sorte]: string[]) => famille === "sauvegarde" && sorte?.toLowerCase() === "mentions";

/** Familles qui ne se demandent à un autre poste qu'en lecture. */
const LECTURE_SEULE = new Set(["prerequis"]);

/** Le temps laissé au poste pour ouvrir le fil, comme à la connexion. */
const DELAI_FIL = 10_000;

const IMAGES = new Set(["image/png", "image/jpeg", "image/gif", "image/webp"]);

/**
 * Le chemin demandé après `prefixe` morceaux, réécrit proprement ; `null` s'il est mal écrit ou s'il remonte (« .. »,
 * même encodé : l'adresse serait résolue ailleurs que là où on l'a contrôlée).
 */
export function cheminRelaye(url: string, prefixe: number): string[] | null {
  const morceaux = url.split("?")[0]!.split("/").slice(prefixe + 1);
  const out: string[] = [];
  for (const m of morceaux) {
    let clair: string;
    try {
      clair = decodeURIComponent(m);
    } catch {
      return null;
    }
    if (!clair || clair === "." || clair === ".." || /[/\\\0]/.test(clair)) return null;
    out.push(clair);
  }
  return out.length ? out : null;
}

export class RefusPoste extends Error {
  readonly code: CausePoste;
  constructor(code: CausePoste, message: string) {
    super(message);
    this.code = code;
  }
}
export const causeDe = (e: unknown): CausePoste => (e instanceof RefusPoste ? e.code : e instanceof ErreurReseau ? e.cause_reseau : "injoignable");
/** Le fil d'un poste qui refuse son jeton se ferme avec ce code : inutile de réessayer, il faut un autre jeton. */
export const JETON_REFUSE = 4403;

/**
 * Une réponse qui n'est pas de HUD. Un accès protégé renvoie vers sa page de connexion ou refuse par la sienne ;
 * une passerelle dit que la machine derrière elle ne répond pas (502 à 504, 520 à 530).
 */
export function causeReponse(statut: number): CausePoste {
  if ((statut >= 300 && statut < 400) || statut === 401 || statut === 403) return "acces";
  return (statut >= 502 && statut <= 504) || (statut >= 520 && statut <= 530) ? "injoignable" : "autre";
}

const adresse = (morceaux: string[]) => morceaux.map(encodeURIComponent).join("/");
const genre = (r: Response) => (r.headers.get("content-type") ?? "").split(";")[0]!.trim().toLowerCase();

/** Une connexion ouverte : sa clé, et l'adresse où le poste a répondu. */
export type Ouverte = { cle: string; url: string };

/** Les connexions d'appareil ouvertes sur les postes distants, une par poste, en mémoire. */
export class ConnexionsDistantes {
  private ouvertes = new Map<string, Promise<Ouverte>>();
  private cle = (h: RemoteHostSecret) => `${h.id} ${h.url}`;
  readonly acces: AccesReseau;

  private readonly corriger: (id: string, url: string) => boolean;

  constructor(acces: AccesReseau = new AccesReseau(null), corriger: (id: string, url: string) => boolean = () => false) {
    this.acces = acces;
    this.corriger = corriger;
  }

  /** La connexion en cours, ouverte au besoin ; plusieurs demandes à la fois n'en ouvrent qu'une. */
  prendre(h: RemoteHostSecret): Promise<Ouverte> {
    const cle = this.cle(h);
    const deja = this.ouvertes.get(cle);
    if (deja) return deja;
    const p = this.ouvrir(h);
    this.ouvertes.set(cle, p);
    p.then(
      (o) => {
        // L'adresse a été corrigée : la connexion se retrouve sous la nouvelle.
        if (o.url === h.url || this.ouvertes.get(cle) !== p) return;
        this.ouvertes.delete(cle);
        this.ouvertes.set(this.cle({ ...h, url: o.url }), p);
      },
      () => this.oublier(p),
    );
    return p;
  }

  /** La cause d'une réponse qui n'est pas celle attendue : la même pour une demande, un essai ou le fil. */
  async causeDeReponse(h: RemoteHostSecret, statut: number, deHud: boolean): Promise<CausePoste> {
    if (deHud) return statut === 401 ? "jeton" : "autre";
    const cause = causeReponse(statut);
    // Sur le réseau privé, une passerelle sans HUD derrière veut dire « non publié », si le poste est en ligne.
    return cause === "injoignable" ? causeDe(await this.acces.expliquer(h, new RefusPoste(cause, ""))) : cause;
  }

  /** Essaie un accès changé ; accepté, sa connexion remplace celle d'avant. */
  async essayer(h: RemoteHostSecret): Promise<void> {
    const o = await this.ouvrir(h);
    await this.fermer(h);
    this.ouvertes.set(this.cle({ ...h, url: o.url }), Promise.resolve(o));
  }

  /** Celle-ci ne vaut plus rien (expirée, fermée là-bas) : la suivante sera neuve. */
  oublier(p: Promise<Ouverte>): void {
    for (const [cle, q] of this.ouvertes) if (q === p) this.ouvertes.delete(cle);
  }

  /** Fermer là-bas ce qu'on y a ouvert ; un poste éteint la laissera expirer. */
  async fermer(h: RemoteHostSecret): Promise<void> {
    const p = this.ouvertes.get(this.cle(h));
    if (!p) return;
    this.ouvertes.delete(this.cle(h));
    try {
      const { cle, url } = await p;
      await this.acces.fetch(h, `${url}/api/logout`, { method: "POST", headers: { ...cfHeaders(h), authorization: `Bearer ${cle}` }, redirect: "manual", signal: AbortSignal.timeout(3000) });
    } catch {
      /* poste injoignable : la connexion expire d'elle-même */
    }
  }

  /** Ouvre le poste ; « non publié » à une adresse avec un port, on le cherche à son adresse publiée, et elle est gardée. */
  private async ouvrir(h: RemoteHostSecret): Promise<Ouverte> {
    try {
      return { cle: await this.connecter(h), url: h.url };
    } catch (e) {
      const url = causeDe(e) === "non-publie" ? await this.acces.adressePubliee(h) : null;
      if (!url) throw e;
      const cle = await this.connecter({ ...h, url });
      // La connexion est bonne : une liste de postes illisible ne la rend pas « injoignable », l'adresse sera recherchée.
      try {
        this.corriger(h.id, url);
      } catch (e) {
        console.warn(`adresse du poste « ${h.name} » trouvée mais pas gardée : ${(e as Error).message}`);
      }
      return { cle, url };
    }
  }

  private async connecter(h: RemoteHostSecret): Promise<string> {
    const r = await this.acces.fetch(h, `${h.url}/api/login`, {
      method: "POST",
      headers: { ...cfHeaders(h), "content-type": "application/json" },
      body: JSON.stringify({ token: h.token }),
      redirect: "manual",
      signal: AbortSignal.timeout(10_000),
    });
    if (r.status === 401 && genre(r) === "application/json") throw new RefusPoste("jeton", "le jeton de ce poste n'est plus le bon");
    const m = r.ok ? /^cockpit_token=([^;]+)/.exec(r.headers.getSetCookie().find((c) => c.startsWith("cockpit_token=")) ?? "") : null;
    if (!m) {
      // HUD répond en JSON : un refus de sa part n'est pas celui d'un accès protégé.
      const dit = genre(r) === "application/json" ? ((await r.json().catch(() => null)) as { error?: unknown } | null)?.error : undefined;
      if (typeof dit === "string") throw new RefusPoste("autre", dit);
      const refus = new RefusPoste(causeReponse(r.status), `ce n'est pas un HUD qui répond à cette adresse (HTTP ${r.status})`);
      // Sur le réseau privé, une réponse qui n'est ni de HUD ni d'un gardien : HUD n'y est pas publié.
      throw refus.code === "acces" ? refus : await this.acces.expliquer(h, refus);
    }
    return decodeURIComponent(m[1]!);
  }

  /** Une demande au poste, sous sa connexion ; refusée, elle est refaite une fois sous une connexion neuve. */
  async demander(h: RemoteHostSecret, chemin: string, init: { method?: string; headers?: Record<string, string>; body?: string; delai: number }): Promise<Response> {
    for (let essai = 0; ; essai++) {
      const p = this.prendre(h);
      const { cle, url } = await p;
      const r = await this.acces.fetch({ ...h, url }, url + chemin, {
        method: init.method ?? "GET",
        headers: { ...init.headers, ...cfHeaders(h), authorization: `Bearer ${cle}` },
        body: init.body,
        redirect: "manual", // un renvoi emporterait les en-têtes d'accès vers une autre adresse
        signal: AbortSignal.timeout(init.delai),
      });
      if (r.status !== 401 || essai) return r;
      this.oublier(p);
      await r.body?.cancel();
    }
  }
}

export function monterRelais(app: FastifyInstance, hosts: HostStore, suivreFil: (ws: WebSocket, req: FastifyRequest) => void, reseau: ReseauPrive | null = null): ConnexionsDistantes {
  const connexions = new ConnexionsDistantes(new AccesReseau(reseau), (id, url) => hosts.corrigerAdresse(id, url));

  app.all("/api/host/:hid/*", async (req, reply) => {
    const h = hosts.get((req.params as { hid: string }).hid);
    if (!h) return reply.code(404).send({ error: "poste distant inconnu" });
    const morceaux = cheminRelaye(req.url, 3);
    if (!morceaux || !RELAYEES.has(morceaux[0]!) || resteAuPoste(morceaux) || (LECTURE_SEULE.has(morceaux[0]!) && req.method !== "GET")) return reply.code(403).send({ error: "cette action ne se fait pas à distance" });
    const q = req.url.indexOf("?");
    const method = req.method.toUpperCase();
    const headers: Record<string, string> = {};
    let body: string | undefined;
    if (method !== "GET" && method !== "HEAD" && req.body !== undefined && req.body !== null) {
      body = typeof req.body === "string" ? req.body : JSON.stringify(req.body);
      headers["content-type"] = "application/json";
    }
    let amont: Response;
    let octets: Buffer;
    try {
      amont = await connexions.demander(h, `/api/${adresse(morceaux)}${q >= 0 ? req.url.slice(q) : ""}`, { method, headers, body, delai: 30_000 });
      octets = Buffer.from(await amont.arrayBuffer());
    } catch (e) {
      return reply.code(502).send({ error: `poste distant « ${h.name} » injoignable : ${(e as Error).message}`, cause: causeDe(e) });
    }
    reply.header("x-content-type-options", "nosniff").header("content-security-policy", "default-src 'none'; sandbox").header("cache-control", "no-store");
    const type = genre(amont);
    if (amont.ok && IMAGES.has(type)) return reply.code(amont.status).header("content-type", type).header("cache-control", "private, max-age=86400").send(octets);
    // 401 ne veut dire qu'une chose à l'écran : sa connexion à CE service est finie. Celui de là-bas se dit autrement.
    if (amont.status === 401 && type === "application/json") return reply.code(502).send({ error: `poste distant « ${h.name} » : connexion refusée`, cause: "jeton" });
    if (type === "application/json") return reply.code(amont.status).header("content-type", "application/json; charset=utf-8").send(octets);
    if (!octets.length && amont.status === 204) return reply.code(204).send();
    // Une page de connexion, un renvoi, une erreur de tunnel : jamais montré dans HUD.
    return reply.code(502).send({ error: `réponse inattendue du poste distant « ${h.name} » (HTTP ${amont.status})`, cause: await connexions.causeDeReponse(h, amont.status, false) });
  });

  // Un aperçu du poste distant (image, page, PDF) : même isolement que ceux d'ici, écrit ici et non repris de là-bas.
  app.get("/host-preview/:hid/*", async (req, reply) => {
    const h = hosts.get((req.params as { hid: string }).hid);
    const morceaux = cheminRelaye(req.url, 2);
    if (!h || !morceaux) return reply.code(404).type("text/plain; charset=utf-8").send("absent");
    let amont: Response;
    let octets: Buffer;
    try {
      // Le jeton de l'aperçu est dans l'adresse : rien d'autre n'est envoyé.
      amont = await connexions.acces.fetch(h, `${h.url}/preview/${adresse(morceaux)}`, { headers: cfHeaders(h), redirect: "manual", signal: AbortSignal.timeout(20_000) });
      octets = Buffer.from(await amont.arrayBuffer());
    } catch {
      return reply.code(502).type("text/plain; charset=utf-8").send("poste distant injoignable");
    }
    const type = genre(amont);
    const secure = req.protocol === "https" || req.headers["x-forwarded-proto"] === "https";
    reply
      .header("content-type", amont.ok ? amont.headers.get("content-type") || "application/octet-stream" : "text/plain; charset=utf-8")
      .header("x-content-type-options", "nosniff")
      .header("cache-control", "no-store")
      .header("referrer-policy", "no-referrer")
      .header("access-control-allow-origin", "*");
    if (!amont.ok || type !== "application/pdf") reply.header("content-security-policy", previewPolicy(`${secure ? "https" : "http"}://${req.headers.host}`));
    return reply.code(amont.status >= 300 && amont.status < 400 ? 502 : amont.status).send(amont.ok ? octets : "absent");
  });

  // Le fil en direct du poste distant.
  app.get("/ws/host/:hid", { websocket: true }, (client: WebSocket, req) => {
    suivreFil(client, req);
    const h = hosts.get((req.params as { hid: string }).hid);
    if (!h) return client.close(1008, "poste distant inconnu");
    let amont: WsClient | null = null;
    const attente: string[] = [];
    client.on("message", (data, isBinary) => {
      const m = isBinary ? data : data.toString();
      if (amont?.readyState === 1) amont.send(m);
      else if (typeof m === "string" && attente.length < 100) attente.push(m);
    });
    client.on("close", () => amont?.terminate());
    const finir = (code: number, raison = "") => client.readyState === 1 && client.close(code, raison);

    // Le motif de fermeture est le code de la cause, le même qu'en HTTP.
    const refuser = (cause: CausePoste) => finir(cause === "jeton" ? JETON_REFUSE : 1011, cause);
    const echec = (e: unknown) => refuser(causeDe(e));
    const ouvrir = async (essai: number) => {
      const p = connexions.prendre(h);
      const { cle, url } = await p;
      const wsUrl = hostWsUrl({ ...h, url });
      if (client.readyState !== 1) return;
      const port = await connexions.acces.mandataire(h);
      if (client.readyState !== 1) return;
      const agent = port === null ? undefined : agentMandataire(port, wsUrl);
      const ws = new WsClient(wsUrl, { headers: { ...cfHeaders(h), authorization: `Bearer ${cle}` }, maxPayload: 32 * 1024 * 1024, handshakeTimeout: DELAI_FIL, ...(agent ? { agent } : {}) });
      amont = ws;
      let refuse = false;
      ws.on("unexpected-response", (_r, res) => {
        refuse = true;
        const deHud = (res.headers["content-type"] ?? "").startsWith("application/json");
        ws.terminate();
        if (res.statusCode !== 401 || essai) return void connexions.causeDeReponse(h, res.statusCode!, deHud).then(refuser, echec);
        connexions.oublier(p);
        ouvrir(1).catch(echec);
      });
      ws.on("open", () => {
        for (const m of attente.splice(0)) ws.send(m);
      });
      ws.on("message", (data, isBinary) => {
        if (client.readyState === 1) client.send(isBinary ? data : data.toString());
      });
      let ouvert = false;
      ws.on("open", () => (ouvert = true));
      ws.on("close", (code) => {
        // Jamais ouvert : `error` dit pourquoi.
        if (refuse || !ouvert) return;
        // 4401 : la connexion ouverte là-bas est finie, pas celle de cet écran ici. Il revient, sous une neuve.
        if (code === 4401) {
          connexions.oublier(p);
          return finir(1012, "connexion au poste distant à refaire");
        }
        finir([1005, 1006, 1015].includes(code) || code < 1000 || code >= 5000 ? 1011 : code);
      });
      ws.on("error", (e) => {
        if (!refuse) void connexions.acces.expliquer(h, e).then(echec, echec);
      });
    };
    ouvrir(0).catch(echec);
  });

  return connexions;
}
