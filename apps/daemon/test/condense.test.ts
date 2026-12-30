// L'historique condensé rejoue le MÊME fil que l'historique entier, coupé n'importe où ; les gros détails se relisent.
import assert from "node:assert/strict";
import { test } from "node:test";
import { reduceAll, type Timeline } from "../../web/src/lib/timeline.ts";
import type { NormalizedEvent } from "../../../packages/protocol/src/index.ts";
import { condense, DETAIL_MAX } from "../src/condense.ts";

const serie = (...l: [string, unknown][]): NormalizedEvent[] => l.map(([type, payload], i) => ({ seq: i + 1, sessionId: "a", provider: "claude", type, timestamp: 1000 + i, payload }) as unknown as NormalizedEvent);
/** Les clés suivent les numéros, que la fusion déplace : elles ne se montrent pas. */
const vu = (t: Timeline) => ({ ...t, items: t.items.map(({ key: _k, ...r }) => r) });
const outil = (id: string, etat = "pending") => ["tool_use_start", { toolCallId: id, title: "Terminal", kind: "execute", status: etat, input: { c: id }, paths: [] }] as [string, unknown];
const maj = (id: string, p: object) => ["tool_use_update", { toolCallId: id, ...p }] as [string, unknown];

const FIL = serie(
  ["user_message", { text: "va" }],
  ["thinking_delta", { text: "je " }], ["thinking_delta", { text: "pense" }],
  outil("t1"), maj("t1", { title: "npm test" }), outil("t2"),
  maj("t1", { status: "in_progress", output: "a" }), maj("t2", { title: "" }), maj("t1", { status: "completed", output: "" }),
  ["assistant_text_delta", { text: "C'est " }], ["context_usage", { used: 1, size: 10 }], ["assistant_text_delta", { text: "bon" }], maj("t2", { status: "failed", diff: { path: "x", oldText: null, newText: "n" } }), ["assistant_text_delta", { text: "." }],
  outil("t1", "in_progress"), maj("t1", { status: "completed" }),
  outil("q"), maj("q", { title: "Question" }), ["question_request", { requestId: "r", toolCallId: "q", questions: [] }], maj("q", { status: "completed" }), ["question_resolved", { requestId: "r", outcome: "answered" }],
  ["context_usage", { used: 2, size: 10 }],
  ["turn_complete", { stopReason: "end_turn", durationMs: 5 }],
);

test("le condensé rejoue le même fil, en moins d'événements", () => {
  const c = condense(FIL);
  assert.ok(c.length < FIL.length);
  assert.deepEqual(vu(reduceAll(c)), vu(reduceAll(FIL)));
  assert.equal(c.at(-1)!.seq, FIL.at(-1)!.seq);
  assert.ok(c.every((e, i) => !i || e.seq > c[i - 1]!.seq), "les numéros montent toujours : sinon l'écran en ignore");
});

test("coupé après n'importe quel événement reçu, le fil reprend sans trou ni doublon", () => {
  const entier = vu(reduceAll(FIL));
  for (let k = 0; k <= FIL.length; k++) {
    const debut = condense(FIL.slice(0, k));
    assert.deepEqual(vu(reduceAll(condense(FIL.slice(k)), reduceAll(debut))), entier, `coupé après ${k}`);
  }
});

test("un détail trop gros reste au journal : le fil dit où le lire, et un détail plus récent l'efface", () => {
  const gros = "x".repeat(DETAIL_MAX + 1);
  const f = serie(["tool_use_start", { toolCallId: "t", title: "a", kind: "edit", status: "pending", input: { subagent_type: "Explore", prompt: gros }, paths: [] }], maj("t", { output: gros }), maj("t", { diff: { path: "p.ts", oldText: gros, newText: "n" }, status: "completed" }));
  const c = condense(f);
  assert.ok(JSON.stringify(c).length < DETAIL_MAX * 2);
  const lu = (tl: Timeline) => (tl.items[0] as any).tools[0];
  const t = lu(reduceAll(c));
  assert.deepEqual(t.coupe, { input: 1, output: 2, diff: 3 });
  assert.deepEqual(t.input, { subagent_type: "Explore" });
  assert.deepEqual([t.output, t.diff.path, t.status], [undefined, "p.ts", "completed"]);
  const suite = { ...f[2]!, seq: 4, payload: { toolCallId: "t", output: "court" } } as NormalizedEvent;
  const apres = lu(reduceAll([suite], reduceAll(c)));
  assert.deepEqual([apres.output, apres.coupe], ["court", { input: 1, diff: 3 }]);
  // Le geste d'un sous-agent suit la même règle : une demi-heure de travail ne part pas en entier avec l'historique.
  const g = condense(serie(["subagent", { id: "s", title: "Relire", state: "running", startedAt: 1 }], ["subagent_step", { id: "s", n: 1, toolCallId: "g", title: "a", kind: "execute", status: "completed", paths: [], input: { command: gros }, output: gros }]));
  const pas = reduceAll(g).agents[0]!.gestes[0]!;
  // Le début de la commande reste, borné : la ligne garde son titre. Le reste se lit au dépliage.
  assert.deepEqual([pas.input, pas.output, pas.coupe], [{ command: gros.slice(0, 300) }, undefined, { input: 2, output: 2 }]);
  // La même suite, condensée avec le reste.
  assert.deepEqual(lu(reduceAll(condense([...f, suite]))).coupe, { input: 1, diff: 3 });
});

test("un gros détail laisse de quoi titrer la ligne, et les lignes d'un diff coupé restent comptées", () => {
  const gros = "x".repeat(DETAIL_MAX + 1);
  const f = serie(
    ["tool_use_start", { toolCallId: "m", title: "mcp__x__send_message", kind: "other", status: "pending", input: { to: "s2", message: gros, autre: gros }, paths: [] }],
    ["tool_use_start", { toolCallId: "e", title: "Edit", kind: "edit", status: "pending", input: {}, paths: ["p.ts"] }],
    maj("e", { diff: { path: "p.ts", oldText: "a\nb", newText: "a\n" + gros + "\nc" }, status: "completed" }),
  );
  const [m, e] = (reduceAll(condense(f)).items[0] as any).tools;
  assert.deepEqual(m.input, { to: "s2", message: gros.slice(0, 300) });
  assert.deepEqual(e.diff.compte, { plus: 2, moins: 1 });
});

test("l'entrée venue après le départ (Claude) passe au fil, condensé ou non", () => {
  const f = serie(
    ["tool_use_start", { toolCallId: "b", title: "Terminal", kind: "execute", status: "pending", input: {}, paths: [] }],
    maj("b", { input: { command: "npm test", description: "Lancer les essais" } }),
    maj("b", { status: "completed", output: "ok" }),
  );
  assert.deepEqual(vu(reduceAll(condense(f))), vu(reduceAll(f)));
  assert.equal(((reduceAll(condense(f)).items[0] as any).tools[0].input as any).description, "Lancer les essais");
});

test("la durée d'un geste vient des événements, la même condensé ; une retouche après la fin ne l'allonge pas", () => {
  const f = serie(outil("t"), maj("t", { status: "in_progress" }), maj("t", { status: "completed" }), maj("t", { title: "npm test" }));
  for (const l of [f, condense(f)]) {
    const t = (reduceAll(l).items[0] as any).tools[0];
    assert.equal(t.endedAt - t.startedAt, 2);
  }
  // Déjà fini quand on le voit : la durée reste inconnue.
  const fini = (reduceAll(serie(outil("u", "completed"))).items[0] as any).tools[0];
  assert.equal(fini.startedAt, undefined);
  const pas = (status: string) => ["subagent_step", { id: "s", n: 1, toolCallId: "g", title: "a", kind: "execute", status, paths: [] }] as [string, unknown];
  const g = serie(["subagent", { id: "s", title: "Relire", state: "running", startedAt: 1 }], pas("pending"), pas("in_progress"), pas("completed"));
  for (const l of [g, condense(g)]) {
    const t = reduceAll(l).agents[0]!.gestes[0]!;
    assert.equal(t.endedAt! - t.startedAt!, 2);
  }
});
