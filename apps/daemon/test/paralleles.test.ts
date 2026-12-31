// Ce qu'une session mène en parallèle de son fil : ses sous-agents et ses commandes en arrière-plan. Les formes sont
// celles du vrai connecteur de Claude (0.120.1, relevé du 29/12/2026), rejouées par le faux agent.
import assert from "node:assert/strict";
import { appendFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { condense } from "../src/condense.ts";
import { finsDeCommandes, lireSortie, lireSuite, Paralleles } from "../src/paralleles.ts";
import { SessionManager } from "../src/sessions.ts";
import { Store } from "../src/store.ts";
import { Payloads, type CreateSession, type NormalizedEvent, type SessionSummary } from "../../../packages/protocol/src/index.ts";

const FAKE = join(import.meta.dirname, "fake-agent.mjs");
let dir: string;
before(() => void (dir = mkdtempSync(join(tmpdir(), "hud-para-"))));
after(() => rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }));

async function avec(f: (x: { m: SessionManager; store: Store; id: string; events: NormalizedEvent[]; resumes: SessionSummary[]; until: (p: (e: NormalizedEvent) => boolean) => Promise<NormalizedEvent>; projets: string }) => Promise<void>, o: { env?: Record<string, string>; turnKillMs?: number; idle?: number; arretsDitsMs?: number } = {}) {
  const store = new Store(":memory:");
  const projets = mkdtempSync(join(dir, "projets-"));
  const m = new SessionManager(store, {
    roots: [dir],
    initTimeoutMs: 10000,
    claudeProjectsDir: projets,
    journalMs: 20,
    ...(o.turnKillMs ? { turnKillMs: o.turnKillMs } : {}),
    ...(o.arretsDitsMs ? { arretsDitsMs: o.arretsDitsMs } : {}),
    command: () => ({ ok: true, cmd: { command: process.execPath, args: [FAKE], env: { ...process.env, ...o.env } } }),
  });
  const events: NormalizedEvent[] = [];
  const resumes: SessionSummary[] = [];
  m.on("event", (e: NormalizedEvent) => events.push(e));
  m.on("session", (s: SessionSummary) => resumes.push(s));
  const until = async (p: (e: NormalizedEvent) => boolean) => {
    for (const t0 = Date.now(); Date.now() - t0 < 8000; await new Promise((r) => setTimeout(r, 10))) {
      const e = events.find(p);
      if (e) return e;
    }
    throw new Error("jamais venu ; reçus : " + events.map((e) => e.type).join(", "));
  };
  try {
    const id = (await m.create({ provider: "claude", cwd: dir } as CreateSession)).id;
    await f({ m, store, id, events, resumes, until, projets });
  } finally {
    await m.shutdown();
    store.close();
  }
}
const etat = (state: string) => (e: NormalizedEvent) => e.type === "subagent" && (e.payload as any).state === state;
const repos = (e: NormalizedEvent) => e.type === "turn_complete";

test("un sous-agent : au travail après la fin du tour, puis fini avec sa demande et son résultat ; le fil n'en garde rien", () =>
  avec(async ({ m, id, events, resumes, until }) => {
    await m.prompt(id, "délègue");
    await until(repos);
    const fin = (await until(etat("done"))).payload as any;
    assert.equal(fin.title, "Étudie le marché");
    assert.equal(fin.kind, "Explore");
    assert.equal(fin.model, "Opus 5.6"); // celui qui a répondu, sous son nom
    assert.equal(fin.effort, "high");
    assert.equal(fin.request, "Compare les trois offres.");
    assert.equal(fin.result, "L'offre B est la moins chère.");
    assert.ok(fin.endedAt >= fin.startedAt);
    const gestes = events.filter((e) => e.type === "subagent_step").map((e) => e.payload as any);
    assert.deepEqual([...new Set(gestes.map((g) => g.toolCallId))], ["f1"], "la remise n'est pas un geste");
    assert.equal(gestes.at(-1).status, "completed");
    assert.ok(gestes.at(-1).output.length < 4100, "un long détail est coupé");
    assert.equal(events.filter((e) => e.type === "tool_use_start").length, 0, "ses gestes ne sont pas ceux de l'agent");
    assert.equal(events.filter((e) => e.type === "assistant_text_delta").map((e) => (e.payload as any).text).join(""), "Une étude tourne à côté.");
    for (const e of events) if (e.type === "subagent" || e.type === "subagent_step") Payloads[e.type].parse(e.payload);
    assert.ok(resumes.some((s) => s.sousAgents === 1));
    assert.equal(m.get(id)!.sousAgents, 0);
  }));

test("sans message de remise, sa dernière parole est son résultat ; une fin en erreur dit pourquoi", () =>
  avec(async ({ m, id, until }) => {
    await m.prompt(id, "délègue muette");
    assert.equal(((await until(etat("done"))).payload as any).result, "Je termine mon étude.");
    await until(repos);
    await m.prompt(id, "délègue échoue");
    assert.equal(((await until(etat("failed"))).payload as any).error, "limite atteinte");
  }));

test("tant qu'il travaille, rien ne peut éteindre sa session ; l'arrêter n'arrête que lui", () =>
  avec(async ({ m, id, until }) => {
    await m.prompt(id, "délègue longue");
    await until(repos);
    const vif = (await until(etat("running"))).payload as any;
    assert.equal(m.get(id)!.status, "idle");
    assert.equal(m.get(id)!.sousAgents, 1);
    assert.deepEqual(m.nonAuRepos().map((s) => s.id), [id]);
    assert.throws(() => m.archive(id, true), /sous-agents travaillent encore/);
    await assert.rejects(m.redemarrer(id), /sous-agents travaillent encore/);
    await assert.rejects(m.switchProvider(id, "antigravity"), /sous-agents travaillent encore/);
    m.cancelSubagent(id, vif.id);
    assert.equal(((await until(etat("cancelled"))).payload as any).parToi, true);
    assert.deepEqual(m.nonAuRepos(), []);
    assert.throws(() => m.cancelSubagent(id, vif.id), /ne travaille plus/);
    await m.prompt(id, "bonjour"); // l'agent, lui, est toujours là
  }));

test("un arrêt resté sans réponse : HUD le tient pour arrêté", () =>
  avec(
    async ({ m, id, until }) => {
      await m.prompt(id, "délègue longue sourde");
      m.cancelSubagent(id, ((await until(etat("running"))).payload as any).id);
      assert.equal(((await until(etat("cancelled"))).payload as any).parToi, true);
    },
    { turnKillMs: 60 },
  ));

test("sa demande d'autorisation arrive à l'humain avec son nom, et il est dit en attente", () =>
  avec(async ({ m, id, until }) => {
    void m.prompt(id, "délègue permission");
    const p = (await until((e) => e.type === "permission_request")).payload as any;
    assert.equal(p.subagent, "Étudie le marché");
    await until(etat("waiting"));
    m.resolvePermission(id, p.requestId, "allow");
    await until(etat("done"));
  }));

test("ce qu'il écrit compte parmi les fichiers de la session", () =>
  avec(async ({ m, id, until }) => {
    await m.prompt(id, "délègue écrit");
    await until(etat("done"));
    assert.deepEqual(m.writtenFiles(id), ["/tmp/etude.md"]);
  }));

test("l'agent s'éteint, ou le service s'arrête : ce qui tournait est dit coupé", async () => {
  await avec(async ({ m, id, until }) => {
    await m.prompt(id, "délègue longue");
    await until(repos);
    void m.prompt(id, "plante");
    await until(etat("lost"));
  });
  const base = join(dir, "arret.db");
  const command = () => ({ ok: true as const, cmd: { command: process.execPath, args: [FAKE], env: { ...process.env } } });
  const store = new Store(base);
  const m = new SessionManager(store, { roots: [dir], initTimeoutMs: 10000, claudeProjectsDir: null, command });
  const id = (await m.create({ provider: "claude", cwd: dir } as CreateSession)).id;
  await m.prompt(id, "délègue longue");
  // Son départ, puis sa demande, qui arrive juste après : l'arrêt entre les deux n'aurait rien à redire.
  const confie = () => store.eventsSince(id, 0, "claude").some((e) => e.type === "subagent" && (e.payload as any).request);
  for (const t0 = Date.now(); !confie() && Date.now() - t0 < 5000; ) await new Promise((r) => setTimeout(r, 10));
  await m.shutdown();
  store.close();
  for (const attendu of [1, 1]) {
    const s2 = new Store(base);
    const m2 = new SessionManager(s2, { roots: [dir], claudeProjectsDir: null, command });
    const perdus = s2.eventsSince(id, 0, "claude").filter((e) => e.type === "subagent" && (e.payload as any).state === "lost");
    assert.equal(perdus.length, attendu, "dit une fois, pas à chaque démarrage");
    assert.equal((perdus[0]!.payload as any).request, "Compare les trois offres.");
    await m2.shutdown();
    s2.close();
  }
});

// ── les commandes en arrière-plan ─────────────────────────────────────────

const ligne = (id: string, status: string, summary: string) => JSON.stringify({ type: "queue-operation", operation: "enqueue", content: `<task-notification>\n<task-id>${id}</task-id>\n<status>${status}</status>\n<summary>${summary}</summary>\n</task-notification>` }) + "\n";

test("une commande en arrière-plan : son départ, puis sa fin lue dans le journal de Claude", () =>
  avec(async ({ m, store, id, events, until, projets }) => {
    await m.prompt(id, "bonjour"); // la conversation a un nom
    const journal = join(projets, "essai", store.getSession(id)!.providerSessionId + ".jsonl");
    mkdirSync(join(projets, "essai"));
    writeFileSync(journal, '{"type":"user"}\n');
    await m.prompt(id, "fond");
    const c = (await until((e) => e.type === "background_command")).payload as any;
    assert.deepEqual([c.id, c.title, c.command, c.state, c.suivie], ["bfond1", "Lance le serveur", "npm run dev", "running", true]);
    assert.equal(m.get(id)!.sousAgents, 0, "un serveur qui tourne ne retient pas la session");
    // La commande se dit pendant le tour : la session n'est au repos qu'une fois ce tour fini.
    await until(() => events.filter((e) => e.type === "turn_complete").length === 2);
    assert.deepEqual(m.nonAuRepos(), []);
    assert.deepEqual(m.get(id)!.tasks!.map((t) => [t.id, t.kind, t.title]), [["bfond1", "serve", "Lance le serveur"]]);
    appendFileSync(journal, ligne("autre", "completed", "x") + ligne("bfond1", "failed", 'Background command "Lance le serveur" failed with exit code 3'));
    const fin = (await until((e) => e.type === "background_command" && (e.payload as any).state === "failed")).payload as any;
    assert.equal(fin.code, 3);
    assert.equal(m.get(id)!.tasks, undefined, "finie, elle ne compte plus");
    assert.equal(events.filter((e) => e.type === "background_command").length, 2);
  }));

const fondEn = (state: string) => (e: NormalizedEvent) => e.type === "background_command" && (e.payload as any).state === state;

test("une commande en arrière-plan s'arrête seule, à la demande de l'humain ; son agent continue", () =>
  avec(async ({ m, id, events, until }) => {
    await m.prompt(id, "fond suivi");
    await until(repos);
    const c = (await until(fondEn("running"))).payload as any;
    assert.deepEqual([c.id, c.title, c.command, c.suivie, c.arretable], ["bfond1", "Lance le serveur", "npm run dev", true, true]);
    await m.cancelSubagent(id, "bfond1");
    const fin = events.findLast((e) => e.type === "background_command")!.payload as any;
    assert.deepEqual([fin.state, fin.parToi], ["cancelled", true]);
    Payloads.background_command.parse(fin);
    assert.equal(m.get(id)!.tasks, undefined);
    assert.ok(!events.some((e) => JSON.stringify(e.payload).includes("Task stopped by user")), "l'accusé anglais n'entre pas au fil");
    assert.throws(() => m.cancelSubagent(id, "bfond1"), /ne travaille plus/);
    await m.prompt(id, "bonjour");
  }));

const ditParHud = (e: NormalizedEvent) => e.type === "user_message" && (e.payload as any).from?.id === "hud";

test("l'humain arrête une commande : son agent, au repos, l'apprend tout de suite, sans mots mis dans la bouche de l'humain", () =>
  avec(
    async ({ m, id, events, until }) => {
      await m.prompt(id, "fond suivi");
      await until(repos);
      await m.cancelSubagent(id, "bfond1");
      const dit = await until(ditParHud);
      assert.match((dit.payload as any).text, /L'humain vient d'arrêter depuis HUD : « Lance le serveur »\. Ne relance rien/);
      await until((e) => e.type === "turn_complete" && e.seq > dit.seq);
      assert.equal(events.filter(ditParHud).length, 1);
    },
    { arretsDitsMs: 30 },
  ));

test("un arrêt refusé, ou un agent qu'on éteint : HUD ne lui annonce rien", async () => {
  for (const demande of ["fond suivi sourd", "fond suivi"]) {
    await avec(
      async ({ m, id, events, until }) => {
        await m.prompt(id, demande);
        await until(repos);
        if (demande.endsWith("sourd")) await assert.rejects(async () => m.cancelSubagent(id, "bfond1"));
        else await m.shutdown();
        await new Promise((r) => setTimeout(r, 200));
        assert.ok(!events.some(ditParHud));
      },
      { arretsDitsMs: 30 },
    );
  }
});

test("au travail, l'annonce entre dans le tour en cours au lieu d'attendre sa fin", () =>
  avec(
    async ({ m, id, events, until }) => {
      await m.prompt(id, "fond suivi");
      await until(repos);
      const long = m.prompt(id, "un tour lent");
      await until((e) => e.type === "user_message" && (e.payload as any).text === "un tour lent");
      await m.cancelSubagent(id, "bfond1");
      await until(ditParHud);
      assert.ok(!events.some((e) => e.type === "message_queued"));
      await m.cancel(id);
      await long;
    },
    { arretsDitsMs: 30, env: { FAKE_STEER: "1" } },
  ));

test("éteindre un agent arrête d'abord ses commandes de fond ; une qui refuse n'empêche pas de l'éteindre", async () => {
  for (const [demande, attendus] of [["fond suivi", ["bfond1"]], ["fond suivi sourd", ["bfond1"]], ["bonjour", []]] as const) {
    const trace = join(dir, `arrets-${demande.replaceAll(" ", "-")}`);
    writeFileSync(trace, "");
    await avec(
      async ({ m, id, until }) => {
        await m.prompt(id, demande);
        await until(repos);
        await m.shutdown();
        assert.deepEqual(readFileSync(trace, "utf8").split("\n").filter(Boolean), attendus);
      },
      { env: { FAKE_ARRETS: trace } },
    );
  }
});

test("un arrêt que l'agent refuse se dit, et la commande reste au travail", () =>
  avec(async ({ m, id, events, until }) => {
    await m.prompt(id, "fond suivi sourd");
    await until(repos);
    await assert.rejects(async () => m.cancelSubagent(id, "bfond1"), /n'a pas pu être arrêtée : .*arrêt impossible/);
    const reste = events.findLast((e) => e.type === "background_command")!.payload as any;
    assert.deepEqual([reste.state, reste.arretable], ["running", true]);
  }));

test("sans journal à lire, HUD ne prétend pas suivre la commande", () =>
  avec(async ({ m, id, until }) => {
    await m.prompt(id, "fond");
    assert.equal(((await until((e) => e.type === "background_command")).payload as any).suivie, false);
  }));

test("les fins inscrites au journal : le statut, le code, et rien d'une ligne qui les cite seulement", () => {
  assert.deepEqual(finsDeCommandes(ligne("a", "completed", 'Background command "x" completed (exit code 0)') + ligne("b", "killed", "arrêtée")), [
    { id: "a", state: "done", code: 0 },
    { id: "b", state: "cancelled" },
  ]);
  const cite = JSON.stringify({ type: "user", message: { content: '"queue-operation" <task-notification><task-id>a</task-id><status>completed</status>' } }) + "\n";
  assert.deepEqual(finsDeCommandes(cite + "{abîmé <task-notification>"), []);
});

test("la suite d'un journal : des lignes entières, et la reprise juste après", () => {
  const f = join(dir, "suite.jsonl");
  writeFileSync(f, "un\ndeux\ntro");
  const a = lireSuite(f, 0, 11);
  assert.deepEqual(a, { lignes: "un\ndeux", a: 8 });
  appendFileSync(f, "is\n");
  assert.deepEqual(lireSuite(f, a.a, 14), { lignes: "trois", a: 14 });
  assert.deepEqual(lireSuite(f, 14, 14), { lignes: "", a: 14 });
});

test("la sortie d'une commande : la fin de son fichier, et jamais un autre fichier du poste", () => {
  const temp = join(dir, "temp");
  const tasks = join(temp, "claude", "projet", "tasks");
  mkdirSync(tasks, { recursive: true });
  const ok = join(tasks, "b1.output");
  writeFileSync(ok, "prêt\n");
  assert.deepEqual(lireSortie({ id: "b1", sortie: ok }, temp), { texte: "prêt\n", coupee: false });
  writeFileSync(ok, "debut\n" + "ligne\n".repeat(20000));
  const longue = lireSortie({ id: "b1", sortie: ok }, temp)!;
  assert.ok(longue.coupee && longue.texte.length <= 64 * 1024 && longue.texte.startsWith("ligne\n"));
  const dehors = join(dir, "b1.output");
  const voisin = join(tasks, "secret.txt");
  writeFileSync(dehors, "x");
  writeFileSync(voisin, "x");
  for (const c of [{ id: "b1", sortie: dehors }, { id: "b1", sortie: voisin }, { id: "b2", sortie: ok }, { id: "../b1", sortie: ok }, { id: "b1", sortie: join(tasks, "..", "..", "..", "b1.output") }, { id: "b1" }]) assert.equal(lireSortie(c, temp), null, JSON.stringify(c));
});

// ── la machine seule ──────────────────────────────────────────────────────

const machine = () => {
  const dits: { type: string; payload: any }[] = [];
  return { p: new Paralleles((type, payload) => dits.push({ type, payload }), () => {}), dits };
};
const vie = (id: string, state: object, title?: string) => ({ sessionUpdate: "subagent_update", sessionId: id, ...(title ? { title } : {}), state });

test("les tâches que le connecteur suit : une surveillance sans commande connue, un échec et son code, jamais un tour", () => {
  const { p, dits } = machine();
  const nee = (id: string, taskType: string) => p.prendre("M", { sessionUpdate: "async_task_spawned", asyncTaskId: id, name: "Surveille " + id, taskType, canStop: true });
  assert.ok(nee("t", "turn"));
  assert.equal(dits.length, 0);
  nee("m", "monitor");
  p.prendre("M", { sessionUpdate: "async_task_progress", asyncTaskId: "m", outputFilePath: "/x/m.output" });
  assert.deepEqual(p.commandes().map((c) => [c.id, c.title, c.arretable, c.sortie]), [["m", "Surveille m", true, "/x/m.output"]]);
  // La fin arrive deux fois : le connecteur sans code, puis le journal avec le sien.
  p.prendre("M", { sessionUpdate: "async_task_state_update", asyncTaskId: "m", state: "failed" });
  p.commandeFinie("m", "failed", 3);
  p.commandeFinie("m", "done", 0);
  assert.deepEqual([dits.at(-1)!.payload.state, dits.at(-1)!.payload.code], ["failed", 3]);
  nee("w", "workflow");
  p.prendre("M", { sessionUpdate: "async_task_state_update", asyncTaskId: "w", state: "stopped" });
  assert.equal(dits.at(-1)!.payload.parToi, undefined, "l'agent l'a arrêtée, pas l'humain");
});

test("une surveillance se dit comme telle ; celle d'un sous-agent garde le texte de sa commande", () => {
  const { p } = machine();
  p.prendre("M", vie("fille", { state: "running" }, "Sous-agent"));
  p.prendre("fille", { sessionUpdate: "tool_call", toolCallId: "tc", name: "Monitor", status: "pending", rawInput: { command: "bash tic.sh", description: "Surveillance fille" } });
  p.prendre("fille", { sessionUpdate: "async_task_spawned", asyncTaskId: "s", name: "Surveillance fille", taskType: "monitor", toolCallId: "tc", canStop: true });
  p.prendre("M", { sessionUpdate: "async_task_spawned", asyncTaskId: "c", name: "Une commande", taskType: "bash" });
  assert.deepEqual(p.commandes().map((c) => [c.id, c.command, c.surveillance]), [["s", "bash tic.sh", true], ["c", "", undefined]]);
});

test("un sous-agent peut en lancer un autre, se remettre au travail, et disparaître sans raison dite", () => {
  const { p, dits } = machine();
  p.prendre("M", vie("A", { state: "running" }, "Premier"));
  p.prendre("A", vie("B", { state: "running" }, "Second"));
  assert.equal(dits.at(-1)!.payload.parent, "A");
  p.prendre("M", vie("A", { state: "idle" }));
  assert.equal(dits.at(-1)!.payload.state, "done");
  p.prendre("M", vie("A", { state: "running" }));
  assert.deepEqual([dits.at(-1)!.payload.title, dits.at(-1)!.payload.endedAt, dits.at(-1)!.payload.result], ["Premier", undefined, undefined]);
  p.prendre("A", vie("B", { state: "unknown" }));
  assert.equal(dits.at(-1)!.payload.state, "lost");
  assert.deepEqual(p.auTravail().map((a) => a.id), ["A"]);
});

test("une session que personne n'a annoncée reste celle de l'agent ; une déjà connue au rejeu ne s'y mêle jamais", () => {
  const { p, dits } = machine();
  const geste = { sessionUpdate: "tool_call", toolCallId: "t", title: "Lit", kind: "read" };
  assert.equal(p.prendre("M", geste), false);
  assert.equal(p.prendre(undefined, geste), false);
  p.connaitre(vie("A", { state: "idle" }, "Ancien"));
  assert.equal(p.prendre("A", geste), true);
  assert.deepEqual(dits, []);
});

test("condensé, un geste ne garde que son dernier état, sans couper la parole de l'agent", () => {
  let seq = 0;
  const ev = (type: string, payload: unknown) => ({ seq: ++seq, sessionId: "s", provider: "claude", timestamp: seq, type, payload }) as NormalizedEvent;
  const g = (id: string, status: string) => ev("subagent_step", { id, n: 1, toolCallId: "t", title: "Lit", kind: "read", status, paths: [] });
  const r = condense([ev("assistant_text_delta", { text: "bon" }), g("A", "pending"), g("B", "pending"), g("A", "completed"), ev("assistant_text_delta", { text: "jour" })]);
  assert.deepEqual(r.filter((e) => e.type === "subagent_step").map((e) => [(e.payload as any).id, (e.payload as any).status]), [["B", "pending"], ["A", "completed"]]);
  assert.equal(r.filter((e) => e.type === "assistant_text_delta").map((e) => (e.payload as any).text).join("|"), "bonjour");
});

test("le modèle par défaut se dit par son vrai nom, et rien quand on ne le connaît pas ; un changement se redit", () => {
  const options = (value: string, name: string) => ({ sessionUpdate: "config_option_update", configOptions: [{ id: "model", currentValue: value, options: [{ value, name }] }] });
  for (const [defaut, attendu] of [["Opus 5.6", "Opus 5.6"], [undefined, undefined]] as const) {
    const vus: any[] = [];
    const p = new Paralleles((type, x) => void (type === "subagent" && vus.push(x)), () => {}, () => defaut);
    p.prendre("mere", { sessionUpdate: "subagent_update", sessionId: "f", title: "Étude", state: { state: "running" } });
    assert.equal(p.prendre("f", options("default", "Default (recommended)")), true);
    assert.equal(p.auTravail()[0]!.model, attendu);
    p.prendre("f", options("haiku", "Haiku 5.5"));
    assert.equal(vus.at(-1).model, "Haiku 5.5");
  }
});
