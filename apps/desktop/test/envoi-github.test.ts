// Ce que l'envoi de la sauvegarde demande à GitHub, contre un faux GitHub : créer l'app, parler en son nom par une
// preuve signée de sa clé, la portée réelle de l'installation, la branche distante, l'accès d'un envoi et sa fin.
import assert from "node:assert/strict";
import { generateKeyPairSync, verify } from "node:crypto";
import { request } from "node:http";
import { test } from "node:test";
import { adresseGit, type App, AppMorte, Github, lireApp, lireCle, lireDepot, manifeste, PAGE_APPS, PAGE_NOUVEAU_DEPOT, pageCreation, pageDepot, pageInstallation, pageInstallee, pageReglagesApp } from "../src/envoi/github.ts";

// Des clés jetables, tirées à chaque passage : aucune clé n'est écrite dans le code.
const paire = () => generateKeyPairSync("rsa", { modulusLength: 2048, publicKeyEncoding: { type: "spki", format: "pem" }, privateKeyEncoding: { type: "pkcs1", format: "pem" } });
const { privateKey: CLE, publicKey: PUBLIQUE } = paire();
const APP: App = { id: 77, slug: "hud-sauvegarde-abc", client_id: "Iv23client", owner: "moi" };
const DEPOT = { id: 900, full_name: "moi/memoires" };
const API = "https://api.github.com";
const vite = async () => {};

type Appel = { url: string; chemin: string; method: string; headers: Record<string, string>; brut: string; body: any };
type Reponse = unknown | ((a: Appel) => unknown);
/** Un faux GitHub : une table « méthode chemin » vers un corps, un code, une panne, une suite ou une fonction. */
function faux(table: Record<string, Reponse>) {
  const appels: Appel[] = [];
  const f = (async (input: string | URL, init: RequestInit = {}) => {
    const url = String(input);
    assert.ok(url.startsWith(API + "/"), `une demande partie ailleurs : ${url}`);
    const brut = typeof init.body === "string" ? init.body : "";
    const a: Appel = { url, chemin: url.slice(API.length).split("?")[0]!, method: init.method ?? "GET", headers: init.headers as Record<string, string>, brut, body: brut ? JSON.parse(brut) : null };
    appels.push(a);
    assert.equal(init.redirect, "error", "une redirection ne doit jamais emmener un accès ailleurs");
    assert.ok(init.signal, "aucune demande n'attend sans fin");
    let r = table[`${a.method} ${a.chemin}`];
    if (Array.isArray(r) && (r as { suite?: true }).suite) r = r.length > 1 ? r.shift() : r[0];
    if (typeof r === "function") r = r(a);
    if (r instanceof Error) throw r;
    if (r instanceof Response) return r;
    if (r === undefined) return new Response(JSON.stringify({ message: "inconnu" }), { status: 404 });
    if (typeof r === "number") return new Response(r === 204 ? null : "{}", { status: r });
    return new Response(JSON.stringify(r), { status: 200 });
  }) as typeof fetch;
  return { gh: new Github(f), appels };
}
const suite = (...r: unknown[]) => Object.assign(r, { suite: true as const });
const de = (appels: Appel[], method: string, chemin: string) => appels.filter((a) => a.method === method && a.chemin === chemin);

const installation = (o: object = {}) => ({ id: 5, app_id: 77, account: { login: "moi" }, repository_selection: "selected", permissions: { contents: "write", metadata: "read" }, suspended_at: null, ...o });
const depot = (o: object = {}) => ({ ...DEPOT, private: true, visibility: "private", fork: false, archived: false, disabled: false, ...o });
const JETONS = "/app/installations/5/access_tokens";
const monde = (o: { app?: Reponse; installations?: object[]; liste?: object; depot?: object; branches?: Reponse; jeton?: Reponse } = {}) => ({
  "GET /app": o.app ?? { id: 77 },
  "GET /app/installations": o.installations ?? [installation()],
  [`POST ${JETONS}`]: o.jeton ?? { token: "ghs_lecture" },
  "GET /installation/repositories": o.liste ?? { total_count: 1, repositories: [depot()] },
  "GET /repositories/900": o.depot ?? depot(),
  "GET /repositories/900/branches": o.branches ?? [],
  "DELETE /installation/token": 204,
});

/** La preuve présentée par une demande : sa signature vérifiée, son contenu relu. */
function preuveDe(a: Appel) {
  const [tete, corps, signature] = a.headers.authorization!.replace(/^Bearer /, "").split(".") as [string, string, string];
  assert.ok(verify("RSA-SHA256", Buffer.from(`${tete}.${corps}`), PUBLIQUE, Buffer.from(signature, "base64url")), "la preuve est signée de la clé de l'app");
  return JSON.parse(Buffer.from(corps, "base64url").toString()) as { iat: number; exp: number; iss: string };
}
/** La clé ne part jamais : ni dans une adresse, ni dans un en-tête, ni dans un corps. */
function sansCle(appels: Appel[]) {
  const tout = JSON.stringify(appels.map((a) => [a.url, a.headers, a.brut]));
  assert.doesNotMatch(tout, /PRIVATE KEY/);
  for (const ligne of CLE.split("\n").filter((l) => l.length > 40)) assert.ok(!tout.includes(ligne), "un morceau de la clé est parti");
}

test("le manifeste : un seul droit d'écriture (le contenu), ni webhook, ni retour de connexion, pas publique", () => {
  const m = manifeste("abc123", "http://127.0.0.1:5/creee") as Record<string, any>;
  assert.deepEqual(m.default_permissions, { contents: "write", metadata: "read" });
  assert.deepEqual(m.default_events, []);
  assert.equal(m.public, false);
  assert.equal(m.request_oauth_on_install, false);
  assert.equal(m.hook_attributes.active, false);
  assert.equal(m.callback_urls, undefined);
  assert.equal(m.redirect_url, "http://127.0.0.1:5/creee");
  assert.match(m.name, /abc123$/);
});

test("la page de création échappe le manifeste dans le formulaire", () => {
  const html = pageCreation("st<at>e", "x", "http://127.0.0.1:5/creee");
  assert.match(html, /name="manifest" value="\{&quot;name&quot;/);
  assert.doesNotMatch(html, /value="\{"name"/);
  assert.match(html, /state=st%3Cat%3Ee/);
  assert.match(html, /action="https:\/\/github\.com\/settings\/apps\/new\?/);
});

test("les adresses de GitHub sont en dur, bâties des seuls champs relus", () => {
  assert.equal(PAGE_NOUVEAU_DEPOT, "https://github.com/new?name=hud-sauvegarde&visibility=private");
  assert.equal(pageReglagesApp(APP), "https://github.com/settings/apps/hud-sauvegarde-abc");
  assert.equal(pageInstallation(APP), "https://github.com/apps/hud-sauvegarde-abc/installations/new");
  assert.equal(pageInstallee(5), "https://github.com/settings/installations/5");
  assert.equal(pageDepot(DEPOT), "https://github.com/moi/memoires");
  assert.equal(adresseGit(DEPOT), "https://github.com/moi/memoires.git");
});

test("app, dépôt et clé relus : la forme exacte, ou rien ; un champ détourné ne devient pas une adresse", () => {
  assert.deepEqual(lireApp({ ...APP, client_secret: "s", pem: "p" }), APP, "aucun secret n'est repris");
  for (const ko of [null, {}, "x", { ...APP, id: 0 }, { ...APP, id: "77" }, { ...APP, slug: "../x" }, { ...APP, owner: "a/b" }, { ...APP, client_id: "a b c d e" }]) assert.equal(lireApp(ko), null);
  assert.deepEqual(lireDepot({ id: 1, full_name: "moi/d.x", x: 1 }), { id: 1, full_name: "moi/d.x" });
  for (const ko of [null, { id: 1 }, { id: 1.5, full_name: "moi/d" }, { id: 1, full_name: "moi" }, { id: 1, full_name: "moi/a/b" }, { id: 1, full_name: "x@evil.example/d" }]) assert.equal(lireDepot(ko), null);
  assert.equal(lireCle(CLE), CLE);
  const courbe = generateKeyPairSync("ec", { namedCurve: "P-256", publicKeyEncoding: { type: "spki", format: "pem" }, privateKeyEncoding: { type: "pkcs8", format: "pem" } });
  for (const ko of [null, 12, "", "pas une clé", PUBLIQUE, courbe.privateKey]) assert.equal(lireCle(ko), null);
});

// ── créer l'app ───────────────────────────────────────────────────────────

/** Une demande à l'écouteur avec l'en-tête ou la méthode qu'on veut, ce que `fetch` ne permet pas. */
const brute = (base: string, path: string, o: { method?: string; host?: string } = {}) =>
  new Promise<number>((ok, ko) => {
    const u = new URL(base);
    request({ host: u.hostname, port: u.port, path, method: o.method ?? "GET", headers: o.host ? { host: o.host } : {}, agent: false }, (r) => (r.resume(), ok(r.statusCode!))).on("error", ko).end();
  });

async function creer(reponse: Reponse, geste: (base: string, state: string) => Promise<void>) {
  const { gh, appels } = faux({ "POST /app-manifests/CODE-APP/conversions": reponse });
  let suivre!: (u: URL) => void;
  const ouverte = new Promise<URL>((ok) => (suivre = ok));
  const p = gh.creerApp((u) => suivre(new URL(u)), AbortSignal.timeout(10_000));
  p.catch(() => {}); // le refus est lu plus bas, une fois le geste fini
  const u = await ouverte;
  assert.equal(u.hostname, "127.0.0.1", "l'écouteur n'est joignable que de ce poste");
  await geste(u.origin, u.searchParams.get("state")!);
  return { p, base: u.origin, appels };
}
// Un souligné : une clé tirée au hasard ne peut pas contenir ces témoins.
const CREEE = { id: 77, slug: APP.slug, client_id: APP.client_id, client_secret: "SECRET_TEMOIN", pem: CLE, webhook_secret: "WEBHOOK_TEMOIN", owner: { login: "moi", type: "User" } };

test("créer l'app : l'écouteur refuse tout sauf sa page, enchaîne sur l'installation, ne garde que la clé, puis se ferme", async () => {
  let page = "";
  let apres: Response | null = null;
  const { p, base, appels } = await creer(CREEE, async (b, state) => {
    assert.equal((await fetch(`${b}/creer?state=faux`)).status, 400);
    assert.equal((await fetch(`${b}/creee?code=CODE-APP&state=faux`)).status, 400);
    assert.equal(await brute(b, `/creer?state=${state}`, { host: "evil.example" }), 400, "un autre nom d'hôte (DNS détourné)");
    assert.equal(await brute(b, `/creee?code=CODE-APP&state=${state}`, { method: "POST" }), 400);
    assert.equal(await brute(b, "//"), 400, "une adresse difforme ne fait pas tomber le processus");
    assert.equal((await fetch(`${b}/autre?state=${state}&code=CODE-APP`)).status, 400);
    assert.equal((await fetch(`${b}/creee?state=${state}`)).status, 400, "sans code");
    const r = await fetch(`${b}/creer?state=${state}`);
    assert.equal(r.headers.get("cache-control"), "no-store");
    assert.equal(r.headers.get("referrer-policy"), "no-referrer");
    page = await r.text();
    apres = await fetch(`${b}/creee?code=CODE-APP&state=${state}`, { redirect: "manual" });
  });
  assert.match(page, /https:\/\/github\.com\/settings\/apps\/new\?state=/);
  assert.equal(apres!.status, 302);
  assert.equal(apres!.headers.get("location"), pageInstallation(APP), "le choix du dépôt suit, dans le même onglet");
  const cree = await p;
  assert.deepEqual(cree, { app: APP, cle: CLE });
  assert.doesNotMatch(JSON.stringify(cree), /SECRET_TEMOIN|WEBHOOK_TEMOIN/);
  assert.equal(appels.length, 1, "le code ne sert qu'une fois");
  assert.equal(appels[0]!.headers.authorization, undefined);
  await assert.rejects(fetch(`${base}/creer`), "l'écouteur est fermé");
});

test("chaque ouverture de la page propose un nom neuf : le précédent a pu être pris sans que HUD le sache", async () => {
  const noms = new Set<string>();
  const { p } = await creer(CREEE, async (b, state) => {
    for (let i = 0; i < 2; i++) noms.add(/HUD sauvegarde [0-9a-f]{6}/.exec(await (await fetch(`${b}/creer?state=${state}`)).text())![0]);
    await fetch(`${b}/creee?code=CODE-APP&state=${state}`, { redirect: "manual" });
  });
  await p;
  assert.equal(noms.size, 2);
});

test("créer l'app : organisation, app incomplète ou refus de GitHub ne gardent rien ; abandonner ferme l'écouteur", async () => {
  const cas: [string, Reponse, RegExp][] = [
    ["organisation", { ...CREEE, owner: { login: "societe", type: "Organization" } }, /compte personnel/],
    ["sans clé", { ...CREEE, pem: undefined }, /incomplète/],
    ["clé illisible", { ...CREEE, pem: "-----BEGIN RSA PRIVATE KEY-----\nabc" }, /incomplète/],
    ["nom détourné", { ...CREEE, slug: "../x" }, /incomplète/],
    ["refus", 422, /n'a pas créé l'app \(422\)/],
  ];
  for (const [nom, reponse, dit] of cas) {
    let html = "";
    const { p, base } = await creer(reponse, async (b, state) => {
      const r = await fetch(`${b}/creee?code=CODE-APP&state=${state}`);
      assert.equal(r.status, 500, nom);
      html = await r.text();
    });
    await assert.rejects(p, dit, nom);
    assert.doesNotMatch(html, /PRIVATE KEY|SECRET/, nom);
    await assert.rejects(fetch(`${base}/creer`), nom);
  }
  const arret = new AbortController();
  let adresse = "";
  await assert.rejects(faux({}).gh.creerApp((u) => ((adresse = u), arret.abort()), arret.signal), /abandonnée/);
  await assert.rejects(fetch(adresse));
  await assert.rejects(faux({}).gh.creerApp(() => assert.fail("déjà abandonnée : rien ne s'ouvre"), arret.signal), /abandonnée/);
});

// ── parler au nom de l'app ────────────────────────────────────────────────

test("la preuve : signée de la clé, au nom de l'app, valable dix minutes au plus ; la clé ne part jamais", async () => {
  const { gh, appels } = faux(monde());
  assert.deepEqual(await gh.lien(APP, CLE), { ok: true, depot: DEPOT, installation: 5 });
  const signees = appels.filter((a) => a.chemin.startsWith("/app"));
  assert.equal(signees.length, 3);
  for (const a of signees) {
    const c = preuveDe(a);
    assert.equal(c.iss, APP.client_id);
    assert.ok(c.exp - c.iat <= 600, "GitHub refuse au-delà");
    assert.ok(c.iat <= Date.now() / 1000 - 30, "de l'avance pour une horloge en retard");
  }
  sansCle(appels);
  for (const a of appels) assert.doesNotMatch(a.url, /gh[a-z]_|eyJ/, "aucun accès dans une adresse");
});

test("la portée se lit par un accès sans droit d'écrire, rendu aussitôt", async () => {
  const { gh, appels } = faux(monde());
  await gh.lien(APP, CLE);
  assert.deepEqual(de(appels, "POST", JETONS).map((a) => a.body), [{ permissions: { contents: "read", metadata: "read" } }]);
  assert.deepEqual(de(appels, "DELETE", "/installation/token").map((a) => a.headers.authorization), ["Bearer ghs_lecture"]);
  assert.equal(appels.at(-1)!.method, "DELETE", "rendu une fois tout lu");
});

test("l'horloge du poste décalée : GitHub refuse, son heure est reprise, et gardée pour la suite", async () => {
  const DECALAGE = 3600;
  let refus = 0;
  const a_l_heure = (corps: unknown) => (a: Appel) => {
    const la_bas = Date.now() / 1000 + DECALAGE;
    const c = preuveDe(a);
    if (c.iat <= la_bas && c.exp > la_bas) return corps;
    refus++;
    return new Response("{}", { status: 401, headers: { date: new Date(la_bas * 1000).toUTCString() } });
  };
  const { gh } = faux({ ...monde(), "GET /app": a_l_heure({ id: 77 }), "GET /app/installations": a_l_heure([installation()]), [`POST ${JETONS}`]: a_l_heure({ token: "ghs_lecture" }) });
  assert.equal((await gh.lien(APP, CLE)).ok, true);
  assert.equal(refus, 1, "une seule fois : l'écart est retenu");
  assert.equal((await gh.lien(APP, CLE)).ok, true);
  assert.equal(refus, 1);
});

test("app supprimée ou clé retirée : dit comme tel, sans la clé ; un autre échec n'est pas pris pour elle", async () => {
  const echec = async (table: Record<string, Reponse>) => faux(table).gh.lien(APP, CLE).then(() => assert.fail("devait échouer"), (e: Error) => e);
  const essais = faux({ ...monde(), "GET /app": 401 });
  await assert.rejects(essais.gh.lien(APP, CLE), AppMorte);
  assert.equal(essais.appels.length, 1, "sans l'heure de GitHub, rien à corriger : pas de second essai");
  const a_l_heure = () => new Response("{}", { status: 401, headers: { date: new Date().toUTCString() } });
  for (const table of [monde({ app: 401 }), monde({ app: 404 }), monde({ app: a_l_heure })]) {
    const e = await echec(table);
    assert.ok(e instanceof AppMorte);
    assert.match(e.message, /hud-sauvegarde-abc/);
    assert.doesNotMatch(e.message, /PRIVATE|eyJ/);
  }
  for (const table of [monde({ app: 500 }), monde({ jeton: 404 }), { ...monde(), "GET /app/installations": 403 }]) {
    const e = await echec(table);
    assert.ok(!(e instanceof AppMorte), e.message);
    assert.match(e.message, /^GitHub répond \d{3} sur \/app/);
    assert.doesNotMatch(e.message, /per_page|eyJ|ghs_/);
  }
});

// ── la portée réelle ──────────────────────────────────────────────────────

test("la portée : un seul dépôt, privé, sur le bon compte, avec le seul droit prévu ; l'accès de lecture toujours rendu", async () => {
  const refus: [string, Parameters<typeof monde>[0], RegExp][] = [
    ["app d'un autre numéro", { app: { id: 1 } }, /n'est pas celle/],
    ["deux installations", { installations: [installation(), installation({ id: 6 })] }, /2 endroits/],
    ["installation d'une autre app", { installations: [installation({ app_id: 1 })] }, /n'est pas celle/],
    ["une organisation", { installations: [installation({ account: { login: "societe" } })] }, /societe, pas sur moi/],
    ["suspendue", { installations: [installation({ suspended_at: "2026" })] }, /suspendue/],
    ["un droit de plus", { installations: [installation({ permissions: { contents: "write", metadata: "read", workflows: "write" } })] }, /exactement le droit/],
    ["le droit manquant", { installations: [installation({ permissions: { metadata: "read" } })] }, /exactement le droit/],
    ["lecture seule", { installations: [installation({ permissions: { contents: "read", metadata: "read" } })] }, /exactement le droit/],
    ["tous les dépôts", { installations: [installation({ repository_selection: "all" })] }, /tous tes dépôts/],
    ["aucun dépôt", { liste: { total_count: 0, repositories: [] } }, /0 dépôts/],
    ["deux dépôts", { liste: { total_count: 2, repositories: [depot(), depot({ id: 901 })] } }, /2 dépôts/],
    ["dépôt illisible", { liste: { total_count: 1, repositories: [{ id: 900, full_name: "x@evil.example/d" }] } }, /illisible/],
    ["un autre numéro à la relecture", { depot: depot({ id: 901 }) }, /illisible/],
    ["public", { depot: depot({ private: false, visibility: "public" }) }, /pas privé/],
    ["interne à une entreprise", { depot: depot({ visibility: "internal" }) }, /pas privé/],
    ["une copie", { depot: depot({ fork: true }) }, /copie/],
    ["archivé", { depot: depot({ archived: true }) }, /archivé/],
    ["désactivé", { depot: depot({ disabled: true }) }, /désactivé/],
    ["passé chez un autre", { depot: depot({ full_name: "autre/memoires" }) }, /n'est pas sur le compte/],
    ["déjà à autre chose", { branches: [{ name: "master", commit: { sha: "c1" } }] }, /autre chose/],
  ];
  for (const [nom, m, dit] of refus) {
    const { gh, appels } = faux(monde(m));
    const p = await gh.lien(APP, CLE);
    assert.equal(p.ok, false, nom);
    assert.match((p as { raison: string }).raison, dit, nom);
    assert.equal(de(appels, "DELETE", "/installation/token").length, de(appels, "POST", JETONS).length, `${nom} : accès rendu`);
    assert.ok(!de(appels, "POST", JETONS).some((a) => a.body.permissions.contents === "write"), `${nom} : aucun droit d'écrire`);
  }
});

test("où l'humain corrige : installer, régler le droit, ou régler l'installation", async () => {
  const rien = await faux(monde({ installations: [] })).gh.lien(APP, CLE);
  assert.ok(!rien.ok && rien.absente);
  assert.equal(rien.ok ? "" : rien.ouvrir, pageInstallation(APP), "installée nulle part : on mène à la page d'installation");
  const droit = await faux(monde({ installations: [installation({ permissions: { contents: "read", metadata: "read" } })] })).gh.lien(APP, CLE);
  assert.ok(!droit.ok && droit.droits);
  assert.equal(droit.ok ? "" : droit.ouvrir, pageReglagesApp(APP) + "/permissions");
  const tous = await faux(monde({ installations: [installation({ repository_selection: "all" })] })).gh.lien(APP, CLE);
  assert.equal(tous.ok ? "" : tous.ouvrir, pageInstallee(5));
  const casse = await faux(monde({ installations: [installation({ account: { login: "MOI" } })] })).gh.lien(APP, CLE);
  assert.equal(casse.ok, true, "la casse d'un nom de compte ne compte pas");
});

test("le dépôt est jugé sur son dernier commit ; une lecture qui échoue rend quand même l'accès", async () => {
  const vus: unknown[] = [];
  const plein = faux(monde({ branches: [{ name: "main", commit: { sha: "c1" } }] }));
  const l = await plein.gh.lien(APP, CLE, (d, t) => (vus.push([d, t]), "Quelqu'un d'autre a écrit."));
  assert.deepEqual(vus, [[DEPOT, "c1"]]);
  assert.deepEqual(l, { ok: false, raison: "Quelqu'un d'autre a écrit.", ouvrir: pageInstallee(5) });
  for (const branches of [500, new Error("réseau coupé")]) {
    const { gh, appels } = faux(monde({ branches }));
    await assert.rejects(gh.lien(APP, CLE), /500|réseau coupé/);
    assert.equal(de(appels, "DELETE", "/installation/token").length, 1);
  }
  const muet = faux({ ...monde(), "DELETE /installation/token": new Error("réseau") });
  assert.equal((await muet.gh.lien(APP, CLE)).ok, true, "il s'éteint seul et ne sait que lire");
});

test("l'accès d'un envoi : écrire dans ce dépôt, lui seul ; un accès difforme est refusé", async () => {
  const { gh, appels } = faux(monde({ jeton: { token: "ghs_envoi" } }));
  assert.equal(await gh.ouvrirAcces(APP, CLE, 5, DEPOT), "ghs_envoi");
  assert.deepEqual(appels.map((a) => a.body), [{ repository_ids: [900], permissions: { contents: "write", metadata: "read" } }]);
  sansCle(appels);
  for (const jeton of [{}, { token: 12 }, { token: "a b" }, { token: "a\nb" }, { token: "" }]) await assert.rejects(faux(monde({ jeton })).gh.ouvrirAcces(APP, CLE, 5, DEPOT), /accès lisible/);
});

test("la branche distante : absente, présente, ou un dépôt qui sert à autre chose", async () => {
  const branches = (r: Reponse) => faux({ "GET /repositories/900/branches": r }).gh.teteDistante(DEPOT, "ghs_a");
  assert.equal(await branches([]), null);
  assert.equal(await branches(409), null, "un dépôt vide");
  assert.equal(await branches([{ name: "main", commit: { sha: "c1" } }]), "c1");
  await assert.rejects(branches([{ name: "master", commit: { sha: "c1" } }]), /autre chose/);
  await assert.rejects(branches([{ name: "main" }]), /illisible/);
  await assert.rejects(branches({}), /illisibles/);
  await assert.rejects(branches(500), /500/);
});

test("la fin de l'accès : révoqué et vérifié ; sans confirmation, on le dit", async () => {
  const REVOQUER = "DELETE /installation/token";
  const LIRE = "GET /installation/repositories";
  const pas: number[] = [];
  const dormir = async (ms: number) => void pas.push(ms / 1000);
  const bon = faux({ [REVOQUER]: 204, [LIRE]: suite({ total_count: 1 }, 401) });
  assert.equal(await bon.gh.revoquer("ghs_a", dormir), true, "GitHub l'applique avec un délai : on revérifie");
  assert.deepEqual(pas, [1]);
  assert.ok(bon.appels.every((a) => a.headers.authorization === "Bearer ghs_a"));
  assert.equal(await faux({ [REVOQUER]: 401, [LIRE]: 401 }).gh.revoquer("ghs_a", vite), true, "déjà éteint : la lecture fait foi");

  pas.length = 0;
  const vivant = faux({ [REVOQUER]: 204, [LIRE]: { total_count: 1 } });
  assert.equal(await vivant.gh.revoquer("ghs_a", dormir), false, "l'accès répond encore, malgré le 204");
  assert.deepEqual(pas, [1, 2, 3, 4, 5]);
  assert.equal(await faux({ [REVOQUER]: 204, [LIRE]: 403 }).gh.revoquer("ghs_a", vite), false, "seul 401 confirme");
  assert.equal(await faux({ [REVOQUER]: new Error("réseau"), [LIRE]: new Error("réseau") }).gh.revoquer("ghs_a", vite), false);
  assert.equal(await faux({ [REVOQUER]: suite(new Error("réseau"), 204), [LIRE]: 401 }).gh.revoquer("ghs_a", vite), true, "une coupure passagère");
});

test("juste avant la poussée : public, copie, archivé, donné, renommé ou remplacé, le dépôt est refusé", async () => {
  const voir = (o: object, liste?: object) => faux(monde({ depot: depot(o), ...(liste ? { liste } : {}) })).gh.changeDepuis(APP, DEPOT, 5, "ghs_envoi");
  assert.equal(await voir({}), null);
  for (const [o, dit] of [
    [{ private: false, visibility: "public" }, /pas privé/],
    [{ visibility: "internal" }, /pas privé/],
    [{ fork: true }, /copie/],
    [{ archived: true }, /archivé/],
    [{ full_name: "tiers/memoires" }, /pas sur le compte/],
    [{ full_name: "moi/renomme" }, /a changé.*moi\/renomme/],
  ] as const) assert.match((await voir(o))!.raison, dit);
  assert.match((await voir({}, { total_count: 2, repositories: [depot(), depot()] }))!.raison, /un seul est admis/);
  const { gh } = faux({ ...monde({ liste: { total_count: 1, repositories: [depot({ id: 901 })] } }), "GET /repositories/901": depot({ id: 901 }) });
  assert.match((await gh.changeDepuis(APP, DEPOT, 5, "ghs_envoi"))!.raison, /a changé/);
});

// ── reprendre une app déjà créée ──────────────────────────────────────────

const VUE = { id: 77, slug: APP.slug, client_id: APP.client_id, owner: { login: "moi", type: "User" }, permissions: { contents: "write", metadata: "read" }, pem: "PEM_TEMOIN", client_secret: "SECRET_TEMOIN" };

test("reprendre une app : la clé est prouvée au nom de l'App ID, et seule l'identité est gardée", async () => {
  assert.equal(PAGE_APPS, "https://github.com/settings/apps");
  const { gh, appels } = faux({ "GET /app": VUE });
  assert.deepEqual(await gh.reprendreApp(77, CLE), APP);
  assert.equal(appels.length, 1);
  assert.equal(preuveDe(appels[0]!).iss as unknown, 77, "au nom du numéro de l'app");
  sansCle(appels);
});

test("reprendre une app : chaque refus est dit en clair, sans la clé ni la preuve", async () => {
  const cas: [string, Reponse, RegExp][] = [
    ["mauvais numéro", 404, /aucune app sous ce numéro/],
    ["clé qui ne va pas avec", 401, /refuse cette clé pour ce numéro/],
    ["clé d'une autre app", { ...VUE, id: 78 }, /celle d'une autre app/],
    ["organisation", { ...VUE, owner: { login: "societe", type: "Organization" } }, /organisation.*compte personnel/],
    ["propriétaire sans type", { ...VUE, owner: { login: "moi" } }, /compte personnel/],
    ["un droit de plus", { ...VUE, permissions: { contents: "write", metadata: "read", administration: "write" } }, /exactement le droit prévu.*rien gardé ni effacé/],
    ["lecture seule", { ...VUE, permissions: { contents: "read", metadata: "read" } }, /exactement le droit prévu/],
    ["description seule", { ...VUE, permissions: { metadata: "read" } }, /exactement le droit prévu/],
    ["droits absents", { ...VUE, permissions: undefined }, /exactement le droit prévu/],
    ["app incomplète", { ...VUE, slug: "../x" }, /incomplète/],
    ["panne de GitHub", 500, /GitHub répond 500/],
    ["pas de réseau", new Error("fetch failed eyJ"), /GitHub ne répond pas.*réseau/],
  ];
  for (const [nom, reponse, dit] of cas) {
    const e = await faux({ "GET /app": reponse }).gh.reprendreApp(77, CLE).then(() => assert.fail(nom), (x: Error) => x);
    assert.match(e.message, dit, nom);
    assert.doesNotMatch(e.message, /PRIVATE KEY|eyJ|TEMOIN/, nom);
  }
  const rien = faux({});
  await assert.rejects(rien.gh.reprendreApp(77, "pas une clé"), /clé d'app lisible/);
  for (const id of [0, -1, 1.5, Number.NaN]) await assert.rejects(rien.gh.reprendreApp(id, CLE), /App ID/);
  assert.equal(rien.appels.length, 0, "rien n'est demandé à GitHub");
});
