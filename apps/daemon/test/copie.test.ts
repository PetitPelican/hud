// Une session dans sa copie isolée, de bout en bout dans le service : l'agent y
// travaille sans toucher au dépôt de l'humain, son travail se valide et se
// pousse (vers un dépôt local : rien ne sort de la machine), et supprimer la
// session ne perd rien.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import type { FastifyInstance } from "fastify";
import { buildServer } from "../src/server.ts";
import { SessionManager } from "../src/sessions.ts";
import { Store } from "../src/store.ts";

const FAKE = join(import.meta.dirname, "fake-agent.mjs");
const TOKEN = "jeton-d-essai-0123456789abcdef";
const auth = { authorization: "Bearer " + TOKEN, "content-type": "application/json" };
let dir: string;
let repo: string;
let bare: string;
let copies: string;
let store: Store;
let mgr: SessionManager;
let app: FastifyInstance;
let base: string;

const g = (cwd: string, ...args: string[]) => execFileSync("git", args, { cwd, encoding: "utf8" }).trim();
const api = async (method: string, path: string, body?: unknown) => {
  const r = await fetch(`http://${base}${path}`, { method, headers: body === undefined && method !== "POST" ? { authorization: auth.authorization } : auth, ...(body !== undefined || method === "POST" ? { body: JSON.stringify(body ?? {}) } : {}) });
  return { status: r.status, body: (await r.json().catch(() => null)) as any };
};
const repos = async (id: string) => {
  for (let i = 0; i < 600 && mgr.get(id)!.status !== "idle"; i++) await new Promise((r) => setTimeout(r, 10));
  assert.equal(mgr.get(id)!.status, "idle");
};

before(async () => {
  dir = mkdtempSync(join(tmpdir(), "cockpit-session-copie-"));
  repo = join(dir, "projets", "Depot");
  mkdirSync(join(repo, "docs"), { recursive: true });
  g(repo, "init", "-q", "-b", "main");
  g(repo, "config", "user.name", "Essai");
  g(repo, "config", "user.email", "essai@example.invalid");
  g(repo, "config", "commit.gpgsign", "false");
  g(repo, "config", "core.autocrlf", "false");
  writeFileSync(join(repo, "docs", "note.txt"), "départ\n");
  g(repo, "add", "-A");
  g(repo, "commit", "-q", "-m", "départ");
  bare = join(dir, "distant.git");
  g(dir, "init", "-q", "--bare", "distant.git");
  g(repo, "remote", "add", "origin", bare);
  mkdirSync(join(dir, "projets", "Sans-git"));
  repo = realpathSync.native(repo);
  copies = join(dir, "donnees", "worktrees");
  store = new Store(":memory:");
  mgr = new SessionManager(store, {
    roots: [join(dir, "projets")],
    worktreesDir: copies,
    branchPrefix: "essai/",
    command: () => ({ ok: true, cmd: { command: process.execPath, args: [FAKE], env: { ...process.env } } }),
  });
  app = await buildServer({
    config: { dataDir: join(dir, "donnees"), host: "127.0.0.1", port: 0, token: TOKEN, roots: [join(dir, "projets")], webDir: null },
    manager: mgr,
    providers: () => [{ id: "claude", name: "Claude", available: true }],
  });
  await app.listen({ host: "127.0.0.1", port: 0 });
  base = `127.0.0.1:${(app.server.address() as { port: number }).port}`;
});
after(async () => {
  await app.close();
  await mgr.shutdown();
  store.close();
  rmSync(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
});

test("une session en copie isolée : l'agent écrit dans sa copie, le dépôt de l'humain ne bouge pas", async () => {
  const s = (await api("POST", "/api/sessions", { provider: "claude", cwd: join(repo, "docs"), isolate: true })).body;
  const w = s.worktree;
  assert.equal(w.repo, repo);
  assert.equal(w.origin, join(repo, "docs"));
  assert.equal(w.base, "main");
  assert.match(w.branch, /^essai\/docs-[0-9a-f]{8}$/);
  assert.equal(w.dir, realpathSync.native(join(copies, s.id)));
  assert.equal(s.cwd, join(w.dir, "docs")); // le même sous-dossier, dans la copie
  assert.equal(s.title, "docs");
  assert.equal(g(w.dir, "branch", "--show-current"), w.branch);
  // L'agent écrit une page, pour de bon, dans SON dossier.
  await mgr.prompt(s.id, "page");
  await repos(s.id);
  assert.equal(existsSync(join(s.cwd, "site", "index.html")), true);
  assert.equal(existsSync(join(repo, "docs", "site")), false);
  assert.equal(g(repo, "status", "--porcelain"), "");
  // L'état lu par l'écran : trois fichiers à valider, rien de validé, jamais poussée.
  const etat = (await api("GET", `/api/sessions/${s.id}/git`)).body;
  assert.equal(etat.repo, true);
  assert.equal(etat.branch, w.branch);
  assert.equal(etat.files.length, 3);
  assert.deepEqual(etat.worktree, { dirty: 3, ahead: 0, remote: "origin", unpushed: null });
  // Ses fichiers se cherchent pour être cités, bien que la copie soit hors des dossiers de projets.
  assert.deepEqual((await api("GET", `/api/files?cwd=${encodeURIComponent(s.cwd)}&q=index`)).body, { files: ["site/index.html"] });
  // Et se lisent par le panneau de fichiers.
  assert.equal((await api("GET", `/api/sessions/${s.id}/file?path=${encodeURIComponent("site/index.html")}`)).status, 200);

  // Valider : un message est exigé ; puis plus rien à valider, un commit d'avance.
  assert.equal((await api("POST", `/api/sessions/${s.id}/commit`, { message: "  " })).status, 400);
  const fait = await api("POST", `/api/sessions/${s.id}/commit`, { message: "Une page d'essai" });
  assert.equal(fait.status, 200);
  assert.equal(fait.body.commit, g(w.dir, "rev-parse", "--short", "HEAD"));
  assert.match((await api("POST", `/api/sessions/${s.id}/commit`, { message: "encore" })).body.error, /rien à valider/);
  assert.deepEqual((await api("GET", `/api/sessions/${s.id}/git`)).body.worktree, { dirty: 0, ahead: 1, remote: "origin", unpushed: null });

  // Pousser : la branche arrive au dépôt distant, la principale n'y est pas touchée.
  const pousse = await api("POST", `/api/sessions/${s.id}/publish`);
  assert.deepEqual(pousse.body, { remote: "origin", url: null });
  assert.equal(g(bare, "rev-parse", `refs/heads/${w.branch}`), g(w.dir, "rev-parse", "HEAD"));
  assert.equal(g(bare, "branch", "--list", "main"), "");
  assert.deepEqual((await api("GET", `/api/sessions/${s.id}/git`)).body.worktree, { dirty: 0, ahead: 1, remote: "origin", unpushed: 0 });

  // Supprimer : rien n'est en suspens, la copie part ; la branche, non fusionnée, reste avec son commit.
  const commit = g(w.dir, "rev-parse", "HEAD");
  const supprime = await api("DELETE", `/api/sessions/${s.id}`);
  assert.deepEqual(supprime.body, { ok: true, kept: null });
  assert.equal(existsSync(w.dir), false);
  assert.equal(g(repo, "rev-parse", `refs/heads/${w.branch}`), commit);
  assert.equal(readFileSync(join(repo, "docs", "note.txt"), "utf8"), "départ\n");
});

test("pendant un tour, ni validation ni envoi ; une session ordinaire n'a rien à valider ici", async () => {
  const s = await mgr.create({ provider: "claude", cwd: repo, isolate: true });
  writeFileSync(join(s.cwd, "brouillon.txt"), "en cours\n");
  await mgr.prompt(s.id, "lent");
  for (let i = 0; i < 300 && mgr.get(s.id)!.status !== "running"; i++) await new Promise((r) => setTimeout(r, 10));
  assert.match((await api("POST", `/api/sessions/${s.id}/commit`, { message: "trop tôt" })).body.error, /attends la fin du tour/);
  assert.match((await api("POST", `/api/sessions/${s.id}/publish`)).body.error, /attends la fin du tour/);
  // L'état, lui, se lit à tout moment.
  assert.equal((await api("GET", `/api/sessions/${s.id}/git`)).body.worktree.dirty, 1);
  mgr.cancel(s.id);
  await repos(s.id);
  const simple = await mgr.create({ provider: "claude", cwd: repo });
  assert.equal(simple.worktree, null);
  assert.equal(simple.cwd, repo);
  assert.equal((await api("GET", `/api/sessions/${simple.id}/git`)).body.worktree, null);
  assert.match((await api("POST", `/api/sessions/${simple.id}/commit`, { message: "non" })).body.error, /pas dans une copie isolée/);
  assert.match((await api("POST", `/api/sessions/${simple.id}/publish`)).body.error, /pas dans une copie isolée/);
  assert.match((await api("POST", "/api/sessions/inconnue/commit", { message: "non" })).body.error, /session inconnue/);
  assert.equal((await api("POST", `/api/sessions/${s.id}/commit`, { message: "x" }).then(() => fetch(`http://${base}/api/sessions/${s.id}/publish`, { method: "POST" }))).status, 401);

  // Supprimer une session dont la copie porte du travail non validé : la copie reste, et la réponse dit où.
  writeFileSync(join(s.cwd, "autre.txt"), "pas validé\n");
  const supprime = await api("DELETE", `/api/sessions/${s.id}`);
  assert.deepEqual(supprime.body, { ok: true, kept: s.worktree!.dir });
  assert.equal(readFileSync(join(s.worktree!.dir, "autre.txt"), "utf8"), "pas validé\n");
  assert.equal(mgr.get(s.id), null);
});

test("pas de copie isolée hors d'un dépôt, ni sans dossier pour les ranger — et rien ne reste d'une tentative", async () => {
  const hors = await api("POST", "/api/sessions", { provider: "claude", cwd: join(dir, "projets", "Sans-git"), isolate: true });
  assert.equal(hors.status, 400);
  assert.match(hors.body.error, /pas un dépôt git/);
  const avant = mgr.list().length;
  const sans = new SessionManager(store, { roots: [join(dir, "projets")], command: () => ({ ok: true, cmd: { command: process.execPath, args: [FAKE], env: { ...process.env } } }) });
  await assert.rejects(() => sans.create({ provider: "claude", cwd: repo, isolate: true }), /ne fait pas de copie isolée/);
  await sans.shutdown();
  assert.equal(mgr.list().length, avant);
  // Un dossier de copie n'ouvre pas le reste du dossier de données aux sessions.
  await assert.rejects(() => mgr.create({ provider: "claude", cwd: join(dir, "donnees") }), /hors des dossiers autorisés/);
});

test("au redémarrage du service, la session retrouve sa copie", async () => {
  const s = await mgr.create({ provider: "claude", cwd: repo, isolate: true });
  const relu = new Store(":memory:");
  relu.createSession({ id: "x", provider: "claude", title: "t", cwd: s.cwd, worktree: s.worktree });
  assert.deepEqual(relu.getSession("x")!.worktree, s.worktree);
  relu.createSession({ id: "y", provider: "claude", title: "t", cwd: repo });
  assert.equal(relu.getSession("y")!.worktree, null);
  relu.close();
  assert.deepEqual(await mgr.remove(s.id), { kept: null });
});
