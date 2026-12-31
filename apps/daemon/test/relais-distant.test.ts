// Le relais vers un poste distant, avec un vrai second service (audit d'Archi, 28/12, M5 et M6).
import assert from "node:assert/strict";
import { createServer, request, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import type { FastifyInstance } from "fastify";
import { AccountProfileStore } from "../src/accountProfiles.ts";
import { Connexions } from "../src/connexions.ts";
import { HostStore } from "../src/hosts.ts";
import { cheminRelaye } from "../src/relais-distant.ts";
import { buildServer } from "../src/server.ts";
import { SessionManager } from "../src/sessions.ts";
import { Store } from "../src/store.ts";

const ICI = "jeton-d-ici-0123456789abcdef";
const LABAS = "jeton-de-la-bas-0123456789abcdef";
const racine = mkdtempSync(join(tmpdir(), "hud-relais-"));

type Poste = { app: FastifyInstance; base: string; connexions: Connexions; arrets: number; fermer: () => Promise<void> };
async function poste(nom: string, token: string): Promise<Poste> {
  const dir = join(racine, nom);
  mkdirSync(join(dir, "Projet"), { recursive: true });
  const store = new Store(":memory:");
  const mgr = new SessionManager(store, { roots: [dir], attachmentsDir: join(dir, "pj"), command: () => ({ ok: false, reason: "essai" }) });
  const connexions = new Connexions(join(dir, "connexions"));
  const p = { connexions, arrets: 0 } as Poste;
  p.app = await buildServer({ config: { dataDir: dir, host: "127.0.0.1", port: 0, token, roots: [dir], webDir: null, allowedHosts: [] }, manager: mgr, providers: () => [], connexions, homeDir: dir, onStop: () => void p.arrets++ });
  await p.app.listen({ host: "127.0.0.1", port: 0 });
  p.base = `http://127.0.0.1:${(p.app.server.address() as AddressInfo).port}`;
  p.fermer = async () => {
    await p.app.close();
    await mgr.shutdown();
    store.close();
  };
  return p;
}

/** Un faux poste : il ouvre une connexion comme HUD, puis répond ce qu'on lui dit. */
let reponse: (req: IncomingMessage, res: ServerResponse) => void;
const vus: { url: string; auth: string | undefined }[] = [];
let ici: Poste;
let labas: Poste;
let faux: Server;
let vrai: string;
let menteur: string;
const auth = { authorization: "Bearer " + ICI };
const toutFinir = () => (labas.connexions as unknown as { echeances: Map<string, number> }).echeances.clear();

before(async () => {
  [ici, labas] = await Promise.all([poste("ici", ICI), poste("labas", LABAS)]);
  faux = createServer((req, res) => {
    if (req.url === "/api/login") return void res.writeHead(200, { "set-cookie": "cockpit_token=appareil; Path=/", "content-type": "application/json" }).end("{}");
    vus.push({ url: req.url!, auth: req.headers.authorization });
    reponse(req, res);
  });
  await new Promise<void>((r) => faux.listen(0, "127.0.0.1", r));
  const hosts = new HostStore(join(racine, "ici"));
  vrai = hosts.add({ name: "Là-bas", url: labas.base, token: LABAS }).id;
  menteur = hosts.add({ name: "Menteur", url: `http://127.0.0.1:${(faux.address() as AddressInfo).port}`, token: LABAS }).id;
});
after(async () => {
  faux.closeAllConnections();
  faux.close();
  await Promise.all([ici.fermer(), labas.fermer()]);
  rmSync(racine, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
});

/** Une demande dont le chemin part tel quel : `fetch` résoudrait les « .. » avant l'envoi. */
const brut = (path: string, method = "GET") =>
  new Promise<{ status: number; body: string }>((resolve, reject) => {
    const u = new URL(ici.base);
    const r = request({ host: u.hostname, port: u.port, path, method, headers: auth }, (res) => {
      let body = "";
      res.on("data", (d) => (body += d)).on("end", () => resolve({ status: res.statusCode!, body }));
    });
    r.on("error", reject).end();
  });

test("l'arrêt du service distant ne passe pas par le relais, même par un chemin détourné", async () => {
  for (const p of ["service/stop", "sessions/../service/stop", "sessions/%2e%2e/service/stop", "%73ervice/stop", "sessions/..%2fservice/stop"]) {
    const r = await brut(`/api/host/${vrai}/${p}`, "POST");
    assert.equal(r.status, 403, p);
  }
  for (const p of ["service/repos", "hosts", `host/${vrai}/bootstrap`, "relay/sessions", "login", "logout"]) assert.equal((await brut(`/api/host/${vrai}/${p}`)).status, 403, p);
  await new Promise((r) => setTimeout(r, 100));
  assert.equal(labas.arrets, 0);
});

test("la liste des mots à ne jamais envoyer reste sur son poste, même par un chemin détourné", async () => {
  const chemins = ["sauvegarde/mentions", "sauvegarde/mentions/texte", "sauvegarde/MENTIONS", "sauvegarde/Mentions/TEXTE", "sauvegarde/%6Dentions/texte", "sauvegarde%2Fmentions", "sauvegarde/mentions%2Ftexte", "sauvegarde//mentions", "sauvegarde/mentions//texte", "sauvegarde/mentions/", "%73auvegarde/mentions?x=1", "sessions/../sauvegarde/mentions"];
  for (const method of ["GET", "PUT"]) for (const p of chemins) assert.equal((await brut(`/api/host/${vrai}/${p}`, method)).status, 403, `${method} ${p}`);
  // Le reste de la Sauvegarde passe toujours.
  assert.equal((await brut(`/api/host/${vrai}/sauvegarde/etat`)).status, 200);
});

test("les prérequis du poste distant se lisent par le relais, et rien ne s'y écrit", async () => {
  const lu = await fetch(`${ici.base}/api/host/${vrai}/prerequis`, { headers: auth });
  assert.equal(lu.status, 200);
  const corps = (await lu.json()) as { python: { etat: string }; git: string };
  assert.ok(corps.python.etat && corps.git);
  for (const method of ["POST", "PUT", "DELETE"]) assert.equal((await brut(`/api/host/${vrai}/prerequis`, method)).status, 403, method);
  // Ce que dépensent ses agents se lit d'ici aussi ; rien ne s'y écrit.
  assert.notEqual((await fetch(`${ici.base}/api/host/${vrai}/consommation/agents?periode=5h`, { headers: auth })).status, 403);
  assert.equal((await brut(`/api/host/${vrai}/consommation/agents`, "POST")).status, 403);
});

test("les écrans passent, sous une seule connexion d'appareil, refaite quand elle est finie", async () => {
  const lire = () => fetch(`${ici.base}/api/host/${vrai}/bootstrap`, { headers: auth });
  const rs = await Promise.all([lire(), lire(), lire(), lire()]);
  for (const r of rs) assert.equal(r.status, 200);
  assert.ok(((await rs[0]!.json()) as { machine: string }).machine);
  assert.equal(labas.connexions.taille, 1, "quatre demandes à la fois n'ouvrent qu'une connexion");

  const cree = await fetch(`${ici.base}/api/host/${vrai}/sections`, { method: "POST", headers: { ...auth, "content-type": "application/json" }, body: JSON.stringify({ name: "Essai" }) });
  assert.equal(cree.status, 200, await cree.text());

  // Toutes les connexions de là-bas tombent (déconnexion, expiration) : la demande suivante en rouvre une.
  toutFinir();
  assert.equal((await lire()).status, 200);
  assert.equal(labas.connexions.taille, 1);
});

test("le fil en direct du poste distant arrive, et revient après une connexion finie", async () => {
  const ouvrir = () => {
    const ws = new WebSocket(`${ici.base.replace("http", "ws")}/ws/host/${vrai}`, { headers: auth } as any);
    const recu = new Promise<string>((resolve, reject) => {
      ws.addEventListener("message", (e) => resolve(String(e.data)), { once: true });
      ws.addEventListener("close", (e) => reject(new Error("fermé " + e.code)), { once: true });
    });
    ws.addEventListener("open", () => ws.send(JSON.stringify({ type: "ping" })));
    return { ws, recu };
  };
  const a = ouvrir();
  assert.ok(JSON.parse(await a.recu).type);
  a.ws.close();
  toutFinir();
  const b = ouvrir();
  assert.ok(JSON.parse(await b.recu).type);
  b.ws.close();
});

test("le jeton du poste ne voyage qu'à l'ouverture ; ce qui revient n'est jamais une page de HUD", async () => {
  const demander = async (type: string, corps: string, code = 200) => {
    reponse = (_q, res) => void res.writeHead(code, { "content-type": type, "content-security-policy": "default-src *", location: "http://127.0.0.1:1/" }).end(corps);
    return fetch(`${ici.base}/api/host/${menteur}/bootstrap`, { headers: auth, redirect: "manual" });
  };
  const page = await demander("text/html", "<script>alert(1)</script>");
  assert.equal(page.status, 502);
  assert.match(page.headers.get("content-type")!, /^application\/json/);
  assert.doesNotMatch(await page.text(), /<script>/);
  for (const t of ["image/svg+xml", "text/javascript", "application/xhtml+xml"]) assert.equal((await demander(t, "x")).status, 502, t);
  assert.equal((await demander("application/json", "{}", 302)).headers.get("location"), null);

  const json = await demander("application/json", "{}");
  assert.equal(json.status, 200);
  assert.equal(json.headers.get("x-content-type-options"), "nosniff");
  assert.match(json.headers.get("content-security-policy")!, /default-src 'none'/);
  assert.equal((await demander("image/png", "x")).headers.get("content-type"), "image/png");
  assert.ok(vus.length && vus.every((v) => v.auth === "Bearer appareil"), "jamais le jeton maître");
});

test("un aperçu distant garde l'isolement posé ici, quoi que dise le poste", async () => {
  reponse = (_q, res) => void res.writeHead(200, { "content-type": "text/html", "content-security-policy": "default-src *" }).end("<p>page</p>");
  const r = await fetch(`${ici.base}/host-preview/${menteur}/jeton/sous%20dossier/a.html`, { headers: auth });
  assert.equal(r.status, 200);
  assert.match(r.headers.get("content-security-policy")!, /^sandbox .*default-src 'none'/);
  assert.equal(r.headers.get("x-content-type-options"), "nosniff");
  assert.deepEqual(vus.at(-1), { url: "/preview/jeton/sous%20dossier/a.html", auth: undefined });
  assert.equal((await brut(`/host-preview/${menteur}/../api/bootstrap`)).status, 404);
});

test("cheminRelaye : un nom accentué passe, une remontée non", () => {
  assert.deepEqual(cheminRelaye("/api/host/x/sessions/%C3%A9t%C3%A9?q=/../", 3), ["sessions", "été"]);
  for (const p of ["", "a//b", "a/./b", "a/%2E%2e/b", "a%5Cb", "%", "a/%00"]) assert.equal(cheminRelaye("/api/host/x/" + p, 3), null, p);
});

test("un témoin mal écrit est refusé, pas une panne", async () => {
  assert.equal((await fetch(`${ici.base}/api/bootstrap`, { headers: { cookie: "cockpit_token=%" } })).status, 401);
});

test("une liste de postes ou de comptes illisible n'est jamais écrasée", () => {
  const dir = join(racine, "abime");
  mkdirSync(dir);
  writeFileSync(join(dir, "hosts.json"), "[{ coupé");
  writeFileSync(join(dir, "account-profiles.json"), "{ coupé");
  const h = new HostStore(dir);
  assert.deepEqual(h.list(), []);
  assert.throws(() => h.add({ name: "Neuf", url: "http://poste:4400", token: "12345678" }), /rien n'a été changé/);
  assert.throws(() => h.remove("x"), /rien n'a été changé/);
  assert.throws(() => new AccountProfileStore(dir).add({ provider: "antigravity", label: "Second" }), /rien n'a été changé/);
  assert.equal(readFileSync(join(dir, "hosts.json"), "utf8"), "[{ coupé");
  assert.equal(readFileSync(join(dir, "account-profiles.json"), "utf8"), "{ coupé");
  assert.deepEqual(readdirSync(dir).sort(), ["account-profiles.json", "hosts.json"]);
});

test("un poste qui ne s'ouvre pas dit pourquoi, et son accès se change sans perdre l'ancien", async () => {
  const hosts = new HostStore(join(racine, "ici"));
  let porte: (req: IncomingMessage, res: ServerResponse) => void = () => {};
  const garde = createServer((req, res) => porte(req, res));
  await new Promise<void>((r) => garde.listen(0, "127.0.0.1", r));
  const port = (garde.address() as AddressInfo).port;
  const json = { ...auth, "content-type": "application/json" };
  const ouvrir = async (id: string) => {
    const r = await fetch(`${ici.base}/api/host/${id}/bootstrap`, { headers: auth });
    return { statut: r.status, cause: ((await r.json()) as { cause?: string }).cause };
  };
  const changer = async (id: string, corps: object) => {
    const r = await fetch(`${ici.base}/api/hosts/${id}`, { method: "PATCH", headers: json, body: JSON.stringify(corps) });
    return { statut: r.status, texte: await r.text() };
  };

  // Le jeton : refusé, refusé encore, puis accepté.
  const usurpe = hosts.add({ name: "Changé", url: labas.base, token: "jeton-d-avant-0123456789" }).id;
  assert.deepEqual(await ouvrir(usurpe), { statut: 502, cause: "jeton" }, "jamais 401 : l'écran croirait sa propre connexion finie");
  const non = await changer(usurpe, { token: "encore-faux-0123456789" });
  assert.equal((JSON.parse(non.texte) as { cause: string }).cause, "jeton");
  assert.equal(hosts.get(usurpe)!.token, "jeton-d-avant-0123456789", "l'ancien reste tant que le neuf n'est pas accepté");
  const ferme = await new Promise<number>((r) => new WebSocket(`${ici.base.replace("http", "ws")}/ws/host/${usurpe}`, { headers: auth } as never).addEventListener("close", (e) => r(e.code)));
  assert.equal(ferme, 4403);
  // Schéma strict (29/12) : une adresse glissée avec le jeton fait tout refuser, au lieu d'être ignorée.
  assert.equal((await changer(usurpe, { token: LABAS, url: "http://ailleurs.exemple" })).statut, 400);
  assert.deepEqual([hosts.get(usurpe)!.url, hosts.get(usurpe)!.token], [labas.base, "jeton-d-avant-0123456789"]);
  const oui = await changer(usurpe, { token: LABAS });
  assert.equal(oui.statut, 200);
  assert.ok(!oui.texte.includes(LABAS), "le jeton n'est jamais renvoyé");
  assert.equal(hosts.get(usurpe)!.url, labas.base, "l'adresse ne se change pas ici : le jeton gardé partirait ailleurs");
  assert.deepEqual(await ouvrir(usurpe), { statut: 200, cause: undefined });

  // Le nom seul se change sans joindre le poste ; vide, il est refusé.
  assert.equal((await changer(usurpe, { name: "  Bureau  " })).statut, 200);
  assert.deepEqual([hosts.get(usurpe)!.name, hosts.get(usurpe)!.token], ["Bureau", LABAS]);
  assert.equal((await changer(usurpe, { name: "  " })).statut, 400);

  // L'accès protégé : la page du gardien, puis un bon passage mais un jeton faux.
  const protege = hosts.add({ name: "Protégé", url: `http://127.0.0.1:${port}`, token: LABAS, cfClientId: "vieux", cfClientSecret: "vieux" }).id;
  for (const statut of [302, 401, 403]) {
    porte = (_q, r) => void r.writeHead(statut, { location: "https://gardien.exemple/", "content-type": "text/html" }).end("<h1>Connexion</h1>");
    assert.equal((await ouvrir(protege)).cause, "acces", String(statut));
  }
  porte = (q, r) => void (q.headers["cf-access-client-id"] === "neuf" ? r.writeHead(401, { "content-type": "application/json" }).end("{}") : r.writeHead(403).end());
  assert.equal((JSON.parse((await changer(protege, { cfClientId: "faux", cfClientSecret: "faux" })).texte) as { cause: string }).cause, "acces");
  assert.equal(hosts.get(protege)!.cfClientId, "vieux");
  assert.equal((JSON.parse((await changer(protege, { cfClientId: "neuf", cfClientSecret: "neuf" })).texte) as { cause: string }).cause, "jeton");
  assert.equal(hosts.get(protege)!.cfClientId, "neuf", "l'accès est passé : il se garde, seul le jeton manque");
  assert.equal((await changer(protege, { cfClientId: "seul" })).statut, 400);
  porte = (_q, r) => void r.writeHead(530, { "content-type": "text/html" }).end();
  assert.equal((await ouvrir(protege)).cause, "injoignable", "le tunnel répond, pas la machine derrière");
  porte = (_q, r) => void r.writeHead(403, { "content-type": "application/json" }).end('{"error":"nom d\'hôte refusé"}');
  assert.equal((await ouvrir(protege)).cause, "autre", "un refus de HUD n'est pas celui d'un accès protégé");

  // Éteint.
  garde.closeAllConnections();
  await new Promise((r) => garde.close(r));
  assert.deepEqual(await ouvrir(protege), { statut: 502, cause: "injoignable" });
  for (const id of [usurpe, protege]) hosts.remove(id);
});

test("la mise à jour d'un poste s'annonce à travers le relais, et dit lequel des deux services s'arrête", async () => {
  const ws = new WebSocket(`${ici.base.replace("http", "ws")}/ws/host/${vrai}`, { headers: auth } as never);
  const annonces: unknown[] = [];
  let pret = false;
  ws.addEventListener("message", (e) => {
    const m = JSON.parse(String((e as MessageEvent).data));
    pret = true;
    if (m.type === "arret") annonces.push(m);
  });
  const attendre = async (pred: () => boolean) => {
    for (let i = 0; i < 500 && !pred(); i++) await new Promise((r) => setTimeout(r, 10));
    assert.ok(pred());
  };
  const arreter = async (p: Poste, token: string) => {
    const r = await fetch(`${p.base}/api/service/stop`, { method: "POST", headers: { authorization: "Bearer " + token, "content-type": "application/json" }, body: JSON.stringify({ maj: true }) });
    assert.equal(r.status, 200);
  };
  try {
    await attendre(() => pret);
    await arreter(labas, LABAS);
    await attendre(() => annonces.length === 1);
    await arreter(ici, ICI);
    await attendre(() => annonces.length === 2);
    assert.deepEqual(annonces, [{ type: "arret", motif: "maj" }, { type: "arret", motif: "maj", relais: true }]);
  } finally {
    ws.close();
  }
});
