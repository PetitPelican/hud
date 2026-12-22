// La garde de réinstallation : bloque tant qu'une session travaille ou attend l'humain.
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { Store } from "../../daemon/src/store.ts";
import { attendreRepos, sessionsActivesDb, verifierRepos, type VerdictRepos } from "../src/garde-install.ts";

const dir = mkdtempSync(join(tmpdir(), "hud-garde-install-"));
after(() => rmSync(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }));

test("sans base existante, ou avec seulement des sessions au repos / archivées, l'installation passe", async () => {
  const absent = await verifierRepos({ dbPath: join(dir, "inexistant.db") });
  assert.equal(absent.ok, true);
  assert.deepEqual(absent.actives, []);

  const dbPath = join(dir, "repos.db");
  const s = new Store(dbPath);
  const a = s.createSession({ id: "s1", provider: "claude", title: "Calme", cwd: dir });
  const b = s.createSession({ id: "s2", provider: "antigravity", title: "En erreur", cwd: dir });
  s.updateSession(b.id, { status: "error" });
  const c = s.createSession({ id: "s3", provider: "claude", title: "Archivée en attente", cwd: dir });
  s.updateSession(c.id, { status: "waiting_question", archived: true });
  s.close();

  assert.equal(a.status, "idle");
  const v = await verifierRepos({ dbPath });
  assert.equal(v.ok, true);
  assert.deepEqual(v.actives, []);
});

test("une session au travail ou en attente (autorisation ou question) bloque l'installation", async () => {
  const dbPath = join(dir, "actives.db");
  const s = new Store(dbPath);
  for (const [id, title, provider, status] of [
    ["s1", "Designer", "claude", "waiting_question"],
    ["s2", "OPS", "antigravity", "running"],
    ["s3", "QA", "claude", "waiting_permission"],
  ] as const) {
    s.createSession({ id, provider, title, cwd: dir });
    s.updateSession(id, { status });
  }
  s.close();

  assert.equal(sessionsActivesDb(dbPath).length, 3);
  const v = await verifierRepos({ dbPath });
  assert.equal(v.ok, false);
  if (!v.ok) {
    assert.equal(v.actives.length, 3);
    assert.match(v.message, /Designer \(claude\) — attend une réponse/);
    assert.match(v.message, /OPS \(antigravity\) — au travail/);
    assert.match(v.message, /QA \(claude\) — attend une autorisation/);
  }

  // Avec --force : passe, tout en remontant les sessions concernées.
  const f = await verifierRepos({ dbPath, force: true });
  assert.equal(f.ok, true);
  assert.equal(f.actives.length, 3);
});

test("le service en marche qui signale une attente bloque même si la base n'a rien (tableau brut /api/sessions et forme objet)", async () => {
  // Forme réelle renvoyée par GET /api/sessions : un tableau JSON direct.
  const fakeArrayGet = async () => ({
    ok: true,
    status: 200,
    json: async () => [
      { id: "live1", title: "Session vive", provider: "antigravity", status: "waiting_permission", archived: false },
      { id: "live2", title: "Session calme", provider: "claude", status: "idle", archived: false },
      { id: "live3", title: "Archivée", provider: "claude", status: "running", archived: true },
    ],
  });
  const v = await verifierRepos({ dbPath: join(dir, "abs.db"), port: 4400, token: "jeton-test", get: fakeArrayGet });
  assert.equal(v.ok, false);
  if (!v.ok) {
    assert.deepEqual(v.actives.map((x) => x.id), ["live1"]);
    assert.match(v.message, /Session vive/);
  }

  // Tolère aussi une réponse enveloppée { sessions: [...] }.
  const fakeWrappedGet = async () => ({
    ok: true,
    status: 200,
    json: async () => ({
      sessions: [{ id: "live4", title: "Session question", provider: "claude", status: "waiting_question", archived: false }],
    }),
  });
  const v2 = await verifierRepos({ dbPath: join(dir, "abs.db"), port: 4400, token: "jeton-test", get: fakeWrappedGet });
  assert.equal(v2.ok, false);
  if (!v2.ok) assert.deepEqual(v2.actives.map((x) => x.id), ["live4"]);
});

test("service arrêté : une question mise de côté ne bloque pas, une question encore attendue si (audit du CTO, 22/12)", async () => {
  const dbPath = join(dir, "questions.db");
  const s = new Store(dbPath);
  for (const [id, title] of [["q1", "De côté"], ["q2", "Attendue"]] as const) {
    s.createSession({ id, provider: "claude", title, cwd: dir });
    s.updateSession(id, { status: "waiting_question" });
    s.appendEvent(id, "claude", "question_request", { requestId: "r-" + id, questions: [] });
  }
  s.appendEvent("q1", "claude", "question_deferred", { requestId: "r-q1", afterMs: 300000 });
  s.close();
  const v = await verifierRepos({ dbPath });
  assert.equal(v.ok, false);
  assert.deepEqual(v.actives.map((x) => x.id), ["q2"]);
});

test("le service en marche juge seul : son repos l'emporte sur un état resté dans la base", async () => {
  const dbPath = join(dir, "vieille.db");
  const s = new Store(dbPath);
  s.createSession({ id: "v1", provider: "claude", title: "Vieille", cwd: dir });
  s.updateSession("v1", { status: "waiting_question" });
  s.close();
  const vus: string[] = [];
  const get = async (url: string) => (vus.push(url.replace(/^http:\/\/[^/]+/, "")), { ok: true, status: 200, json: async () => ({ actives: [] }) });
  const v = await verifierRepos({ dbPath, port: 4400, token: "jeton-test", get });
  assert.equal(v.ok, true);
  assert.deepEqual(vus, ["/api/service/repos"]);
  // Un service d'avant (sans ce jugement) : la liste des sessions.
  const vus2: string[] = [];
  const ancien = async (url: string) => {
    vus2.push(url.replace(/^http:\/\/[^/]+/, ""));
    return url.endsWith("/api/service/repos") ? { ok: false, status: 404, json: async () => ({}) } : { ok: true, status: 200, json: async () => [{ id: "a", title: "A", provider: "claude", status: "running" }] };
  };
  const v2 = await verifierRepos({ dbPath, port: 4400, token: "jeton-test", get: ancien });
  assert.equal(v2.ok, false);
  assert.deepEqual(vus2, ["/api/service/repos", "/api/sessions"]);
});

test("une base présente mais illisible refuse l'installation (fail-closed)", async () => {
  const cassee = join(dir, "cassee.db");
  writeFileSync(cassee, "pas du sqlite du tout");
  await assert.rejects(() => verifierRepos({ dbPath: cassee }));
});

// L'installeur qui attend le repos (demande du 22/12 : installer quand les agents ont fini) : il
// n'installe qu'après un calme continu, pour ne pas tomber dans le creux entre deux tours.
const occupe: VerdictRepos = { ok: false, actives: [{ id: "a", title: "ARCHI", provider: "claude", status: "running" }], message: "" };
const calme: VerdictRepos = { ok: true, actives: [] };
function horloge() {
  let t = 0;
  return { now: () => t, sleep: async (ms: number) => void (t += ms) };
}

test("l'attente rend « repos » seulement après un calme continu ; un réveil remet le compte à zéro", async () => {
  const suite = [occupe, calme, calme, occupe, calme, calme, calme, calme, calme];
  let i = 0;
  const h = horloge();
  const vus: number[] = [];
  const r = await attendreRepos({ verifier: async () => (vus.push(h.now()), suite[Math.min(i++, suite.length - 1)]!), calmeMs: 30, pasMs: 10, maxMs: 1000, ...h });
  assert.equal(r, "repos");
  // occupé à 0, calme 10-20, réveil à 30 (le compte repart), calme de 40 à 70 : 30 ms continus.
  assert.equal(vus.at(-1), 70);
});

test("l'attente abandonne au délai maximal sans jamais rendre « repos »", async () => {
  const h = horloge();
  const r = await attendreRepos({ verifier: async () => occupe, calmeMs: 30, pasMs: 10, maxMs: 100, ...h });
  assert.equal(r, "délai");
  assert.ok(h.now() >= 100);
});

test("une vérification qui échoue compte comme occupée (fail-closed)", async () => {
  const h = horloge();
  let n = 0;
  const r = await attendreRepos({ verifier: async () => { n++; throw new Error("base illisible"); }, calmeMs: 10, pasMs: 10, maxMs: 50, ...h });
  assert.equal(r, "délai");
  assert.ok(n > 1);
});
