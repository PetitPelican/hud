// Le point bleu « pas lu » : une session a fini un travail pendant qu'on ne la regardait pas.
import assert from "node:assert/strict";
import { test } from "node:test";
import { see, unread, type Seen } from "../src/lib/seen.ts";
import type { SessionSummary } from "../../../packages/protocol/src/index.ts";

const s = (id: string, status: SessionSummary["status"] = "idle", lastSeq = 1) => ({ id, lastSeq, status }) as SessionSummary;
const none: (string | null)[] = [null, null];

test("une session jamais croisée est tenue pour lue : pas de flot de points au premier lancement", () => {
  const seen = see({}, [s("a"), s("b", "running")], none);
  assert.deepEqual(seen, { a: "idle", b: "busy" });
  assert.equal(unread(s("a"), seen, false), false);
});

test("finie pendant qu'on ne la regarde pas : point bleu, éteint à l'ouverture", () => {
  let seen: Seen = see({}, [s("a", "running")], none);
  seen = see(seen, [s("a", "idle")], none);
  assert.equal(unread(s("a"), seen, false), true);
  assert.equal(unread(s("a"), seen, true), false, "regardée, elle n'a rien de neuf");
  seen = see(seen, [s("a")], ["a", null]);
  assert.equal(unread(s("a"), seen, false), false);
});

test("lue sur un autre appareil : le point s'éteint ici aussi", () => {
  let seen: Seen = see({}, [s("a", "running")], none);
  seen = see(seen, [s("a", "idle", 4)], none);
  assert.equal(unread(s("a", "idle", 4), seen, false), true);
  seen = see(seen, [{ ...s("a", "idle", 4), readSeq: 4 }], none);
  assert.equal(unread(s("a", "idle", 4), seen, false), false);
  // Du travail neuf depuis cette lecture : le point revient.
  seen = see(seen, [{ ...s("a", "running", 5), readSeq: 4 }], none);
  seen = see(seen, [{ ...s("a", "idle", 9), readSeq: 4 }], none);
  assert.equal(unread(s("a", "idle", 9), seen, false), true);
});

test("finie sous les yeux : pas de point", () => {
  let seen: Seen = see({}, [s("a", "running")], ["a", null]);
  seen = see(seen, [s("a")], ["a", null]);
  seen = see(seen, [s("a")], none);
  assert.equal(unread(s("a"), seen, false), false);
});

test("le fil avance sans travail (réglage, usage, titre) : le point ne s'allume pas", () => {
  let seen: Seen = see({}, [s("a", "idle", 10)], none);
  seen = see(seen, [s("a", "idle", 14)], none);
  assert.equal(unread(s("a", "idle", 14), seen, false), false);
});

test("du nouveau, puis un autre travail : l'anneau parle, puis le point revient", () => {
  let seen: Seen = { a: "new" };
  seen = see(seen, [s("a", "running")], none);
  assert.equal(unread(s("a", "running"), seen, false), false);
  seen = see(seen, [s("a")], none);
  assert.equal(unread(s("a"), seen, false), true);
});

test("l'ancien compteur gardé sur l'appareil vaut « lu »", () => {
  const seen = see({ a: 12 }, [s("a")], none);
  assert.deepEqual(seen, { a: "idle" });
  assert.equal(unread(s("a"), seen, false), false);
});

test("rien de changé : le même objet, rien à garder", () => {
  const seen: Seen = { a: "idle" };
  assert.equal(see(seen, [s("a", "idle", 12)], none), seen);
  assert.equal(see(seen, [s("a")], ["a", null]), seen);
});
