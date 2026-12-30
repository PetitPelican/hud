// Découverte lecture seule des connecteurs MCP, plug-ins (Claude + Antigravity) et sous-dossiers (`/api/extras`, `/api/dirs`).
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { readExtras, togglePlugin } from "../src/extras.ts";
import { listDirs } from "../src/filelist.ts";
import { buildServer } from "../src/server.ts";
import { SessionManager } from "../src/sessions.ts";
import { Store } from "../src/store.ts";

const root = mkdtempSync(join(tmpdir(), "cockpit-extras-"));
after(() => rmSync(root, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }));

test("readExtras relit connecteurs MCP et plug-ins Claude + Antigravity sans jamais fuiter de secret", () => {
  const home = join(root, "home");
  const proj = join(root, "proj");
  mkdirSync(join(home, ".claude", "plugins"), { recursive: true });
  mkdirSync(join(home, ".gemini", "antigravity"), { recursive: true });
  mkdirSync(join(home, ".gemini", "config", "plugins", "harnais"), { recursive: true });
  mkdirSync(proj, { recursive: true });

  const SECRET = "sk-super-secret-token-xyz-999";
  writeFileSync(
    join(home, ".claude.json"),
    JSON.stringify({
      mcpServers: {
        "aws-lecture": { command: "node", args: ["a.js"], env: { API_KEY: SECRET } },
        "remote-docs": { url: `https://example.invalid/?key=${SECRET}` },
      },
    }),
  );
  writeFileSync(
    join(home, ".gemini", "antigravity", "mcp_config.json"),
    JSON.stringify({
      mcpServers: {
        "agy-db": { command: "python", env: { PASSWORD: SECRET } },
      },
    }),
  );
  writeFileSync(
    join(proj, ".mcp.json"),
    JSON.stringify({
      mcpServers: {
        "projet-local": { command: "node" },
      },
    }),
  );
  writeFileSync(
    join(home, ".claude", "settings.json"),
    JSON.stringify({ enabledPlugins: { "harnais@atelier": true, "vieux@atelier": false } }),
  );
  writeFileSync(
    join(home, ".claude", "plugins", "installed_plugins.json"),
    JSON.stringify({
      version: 2,
      plugins: {
        "harnais@atelier": [{ version: "0.20.13" }],
        "vieux@atelier": [{ version: "0.1.0" }],
      },
    }),
  );
  writeFileSync(
    join(home, ".gemini", "config", "plugins", "harnais", "plugin.json"),
    JSON.stringify({ name: "harnais", version: "0.20.13", description: "Harnais de l'atelier" }),
  );

  const res = readExtras({ homeDir: home, cwd: proj });
  // Zéro secret dans toute la réponse sérialisée !
  assert.equal(JSON.stringify(res).includes(SECRET), false);

  assert.deepEqual(
    res.connectors.map((c) => [c.name, c.provider, c.scope, c.transport]),
    [
      ["agy-db", "antigravity", "user", "stdio"],
      ["aws-lecture", "claude", "user", "stdio"],
      ["projet-local", "shared", "project", "stdio"],
      ["remote-docs", "claude", "user", "http"],
    ],
  );

  assert.deepEqual(
    res.plugins.map((p) => [p.name, p.provider, p.version, p.enabled]),
    [
      ["harnais", "claude", "0.20.13", true],
      ["harnais", "antigravity", "0.20.13", true],
      ["vieux", "claude", "0.1.0", false],
    ],
  );
});

test("listDirs filtre dossiers cachés/node_modules, trie par pertinence, et /api/dirs + /api/extras répondent", async () => {
  const proj = join(root, "ws");
  mkdirSync(join(proj, "src", "components"), { recursive: true });
  mkdirSync(join(proj, "docs"), { recursive: true });
  mkdirSync(join(proj, "node_modules", "pkg"), { recursive: true });
  mkdirSync(join(proj, ".git"), { recursive: true });

  const all = listDirs(proj, "");
  assert.deepEqual(all, ["src", "docs", "src/components"]);
  assert.deepEqual(listDirs(proj, "comp"), ["src/components"]);

  const store = new Store(":memory:");
  const mgr = new SessionManager(store, { roots: [proj] });
  const token = "jeton-extras-0123456789abcdef";
  const app = await buildServer({
    config: { dataDir: root, host: "127.0.0.1", port: 0, token, roots: [proj], webDir: null },
    manager: mgr,
    providers: () => [],
  });
  await app.listen({ host: "127.0.0.1", port: 0 });
  const base = `http://127.0.0.1:${(app.server.address() as { port: number }).port}`;
  const auth = { authorization: "Bearer " + token };
  try {
    const d = (await (await fetch(`${base}/api/dirs?cwd=${encodeURIComponent(proj)}&q=src`, { headers: auth })).json()) as { dirs: string[] };
    assert.deepEqual(d.dirs, ["src", "src/components"]);
    const ex = (await (await fetch(`${base}/api/extras?cwd=${encodeURIComponent(proj)}`, { headers: auth })).json()) as { connectors: unknown[]; plugins: unknown[] };
    assert.ok(Array.isArray(ex.connectors));
    assert.ok(Array.isArray(ex.plugins));
  } finally {
    await app.close();
    store.close();
  }
});

test("togglePlugin bascule enabledPlugins Claude en préservant le reste et rejette les identifiants invalides", async () => {
  const home = join(root, "home-toggle");
  mkdirSync(join(home, ".claude"), { recursive: true });
  writeFileSync(
    join(home, ".claude", "settings.json"),
    JSON.stringify({ enabledPlugins: { "harnais@atelier": true }, permissions: { allow: ["Read"], deny: ["Bash(rm *)"] } }),
  );
  await togglePlugin({ provider: "claude", id: "harnais@atelier", enabled: false, homeDir: home });
  const r = readExtras({ homeDir: home });
  assert.equal(r.plugins.find((p) => p.id === "harnais@atelier")?.enabled, false);
  assert.equal(r.permissions?.allowCount, 1);
  assert.equal(r.permissions?.denyCount, 1);
  await assert.rejects(() => togglePlugin({ provider: "claude", id: "bad;id", enabled: true, homeDir: home }), /invalide/);
});

test("togglePlugin refuse OpenCode, sans retomber sur la commande d'Antigravity", async () => {
  let appels = 0;
  const agyCommand = () => {
    appels += 1;
    return { ok: false as const, reason: "Antigravity appelé" };
  };
  await assert.rejects(() => togglePlugin({ provider: "opencode", id: "x", enabled: true, homeDir: join(root, "home-oc"), agyCommand }), /OpenCode/);
  assert.equal(appels, 0);
});
