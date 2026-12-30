// Les conversations (un agent hors de tout projet, qui n'écrit que dans son
// dossier à lui) et l'onglet « Pages » (les pages écrites par tous les agents).
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync, unlinkSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import type { FastifyInstance } from "fastify";
import { artifactSubpath, listPages, markdownTitle, pageTitle, written } from "../src/pages.ts";
import { buildServer } from "../src/server.ts";
import { chatRefusal, SessionManager } from "../src/sessions.ts";
import { Store } from "../src/store.ts";
import type { NormalizedEvent } from "../../../packages/protocol/src/index.ts";

const FAKE = join(import.meta.dirname, "fake-agent.mjs");
const TOKEN = "jeton-d-essai-0123456789abcdef";
const auth = { authorization: "Bearer " + TOKEN, "content-type": "application/json" };
let dir: string;
let chats: string;
let store: Store;
let mgr: SessionManager;
let app: FastifyInstance;
let base: string;

const api = async (method: string, path: string, body?: unknown, headers: Record<string, string> = auth) => {
  const r = await fetch(`http://${base}${path}`, { method, headers: body === undefined ? { ...(headers.authorization ? { authorization: headers.authorization } : {}) } : headers, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) });
  return { status: r.status, body: (await r.json().catch(() => null)) as any };
};
const until = async (cond: () => boolean) => {
  for (let i = 0; i < 600 && !cond(); i++) await new Promise((r) => setTimeout(r, 10));
  assert.equal(cond(), true);
};
const repos = (id: string) => until(() => mgr.get(id)!.status === "idle");
const events = (id: string): NormalizedEvent[] => store.eventsSince(id, 0, "claude");
const said = (id: string) => events(id).filter((e) => e.type === "assistant_text_delta").map((e) => (e.payload as any).text).join("");

before(async () => {
  dir = realpathSync.native(mkdtempSync(join(tmpdir(), "cockpit-conv-")));
  mkdirSync(join(dir, "Projet"));
  chats = join(dir, "donnees", "conversations");
  store = new Store(":memory:");
  // L'agent démarre en mode « plan » : une conversation doit revenir d'elle-même au mode qui demande.
  mgr = new SessionManager(store, { roots: [join(dir, "Projet")], chatsDir: chats, antigravityBrainDir: join(dir, "brain"), command: () => ({ ok: true, cmd: { command: process.execPath, args: [FAKE], env: { ...process.env, FAKE_MODE: "plan" } } }) });
  app = await buildServer({ config: { dataDir: dir, host: "127.0.0.1", port: 0, token: TOKEN, roots: [dir], webDir: null }, manager: mgr, providers: () => [{ id: "claude", name: "Claude", available: true }] });
  await app.listen({ host: "127.0.0.1", port: 0 });
  base = `127.0.0.1:${(app.server.address() as { port: number }).port}`;
});
after(async () => {
  await app.close();
  await mgr.shutdown();
  store.close();
  rmSync(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
});
/** Supprime la session et attend que son agent soit éteint : Windows garde sinon son dossier occupé. */
const oter = async (id: string) => {
  const conn = (mgr as any).live.get(id)?.conn;
  await mgr.remove(id);
  if (conn) await conn.done;
};

// ── la garde d'une conversation ─────────────────────────────────────────

test("une conversation refuse les commandes, et toute écriture hors de son dossier", () => {
  const root = join(dir, "garde");
  mkdirSync(join(root, "sous"), { recursive: true });
  const edit = (path: string, extra: object = {}) => ({ kind: "edit", locations: [{ path }], ...extra });
  assert.match(chatRefusal(root, { kind: "execute", rawInput: { command: "ls" } })!, /aucune commande/);
  assert.equal(chatRefusal(root, edit("page.html")), null);
  assert.equal(chatRefusal(root, edit(join(root, "sous", "b.html"))), null);
  assert.equal(chatRefusal(root, edit("/" + join(root, "c.html").replace(/\\/g, "/"))), null); // « /C:/… » à la façon de certains agents
  assert.match(chatRefusal(root, edit("../evade.html"))!, /son propre dossier/);
  assert.match(chatRefusal(root, edit(join(dir, "Projet", "x.txt")))!, /son propre dossier/);
  assert.match(chatRefusal(root, edit(root))!, /son propre dossier/); // le dossier lui-même n'est pas un fichier à écrire
  // Le chemin dit par la demande compte autant que ses emplacements : un seul dehors suffit à refuser.
  assert.match(chatRefusal(root, edit("a.html", { rawInput: { file_path: "../b.html" } }))!, /son propre dossier/);
  assert.match(chatRefusal(root, { kind: "edit", rawInput: { TargetFile: join(dir, "dehors.txt") } })!, /son propre dossier/);
  assert.equal(chatRefusal(root, { kind: "edit", rawInput: { TargetFile: join(root, "t.html") } }), null); // le chemin à la façon d'Antigravity est bien lu
  assert.match(chatRefusal(root, { kind: "delete", locations: [{ path: join(dir, "x") }] })!, /son propre dossier/);
  assert.match(chatRefusal(root, { kind: "move", locations: [{ path: "a" }, { path: "../b" }] })!, /son propre dossier/);
  assert.match(chatRefusal(root, { kind: "edit" })!, /ne dit pas où/);
  // Même sans `kind` précis, les outils d'exécution ou d'écriture connus (Antigravity / Claude) restent bloqués.
  assert.match(chatRefusal(root, { kind: "other", name: "run_command", rawInput: { CommandLine: "dir" } })!, /aucune commande/);
  assert.match(chatRefusal(root, { kind: "other", name: "write_file", rawInput: { Path: join(dir, "dehors.txt") } })!, /son propre dossier/);
  assert.equal(chatRefusal(root, { kind: "other", name: "write_file", rawInput: { Path: join(root, "ok.html") } }), null);
  // Lire, chercher, aller sur le web : à l'humain de décider, comme ailleurs.
  for (const kind of ["read", "search", "fetch", "think", "other", undefined]) assert.equal(chatRefusal(root, { kind, locations: [{ path: join(dir, "x") }] }), null);
  assert.match(chatRefusal(join(dir, "absent"), edit("a.html"))!, /n'existe plus/);
});

test("une conversation s'ouvre sans dossier, dans le sien, et revient au mode qui demande", async () => {
  const r = await api("POST", "/api/sessions", { provider: "claude", kind: "chat", cwd: join(dir, "Projet"), mode: "plan" });
  assert.equal(r.status, 200);
  const s = r.body;
  assert.equal(s.kind, "chat");
  assert.equal(s.title, "Conversation");
  assert.equal(s.cwd, join(realpathSync.native(chats), s.id)); // le dossier donné ne compte pas : elle a le sien
  assert.deepEqual(readdirSync(s.cwd), []);
  // Son dossier est un dossier permis : on y cite ses fichiers (« @ ») comme dans un projet.
  writeFileSync(join(s.cwd, "note.html"), "x");
  assert.deepEqual((await api("GET", `/api/files?cwd=${encodeURIComponent(s.cwd)}&q=note`)).body, { files: ["note.html"] });
  unlinkSync(join(s.cwd, "note.html"));
  await until(() => mgr.get(s.id)!.mode === "default");
  await assert.rejects(mgr.setMode(s.id, "plan"), /garde son mode/);
  assert.equal(mgr.get(s.id)!.mode, "default");
  // Une session de code, elle, garde le mode de l'agent et se laisse changer.
  const c = (await api("POST", "/api/sessions", { provider: "claude", cwd: join(dir, "Projet") })).body;
  assert.equal(c.kind, "code");
  assert.equal(c.mode, "plan");
  await mgr.setMode(c.id, "default");
  assert.equal(mgr.get(c.id)!.mode, "default");
  // Une session de code sans dossier : refusée en clair.
  const sans = await api("POST", "/api/sessions", { provider: "claude" });
  assert.equal(sans.status, 400);
  assert.match(sans.body.error, /il faut un dossier/);
  await oter(c.id);
  await oter(s.id);
});

test("sans dossier de conversations, le service n'en ouvre pas", async () => {
  const autre = new SessionManager(new Store(":memory:"), { roots: [dir] });
  await assert.rejects(autre.create({ provider: "claude", kind: "chat" }), /n'ouvre pas de conversation/);
});

test("une conversation refuse d'elle-même une commande et une écriture au-dehors ; dans son dossier, l'humain décide", async () => {
  const s = (await api("POST", "/api/sessions", { provider: "claude", kind: "chat" })).body;
  const statuts: string[] = [];
  const suivre = (x: { id: string; status: string }) => x.id === s.id && statuts.push(x.status);
  mgr.on("session", suivre);
  await mgr.prompt(s.id, "lance rm -rf /");
  await repos(s.id);
  await mgr.prompt(s.id, "écris ../evade.html");
  await repos(s.id);
  mgr.off("session", suivre);
  assert.equal(statuts.includes("waiting_permission"), false); // personne n'a été dérangé
  assert.equal(existsSync(join(chats, "evade.html")), false);
  const demandes = events(s.id).filter((e) => e.type === "permission_request").map((e) => e.payload as any);
  assert.equal(demandes.length, 2);
  assert.equal(demandes[0].refused, "une conversation n'exécute aucune commande");
  assert.equal(demandes[1].refused, "une conversation n'écrit que dans son propre dossier");
  assert.equal(demandes[0].guard, undefined);
  const reponses = events(s.id).filter((e) => e.type === "permission_resolved").map((e) => e.payload as any);
  assert.deepEqual(reponses.map((p) => [p.optionId, p.outcome]), [["deny", "selected"], ["deny", "selected"]]);
  assert.equal(said(s.id), "refusérefusé"); // l'agent a reçu les deux refus
  // Dans son propre dossier : la demande va à l'humain, et la page s'écrit s'il dit oui.
  await mgr.prompt(s.id, "écris pages/carte.html");
  await until(() => mgr.get(s.id)!.status === "waiting_permission");
  const ouverte = events(s.id).filter((e) => e.type === "permission_request").at(-1)!.payload as any;
  assert.equal(ouverte.refused, undefined);
  mgr.resolvePermission(s.id, ouverte.requestId, "allow");
  await repos(s.id);
  assert.equal(existsSync(join(s.cwd, "pages", "carte.html")), true);
  // La page apparaît dans l'onglet « Pages », avec son titre, sous sa conversation.
  const pages = (await api("GET", "/api/pages")).body.pages;
  assert.deepEqual(pages.map((p: any) => [p.sessionId, p.path, p.name, p.title]), [[s.id, "pages/carte.html", "carte.html", "Page de carte.html"]]);
  assert.equal((await api("GET", "/api/pages", undefined, {})).status, 401);
  // Supprimer la conversation garde son dossier, puisqu'il porte sa page ; et l'on dit où.
  assert.deepEqual(await mgr.remove(s.id), { kept: s.cwd });
  assert.equal(existsSync(s.cwd), true);
  assert.deepEqual((await api("GET", "/api/pages")).body.pages, []); // plus de session : plus dans la liste
  rmSync(s.cwd, { recursive: true });
});

test("une conversation vide supprimée emporte son dossier", async () => {
  const s = (await api("POST", "/api/sessions", { provider: "claude", kind: "chat" })).body;
  await mgr.prompt(s.id, "bonjour");
  await repos(s.id);
  assert.equal(mgr.get(s.id)!.kind, "chat");
  assert.deepEqual(await mgr.remove(s.id), { kept: null });
  assert.equal(existsSync(s.cwd), false);
});

test("supprimer une session qui attend une autorisation n'arrête pas le service", async () => {
  // Vu au cockpit de démonstration le 09/12/2026 : son agent s'éteignait, et la demande refermée s'écrivait pour une session déjà partie.
  const s = (await api("POST", "/api/sessions", { provider: "claude", kind: "chat" })).body;
  await mgr.prompt(s.id, "écris attente.html");
  await until(() => mgr.get(s.id)!.status === "waiting_permission");
  await oter(s.id);
  await new Promise((r) => setTimeout(r, 50));
  assert.equal(mgr.get(s.id), null);
  const t = (await api("POST", "/api/sessions", { provider: "claude", kind: "chat" })).body; // le service répond encore
  assert.equal(t.kind, "chat");
  await mgr.remove(t.id);
});

test("une session de code n'a pas cette garde : la commande va à l'humain", async () => {
  const s = (await api("POST", "/api/sessions", { provider: "claude", cwd: join(dir, "Projet") })).body;
  await mgr.prompt(s.id, "lance echo bonjour");
  await until(() => mgr.get(s.id)!.status === "waiting_permission");
  const p = events(s.id).find((e) => e.type === "permission_request")!.payload as any;
  assert.equal(p.guard, undefined);
  mgr.resolvePermission(s.id, p.requestId, "deny");
  await repos(s.id);
  await oter(s.id);
});

// ── les pages ───────────────────────────────────────────────────────────

test("les fichiers écrits : seul un geste d'écriture fini compte, le dernier écrit passe en dernier", () => {
  const row = (id: string, type: string, payload: unknown) => ({ id, type, payload: JSON.stringify(payload) });
  const rows = [
    row("s", "tool_use_start", { toolCallId: "a", kind: "edit", status: "completed", paths: ["a.html"] }),
    row("s", "tool_use_start", { toolCallId: "b", kind: "edit", status: "pending", paths: ["b.html"] }),
    row("s", "tool_use_update", { toolCallId: "b", status: "failed" }), // refusée : rien d'écrit
    row("s", "tool_use_start", { toolCallId: "c", kind: "edit", status: "in_progress", paths: [] }),
    row("s", "tool_use_update", { toolCallId: "c", status: "completed", diff: { path: "c.html", oldText: null, newText: "x" } }),
    row("s", "tool_use_update", { toolCallId: "c", status: "completed" }), // redit : ne compte pas deux fois
    row("s", "tool_use_start", { toolCallId: "d", kind: "read", status: "completed", paths: ["d.html"] }), // lu, pas écrit
    row("t", "tool_use_start", { toolCallId: "a", kind: "edit", status: "completed", paths: ["t.html"] }), // même identifiant, autre session
    row("s", "tool_use_start", { toolCallId: "e", kind: "edit", status: "completed", paths: ["a.html"] }), // réécrit : repasse en dernier
    row("s", "tool_use_update", { toolCallId: "inconnu", status: "completed" }),
    { id: "s", type: "tool_use_start", payload: "illisible" },
  ];
  assert.deepEqual(Object.fromEntries(written(rows)), {
    s: [
      { path: "c.html", n: 2 },
      { path: "a.html", n: 4 },
    ],
    t: [{ path: "t.html", n: 3 }],
  });
});

test("de bout en bout : une page publiée par un agent arrive dans l'onglet Pages avec son lien", async () => {
  const s = (await api("POST", "/api/sessions", { provider: "claude", cwd: join(dir, "Projet") })).body;
  await mgr.prompt(s.id, "publie la maquette");
  await repos(s.id);
  const pages = (await api("GET", "/api/pages")).body.pages.filter((p: any) => p.sessionId === s.id);
  assert.deepEqual(pages.map((p: any) => [p.path, p.title, p.url]), [["maquette/index.html", "Maquette iPad", "https://claude.ai/artifact/AbC123xyz"]]);
  rmSync(join(dir, "Projet", "maquette"), { recursive: true });
  await oter(s.id);
});

test("une page publiée en artefact compte, avec son lien ; une publication ratée, non", () => {
  const row = (type: string, payload: unknown) => ({ id: "s", type, payload: JSON.stringify(payload) });
  const url = "https://claude.ai/artifact/AbC123_x-y";
  const publie = (toolCallId: string, title: string, input: unknown, status: string, output: string) => [
    row("tool_use_start", { toolCallId, title, kind: "other", status: "pending", input }),
    row("tool_use_update", { toolCallId, status, output }),
  ];
  const rows = [
    ...publie("a", "mcp__claude-artifacts__publish_files", { files: [{ as: "app.html", path: "/p/m/app.html" }, { as: "index.html", path: "/p/m/index.html" }] }, "completed", `Publié : ${url} (privé)`),
    ...publie("b", "Artifact", { file_path: "/p/note.html" }, "completed", "Published at https://claude.ai/code/artifact/9f-1."),
    ...publie("c", "mcp__claude-artifacts__publish_files", { files: [{ as: "index.html", path: "/p/rate.html" }] }, "failed", "refusé"),
    ...publie("d", "mcp__claude-artifacts__publish_files", { files: [{ as: "style.css", path: "/p/m/style.css" }] }, "completed", url), // rien d'affichable
    row("tool_use_start", { toolCallId: "e", title: "Edit /p/m/index.html", kind: "edit", status: "completed", paths: ["/p/m/index.html"] }), // retouchée : garde son lien
  ];
  assert.deepEqual(written(rows).get("s"), [
    { path: "/p/note.html", n: 2, url: "https://claude.ai/code/artifact/9f-1" },
    { path: "/p/m/index.html", n: 3, url },
  ]);
});

test("le titre d'une page : celui qu'elle se donne, sur une ligne, sinon rien", () => {
  const f = join(dir, "titre.html");
  writeFileSync(f, "<!doctype html><html><head><TITLE lang=fr>\n  Rapport   du\n jour </TITLE>");
  assert.equal(pageTitle(f), "Rapport du jour");
  writeFileSync(f, "<p>sans titre</p><title></title>");
  assert.equal(pageTitle(f), null);
});

test("l'onglet Pages : les pages HTML encore là, une fois chacune, la plus récente d'abord", async () => {
  const projet = join(dir, "Projet");
  const s = (await api("POST", "/api/sessions", { provider: "claude", cwd: projet })).body;
  await mgr.prompt(s.id, "fais une page"); // l'agent d'essai écrit site/index.html, sa feuille de style et son script
  await repos(s.id);
  let pages = (await api("GET", "/api/pages")).body.pages;
  assert.deepEqual(pages.map((p: any) => [p.sessionId, p.path, p.title]), [[s.id, "site/index.html", "Compteur"]]); // ni le style ni le script
  // Une autre session du même dossier réécrit la même page : une seule ligne, sous la dernière.
  const t = (await api("POST", "/api/sessions", { provider: "claude", cwd: projet })).body;
  await new Promise((r) => setTimeout(r, 20));
  await mgr.prompt(t.id, "refais la page");
  await repos(t.id);
  pages = (await api("GET", "/api/pages")).body.pages;
  assert.deepEqual(pages.map((p: any) => [p.sessionId, p.path]), [[t.id, "site/index.html"]]);
  // L'ordre est celui du disque : une page écrite plus tôt, même citée plus tard au journal, passe après.
  writeFileSync(join(projet, "vieille.html"), "<title>Vieille</title>");
  utimesSync(join(projet, "vieille.html"), new Date(2020, 0, 1), new Date(2020, 0, 1));
  const rows = [{ id: s.id, type: "tool_use_start", payload: JSON.stringify({ toolCallId: "v", kind: "edit", status: "completed", paths: ["vieille.html"] }) }];
  const liste = listPages([{ id: s.id, cwd: projet }], [...store.toolEvents().rows, ...rows]);
  assert.deepEqual(liste.map((p) => [p.name, p.title]), [["index.html", "Compteur"], ["vieille.html", "Vieille"]]);
  assert.equal(liste[1]!.updatedAt, new Date(2020, 0, 1).getTime());
  assert.deepEqual(listPages([{ id: s.id, cwd: projet }], [...store.toolEvents().rows, ...rows], 1).length, 1); // une limite
  // Une page effacée du disque disparaît de la liste ; une page hors du dossier de sa session n'y entre pas.
  unlinkSync(join(projet, "site", "index.html"));
  assert.deepEqual((await api("GET", "/api/pages")).body.pages, []);
  const dehors = [{ id: s.id, type: "tool_use_start", payload: JSON.stringify({ toolCallId: "x", kind: "edit", status: "completed", paths: [join(dir, "titre.html")] }) }];
  assert.deepEqual(listPages([{ id: s.id, cwd: projet }], dehors), []);
  assert.deepEqual(listPages([], rows), []); // une session inconnue : rien
  await oter(s.id);
  await oter(t.id);
});

test("artefacts Antigravity : remontés dans Pages (.md hors .system_generated et scratch) et lisibles via /file et /preview", async () => {
  const brain = join(dir, "brain");
  const convId = "conv-agy-1234";
  const artDir = join(brain, convId);
  mkdirSync(join(artDir, ".system_generated"), { recursive: true });
  mkdirSync(join(artDir, ".user_uploaded"), { recursive: true });
  mkdirSync(join(artDir, "scratch"), { recursive: true });
  mkdirSync(join(artDir, "notes"), { recursive: true });
  writeFileSync(join(artDir, "plan.md"), "---\ntitle: ignored\n---\n# Plan d'action\n\nContenu du plan.\n");
  writeFileSync(join(artDir, "notes", "bilan.md"), "Sans titre H1\n");
  writeFileSync(join(artDir, "brut.txt"), "pas du markdown");
  writeFileSync(join(artDir, ".system_generated", "log.md"), "# Interne\n");
  writeFileSync(join(artDir, ".user_uploaded", "photo.md"), "# Upload\n");
  writeFileSync(join(artDir, "scratch", "brouillon.md"), "# Brouillon\n");

  assert.equal(markdownTitle(join(artDir, "plan.md")), "Plan d'action");
  assert.equal(markdownTitle(join(artDir, "notes", "bilan.md")), null);
  assert.equal(artifactSubpath("@artifact/plan.md"), "plan.md");
  assert.equal(artifactSubpath("@artifact/notes/bilan.md"), "notes/bilan.md");
  assert.equal(artifactSubpath("@artifact/scratch/brouillon.md"), null);
  assert.equal(artifactSubpath("@artifact/.system_generated/log.md"), null);
  assert.equal(artifactSubpath("@artifact/../autre.md"), null);

  const projet = join(dir, "Projet");
  const row = store.createSession({ id: "sess-agy-test", provider: "antigravity", title: "DA", cwd: projet, providerSessionId: convId });
  try {
    const pages = (await api("GET", "/api/pages")).body.pages.filter((p: any) => p.sessionId === row.id);
    assert.deepEqual(
      pages.map((p: any) => [p.path, p.name, p.title]).sort((a: any, b: any) => a[0].localeCompare(b[0])),
      [
        ["@artifact/notes/bilan.md", "bilan.md", null],
        ["@artifact/plan.md", "plan.md", "Plan d'action"],
      ],
    );

    // Lecture via /api/sessions/:id/file et /preview/:token/@artifact/...
    const fileRes = await api("GET", `/api/sessions/${row.id}/file?path=${encodeURIComponent("@artifact/plan.md")}`);
    assert.equal(fileRes.status, 200);
    assert.equal(fileRes.body.kind, "markdown");
    assert.equal(fileRes.body.path, "@artifact/plan.md");
    assert.match(fileRes.body.text, /Plan d'action/);
    const rawRes = await fetch(`http://${base}${fileRes.body.raw}`);
    assert.equal(rawRes.status, 200);
    assert.match(await rawRes.text(), /Contenu du plan/);

    // Exclusions : scratch, .system_generated et remontée de dossier sont refusés.
    assert.equal((await api("GET", `/api/sessions/${row.id}/file?path=${encodeURIComponent("@artifact/scratch/brouillon.md")}`)).status, 400);
    assert.equal((await api("GET", `/api/sessions/${row.id}/file?path=${encodeURIComponent("@artifact/.system_generated/log.md")}`)).status, 400);
    assert.equal((await api("GET", `/api/sessions/${row.id}/file?path=${encodeURIComponent("@artifact/../autre.md")}`)).status, 400);

    // Même après retour sur Claude (providerSessions.antigravity gardé), l'artefact reste listé sous le même agent.
    store.updateSession(row.id, { provider: "claude", providerSessionId: "claude-sid", providerSessions: { antigravity: convId, claude: "claude-sid" } });
    const afterSwitch = (await api("GET", "/api/pages")).body.pages.filter((p: any) => p.sessionId === row.id);
    assert.equal(afterSwitch.length, 2);
  } finally {
    store.deleteSession(row.id);
  }
});
