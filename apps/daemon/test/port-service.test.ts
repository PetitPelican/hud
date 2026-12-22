// Audit du 22/12 : l'app de bureau prend un autre port que 4400 quand celui-ci est tenu par autre chose ; la garde
// du repos de l'installation ne sondait que 4400 et ne voyait pas ce service. Le service écrit son port réel.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { fichierPort, portDuService } from "../src/config.ts";

const dir = mkdtempSync(join(tmpdir(), "cockpit-port-"));
after(() => rmSync(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }));

test("le port du service : la variable, sinon le fichier du service, sinon 4400", () => {
  const avant = process.env.COCKPIT_PORT;
  delete process.env.COCKPIT_PORT;
  try {
    const d = mkdtempSync(join(dir, "p-"));
    assert.equal(portDuService(d), 4400);
    writeFileSync(fichierPort(d), "51234\n");
    assert.equal(portDuService(d), 51234);
    writeFileSync(fichierPort(d), "n'importe quoi");
    assert.equal(portDuService(d), 4400, "un fichier illisible ne mène nulle part");
    process.env.COCKPIT_PORT = "4421";
    writeFileSync(fichierPort(d), "51234");
    assert.equal(portDuService(d), 4421);
  } finally {
    if (avant === undefined) delete process.env.COCKPIT_PORT;
    else process.env.COCKPIT_PORT = avant;
  }
});

test("le service écrit le port qu'il a vraiment ouvert, et le retire en s'arrêtant", { timeout: 60_000 }, async () => {
  const home = mkdtempSync(join(dir, "svc-"));
  const token = "jeton-d-essai-0123456789abcdef";
  const main = join(import.meta.dirname, "..", "src", "main.ts");
  const env = { ...process.env, COCKPIT_HOME: home, COCKPIT_PORT: "0", COCKPIT_TOKEN: token, COCKPIT_ROOTS: home, COCKPIT_KEEP_AWAKE: "0", COCKPIT_LOG: join(home, "log") };
  const child = spawn(process.execPath, [main], { env, stdio: "ignore", windowsHide: true });
  const fini = new Promise<number | null>((r) => child.on("exit", (c) => r(c)));
  try {
    const f = fichierPort(home);
    for (let i = 0; i < 300 && !existsSync(f); i++) await new Promise((r) => setTimeout(r, 100));
    const port = Number(readFileSync(f, "utf8").trim());
    assert.ok(port > 0 && port !== 4400, `port réel écrit (${port})`);
    const h = (await (await fetch(`http://127.0.0.1:${port}/api/health`)).json()) as { name: string };
    assert.equal(h.name, "agent-cockpit");
    const stop = await fetch(`http://127.0.0.1:${port}/api/service/stop`, { method: "POST", headers: { authorization: "Bearer " + token } });
    assert.equal(stop.status, 200);
    assert.equal(await fini, 0);
    assert.equal(existsSync(f), false, "retiré à l'arrêt");
  } finally {
    if (child.exitCode === null) child.kill();
  }
});
