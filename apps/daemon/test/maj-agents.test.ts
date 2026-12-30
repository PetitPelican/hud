// Mettre à jour un agent depuis HUD : ce que HUD demande au paquet, ce qu'il lit de sa réponse, et le
// redémarrage d'une session sur la même conversation, jamais pendant son tour.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { findPython } from "../src/harnais.ts";
import { avecRedemarrages, lireSortie, mettreAJourAgent } from "../src/maj-agents.ts";
import { SessionManager } from "../src/sessions.ts";
import { Store } from "../src/store.ts";
import type { HarnaisAgentStatus } from "../../../packages/protocol/src/index.ts";

const FAKE = join(import.meta.dirname, "fake-agent.mjs");
const ligne = (o: object) => ({ dossier: "C:/x/Nova", portee: "project", avant: "1.0.0", voulue: "1.0.1", apres: "1.0.1", etat: "fait", raison: null, ...o });
const sortie = (...dossiers: object[]) => JSON.stringify({ format: 1, voulue: "1.0.1", go: true, copie_registre: null, dossiers, aussi: [] });

test("la réponse du paquet : fait et déjà inscrit sont bons, le reste dit pourquoi et ce que l'agent garde", () => {
  assert.deepEqual(lireSortie(sortie(ligne({})), "C:/x/Nova"), { ok: true, apres: "1.0.1", raison: null });
  assert.deepEqual(lireSortie(sortie(ligne({ etat: "rien" })), "c:\\x\\nova\\"), { ok: true, apres: "1.0.1", raison: null });
  assert.deepEqual(lireSortie(sortie(ligne({ etat: "echec", apres: "1.0.0", raison: "coupé" })), "C:/x/Nova"), { ok: false, apres: "1.0.0", raison: "coupé" });
  assert.equal(lireSortie(sortie(ligne({ etat: "a_faire", apres: "1.0.0" })), "C:/x/Nova")!.ok, false, "à blanc n'est pas fait");
  assert.deepEqual(lireSortie(JSON.stringify({ format: 1, erreur: "registre absent", dossiers: [] }), "C:/x/Nova"), { ok: false, apres: null, raison: "registre absent" });
  assert.equal(lireSortie(sortie(ligne({ dossier: "C:/x/OPS" })), "C:/x/Nova"), null, "la ligne d'un autre dossier ne vaut pas pour celui-ci");
  assert.equal(lireSortie("pas du json", "C:/x/Nova"), null);
  assert.equal(lireSortie(JSON.stringify({ format: 2, dossiers: [] }), "C:/x/Nova"), null, "un format inconnu ne se devine pas");
});

test("la mise à jour : un seul dossier, la version montrée, une seule à la fois ; un paquet trop ancien le dit", async (t) => {
  if (!findPython()) return t.skip("aucun Python 3 sur ce poste");
  const root = mkdtempSync(join(tmpdir(), "hud-maj-"));
  const dir = join(root, "claude-harnais");
  const journal = join(root, "appels.jsonl");
  const cwd = join(root, "Nova");
  const paquet = (corps: string[]) => writeFileSync(join(dir, "py", "main.py"), ["import json, sys, time", "a = sys.argv[1:]", `open(${JSON.stringify(journal)}, "a", encoding="utf-8").write(json.dumps(a) + "\\n")`, ...corps, ""].join("\n"), "utf8");
  mkdirSync(join(dir, "py"), { recursive: true });
  mkdirSync(join(dir, ".claude-plugin"), { recursive: true });
  mkdirSync(cwd);
  writeFileSync(join(dir, ".claude-plugin", "plugin.json"), JSON.stringify({ version: "1.0.1" }), "utf8");
  const avant = process.env.HUD_HARNAIS_ROOT;
  process.env.HUD_HARNAIS_ROOT = dir;
  try {
    paquet(["time.sleep(0.3)", `print(json.dumps({"format": 1, "dossiers": [{"dossier": a[1], "avant": "1.0.0", "apres": "1.0.0", "etat": "echec", "raison": "coupé"}]}))`, "sys.exit(1)"]);
    const demande = { cwd, voulue: "1.0.1", suite: false };
    const [un, deux] = await Promise.all([mettreAJourAgent([root], demande, async () => "C:/claude.exe"), mettreAJourAgent([root], demande, async () => null)]);
    assert.deepEqual(un, { ok: false, apres: "1.0.0", raison: "coupé" }, "un échec sort en erreur, et sa réponse se lit quand même");
    assert.match(deux.raison!, /en cours/);
    await mettreAJourAgent([root], { ...demande, suite: true }, async () => null);
    const appels = readFileSync(journal, "utf8").trim().split("\n").map((l) => JSON.parse(l) as string[]);
    assert.deepEqual(appels, [
      ["maj", cwd, "--go", "--json", "--voulue", "1.0.1", "--claude", "C:/claude.exe"],
      ["maj", cwd, "--go", "--json", "--voulue", "1.0.1", "--sans-rafraichir"],
    ]);
    paquet([`sys.stderr.write("harnais : sous-commande inconnue « maj »")`, "sys.exit(2)"]);
    assert.match((await mettreAJourAgent([root], demande, async () => null)).raison!, /ne sait pas encore/);
  } finally {
    if (avant === undefined) delete process.env.HUD_HARNAIS_ROOT;
    else process.env.HUD_HARNAIS_ROOT = avant;
    rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
});

test("à redémarrer : une session partie avec une version plus ancienne que l'inscrite, dans ce dossier-là", () => {
  const a = (cwd: string, harnaisVersion: string | null) => ({ name: "x", cwd, harnaisVersion }) as HarnaisAgentStatus;
  const s = (sessionId: string, cwd: string, version: string) => ({ sessionId, cwd, version });
  const r = avecRedemarrages([a("C:/x/Nova", "1.0.10"), a("C:/x/OPS", "1.0.0"), a("C:/x/QA", null)], [s("n1", "c:\\x\\nova", "1.0.9"), s("n2", "C:/x/Nova", "1.0.10"), s("o", "C:/x/OPS", "1.0.1"), s("q", "C:/x/QA", "1.0.0"), s("v", "C:/x/Nova2", "1.0.0")], null, () => null);
  assert.deepEqual(r.map((x) => x.aRedemarrer), [["n1"], [], []]);
});

/** Un agent factice qui garde ses conversations d'un lancement à l'autre, et une version inscrite qu'on change. */
function poste(env: Record<string, string> = {}) {
  const dir = mkdtempSync(join(tmpdir(), "hud-redemarre-"));
  const store = new Store(":memory:");
  const p = { inscrite: "1.0.0" as string | null, env: { FAKE_LOAD_ANY: "1", ...env } as Record<string, string> };
  const mgr = new SessionManager(store, { roots: [dir], initTimeoutMs: 10_000, versionPrise: () => p.inscrite, command: () => ({ ok: true, cmd: { command: process.execPath, args: [FAKE], env: { ...process.env, ...p.env } } }) });
  const fin = async () => {
    await mgr.shutdown();
    store.close();
    rmSync(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
  };
  return { dir, mgr, p, fin };
}
const attendre = async (ok: () => boolean) => {
  for (let i = 0; i < 400 && !ok(); i++) await new Promise((r) => setTimeout(r, 20));
  assert.ok(ok(), "attendu, jamais venu");
};

test("redémarrer : la session garde sa version jusqu'au clic, puis reprend la même conversation avec la nouvelle", async () => {
  const { dir, mgr, p, fin } = poste();
  try {
    const s = await mgr.create({ provider: "claude", cwd: dir });
    p.inscrite = "1.0.1";
    assert.deepEqual(mgr.versionsChargees().map((v) => v.version), ["1.0.0"], "inscrire une version ne change pas l'agent en marche");
    assert.deepEqual(await mgr.redemarrer(s.id), { reprise: true });
    assert.deepEqual(mgr.versionsChargees(), [{ sessionId: s.id, cwd: s.cwd, version: "1.0.1" }]);
    assert.equal(mgr.get(s.id)!.status, "idle");
    // Et elle travaille : un message part et revient.
    await mgr.prompt(s.id, "bonjour");
    await attendre(() => mgr.get(s.id)!.status === "idle" && mgr.eventsSince(s.id, 0).some((e) => e.type === "turn_complete"));
    assert.equal(mgr.eventsSince(s.id, 0).some((e) => e.type === "error"), false);
  } finally {
    await fin();
  }
});

test("redémarrer : jamais pendant un tour, et une conversation que l'agent n'a pas su rouvrir se dit", async () => {
  const { dir, mgr, p, fin } = poste();
  try {
    const s = await mgr.create({ provider: "claude", cwd: dir });
    await mgr.prompt(s.id, "permission");
    await attendre(() => mgr.get(s.id)!.status === "waiting_permission");
    await assert.rejects(mgr.redemarrer(s.id), /travaille encore/);
    assert.equal(mgr.get(s.id)!.status, "waiting_permission", "le tour n'a pas bougé");
    mgr.cancel(s.id);
    await attendre(() => mgr.get(s.id)!.status === "idle");
    delete p.env.FAKE_LOAD_ANY;
    assert.deepEqual(await mgr.redemarrer(s.id), { reprise: false });
    await assert.rejects(mgr.redemarrer("nulle-part"), /inconnue/);
  } finally {
    await fin();
  }
});

test("redémarrer : un message écrit pendant le redémarrage attend le même agent, sans en lancer un second", async () => {
  const { dir, mgr, p, fin } = poste();
  try {
    const s = await mgr.create({ provider: "claude", cwd: dir });
    p.inscrite = "1.0.1";
    const r = mgr.redemarrer(s.id);
    await mgr.prompt(s.id, "bonjour");
    await r;
    await attendre(() => mgr.get(s.id)!.status === "idle" && mgr.eventsSince(s.id, 0).some((e) => e.type === "turn_complete"));
    assert.deepEqual(mgr.versionsChargees().map((v) => v.version), ["1.0.1"]);
    assert.deepEqual(mgr.eventsSince(s.id, 0).filter((e) => e.type === "error").map((e) => e.payload), []);
  } finally {
    await fin();
  }
});

test("une version ne se suit que pour Claude : les autres services n'ont pas ce paquet", async () => {
  const { dir, mgr, fin } = poste();
  try {
    await mgr.create({ provider: "antigravity", cwd: dir });
    assert.deepEqual(mgr.versionsChargees(), []);
  } finally {
    await fin();
  }
});
