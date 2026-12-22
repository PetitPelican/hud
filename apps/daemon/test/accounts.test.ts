// Les comptes des agents : l'état et la connexion, depuis l'écran, sans terminal.
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { Accounts, readAntigravityLoginStatus, readClaudeAccountMeta, readClaudeStatus } from "../src/accounts.ts";
import { buildServer } from "../src/server.ts";
import { SessionManager } from "../src/sessions.ts";
import { Store } from "../src/store.ts";

const FAKE = join(import.meta.dirname, "fake-agent.mjs");
const dir = mkdtempSync(join(tmpdir(), "cockpit-comptes-"));
after(() => rmSync(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }));
let n = 0;
const faux = (env: Record<string, string>) => () => ({ ok: true as const, cmd: { command: process.execPath, args: [FAKE], env: { ...process.env, ...env } } });
const absent = () => ({ ok: false as const, reason: "la commande d'Antigravity (agy) est introuvable" });

/** Des comptes neufs : chacun son fichier « connecté ». */
function comptes(env: Record<string, string> = {}, opts: Partial<ConstructorParameters<typeof Accounts>[0]> = {}) {
  const claude = join(dir, `claude-${++n}`);
  const agy = join(dir, `agy-${n}`);
  const a = new Accounts({ claude: faux({ FAKE_AUTH_FILE: claude, ...env }), antigravity: faux({ FAKE_AUTH_FILE: agy }), dir: join(dir, `c${n}`), ...opts });
  return { a, claude, agy };
}

const until = async (f: () => Promise<boolean>, ms = 8000) => {
  const end = Date.now() + ms;
  while (!(await f())) {
    if (Date.now() > end) throw new Error("trop long");
    await new Promise((r) => setTimeout(r, 40));
  }
};

test("l'état de Claude relu dans la sortie de sa commande", () => {
  assert.deepEqual(readClaudeStatus('{\n  "loggedIn": false,\n  "authMethod": "none"\n}'), { connected: false, method: null, email: null, organization: null });
  assert.deepEqual(readClaudeStatus('avertissement\n{"loggedIn": true, "authMethod": "claudeai"}'), { connected: true, method: "forfait Claude", email: null, organization: null });
  assert.deepEqual(readClaudeStatus('{"loggedIn": true, "authMethod": "inconnue"}'), { connected: true, method: "inconnue", email: null, organization: null });
  assert.deepEqual(readClaudeStatus('{"loggedIn": true, "authMethod": "claude.ai", "email": "a@b.fr", "orgName": "Acme"}'), { connected: true, method: "forfait Claude", email: "a@b.fr", organization: "Acme" });
  assert.equal(readClaudeStatus("rien"), null);
  assert.equal(readClaudeStatus('{"autre": 1}'), null);
});

test("lecture des adresses e-mail Claude (.claude.json) et Antigravity (agy login --status)", () => {
  const cfg = mkdtempSync(join(tmpdir(), "hud-claude-meta-"));
  try {
    writeFileSync(join(cfg, ".claude.json"), JSON.stringify({ oauthAccount: { emailAddress: "alice@exemple.fr", organizationName: "Atelier" } }), "utf8");
    assert.deepEqual(readClaudeAccountMeta(cfg), { email: "alice@exemple.fr", organization: "Atelier" });
  } finally {
    rmSync(cfg, { recursive: true, force: true });
  }
  assert.deepEqual(readAntigravityLoginStatus("Signed in as user@gmail.com (Google OAuth).\n"), { connected: true, email: "user@gmail.com" });
  assert.deepEqual(readAntigravityLoginStatus("Not signed in."), { connected: false, email: null });
  assert.equal(readAntigravityLoginStatus("unknown output"), null);
});

test("les deux agents non connectés, puis Antigravity absent de la machine", async () => {
  const { a } = comptes();
  const [c, g] = await a.list();
  assert.equal(c!.provider, "claude");
  assert.equal(c!.installed, true);
  assert.equal(c!.connected, false);
  assert.equal(c!.version, "2.1.999");
  assert.equal(g!.connected, false);
  assert.equal(g!.version, "0");
  const b = new Accounts({ claude: faux({}), antigravity: absent, dir: join(dir, "absent") });
  const g2 = (await b.list())[1]!;
  assert.equal(g2.installed, false);
  assert.equal(g2.connected, null);
  assert.match(g2.detail!, /introuvable/);
});

test("Claude : la page revient d'elle-même, le compte est connecté", async () => {
  const { a, claude } = comptes({ FAKE_LOGIN_AUTO: "1" });
  const s = await a.login("claude");
  assert.equal(s.login?.status, "waiting");
  await until(async () => (await a.list()).find((x) => x.provider === "claude")!.login?.status === "done");
  assert.ok(existsSync(claude));
  await until(async () => (await a.list())[0]!.connected === true);
  assert.equal((await a.list())[0]!.method, "forfait Claude");
});

test("Claude loin de la machine : l'adresse de la page, puis le code collé", async () => {
  const { a, claude } = comptes();
  await a.login("claude");
  await until(async () => !!(await a.list())[0]!.login?.url);
  const l = (await a.list())[0]!.login!;
  assert.equal(l.url, "https://claude.ai/oauth/authorize?faux=1");
  assert.equal(l.acceptsCode, true);
  assert.throws(() => a.code("claude", "deux mots"), /ne se lit pas/);
  assert.throws(() => a.code("antigravity", "x"), /aucune connexion/);
  a.code("claude", "  bon-code \n");
  await until(async () => (await a.list())[0]!.login?.status === "done");
  assert.ok(existsSync(claude));
  assert.equal((await a.list())[0]!.login?.acceptsCode, false);
});

test("Claude : un mauvais code fait échouer la connexion, avec ce que la commande a dit", async () => {
  const { a, claude } = comptes();
  await a.login("claude");
  await until(async () => !!(await a.list())[0]!.login?.url);
  a.code("claude", "mauvais");
  await until(async () => (await a.list())[0]!.login?.status === "failed");
  assert.match((await a.list())[0]!.login!.message!, /Invalid code/);
  assert.equal(existsSync(claude), false);
  assert.throws(() => a.code("claude", "bon-code"), /aucune connexion/);
});

test("une connexion qui traîne abandonne ; en relancer une remplace la précédente", async () => {
  const { a } = comptes({}, { loginMs: 300 });
  await a.login("claude");
  await until(async () => (await a.list())[0]!.login?.status === "failed");
  assert.match((await a.list())[0]!.login!.message!, /à temps/);
  const { a: b, claude } = comptes();
  await b.login("claude");
  await until(async () => !!(await b.list())[0]!.login?.url);
  await b.login("claude");
  await until(async () => !!(await b.list())[0]!.login?.url);
  b.code("claude", "bon-code");
  await until(async () => (await b.list())[0]!.login?.status === "done");
  assert.ok(existsSync(claude));
  b.cancel("claude");
  assert.equal((await b.list())[0]!.login, null);
});

test("Antigravity : la connexion passe par le protocole, et sa session s'ouvre ensuite", async () => {
  const { a, agy } = comptes();
  assert.equal((await a.list())[1]!.connected, false);
  const s = await a.login("antigravity");
  assert.equal(s.login?.acceptsCode, false);
  await until(async () => (await a.list())[1]!.login?.status === "done");
  assert.ok(existsSync(agy));
  await until(async () => (await a.list(true))[1]!.connected === true);
  await assert.rejects(a.logout("antigravity"), /depuis Antigravity/);
});

test("Antigravity 1.5.27+ : déconnexion native par le protocole ACP (`logout`)", async () => {
  const agy = join(dir, `agy-logout-${++n}`);
  const a = new Accounts({
    claude: faux({ FAKE_AUTH_FILE: join(dir, `cl-logout-${n}`) }),
    antigravity: faux({ FAKE_AUTH_FILE: agy, FAKE_AUTH_LOGOUT: "1" }),
    dir: join(dir, `c-logout-${n}`),
  });
  await a.login("antigravity");
  await until(async () => existsSync(agy) && (await a.list(true))[1]!.connected === true);
  const s = await a.logout("antigravity");
  assert.equal(s.connected, false);
  assert.equal(existsSync(agy), false);
});

test("Claude : se déconnecter efface le compte de la machine", async () => {
  const { a, claude } = comptes({ FAKE_LOGIN_AUTO: "1" });
  await a.login("claude");
  await until(async () => existsSync(claude) && (await a.list(true))[0]!.connected === true);
  const s = await a.logout("claude");
  assert.equal(s.connected, false);
  assert.equal(existsSync(claude), false);
});

test("par le service : jeton exigé, agent inconnu refusé, code transmis", async () => {
  const store = new Store(":memory:");
  const mgr = new SessionManager(store, { roots: [dir] });
  const token = "jeton-d-essai-0123456789abcdef";
  const { a, claude } = comptes();
  const app = await buildServer({ config: { dataDir: dir, host: "127.0.0.1", port: 0, token, roots: [dir], webDir: null }, manager: mgr, accounts: a, providers: () => [] });
  await app.listen({ host: "127.0.0.1", port: 0 });
  const base = `http://127.0.0.1:${(app.server.address() as { port: number }).port}`;
  const h = { authorization: `Bearer ${token}`, "content-type": "application/json" };
  try {
    assert.equal((await fetch(base + "/api/accounts")).status, 401);
    const l = (await (await fetch(base + "/api/accounts", { headers: h })).json()) as { accounts: unknown[] };
    assert.equal(l.accounts.length, 2);
    assert.equal((await fetch(base + "/api/accounts/autre/login", { method: "POST", headers: h, body: "{}" })).status, 404);
    assert.equal((await fetch(base + "/api/accounts/claude/login", { method: "POST", headers: h, body: "{}" })).status, 200);
    await until(async () => !!((await (await fetch(base + "/api/accounts", { headers: h })).json()) as { accounts: { login?: { url?: string } }[] }).accounts[0]!.login?.url);
    assert.equal((await fetch(base + "/api/accounts/claude/code", { method: "POST", headers: h, body: JSON.stringify({ code: 3 }) })).status, 400);
    assert.equal((await fetch(base + "/api/accounts/claude/code", { method: "POST", headers: h, body: JSON.stringify({ code: "bon-code" }) })).status, 200);
    await until(async () => existsSync(claude));
    assert.equal((await fetch(base + "/api/accounts/antigravity/logout", { method: "POST", headers: h, body: "{}" })).status, 400);
  } finally {
    await app.close();
    store.close();
  }
});

test("ajouter un compte ne bascule pas dessus ; un compte inconnu ne se connecte pas", async () => {
  const store = new Store(":memory:");
  const mgr = new SessionManager(store, { roots: [dir] });
  const token = "jeton-d-essai-0123456789abcdef";
  const data = mkdtempSync(join(tmpdir(), "profils-"));
  const app = await buildServer({ config: { dataDir: data, host: "127.0.0.1", port: 0, token, roots: [dir], webDir: null }, manager: mgr, accounts: comptes().a, providers: () => [] });
  await app.listen({ host: "127.0.0.1", port: 0 });
  const base = `http://127.0.0.1:${(app.server.address() as { port: number }).port}`;
  const h = { authorization: `Bearer ${token}`, "content-type": "application/json" };
  try {
    const r = (await (await fetch(base + "/api/account-profiles", { method: "POST", headers: h, body: JSON.stringify({ provider: "claude", label: "Second" }) })).json()) as {
      profile: { id: string };
      active: { claude: string };
    };
    assert.equal(r.active.claude, "claude-default");
    assert.notEqual(r.profile.id, "claude-default");
    // Basculer reste un geste à part.
    const b = (await (await fetch(base + `/api/account-profiles/${r.profile.id}/activate`, { method: "POST", headers: h, body: "{}" })).json()) as { active: { claude: string } };
    assert.equal(b.active.claude, r.profile.id);
    assert.equal((await fetch(base + "/api/account-profiles/inconnu/account", { headers: h })).status, 404);
    assert.equal((await fetch(base + "/api/account-profiles/inconnu/login", { method: "POST", headers: h, body: "{}" })).status, 404);
    assert.equal((await fetch(base + `/api/account-profiles/${r.profile.id}/code`, { method: "POST", headers: h, body: JSON.stringify({ code: 3 }) })).status, 400);
  } finally {
    await app.close();
    store.close();
    rmSync(data, { recursive: true, force: true });
  }
});

// La CLI de Claude se lance directement, cachée : par « --cli » de l'adaptateur, elle
// naissait sans console et Windows 11 ouvrait une fenêtre de Terminal (mesuré le 10/12/2026).
import { existsSync as exists } from "node:fs";
import { claudeCli, providerCommand } from "../src/config.ts";

test("la CLI de Claude se trouve à côté de l'adaptateur et se lance sans lui", async () => {
  const c = providerCommand("claude");
  if (!c.ok) return; // adaptateur absent : rien à dire ici
  const direct = await claudeCli(c.cmd);
  assert.ok(direct, "la CLI de Claude est introuvable");
  assert.ok(exists(direct.command), direct.command);
  assert.deepEqual(direct.args, []);
  assert.equal(direct.env?.ELECTRON_RUN_AS_NODE, undefined, "la CLI n'est pas un programme Node");
});

test("un agent qui n'est pas l'adaptateur garde le détour par --cli", async () => {
  assert.equal(await claudeCli({ command: process.execPath, args: ["fake-agent.mjs"] }), null);
  assert.equal(await claudeCli({ command: "agy", args: [] }), null);
});
