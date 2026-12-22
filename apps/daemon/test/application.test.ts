// Le service lancé par l'application de bureau : il s'arrête quand elle le
// demande ou quand elle disparaît, et ses agents reçoivent le bon environnement.
import assert from "node:assert/strict";
import { fork, type ChildProcess } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { createServer, type AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { agentEnv, asNode, providerCommand } from "../src/config.ts";

const MAIN = join(import.meta.dirname, "..", "src", "main.ts");
let dir: string;
before(() => {
  dir = mkdtempSync(join(tmpdir(), "cockpit-appli-"));
});
after(() => rmSync(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }));

const freePort = (): Promise<number> =>
  new Promise((resolve) => {
    const s = createServer();
    s.listen(0, "127.0.0.1", () => {
      const port = (s.address() as AddressInfo).port;
      s.close(() => resolve(port));
    });
  });

async function serviceEnFils(nom: string): Promise<{ child: ChildProcess; port: number; sorti: Promise<number | null> }> {
  const port = await freePort();
  const env = { ...process.env, COCKPIT_HOME: join(dir, nom), COCKPIT_ROOTS: dir, COCKPIT_PORT: String(port), COCKPIT_HOST: "127.0.0.1", COCKPIT_KEEP_AWAKE: "0" };
  delete (env as Record<string, string | undefined>).COCKPIT_TOKEN;
  const child = fork(MAIN, [], { env, stdio: ["ignore", "ignore", "ignore", "ipc"] });
  const sorti = new Promise<number | null>((r) => child.once("exit", (code) => r(code)));
  for (let i = 0; i < 100; i++) {
    const ok = await fetch(`http://127.0.0.1:${port}/api/health`).then((r) => r.ok).catch(() => false);
    if (ok) return { child, port, sorti };
    await new Promise((r) => setTimeout(r, 100));
  }
  child.kill();
  throw new Error("le service n'a pas démarré");
}

const repond = (port: number): Promise<boolean> => fetch(`http://127.0.0.1:${port}/api/health`, { signal: AbortSignal.timeout(800) }).then((r) => r.ok).catch(() => false);

test("le service s'arrête proprement quand l'application le lui demande par leur canal", async () => {
  const s = await serviceEnFils("demande");
  s.child.send("autre chose"); // un message inconnu ne l'arrête pas
  await new Promise((r) => setTimeout(r, 300));
  assert.equal(await repond(s.port), true);
  s.child.send("stop");
  assert.equal(await s.sorti, 0);
  assert.equal(await repond(s.port), false);
});

test("le service s'arrête de lui-même quand l'application disparaît", async () => {
  const s = await serviceEnFils("disparue");
  s.child.disconnect();
  assert.equal(await s.sorti, 0);
  assert.equal(await repond(s.port), false);
});

test("l'environnement d'un agent ne porte pas le réglage de l'application ; il n'accompagne que son propre programme", () => {
  const garde = process.env.ELECTRON_RUN_AS_NODE;
  process.env.ELECTRON_RUN_AS_NODE = "1";
  try {
    assert.equal("ELECTRON_RUN_AS_NODE" in agentEnv(), false);
    assert.equal(agentEnv().PATH ?? agentEnv().Path, process.env.PATH ?? process.env.Path); // le reste passe
  } finally {
    if (garde === undefined) delete process.env.ELECTRON_RUN_AS_NODE;
    else process.env.ELECTRON_RUN_AS_NODE = garde;
  }
  const appli = { execPath: "C:/Appli/Cockpit.exe", electron: "45.6.2" };
  assert.deepEqual(asNode("C:/Appli/Cockpit.exe", appli), { ELECTRON_RUN_AS_NODE: "1" });
  assert.deepEqual(asNode("C:/Ailleurs/agy.exe", appli), {}); // un autre programme, peut-être bâti lui aussi sur Electron
  assert.deepEqual(asNode("C:/Appli/dossier/../Cockpit.exe", appli), { ELECTRON_RUN_AS_NODE: "1" }); // le même, écrit autrement
  if (process.platform === "win32") {
    assert.deepEqual(asNode("c:\\appli\\cockpit.exe", appli), { ELECTRON_RUN_AS_NODE: "1" }); // sens des barres et casse : Windows ne les distingue pas
    assert.deepEqual(asNode("C:\\Appli\\Cockpit.exe.bak", appli), {});
  }
  assert.deepEqual(asNode("C:/node/node.exe", { execPath: "C:/node/node.exe" }), {}); // sous Node, rien à dire
  assert.deepEqual(asNode(process.execPath), {});
});

test("un agent donné par réglage garde un environnement sans le réglage de l'application", () => {
  const garde = { agent: process.env.COCKPIT_AGENT_CLAUDE, ran: process.env.ELECTRON_RUN_AS_NODE };
  process.env.COCKPIT_AGENT_CLAUDE = JSON.stringify([process.execPath, "agent.mjs"]);
  process.env.ELECTRON_RUN_AS_NODE = "1";
  try {
    const c = providerCommand("claude");
    assert.equal(c.ok, true);
    assert.equal(c.ok && c.cmd.command, process.execPath);
    assert.equal(c.ok && "ELECTRON_RUN_AS_NODE" in (c.cmd.env ?? {}), false);
  } finally {
    for (const [k, v] of [["COCKPIT_AGENT_CLAUDE", garde.agent], ["ELECTRON_RUN_AS_NODE", garde.ran]] as const) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }
});

test("l'environnement d'un agent filtre aussi les variables d'une session Antigravity parente", () => {
  const cles = ["ANTIGRAVITY_SESSION", "AGY_REQUIRE_AUTHENTICATED_UI_BOOTSTRAP", "PLUGIN_ROOT", "PLUGIN_DATA", "AGY_ACCOUNT"] as const;
  const avant = Object.fromEntries(cles.map((k) => [k, process.env[k]]));
  process.env.ANTIGRAVITY_SESSION = "s1";
  process.env.AGY_REQUIRE_AUTHENTICATED_UI_BOOTSTRAP = "1";
  process.env.PLUGIN_ROOT = "/p/harnais";
  process.env.PLUGIN_DATA = "/p/data";
  process.env.AGY_ACCOUNT = "pro";
  try {
    const e = agentEnv();
    assert.equal("ANTIGRAVITY_SESSION" in e, false);
    assert.equal("AGY_REQUIRE_AUTHENTICATED_UI_BOOTSTRAP" in e, false);
    assert.equal("PLUGIN_ROOT" in e, false);
    assert.equal("PLUGIN_DATA" in e, false);
    assert.equal(e.AGY_ACCOUNT, "pro", "témoin : le choix de compte volontaire reste");
  } finally {
    for (const k of cles) {
      if (avant[k] === undefined) delete process.env[k];
      else process.env[k] = avant[k];
    }
  }
});

// Audit du CTO, 22/12 : avec le jeton du service, un agent pourrait approuver ses propres demandes.
test("l'environnement d'un agent ne porte jamais le jeton du service", () => {
  const garde = process.env.COCKPIT_TOKEN;
  process.env.COCKPIT_TOKEN = "jeton-du-service-0123456789";
  try {
    assert.equal("COCKPIT_TOKEN" in agentEnv(), false);
  } finally {
    if (garde === undefined) delete process.env.COCKPIT_TOKEN;
    else process.env.COCKPIT_TOKEN = garde;
  }
});
