// Deux sessions côte à côte : qui est où après chaque geste, et quels fils l'écran suit.
import assert from "node:assert/strict";
import { test } from "node:test";
import { dropPane, openBeside, selectPane, subscriptions, watched } from "../src/lib/panes.ts";

test("ouvrir à côté : la principale reste, l'autre vient à côté — jamais elle-même, jamais à côté de rien", () => {
  assert.deepEqual(openBeside({ active: "a", split: null }, "b"), { active: "a", split: "b" });
  assert.deepEqual(openBeside({ active: "a", split: "b" }, "c"), { active: "a", split: "c" });
  const p = { active: "a", split: "b" };
  assert.equal(openBeside(p, "a"), p);
  assert.deepEqual(openBeside({ active: null, split: null }, "b"), { active: "b", split: null });
});

test("choisir la session d'à côté échange les places ; en choisir une autre garde celle d'à côté", () => {
  assert.deepEqual(selectPane({ active: "a", split: "b" }, "b"), { active: "b", split: "a" });
  assert.deepEqual(selectPane({ active: "a", split: "b" }, "c"), { active: "c", split: "b" });
  assert.deepEqual(selectPane({ active: "a", split: null }, "c"), { active: "c", split: null });
  // Une nouvelle session (rien de choisi) : celle d'à côté reste en vue.
  assert.deepEqual(selectPane({ active: "a", split: "b" }, null), { active: null, split: "b" });
  // Depuis une nouvelle session, choisir celle d'à côté ne laisse pas un côté vide.
  assert.deepEqual(selectPane({ active: null, split: "b" }, "b"), { active: "b", split: null });
});

test("une session supprimée libère sa place ; celle d'à côté devient la principale", () => {
  assert.deepEqual(dropPane({ active: "a", split: "b" }, "b"), { active: "a", split: null });
  assert.deepEqual(dropPane({ active: "a", split: "b" }, "a"), { active: "b", split: null });
  assert.deepEqual(dropPane({ active: "a", split: null }, "a"), { active: null, split: null });
  const p = { active: "a", split: "b" };
  assert.equal(dropPane(p, "c"), p);
});

test("l'écran suit les deux fils, et ne quitte que celui qu'il ne montre plus", () => {
  assert.deepEqual(watched({ active: "a", split: "b" }), ["a", "b"]);
  assert.deepEqual(watched({ active: null, split: "b" }), ["b"]);
  assert.deepEqual(watched({ active: null, split: null }), []);
  assert.deepEqual(subscriptions({ active: "a", split: null }, { active: "a", split: "b" }), { leave: [], join: ["b"] });
  assert.deepEqual(subscriptions({ active: "a", split: "b" }, { active: "b", split: "a" }), { leave: [], join: [] }); // un échange ne coupe rien
  assert.deepEqual(subscriptions({ active: "a", split: "b" }, { active: "c", split: "b" }), { leave: ["a"], join: ["c"] });
  assert.deepEqual(subscriptions({ active: "a", split: "b" }, { active: "a", split: null }), { leave: ["b"], join: [] });
});
