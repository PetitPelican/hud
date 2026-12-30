// La version du paquet que Claude charge n'est pas toujours celle inscrite pour le dossier (29/12/2026 : une
// inscription générale restée en retard passait devant, et HUD annonçait la neuve).
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { avecRedemarrages } from "../src/maj-agents.ts";
import { SessionManager } from "../src/sessions.ts";
import { Store } from "../src/store.ts";
import { versionAnnoncee, versionPrise } from "../src/version-chargee.ts";
import type { HarnaisAgentStatus } from "../../../packages/protocol/src/index.ts";

const FAKE = join(import.meta.dirname, "fake-agent.mjs");

test("la version prise : la première inscription qui vaut pour le dossier, dans l'ordre du registre, sans rien y écrire", () => {
  const dir = mkdtempSync(join(tmpdir(), "hud-registre-"));
  const registre = join(dir, "plugins", "installed_plugins.json");
  const ecrire = (entrees: unknown[]) => writeFileSync(registre, JSON.stringify({ version: 2, plugins: { "harnais@atelier": entrees } }));
  try {
    assert.equal(versionPrise("C:/x/Nova", dir), null, "pas de registre : rien à prétendre");
    mkdirSync(join(dir, "plugins"));
    const generale = { scope: "user", version: "1.3.2" };
    const nova = { scope: "project", projectPath: "C:\\x\\Nova", version: "1.4.0" };
    ecrire([generale, nova]);
    assert.equal(versionPrise("C:/x/Nova", dir), "1.3.2");
    ecrire([nova, generale]);
    const avant = readFileSync(registre, "utf8");
    assert.equal(versionPrise("c:/x/nova/", dir), "1.4.0");
    assert.equal(versionPrise("C:/x/Autre", dir), "1.3.2", "l'inscription d'un autre dossier ne vaut pas ici");
    assert.equal(readFileSync(registre, "utf8"), avant);
    writeFileSync(registre, "{ abîmé");
    assert.equal(versionPrise("C:/x/Nova", dir), null);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("ce que dit l'initialisation : la version chargée, son absence, ou rien", () => {
  const init = (plugins: unknown) => ({ type: "system", subtype: "init", plugins });
  assert.equal(versionAnnoncee(init([{ name: "autre", version: "9.0.0" }, { name: "harnais", source: "harnais@atelier", version: "1.3.2" }])), "1.3.2");
  assert.equal(versionAnnoncee(init([{ name: "harnais", source: "harnais@ailleurs", version: "1.3.2" }])), null, "un homonyme d'un autre marché ne compte pas");
  assert.equal(versionAnnoncee(init([])), null);
  assert.equal(versionAnnoncee(init([{ name: "harnais", source: "harnais@atelier", version: "<b>" }])), null);
  assert.equal(versionAnnoncee({ type: "system", subtype: "status" }), undefined);
  assert.equal(versionAnnoncee(undefined), undefined);
});

test("une inscription générale en retard se dit, et ne propose pas un redémarrage qui n'y changerait rien", () => {
  const a = { name: "x", cwd: "C:/x/Nova", harnaisVersion: "1.4.0" } as HarnaisAgentStatus;
  const s = [{ sessionId: "s", cwd: "C:/x/Nova", version: "1.3.2" }];
  const [retard] = avecRedemarrages([a], s, "1.4.0", () => "1.3.2");
  assert.deepEqual([retard!.versionPrise, retard!.priseEnRetard, retard!.versionChargee, retard!.aRedemarrer], ["1.3.2", true, undefined, []]);
  // Sans ce retard, la même session est à redémarrer, et dit ce qu'elle a chargé.
  const [prete] = avecRedemarrages([a], s, "1.4.0", () => "1.4.0");
  assert.deepEqual([prete!.versionPrise, prete!.versionChargee, prete!.aRedemarrer], [undefined, "1.3.2", ["s"]]);
  // Une inscription générale plus neuve que celle du dossier, à jour : rien en retard.
  const [neuve] = avecRedemarrages([{ ...a, harnaisVersion: "1.3.0" }], [], "1.4.0", () => "1.4.0");
  assert.deepEqual([neuve!.versionPrise, neuve!.priseEnRetard], ["1.4.0", false]);
});

test("l'agent annonce ce qu'il a chargé : son annonce remplace ce que HUD attendait ; éteint ou dans un terminal, redémarrer le dit", async () => {
  const dir = mkdtempSync(join(tmpdir(), "hud-chargee-"));
  const store = new Store(":memory:");
  const mgr = new SessionManager(store, { roots: [dir], initTimeoutMs: 10_000, versionPrise: () => "1.4.0", command: () => ({ ok: true, cmd: { command: process.execPath, args: [FAKE], env: { ...process.env, FAKE_PAQUET_CHARGE: "1.3.2", FAKE_LOAD_ANY: "1" } } }) });
  try {
    const s = await mgr.create({ provider: "claude", cwd: dir });
    assert.deepEqual(mgr.versionsChargees().map((v) => v.version), ["1.4.0"], "avant son premier tour, rien n'est encore annoncé");
    await mgr.prompt(s.id, "bonjour");
    for (let i = 0; i < 400 && !(mgr.get(s.id)!.status === "idle" && mgr.eventsSince(s.id, 0).some((e) => e.type === "turn_complete")); i++) await new Promise((r) => setTimeout(r, 20));
    assert.deepEqual(mgr.versionsChargees().map((v) => v.version), ["1.3.2"]);
    await mgr.shutdown();
    const eteint = new SessionManager(store, { roots: [dir], command: () => ({ ok: false, reason: "pas lancé" }) });
    assert.deepEqual(await eteint.redemarrer(s.id), { reprise: true, eteint: true });
    await eteint.shutdown();
  } finally {
    await mgr.shutdown();
    store.close();
    rmSync(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
  }
});
