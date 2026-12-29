// La consommation du forfait : relue dans la réponse de `/usage` du connecteur de Claude.
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
// La mise en forme même du connecteur : l'essai relit exactement ce qu'il écrit.
import { formatUsageResponse } from "../../../node_modules/@agentclientprotocol/claude-agent-acp/dist/usage-markdown.js";
import { buildServer } from "../src/server.ts";
import { SessionManager } from "../src/sessions.ts";
import { Store } from "../src/store.ts";
import { AntigravityUsageProbe, parseAntigravityUsage, parseUsage, readReset, UsageProbe } from "../src/usage.ts";

const FAKE = join(import.meta.dirname, "fake-agent.mjs");
const dir = mkdtempSync(join(tmpdir(), "cockpit-usage-"));
after(() => rmSync(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }));
const faux = (env: Record<string, string> = {}) => () => ({ ok: true as const, cmd: { command: process.execPath, args: [FAKE], env: { ...process.env, ...env } } });

test("la remise à zéro telle que le connecteur l'écrit : heure, fuseau, et la bonne année", () => {
  const now = Date.UTC(2026, 11, 9, 15, 0);
  assert.equal(readReset("Dec 9, 9:00 PM GMT+1", now), Date.UTC(2026, 11, 9, 20, 0));
  assert.equal(readReset("Dec 15, 11:00 AM GMT+1", now), Date.UTC(2026, 11, 15, 10, 0));
  assert.equal(readReset("Dec 9, 12:30 AM UTC", now), Date.UTC(2026, 11, 9, 0, 30)); // minuit et demie
  assert.equal(readReset("Dec 9, 12:05 PM GMT", now), Date.UTC(2026, 11, 9, 12, 5)); // midi
  assert.equal(readReset("Dec 10, 1:00 AM GMT-5:30", now), Date.UTC(2026, 11, 10, 6, 30));
  // Fin décembre, « Jan 2 » est l'an prochain ; début janvier, « Dec 30 » l'an passé.
  assert.equal(readReset("Jan 2, 9:00 AM GMT", Date.UTC(2026, 11, 30)), Date.UTC(2027, 0, 2, 9, 0));
  assert.equal(readReset("Dec 30, 9:00 AM GMT", Date.UTC(2027, 0, 2)), Date.UTC(2026, 11, 30, 9, 0));
  // Sans fuseau lisible : l'heure de la machine du service.
  assert.equal(readReset("Dec 9, 9:00 PM PST", now), new Date(2026, 11, 9, 21, 0).getTime());
  // Le texte de Claude Code lui-même : « 2:19pm », et le fuseau par son nom.
  assert.equal(readReset("Dec 11, 2:19pm (Europe/Paris)", now), Date.UTC(2026, 11, 11, 13, 19));
  assert.equal(readReset("Jul 1, 9:00am (Europe/Paris)", Date.UTC(2026, 5, 20)), Date.UTC(2026, 6, 1, 7, 0)); // heure d'été
  assert.equal(readReset("Dec 11, 12:00am (America/New_York)", now), Date.UTC(2026, 11, 11, 5, 0));
  assert.equal(readReset("Dec 11, 2:19pm (Nulle/Part)", now), new Date(2026, 11, 11, 14, 19).getTime());
  assert.equal(readReset("bientôt", now), null);
  assert.equal(readReset("Foo 9, 9:00 PM GMT", now), null);
});

test("les limites relues dans le texte même du connecteur, chacune avec sa remise à zéro", () => {
  const now = Date.now();
  const at = (h: number) => new Date(Math.round((now + h * 3600000) / 60000) * 60000).toISOString();
  const texte = formatUsageResponse({
    session: { total_cost_usd: 0, total_api_duration_ms: 0, total_duration_ms: 0, total_lines_added: 0, total_lines_removed: 0, model_usage: {} },
    subscription_type: "max_20x",
    rate_limits_available: true,
    rate_limits: { five_hour: { utilization: 11, resets_at: at(3) }, seven_day: { utilization: 25.5, resets_at: at(90) }, model_scoped: [{ display_name: "Opus_4", utilization: 7, resets_at: null }] },
    behaviors: null,
  });
  const u = parseUsage(texte, now);
  assert.equal(u.plan, "max_20x"); // les caractères échappés par le connecteur sont rendus
  assert.deepEqual(u.limits.map((l) => [l.name, l.window, l.used]), [["Session en cours", "session", 11], ["Tous les modèles", "week", 25.5], ["Opus_4", "week", 7]]);
  assert.equal(u.limits[0]!.resetsAt, Date.parse(at(3)));
  assert.equal(u.limits[1]!.resetsAt, Date.parse(at(90)));
  assert.equal(u.limits[2]!.resetsAt, null);
  // Sans forfait ni limites : rien à montrer.
  assert.deepEqual(parseUsage("## Usage\n\n### This session\n", now), { plan: null, limits: [] });
  assert.deepEqual(parseUsage("**Other** — **3%**").limits, [{ name: "Other", window: "other", used: 3, resetsAt: null }]);
});

// Quand le connecteur n'obtient pas le relevé structuré, il passe le texte de Claude Code tel quel
// (relevé le 11/12/2026, service lancé par son raccourci, connecteur 0.115.0).
const BRUT = `You are currently using your subscription to power your Claude Code usage

Current session: 27% used · resets Dec 11, 2:19pm (Europe/Paris)
Current week (all models): 75% used · resets Dec 13, 5:59am (Europe/Paris)
Current week (Fable): 48.5% used · resets Dec 13, 5:59am (Europe/Paris)

What's contributing to your usage?
Approximate · sessions on this machine only · shares overlap

Last 24h · 2540 requests · 10 sessions
  97%  Review sessions active over many hours · whole sessions with requests in 8 or more separate hours
`;

test("le texte brut de Claude Code : les mêmes limites, sans les conseils", () => {
  const now = Date.UTC(2026, 11, 11, 10, 0);
  const u = parseUsage(BRUT, now);
  assert.equal(u.plan, null);
  assert.deepEqual(
    u.limits.map((l) => [l.name, l.window, l.used, l.resetsAt]),
    [
      ["Session en cours", "session", 27, Date.UTC(2026, 11, 11, 13, 19)],
      ["Tous les modèles", "week", 75, Date.UTC(2026, 11, 13, 4, 59)],
      ["Fable", "week", 48.5, Date.UTC(2026, 11, 13, 4, 59)],
    ],
  );
  assert.deepEqual(parseUsage("Current week (Sonnet only): 3% used", now).limits, [{ name: "Sonnet only", window: "week", used: 3, resetsAt: null }]);
});

// Relevé le 22/12/2026 : Claude Code glisse l'avancée de la fenêtre entre la part utilisée et la remise à zéro
// (« 4h 43m of 5h », « day 3 of 7 »). Ces lignes se perdaient : il ne restait que celle de Fable.
test("le texte brut avec l'avancée de la fenêtre : aucune limite perdue", () => {
  const now = Date.UTC(2026, 11, 22, 15, 0);
  const texte = `Current session: 93% used · 4h 43m of 5h · resets Dec 22, 4:30pm (Europe/Paris)
Current week (all models): 13% used · day 3 of 7 · resets Dec 27, 6am (Europe/Paris)
Current week (Fable): 0% used · resets Dec 27, 6am (Europe/Paris)
`;
  assert.deepEqual(
    parseUsage(texte, now).limits.map((l) => [l.name, l.window, l.used, l.resetsAt]),
    [
      ["Session en cours", "session", 93, Date.UTC(2026, 11, 22, 15, 30)],
      ["Tous les modèles", "week", 13, Date.UTC(2026, 11, 27, 5, 0)],
      ["Fable", "week", 0, Date.UTC(2026, 11, 27, 5, 0)],
    ],
  );
  // Une avancée sans remise à zéro : la part reste lue.
  assert.deepEqual(parseUsage("Current week (all models): 13% used · day 3 of 7", now).limits, [{ name: "Tous les modèles", window: "week", used: 13, resetsAt: null }]);
});

// Depuis Claude Code 2.1.355 (relevé le 23/12/2026), chaque ligne dit aussi où en est la fenêtre, et la date s'écrit « at ».
test("le texte brut de Claude Code 2.1.355 : l'avancée de la fenêtre et « at » ne cachent plus les limites", () => {
  const now = Date.UTC(2026, 11, 23, 16, 40);
  const u = parseUsage(
    `You are currently using your subscription to power your Claude Code usage

Current session: 14% used · 16m of 5h · resets Dec 23 at 10:20pm (Europe/Paris)
Current week (all models): 2% used · day 2 of 7 · resets Dec 29 at 11am (Europe/Paris)
Current week (Fable): 0% used · resets Dec 27 at 6am (Europe/Paris)
Last 24h · 3974 requests · 42 sessions
`,
    now,
  );
  assert.deepEqual(
    u.limits.map((l) => [l.name, l.window, l.used, l.resetsAt]),
    [
      ["Session en cours", "session", 14, Date.UTC(2026, 11, 23, 21, 20)],
      ["Tous les modèles", "week", 2, Date.UTC(2026, 11, 29, 10, 0)],
      ["Fable", "week", 0, Date.UTC(2026, 11, 27, 5, 0)],
    ],
  );
  assert.deepEqual(parseUsage("Current session: 3% used · 16m of 5h", now).limits, [{ name: "Session en cours", window: "session", used: 3, resetsAt: null }]);
});

test("le relevé par le connecteur : gardé un moment, refait à la demande, la même session reprise", async () => {
  let t = Date.now();
  const p = new UsageProbe({ command: faux({ FAKE_LOAD_ANY: "1" }), dir: join(dir, "a"), now: () => t, ttlMs: 60_000 });
  const [u, v] = await Promise.all([p.read(), p.read()]); // deux demandes à la fois : un seul relevé
  assert.equal(u, v);
  assert.equal(u.available, true);
  assert.equal(u.plan, "max");
  assert.deepEqual(u.limits.map((l) => [l.name, l.used]), [["Session en cours", 11], ["Tous les modèles", 25], ["Fable", 8]]);
  assert.ok(Math.abs(u.limits[0]!.resetsAt! - (Date.now() + 4.5 * 3600000)) < 120_000);
  const sid = JSON.parse(readFileSync(join(dir, "a", "session.json"), "utf8")).sessionId;
  t += 30_000;
  assert.equal(await p.read(), u); // encore frais
  const w = await p.read(true);
  assert.notEqual(w, u);
  assert.equal(w.available, true);
  assert.equal(JSON.parse(readFileSync(join(dir, "a", "session.json"), "utf8")).sessionId, sid); // reprise, pas une neuve
  assert.deepEqual(w.limits.map((l) => l.used), [11, 25, 8]); // ce que la reprise redit ne se mêle pas au relevé
  // Une session oubliée de l'agent : on en ouvre une neuve, et on la retient.
  const q = new UsageProbe({ command: faux(), dir: join(dir, "a") });
  assert.equal((await q.read()).available, true);
  assert.notEqual(JSON.parse(readFileSync(join(dir, "a", "session.json"), "utf8")).sessionId, sid);
  t += 61_000;
  assert.notEqual(await p.read(), w); // périmé : refait
});

test("sans compte, sans agent, ou un agent qui ne répond pas : la raison, en clair", async () => {
  const sans = await new UsageProbe({ command: faux({ FAKE_USAGE: "absent" }), dir: join(dir, "b") }).read();
  assert.equal(sans.available, false);
  assert.match(sans.reason!, /connecté à aucun compte.*Réglages, Comptes/);
  const absent = await new UsageProbe({ command: () => ({ ok: false, reason: "claude introuvable" }), dir: join(dir, "c") }).read();
  assert.deepEqual([absent.available, absent.reason], [false, "claude introuvable"]);
  assert.equal(existsSync(join(dir, "c")), false); // rien d'écrit pour rien
  const casse = await new UsageProbe({ command: () => ({ ok: true, cmd: { command: process.execPath, args: ["-e", "process.exit(3)"] } }), dir: join(dir, "d") }).read();
  assert.equal(casse.available, false);
  assert.match(casse.reason!, /^Le relevé n'a pas abouti/);
});

test("par le service : avec le jeton seulement", async () => {
  const store = new Store(":memory:");
  const mgr = new SessionManager(store, { roots: [dir] });
  const token = "jeton-d-essai-0123456789abcdef";
  const app = await buildServer({ config: { dataDir: dir, host: "127.0.0.1", port: 0, token, roots: [dir], webDir: null }, manager: mgr, usage: new UsageProbe({ command: faux(), dir: join(dir, "e") }), providers: () => [] });
  await app.listen({ host: "127.0.0.1", port: 0 });
  const base = `http://127.0.0.1:${(app.server.address() as { port: number }).port}`;
  try {
    assert.equal((await fetch(base + "/api/usage")).status, 401);
    const u = (await (await fetch(base + "/api/usage?fresh=1", { headers: { authorization: "Bearer " + token } })).json()) as { available: boolean; limits: { name: string }[] };
    assert.equal(u.available, true);
    assert.equal(u.limits[1]?.name, "Tous les modèles");
  } finally {
    await app.close();
    store.close();
  }
});

test("consommation Antigravity : JSON (usedPercent, utilization, remainingFraction), texte, et déconnecté", async () => {
  const now = Date.UTC(2026, 11, 18, 9, 0);
  const j = parseAntigravityUsage(
    JSON.stringify({
      plan: "Google AI Pro",
      limits: [
        { name: "5-hour window", usedPercent: 35, resetsAt: "2026-12-18T14:00:00Z" },
        { name: "Weekly", utilization: 0.62, resetAt: "2026-12-22T00:00:00Z" },
        { name: "Neon", remainingFraction: 0.25 },
      ],
    }),
    now,
  );
  assert.equal(j.signedOut, false);
  assert.equal(j.plan, "Google AI Pro");
  assert.deepEqual(
    j.limits.map((l) => [l.name, l.window, l.used]),
    [
      ["5-hour window", "session", 35],
      ["Weekly", "week", 62],
      ["Neon", "other", 75],
    ],
  );
  assert.equal(j.limits[0]!.resetsAt, Date.UTC(2026, 11, 18, 14, 0));

  const txt = parseAntigravityUsage("Session: 18% used\nWeekly: 44% used", now);
  assert.deepEqual(txt.limits.map((l) => [l.name, l.window, l.used]), [["Session", "session", 18], ["Weekly", "week", 44]]);

  const out = parseAntigravityUsage("Error: Please sign in to view account usage.", now);
  assert.equal(out.signedOut, true);

  // Format réel de `agy 1.5.27 usage --json` : `command.data.groups[].buckets[]`.
  const agyReal = parseAntigravityUsage(
    JSON.stringify({
      status: "SUCCESS",
      command: {
        name: "usage",
        data: {
          groups: [
            {
              name: "Gemini Models",
              description: "Models within this group: Gemini 4 Neon, Gemini 4 Carbon",
              buckets: [
                { id: "gemini-weekly", name: "Weekly Limit Remaining", window: "weekly", remaining_fraction: 0.73, reset_time: "2026-12-24T14:08:10Z" },
                { id: "gemini-5h", name: "Five Hour Limit Remaining", window: "5h", remaining_fraction: 0.5581, reset_time: "2026-12-18T12:55:05Z" },
              ],
            },
            {
              name: "Claude and GPT models",
              buckets: [
                { id: "3p-weekly", name: "Weekly Limit Remaining", window: "weekly", remaining_fraction: 1 },
                { id: "3p-5h", name: "Five Hour Limit Remaining", window: "5h", remaining_fraction: 0 },
              ],
            },
          ],
        },
      },
    }),
    now,
  );
  assert.equal(agyReal.signedOut, false);
  assert.deepEqual(
    agyReal.limits.map((l) => [l.name, l.window, l.used, l.resetsAt]),
    [
      ["Gemini · Semaine", "week", 27, Date.UTC(2026, 11, 24, 14, 8, 10)],
      ["Gemini · Session 5 h", "session", 44.2, Date.UTC(2026, 11, 18, 12, 55, 5)],
    ],
  );

  // Sonde Antigravity + service multi-fournisseurs.
  const agyProbe = new AntigravityUsageProbe({
    command: () => ({
      ok: true,
      cmd: { command: process.execPath, args: ["-e", 'console.log(JSON.stringify({plan:"Pro",limits:[{name:"Weekly",usedPercent:42}]}))'] },
    }),
  });
  const agy = await agyProbe.read();
  assert.equal(agy.available, true);
  assert.equal(agy.plan, "Pro");
  assert.equal(agy.limits[0]!.used, 42);

  const store = new Store(":memory:");
  const mgr = new SessionManager(store, { roots: [dir] });
  const token = "jeton-d-essai-0123456789abcdef";
  const app = await buildServer({
    config: { dataDir: dir, host: "127.0.0.1", port: 0, token, roots: [dir], webDir: null },
    manager: mgr,
    usage: new UsageProbe({ command: faux(), dir: join(dir, "multi") }),
    antigravityUsage: agyProbe,
    providers: () => [],
  });
  await app.listen({ host: "127.0.0.1", port: 0 });
  const base = `http://127.0.0.1:${(app.server.address() as { port: number }).port}`;
  try {
    const u = (await (await fetch(base + "/api/usage?fresh=1", { headers: { authorization: "Bearer " + token } })).json()) as any;
    assert.equal(u.available, true);
    assert.equal(u.providers.claude.available, true);
    assert.equal(u.providers.antigravity.available, true);
    assert.equal(u.providers.antigravity.plan, "Pro");
  } finally {
    await app.close();
    store.close();
  }
});

test("une heure ronde sans minutes, comme Claude Code l'écrit pour la semaine (« Dec 27, 6am »)", () => {
  const now = Date.UTC(2026, 11, 20, 20, 0);
  assert.equal(readReset("Dec 27, 6am (Europe/Paris)", now), Date.UTC(2026, 11, 27, 5, 0));
  assert.equal(readReset("Dec 21, 12am (Europe/Paris)", now), Date.UTC(2026, 11, 20, 23, 0));
  assert.equal(readReset("Dec 27, 6 PM GMT+1", now), Date.UTC(2026, 11, 27, 17, 0));
  const u = parseUsage("Current week (all models): 11% used · resets Dec 27, 6am (Europe/Paris)", now);
  assert.equal(u.limits[0]!.resetsAt, Date.UTC(2026, 11, 27, 5, 0));
});
