// Les routes git : réservées à l'humain, et rien pendant le tour d'un agent — vérifié par le service lui-même.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import type { FastifyInstance } from "fastify";
import { relayToken } from "../src/relay.ts";
import { buildServer } from "../src/server.ts";
import { SessionManager } from "../src/sessions.ts";
import { Store } from "../src/store.ts";

const TOKEN = "jeton-d-essai-0123456789abcdef";
let dir: string;
let repo: string;
let store: Store;
let mgr: SessionManager;
let app: FastifyInstance;
let id: string;

const g = (...args: string[]) => execFileSync("git", args, { cwd: repo, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
const attendre = async (ok: () => boolean) => {
  for (let i = 0; i < 800 && !ok(); i++) await new Promise((r) => setTimeout(r, 10));
  assert.ok(ok());
};

before(async () => {
  dir = realpathSync.native(mkdtempSync(join(tmpdir(), "cockpit-depot-routes-")));
  writeFileSync(join(dir, "gitconfig"), "");
  process.env.GIT_CONFIG_GLOBAL = join(dir, "gitconfig");
  process.env.GIT_CONFIG_NOSYSTEM = "1";
  repo = join(dir, "Projet");
  mkdirSync(repo);
  g("init", "-q", "-b", "main");
  g("config", "user.name", "Essai");
  g("config", "user.email", "essai@example.invalid");
  g("config", "commit.gpgsign", "false");
  writeFileSync(join(repo, "a.txt"), "un\n");
  g("add", "-A");
  g("commit", "-q", "-m", "départ");
  store = new Store(":memory:");
  mgr = new SessionManager(store, {
    roots: [dir],
    attachmentsDir: join(dir, "attachments"),
    command: () => ({ ok: true, cmd: { command: process.execPath, args: [join(import.meta.dirname, "fake-agent.mjs")], env: { ...process.env } } }),
  });
  app = await buildServer({ config: { dataDir: dir, host: "127.0.0.1", port: 0, token: TOKEN, roots: [dir], webDir: null, allowedHosts: [] }, manager: mgr, providers: () => [] });
  id = (await mgr.create({ provider: "claude", cwd: repo } as Parameters<SessionManager["create"]>[0])).id;
});

after(async () => {
  await app.close();
  await mgr.shutdown();
  store.close();
  rmSync(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
});

const appel = (method: "GET" | "POST", chemin: string, headers: Record<string, string> = { authorization: "Bearer " + TOKEN }, payload?: object) =>
  app.inject({ method, url: `/api/sessions/${id}/depot${chemin}`, headers: { host: "127.0.0.1", ...headers }, ...(payload ? { payload } : {}) });

const QUI_CHANGENT = ["/recuperer", "/defaire", "/jeter", "/fusionner", "/reprendre", "/abandonner", "/basculer", "/branche", "/renommer", "/cote", "/cote/reprendre"];
const GESTES = ["/commit", "/pousser", "/verifier", "/ignorer", "/supprimer", "/cote/oublier", "/etiquette", "/etiquette/retirer", "/etiquette/envoyer", "/serveur", "/serveur/retirer", ...QUI_CHANGENT];

test("sans jeton, ou avec le jeton d'un agent, rien : ni lire ni agir", async () => {
  const agent = { authorization: "Bearer " + relayToken(TOKEN, id), "x-cockpit-session": id };
  for (const headers of [{}, agent] as Record<string, string>[]) {
    assert.equal((await appel("GET", "", headers)).statusCode, 401);
    assert.equal((await appel("GET", "/commit/" + g("rev-parse", "HEAD"), headers)).statusCode, 401);
    for (const c of ["/fichier?path=a.txt", "/cote/" + g("rev-parse", "HEAD")]) assert.equal((await appel("GET", c, headers)).statusCode, 401, c);
    for (const c of GESTES) assert.equal((await appel("POST", c, headers, {})).statusCode, 401, c);
  }
});

test("pendant le tour de l'agent, le service refuse chaque geste ; au repos, le commit passe", async () => {
  writeFileSync(join(repo, "a.txt"), "deux\n");
  const corps = { message: "par l'humain", fichiers: ["a.txt"] };
  const tour = mgr.prompt(id, "permission");
  await attendre(() => mgr.get(id)!.status === "waiting_permission");
  const head = g("rev-parse", "HEAD");
  for (const c of GESTES) {
    const r = await appel("POST", c, undefined, corps);
    assert.equal(r.statusCode, 409, c);
    assert.match(r.json().error, /travaille encore/);
  }
  assert.equal(g("rev-parse", "HEAD"), head);
  assert.equal((await appel("GET", "")).json().travail, true);
  await mgr.cancel(id);
  await tour.catch(() => {});
  await attendre(() => !["running", "waiting_permission"].includes(mgr.get(id)!.status));

  const lu = (await appel("GET", "")).json();
  assert.equal(lu.repo, true);
  assert.equal(lu.travail, false);
  assert.deepEqual(lu.fichiers.map((f: { path: string }) => f.path), ["a.txt"]);
  const r = await appel("POST", "/commit", undefined, corps);
  assert.equal(r.statusCode, 200, r.body);
  assert.equal(g("log", "-1", "--format=%s"), "par l'humain");
  assert.deepEqual((await appel("GET", "")).json().fichiers, [], "la relecture d'après ne reprend pas l'ancienne");
  assert.equal((await appel("POST", "/commit", undefined, { message: "m", fichiers: "a.txt" })).statusCode, 400);
});

test("un geste qui changerait les fichiers d'un autre agent au travail dans ce dépôt : refusé", async () => {
  const autre = (await mgr.create({ provider: "claude", cwd: repo } as Parameters<SessionManager["create"]>[0])).id;
  const tour = mgr.prompt(autre, "permission");
  await attendre(() => mgr.get(autre)!.status === "waiting_permission");
  for (const c of QUI_CHANGENT) {
    const r = await appel("POST", c, undefined, {});
    assert.equal(r.statusCode, 400, c);
    assert.match(r.json().error, /travaille dans ce dépôt/, c);
  }
  await mgr.cancel(autre);
  await tour.catch(() => {});
});
