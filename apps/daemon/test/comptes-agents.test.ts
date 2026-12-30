// Un agent allumé qui change de compte Claude (l'humain, 30/12/2026) : il redémarre dessus dès qu'il est libre, et
// l'écran montre le compte où il tourne vraiment, jamais celui du réglage.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import type { SessionSummary } from "../../../packages/protocol/src/index.ts";
import { preparateur } from "../src/compte-partage.ts";
import { SessionManager } from "../src/sessions.ts";
import { Store } from "../src/store.ts";

function banc(t: { after: (f: () => Promise<void>) => void }) {
  const d = mkdtempSync(join(tmpdir(), "hud-comptes-"));
  const A = join(d, ".claude");
  const B = join(d, ".claude-b");
  const cwd = join(d, "travail");
  for (const x of [A, B, cwd]) mkdirSync(x);
  const profils = [null, B].map((configDir, i) => ({ id: "compte-" + "ab"[i], provider: "claude" as const, label: "c", configDir, agyAccount: null, createdAt: 0 }));
  const preparer = preparateur({ state: () => ({ active: {} as never, profiles: profils }) }, join(d, "hud"), (l) => assert.fail(l), d);
  /** Le compte de chaque processus lancé, dans l'ordre. */
  const lances: string[] = [];
  const store = new Store(":memory:");
  const mgr = new SessionManager(store, {
    roots: [d],
    claudeProjectsDir: null,
    antigravityBrainDir: null,
    antigravitySummaries: null,
    compteActif: () => A,
    account: (_p, dir) => (dir === B ? { id: "compte-b", nom: "B" } : { id: "compte-a", nom: "A" }),
    preparerCompte: async (dossier, conversation) => {
      lances.push(dossier === B ? "B" : "A");
      await preparer(dossier, conversation);
    },
    command: () => ({ ok: true, cmd: { command: process.execPath, args: [join(import.meta.dirname, "fake-agent.mjs")], env: { ...process.env, FAKE_RESUME: "1", FAKE_JOURNAL: "1", FAKE_PAUSE: "1500", CLAUDE_CONFIG_DIR: A } } }),
  });
  const erreurs: string[] = [];
  mgr.on("event", (e: { type: string; payload: { message?: string } }) => e.type === "error" && erreurs.push(e.payload.message!));
  t.after(async () => {
    await mgr.shutdown();
    store.close();
    rmSync(d, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
  });
  const jusqua = async (quoi: string, ok: () => boolean) => {
    for (let i = 0; i < 400 && !ok(); i++) await new Promise((r) => setTimeout(r, 20));
    assert.ok(ok(), `${quoi} : ${JSON.stringify({ lances, erreurs })}`);
  };
  const finDeTour = (id: string) =>
    new Promise<string>((ok) => {
      const voir = (e: { sessionId: string; type: string; payload: { stopReason: string } }) => e.sessionId === id && e.type === "turn_complete" && (mgr.off("event", voir), ok(e.payload.stopReason));
      mgr.on("event", voir);
    });
  const vu = (id: string) => (({ accountId, accountNext }: SessionSummary) => ({ sur: accountId, vers: accountNext?.id }))(mgr.get(id)!);
  return { B, cwd, mgr, store, lances, erreurs, jusqua, finDeTour, vu };
}

test("allumé au repos : il redémarre tout de suite sur le nouveau compte, avec la même conversation", async (t) => {
  const { B, cwd, mgr, store, lances, erreurs, jusqua, finDeTour, vu } = banc(t);
  const s = await mgr.create({ provider: "claude", cwd });
  const fini = finDeTour(s.id);
  await mgr.prompt(s.id, "bonjour");
  await fini;
  const conversation = store.getSession(s.id)!.providerSessionId;
  await jusqua("au repos", () => mgr.get(s.id)!.status === "idle");
  assert.deepEqual([lances, vu(s.id)], [["A"], { sur: "compte-a", vers: undefined }]);

  mgr.choisirCompte(s.id, B);
  // Tant que le neuf n'est pas parti, l'ancien compte reste affiché : rien n'est annoncé d'avance.
  assert.deepEqual(vu(s.id), { sur: "compte-a", vers: "compte-b" });
  await jusqua("passé sur B", () => vu(s.id).sur === "compte-b");
  assert.deepEqual([lances, vu(s.id).vers], [["A", "B"], undefined]);
  assert.equal(store.getSession(s.id)!.providerSessionId, conversation);

  // Il répond, sans repartir encore une fois.
  const apres = finDeTour(s.id);
  await mgr.prompt(s.id, "encore");
  assert.equal(await apres, "end_turn");
  assert.deepEqual([lances, erreurs], [["A", "B"], []]);
});

test("occupé : son tour va au bout sur l'ancien compte, puis il redémarre seul sur le nouveau", async (t) => {
  const { B, cwd, mgr, store, lances, erreurs, jusqua, finDeTour, vu } = banc(t);
  const s = await mgr.create({ provider: "claude", cwd });
  const fini = finDeTour(s.id);
  await mgr.prompt(s.id, "patiente");
  await jusqua("au travail", () => mgr.get(s.id)!.status === "running");
  const conversation = store.getSession(s.id)!.providerSessionId;
  mgr.choisirCompte(s.id, B);
  await new Promise((r) => setTimeout(r, 100));
  // Le réglage dit B, l'agent tourne sur A : c'est A qui se montre, et B qui attend.
  assert.deepEqual([lances, mgr.get(s.id)!.status, vu(s.id)], [["A"], "running", { sur: "compte-a", vers: "compte-b" }]);
  assert.equal(await fini, "end_turn");
  await jusqua("passé sur B", () => vu(s.id).sur === "compte-b" && vu(s.id).vers === undefined);
  assert.deepEqual([lances, erreurs], [["A", "B"], []]);
  assert.equal(store.getSession(s.id)!.providerSessionId, conversation);
});

test("tout un groupe : chacun passe sur le nouveau compte, ceux qui travaillent à la fin de leur tour", async (t) => {
  const { B, cwd, mgr, lances, erreurs, jusqua, vu } = banc(t);
  const ids: string[] = [];
  for (let i = 0; i < 5; i++) ids.push((await mgr.create({ provider: "claude", cwd })).id);
  await mgr.prompt(ids[0]!, "patiente");
  await jusqua("au travail", () => mgr.get(ids[0]!)!.status === "running");
  for (const id of ids) mgr.choisirCompte(id, B);
  await jusqua("tous sur B", () => ids.every((id) => vu(id).sur === "compte-b" && vu(id).vers === undefined));
  assert.deepEqual([lances.filter((x) => x === "B").length, erreurs], [5, []]);
});
