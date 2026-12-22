// Les terminaux de l'humain : ouverts dans le dossier d'une session, repris par un écran qui s'y rebranche.
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import WebSocket from "ws";
import { buildServer } from "../src/server.ts";
import { SessionManager } from "../src/sessions.ts";
import { Store } from "../src/store.ts";
import { shellFamily, Terminals, type Pty, type PtySpawn } from "../src/terminal.ts";

const dir = mkdtempSync(join(tmpdir(), "cockpit-terminal-"));
after(() => rmSync(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }));

/** Un faux pseudo-terminal : il redit ce qu'on tape, et se ferme sur « exit ». */
function faux(): { spawn: PtySpawn; seen: { file: string; cwd: string; cols: number }[]; sizes: [number, number][] } {
  const seen: { file: string; cwd: string; cols: number }[] = [];
  const sizes: [number, number][] = [];
  const spawn: PtySpawn = (file, _args, opts) => {
    seen.push({ file, cwd: opts.cwd, cols: opts.cols });
    let data: (d: string) => void = () => {};
    let exit: (e: { exitCode: number }) => void = () => {};
    const p: Pty = {
      onData: (cb) => (data = cb),
      onExit: (cb) => (exit = cb),
      write: (d) => (d.startsWith("exit") ? setTimeout(() => exit({ exitCode: 7 }), 5) : setTimeout(() => data("> " + d), 5)),
      resize: (c, r) => void sizes.push([c, r]),
      kill: () => setTimeout(() => exit({ exitCode: 1 }), 5),
    };
    setTimeout(() => data("invite$ "), 5);
    return p;
  };
  return { spawn, seen, sizes };
}

const until = async (f: () => boolean, ms = 5000) => {
  const end = Date.now() + ms;
  while (!f()) {
    if (Date.now() > end) throw new Error("trop long");
    await new Promise((r) => setTimeout(r, 10));
  }
};

test("un terminal : il s'ouvre dans le dossier, garde sa sortie, se redimensionne, se ferme", async () => {
  const f = faux();
  const t = new Terminals({ spawn: f.spawn, shell: () => ({ file: "sh", args: [] }) });
  const a = t.open("s1", "/p/a", { cols: 120, rows: 30 });
  assert.equal(a.title, "Terminal 1");
  assert.deepEqual(f.seen[0], { file: "sh", cwd: "/p/a", cols: 120 });
  await until(() => t.output(a.id) === "invite$ ");
  t.write(a.id, "ls\r");
  await until(() => t.output(a.id).includes("> ls"));
  t.resize(a.id, 100, 40);
  t.resize(a.id, 100000, 1); // illisible : la taille par défaut
  assert.deepEqual(f.sizes, [
    [100, 40],
    [80, 24],
  ]);
  const b = t.open("s1", "/p/a");
  t.open("s2", "/p/b");
  assert.deepEqual(
    t.list("s1").map((x) => x.title),
    ["Terminal 1", "Terminal 2"],
  );
  t.write(b.id, "exit\r");
  await until(() => t.get(b.id)!.alive === false);
  assert.equal(t.get(b.id)!.exitCode, 7);
  t.write(b.id, "rien"); // terminé : on n'écrit plus, sans erreur
  assert.throws(() => t.write("inconnu", "x"), /inconnu/);
  t.closeAll("s1");
  assert.deepEqual(t.list("s1"), []);
  assert.equal(t.list("s2").length, 1);
  t.closeAll();
});

test("un terminal de trop par session est refusé", () => {
  const t = new Terminals({ spawn: faux().spawn });
  for (let i = 0; i < 8; i++) t.open("s", "/p");
  assert.throws(() => t.open("s", "/p"), /pas plus de 8/);
  t.closeAll();
});

test("seuls les terminaux vivants comptent : un fini laisse sa place, les plus vieux finis s'oublient", async () => {
  const t = new Terminals({ spawn: faux().spawn });
  const first = Array.from({ length: 8 }, () => t.open("s", "/p"));
  for (const x of first.slice(0, 3)) t.write(x.id, "exit\r");
  await until(() => first.slice(0, 3).every((x) => t.get(x.id)!.alive === false));
  const more = [t.open("s", "/p"), t.open("s", "/p")];
  assert.equal(t.list("s").filter((x) => x.alive).length, 5 + 2);
  assert.equal(t.list("s").length, 8, "huit gardés au plus : les plus vieux finis s'oublient");
  // La numérotation continue : un numéro ne revient pas.
  assert.equal(more[1]!.title, "Terminal 10");
  t.closeAll();
});

test("la famille du shell : PowerShell, cmd, ou un shell POSIX", () => {
  assert.equal(shellFamily("C:\\Program Files\\PowerShell\\7\\pwsh.exe"), "powershell");
  assert.equal(shellFamily("powershell.exe"), "powershell");
  assert.equal(shellFamily("C:/Windows/System32/cmd.exe"), "cmd");
  assert.equal(shellFamily("/bin/zsh"), "posix");
  const t = new Terminals({ spawn: faux().spawn, shell: () => ({ file: "pwsh.exe", args: [] }) });
  assert.equal(t.family(), "powershell");
  assert.equal(t.open("s", "/p").shell, "powershell");
  t.closeAll();
});

test("à l'arrêt, on attend que les terminaux soient partis, sans attendre plus que permis", async () => {
  const t = new Terminals({ spawn: faux().spawn });
  t.open("s", "/p");
  const t0 = Date.now();
  await t.closeAll(undefined, 2000);
  const took = Date.now() - t0;
  assert.ok(took >= 300 && took < 1500, `attendu : leur fin puis un temps de grâce (${took} ms)`);
  // Un terminal qui ne part pas : on n'attend pas plus que permis.
  const stuck: PtySpawn = () => ({ onData: () => {}, onExit: () => {}, write: () => {}, resize: () => {}, kill: () => {} });
  const u = new Terminals({ spawn: stuck });
  u.open("s", "/p");
  const t1 = Date.now();
  await u.closeAll(undefined, 400);
  assert.ok(Date.now() - t1 < 1000);
});

test("un vrai pseudo-terminal : la sortie d'une commande, et son code de fin", { timeout: 30000 }, async () => {
  const t = new Terminals({ shell: () => ({ file: process.execPath, args: ["-e", "process.stdout.write('pret-' + (6 * 7)); setTimeout(() => process.exit(3), 200)"] }) });
  // Hors du dossier d'essai : sous Windows, la console du pseudo-terminal le tient encore un moment après la fin.
  const a = t.open("s", tmpdir());
  await until(() => t.get(a.id)!.alive === false, 20000);
  assert.match(t.output(a.id), /pret-42/);
  assert.equal(t.get(a.id)!.exitCode, 3);
  t.closeAll();
});

test("par le service : ouvrir, se brancher, taper, et la liste suit ; une conversation n'en a pas", async () => {
  const store = new Store(":memory:");
  const mgr = new SessionManager(store, { roots: [dir] });
  const token = "jeton-d-essai-0123456789abcdef";
  const terminals = new Terminals({ spawn: faux().spawn });
  const app = await buildServer({ config: { dataDir: dir, host: "127.0.0.1", port: 0, token, roots: [dir], webDir: null }, manager: mgr, terminals, providers: () => [] });
  await app.listen({ host: "127.0.0.1", port: 0 });
  const port = (app.server.address() as { port: number }).port;
  const base = `http://127.0.0.1:${port}`;
  const h = { authorization: `Bearer ${token}`, "content-type": "application/json" };
  // Posée dans la base : créer une session lancerait son agent, inutile ici.
  const s = store.createSession({ id: "code", provider: "claude", title: "Code", cwd: dir });
  const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`, { headers: { authorization: `Bearer ${token}` } });
  const got: any[] = [];
  ws.on("message", (m) => got.push(JSON.parse(String(m))));
  try {
    await new Promise((r) => ws.once("open", r));
    assert.equal((await fetch(`${base}/api/sessions/${s.id}/terminals`, { method: "POST", body: "{}", headers: { "content-type": "application/json" } })).status, 401);
    assert.equal((await fetch(`${base}/api/sessions/inconnue/terminals`, { method: "POST", headers: h, body: "{}" })).status, 404);
    const t = (await (await fetch(`${base}/api/sessions/${s.id}/terminals`, { method: "POST", headers: h, body: JSON.stringify({ cols: 90, rows: 20 }) })).json()) as { id: string; cwd: string };
    assert.equal(t.cwd, s.cwd);
    await until(() => got.some((m) => m.type === "terminals" && m.sessionId === s.id && m.terminals.length === 1));
    await until(() => terminals.output(t.id).length > 0);
    ws.send(JSON.stringify({ type: "term_attach", termId: t.id }));
    await until(() => got.some((m) => m.type === "term_data" && m.reset === true && m.data === "invite$ "));
    ws.send(JSON.stringify({ type: "term_input", termId: t.id, data: "dir\r" }));
    await until(() => got.some((m) => m.type === "term_data" && !m.reset && m.data === "> dir\r"));
    ws.send(JSON.stringify({ type: "term_input", termId: "autre", data: "x" }));
    await until(() => got.some((m) => m.type === "error" && /inconnu/.test(m.message)));
    const l = (await (await fetch(`${base}/api/sessions/${s.id}/terminals`, { headers: h })).json()) as { terminals: unknown[] };
    assert.equal(l.terminals.length, 1);
    assert.equal((await fetch(`${base}/api/terminals/${t.id}`, { method: "DELETE", headers: { authorization: h.authorization } })).status, 200);
    assert.equal(terminals.list(s.id).length, 0);
    // Une conversation, posée telle quelle dans la base (en créer une lancerait son agent).
    store.createSession({ id: "conv", provider: "claude", kind: "chat", title: "Conversation", cwd: dir });
    assert.equal((await fetch(`${base}/api/sessions/conv/terminals`, { method: "POST", headers: h, body: "{}" })).status, 400);
  } finally {
    ws.close();
    await app.close();
    store.close();
  }
});
