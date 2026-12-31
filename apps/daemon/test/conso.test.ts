// La consommation par compte Claude : le compte bloqué par la limite, les alertes à 70 % et 90 %, l'heure de reprise
// lue dans la phrase, et qui consomme, agent et sous-agents à part.
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import Fastify from "fastify";
import type { NormalizedEvent, ServerMessage, Usage } from "../../../packages/protocol/src/index.ts";
import { seuilFranchi } from "../src/alertes-conso.ts";
import { estLimiteForfait, heureDeReprise } from "../src/blocage.ts";
import { brancherConso } from "../src/conso-routes.ts";
import { preparateur } from "../src/compte-partage.ts";
import { Periodes, quiConsomme } from "../src/qui-consomme.ts";
import { SessionManager } from "../src/sessions.ts";
import { Store } from "../src/store.ts";

const H = 3_600_000;
const PHRASE = "You've hit your 5-hour limit · resets 3:40pm (Europe/Paris)";
/** Le 30/12 à 14:00 à Paris. */
const MIDI = Date.parse("2026-12-30T13:00:00Z");

test("l'heure de reprise se lit dans la vraie phrase, avec son fuseau", () => {
  assert.equal(heureDeReprise(PHRASE, MIDI), Date.parse("2026-12-30T14:40:00Z"));
  assert.equal(heureDeReprise(`Internal error: ${PHRASE}`, MIDI), Date.parse("2026-12-30T14:40:00Z"));
  // Passé minuit : la prochaine fois que l'horloge marque cette heure.
  assert.equal(heureDeReprise("You've hit your 5-hour limit · resets 1am (Europe/Paris)", Date.parse("2026-12-30T21:30:00Z")), Date.parse("2026-12-31T00:00:00Z"));
  // Lue après coup : l'heure vient de passer, ce n'est pas demain.
  assert.equal(heureDeReprise(PHRASE, Date.parse("2026-12-30T14:45:00Z")), Date.parse("2026-12-30T14:40:00Z"));
  assert.equal(heureDeReprise("You've hit your weekly limit · resets Jan 2, 3pm (Europe/Paris)", MIDI), Date.parse("2027-01-02T14:00:00Z"));
  assert.equal(heureDeReprise("You've hit your usage limit", MIDI), null);
  assert.equal(estLimiteForfait(PHRASE), true);
  for (const modele of ["You've hit your Opus limit · resets 3:40pm (Europe/Paris)", "You've reached your weekly Fable 5.2 limit"]) assert.equal(estLimiteForfait(modele), false, modele);
  for (const passager of ["Overloaded", "429 too many requests", "l'agent a échoué"]) assert.equal(estLimiteForfait(passager), false, passager);
});

function banc(t: { after: (f: () => unknown) => void }) {
  const store = new Store(":memory:");
  let maintenant = MIDI;
  const comptes: Record<string, string> = { sa: "a", sb: "b" };
  const manager = Object.assign(new EventEmitter(), { base: () => store, compteReel: (id: string) => comptes[id] ?? null, racinesJournaux: () => [] as string[] });
  const releves: Record<string, Usage> = {};
  const messages: ServerMessage[] = [];
  const notifs: { titre: string; corps: string }[] = [];
  const brancher = () =>
    brancherConso({
      app: Fastify(),
      manager: manager as never,
      profils: () => ["a", "b"].map((id) => ({ id, provider: "claude" as const, label: `Compte ${id}` })),
      compteDuDossier: (d) => d,
      releves: () => releves,
      redire: (accountId, u) => messages.push({ type: "usage_compte", provider: "claude", usage: { ...u, accountId } }),
      broadcast: (m) => messages.push(m),
      prevenir: async (a) => void notifs.push(a),
      now: () => maintenant,
      lire: async () => [],
    });
  const conso = brancher();
  t.after(() => (conso.arreter(), store.close()));
  const dire = (sessionId: string, type: string, payload: object) => manager.emit("event", { seq: 1, sessionId, provider: "claude", timestamp: maintenant, type, payload } as NormalizedEvent);
  const releve = (used: number, resetsAt = MIDI + 2 * H): Usage => ({ provider: "claude", accountId: "a", available: true, reason: null, plan: "max", limits: [{ name: "Session en cours", window: "session", used, resetsAt }], checkedAt: maintenant });
  return { store, conso, brancher, dire, releve, releves, messages, notifs, avancer: (ms: number) => (maintenant += ms) };
}

test("limite atteinte sur A : A est marqué bloqué, pas B, puis levé par un tour qui aboutit", (t) => {
  const { conso, dire, releve, releves } = banc(t);
  releves.a = releve(54);
  releves.b = { ...releve(10), accountId: "b" };
  dire("sa", "user_message", { text: "go" });
  dire("sa", "error", { message: PHRASE });
  assert.deepEqual(conso.tous().a!.bloque, { jusqua: Date.parse("2026-12-30T14:40:00Z") }, "même à 54 % sur la jauge");
  assert.equal(conso.tous().b!.bloque, undefined);
  // Le tour refusé qui se termine ne lève rien (journal d'un terminal : l'erreur d'abord, la fin ensuite).
  dire("sa", "turn_complete", { stopReason: "end_turn", accountId: "a" });
  assert.ok(conso.tous().a!.bloque);
  // Un tour de B qui aboutit ne dit rien de A.
  dire("sb", "turn_complete", { stopReason: "end_turn", accountId: "b" });
  assert.ok(conso.tous().a!.bloque);
  dire("sa", "user_message", { text: "encore" });
  dire("sa", "turn_complete", { stopReason: "end_turn", accountId: "a" });
  assert.equal(conso.tous().a!.bloque, undefined);
});

test("le blocage vaut pour la réponse courte, tombe à l'heure dite, et prend la remise à zéro connue faute d'heure", (t) => {
  const { conso, dire, releve, releves, avancer } = banc(t);
  releves.a = releve(54);
  // Réponse courte : la fin du tour précède l'erreur.
  dire("sa", "assistant_text_delta", { text: "You've hit your usage limit" });
  dire("sa", "turn_complete", { stopReason: "end_turn", accountId: "a" });
  dire("sa", "error", { message: "You've hit your usage limit" });
  assert.deepEqual(conso.tous().a!.bloque, { jusqua: MIDI + 2 * H });
  avancer(2 * H + 1);
  assert.equal(conso.tous().a!.bloque, undefined);
  // Ni heure ni relevé : bloqué, sans heure ; un compte jamais relevé le montre aussi.
  dire("sb", "error", { message: "You've hit your usage limit" });
  assert.deepEqual(conso.tous().b!.bloque, { jusqua: null });
});

test("70 % puis 90 % : une seule fois chacun, pas redits après un redémarrage, de nouveau à la période suivante", async (t) => {
  const { store, conso, brancher, releve, messages, notifs, avancer } = banc(t);
  const alertes = () => messages.flatMap((m) => (m.type === "alerte_conso" ? [m.alerte.seuil] : []));
  const lire = async (used: number, reset?: number, c = conso) => {
    c.releve("a", releve(used, reset));
    for (let i = 0; i < 20; i++) await new Promise((r) => setImmediate(r));
  };
  await lire(69);
  await lire(72);
  await lire(80);
  assert.deepEqual(alertes(), [70]);
  await lire(91);
  await lire(95, MIDI + 2 * H + 60_000);
  assert.deepEqual(alertes(), [70, 90]);
  assert.equal(notifs.length, 2);
  assert.match(notifs[0]!.titre, /^Compte a : 72 %/);
  const autre = brancher();
  await lire(96, undefined, autre);
  autre.arreter();
  assert.deepEqual(alertes(), [70, 90], "le service redémarré ne redit pas");
  avancer(3 * H);
  assert.equal(seuilFranchi(store, "a", releve(99), MIDI + 3 * H), null, "une période passée n'alerte pas");
  await lire(75, MIDI + 7 * H);
  assert.deepEqual(alertes(), [70, 90, 70]);
});

test("deux agents sur deux comptes : chaque tour porte son compte, et la vue les sépare de leurs sous-agents", async (t) => {
  const d = mkdtempSync(join(tmpdir(), "hud-conso-"));
  const [A, B, cwd, projets] = [".claude", ".claude-b", "travail", "projets"].map((x) => join(d, x)) as [string, string, string, string];
  for (const x of [A, B, cwd, projets]) mkdirSync(x);
  const profils = [null, B].map((configDir, i) => ({ id: "compte-" + "ab"[i], provider: "claude" as const, label: "c", configDir, agyAccount: null, createdAt: 0 }));
  const preparer = preparateur({ state: () => ({ active: {} as never, profiles: profils }) }, join(d, "hud"), (l) => assert.fail(l), d);
  const store = new Store(":memory:");
  const mgr = new SessionManager(store, {
    roots: [d],
    claudeProjectsDir: null,
    antigravityBrainDir: null,
    antigravitySummaries: null,
    compteActif: () => A,
    account: (_p, dir) => (dir === B ? { id: "compte-b", nom: "B" } : { id: "compte-a", nom: "A" }),
    preparerCompte: preparer,
    command: () => ({ ok: true, cmd: { command: process.execPath, args: [join(import.meta.dirname, "fake-agent.mjs")], env: { ...process.env, FAKE_RESUME: "1", CLAUDE_CONFIG_DIR: A } } }),
  });
  const periodes = new Periodes(store);
  mgr.on("processus", (x: { id: string; dir: string; fin?: Promise<unknown> }) => periodes.ouvrir(x.id, x.dir === B ? "compte-b" : "compte-a"));
  t.after(async () => {
    await mgr.shutdown();
    store.close();
    rmSync(d, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
  });
  const tour = async (id: string) => {
    const fini = new Promise<{ accountId?: string }>((ok) => {
      const voir = (e: NormalizedEvent) => e.sessionId === id && e.type === "turn_complete" && (mgr.off("event", voir), ok(e.payload as { accountId?: string }));
      mgr.on("event", voir);
    });
    await mgr.prompt(id, "bonjour");
    return (await fini).accountId;
  };
  const un = await mgr.create({ provider: "claude", cwd, title: "Un" });
  const deux = await mgr.create({ provider: "claude", cwd, title: "Deux" });
  mgr.choisirCompte(deux.id, B);
  for (let i = 0; i < 400 && mgr.get(deux.id)!.accountId !== "compte-b"; i++) await new Promise((r) => setTimeout(r, 20));
  assert.equal(await tour(un.id), "compte-a");
  assert.equal(await tour(deux.id), "compte-b");

  const appel = (id: string, input: number, t = Date.now()) => JSON.stringify({ type: "assistant", timestamp: new Date(t).toISOString(), requestId: id, message: { id, usage: { input_tokens: input, output_tokens: 1, cache_read_input_tokens: 1000 } } });
  const projet = join(projets, "p");
  for (const [s, neufs] of [[un, 100], [deux, 500]] as const) {
    const conv = store.getSession(s.id)!.providerSessionId!;
    mkdirSync(join(projet, conv, "subagents"), { recursive: true });
    // Un appel d'avant que HUD ne retienne les comptes : il ne s'attribue à personne.
    writeFileSync(join(projet, `${conv}.jsonl`), [appel(`${s.id}-1`, neufs), appel(`${s.id}-1`, neufs), appel(`${s.id}-vieux`, 7, Date.now() - 2 * H)].join("\n"));
    writeFileSync(join(projet, conv, "subagents", "agent-x.jsonl"), appel(`${s.id}-sous`, neufs * 2));
  }
  const vu = await quiConsomme({ store, periodes, racines: [projets, projets], comptes: [{ id: "compte-a", resetsAt: Date.now() + H }, { id: "compte-b", resetsAt: null }] });
  const lignes = vu.comptes.map((c) => [c.accountId, c.borne, c.agents.map((a) => [a.titre, a.agent.neufs, a.sousAgents.neufs])]);
  assert.deepEqual(lignes, [
    ["compte-a", true, [["Un", 101, 201]]],
    ["compte-b", false, [["Deux", 501, 1001]]],
    [null, false, [["Deux", 8, 0], ["Un", 8, 0]]],
  ]);
});
