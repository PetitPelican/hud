// Contrôle à distance unifié : HUD réseau/Tailscale, daemon Antigravity Remote Control et réglage Claude.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { collectHudUrls, parseAgyRemoteStatus, parseAgyServerStatus, parseTunnelHostname, readClaudeRemoteAuto, RemoteController, setClaudeRemoteAuto } from "../src/remote.ts";
import { buildServer } from "../src/server.ts";
import { SessionManager } from "../src/sessions.ts";
import { Store } from "../src/store.ts";

const root = mkdtempSync(join(tmpdir(), "cockpit-remote-"));
after(() => rmSync(root, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }));

test("parseAgyRemoteStatus et parseAgyServerStatus lisent exactement la sortie réelle d'agy", () => {
  const off = parseAgyRemoteStatus("Daemon status: not registered\nInstance name: not assigned yet; the daemon generates one on its first start.");
  assert.equal(off.running, false);
  assert.equal(off.instanceName, null);
  assert.equal(off.statusText, "not registered");

  const on = parseAgyRemoteStatus("Daemon status: running\nInstance name: Poste-Alice");
  assert.equal(on.running, true);
  assert.equal(on.instanceName, "Poste-Alice");
  assert.equal(parseAgyRemoteStatus("Daemon status: not running").running, false);

  assert.equal(parseAgyServerStatus("Status: inactive"), false);
  assert.equal(parseAgyServerStatus("Status: active"), true);
  assert.equal(parseAgyServerStatus(""), null);
});

test("collectHudUrls distingue local seul vs exposé LAN/Tailscale sans jamais exposer de jeton", () => {
  const ifaces = {
    Ethernet: [{ address: "192.168.1.42", family: "IPv4", internal: false } as any],
    Loopback: [{ address: "127.0.0.1", family: "IPv4", internal: true } as any],
  };
  const local = collectHudUrls("127.0.0.1", 4400, ifaces);
  assert.equal(local.exposed, false);
  assert.deepEqual(local.urls.map((u) => [u.kind, u.url]), [["local", "http://127.0.0.1:4400"]]);

  const wide = collectHudUrls("0.0.0.0", 4400, ifaces, { ip: "100.64.0.9", dnsName: "poste-essai.tail.ts.net." });
  assert.equal(wide.exposed, true);
  assert.deepEqual(
    wide.urls.map((u) => [u.kind, u.url]),
    [
      ["local", "http://127.0.0.1:4400"],
      ["tailscale", "http://poste-essai.tail.ts.net:4400"],
      ["tailscale", "http://100.64.0.9:4400"],
      ["lan", "http://192.168.1.42:4400"],
    ],
  );
});

test("un tunnel sortant en place donne l'adresse https publique de HUD, avant les adresses du réseau", () => {
  const avec = collectHudUrls("127.0.0.1", 4400, {}, { ip: null, dnsName: null }, "hud.exemple.dev");
  assert.equal(avec.exposed, false, "avec un tunnel, HUD reste en écoute locale : rien n'est exposé sur le réseau");
  assert.deepEqual(
    avec.urls.map((u) => [u.kind, u.url]),
    [
      ["local", "http://127.0.0.1:4400"],
      ["tunnel", "https://hud.exemple.dev"],
    ],
  );
});

test("la configuration du tunnel : on retient le nom public qui mène au port de HUD, et lui seul", () => {
  const yaml = [
    "tunnel: 00000000-0000-0000-0000-000000000000",
    "credentials-file: /Users/x/.cloudflared/00000000.json",
    "ingress:",
    "  - hostname: autre.exemple.dev",
    "    service: http://localhost:8080",
    "  - hostname: \"hud.exemple.dev\"",
    "    service: http://127.0.0.1:4400",
    "  - service: http_status:404",
  ].join("\n");
  assert.equal(parseTunnelHostname(yaml, 4400), "hud.exemple.dev");
  assert.equal(parseTunnelHostname(yaml, 8080), "autre.exemple.dev");
  assert.equal(parseTunnelHostname(yaml, 9999), null);
  assert.equal(parseTunnelHostname("", 4400), null);
});

test("readClaudeRemoteAuto / setClaudeRemoteAuto préservent toutes les autres clés de settings.json", () => {
  const home = join(root, "h1");
  mkdirSync(join(home, ".claude"), { recursive: true });
  writeFileSync(join(home, ".claude", "settings.json"), JSON.stringify({ enabledPlugins: { "harnais@atelier": true }, autoMode: true }));
  assert.equal(readClaudeRemoteAuto(home), false);
  setClaudeRemoteAuto(true, home);
  assert.equal(readClaudeRemoteAuto(home), true);
  const saved = JSON.parse(readFileSync(join(home, ".claude", "settings.json"), "utf8"));
  assert.equal(saved.remoteControlAtStartup, true);
  assert.equal(saved.enabledPlugins["harnais@atelier"], true);
  assert.equal(saved.autoMode, true);
  setClaudeRemoteAuto(false, home);
  assert.equal(readClaudeRemoteAuto(home), false);
});

test("API /api/remote : état, démarrage/arrêt Antigravity simulé, blocage nom invalide, bascule Claude", async () => {
  const home = join(root, "h2");
  mkdirSync(join(home, ".claude"), { recursive: true });
  writeFileSync(join(home, ".claude", "settings.json"), JSON.stringify({}));
  const fakeAgy = join(root, "fake-agy.mjs");
  const flagFile = join(root, "rc-running");
  writeFileSync(
    fakeAgy,
    `import { existsSync, writeFileSync, rmSync } from "node:fs";
const args = process.argv.slice(2);
const flag = ${JSON.stringify(flagFile)};
if (args[0] === "server" && args[1] === "status") { console.log("Status: active"); process.exit(0); }
if (args[0] === "remote-control" && args[1] === "status") {
  console.log(existsSync(flag) ? "Daemon status: running\\nInstance name: Poste-Test" : "Daemon status: not registered\\nInstance name: not assigned yet");
  process.exit(0);
}
if (args[0] === "remote-control" && args[1] === "start") { writeFileSync(flag, "1"); console.log("Started"); process.exit(0); }
if (args[0] === "remote-control" && args[1] === "stop") { rmSync(flag, { force: true }); console.log("Stopped"); process.exit(0); }
if (args[0] === "remote-control" && args[1] === "pair") { console.log("PAIR-1234"); process.exit(0); }
`,
  );

  const rc = new RemoteController({
    host: "127.0.0.1",
    port: 4400,
    homeDir: home,
    claudeCommand: () => ({ ok: true, cmd: { command: process.execPath, args: [] } }),
    agyCommand: () => ({ ok: true, cmd: { command: process.execPath, args: [fakeAgy, "acp"] } }),
    detectTailscale: async () => ({ installed: false, ip: null, dnsName: null }),
    detectTunnel: async () => ({ installed: true, running: true, hostname: "hud.exemple.dev" }),
  });

  const store = new Store(":memory:");
  const mgr = new SessionManager(store, { roots: [root] });
  const token = "jeton-remote-0123456789abcdef";
  const app = await buildServer({
    config: { dataDir: root, host: "127.0.0.1", port: 4400, token, roots: [root], webDir: null },
    manager: mgr,
    remote: rc,
    homeDir: home,
    providers: () => [],
  });
  await app.listen({ host: "127.0.0.1", port: 0 });
  const base = `http://127.0.0.1:${(app.server.address() as { port: number }).port}`;
  const auth = { authorization: "Bearer " + token, "content-type": "application/json" };
  try {
    const s0 = (await (await fetch(base + "/api/remote", { headers: auth })).json()) as any;
    assert.equal(s0.antigravity.available, true);
    assert.equal(s0.antigravity.running, false);
    assert.equal(s0.antigravity.serverActive, true);
    assert.equal(s0.claude.autoEnable, false);
    assert.deepEqual(s0.hud.tunnel, { installed: true, running: true, hostname: "hud.exemple.dev" });
    assert.ok(s0.hud.urls.some((u: any) => u.kind === "tunnel" && u.url === "https://hud.exemple.dev"));

    // Nom d'instance malveillant refusé.
    const bad = await fetch(base + "/api/remote/antigravity", { method: "POST", headers: auth, body: JSON.stringify({ action: "start", name: "x; rm -rf /" }) });
    assert.equal(bad.status, 400);

    // Démarrer + appairer + arrêter Antigravity.
    const started = (await (await fetch(base + "/api/remote/antigravity", { method: "POST", headers: auth, body: JSON.stringify({ action: "start", name: "Poste-Test" }) })).json()) as any;
    assert.equal(started.state.antigravity.running, true);
    assert.equal(started.state.antigravity.instanceName, "Poste-Test");

    const paired = (await (await fetch(base + "/api/remote/antigravity", { method: "POST", headers: auth, body: JSON.stringify({ action: "pair" }) })).json()) as any;
    assert.equal(paired.output, "PAIR-1234");

    const stopped = (await (await fetch(base + "/api/remote/antigravity", { method: "POST", headers: auth, body: JSON.stringify({ action: "stop" }) })).json()) as any;
    assert.equal(stopped.state.antigravity.running, false);

    // Bascule Claude remoteControlAtStartup.
    const cl = (await (await fetch(base + "/api/remote/claude", { method: "POST", headers: auth, body: JSON.stringify({ autoEnable: true }) })).json()) as any;
    assert.equal(cl.state.claude.autoEnable, true);
    assert.equal(readClaudeRemoteAuto(home), true);
  } finally {
    await app.close();
    store.close();
  }
});
