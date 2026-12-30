import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import type { FastifyInstance } from "fastify";
import { relayToken } from "../src/relay.ts";
import { buildServer } from "../src/server.ts";
import { SessionManager } from "../src/sessions.ts";
import { Store } from "../src/store.ts";
import { findPython } from "../src/harnais.ts";

const FAKE = join(import.meta.dirname, "fake-agent.mjs");
const TOKEN = "jeton-d-essai-0123456789abcdef";
// Un faux paquet qui range comme « harnais parcours range » : les cochées partent dans todo-fait.md, à blanc sans --go.
const PAQUET = `
import io, os, sys
sys.stdout.reconfigure(encoding="utf-8")
a = [x for x in sys.argv[1:] if x != "--go"]
todo = a[2]
texte = io.open(todo, encoding="utf-8", newline="").read()
lignes = texte.split("\\n")
sorti = [l for l in lignes if l.startswith("- [x]")]
reste = [l for l in lignes if not l.startswith("- [x]")]
go = "--go" in sys.argv
print("%s : %d morceau(x) sortirai(en)t" % (todo, len(sorti)))
for s in sorti:
    print("  ↦ " + s)
if go and sorti:
    fait = os.path.join(os.path.dirname(todo), "todo-fait.md")
    avant = io.open(fait, encoding="utf-8", newline="").read() if os.path.isfile(fait) else "# Fait\\n"
    io.open(fait, "w", encoding="utf-8", newline="").write(avant + "\\n## Sorti\\n\\n" + "\\n".join(sorti) + "\\n")
    io.open(todo, "w", encoding="utf-8", newline="").write("\\n".join(reste))
`;

let dir: string;
let store: Store;
let mgr: SessionManager;
let app: FastifyInstance;
let sid: string;
let todo: string;
const avantEnv = process.env.HUD_HARNAIS_ROOT;

before(async () => {
  dir = mkdtempSync(join(tmpdir(), "hud-todo-routes-"));
  mkdirSync(join(dir, "Projet", "brain", "mind"), { recursive: true });
  mkdirSync(join(dir, "paquet", "py"), { recursive: true });
  mkdirSync(join(dir, "paquet", ".claude-plugin"), { recursive: true });
  writeFileSync(join(dir, "paquet", ".claude-plugin", "plugin.json"), JSON.stringify({ name: "harnais", version: "9.9.9" }));
  writeFileSync(join(dir, "paquet", "py", "main.py"), PAQUET);
  process.env.HUD_HARNAIS_ROOT = join(dir, "paquet");
  todo = join(dir, "Projet", "brain", "mind", "todo.md");
  writeFileSync(todo, "- [ ] un\n- [ ] deux\n- [x] finie\n");
  store = new Store(":memory:");
  mgr = new SessionManager(store, { roots: [dir], command: () => ({ ok: true, cmd: { command: process.execPath, args: [FAKE], env: { ...process.env } } }) });
  app = await buildServer({
    config: { dataDir: dir, host: "127.0.0.1", port: 0, token: TOKEN, roots: [dir], webDir: null, allowedHosts: [] },
    manager: mgr,
    providers: () => [{ id: "claude", name: "Claude", available: true }],
  });
  sid = (await mgr.create({ provider: "claude", cwd: join(dir, "Projet") })).id;
});

after(async () => {
  if (avantEnv === undefined) delete process.env.HUD_HARNAIS_ROOT;
  else process.env.HUD_HARNAIS_ROOT = avantEnv;
  await app.close();
  await mgr.shutdown();
  store.close();
  rmSync(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
});

const humain = { authorization: "Bearer " + TOKEN, host: "127.0.0.1" };
const appel = async (method: "GET" | "POST", url: string, payload?: object, headers: Record<string, string> = humain) => {
  const r = await app.inject({ method, url, headers, ...(payload ? { payload } : {}) });
  return { code: r.statusCode, corps: r.json() as any };
};
const url = (suite = "") => `/api/sessions/${sid}/todo${suite}`;
const recu = async (texte: string) => {
  const depuis = store.getSession(sid)!.lastSeq;
  await mgr.prompt(sid, texte);
  for (let i = 0; i < 400; i++) {
    const evs = store.eventsSince(sid, depuis, "claude");
    if (evs.some((e) => e.type === "turn_complete")) return evs.filter((e) => e.type === "assistant_text_delta").map((e) => (e.payload as any).text).join("");
    await new Promise((r) => setTimeout(r, 20));
  }
  throw new Error("le tour ne finit pas");
};

test("les routes sont à l'humain : sans jeton, ou avec le jeton de relais d'un agent, rien", async () => {
  for (const headers of [{ host: "127.0.0.1" }, { host: "127.0.0.1", authorization: "Bearer " + relayToken(TOKEN, sid), "x-cockpit-session": sid }] as Record<string, string>[]) {
    assert.equal((await appel("GET", url(), undefined, headers)).code, 401);
    assert.equal((await appel("POST", url("/gestes"), { type: "ajouter", texte: "x" }, headers)).code, 401);
    assert.equal((await appel("POST", url("/archive"), undefined, headers)).code, 401);
  }
  assert.equal((await appel("GET", "/api/sessions/inconnue/todo")).code, 404);
});

test("un chemin venu de l'écran n'a pas de prise, un geste mal formé est refusé", async () => {
  assert.equal((await appel("POST", url("/gestes"), { type: "effacer", chemin: todo })).code, 400);
  const r = await appel("GET", url("?cwd=" + encodeURIComponent(tmpdir())));
  assert.deepEqual(r.corps.lignes.map((l: any) => l.t), ["Un", "Deux", "Finie"]);
});

test("un geste n'envoie rien ; sa ligne part avec le prochain message de l'humain, une seule fois", async () => {
  const L = (await appel("GET", url())).corps.lignes;
  const avant = store.getSession(sid)!.lastSeq;
  const r = await appel("POST", url("/gestes"), { type: "premier", cle: L[1].cle });
  assert.equal(r.code, 200);
  assert.equal(store.getSession(sid)!.lastSeq, avant);
  assert.match(await recu("répète"), /L'humain a changé ta todo : mise en premier : « Deux »/);
  assert.doesNotMatch(await recu("répète encore"), /changé ta todo/);
});

test("une tâche disparue : 409 et la raison", async () => {
  const r = await appel("POST", url("/gestes"), { type: "retirer", cle: "0123456789abcdef" });
  assert.equal(r.code, 409);
  assert.match(r.corps.error, /L'agent vient de changer sa liste/);
});

test("archiver : le nombre vient de l'essai à blanc, qui n'écrit rien ; puis le paquet range, et « Annuler » rend tout", { skip: !findPython() && "aucun Python 3 sur ce poste" }, async () => {
  const avant = readFileSync(todo, "utf8");
  assert.deepEqual((await appel("GET", url("/archive"))).corps, { taches: 1, chantiers: 0 });
  assert.equal(readFileSync(todo, "utf8"), avant);
  const r = await appel("POST", url("/archive"));
  assert.equal(r.code, 200);
  assert.equal(r.corps.dit, "1 tâche archivée");
  assert.ok(!readFileSync(todo, "utf8").includes("finie"));
  assert.equal((await appel("POST", url("/annuler"), { geste: r.corps.annule })).code, 200);
  assert.equal(readFileSync(todo, "utf8"), avant);
  assert.ok(!readFileSync(join(dir, "Projet", "brain", "mind", "todo-fait.md"), "utf8").includes("finie"));
});
