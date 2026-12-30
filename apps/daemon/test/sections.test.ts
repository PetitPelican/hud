// Les sections et la hiérarchie des sessions, et la reprise du rangement de l'app Claude.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { DatabaseSync } from "node:sqlite";
import { pathToFileURL } from "node:url";
import { readAntigravityConversations, readAntigravityTranscript, uriToPath } from "../src/antigravityapp.ts";
import { readClaudeApp, readClaudeEffort, readClaudeTranscript } from "../src/claudeapp.ts";
import { matchChoice } from "../src/normalize.ts";
import { buildServer } from "../src/server.ts";
import { SessionManager } from "../src/sessions.ts";
import { Store } from "../src/store.ts";

const dir = mkdtempSync(join(tmpdir(), "cockpit-sections-"));
after(() => rmSync(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }));
const projets = join(dir, "projets");
for (const d of ["ALPHA/agents/QA", "ALPHA/agents/PO", "ALPHA/agents/OPS", "CTO", "Seul"]) mkdirSync(join(projets, d), { recursive: true });
const ailleurs = mkdtempSync(join(tmpdir(), "cockpit-hors-"));
after(() => rmSync(ailleurs, { recursive: true, force: true }));

/** Une app Claude d'essai, dans la forme relevée le 10/12/2026. */
function fauxClaude(): string {
  const app = join(dir, "app-" + Math.random().toString(36).slice(2, 8));
  const scope = join(app, "claude-code-sessions", "compte", "orga");
  mkdirSync(scope, { recursive: true });
  const s = (id: string, title: string, cwd: string, extra: object = {}) =>
    writeFileSync(join(scope, `local_${id}.json`), JSON.stringify({ sessionId: `local_${id}`, cliSessionId: `cli-${id}`, cwd, title, isArchived: false, lastActivityAt: 1_700_000_000_000, model: "claude-x", ...extra }));
  s("cto", "CTO", join(projets, "CTO"));
  s("qa", "ALPHA-QA", join(projets, "ALPHA/agents/QA"), { spawnedFrom: { sessionId: "local_cto" }, model: "claude-grand", effort: "bas", permissionMode: "plan" });
  s("po", "ALPHA-PO", join(projets, "ALPHA/agents/PO"), { spawnedFrom: { sessionId: "local_qa" } });
  s("ops", "ALPHA-OPS", join(projets, "ALPHA/agents/OPS"), { spawnedFrom: { sessionId: "local_qa" } });
  s("vieux", "Vieux", join(projets, "Seul"), { isArchived: true });
  s("hors", "Hors", ailleurs);
  writeFileSync(join(scope, "local_casse.json"), "{ pas du json");
  writeFileSync(
    join(app, "claude_desktop_config.json"),
    JSON.stringify({
      preferences: {
        epitaxyPrefs: {
          "dframe-group-scopes": {
            "compte/orga": {
              groups: [
                { id: "cg-projets", name: "Projets", mode: "code" },
                { id: "cg-pc", name: "PC", mode: "code" },
              ],
              // ALPHA-PO et ALPHA-OPS n'ont pas de section à eux : ils suivent leur mère.
              assignments: { "code:local_cto": "cg-pc", "code:local_qa": "cg-projets", "code:local_hors": "cg-inconnu" },
            },
          },
          "dframe-code-sections": { "compte/orga": { sections: [{ id: "pinned", kind: "pinned", order: 0 }, { id: "cg-pc", kind: "manual", order: 2 }, { id: "cg-projets", kind: "manual", order: 5 }] } },
        },
      },
    }),
  );
  return app;
}

test("le rangement de l'app Claude relu : sections dans leur ordre, mères, et les filles suivent leur mère", () => {
  const l = readClaudeApp(fauxClaude());
  assert.deepEqual(
    l.groups.map((g) => g.name),
    ["PC", "Projets"],
  );
  const by = Object.fromEntries(l.sessions.map((s) => [s.title, s]));
  assert.equal(l.sessions.length, 6); // le fichier abîmé est sauté
  assert.equal(by["ALPHA-PO"]!.parentOrigin, "local_qa");
  assert.equal(by["ALPHA-PO"]!.groupOrigin, "cg-projets");
  assert.equal(by["ALPHA-QA"]!.groupOrigin, "cg-projets");
  assert.equal(by["CTO"]!.groupOrigin, "cg-pc");
  assert.equal(by["Hors"]!.groupOrigin, null); // un groupe inconnu ne compte pas
  assert.equal(by["Vieux"]!.archived, true);
  assert.equal(by["ALPHA-QA"]!.cliSessionId, "cli-qa");
  assert.deepEqual(readClaudeApp(join(dir, "rien")), { groups: [], sessions: [] });
});

test("reprendre : sections et sessions rangées, jamais une mère ; deux fois ne double rien", () => {
  const store = new Store(":memory:");
  const mgr = new SessionManager(store, { roots: [projets] });
  const app = fauxClaude();
  const r = mgr.importClaudeApp(readClaudeApp(app));
  assert.equal(r.sections, 2);
  assert.equal(r.created, 4);
  assert.deepEqual(
    r.skipped.map((s) => s.title),
    ["Hors"],
  );
  assert.match(r.skipped[0]!.reason, /hors des dossiers autorisés/);
  const by = Object.fromEntries(mgr.list().map((s) => [s.title, s]));
  const sec = Object.fromEntries(mgr.sections().map((s) => [s.name, s]));
  assert.deepEqual(
    mgr.sections().map((s) => s.name),
    ["PC", "Projets"],
  );
  assert.equal(by["ALPHA-QA"]!.sectionId, sec["Projets"]!.id);
  // « Lancée par » dans l'app n'est pas « gérée par » : personne ne remonte à personne d'office.
  for (const t of ["ALPHA-PO", "ALPHA-OPS", "ALPHA-QA", "CTO"]) assert.equal(by[t]!.parentId, null, t);
  assert.equal(by["ALPHA-QA"]!.origin, "local_qa");
  assert.equal(store.getSession(by["ALPHA-QA"]!.id)!.providerSessionId, "cli-qa");
  assert.equal(by["Vieux"], undefined);
  // Ce que l'humain a changé ici depuis (une section en plus, un nom) : une nouvelle reprise remet le rangement de l'app, garde son nom.
  mgr.rename(by["ALPHA-PO"]!.id, "Le PO");
  mgr.place(by["ALPHA-PO"]!.id, { sectionId: null, parentId: by["ALPHA-QA"]!.id });
  const r2 = mgr.importClaudeApp(readClaudeApp(app));
  assert.equal(r2.sections, 0);
  assert.equal(r2.created, 0);
  assert.equal(r2.updated, 4);
  assert.equal(mgr.list().length, 4);
  const po = mgr.get(by["ALPHA-PO"]!.id)!;
  assert.equal(po.title, "Le PO");
  assert.equal(po.sectionId, sec["Projets"]!.id);
  assert.equal(po.parentId, by["ALPHA-QA"]!.id); // la mère réglée ici tient à la reprise
  store.close();
});

test("ranger à la main : pas sous soi-même ni sous sa fille ; supprimer la mère remonte ses filles", async () => {
  const store = new Store(":memory:");
  const mgr = new SessionManager(store, { roots: [projets] });
  mgr.importClaudeApp(readClaudeApp(fauxClaude()));
  const by = Object.fromEntries(mgr.list().map((s) => [s.title, s]));
  // les liens se règlent à la main (la reprise n'en pose plus)
  mgr.place(by["ALPHA-QA"]!.id, { parentId: by["CTO"]!.id });
  for (const t of ["ALPHA-PO", "ALPHA-OPS"]) mgr.place(by[t]!.id, { parentId: by["ALPHA-QA"]!.id });
  assert.throws(() => mgr.place(by["ALPHA-QA"]!.id, { parentId: by["ALPHA-QA"]!.id }), /elle-même/);
  assert.throws(() => mgr.place(by["CTO"]!.id, { parentId: by["ALPHA-PO"]!.id }), /filles/);
  assert.throws(() => mgr.place(by["CTO"]!.id, { parentId: "inconnue" }), /mère inconnue/);
  assert.throws(() => mgr.place(by["CTO"]!.id, { sectionId: "inconnue" }), /section inconnue/);
  assert.equal(mgr.place(by["ALPHA-PO"]!.id, { parentId: null }).parentId, null);
  const vus: string[] = [];
  mgr.on("session", (s) => vus.push(s.title));
  await mgr.remove(by["ALPHA-QA"]!.id);
  assert.equal(mgr.get(by["ALPHA-OPS"]!.id)!.parentId, by["CTO"]!.id);
  assert.ok(vus.includes("ALPHA-OPS"));
  store.close();
});

test("déplacer une session emmène celles rangées sous elle, jusqu'aux petites-filles ; celles d'ailleurs restent", () => {
  const store = new Store(":memory:");
  const mgr = new SessionManager(store, { roots: [projets] });
  mgr.importClaudeApp(readClaudeApp(fauxClaude()));
  const by = Object.fromEntries(mgr.list().map((s) => [s.title, s]));
  const [qa, po, ops, cto] = ["ALPHA-QA", "ALPHA-PO", "ALPHA-OPS", "CTO"].map((t) => by[t]!.id) as [string, string, string, string];
  const [a, b, c] = ["A", "B", "C"].map((n) => mgr.createSection(n).id) as [string, string, string];
  for (const id of [qa, po, ops, cto]) mgr.place(id, { sectionId: null });
  mgr.place(po, { parentId: qa });
  mgr.place(ops, { parentId: po });
  mgr.place(cto, { parentId: qa, sectionId: c }); // rangée ailleurs exprès : sa mère ne l'emmène pas
  const ou = () => [qa, po, ops, cto].map((id) => mgr.get(id)!.sectionId);
  const vues: string[] = [];
  mgr.on("session", (s) => vues.push(s.id));
  mgr.place(qa, { sectionId: a });
  assert.deepEqual(ou(), [a, a, a, c]);
  assert.deepEqual(new Set(vues), new Set([qa, po, ops]), "l'écran apprend chaque déplacement");
  // Une fille déplacée seule part avec les siennes, pas avec sa mère.
  mgr.place(po, { sectionId: b });
  assert.deepEqual(ou(), [a, b, b, c]);
  mgr.place(po, { sectionId: a });
  mgr.place(qa, { sectionId: null });
  assert.deepEqual(ou(), [null, null, null, c]);
  // Détacher ne range rien ailleurs.
  mgr.place(po, { parentId: null });
  assert.deepEqual(ou(), [null, null, null, c]);
  store.close();
});

test("une session reprise : sa conversation d'avant vient au fil une fois, avant le premier message", async () => {
  const FAKE = join(import.meta.dirname, "fake-agent.mjs");
  const store = new Store(":memory:");
  const mgr = new SessionManager(store, { roots: [projets], command: () => ({ ok: true, cmd: { command: process.execPath, args: [FAKE], env: { ...process.env, FAKE_LOAD_ANY: "1", FAKE_HISTORY: "1" } } }) });
  const close = async () => {
    for (const s of mgr.list()) {
      const conn = (mgr as any).live.get(s.id)?.conn;
      mgr.close(s.id);
      if (conn) await conn.done;
    }
  };
  try {
    mgr.importClaudeApp(readClaudeApp(fauxClaude()));
    const by = Object.fromEntries(mgr.list().map((s) => [s.title, s]));
    // Les réglages repris (modèle, mode) se disent aussi au fil : on ne regarde ici que le reste.
    const kinds = (id: string) => mgr.eventsSince(id, 0).filter((e) => e.type !== "session_info").map((e) => e.type + (e.type === "history" ? ":" + (e.payload as { role: string; text: string }).role + ":" + (e.payload as { text: string }).text : ""));
    const settle = async () => {
      for (let i = 0; i < 1500 && (mgr as any).connecting.size > 0; i++) await new Promise((r) => setTimeout(r, 10));
    };
    // Ouvrir : l'agent démarre et redit la conversation d'avant.
    mgr.warm(by["ALPHA-QA"]!.id);
    for (let i = 0; i < 1500 && kinds(by["ALPHA-QA"]!.id).length < 4; i++) await new Promise((r) => setTimeout(r, 10));
    await settle();
    assert.deepEqual(kinds(by["ALPHA-QA"]!.id), ["history:user:ancienne question", "history:notice:<side-sessions-event>avis de l'app, pas de l'humain</side-sessions-event>", "history:assistant:ancienne réponse", "history:assistant:suite"]);
    // Une seconde fois : rien de plus.
    await close();
    mgr.warm(by["ALPHA-QA"]!.id);
    await settle();
    await new Promise((r) => setTimeout(r, 150));
    assert.equal(kinds(by["ALPHA-QA"]!.id).length, 4);
    // Écrire d'emblée à une session jamais ouverte : l'histoire d'abord, puis le message.
    await mgr.prompt(by["ALPHA-PO"]!.id, "bonjour");
    for (let i = 0; i < 1500 && !kinds(by["ALPHA-PO"]!.id).includes("turn_complete"); i++) await new Promise((r) => setTimeout(r, 10));
    assert.deepEqual(kinds(by["ALPHA-PO"]!.id).slice(0, 5), ["history:user:ancienne question", "history:notice:<side-sessions-event>avis de l'app, pas de l'humain</side-sessions-event>", "history:assistant:ancienne réponse", "history:assistant:suite", "user_message"]);
    // Une session née dans le cockpit ne relit rien.
    const neuve = await mgr.create({ provider: "claude", cwd: join(projets, "Seul") });
    mgr.warm(neuve.id);
    await settle();
    await new Promise((r) => setTimeout(r, 150));
    assert.ok(!kinds(neuve.id).some((k) => k.startsWith("history")));
  } finally {
    await mgr.shutdown();
    store.close();
  }
});

test("les sections : créer, renommer, déplacer, supprimer sans perdre de session", () => {
  const store = new Store(":memory:");
  const mgr = new SessionManager(store, { roots: [projets] });
  const annonces: number[] = [];
  mgr.on("sections", (l) => annonces.push(l.length));
  assert.throws(() => mgr.createSection("   "), /il faut un nom/);
  const a = mgr.createSection("  Mes   projets ");
  const b = mgr.createSection("Experts");
  assert.equal(a.name, "Mes projets");
  assert.ok(b.position > a.position);
  mgr.updateSection(b.id, { position: a.position - 1 });
  assert.deepEqual(
    mgr.sections().map((s) => s.name),
    ["Experts", "Mes projets"],
  );
  assert.equal(mgr.updateSection(a.id, { collapsed: true }).collapsed, true);
  assert.throws(() => mgr.updateSection(a.id, { name: " " }), /il faut un nom/);
  assert.throws(() => mgr.updateSection("x", { name: "y" }), /section inconnue/);
  mgr.importClaudeApp(readClaudeApp(fauxClaude()));
  const cto = mgr.list().find((s) => s.title === "CTO")!;
  mgr.place(cto.id, { sectionId: a.id });
  mgr.deleteSection(a.id);
  assert.equal(mgr.get(cto.id)!.sectionId, null);
  assert.ok(annonces.length >= 5);
  store.close();
});

test("par le service : sections, rangement d'une session, reprise à blanc puis pour de bon", async () => {
  const store = new Store(":memory:");
  const mgr = new SessionManager(store, { roots: [projets] });
  const token = "jeton-d-essai-0123456789abcdef";
  const app = fauxClaude();
  const srv = await buildServer({ config: { dataDir: dir, host: "127.0.0.1", port: 0, token, roots: [projets], webDir: null }, manager: mgr, providers: () => [], claudeAppDir: () => app });
  await srv.listen({ host: "127.0.0.1", port: 0 });
  const base = `http://127.0.0.1:${(srv.server.address() as { port: number }).port}`;
  const h = { authorization: `Bearer ${token}`, "content-type": "application/json" };
  const call = async (method: string, path: string, body?: unknown) => {
    // Sans corps, pas d'en-tête de type : comme le navigateur, qui n'annonce pas de longueur nulle.
    const r = await fetch(base + path, { method, headers: body !== undefined ? h : { authorization: h.authorization }, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) });
    return { status: r.status, json: (await r.json()) as any };
  };
  try {
    assert.equal((await fetch(base + "/api/sections")).status, 401);
    const look = await call("POST", "/api/import/claude-app", { look: true });
    assert.deepEqual(look.json, { sections: ["PC", "Projets"], sessions: 5, linked: 3, nouvelles: 4 });
    assert.equal(mgr.list().length, 0); // à blanc : rien n'a bougé
    const done = await call("POST", "/api/import/claude-app", {});
    assert.equal(done.json.created, 4);
    // Une session d'un dossier refusé n'est jamais reprise : la proposer encore serait une promesse vide.
    assert.equal((await call("POST", "/api/import/claude-app", { look: true })).json.nouvelles, 0, "ce qui est dans HUD n'est plus à reprendre");
    const boot = await call("GET", "/api/bootstrap");
    assert.equal(boot.json.sections.length, 2);
    const s = await call("POST", "/api/sections", { name: "Nouvelle" });
    assert.equal(s.status, 200);
    assert.equal((await call("POST", "/api/sections", {})).status, 400);
    const po = mgr.list().find((x) => x.title === "ALPHA-PO")!;
    const moved = await call("PATCH", `/api/sessions/${po.id}`, { sectionId: s.json.id, parentId: null });
    assert.equal(moved.json.sectionId, s.json.id);
    assert.equal(moved.json.parentId, null);
    assert.equal((await call("PATCH", `/api/sessions/${po.id}`, { parentId: po.id })).status, 400);
    assert.equal((await call("PATCH", `/api/sections/${s.json.id}`, { collapsed: true })).json.collapsed, true);
    assert.equal((await call("DELETE", `/api/sections/${s.json.id}`)).status, 200);
    assert.equal(mgr.get(po.id)!.sectionId, null);
    const none = await buildServer({ config: { dataDir: dir, host: "127.0.0.1", port: 0, token, roots: [projets], webDir: null }, manager: mgr, providers: () => [], claudeAppDir: () => null });
    const r = await none.inject({ method: "POST", url: "/api/import/claude-app", headers: h, payload: "{}" });
    assert.equal(r.statusCode, 404);
    await none.close();
  } finally {
    await srv.close();
    store.close();
  }
});

test("le modèle de l'app Claude retrouvé parmi ceux du connecteur, par son nom", () => {
  // Les choix du connecteur de Claude, relevés le 10/12/2026.
  const c = [
    { id: "default", name: "Default (recommended)" },
    { id: "opus", name: "Opus 5.5" },
    { id: "fable", name: "Fable 5.2" },
    { id: "claude-haiku-4-5-20251001", name: "Haiku 4.5" },
    { id: "claude-sonnet-5", name: "Sonnet 5" },
  ];
  assert.equal(matchChoice("claude-opus-5-5", c), "opus");
  assert.equal(matchChoice("claude-opus-5-5[1m]", c), "opus");
  assert.equal(matchChoice("fable", c), "fable");
  assert.equal(matchChoice("claude-fable-5-2", c), "fable");
  assert.equal(matchChoice("claude-haiku-4-5", c), "claude-haiku-4-5-20251001");
  assert.equal(matchChoice("claude-sonnet-5", c), "claude-sonnet-5");
  assert.equal(matchChoice("claude-opus-4-8", c), null);
  assert.equal(matchChoice("High", [{ id: "low", name: "Low" }, { id: "high", name: "High" }]), "high");
  assert.equal(matchChoice(null, c), null);
  assert.equal(matchChoice("", c), null);
});

test("une session reprise retrouve son modèle, son mode et son effort de là-bas", async () => {
  const FAKE = join(import.meta.dirname, "fake-agent.mjs");
  const store = new Store(":memory:");
  const mgr = new SessionManager(store, { roots: [projets], command: () => ({ ok: true, cmd: { command: process.execPath, args: [FAKE], env: { ...process.env, FAKE_LOAD_ANY: "1", FAKE_CONFIG: "1" } } }) });
  const until = async (f: () => boolean) => {
    for (let i = 0; i < 500 && !f(); i++) await new Promise((r) => setTimeout(r, 10));
    assert.ok(f());
  };
  const effort = (id: string) => mgr.get(id)!.options.find((o) => o.id === "effort")?.value;
  try {
    const app = fauxClaude();
    mgr.importClaudeApp(readClaudeApp(app));
    const qa = mgr.list().find((s) => s.title === "ALPHA-QA")!;
    assert.equal(store.getSession(qa.id)!.effort, "bas");
    assert.equal(qa.mode, "plan");
    // L'agent démarre sur ses défauts (petit, haut, default) : on lui redonne ceux de l'app.
    mgr.warm(qa.id);
    await until(() => mgr.get(qa.id)!.model === "grand" && effort(qa.id) === "bas" && mgr.get(qa.id)!.mode === "plan");
    // L'effort changé ici tient ; une nouvelle reprise remet celui de l'app, l'agent en marche.
    await mgr.setOption(qa.id, "effort", "haut");
    assert.equal(store.getSession(qa.id)!.effort, "haut");
    mgr.importClaudeApp(readClaudeApp(app));
    await until(() => effort(qa.id) === "bas");
    assert.equal(store.getSession(qa.id)!.effort, "bas");
  } finally {
    for (const s of mgr.list()) {
      const conn = (mgr as any).live.get(s.id)?.conn;
      mgr.close(s.id);
      if (conn) await conn.done;
    }
    store.close();
  }
});

test("une nouvelle reprise n'efface rien : ni effort absent là-bas, ni modèle que l'agent n'offre pas, ni réglage en plein travail", () => {
  const store = new Store(":memory:");
  const mgr = new SessionManager(store, { roots: [projets] });
  const app = fauxClaude();
  mgr.importClaudeApp(readClaudeApp(app));
  const qa = mgr.list().find((s) => s.title === "ALPHA-QA")!;
  store.updateSession(qa.id, { models: [{ id: "grand", name: "Grand" }, { id: "petit", name: "Petit" }], model: "petit", effort: "haut" } as any);
  const layout = readClaudeApp(app);
  const l = layout.sessions.find((s) => s.title === "ALPHA-QA")!;
  l.model = "modele-inconnu";
  l.effort = null;
  mgr.importClaudeApp(layout);
  let row = store.getSession(qa.id)!;
  assert.equal(row.model, "petit", "un modèle que l'agent n'offre pas ne s'écrit pas");
  assert.equal(row.effort, "haut", "un effort absent là-bas ne vide pas celui d'ici");
  // Le modèle de là-bas, reconnu, s'écrit sous le nom que l'agent lui donne.
  l.model = "Grand";
  mgr.importClaudeApp(layout);
  assert.equal(store.getSession(qa.id)!.model, "grand");
  // Au travail : seul le rangement suit.
  store.updateSession(qa.id, { status: "running" } as any);
  l.model = "petit";
  l.effort = "bas";
  mgr.importClaudeApp(layout);
  row = store.getSession(qa.id)!;
  assert.equal(row.model, "grand");
  assert.equal(row.effort, "haut");
  store.close();
});

test("lecture directe d'un transcript Claude Code sur disque : rapide, sans démarrer d'agent, et préchargé en arrière-plan", async () => {
  const projs = join(dir, "claude-projects");
  const cwd = join(projets, "ALPHA");
  const slug = cwd.replace(/[^A-Za-z0-9]/g, "-");
  mkdirSync(join(projs, slug), { recursive: true });
  const lines = [
    JSON.stringify({ type: "session-owner", owner: "local" }),
    JSON.stringify({ type: "user", isMeta: true, message: { role: "user", content: "meta ignore" } }),
    JSON.stringify({ type: "user", message: { role: "user", content: "<system-reminder>cache</system-reminder>" } }),
    JSON.stringify({ type: "user", message: { role: "user", content: "Première question" } }),
    JSON.stringify({ type: "user", message: { role: "user", content: "<side-sessions-event>avis</side-sessions-event>" } }),
    JSON.stringify({ type: "assistant", message: { role: "assistant", content: [{ type: "thinking", thinking: "secret" }, { type: "text", text: "Première réponse" }] } }),
  ];
  writeFileSync(join(projs, slug, "cli-qa.jsonl"), lines.join("\n") + "\n");

  const msgs = readClaudeTranscript(cwd, "cli-qa", projs);
  assert.deepEqual(msgs, [
    { role: "user", text: "Première question" },
    { role: "notice", text: "<side-sessions-event>avis</side-sessions-event>" },
    { role: "assistant", text: "Première réponse" },
  ]);
  writeFileSync(join(projs, "evasion.jsonl"), JSON.stringify({ type: "user", message: { role: "user", content: "hors dossier" } }) + "\n");
  assert.equal(readClaudeTranscript(cwd, "../evasion", projs), null);
  assert.equal(readClaudeTranscript(cwd, "inconnu", projs), null);

  // Avec une commande qui échoue si on la lance : preuve qu'aucun processus agent ne démarre !
  const store = new Store(":memory:");
  let spawned = 0;
  const mgr = new SessionManager(store, {
    roots: [projets],
    claudeProjectsDir: projs,
    command: () => {
      spawned++;
      return { ok: false, reason: "ne doit pas démarrer" };
    },
  });
  try {
    mgr.importClaudeApp(readClaudeApp(fauxClaude()));
    const qa = mgr.list().find((s) => s.title === "ALPHA-QA")!;
    // Le préchargement en arrière-plan hydrate ALPHA-QA depuis le disque sans lancer d'agent.
    for (let i = 0; i < 200 && mgr.eventsSince(qa.id, 0).length < 3; i++) await new Promise((r) => setTimeout(r, 10));
    const hist = mgr.eventsSince(qa.id, 0).filter((e) => e.type === "history").map((e: any) => `${e.payload.role}:${e.payload.text}`);
    assert.deepEqual(hist, ["user:Première question", "notice:<side-sessions-event>avis</side-sessions-event>", "assistant:Première réponse"]);
    assert.equal(spawned, 0, "aucun processus agent ne doit être lancé quand le transcript est sur le disque");
  } finally {
    await mgr.shutdown();
    store.close();
  }
});

test("l'effort vraiment appliqué se lit dans le journal de Claude Code : celui du dernier tour, rien avant le premier", async () => {
  const projs = join(dir, "claude-projects-effort");
  const cwd = join(projets, "ALPHA");
  const slug = cwd.replace(/[^A-Za-z0-9]/g, "-");
  mkdirSync(join(projs, slug), { recursive: true });
  const rep = (effort?: string) => JSON.stringify({ type: "assistant", ...(effort ? { effort } : {}), message: { role: "assistant", content: [{ type: "text", text: "ok" }] } });
  const q = JSON.stringify({ type: "user", message: { role: "user", content: "question" } });
  writeFileSync(join(projs, slug, "eff-2.jsonl"), [q, rep("medium"), q, rep("high"), q, rep()].join("\n") + "\n");
  writeFileSync(join(projs, slug, "eff-0.jsonl"), q + "\n");
  assert.equal(readClaudeEffort(cwd, "eff-2", projs), "high"); // le dernier tour qui le dit
  assert.equal(readClaudeEffort(cwd, "eff-0", projs), null); // aucun tour encore
  assert.equal(readClaudeEffort(cwd, "inconnu", projs), null);
  assert.equal(readClaudeEffort(cwd, "../evasion", projs), null);

  const store = new Store(":memory:");
  const mgr = new SessionManager(store, { roots: [projets], claudeProjectsDir: projs, command: () => ({ ok: false, reason: "ne doit pas démarrer" }) });
  try {
    mgr.importClaudeApp(readClaudeApp(fauxClaude()));
    const qa = mgr.list().find((s) => s.title === "ALPHA-QA")!;
    assert.equal(qa.effortSeen, null);
    const avant = qa.updatedAt;
    store.setEffortSeen(qa.id, "high");
    const apres = mgr.list().find((s) => s.id === qa.id)!;
    assert.equal(apres.effortSeen, "high");
    assert.equal(apres.updatedAt, avant); // noter l'effort ne remonte pas la session dans la liste
  } finally {
    await mgr.shutdown();
    store.close();
  }
});

test("import des conversations Antigravity : URI encodée, hors sous-agents, historique relu et idempotent", async () => {
  const agyDb = join(dir, "agy-summaries.db");
  const d = new DatabaseSync(agyDb);
  d.exec(`
    CREATE TABLE conversation_summaries (
      conversation_id TEXT, title TEXT, preview TEXT, step_count INTEGER,
      last_modified_time TEXT, workspace_uris TEXT, status TEXT, source TEXT,
      nesting_depth INTEGER, killed INTEGER, app_data_dir TEXT
    );
    CREATE TABLE conversations_fts (conversation_id TEXT, chunk_index INTEGER, user_body TEXT, agent_body TEXT);
  `);
  const alphaUri = pathToFileURL(join(projets, "ALPHA")).href.replace(/^file:\/\/\/([A-Za-z]):/, "file:///$1%3A");
  const outsideDir = mkdtempSync(join(tmpdir(), "hud-agy-hors-"));
  const outsideUri = pathToFileURL(outsideDir).href;
  d.prepare("INSERT INTO conversation_summaries VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)").run(
    "conv-app-1",
    "Audit HUD",
    "Aperçu audit",
    42,
    "2026-12-18 09:18:02.0280179+00:00",
    JSON.stringify([alphaUri]),
    "IDLE",
    "",
    0,
    0,
    "antigravity",
  );
  d.prepare("INSERT INTO conversation_summaries VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)").run(
    "conv-sub-1",
    "Sous-agent",
    "",
    5,
    "2026-12-18 09:19:00+00:00",
    JSON.stringify([alphaUri]),
    "IDLE",
    "",
    1,
    0,
    "antigravity",
  );
  d.prepare("INSERT INTO conversation_summaries VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)").run(
    "conv-hors-1",
    "Hors périmètre",
    "",
    3,
    "2026-12-18 09:10:00+00:00",
    JSON.stringify([outsideUri]),
    "IDLE",
    "CORTEX_TRAJECTORY_SOURCE_CLI",
    0,
    0,
    "antigravity-cli",
  );
  d.prepare("INSERT INTO conversations_fts VALUES (?, ?, ?, ?)").run("conv-app-1", 0, "Bonjour Antigravity", "Voici le bilan.");
  d.close();

  try {
    assert.ok(uriToPath(alphaUri)!.toLowerCase().endsWith("alpha"));
    const convs = readAntigravityConversations(agyDb);
    assert.deepEqual(convs.map((c) => c.id), ["conv-app-1", "conv-hors-1"]); // sous-agent nesting_depth=1 filtré
    assert.equal(convs[0]!.source, "app");
    assert.equal(convs[1]!.source, "cli");
    assert.deepEqual(readAntigravityTranscript(agyDb, "conv-app-1"), [
      { role: "user", text: "Bonjour Antigravity" },
      { role: "assistant", text: "Voici le bilan." },
    ]);

    const store = new Store(":memory:");
    const mgr = new SessionManager(store, { roots: [projets] });
    const token = "jeton-d-essai-0123456789abcdef";
    const app = await buildServer({
      config: { dataDir: dir, host: "127.0.0.1", port: 0, token, roots: [projets], webDir: null },
      manager: mgr,
      antigravityDb: () => agyDb,
      providers: () => [],
    });
    await app.listen({ host: "127.0.0.1", port: 0 });
    const base = `http://127.0.0.1:${(app.server.address() as { port: number }).port}`;
    const h = { authorization: "Bearer " + token, "content-type": "application/json" };
    try {
      const listed = (await (await fetch(base + "/api/import/antigravity", { headers: h })).json()) as any;
      assert.equal(listed.available, true);
      assert.deepEqual(listed.conversations.map((c: any) => [c.id, c.imported]), [["conv-app-1", false]]); // conv-hors-1 filtré

      const imp = (await (await fetch(base + "/api/import/antigravity", { method: "POST", headers: h, body: JSON.stringify({ ids: ["conv-app-1"] }) })).json()) as any;
      assert.deepEqual([imp.created, imp.updated], [1, 0]);
      const s = mgr.list().find((x) => x.origin === "agy:conv-app-1")!;
      assert.equal(s.provider, "antigravity");
      assert.equal(store.getSession(s.id)!.providerSessionId, "conv-app-1");
      assert.deepEqual(
        mgr.eventsSince(s.id, 0).map((e: any) => `${e.payload.role}:${e.payload.text}`),
        ["user:Bonjour Antigravity", "assistant:Voici le bilan."],
      );

      // Réimporter ne crée pas de doublon.
      const imp2 = (await (await fetch(base + "/api/import/antigravity", { method: "POST", headers: h, body: JSON.stringify({ ids: ["conv-app-1"] }) })).json()) as any;
      assert.deepEqual([imp2.created, imp2.updated], [0, 1]);
      assert.equal(mgr.list().length, 1);

      // Lier une conversation Antigravity à une session Claude existante du même dossier : 0 doublon, providerSessions renseigné.
      store.deleteSession(s.id);
      const claude = store.createSession({
        id: "claude-alpha-1",
        provider: "claude",
        title: "ALPHA-QA",
        cwd: join(projets, "ALPHA"),
        providerSessionId: "cli-alpha-1",
        titleFixed: true,
      });
      const listed2 = (await (await fetch(base + "/api/import/antigravity", { headers: h })).json()) as any;
      assert.equal(listed2.conversations[0].imported, false);
      assert.equal(listed2.conversations[0].linkedTo, null);
      assert.deepEqual(
        listed2.conversations[0].matches.map((m: any) => [m.id, m.title, m.provider]),
        [[claude.id, "ALPHA-QA", "claude"]],
      );

      const merged = (await (
        await fetch(base + "/api/import/antigravity", {
          method: "POST",
          headers: h,
          body: JSON.stringify({ ids: ["conv-app-1"], mergeInto: { "conv-app-1": claude.id } }),
        })
      ).json()) as any;
      assert.deepEqual([merged.created, merged.linked], [0, 1]);
      assert.equal(mgr.list().length, 1, "aucun doublon créé");
      const after = store.getSession(claude.id)!;
      assert.equal(after.provider, "claude");
      assert.equal(after.providerSessions?.antigravity, "conv-app-1");

      const listed3 = (await (await fetch(base + "/api/import/antigravity", { headers: h })).json()) as any;
      assert.equal(listed3.conversations[0].imported, true);
      assert.deepEqual(listed3.conversations[0].linkedTo, { id: claude.id, title: "ALPHA-QA", provider: "claude" });
    } finally {
      await app.close();
      await mgr.shutdown();
      store.close();
    }
  } finally {
    rmSync(outsideDir, { recursive: true, force: true });
  }
});

test("le rangement des pages est gardé par le service, et un envoi mal formé est refusé", async () => {
  const mgr = new SessionManager(new Store(":memory:"), { roots: [projets] });
  const token = "jeton-d-essai-0123456789abcdef";
  const srv = await buildServer({ config: { dataDir: dir, host: "127.0.0.1", port: 0, token, roots: [projets], webDir: null }, manager: mgr, providers: () => [], claudeAppDir: () => null });
  const headers = { authorization: `Bearer ${token}`, "content-type": "application/json" };
  const read = async () => (await srv.inject({ method: "GET", url: "/api/page-shelf", headers })).json();
  try {
    assert.deepEqual(await read(), { folders: [], filed: {}, opened: {}, hidden: [] });
    const shelf = { folders: [{ id: "a", name: "À montrer" }], filed: { "/x/p.html": "a" }, opened: { "/x/p.html": 5 }, hidden: ["/x/q.html"] };
    assert.equal((await srv.inject({ method: "PUT", url: "/api/page-shelf", headers, payload: JSON.stringify(shelf) })).statusCode, 200);
    assert.deepEqual(await read(), shelf);
    assert.equal((await srv.inject({ method: "PUT", url: "/api/page-shelf", headers, payload: JSON.stringify({ folders: [{ id: "a", name: "" }] }) })).statusCode, 400);
    assert.deepEqual(await read(), shelf);
  } finally {
    await srv.close();
  }
});
