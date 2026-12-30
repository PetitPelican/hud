// Le relais d'un poste du réseau privé, à travers un faux passage CONNECT et vers un vrai second service, WebSocket
// compris. Le nom du poste ne se résout pas : arriver là-bas prouve qu'on est passé par le passage.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { connect, type AddressInfo, type Socket } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { fichierPort } from "../src/config.ts";
import type { FastifyInstance } from "fastify";
import { WebSocket } from "ws";
import { HostStore, type RemoteHostSecret } from "../src/hosts.ts";
import { causeDe, ConnexionsDistantes } from "../src/relais-distant.ts";
import { AccesReseau, ErreurReseau, fetchParMandataire } from "../src/reseau-acces.ts";
import type { ReseauPrive, Passage } from "../src/reseau-prive.ts";
import { buildServer } from "../src/server.ts";
import { SessionManager } from "../src/sessions.ts";
import { Store } from "../src/store.ts";

const ICI = "jeton-d-ici-0123456789abcdef";
const LABAS = "jeton-de-la-bas-0123456789abcdef";
const NOM = "bureau.essai.ts.net";
const racine = mkdtempSync(join(tmpdir(), "hud-reseau-relais-"));
const auth = { authorization: "Bearer " + ICI };

let etatPassage: Passage = { type: "ferme" };
let enLigne = true;
let refuser = false;
const tunnels: string[] = [];
const fauxReseau = { passage: async () => etatPassage, enLigne: async () => enLigne, etat: () => ({ plateforme: "windows", portHud: 0, phase: "eteint" }), eteindre: async () => {} } as unknown as ReseauPrive;

async function poste(nom: string, token: string, reseauPrive?: ReseauPrive) {
  const dir = join(racine, nom);
  mkdirSync(dir, { recursive: true });
  const store = new Store(":memory:");
  const mgr = new SessionManager(store, { roots: [dir], attachmentsDir: join(dir, "pj"), command: () => ({ ok: false, reason: "essai" }) });
  const app: FastifyInstance = await buildServer({ config: { dataDir: dir, host: "127.0.0.1", port: 0, token, roots: [dir], webDir: null, allowedHosts: [] }, manager: mgr, providers: () => [], ...(reseauPrive ? { reseauPrive } : {}) });
  await app.listen({ host: "127.0.0.1", port: 0 });
  const port = (app.server.address() as AddressInfo).port;
  return { app, port, base: `http://127.0.0.1:${port}`, fermer: async () => (await app.close(), await mgr.shutdown(), store.close()) };
}

let ici: Awaited<ReturnType<typeof poste>>;
let labas: Awaited<ReturnType<typeof poste>>;
let passage: Server;
const prises = new Set<Socket>();
let prive: string;
let direct: string;

before(async () => {
  [ici, labas] = await Promise.all([poste("ici", ICI, fauxReseau), poste("labas", LABAS)]);
  passage = createServer();
  passage.on("connect", (req, client: Socket) => {
    tunnels.push(req.url!);
    if (refuser) return void client.end("HTTP/1.1 500 connexion refusee\r\n\r\n");
    const amont = connect(Number(req.url!.split(":")[1]), "127.0.0.1", () => {
      client.write("HTTP/1.1 200 OK\r\n\r\n");
      amont.pipe(client).pipe(amont);
    });
    for (const s of [client, amont]) prises.add(s), s.on("error", () => (client.destroy(), amont.destroy()));
  });
  await new Promise<void>((r) => passage.listen(0, "127.0.0.1", r));
  const hosts = new HostStore(join(racine, "ici"));
  prive = hosts.add({ name: "Bureau", url: `http://${NOM}:${labas.port}`, token: LABAS, reseauPrive: true }).id;
  direct = hosts.add({ name: "Direct", url: labas.base, token: LABAS }).id;
});
after(async () => {
  for (const s of prises) s.destroy();
  passage.close();
  await Promise.all([ici.fermer(), labas.fermer()]);
  rmSync(racine, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
});

const ouvrirReseau = () => (etatPassage = { type: "mandataire", port: (passage.address() as AddressInfo).port });
const tester = async (id: string) => (await (await fetch(`${ici.base}/api/hosts/${id}/test`, { method: "POST", headers: auth })).json()) as { ok: boolean; cause?: string; error?: string };

test("réseau éteint : jamais de passage en direct, et c'est dit", async () => {
  etatPassage = { type: "ferme" };
  const r = await tester(prive);
  assert.equal(r.cause, "reseau-eteint");
  const h = await fetch(`${ici.base}/api/host/${prive}/bootstrap`, { headers: auth });
  assert.equal(h.status, 502);
  assert.equal(((await h.json()) as { cause: string }).cause, "reseau-eteint");
  assert.equal(tunnels.length, 0);
});

test("seul le poste qui le demande passe par le passage, HTTP compris la connexion", async () => {
  ouvrirReseau();
  assert.equal((await tester(direct)).ok, true);
  assert.equal(tunnels.length, 0);
  assert.equal((await tester(prive)).ok, true);
  const r = await fetch(`${ici.base}/api/host/${prive}/bootstrap`, { headers: auth });
  assert.equal(r.status, 200);
  assert.ok(tunnels.length >= 1);
  assert.ok(tunnels.every((t) => t === `${NOM}:${labas.port}`));
});

test("le fil en direct (WebSocket) passe aussi par le passage", async () => {
  ouvrirReseau();
  const avant = tunnels.length;
  const ws = new WebSocket(`ws://127.0.0.1:${ici.port}/ws/host/${prive}`, { headers: auth });
  const message = await new Promise<{ type: string }>((resolve, reject) => {
    ws.once("message", (d) => resolve(JSON.parse(d.toString())));
    ws.once("close", (c) => reject(new Error(`fermé ${c}`)));
  });
  assert.equal(message.type, "sessions");
  assert.ok(tunnels.length > avant);
  ws.close();
});

test("poste hors ligne et HUD non publié : deux causes, deux messages", async () => {
  ouvrirReseau();
  refuser = true;
  try {
    enLigne = false;
    const a = await tester(prive);
    assert.equal(a.cause, "hors-ligne");
    enLigne = true;
    const b = await tester(prive);
    assert.equal(b.cause, "non-publie");
    assert.match(b.error!, /tailscale serve/);
  } finally {
    refuser = false;
  }
});

test("le choix se change sur un poste enregistré", async () => {
  const changer = async (v: unknown) => fetch(`${ici.base}/api/hosts/${direct}`, { method: "PATCH", headers: { ...auth, "content-type": "application/json" }, body: JSON.stringify({ reseauPrive: v }) });
  assert.equal((await changer("oui")).status, 400);
  const r = (await (await changer(true)).json()) as { hosts: { id: string; reseauPrive?: boolean }[] };
  assert.equal(r.hosts.find((h) => h.id === direct)!.reseauPrive, true);
  await changer(false);
});

test("l'interrupteur ne s'actionne pas à travers le relais", async () => {
  ouvrirReseau();
  assert.equal((await fetch(`${ici.base}/api/host/${direct}/reseau-prive`, { headers: auth })).status, 403);
});

test("une demande qui tarde sur un poste en ligne n'est pas dite « non publié »", async () => {
  const acces = new AccesReseau(fauxReseau);
  const h = { id: "x", name: "x", url: `http://${NOM}:4400`, token: LABAS, reseauPrive: true, createdAt: 0 };
  const lent = Object.assign(new Error("trop long"), { name: "TimeoutError" });
  enLigne = true;
  assert.equal(await acces.expliquer(h, lent, false), lent);
  assert.ok((await acces.expliquer(h, lent, true)) instanceof ErreurReseau);
  // À l'ouverture : rien n'est revenu, ce n'est pas un refus ; la cause peut être rangée dans l'erreur de `fetch`.
  const direct = new TypeError("fetch failed", { cause: Object.assign(new Error("connect"), { code: "UND_ERR_CONNECT_TIMEOUT" }) });
  const refuse = new TypeError("fetch failed", { cause: Object.assign(new Error("connect"), { code: "ECONNREFUSED" }) });
  for (const [e, cause] of [[lent, "muet"], [direct, "muet"], [refuse, "non-publie"]] as const) assert.equal(causeDe(await acces.expliquer(h, e, true)), cause);
  enLigne = false;
  assert.equal(causeDe(await acces.expliquer(h, lent, true)), "hors-ligne");
  enLigne = true;
});

// ── une liste de causes, la même pour les demandes et pour le fil ────────

/** Un faux poste derrière le passage : il accepte la connexion ou répond ce qu'on lui dit, et ferme tout fil. */
let repondre: (q: IncomingMessage, r: ServerResponse) => void = () => {};
const accepter = (r: ServerResponse) => void r.writeHead(200, { "set-cookie": "cockpit_token=appareil; Path=/", "content-type": "application/json" }).end("{}");
const page = (statut: number) => (_q: IncomingMessage, r: ServerResponse) => void r.writeHead(statut, { "content-type": "text/html" }).end("<h1>page</h1>");
const json = (statut: number, corps: object) => (_q: IncomingMessage, r: ServerResponse) => void r.writeHead(statut, { "content-type": "application/json" }).end(JSON.stringify(corps));
let n = 0;

async function faux<T>(essai: (port: number) => Promise<T>): Promise<T> {
  const s = createServer((q, r) => repondre(q, r));
  s.on("upgrade", (q, prise) => {
    // Le fil reçoit la même réponse que les demandes.
    let statut = 200;
    let type = "";
    const r = { writeHead: (c: number, e?: Record<string, string>) => ((statut = c), (type = e?.["content-type"] ?? ""), r), end: (corps = "") => prise.end(`HTTP/1.1 ${statut} x\r\ncontent-type: ${type}\r\nconnection: close\r\ncontent-length: ${Buffer.byteLength(corps)}\r\n\r\n${corps}`) };
    repondre(q, r as unknown as ServerResponse);
  });
  await new Promise<void>((r) => s.listen(0, "127.0.0.1", r));
  try {
    return await essai((s.address() as AddressInfo).port);
  } finally {
    s.closeAllConnections();
    s.close();
  }
}

const poser = (port: number, reseauPrive: boolean, token = LABAS) =>
  new HostStore(join(racine, "ici")).add({ name: `Cause ${++n}`, url: reseauPrive ? `http://${NOM}:${port}` : `http://127.0.0.1:${port}`, token, reseauPrive }).id;
const enHttp = async (id: string) => {
  const r = await fetch(`${ici.base}/api/host/${id}/bootstrap`, { headers: auth });
  return { statut: r.status, cause: ((await r.json()) as { cause?: string }).cause };
};
const surLeFil = (id: string) =>
  new Promise<{ code: number; cause: string }>((resolve) => {
    const ws = new WebSocket(`ws://127.0.0.1:${ici.port}/ws/host/${id}`, { headers: auth });
    ws.on("close", (code, motif) => resolve({ code, cause: String(motif) }));
  });
async function lesDeux(id: string, cause: string) {
  assert.deepEqual(await enHttp(id), { statut: 502, cause }, `HTTP ${cause}`);
  assert.deepEqual(await surLeFil(id), { code: cause === "jeton" ? 4403 : 1011, cause }, `fil ${cause}`);
  assert.equal((await tester(id)).cause, cause, `essai ${cause}`);
}

test("jeton, accès et autre : la même cause en HTTP et sur le fil", async () => {
  ouvrirReseau();
  for (const prive of [false, true]) {
    await faux(async (port) => {
      repondre = json(401, {});
      await lesDeux(poser(port, prive), "jeton");
      repondre = page(403);
      await lesDeux(poser(port, prive), "acces");
      repondre = json(403, { error: "nom d'hôte refusé" });
      await lesDeux(poser(port, prive), "autre");
    });
  }
});

test("injoignable : un poste hors du réseau privé qui ne répond pas", async () => {
  const port = await faux(async (p) => p);
  await lesDeux(poser(port, false), "injoignable");
});

test("réseau éteint, hors ligne, non publié : la même cause en HTTP et sur le fil", async () => {
  await faux(async (port) => {
    etatPassage = { type: "ferme" };
    await lesDeux(poser(port, true), "reseau-eteint");
    ouvrirReseau();
    refuser = true;
    try {
      enLigne = false;
      await lesDeux(poser(port, true), "hors-ligne");
      enLigne = true;
      await lesDeux(poser(port, true), "non-publie");
    } finally {
      refuser = false;
      enLigne = true;
    }
    // La passerelle répond, sans HUD derrière elle.
    repondre = page(502);
    await lesDeux(poser(port, true), "non-publie");
    // Une autre page : HUD n'est pas à cette adresse.
    repondre = page(404);
    await lesDeux(poser(port, true), "non-publie");
  });
});

test("une fois la connexion ouverte : la passerelle, le passage et le réseau qui tombent se disent pareil", async () => {
  ouvrirReseau();
  await faux(async (port) => {
    const id = poser(port, true);
    repondre = (q, r) => (q.url === "/api/login" ? accepter(r) : json(200, {})(q, r));
    assert.equal((await enHttp(id)).statut, 200);
    repondre = page(502);
    await lesDeux(id, "non-publie");
    refuser = true;
    try {
      enLigne = false;
      await lesDeux(id, "hors-ligne");
    } finally {
      refuser = false;
      enLigne = true;
    }
    etatPassage = { type: "ferme" };
    await lesDeux(id, "reseau-eteint");
  });
});

test("une seule route pour changer un poste : l'accès, le passage par le réseau privé, ou les deux", async () => {
  ouvrirReseau();
  const hosts = new HostStore(join(racine, "ici"));
  const id = hosts.add({ name: "Changer", url: labas.base, token: "jeton-d-avant-0123456789" }).id;
  const changer = async (corps: object) => {
    const r = await fetch(`${ici.base}/api/hosts/${id}`, { method: "PATCH", headers: { ...auth, "content-type": "application/json" }, body: JSON.stringify(corps) });
    return { statut: r.status, corps: (await r.json()) as { ok?: boolean; cause?: string } };
  };
  for (const mauvais of [{}, { token: "", cfClientId: "", cfClientSecret: "" }, { reseauPrive: true, nom: "x" }, { url: "http://ailleurs.invalid", reseauPrive: true }, { reseauPrive: "oui" }, { cfClientId: "seul", reseauPrive: true }])
    assert.equal((await changer(mauvais)).statut, 400, JSON.stringify(mauvais));
  assert.equal(hosts.get(id)!.reseauPrive, undefined);
  // Le passage seul : sans joindre le poste, dont le jeton est pourtant faux.
  assert.equal((await changer({ reseauPrive: true })).corps.ok, true);
  assert.equal(hosts.get(id)!.reseauPrive, true);
  await changer({ reseauPrive: false });
  // Les deux, refusés : rien n'est gardé.
  assert.equal((await changer({ token: "encore-faux-0123456789", reseauPrive: true })).corps.cause, "jeton");
  assert.equal(hosts.get(id)!.reseauPrive, undefined);
  // Les deux, avec les champs laissés vides que l'écran envoie : acceptés et gardés.
  assert.equal((await changer({ token: LABAS, cfClientId: "", cfClientSecret: "", reseauPrive: false })).corps.ok, true);
  assert.equal(hosts.get(id)!.token, LABAS);
  assert.equal(hosts.get(id)!.url, labas.base);
  etatPassage = { type: "ferme" };
  assert.equal((await changer({ token: LABAS, reseauPrive: true })).corps.cause, "reseau-eteint");
});

test("le service entier démarre avec les deux lots et s'arrête proprement", { timeout: 60_000 }, async () => {
  const home = join(racine, "entier");
  mkdirSync(home, { recursive: true });
  const env = { ...process.env, COCKPIT_HOME: home, COCKPIT_PORT: "0", COCKPIT_TOKEN: ICI, COCKPIT_ROOTS: home, COCKPIT_KEEP_AWAKE: "0", COCKPIT_SUIVI: "0", COCKPIT_LOG: join(home, "log"), HOME: home, USERPROFILE: home };
  const service = spawn(process.execPath, [join(import.meta.dirname, "..", "src", "main.ts")], { env, stdio: ["ignore", "ignore", "pipe"], windowsHide: true });
  let erreurs = "";
  service.stderr!.on("data", (d) => (erreurs += d));
  const fini = new Promise<number | null>((r) => service.on("exit", (c) => r(c)));
  try {
    for (let i = 0; i < 300 && !existsSync(fichierPort(home)) && service.exitCode === null; i++) await new Promise((r) => setTimeout(r, 100));
    assert.ok(existsSync(fichierPort(home)), `le service n'a pas démarré : ${erreurs.slice(-800)}`);
    const base = `http://127.0.0.1:${readFileSync(fichierPort(home), "utf8").trim()}`;
    assert.equal(((await (await fetch(`${base}/api/reseau-prive`, { headers: auth })).json()) as { phase: string }).phase, "eteint");
    assert.equal((await fetch(`${base}/api/hosts/inconnu`, { method: "PATCH", headers: { ...auth, "content-type": "application/json" }, body: '{"reseauPrive":true}' })).status, 404);
    await fetch(`${base}/api/service/stop`, { method: "POST", headers: auth });
    assert.equal(await fini, 0);
    assert.equal(existsSync(join(home, "reseau-prive")), false, "rien n'est préparé sans le clic");
  } finally {
    if (service.exitCode === null) service.kill();
  }
});

// ── un poste qui accepte et ne répond jamais (audit d'Archi, 29/12) ──────

/** Un passage qui ouvre le tunnel, puis un poste muet derrière ; `ferme` se tient quand HUD raccroche. */
async function muet<T>(essai: (port: number, ferme: Promise<void>) => Promise<T>): Promise<T> {
  const s = createServer();
  const ouvertes: Socket[] = [];
  let raccroche!: () => void;
  const ferme = new Promise<void>((r) => (raccroche = r));
  s.on("connect", (_q, client: Socket) => {
    ouvertes.push(client);
    client.on("error", () => {}).on("end", raccroche).on("close", raccroche).resume();
    client.write("HTTP/1.1 200 OK\r\n\r\n");
  });
  await new Promise<void>((r) => s.listen(0, "127.0.0.1", r));
  try {
    return await essai((s.address() as AddressInfo).port, ferme);
  } finally {
    for (const c of ouvertes) c.destroy();
    s.close();
  }
}
/** Ce qui se passe d'abord : la promesse, ou le silence pendant `ms`. */
const avant = <T>(ms: number, p: Promise<T>) => Promise.race([p, new Promise<"rien">((r) => setTimeout(() => r("rien"), ms).unref())]);

test("la poignée TLS d'un poste muet s'abandonne au bout du délai du passage", async () => {
  await muet(async (port, ferme) => {
    const fin = await avant(11_000, fetchParMandataire(port, `https://${NOM}/api/login`, {}).then(() => "réponse", (e: Error) => e.message));
    assert.match(fin, /pas de réponse à travers le réseau privé/);
    assert.notEqual(await avant(1000, ferme), "rien", "la connexion reste ouverte");
  });
});

test("une demande abandonnée ferme sa connexion, poignée TLS comprise", async () => {
  await muet(async (port, ferme) => {
    await assert.rejects(fetchParMandataire(port, `https://${NOM}/api/bootstrap`, { signal: AbortSignal.timeout(400) }));
    assert.notEqual(await avant(2000, ferme), "rien", "la connexion reste ouverte");
  });
});

test("le fil d'un poste qui ne répond jamais se ferme avec sa cause, en direct comme par le passage", async () => {
  ouvrirReseau();
  const s = createServer((_q, r) => accepter(r));
  const prises: Socket[] = [];
  s.on("upgrade", (_q, prise: Socket) => void prises.push(prise.on("error", () => {})));
  await new Promise<void>((r) => s.listen(0, "127.0.0.1", r));
  const port = (s.address() as AddressInfo).port;
  try {
    const fins = await Promise.all([false, true].map((p) => avant(15_000, surLeFil(poser(port, p)))));
    assert.deepEqual(fins, [{ code: 1011, cause: "injoignable" }, { code: 1011, cause: "muet" }]);
  } finally {
    for (const p of prises) p.destroy();
    s.closeAllConnections();
    s.close();
  }
});

// ── l'adresse tapée avec le port local, alors que le réseau publie HUD sans port ────────

/** Un poste qui ne répond qu'à `publiee` ; tout ce qui part est noté avec ce qu'il porte. */
class AccesFeint extends AccesReseau {
  demandes: { url: string; jeton: boolean }[] = [];
  publiee: string;
  nom: string;
  panne = new Error("connexion refusée");
  constructor(publiee: string, nom = "agent-cockpit") {
    super(fauxReseau);
    this.publiee = publiee;
    this.nom = nom;
  }
  protected override async joindre(_h: RemoteHostSecret, url: string, init: RequestInit): Promise<Response> {
    this.demandes.push({ url, jeton: JSON.stringify([init.headers, init.body]).includes(LABAS) });
    if (new URL(url).origin !== this.publiee) throw this.panne;
    if (url.endsWith("/api/health")) return Response.json({ ok: true, name: this.nom });
    if (url.endsWith("/api/login")) return Response.json({}, { headers: { "set-cookie": "cockpit_token=appareil; Path=/" } });
    return Response.json({ sessions: [] });
  }
}

test("l'adresse avec le port local se corrige seule vers l'adresse publiée, et reste corrigée", async () => {
  enLigne = true;
  const hosts = new HostStore(mkdtempSync(join(racine, "adresse-")));
  const { id } = hosts.add({ name: "Mac", url: `https://${NOM}:4400`, token: LABAS, reseauPrive: true });
  const acces = new AccesFeint(`https://${NOM}`);
  const c = new ConnexionsDistantes(acces, (i, u) => hosts.corrigerAdresse(i, u));
  const h = hosts.get(id)!;
  const reponses = await Promise.all([c.demander(h, "/api/bootstrap", { delai: 1000 }), c.demander({ ...h }, "/api/projects", { delai: 1000 })]);
  assert.ok(reponses.every((r) => r.status === 200));
  assert.equal(hosts.get(id)!.url, `https://${NOM}`);
  // La recherche de l'adresse ne porte pas le jeton, et la connexion ouverte sert encore ensuite.
  assert.deepEqual(acces.demandes.filter((d) => d.url.endsWith("/api/health")), [{ url: `https://${NOM}/api/health`, jeton: false }]);
  await c.demander(hosts.get(id)!, "/api/bootstrap", { delai: 1000 });
  assert.equal(acces.demandes.filter((d) => d.url === `https://${NOM}/api/login`).length, 1);
});

test("un port muet, pare-feu compris, se corrige aussi vers l'adresse publiée", async () => {
  enLigne = true;
  const hosts = new HostStore(mkdtempSync(join(racine, "adresse-")));
  const { id } = hosts.add({ name: "Mac", url: `https://${NOM}:4400`, token: LABAS, reseauPrive: true });
  const acces = new AccesFeint(`https://${NOM}`);
  acces.panne = Object.assign(new Error("trop long"), { name: "TimeoutError" });
  const c = new ConnexionsDistantes(acces, (i, u) => hosts.corrigerAdresse(i, u));
  assert.equal((await c.demander(hosts.get(id)!, "/api/bootstrap", { delai: 1000 })).status, 200);
  assert.equal(hosts.get(id)!.url, `https://${NOM}`);
});

test("sans HUD à l'adresse publiée, rien ne change et le jeton n'y part pas", async () => {
  enLigne = true;
  const hosts = new HostStore(mkdtempSync(join(racine, "adresse-")));
  const { id } = hosts.add({ name: "Mac", url: `https://${NOM}:4400`, token: LABAS, reseauPrive: true });
  const acces = new AccesFeint(`https://${NOM}`, "autre chose");
  const c = new ConnexionsDistantes(acces, (i, u) => hosts.corrigerAdresse(i, u));
  await assert.rejects(c.demander(hosts.get(id)!, "/api/bootstrap", { delai: 1000 }), (e: Error) => causeDe(e) === "non-publie");
  assert.equal(hosts.get(id)!.url, `https://${NOM}:4400`);
  assert.ok(acces.demandes.every((d) => !d.jeton || d.url.startsWith(`https://${NOM}:4400/`)));
  assert.equal(hosts.corrigerAdresse(id, "https://ailleurs.essai.ts.net"), false);
});
