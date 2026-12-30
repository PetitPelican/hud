// La consommation du forfait : relue dans la réponse de `/usage` du connecteur de Claude.
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
// La mise en forme même du connecteur : l'essai relit exactement ce qu'il écrit.
import { formatUsageResponse } from "../../../node_modules/@agentclientprotocol/claude-agent-acp/dist/usage-markdown.js";
import { buildServer } from "../src/server.ts";
import { SessionManager } from "../src/sessions.ts";
import { Store } from "../src/store.ts";
import { AntigravityUsageProbe, OpencodeUsageProbe, parseAntigravityUsage, parseOpencodeUsage, parseQuotaStatus, parseUsage, readReset, UsageProbe } from "../src/usage.ts";

const FAKE = join(import.meta.dirname, "fake-agent.mjs");
const dir = mkdtempSync(join(tmpdir(), "cockpit-usage-"));
after(() => rmSync(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }));
const faux = (env: Record<string, string> = {}) => () => ({ ok: true as const, cmd: { command: process.execPath, args: [FAKE], env: { ...process.env, ...env } } });

// La vraie réponse d'OpenCode (2.6.7, 28/12/2026), espace de travail et nombres changés.
const GO = JSON.stringify({
  location: { directory: "C:/x" },
  data: {
    workspace: { id: "wrk_secret", email: "a@b.fr" },
    go: { rolling: { percent: 97, limited: true, resetsAt: 1798490000000 }, weekly: { percent: 41, limited: false, resetsAt: 1798416000000 }, monthly: { percent: 12.5, limited: false, resetsAt: 1800000000000 } },
    budgets: [],
  },
});
const opencode = (sortie: string, code = 0) => () => ({
  ok: true as const,
  // Ne répond qu'à la commande attendue ; « acp » a disparu des arguments.
  cmd: { command: process.execPath, args: ["-e", `if(process.argv.slice(1).join(" ")!=="api --standalone experimental.usage.limits")process.exit(9);process.stdout.write(${JSON.stringify(sortie)});process.exitCode=${code}`, "--", "acp"], env: process.env },
});

test("OpenCode : les trois limites du forfait Go, et rien de l'espace de travail", async () => {
  const u = await new OpencodeUsageProbe({ command: opencode(GO) }).read();
  assert.deepEqual(u.limits, [
    { name: "Session 5 h", window: "session", used: 100, resetsAt: 1798490000000 },
    { name: "Semaine", window: "week", used: 41, resetsAt: 1798416000000 },
    { name: "Mois", window: "other", used: 12.5, resetsAt: 1800000000000 },
  ]);
  assert.equal(u.available, true);
  assert.doesNotMatch(JSON.stringify(u), /wrk_secret|a@b\.fr/);

  assert.match(parseOpencodeUsage('{"data":null}').reason!, /pas connecté/);
  assert.match(parseOpencodeUsage('{"data":{"go":null}}').reason!, /pas de forfait Go/);
  assert.match(parseOpencodeUsage("Error: a@b.fr").reason!, /illisible/);
  const panne = await new OpencodeUsageProbe({ command: opencode("wrk_secret", 1) }).read();
  assert.equal(panne.available, false);
  assert.doesNotMatch(panne.reason!, /wrk_secret/);
  const lente = new OpencodeUsageProbe({ timeoutMs: 300, command: () => ({ ok: true, cmd: { command: process.execPath, args: ["-e", "setTimeout(()=>{},60000)"] } }) });
  assert.match((await lente.read()).reason!, /à temps/);
});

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
    opencodeUsage: new OpencodeUsageProbe({ command: opencode(GO) }),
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
    assert.deepEqual(u.providers.opencode.limits.map((l: any) => l.used), [100, 41, 12.5]);
    const p = (await (await fetch(base + "/api/account-profiles/opencode-default/usage", { method: "POST", headers: { authorization: "Bearer " + token } })).json()) as any;
    assert.equal(p.usage.plan, "Go", "le bouton « Relever » d'un compte OpenCode le relève aussi");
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

const annonce = (used: number, resetsAt = Date.now() + 3_600_000) => ({ pools: [{ poolId: "plan", label: "Plan usage", state: "available", meters: [{ meterId: "five_hour", label: "5-hour limit", usedPercent: used, window: "PT5H", resetsAt: new Date(resetsAt).toISOString() }] }] });

test("la consommation annoncée par une session ouverte se lit comme celle de /usage", () => {
  // L'annonce réelle du connecteur 0.120.1, le 29/12/2026.
  const vraie = { pools: [
    { poolId: "plan", label: "Plan usage", url: "https://claude.ai/settings/usage", state: "available", meters: [{ meterId: "five_hour", label: "5-hour limit", usedPercent: 33.1, window: "PT5H", resetsAt: "2026-12-29T12:10:00.000Z" }, { meterId: "seven_day", label: "Weekly limit", usedPercent: 15.8, window: "P7D", resetsAt: "2027-01-03T05:00:00.000Z" }] },
    { poolId: "seven_day_fable", label: "Fable weekly", state: "available", meters: [{ meterId: "seven_day", label: "Weekly limit", usedPercent: 0, window: "P7D", resetsAt: "2027-01-03T05:00:00.000Z" }] },
    { poolId: "extra_usage", label: "Extra usage", state: "unavailable", meters: [] },
  ] };
  assert.deepEqual(parseQuotaStatus(vraie), [
    { name: "Session en cours", window: "session", used: 33.1, resetsAt: Date.UTC(2026, 11, 29, 12, 10) },
    { name: "Tous les modèles", window: "week", used: 15.8, resetsAt: Date.UTC(2027, 0, 3, 5) },
    { name: "Fable", window: "week", used: 0, resetsAt: Date.UTC(2027, 0, 3, 5) },
  ]);
  // Une fenêtre sans chiffre, ou une réponse d'une autre forme : rien d'inventé.
  assert.deepEqual(parseQuotaStatus({ pools: [{ poolId: "plan", meters: [{ meterId: "five_hour", status: "ok" }] }] }), []);
  for (const x of [null, undefined, {}, { pools: "non" }, { pools: [null, { poolId: 3 }] }]) assert.deepEqual(parseQuotaStatus(x), []);
});

test("un relevé raté garde le dernier bon, avec son heure, et dit pourquoi ; une remise à zéro passée l'efface", async () => {
  let t = Date.now();
  let marche = true;
  const p = new UsageProbe({ command: () => (marche ? faux()() : { ok: true, cmd: { command: process.execPath, args: ["-e", "process.exit(3)"] } }), dir: join(dir, "garde"), now: () => t });
  const bon = await p.read();
  assert.equal(bon.available, true);
  marche = false;
  t += 600_000;
  const rate = await p.read(true);
  assert.deepEqual([rate.available, rate.checkedAt, rate.limits.length], [true, bon.checkedAt, bon.limits.length]);
  assert.match(rate.reason!, /^Le relevé n'a pas abouti/);
  assert.equal(await p.read(), rate); // un raté ne se relance pas à chaque demande
  t += 5 * 3_600_000; // la session de cinq heures est repartie de zéro : son ancien chiffre ne vaut plus rien
  assert.deepEqual((await p.read(true)).limits.map((l) => l.name), ["Tous les modèles", "Fable"]);
});

test("un compte déconnecté n'est pas un raté : le dernier bon chiffre s'efface", async () => {
  let env = {};
  const p = new UsageProbe({ command: () => faux(env)(), dir: join(dir, "sorti") });
  assert.equal((await p.read()).available, true);
  env = { FAKE_USAGE: "absent" };
  const u = await p.read(true);
  assert.equal(u.available, false);
  assert.match(u.reason!, /connecté à aucun compte/);
});

test("une session ouverte répond à la place du relevé ; muette, le relevé complet prend la suite", async () => {
  let vivant: () => Promise<unknown> = async () => annonce(37);
  const p = new UsageProbe({ command: () => ({ ok: false, reason: "ne doit pas être lancé" }), dir: join(dir, "vivant"), vivant: () => vivant() });
  const u = await p.read(true);
  assert.deepEqual([u.available, u.limits[0]!.used], [true, 37]);
  // Ce qu'elle annonce ensuite est montré tout de suite ; une annonce partielle ne perd pas les autres fenêtres.
  assert.equal(p.note({ pools: [{ poolId: "seven_day_fable", label: "Fable weekly", meters: [{ meterId: "seven_day", usedPercent: 4 }] }] })!.limits.length, 2);
  assert.equal(p.note({ pools: [] }), null);
  assert.equal((await p.read()).limits.length, 2);
  vivant = async () => Promise.reject(new Error("arrêtée"));
  const q = new UsageProbe({ command: faux(), dir: join(dir, "vivant2"), vivant: () => vivant() });
  const complet = await q.read();
  assert.deepEqual([complet.plan, complet.limits[0]!.used], ["max", 11]);
  // Le forfait, que la session ouverte ne dit pas, reste celui du dernier relevé complet, même au prochain démarrage.
  vivant = async () => annonce(40);
  const apres = await new UsageProbe({ command: faux(), dir: join(dir, "vivant2"), vivant: () => vivant() }).read();
  assert.deepEqual([apres.plan, apres.limits[0]!.used], ["max", 40]);
});

test("par le service : l'annonce d'une session va aux écrans, et chaque service arrive sans attendre les autres", async () => {
  const store = new Store(":memory:");
  const mgr = new SessionManager(store, { roots: [dir], command: faux({ FAKE_QUOTA: "52" }) });
  const token = "jeton-d-essai-0123456789abcdef";
  const usage = new UsageProbe({ command: faux(), dir: join(dir, "ecrans"), vivant: () => mgr.quotaVivant("claude", "") });
  let finOc = () => {};
  const lente = { read: () => new Promise((r) => (finOc = () => r({ available: false, reason: "lente", plan: null, limits: [], checkedAt: 0 }))) } as unknown as OpencodeUsageProbe;
  const app = await buildServer({ config: { dataDir: dir, host: "127.0.0.1", port: 0, token, roots: [dir], webDir: null }, manager: mgr, usage, opencodeUsage: lente, providers: () => [] });
  await app.listen({ host: "127.0.0.1", port: 0 });
  const base = `127.0.0.1:${(app.server.address() as { port: number }).port}`;
  const headers = { authorization: "Bearer " + token };
  const ws = new WebSocket(`ws://${base}/ws`, { headers } as any);
  const recus: { provider: string; used: number | undefined }[] = [];
  ws.addEventListener("message", (e) => {
    const m = JSON.parse(String(e.data));
    if (m.type === "usage") recus.push({ provider: m.provider, used: m.usage.limits[0]?.used });
  });
  const jusqua = async (ok: () => boolean) => {
    for (let i = 0; i < 200 && !ok(); i++) await new Promise((r) => setTimeout(r, 25));
    assert.ok(ok(), JSON.stringify(recus));
  };
  try {
    await new Promise((r) => ws.addEventListener("open", r));
    assert.equal(await mgr.quotaVivant("claude", ""), null); // aucune session ouverte
    const s = await mgr.create({ provider: "claude", cwd: dir });
    await mgr.prompt(s.id, "quota 37");
    await jusqua(() => recus.some((r) => r.provider === "claude" && r.used === 37));
    const demande = fetch(`http://${base}/api/usage?fresh=1`, { headers });
    // La session ouverte répond (52) ; OpenCode n'a encore rien dit.
    await jusqua(() => recus.at(-1)?.used === 52);
    assert.equal(recus.some((r) => r.provider === "opencode"), false);
    finOc();
    const u = (await (await demande).json()) as any;
    assert.deepEqual([u.limits[0].used, u.providers.opencode.reason], [52, "lente"]);
  } finally {
    ws.close();
    finOc();
    for (const s of mgr.list()) {
      const conn = (mgr as any).live.get(s.id)?.conn;
      await mgr.remove(s.id);
      if (conn) await conn.done;
    }
    await app.close();
    store.close();
  }
});

test("deux comptes Claude : l'annonce d'un agent va au compte sur lequel il tourne, jamais à l'autre", async () => {
  const racine = join(dir, "deux-comptes");
  mkdirSync(racine, { recursive: true });
  const store = new Store(":memory:");
  const mgr = new SessionManager(store, { roots: [racine], command: faux({ FAKE_QUOTA: "52" }) });
  const token = "jeton-d-essai-0123456789abcdef";
  const app = await buildServer({ config: { dataDir: racine, host: "127.0.0.1", port: 0, token, roots: [racine], webDir: null }, manager: mgr, usage: new UsageProbe({ command: faux(), dir: join(racine, "usage"), vivant: () => mgr.quotaVivant("claude", "") }), providers: () => [] });
  await app.listen({ host: "127.0.0.1", port: 0 });
  const base = `127.0.0.1:${(app.server.address() as { port: number }).port}`;
  const appel = async (method: string, chemin: string, corps?: unknown) => {
    const r = await fetch(`http://${base}${chemin}`, { method, headers: { authorization: "Bearer " + token, ...(corps ? { "content-type": "application/json" } : {}) }, ...(corps ? { body: JSON.stringify(corps) } : {}) });
    assert.equal(r.status, 200, chemin);
    return (await r.json()) as any;
  };
  const ws = new WebSocket(`ws://${base}/ws`, { headers: { authorization: "Bearer " + token } } as any);
  const recus: string[] = [];
  ws.addEventListener("message", (e) => {
    const m = JSON.parse(String(e.data));
    if (m.type.startsWith("usage")) recus.push(`${m.type} ${m.usage.accountId} ${m.usage.limits[0]?.used}`);
  });
  const attendre = async (ligne: string) => {
    for (let i = 0; i < 200 && !recus.includes(ligne); i++) await new Promise((r) => setTimeout(r, 25));
    assert.ok(recus.includes(ligne), `${ligne} absent de ${JSON.stringify(recus)}`);
  };
  const jauges = async () => {
    const { usages } = await appel("GET", "/api/account-profiles");
    return Object.fromEntries(Object.entries<any>(usages).map(([id, u]) => [id, u.limits[0]?.used]));
  };
  try {
    await new Promise((r) => ws.addEventListener("open", r));
    const second = (await appel("POST", "/api/account-profiles", { provider: "claude", label: "Second" })).profile.id as string;
    const a = await mgr.create({ provider: "claude", cwd: racine });
    const b = await mgr.create({ provider: "claude", cwd: racine });
    await appel("POST", `/api/sessions/${b.id}/compte`, { compte: second });
    await mgr.prompt(a.id, "quota 12");
    await attendre("usage claude-default 12");
    await mgr.prompt(b.id, "quota 80");
    await attendre(`usage_compte ${second} 80`); // à part : la jauge du compte actif ne bouge pas
    assert.deepEqual(await jauges(), { "claude-default": 12, [second]: 80 });
    // Le second devient l'actif : c'est lui que les jauges montrent, et l'agent resté sur le premier ne les touche plus.
    await appel("POST", `/api/account-profiles/${second}/activate`, { agents: "nouveaux" });
    await mgr.prompt(b.id, "quota 81");
    await attendre(`usage ${second} 81`);
    recus.length = 0;
    await mgr.prompt(a.id, "quota 13");
    await attendre("usage_compte claude-default 13");
    assert.deepEqual(recus.filter((r) => r.startsWith("usage ")), []);
    assert.deepEqual(await jauges(), { "claude-default": 13, [second]: 81 });
    // Seul l'agent de ce compte peut parler pour lui.
    await mgr.remove(b.id);
    assert.equal(await mgr.quotaVivant("claude", join(racine, "account-profiles", "claude", second)), null);
    assert.notEqual(await mgr.quotaVivant("claude", ""), null);
  } finally {
    ws.close();
    for (const s of mgr.list()) {
      const conn = (mgr as any).live.get(s.id)?.conn;
      await mgr.remove(s.id);
      if (conn) await conn.done;
    }
    await app.close();
    store.close();
  }
});
