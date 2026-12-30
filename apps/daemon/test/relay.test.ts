// La remontée : une session fille rend compte à sa mère, et les agents se parlent par le relais.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { after, before, test } from "node:test";
import type { FastifyInstance } from "fastify";
import { RELAY_SCRIPT, relayToken, wrapFor } from "../src/relay.ts";
import { buildServer } from "../src/server.ts";
import { SessionManager } from "../src/sessions.ts";
import { Store } from "../src/store.ts";
import type { NormalizedEvent } from "../../../packages/protocol/src/index.ts";

const FAKE = join(import.meta.dirname, "fake-agent.mjs");
const TOKEN = "jeton-d-essai-0123456789abcdef";
const dir = mkdtempSync(join(tmpdir(), "cockpit-relais-"));
const projet = join(dir, "Projet");
mkdirSync(join(projet, "Sous"), { recursive: true });
const mcpFile = join(dir, "mcp.json");
let store: Store;
let mgr: SessionManager;
let app: FastifyInstance;
let base = "";
const events: NormalizedEvent[] = [];

before(async () => {
  store = new Store(":memory:");
  mgr = new SessionManager(store, { roots: [projet], command: () => ({ ok: true, cmd: { command: process.execPath, args: [FAKE], env: { ...process.env, FAKE_MCP_FILE: mcpFile } } }) });
  mgr.on("event", (e: NormalizedEvent) => events.push(e));
  app = await buildServer({ config: { dataDir: dir, host: "127.0.0.1", port: 0, token: TOKEN, roots: [projet], webDir: null }, manager: mgr, providers: () => [] });
  await app.listen({ host: "127.0.0.1", port: 0 });
  base = `http://127.0.0.1:${(app.server.address() as { port: number }).port}`;
  mgr.setRelay(base, TOKEN);
});

after(async () => {
  for (const s of mgr.list()) {
    const conn = (mgr as any).live.get(s.id)?.conn;
    await mgr.remove(s.id);
    if (conn) await conn.done;
  }
  await app.close();
  store.close();
  rmSync(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
});

const until = async (cond: () => boolean, ms = 8000) => {
  const end = Date.now() + ms;
  while (!cond()) {
    if (Date.now() > end) throw new Error("trop long");
    await new Promise((r) => setTimeout(r, 15));
  }
};
const said = (id: string) => events.filter((e) => e.sessionId === id && e.type === "user_message").map((e) => e.payload as { text: string; from?: { id: string; title: string; kind: string } });
const idle = (id: string) => mgr.get(id)?.status === "idle";
const turns = (id: string) => events.filter((e) => e.sessionId === id && e.type === "turn_complete").length;

/** Une mère et sa fille, dans le dossier d'essai. */
async function famille(): Promise<{ mere: string; fille: string }> {
  const m = await mgr.create({ provider: "claude", cwd: projet, title: "Mère" });
  mgr.rename(m.id, "Mère");
  const f = await mgr.create({ provider: "claude", cwd: projet, title: "Fille" });
  mgr.rename(f.id, "Fille");
  mgr.place(f.id, { parentId: m.id });
  return { mere: m.id, fille: f.id };
}

test("le texte d'une autre session arrive balisé, nom et id compris", () => {
  assert.equal(wrapFor({ id: "a1", title: 'Q"A<', kind: "report" }, "fini"), '<rapport-de-session nom="QA" id="a1">\nfini\n</rapport-de-session>');
  assert.match(wrapFor({ id: "b", title: "PO", kind: "message" }, "x"), /^<message-de-session nom="PO" id="b">/);
});

test("chaque agent de code reçoit le serveur d'outils « cockpit », avec le jeton de sa session", async () => {
  const s = await mgr.create({ provider: "claude", cwd: projet });
  const servers = JSON.parse(readFileSync(mcpFile, "utf8")) as { name: string; command: string; args: string[]; env: { name: string; value: string }[] }[];
  assert.equal(servers.length, 1);
  assert.equal(servers[0]!.name, "cockpit");
  assert.deepEqual(servers[0]!.args, [RELAY_SCRIPT]);
  const env = Object.fromEntries(servers[0]!.env.map((e) => [e.name, e.value]));
  assert.equal(env.COCKPIT_RELAY_SESSION, s.id);
  assert.equal(env.COCKPIT_RELAY_URL, base);
  assert.equal(env.COCKPIT_RELAY_TOKEN, relayToken(TOKEN, s.id));
  assert.notEqual(env.COCKPIT_RELAY_TOKEN, TOKEN); // jamais le jeton du service
});

test("un tour demandé par la mère : son rapport lui revient tout de suite, et la réveille", async () => {
  const { mere, fille } = await famille();
  const avant = turns(mere);
  const r = await mgr.tell(mere, fille, "vérifie les essais");
  assert.equal(r.queued, false);
  // Dans la fille : le message est marqué comme venu de la mère.
  await until(() => said(fille).length === 1);
  assert.deepEqual(said(fille)[0]!.from, { id: mere, title: "Mère", kind: "message" });
  // Dans la mère : le rapport, puis son tour à elle.
  await until(() => said(mere).length === 1 && turns(mere) > avant && idle(mere));
  const rapport = said(mere)[0]!;
  assert.deepEqual(rapport.from, { id: fille, title: "Fille", kind: "report" });
  assert.match(rapport.text, /Bonjour, reçu : <message-de-session nom="Mère"/);
  // L'agent de la mère l'a reçu balisé : le faux agent répète ce qu'on lui dit.
  const reponse = events.filter((e) => e.sessionId === mere && e.type === "assistant_text_delta").map((e) => (e.payload as { text: string }).text).join("");
  assert.match(reponse, /<rapport-de-session nom="Fille"/);
});

test("un tour mené par l'humain dans la fille : le rapport attend le prochain tour de la mère, sans la réveiller", async () => {
  const { mere, fille } = await famille();
  await mgr.prompt(fille, "bonjour");
  await until(() => turns(fille) === 1 && idle(fille));
  await mgr.prompt(fille, "encore");
  await until(() => turns(fille) === 2 && idle(fille));
  await new Promise((r) => setTimeout(r, 150));
  assert.equal(said(mere).length, 0); // la mère n'a pas été réveillée
  await mgr.prompt(mere, "où en est-on ?");
  await until(() => said(mere).length === 2 && idle(mere));
  const [note, moi] = said(mere);
  // Un seul rapport de la fille : le dernier, avant le message de l'humain.
  assert.equal(note!.from?.kind, "report");
  assert.match(note!.text, /reçu : encore/);
  assert.equal(moi!.from, undefined);
  assert.equal(moi!.text, "où en est-on ?");
  // Un rapport ne part qu'une fois.
  await mgr.prompt(mere, "et maintenant ?");
  await until(() => said(mere).length === 3 && idle(mere));
  assert.equal(said(mere)[2]!.from, undefined);
});

test("une session sans mère ne rend compte à personne ; une mère archivée n'est pas réveillée", async () => {
  const seule = await mgr.create({ provider: "claude", cwd: projet, title: "Seule" });
  await mgr.prompt(seule.id, "salut");
  await until(() => turns(seule.id) === 1 && idle(seule.id));
  const { mere, fille } = await famille();
  mgr.archive(mere, true);
  await mgr.tell(mere, fille, "travaille");
  await until(() => turns(fille) === 1 && idle(fille));
  await new Promise((r) => setTimeout(r, 150));
  assert.equal(mgr.get(mere)!.archived, true);
  assert.equal(said(mere).length, 0);
});

test("lancer une fille : rangée sous la mère, dans sa section, son premier message vient de la mère et son rapport remonte", async () => {
  const { mere } = await famille();
  const sec = mgr.createSection("Projets");
  mgr.place(mere, { sectionId: sec.id });
  const avant = said(mere).length;
  const f = await mgr.spawn(mere, { title: "Revue", prompt: "relis le code", cwd: "Sous" });
  assert.equal(f.title, "Revue");
  assert.equal(f.parentId, mere);
  assert.equal(f.sectionId, sec.id);
  assert.match(f.cwd.replace(/\\/g, "/"), /Projet\/Sous$/);
  await until(() => said(mere).length === avant + 1 && idle(mere));
  assert.equal(said(mere).at(-1)!.from?.title, "Revue");
  await assert.rejects(mgr.spawn(mere, { title: "x", prompt: "  " }), /premier message/);
  await assert.rejects(mgr.spawn(mere, { title: "x", prompt: "y", cwd: dir }), /hors des dossiers autorisés/);
});

test("une session Claude lance une fille Antigravity : chacune son agent, et elles se parlent", async () => {
  const { mere } = await famille();
  const as = (id: string) => ({ authorization: `Bearer ${relayToken(TOKEN, id)}`, "x-cockpit-session": id, "content-type": "application/json" });
  const start = (body: unknown) => fetch(base + "/api/relay/start", { method: "POST", headers: as(mere), body: JSON.stringify(body) });
  const bad = await start({ title: "X", prompt: "y", agent: "gpt" });
  assert.equal(bad.status, 400);
  assert.match(((await bad.json()) as { error: string }).error, /agent inconnu : claude ou antigravity/);
  const r = await start({ title: "Gemini", prompt: "relis le code", agent: "antigravity" });
  assert.equal(r.status, 200);
  const f = mgr.get(((await r.json()) as { id: string }).id)!;
  assert.equal(f.provider, "antigravity");
  assert.equal(f.parentId, mere);
  assert.equal(mgr.get(mere)!.provider, "claude");
  // Sans agent demandé : celui de la mère.
  const g = await mgr.spawn(mere, { title: "Même", prompt: "salut" });
  assert.equal(g.provider, "claude");
  // La famille dit l'agent de chacune.
  const fam = (await (await fetch(base + "/api/relay/sessions", { headers: as(f.id) })).json()) as { toi: { agent: string }; sessions: { id: string; agent: string }[] };
  assert.equal(fam.toi.agent, "antigravity");
  assert.equal(fam.sessions.find((s) => s.id === mere)!.agent, "claude");
  // La fille Antigravity écrit à sa mère Claude : le texte arrive, balisé à son nom.
  await until(() => idle(f.id) && idle(g.id) && idle(mere), 10000);
  const avant = said(mere).length;
  const ok = await fetch(base + "/api/relay/send", { method: "POST", headers: as(f.id), body: JSON.stringify({ to: mere, message: "fini de mon côté" }) });
  assert.equal(ok.status, 200);
  await until(() => said(mere).length > avant);
  assert.equal(said(mere).at(-1)!.from?.id, f.id);
  await until(() => idle(mere) && idle(g.id), 10000);
});

test("par le relais : le jeton d'une session ne vaut que pour elle ; on joint sa famille et les autres agents, jamais une session archivée", async () => {
  const { mere, fille } = await famille();
  const soeur = await mgr.create({ provider: "claude", cwd: projet, title: "Sœur" });
  mgr.place(soeur.id, { parentId: mere });
  // Un autre agent de HUD, sans lien de famille (le Designer pour Harness, 20/12/2026) : joignable.
  const etrangere = await mgr.create({ provider: "claude", cwd: projet, title: "Étrangère" });
  const rangee = await mgr.create({ provider: "claude", cwd: projet, title: "Rangée" });
  mgr.archive(rangee.id, true);
  const as = (id: string, token = relayToken(TOKEN, id)) => ({ authorization: `Bearer ${token}`, "x-cockpit-session": id, "content-type": "application/json" });
  const get = (h: Record<string, string>) => fetch(base + "/api/relay/sessions", { headers: h });
  assert.equal((await get(as(fille, relayToken(TOKEN, mere)))).status, 401); // le jeton d'une autre
  assert.equal((await get(as(fille, TOKEN))).status, 401); // le jeton du service n'est pas un jeton de relais
  assert.equal((await get({ ...as(fille), authorization: "" })).status, 401);
  assert.equal((await fetch(base + "/api/sessions", { headers: { authorization: `Bearer ${relayToken(TOKEN, fille)}` } })).status, 401); // le relais n'ouvre pas le reste
  const fam = (await (await get(as(fille))).json()) as { toi: { id: string }; sessions: { id: string; relation: string }[] };
  assert.equal(fam.toi.id, fille);
  const vus = new Map(fam.sessions.map((s) => [s.id, s.relation]));
  assert.equal(vus.get(mere), "mère");
  assert.equal(vus.get(soeur.id), "sœur");
  assert.equal(vus.get(etrangere.id), "agent");
  assert.equal(vus.has(rangee.id), false);
  const send = (from: string, to: string) => fetch(base + "/api/relay/send", { method: "POST", headers: as(from), body: JSON.stringify({ to, message: "coucou" }) });
  const refus = await send(fille, rangee.id);
  assert.equal(refus.status, 400);
  assert.match(((await refus.json()) as { error: string }).error, /pas joignable/);
  const agent = await send(fille, etrangere.id);
  assert.equal(agent.status, 200);
  assert.equal(((await agent.json()) as { title: string }).title, "Étrangère");
  await until(() => said(etrangere.id).length >= 1);
  assert.equal(said(etrangere.id)[0]!.from?.id, fille);
  const ok = await send(fille, soeur.id);
  assert.equal(ok.status, 200);
  assert.equal(((await ok.json()) as { title: string }).title, "Sœur");
  await until(() => said(soeur.id).length >= 1);
  assert.equal(said(soeur.id)[0]!.from?.id, fille);
  const start = await fetch(base + "/api/relay/start", { method: "POST", headers: as(mere), body: JSON.stringify({ title: "Nouvelle" }) });
  assert.equal(start.status, 400);
  await until(() => idle(soeur.id) && idle(mere) && idle(etrangere.id), 10000);
});

test("le serveur d'outils parle MCP et relaie au service, refus compris", async () => {
  const { mere } = await famille();
  const child = spawn(process.execPath, [RELAY_SCRIPT], { env: { ...process.env, COCKPIT_RELAY_URL: base, COCKPIT_RELAY_SESSION: mere, COCKPIT_RELAY_TOKEN: relayToken(TOKEN, mere) }, stdio: ["pipe", "pipe", "inherit"] });
  const answers = new Map<number, any>();
  createInterface({ input: child.stdout! }).on("line", (l) => {
    const m = JSON.parse(l);
    answers.set(m.id, m);
  });
  const ask = async (id: number, method: string, params: unknown = {}) => {
    child.stdin!.write(JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n");
    await until(() => answers.has(id));
    return answers.get(id);
  };
  try {
    assert.equal((await ask(1, "initialize", { protocolVersion: "2025-06-18" })).result.serverInfo.name, "cockpit");
    child.stdin!.write(JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }) + "\n");
    const tools = (await ask(2, "tools/list")).result.tools.map((t: { name: string }) => t.name);
    assert.deepEqual(tools, ["list_sessions", "start_session", "show_artifact", "send_message"]);
    const list = await ask(3, "tools/call", { name: "list_sessions", arguments: {} });
    assert.match(list.result.content[0].text, /"relation": "fille"/);
    assert.doesNotMatch(list.result.content[0].text, /sœur/); // une session sans mère n'a pas de sœurs
    const refus = await ask(4, "tools/call", { name: "send_message", arguments: { to: "inconnue", message: "x" } });
    assert.equal(refus.result.isError, true);
    assert.match(refus.result.content[0].text, /^Refusé : .*pas joignable/);
    assert.equal((await ask(5, "nimporte")).error.code, -32601);
  } finally {
    child.kill();
  }
});

test("une information ne se poste pas : le relais la refuse, dit où l'écrire, et l'autre agent n'est pas réveillé", async () => {
  const { mere, fille } = await famille();
  const envoi = (corps: object) => fetch(base + "/api/relay/send", { method: "POST", headers: { authorization: `Bearer ${relayToken(TOKEN, fille)}`, "x-cockpit-session": fille, "content-type": "application/json" }, body: JSON.stringify({ to: mere, message: "pour ton information", ...corps }) });
  const refus = await envoi({ information: true });
  assert.equal(refus.status, 400);
  assert.match(((await refus.json()) as { error: string }).error, /réveillerait l'agent.*harnais note "<agent>" "<texte>"/);
  assert.equal(said(mere).length, 0, "rien n'est arrivé chez l'autre agent");
  assert.equal((await envoi({ information: false })).status, 200, "sans l'option, c'est un message : il part");
  await until(() => said(mere).length === 1);
});

test("file en pause chez la destinataire : l'envoyeuse apprend que son message attend", async () => {
  const { mere, fille } = await famille();
  mgr.pauseQueue(fille, true);
  try {
    const r = await mgr.tell(mere, fille, "à lire plus tard");
    assert.equal(r.queued, true);
  } finally {
    mgr.clearQueue(fille);
  }
});
