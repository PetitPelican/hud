// OpenCode Go, troisième service de HUD (l'humain, 28/12, aux boutons : « 1. Oui, complète »). `opencode acp`
// parle le même protocole que les deux autres : le fournisseur passe par le chemin commun.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { after, test } from "node:test";
import { opencodeExe, providerCommand } from "../src/config.ts";
import { providers } from "../src/server.ts";
import { SessionManager } from "../src/sessions.ts";
import { Store } from "../src/store.ts";
import { ProviderId, type NormalizedEvent } from "../../../packages/protocol/src/index.ts";

const FAKE = join(import.meta.dirname, "fake-agent.mjs");
const dir = mkdtempSync(join(tmpdir(), "cockpit-opencode-"));
const exe = process.platform === "win32" ? "opencode.exe" : "opencode";
const store = new Store(":memory:");
const mgr = new SessionManager(store, { roots: [dir], command: () => ({ ok: true, cmd: { command: process.execPath, args: [FAKE], env: { ...process.env, FAKE_CONFIG: "1" } } }) });
const events: NormalizedEvent[] = [];
mgr.on("event", (e: NormalizedEvent) => events.push(e));

after(async () => {
  for (const s of mgr.list()) {
    const conn = (mgr as any).live.get(s.id)?.conn;
    await mgr.remove(s.id);
    if (conn) await conn.done;
  }
  store.close();
  rmSync(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
});

test("OpenCode est un service de HUD, à côté de Claude et d'Antigravity", () => {
  assert.deepEqual(ProviderId.options, ["claude", "antigravity", "opencode"]);
  const oc = providers().find((p) => p.id === "opencode");
  assert.equal(oc?.name, "OpenCode");
  if (oc && !oc.available) assert.match(oc.reason ?? "", /opencode/); // absent du poste : dit pourquoi
});

test("le programme d'OpenCode se trouve sur le PATH ou par COCKPIT_OPENCODE ; un .cmd seul ne suffit pas", () => {
  const bin = join(dir, "bin");
  const npm = join(dir, "npm");
  mkdirSync(bin, { recursive: true });
  mkdirSync(npm, { recursive: true });
  writeFileSync(join(bin, exe), "");
  writeFileSync(join(npm, "opencode.cmd"), ""); // le lanceur de npm : il lui faut un interpréteur de commandes
  assert.equal(opencodeExe({ PATH: [npm, bin].join(delimiter) }), join(bin, exe));
  assert.equal(opencodeExe({ PATH: npm }, (p) => p === join(npm, "opencode.cmd")), null);
  assert.equal(opencodeExe({ COCKPIT_OPENCODE: join(bin, exe), PATH: "" }), join(bin, exe));
  assert.equal(opencodeExe({ COCKPIT_OPENCODE: join(dir, "absent.exe"), PATH: bin }), null); // désigné mais absent : on ne devine pas ailleurs
});

test("installé par npm hors du PATH, le programme d'OpenCode se trouve dans le dossier global de Node", () => {
  // Mesuré le 28/12 : `npm install -g @opencode/cli` pose le programme dans le paquet, et le dossier global
  // de Node (celui de node.exe sous Windows) n'est pas sur le PATH. Le service tourne avec ce même Node.
  const prefixe = join(dir, "node");
  const node = process.platform === "win32" ? join(prefixe, "node.exe") : join(prefixe, "bin", "node");
  const paquet = process.platform === "win32" ? join(prefixe, "node_modules") : join(prefixe, "lib", "node_modules");
  const attendu = join(paquet, "@opencode", "cli", "bin", exe);
  mkdirSync(join(paquet, "@opencode", "cli", "bin"), { recursive: true });
  writeFileSync(attendu, "");
  assert.equal(opencodeExe({ PATH: "" }, undefined, node), attendu);
  const ailleurs = join(dir, "npm-global");
  const paquet2 = process.platform === "win32" ? join(ailleurs, "node_modules") : join(ailleurs, "lib", "node_modules");
  mkdirSync(join(paquet2, "@opencode", "cli", "bin"), { recursive: true });
  writeFileSync(join(paquet2, "@opencode", "cli", "bin", exe), "");
  assert.equal(opencodeExe({ PATH: "", npm_config_prefix: ailleurs }, undefined, join(dir, "sans-node", "node")), join(paquet2, "@opencode", "cli", "bin", exe));
  assert.equal(opencodeExe({ PATH: "" }, undefined, join(dir, "sans-node", "node")), null);
});

test("OpenCode se lance en mode protocole : « opencode acp »", () => {
  const avant = process.env.COCKPIT_OPENCODE;
  process.env.COCKPIT_OPENCODE = join(dir, "bin", exe);
  try {
    const c = providerCommand("opencode", {});
    assert.ok(c.ok);
    assert.equal(c.cmd.command, join(dir, "bin", exe));
    assert.deepEqual(c.cmd.args, ["acp"]);
  } finally {
    if (avant === undefined) delete process.env.COCKPIT_OPENCODE;
    else process.env.COCKPIT_OPENCODE = avant;
  }
});

test("une session OpenCode passe par le chemin commun : elle répond, et son modèle se choisit par les options", async () => {
  const s = await mgr.create({ provider: "opencode", cwd: dir, title: "OpenCode" });
  assert.equal(s.provider, "opencode");
  assert.deepEqual(s.models?.map((m) => m.id), ["petit", "grand"]); // comme OpenCode : le modèle est l'option « model »
  await mgr.prompt(s.id, "bonjour");
  const end = Date.now() + 8000;
  while (!events.some((e) => e.sessionId === s.id && e.type === "turn_complete")) {
    if (Date.now() > end) throw new Error("trop long");
    await new Promise((r) => setTimeout(r, 15));
  }
  assert.ok(events.some((e) => e.sessionId === s.id && e.provider === "opencode" && JSON.stringify(e.payload).includes("reçu")));
  await mgr.setModel(s.id, "grand");
  assert.equal(mgr.get(s.id)!.model, "grand");
});
