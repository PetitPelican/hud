// Le glisser-déposer de la barre latérale : ce que chaque dépôt change.
import assert from "node:assert/strict";
import { test } from "node:test";
import { dropPatch, lineage, swap } from "../src/lib/glisser.ts";
import type { Section, SessionSummary } from "../../../packages/protocol/src/index.ts";

const S = (id: string, p: Partial<SessionSummary> = {}) => ({ id, kind: "code", sectionId: null, parentId: null, ...p }) as SessionSummary;
const mere = S("m", { sectionId: "k" });
const fille = S("f", { parentId: "m", sectionId: "k" });
const petite = S("p", { parentId: "f", sectionId: "k" });
const seule = S("s");
const conv = S("c", { kind: "chat" });
const ALL = [mere, fille, petite, seule, conv];

test("sur une section : elle y entre ; déjà dedans, rien", () => {
  assert.deepEqual(dropPatch("s", { kind: "section", id: "k" }, ALL), { sectionId: "k" });
  assert.equal(dropPatch("m", { kind: "section", id: "k" }, ALL), null);
});

test("sur Récents : elle sort de sa section ; déjà dehors, rien", () => {
  assert.deepEqual(dropPatch("f", { kind: "recents" }, ALL), { sectionId: null });
  assert.equal(dropPatch("s", { kind: "recents" }, ALL), null);
});

test("sur une session : elle devient sa fille et la suit dans sa section", () => {
  assert.deepEqual(dropPatch("s", { kind: "session", id: "m" }, ALL), { parentId: "m", sectionId: "k" });
  assert.deepEqual(dropPatch("p", { kind: "session", id: "m" }, ALL), { parentId: "m" });
  assert.deepEqual(dropPatch("m", { kind: "session", id: "s" }, ALL), { parentId: "s", sectionId: null });
  assert.equal(dropPatch("f", { kind: "session", id: "m" }, ALL), null, "déjà sa fille, dans sa section");
});

test("jamais de boucle, jamais de conversation", () => {
  assert.equal(dropPatch("m", { kind: "session", id: "m" }, ALL), null);
  assert.equal(dropPatch("m", { kind: "session", id: "p" }, ALL), null);
  assert.equal(dropPatch("c", { kind: "section", id: "k" }, ALL), null);
  assert.equal(dropPatch("s", { kind: "session", id: "c" }, ALL), null);
  assert.equal(dropPatch("inconnue", { kind: "recents" }, ALL), null);
  assert.deepEqual([...lineage("m", ALL)].sort(), ["f", "m", "p"]);
});

test("deux sections échangent leur place", () => {
  const secs = [{ id: "a", position: 0 }, { id: "b", position: 3 }] as Section[];
  assert.deepEqual(swap("a", "b", secs), [
    { id: "a", position: 3 },
    { id: "b", position: 0 },
  ]);
  assert.equal(swap("a", "a", secs), null);
  assert.equal(swap("a", "z", secs), null);
});
