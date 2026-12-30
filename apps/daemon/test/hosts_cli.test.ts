import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { HostStore, hostWsUrl, normalizeHostUrl } from "../src/hosts.ts";
import { AccountProfileStore } from "../src/accountProfiles.ts";
import { mergeClaudeCliSessions, readClaudeCliSessions } from "../src/claudeapp.ts";
import { parseGitRemoteUrl } from "../src/git.ts";
import { AaKeyStore, BenchmarkStore, parseAaModels, splitEffort } from "../src/benchmarks.ts";

test("HostStore enregistre, liste sans exposer les jetons, valide les URLs et supprime proprement", () => {
  const dir = mkdtempSync(join(tmpdir(), "hud-hosts-"));
  try {
    const store = new HostStore(dir);
    assert.deepEqual(store.list(), []);

    assert.equal(normalizeHostUrl("http://192.168.1.20:4400/"), "http://192.168.1.20:4400");
    assert.throws(() => normalizeHostUrl("ftp://poste-essai:4400"));
    assert.throws(() => store.add({ name: "", url: "http://poste-essai:4400", token: "12345678" }));
    assert.throws(() => store.add({ name: "Poste distant", url: "http://poste-essai:4400", token: "court" }));

    const added = store.add({ name: "Poste distant", url: "https://poste-essai.tailnet.ts.net:4400/", token: "secret-token-123456" });
    assert.equal(added.name, "Poste distant");
    assert.equal(added.url, "https://poste-essai.tailnet.ts.net:4400");
    assert.equal("token" in added, false, "le jeton ne doit jamais figurer dans l'objet public");

    const list = store.list();
    assert.equal(list.length, 1);
    assert.equal("token" in list[0]!, false);

    const secret = store.get(added.id);
    assert.ok(secret);
    assert.equal(secret.token, "secret-token-123456");
    assert.equal(hostWsUrl(secret), "wss://poste-essai.tailnet.ts.net:4400/ws");

    assert.equal(store.remove(added.id), true);
    assert.deepEqual(store.list(), []);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("readClaudeCliSessions lit les sessions CLI/tmux (.jsonl) et mergeClaudeCliSessions dédoublonne sans doublon", () => {
  const root = mkdtempSync(join(tmpdir(), "hud-cli-import-"));
  const projects = join(root, "projects");
  const projDir = join(root, "MonProjetMac");
  try {
    mkdirSync(join(projects, "Users-alice-MonProjetMac"), { recursive: true });
    mkdirSync(projDir, { recursive: true });

    // Session CLI normale (tmux)
    writeFileSync(
      join(projects, "Users-alice-MonProjetMac", "11111111-1111-1111-1111-111111111111.jsonl"),
      [
        JSON.stringify({ type: "session-owner", sessionId: "11111111-1111-1111-1111-111111111111" }),
        JSON.stringify({ type: "user", cwd: projDir, message: { content: "Prépare la migration du serveur" } }),
        JSON.stringify({ type: "assistant", message: { model: "claude-opus-4-6", content: [{ type: "text", text: "OK" }] } }),
      ].join("\n") + "\n",
      "utf8",
    );

    // Session sidechain (sous-agent) -> doit être ignorée
    writeFileSync(
      join(projects, "Users-alice-MonProjetMac", "22222222-2222-2222-2222-222222222222.jsonl"),
      JSON.stringify({ type: "user", isSidechain: true, cwd: projDir, message: { content: "Sous-agent" } }) + "\n",
      "utf8",
    );

    const found = readClaudeCliSessions(projects);
    assert.equal(found.length, 1);
    assert.equal(found[0]!.cliSessionId, "11111111-1111-1111-1111-111111111111");
    assert.equal(found[0]!.cwd, projDir);
    assert.match(found[0]!.title, /migration du serveur/);
    assert.equal(found[0]!.model, "claude-opus-4-6");

    // Fusion avec un layout qui contient déjà cette session -> aucun doublon ajouté
    const dedup = mergeClaudeCliSessions({ groups: [], sessions: [found[0]!] }, found);
    assert.equal(dedup.addedCli, 0);
    assert.equal(dedup.layout.sessions.length, 1);

    // Fusion avec un layout vide (Poste distant sans Claude Desktop) -> session ajoutée
    const fresh = mergeClaudeCliSessions({ groups: [], sessions: [] }, found);
    assert.equal(fresh.addedCli, 1);
    assert.equal(fresh.layout.sessions.length, 1);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("AccountProfileStore isole les profils Claude (CLAUDE_CONFIG_DIR) et Antigravity (AGY_ACCOUNT), bascule et protège le principal", () => {
  const dir = mkdtempSync(join(tmpdir(), "hud-profiles-"));
  try {
    const store = new AccountProfileStore(dir);
    assert.equal(store.activeProfile("claude").id, "claude-default");
    assert.deepEqual(store.envFor("claude"), {});

    const c2 = store.add({ provider: "claude", label: "Claude Max #2" });
    assert.ok(c2.configDir, "un 2e compte Claude doit avoir son propre dossier CLAUDE_CONFIG_DIR");
    store.activate(c2.id);
    assert.equal(store.activeProfile("claude").id, c2.id);
    assert.deepEqual(store.envFor("claude"), { CLAUDE_CONFIG_DIR: c2.configDir });

    const a2 = store.add({ provider: "antigravity", label: "Google Pro", agyAccount: "pro@example.com" });
    store.activate(a2.id);
    assert.deepEqual(store.envFor("antigravity"), { AGY_ACCOUNT: "pro@example.com" });

    assert.throws(() => store.remove("claude-default"), /ne peut pas être supprimé/);
    assert.equal(store.remove(c2.id), true);
    assert.equal(store.activeProfile("claude").id, "claude-default");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("parseGitRemoteUrl détecte GitHub, GitLab, Gerrit et supprime les secrets intégrés aux URLs", () => {
  const gh = parseGitRemoteUrl("https://user:ghp_secret123@github.com/PetitPelican/hud.git");
  assert.equal(gh.forge, "github");
  assert.equal(gh.host, "github.com");
  assert.equal(gh.url, "https://github.com/PetitPelican/hud.git");
  assert.ok(!gh.url.includes("ghp_secret123"));

  const gl = parseGitRemoteUrl("git@gitlab.company.com:team/app.git");
  assert.equal(gl.forge, "gitlab");
  assert.equal(gl.host, "gitlab.company.com");

  const ge = parseGitRemoteUrl("ssh://alice@gerrit.internal:29418/project");
  assert.equal(ge.forge, "gerrit");
  assert.equal(ge.host, "gerrit.internal");
  assert.ok(!ge.url.includes("alice@"));
});

// Une liste au format de l'API gratuite d'Artificial Analysis (fictive : noms et chiffres d'essai).
const aaModel = (name: string, creator: "anthropic" | "google" | "openai", date: string, index: number | null) => ({
  id: name.toLowerCase().replace(/\W+/g, "-"),
  name,
  release_date: date,
  model_creator: { name: creator, slug: creator },
  evaluations: { artificial_analysis_intelligence_index: index },
  artificial_analysis_intelligence_index_cost: { cost_per_task: { total_cost: 1.5 } },
  pricing: { price_1m_input_tokens: 2, price_1m_output_tokens: 10 },
  performance_v3: { mean_output_tokens_per_second: 80, mean_time_to_first_token_seconds: 1.2 },
});
const AA_LIST = [
  aaModel("Modele C 5 (High)", "anthropic", "2026-11-20", 50),
  aaModel("Modele C 5 (Max, Default Fallback)", "anthropic", "2026-11-20", 55),
  aaModel("Modele G Nouveau (Low)", "google", "2026-12-18", 40),
  aaModel("Modele G Nouveau (XHigh)", "google", "2026-12-18", 52),
  aaModel("Modele G Ancien (High)", "google", "2025-10-01", 30),
  aaModel("Modele O (High)", "openai", "2026-12-01", 60),
  aaModel("Modele G Sans Score (High)", "google", "2026-12-18", null),
];

test("benchmark : l'effort se lit dans le nom, seuls les modeles Claude et Gemini recents et notes restent", () => {
  assert.deepEqual(splitEffort("Claude Opus 5.5 (High)"), { model: "Claude Opus 5.5", effort: "high" });
  assert.deepEqual(splitEffort("Claude Opus 5.5 (Max, Default Fallback)"), { model: "Claude Opus 5.5", effort: "max" });
  assert.deepEqual(splitEffort("Gemini Helium"), { model: "Gemini Helium", effort: null });
  const e = parseAaModels(AA_LIST);
  assert.deepEqual(e.map((x) => `${x.model}|${x.effort}`).sort(), ["Modele C 5|high", "Modele C 5|max", "Modele G Nouveau|low", "Modele G Nouveau|xhigh"]);
  assert.ok(e.every((x) => x.provider === "claude" || x.provider === "antigravity"));
  assert.equal(e.find((x) => x.effort === "xhigh")!.provider, "antigravity");
  assert.equal(e[0]!.costPerTaskUsd, 1.5);
  assert.equal(e[0]!.speedTps, 80);
});

test("benchmark : sans cle rien n'est invente, l'ancien cache ecrit a la main est ignore, la cle n'est jamais rendue", async () => {
  const dir = mkdtempSync(join(tmpdir(), "hud-bench-"));
  const before = process.env.AA_API_KEY;
  delete process.env.AA_API_KEY;
  try {
    writeFileSync(join(dir, "benchmarks-cache.json"), JSON.stringify({ schemaVersion: 3, updatedAt: 1, source: "local", entries: [{ id: "old" }] }), "utf8");
    const keys = new AaKeyStore(dir);
    let calls = 0;
    const fake = async (url: string, init: { headers: Record<string, string> }) => {
      calls++;
      assert.match(url, /\/language\/models\/free\?page=1$/);
      assert.equal(init.headers["x-api-key"], "valeur-d-essai");
      return { ok: true, status: 200, json: async () => ({ data: AA_LIST, intelligence_index_version: "5.1", pagination: { page_size: 200 } }) };
    };
    const store = new BenchmarkStore(dir, keys, fake);
    const empty = await store.read();
    assert.equal(empty.source, "none");
    assert.equal(empty.entries.length, 0);
    assert.equal(empty.keyConfigured, false);
    assert.equal(calls, 0);
    assert.throws(() => keys.set("deux mots"));
    keys.set("valeur-d-essai");
    const full = await store.read();
    assert.equal(calls, 1);
    assert.equal(full.source, "aa");
    assert.equal(full.indexVersion, "Artificial Analysis Intelligence Index v5.1");
    assert.equal(full.entries.length, 4);
    assert.ok(!JSON.stringify(full).includes("valeur-d-essai"));
    // Relu dans les 12 h : le cache, sans nouvel appel.
    assert.equal((await store.read()).entries.length, 4);
    assert.equal(calls, 1);
    // Clé refusée : on le dit, et le dernier relevé reste affiché.
    const refused = new BenchmarkStore(dir, keys, async () => ({ ok: false, status: 401, json: async () => ({}) }));
    const r = await refused.refresh();
    assert.match(r.note ?? "", /clé refusée/);
    assert.equal(r.entries.length, 4);
  } finally {
    if (before !== undefined) process.env.AA_API_KEY = before;
    rmSync(dir, { recursive: true, force: true });
  }
});
