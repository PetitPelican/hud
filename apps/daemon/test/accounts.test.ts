// Les comptes des agents : l'état et la connexion, depuis l'écran, sans terminal.
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { Accounts, readAntigravityLoginStatus, readClaudeAccountMeta, readClaudeStatus, readOpencodeAccounts, readOpencodeDevice } from "../src/accounts.ts";
import { buildServer } from "../src/server.ts";
import { SessionManager } from "../src/sessions.ts";
import { Store } from "../src/store.ts";

const FAKE = join(import.meta.dirname, "fake-agent.mjs");
const dir = mkdtempSync(join(tmpdir(), "cockpit-comptes-"));
/** Une connexion laissée en attente par un essai qui échoue garderait son faux agent, et ce processus, vivants. */
const ouverts: Accounts[] = [];
after(async () => {
  await Promise.all(ouverts.map((a) => a.close()));
  rmSync(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
});
let n = 0;
const faux = (env: Record<string, string>) => () => ({ ok: true as const, cmd: { command: process.execPath, args: [FAKE], env: { ...process.env, ...env } } });
const absent = () => ({ ok: false as const, reason: "la commande d'Antigravity (agy) est introuvable" });

/** Des comptes neufs : chacun son fichier « connecté ». */
function comptes(env: Record<string, string> = {}, opts: Partial<ConstructorParameters<typeof Accounts>[0]> = {}) {
  const claude = join(dir, `claude-${++n}`);
  const agy = join(dir, `agy-${n}`);
  const a = new Accounts({ claude: faux({ FAKE_AUTH_FILE: claude, ...env }), antigravity: faux({ FAKE_AUTH_FILE: agy }), dir: join(dir, `c${n}`), ...opts });
  ouverts.push(a);
  return { a, claude, agy };
}

const until = async (f: () => Promise<boolean>, ms = 20_000) => {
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

test("ce qu'on sait déjà des comptes : un agent lent ne fait pas attendre les autres, un relevé ancien se rend puis se refait", async () => {
  let t = 1_000_000;
  const lent = () => ({ ok: true as const, cmd: { command: process.execPath, args: ["-e", "setTimeout(() => {}, 4000)"], env: { ...process.env } } });
  const { a, claude } = comptes({}, { antigravity: lent, now: () => t });
  await a.one("claude");
  let debut = performance.now();
  assert.deepEqual((await a.connus(200)).map((x) => x.provider), ["claude"], "Antigravity n'a pas répondu : il manque, sans être inventé");
  assert.ok(performance.now() - debut < 2000, "l'agent lent a fait attendre");
  await a.one("antigravity");
  // Six minutes plus tard, Claude s'est connecté : le relevé d'avant part tout de suite, le nouveau suit.
  t += 6 * 60_000;
  writeFileSync(claude, "1");
  debut = performance.now();
  assert.deepEqual((await a.connus(3000)).map((x) => [x.provider, x.connected])[0], ["claude", false]);
  assert.ok(performance.now() - debut < 200, "tout est connu : rien à attendre");
  await until(async () => (await a.connus()).find((x) => x.provider === "claude")!.connected === true);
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

// ── OpenCode : l'humain, 28/12, aux boutons, « 2. Bouton dans HUD d'abord » ──

/** Des comptes avec OpenCode, dont la commande est celle du mode protocole (`opencode acp`), comme dans le service. */
function avecOpencode(env: Record<string, string> = {}) {
  const f = join(dir, `opencode-${++n}`);
  const claude = join(dir, `claude-oc-${n}`);
  const oc = faux({ FAKE_AUTH_FILE: f, ...env })();
  const a = new Accounts({ claude: faux({ FAKE_AUTH_FILE: claude }), antigravity: absent, opencode: () => ({ ok: true, cmd: { ...oc.cmd, args: [...oc.cmd.args, "acp"] } }), dir: join(dir, `o${n}`) });
  return { a, f, claude };
}

test("OpenCode : les comptes connectés se lisent, une sortie illisible n'est pas « non connecté »", () => {
  const une = (c: unknown[]) => JSON.stringify([{ id: "anthropic", connections: [{ id: "x", label: "autre" }] }, { id: "opencode", name: "OpenCode", connections: c }]);
  assert.deepEqual(readOpencodeAccounts(une([{ type: "credential", id: "c1", label: "a@b.fr", method: "oauth" }])), [{ id: "c1", label: "a@b.fr", method: "compte OpenCode" }]);
  assert.deepEqual(readOpencodeAccounts("[]"), []);
  assert.deepEqual(readOpencodeAccounts('[{"id":"anthropic","connections":[{"id":"x"}]}]'), [], "un compte d'un autre service ne compte pas");
  assert.equal(readOpencodeAccounts("Error: service unavailable"), null);
  assert.equal(readOpencodeDevice("Enter code: ABCD-1234\nhttps://opencode.ai/console/dev"), null, "une adresse coupée en route n'est pas lue");
});

test("OpenCode : la carte donne la page et le code, puis le compte connecté ; aucun code à coller", async () => {
  const { a } = avecOpencode({ FAKE_LOGIN_AUTO: "1" });
  const avant = (await a.list()).find((x) => x.provider === "opencode")!;
  assert.deepEqual([avant.installed, avant.connected, avant.version], [true, false, "2.6.7"]);
  await a.login("opencode");
  await until(async () => Boolean((await a.one("opencode")).login?.url));
  const l = (await a.one("opencode")).login!;
  assert.equal(l.url, "https://opencode.ai/console/device?user_code=ABCD-1234&client_id=opencode-cli");
  assert.match(l.message!, /ABCD-1234/);
  assert.equal(l.acceptsCode, false);
  assert.throws(() => a.code("opencode", "ABCD-1234"), /aucune connexion n'attend de code/);
  await until(async () => (await a.one("opencode")).connected === true);
  const s = await a.one("opencode");
  assert.deepEqual([s.login?.status, s.email, s.method], ["done", "a@b.fr", "compte OpenCode"]);
  a.close();
});

test("OpenCode : une page refusée se dit, sans décor de terminal", async () => {
  const { a } = avecOpencode({ FAKE_LOGIN_REFUS: "1" });
  await a.login("opencode");
  await until(async () => (await a.one("opencode")).login?.status === "failed");
  assert.equal((await a.one("opencode")).login!.message, "La connexion n'a pas abouti : Authorization denied");
  a.close();
});

test("OpenCode : se déconnecter ne touche qu'à lui, jamais au compte Claude", async () => {
  const { a, f, claude } = avecOpencode();
  writeFileSync(f, "1");
  writeFileSync(claude, "1");
  assert.equal((await a.one("opencode")).connected, true);
  const s = await a.logout("opencode");
  assert.equal(s.connected, false);
  assert.equal(existsSync(f), false);
  assert.equal(existsSync(claude), true, "le compte Claude reste connecté");
});

test("fermé pendant un relevé : ce qu'il a lancé est arrêté quand il rend la main, et plus rien ne part", async () => {
  const la = mkdtempSync(join(tmpdir(), "cockpit-releve-"));
  // Sourd : ni réponse, ni fin quand son entrée se ferme.
  const sourd = (nom: string) => () => ({
    ok: true as const,
    cmd: { command: process.execPath, args: ["-e", `require("fs").writeFileSync(${JSON.stringify(join(la, nom))}, String(process.pid)); setInterval(() => {}, 1000)`, "--"], env: { ...process.env } },
  });
  const dossier = join(la, "comptes");
  const a = new Accounts({ claude: absent, antigravity: sourd("agy"), opencode: sourd("opencode"), dir: dossier });
  ouverts.push(a);
  const releve = a.list();
  await until(async () => ["agy", "opencode"].every((f) => existsSync(join(la, f)) && readFileSync(join(la, f), "utf8") !== ""));
  const pids = ["agy", "opencode"].map((f) => Number(readFileSync(join(la, f), "utf8")));
  await a.close();
  for (const pid of pids) assert.throws(() => process.kill(pid, 0), { code: "ESRCH" });
  rmSync(la, { recursive: true });
  assert.deepEqual((await releve).map((s) => s.connected), [null, null, null]);
  assert.equal((await a.check("antigravity")).connected, null);
  assert.equal(existsSync(la), false);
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
    // Antigravity et OpenCode ne tiennent pas un deuxième compte ici : le proposer toucherait au principal.
    for (const provider of ["antigravity", "opencode"]) {
      const refus = await fetch(base + "/api/account-profiles", { method: "POST", headers: h, body: JSON.stringify({ provider, label: "Second" }) });
      assert.equal(refus.status, 400, provider);
    }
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

test("se déconnecter d'un compte ajouté : lui seul, sa ligne part, et le principal reprend", async () => {
  const store = new Store(":memory:");
  const mgr = new SessionManager(store, { roots: [dir] });
  const token = "jeton-d-essai-0123456789abcdef";
  const data = mkdtempSync(join(tmpdir(), "profils-"));
  const principal = join(data, "principal-connecte");
  writeFileSync(principal, "1");
  const avant = { ...process.env };
  Object.assign(process.env, { COCKPIT_AGENT_CLAUDE: JSON.stringify([process.execPath, FAKE]), FAKE_AUTH_FILE: principal, FAKE_AUTH_PAR_DOSSIER: "1" });
  const app = await buildServer({ config: { dataDir: data, host: "127.0.0.1", port: 0, token, roots: [dir], webDir: null }, manager: mgr, accounts: comptes().a, providers: () => [] });
  await app.listen({ host: "127.0.0.1", port: 0 });
  const base = `http://127.0.0.1:${(app.server.address() as { port: number }).port}/api/account-profiles`;
  const h = { authorization: `Bearer ${token}`, "content-type": "application/json" };
  const appel = async (chemin: string, corps?: unknown) => (await (await fetch(base + chemin, { headers: h, ...(corps ? { method: "POST", body: JSON.stringify(corps) } : {}) })).json()) as any;
  try {
    const { profile } = await appel("", { provider: "claude", label: "Claude 2" });
    writeFileSync(join(profile.configDir, "connecte"), "1");
    assert.equal((await appel(`/${profile.id}/activate`, {})).active.claude, profile.id);
    assert.equal((await appel(`/${profile.id}/account`)).connected, true);
    assert.equal((await appel(`/${profile.id}/logout`, {})).connected, false);
    const apres = await appel("");
    assert.equal(apres.active.claude, "claude-default", "le principal reprend");
    assert.ok(!apres.profiles.some((p: { id: string }) => p.id === profile.id), "aucune ligne vide ne reste");
    assert.equal(existsSync(join(profile.configDir, "connecte")), false, "sa connexion est effacée, pas seulement oubliée");
    assert.equal(existsSync(principal), true, "le principal reste connecté");
    assert.equal((await fetch(base + "/inconnu/logout", { method: "POST", headers: h, body: "{}" })).status, 404);
  } finally {
    for (const k of ["COCKPIT_AGENT_CLAUDE", "FAKE_AUTH_FILE", "FAKE_AUTH_PAR_DOSSIER"]) avant[k] === undefined ? delete process.env[k] : (process.env[k] = avant[k]);
    await app.close();
    store.close();
    rmSync(data, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
});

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

test("la connexion finie se relit pour de bon, même si un relevé d'avant était encore en route", async () => {
  const { a } = comptes({ FAKE_LOGIN_AUTO: "1" });
  await a.one("claude");
  let finir = (_: unknown) => {};
  const vieux = new Promise((ok) => (finir = ok)).finally(() => (a as any).checking.delete("claude"));
  (a as any).checking.set("claude", vieux);
  await a.login("claude");
  await until(async () => (a as any).view("claude").login?.status === "done");
  finir(null);
  await until(async () => (a as any).view("claude").connected === true);
  a.close();
});

test("le compte principal reste celui de la machine, même si HUD a été relancé depuis un agent d'un autre compte", () => {
  const avant = process.env.CLAUDE_CONFIG_DIR;
  process.env.CLAUDE_CONFIG_DIR = join(tmpdir(), "autre-compte");
  try {
    const env = (compte: Record<string, string>) => {
      const c = providerCommand("claude", compte);
      assert.ok(c.ok);
      return c.cmd.env?.CLAUDE_CONFIG_DIR;
    };
    assert.equal(env({}), undefined);
    assert.equal(env({ CLAUDE_CONFIG_DIR: "/comptes/deux" }), "/comptes/deux");
  } finally {
    if (avant === undefined) delete process.env.CLAUDE_CONFIG_DIR;
    else process.env.CLAUDE_CONFIG_DIR = avant;
  }
});
