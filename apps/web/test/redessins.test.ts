// Un morceau de texte ne redessine que la ligne qui s'écrit. Audit d'Archi, M10.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import type { NormalizedEvent } from "../../../packages/protocol/src/index.ts";
import { bundle, emptyTimeline, memeLigne, memeSaufTexte, reduceAll } from "../src/lib/timeline.ts";

let seq = 0;
const ev = (type: string, payload: unknown) => ({ id: "e" + ++seq, seq, sessionId: "a", provider: "claude", type, timestamp: seq, payload }) as unknown as NormalizedEvent;
const debut = reduceAll([ev("user_message", { text: "va" }), ev("thinking_delta", { text: "je pense" }), ev("tool_use_start", { toolCallId: "t1", title: "Lire a.ts", kind: "read", status: "pending", input: null }), ev("assistant_text_delta", { text: "Je" })], emptyTimeline());

test("le texte qui s'allonge ne compte pas ; tout le reste compte", () => {
  const plus = reduceAll([ev("assistant_text_delta", { text: " lis" })], debut);
  assert.notEqual(plus, debut);
  assert.ok(memeSaufTexte(debut, plus));
  const outil = reduceAll([ev("tool_use_start", { toolCallId: "t2", title: "Lire b.ts", kind: "read", status: "pending", input: null })], plus);
  assert.ok(!memeSaufTexte(plus, outil), "un outil de plus");
  assert.ok(!memeSaufTexte(outil, reduceAll([ev("assistant_text_delta", { text: "Bien" })], outil)), "une parole de plus");
  assert.ok(!memeSaufTexte(plus, reduceAll([ev("turn_complete", { stopReason: "end_turn" })], plus)), "la fin du tour");
  assert.ok(!memeSaufTexte(plus, { ...plus, queuePaused: true }), "la file en pause");
});

test("les lignes finies restent les mêmes, groupes compris, quand le texte s'allonge", () => {
  const plus = reduceAll([ev("assistant_text_delta", { text: " encore" })], debut);
  const [a, b] = [bundle(debut.items), bundle(plus.items)];
  assert.ok(a.some((x) => x.kind === "bundle"), "le fil d'essai porte un groupe");
  assert.deepEqual(a.map((x, i) => memeLigne(x, b[i]!)), a.map((_, i) => i < a.length - 1));
});

test("aucun composant ne s'abonne à tout l'état", () => {
  const dir = join(import.meta.dirname, "..", "src");
  const fautifs = readdirSync(dir, { recursive: true, encoding: "utf8" }).filter((f) => /\.tsx$/.test(f) && /useStore\(\s*\)|useStore\(\((\w+)\) => \1\)/.test(readFileSync(join(dir, f), "utf8")));
  assert.deepEqual(fautifs, [], "prends seulement ce qu'il faut : usePick(...) ou useStore((s) => s.x)");
});
