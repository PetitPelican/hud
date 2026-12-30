// Ce que l'envoi de la sauvegarde demande à GitHub, contre un faux GitHub : créer l'app, le code d'appareil, la
// portée réelle du jeton, la branche distante, et la fin des deux jetons.
import assert from "node:assert/strict";
import { test } from "node:test";
import { type App, Github, lireApp, lireClient, lireDepot, manifeste, pageCreation, pageInstallation } from "../src/envoi/github.ts";

const APP: App = { id: 77, slug: "hud-sauvegarde-abc", client_id: "Iv23client", owner: "moi" };
const vite = async () => {};

type Appel = { url: string; method: string; headers: Record<string, string>; body: any };
/** Un faux GitHub : une table « méthode adresse » vers une réponse ou une suite de réponses. */
function faux(table: Record<string, unknown>) {
  const appels: Appel[] = [];
  const f = (async (input: string | URL, init: RequestInit = {}) => {
    const url = String(input);
    const a: Appel = { url, method: init.method ?? "GET", headers: init.headers as Record<string, string>, body: typeof init.body === "string" ? JSON.parse(init.body) : null };
    appels.push(a);
    assert.equal(init.redirect, "error", "une redirection ne doit jamais emmener le jeton ailleurs");
    let r = table[`${a.method} ${url.split("?")[0]}`];
    if (Array.isArray(r) && (r as { suite?: true }).suite) r = r.length > 1 ? r.shift() : r[0];
    if (r instanceof Error) throw r;
    if (r === undefined) return new Response(JSON.stringify({ message: "inconnu" }), { status: 404 });
    if (typeof r === "number") return new Response("{}", { status: r });
    return new Response(JSON.stringify(r), { status: 200 });
  }) as typeof fetch;
  return { gh: new Github(f), appels };
}
const suite = (...r: unknown[]) => Object.assign(r, { suite: true as const });

const JETON = "https://github.com/login/oauth/access_token";
const CODE = "https://github.com/login/device/code";
const API = "https://api.github.com";
const installation = (o: object = {}) => ({ id: 5, app_id: 77, account: { login: "moi" }, repository_selection: "selected", permissions: { contents: "write", metadata: "read" }, suspended_at: null, ...o });
const depot = (o: object = {}) => ({ id: 900, full_name: "moi/memoires", private: true, visibility: "private", fork: false, archived: false, disabled: false, ...o });
const monde = (o: { moi?: object; installations?: object[]; liste?: object; depot?: object } = {}) => ({
  [`GET ${API}/user`]: o.moi ?? { login: "moi" },
  [`GET ${API}/user/installations`]: { installations: o.installations ?? [installation()] },
  [`GET ${API}/user/installations/5/repositories`]: o.liste ?? { total_count: 1, repositories: [depot()] },
  [`GET ${API}/repositories/900`]: o.depot ?? depot(),
});

test("le manifeste : un seul droit d'écriture (le contenu), ni webhook, ni retour de connexion, pas publique", () => {
  const m = manifeste("abc123", "http://127.0.0.1:5/creee") as Record<string, any>;
  assert.deepEqual(m.default_permissions, { contents: "write", metadata: "read" });
  assert.equal(m.public, false);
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
});

test("app et dépôt relus : la forme exacte, ou rien ; un champ détourné ne devient pas une adresse", () => {
  assert.deepEqual(lireApp({ ...APP, client_secret: "s", pem: "p" }), APP, "aucun secret n'est repris");
  for (const ko of [null, {}, { ...APP, id: 0 }, { ...APP, slug: "../x" }, { ...APP, owner: "a/b" }, { ...APP, client_id: "a b c d e" }]) assert.equal(lireApp(ko), null);
  assert.deepEqual(lireDepot({ id: 1, full_name: "moi/d.x", x: 1 }), { id: 1, full_name: "moi/d.x" });
  for (const ko of [null, { id: 1 }, { id: 1, full_name: "moi" }, { id: 1, full_name: "moi/a/b" }, { id: 1, full_name: "x@evil.example/d" }]) assert.equal(lireDepot(ko), null);
});

async function creer(reponse: unknown, geste: (base: string, state: string) => Promise<void>) {
  const { gh } = faux({ [`POST ${API}/app-manifests/CODE-APP/conversions`]: reponse });
  let suivre!: (u: URL) => void;
  const ouverte = new Promise<URL>((ok) => (suivre = ok));
  const p = gh.creerApp((u) => suivre(new URL(u)), AbortSignal.timeout(10_000));
  p.catch(() => {}); // le refus est lu plus bas, une fois le geste fini
  const u = await ouverte;
  await geste(u.origin, u.searchParams.get("state")!);
  return { p, base: u.origin };
}
const CREEE = { id: 77, slug: APP.slug, client_id: APP.client_id, client_secret: "SECRET", pem: "CLE-PRIVEE", webhook_secret: "WH", owner: { login: "moi", type: "User" } };

test("créer l'app : l'écouteur refuse un mauvais state, enchaîne sur GitHub, ne garde aucun secret, puis se ferme", async () => {
  const { p, base } = await creer(CREEE, async (b, state) => {
    assert.equal((await fetch(`${b}/creer?state=faux`)).status, 400);
    assert.equal((await fetch(`${b}/creee?code=CODE-APP&state=faux`)).status, 400);
    assert.match(await (await fetch(`${b}/creer?state=${state}`)).text(), /https:\/\/github\.com\/settings\/apps\/new\?state=/);
    assert.equal((await fetch(`${b}/creee?code=CODE-APP&state=${state}`)).status, 200);
  });
  const app = await p;
  assert.deepEqual(app, APP);
  assert.doesNotMatch(JSON.stringify(app), /SECRET|CLE-PRIVEE|WH/);
  await assert.rejects(fetch(`${base}/creer`));
});

test("chaque ouverture de la page propose un nom neuf : le précédent a pu être pris sans que HUD le sache", async () => {
  const noms = new Set<string>();
  const { p } = await creer(CREEE, async (b, state) => {
    for (let i = 0; i < 2; i++) noms.add(/HUD sauvegarde [0-9a-f]{6}/.exec(await (await fetch(`${b}/creer?state=${state}`)).text())![0]);
    await fetch(`${b}/creee?code=CODE-APP&state=${state}`);
  });
  await p;
  assert.equal(noms.size, 2);
});

test("l'identifiant collé : celui d'une GitHub App, jamais un secret ni une OAuth App", () => {
  assert.equal(lireClient(" Iv23liAbCdEfGhIjKlMn\n"), "Iv23liAbCdEfGhIjKlMn");
  assert.equal(lireClient("Iv1.0123456789abcdef"), "Iv1.0123456789abcdef");
  for (const ko of ["", "Iv23", "Ov23liAbCdEfGhIjKlMn", "0123456789abcdef0123456789abcdef01234567", "-----BEGIN RSA PRIVATE KEY-----", "Iv23liAbCd EfGhIjKlMn", "123456"]) assert.equal(lireClient(ko), null, ko);
});

test("reprendre une app : seulement celle de l'humain, prouvée par GitHub ; le moindre doute est un non", async () => {
  const client = "Iv23liAbCdEfGhIjKlMn";
  const vue = (o: object = {}) => ({ id: 77, client_id: client, owner: { login: "moi", type: "User" }, ...o });
  const essai = (o: { inst?: object[]; app?: unknown } = {}) =>
    faux({ ...monde({ installations: o.inst ?? [{ ...installation(), app_slug: "mon-app" }] }), [`GET ${API}/apps/mon-app`]: "app" in o ? o.app : vue() }).gh.identifier(client, "ghu_x");
  assert.deepEqual(await essai(), { ok: true, app: { id: 77, slug: "mon-app", client_id: client, owner: "moi" } });
  const vide = await essai({ inst: [] });
  assert.ok(!vide.ok && vide.installer, "pas installée : un geste à faire, pas un refus");
  const non: [string, Parameters<typeof essai>[0], RegExp][] = [
    ["à un autre", { app: vue({ owner: { login: "autre", type: "User" } }) }, /n'est pas une app de ton compte/],
    ["à une organisation", { app: vue({ owner: { login: "moi", type: "Organization" } }) }, /n'est pas une app de ton compte/],
    ["illisible", { app: 404 }, /ne dit pas à qui/],
    ["un autre identifiant", { app: vue({ client_id: "Iv23autre000000" }) }, /pas celle de cet identifiant/],
    ["un autre numéro", { app: vue({ id: 78 }) }, /pas celle de cet identifiant/],
    ["deux endroits", { inst: [installation(), installation()] }, /2 endroits/],
    ["nom détourné", { inst: [{ ...installation(), app_slug: "../user" }] }, /illisible/],
  ];
  for (const [nom, o, dit] of non) {
    const r = await essai(o);
    assert.ok(!r.ok && !r.installer, nom);
    assert.match(r.ok ? "" : r.raison, dit, nom);
  }
});

test("créer l'app dans une organisation : refusé ; abandonner ferme l'écouteur", async () => {
  const { p } = await creer({ ...CREEE, owner: { login: "societe", type: "Organization" } }, async (b, state) => {
    assert.equal((await fetch(`${b}/creee?code=CODE-APP&state=${state}`)).status, 500);
  });
  await assert.rejects(p, /compte personnel/);
  const arret = new AbortController();
  await assert.rejects(faux({}).gh.creerApp(() => arret.abort(), arret.signal), /abandonnée/);
});

test("le code : demandé avec l'app seule, sans secret ; case non cochée dite ; un code difforme refusé", async () => {
  const { gh, appels } = faux({ [`POST ${CODE}`]: suite({ error: "device_flow_disabled" }, { device_code: "D", user_code: "WDJB-MJHT", verification_uri: "https://evil.example", expires_in: 900, interval: 5 }, { device_code: "D", user_code: "<b>" }) });
  assert.equal(await gh.demanderCode(APP), "inactif");
  assert.deepEqual(await gh.demanderCode(APP), { appareil: "D", code: "WDJB-MJHT", intervalle: 5, duree: 900 }, "l'adresse rendue par GitHub n'est jamais reprise");
  await assert.rejects(gh.demanderCode(APP), /illisible/);
  assert.deepEqual(appels[0]!.body, { client_id: APP.client_id });
});

test("attendre le jeton : patiente, ralentit quand GitHub le demande, survit à une coupure ; refus et expiration dits", async () => {
  const c = { appareil: "D", code: "WDJB-MJHT", intervalle: 5, duree: 900 };
  const pas: number[] = [];
  const s = new AbortController().signal;
  const { gh } = faux({ [`POST ${JETON}`]: suite({ error: "authorization_pending" }, { error: "slow_down" }, new Error("réseau"), { access_token: "ghu_a", refresh_token: "ghr_a" }) });
  assert.deepEqual(await gh.attendreJetons(APP, c, s, async (ms) => void pas.push(ms / 1000)), { acces: "ghu_a", renouvellement: "ghr_a" });
  assert.deepEqual(pas, [5, 5, 10, 10]);
  assert.equal(await faux({ [`POST ${JETON}`]: { error: "access_denied" } }).gh.attendreJetons(APP, c, s, vite), "refuse");
  assert.equal(await faux({ [`POST ${JETON}`]: { error: "expired_token" } }).gh.attendreJetons(APP, c, s, vite), "expire");
  let t = 0;
  assert.equal(await faux({ [`POST ${JETON}`]: { error: "authorization_pending" } }).gh.attendreJetons(APP, c, s, async (ms) => void (t += ms), () => t), "expire", "GitHub muet : le code meurt quand même au bout de 15 min");
});

test("la portée : un seul dépôt, privé, sur le bon compte, avec le seul droit prévu", async () => {
  assert.deepEqual(await faux(monde()).gh.portee(APP, "ghu_a"), { ok: true, depot: { id: 900, full_name: "moi/memoires" } });
  const refus: [string, Parameters<typeof monde>[0], RegExp][] = [
    ["un autre compte valide le code", { moi: { login: "autre" } }, /validé par le compte autre/],
    ["deux installations", { installations: [installation(), installation({ id: 6 })] }, /2 endroits/],
    ["une autre app", { installations: [installation({ app_id: 1 })] }, /n'est pas celle/],
    ["une organisation", { installations: [installation({ account: { login: "societe" } })] }, /societe/],
    ["suspendue", { installations: [installation({ suspended_at: "2026" })] }, /suspendue/],
    ["un droit de plus", { installations: [installation({ permissions: { contents: "write", metadata: "read", workflows: "write" } })] }, /exactement le droit/],
    ["pas le droit d'écrire", { installations: [installation({ permissions: { contents: "read", metadata: "read" } })] }, /exactement le droit/],
    ["tous les dépôts", { installations: [installation({ repository_selection: "all" })] }, /tous tes dépôts/],
    ["deux dépôts", { liste: { total_count: 2, repositories: [depot(), depot({ id: 901 })] } }, /2 dépôts/],
    ["public", { depot: depot({ private: false, visibility: "public" }) }, /pas privé/],
    ["interne à une entreprise", { depot: depot({ visibility: "internal" }) }, /pas privé/],
    ["une copie", { depot: depot({ fork: true }) }, /copie/],
    ["archivé", { depot: depot({ archived: true }) }, /archivé/],
    ["passé chez un autre", { depot: depot({ full_name: "autre/memoires" }) }, /n'est pas sur le compte/],
  ];
  for (const [nom, m, dit] of refus) {
    const p = await faux(monde(m)).gh.portee(APP, "ghu_a");
    assert.equal(p.ok, false, nom);
    assert.match((p as { raison: string }).raison, dit, nom);
  }
  const rien = await faux(monde({ installations: [] })).gh.portee(APP, "ghu_a");
  assert.equal((rien as { ouvrir: string }).ouvrir, pageInstallation(APP), "installée nulle part : on mène à la page d'installation");
});

test("la branche distante : absente, présente, ou un dépôt qui sert à autre chose", async () => {
  const branches = (r: unknown) => faux({ [`GET ${API}/repositories/900/branches`]: r }).gh.teteDistante({ id: 900, full_name: "moi/memoires" }, "ghu_a");
  assert.equal(await branches([]), null);
  assert.equal(await branches(409), null, "un dépôt vide");
  assert.equal(await branches([{ name: "main", commit: { sha: "c1" } }]), "c1");
  await assert.rejects(branches([{ name: "master", commit: { sha: "c1" } }]), /autre chose/);
  await assert.rejects(branches(500), /500/);
});

test("la fin des jetons : les deux révoqués, et vérifiés ; sans confirmation, on le dit", async () => {
  const j = { acces: "ghu_a", renouvellement: "ghr_a" };
  const REVOQUER = `POST ${API}/credentials/revoke`;
  const MOI = `GET ${API}/user`;
  const bon = faux({ [REVOQUER]: 202, [MOI]: suite({ login: "moi" }, 401), [`POST ${JETON}`]: { error: "bad_refresh_token" } });
  assert.equal(await bon.gh.revoquer(APP, j, vite), true, "GitHub l'applique avec un délai : on revérifie");
  const demandes = bon.appels.filter((a) => a.url.endsWith("/revoke"));
  assert.equal(demandes.length, 1);
  assert.deepEqual(demandes[0]!.body, { credentials: ["ghu_a", "ghr_a"] });

  assert.equal(await faux({ [REVOQUER]: 202, [MOI]: { login: "moi" } }).gh.revoquer(APP, j, vite), false, "le jeton répond encore");
  assert.equal(await faux({ [REVOQUER]: 422, [MOI]: { login: "moi" } }).gh.revoquer(APP, j, vite), false);
  assert.equal(await faux({ [REVOQUER]: new Error("réseau"), [MOI]: new Error("réseau") }).gh.revoquer(APP, j, vite), false);

  const vivant = faux({ [REVOQUER]: 202, [MOI]: 401, [`POST ${JETON}`]: { access_token: "ghu_b", refresh_token: "ghr_b" } });
  assert.equal(await vivant.gh.revoquer(APP, j, vite), false, "le jeton de renouvellement vivait encore");
  assert.deepEqual(vivant.appels.filter((a) => a.url.endsWith("/revoke")).at(-1)!.body, { credentials: ["ghu_b", "ghr_b"] }, "ce qu'il a donné est éteint aussi");
});
