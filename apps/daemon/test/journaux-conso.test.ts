// Lire de très gros journaux sans bloquer le service ni compter deux fois, puis classer les agents du poste.
import assert from "node:assert/strict";
import { appendFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { lireAppels } from "../src/journaux-conso.ts";
import { consoAgents, Periodes } from "../src/qui-consomme.ts";
import { Store } from "../src/store.ts";

const H = 3_600_000;
const NOW = new Date(2026, 11, 31, 14, 0).getTime();
const appel = (id: string, neufs: number, t = NOW - 1000) => JSON.stringify({ type: "assistant", timestamp: new Date(t).toISOString(), requestId: id, message: { id, usage: { input_tokens: neufs, cache_read_input_tokens: 10 } } });
const dossier = (t: { after: (f: () => void) => void }) => {
  const d = mkdtempSync(join(tmpdir(), "hud-journaux-"));
  t.after(() => rmSync(d, { recursive: true, force: true }));
  mkdirSync(join(d, "p"));
  return d;
};

test("une ligne plus grosse qu'un morceau de lecture ne perd aucun appel, ni avant ni après elle", async (t) => {
  const d = dossier(t);
  const image = JSON.stringify({ type: "user", image: "x".repeat(9 * 1024 * 1024) });
  writeFileSync(join(d, "p", "c.jsonl"), [appel("a", 1), image, appel("b", 2), appel("b", 2), image, appel("é", 3)].join("\n") + "\n");
  const [c] = await lireAppels([d], NOW - H, NOW);
  assert.deepEqual(c!.appels.map((x) => x.neufs), [1, 2, 3]);
});

test("le journal qui grandit : seule la suite se lit, une ligne à moitié écrite attend d'être entière", async (t) => {
  const d = dossier(t);
  const f = join(d, "p", "c.jsonl");
  const lire = async () => (await lireAppels([d], NOW - H, NOW)).flatMap((c) => c.appels.map((x) => x.neufs));
  const suite = appel("b", 2);
  writeFileSync(f, appel("a", 1) + "\n" + suite.slice(0, 40));
  assert.deepEqual(await lire(), [1]);
  appendFileSync(f, suite.slice(40));
  assert.deepEqual(await lire(), [1, 2], "entière, même sans retour à la ligne");
  appendFileSync(f, "\n" + appel("c", 4) + "\n");
  assert.deepEqual(await Promise.all([lire(), lire()]), [[1, 2, 4], [1, 2, 4]]);
  writeFileSync(f, appel("z", 9) + "\n");
  assert.deepEqual(await lire(), [9], "réécrit plus court : on repart du début");
});

test("un long journal : les vieilles lignes se sautent, puis se lisent quand la période s'allonge", async (t) => {
  const d = dossier(t);
  const J = 24 * H;
  const gras = "x".repeat(300_000);
  const lignes = Array.from({ length: 120 }, (_, i) => JSON.stringify({ type: "user", timestamp: new Date(NOW - (120 - i) * H).toISOString(), gras }) + "\n" + appel(`n${i}`, 1, NOW - (120 - i) * H));
  writeFileSync(join(d, "p", "c.jsonl"), lignes.join("\n") + "\n");
  const combien = async (ms: number) => (await lireAppels([d], NOW - ms, NOW)).flatMap((c) => c.appels).length;
  assert.equal(await combien(5 * H), 5);
  assert.equal(await combien(J), 24);
  assert.equal(await combien(4 * J), 96);
  assert.equal(await combien(5 * H), 5);
});

test("les agents du poste, tous moteurs réunis : période, sous-agents à part, moteur muet nommé sans chiffre", async (t) => {
  const d = dossier(t);
  const store = new Store(":memory:");
  t.after(() => store.close());
  const session = (id: string, provider: "claude" | "opencode" | "antigravity", conv: string | null) =>
    store.createSession({ id, provider, providerSessionId: conv, cwd: d, title: id.toUpperCase() } as never);
  session("cto", "claude", "conv");
  session("veille", "opencode", null);
  session("photos", "antigravity", null);
  mkdirSync(join(d, "p", "conv", "subagents"), { recursive: true });
  writeFileSync(join(d, "p", "conv.jsonl"), [appel("1", 100), appel("2", 50, NOW - 8 * H), appel("3", 1000, NOW - 3 * 24 * H)].join("\n"));
  writeFileSync(join(d, "p", "conv", "subagents", "s.jsonl"), appel("4", 30));
  writeFileSync(join(d, "p", "ailleurs.jsonl"), appel("5", 7));
  // Un tour se date de l'instant où il s'écrit : l'horloge de l'essai le tient à l'heure voulue.
  t.mock.timers.enable({ apis: ["Date"], now: NOW - 1000 });
  const tour = (sessionId: string, provider: "opencode" | "antigravity", payload: object) => store.appendEvent(sessionId, provider, "turn_complete", payload);
  tour("veille", "opencode", { stopReason: "end_turn", accountId: "go", usage: { inputTokens: 200, outputTokens: 5, cachedReadTokens: 40 } });
  tour("photos", "antigravity", { stopReason: "end_turn" });
  const lu = (p: "5h" | "jour" | "semaine") => consoAgents({ store, periodes: new Periodes(store, () => NOW), racines: [d], comptes: [], now: NOW }, p);
  const vu = async (p: "5h" | "jour" | "semaine") => (await lu(p)).lignes.map((l) => [l.titre, l.provider, l.agent.neufs, l.sousAgents.neufs]);
  assert.deepEqual(await vu("5h"), [["VEILLE", "opencode", 205, 0], ["CTO", "claude", 100, 30], ["Hors de HUD", "claude", 7, 0]]);
  assert.deepEqual((await vu("jour"))[0], ["VEILLE", "opencode", 205, 0]);
  assert.deepEqual((await vu("jour"))[1], ["CTO", "claude", 150, 30]);
  assert.deepEqual((await vu("semaine"))[0], ["CTO", "claude", 1150, 30]);
  const cinq = await lu("5h");
  assert.deepEqual(cinq.sansJetons, [{ sessionId: "photos", titre: "PHOTOS", provider: "antigravity" }]);
  assert.deepEqual(cinq.lignes[0]!.comptes, ["go"]);
  assert.equal(cinq.lignes[0]!.agent.relus, 40);
});
