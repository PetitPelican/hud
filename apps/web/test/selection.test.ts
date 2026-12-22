// Plusieurs sessions à la fois : Ctrl ajoute, Maj étend, un clic simple vide.
import assert from "node:assert/strict";
import { test } from "node:test";
import { common, how, mothersFor, pick, type Pick } from "../src/lib/selection.ts";

const order = ["a", "b", "c", "d", "e"];
const vide: Pick = { sel: [], anchor: null };

test("le clic se lit comme dans l'Explorateur : Maj étend, Ctrl ou Cmd ajoute, sinon simple", () => {
  assert.equal(how({ shiftKey: true, ctrlKey: true }), "range");
  assert.equal(how({ ctrlKey: true }), "toggle");
  assert.equal(how({ metaKey: true }), "toggle");
  assert.equal(how({}), "one");
});

test("Ctrl : on part de la session ouverte, on ajoute, on retire", () => {
  let p = pick(vide, "c", "toggle", order, "a");
  assert.deepEqual(p.sel, ["a", "c"]);
  p = pick(p, "e", "toggle", order, "a");
  assert.deepEqual(p.sel, ["a", "c", "e"]);
  p = pick(p, "c", "toggle", order, "a");
  assert.deepEqual(p.sel, ["a", "e"]);
  assert.deepEqual(pick(vide, "a", "toggle", order, "a").sel, ["a"]); // Ctrl sur la session ouverte : elle seule
});

test("Maj : toutes les lignes entre la dernière cliquée et celle-ci, dans l'ordre de la liste", () => {
  assert.deepEqual(pick(vide, "d", "range", order, "b").sel, ["b", "c", "d"]);
  assert.deepEqual(pick(vide, "a", "range", order, "c").sel, ["a", "b", "c"]);
  let p = pick(vide, "e", "toggle", order, "a"); // a, e
  p = pick(p, "c", "toggle", order, "a"); // a, e, c ; ancre c
  p = pick(p, "d", "range", order, "a"); // garde a et e, prend c..d
  assert.deepEqual(new Set(p.sel), new Set(["a", "e", "c", "d"]));
});

test("un clic simple vide la sélection", () => {
  assert.deepEqual(pick({ sel: ["a", "b"], anchor: "b" }, "c", "one", order, "a"), { sel: [], anchor: "c" });
});

test("la valeur commune, ou « mixed » quand elles diffèrent", () => {
  assert.equal(common(["x", "x"]), "x");
  assert.equal(common(["x", null]), "mixed");
  assert.equal(common([]), undefined);
});

test("les mères possibles : ni une session choisie, ni l'une de leurs filles", () => {
  const all = [
    { id: "cto", parentId: null },
    { id: "qa", parentId: null },
    { id: "po", parentId: "qa" },
    { id: "ops", parentId: "qa" },
    { id: "x", parentId: "po" },
  ];
  assert.deepEqual(mothersFor(all, ["qa"]).map((s) => s.id), ["cto"]);
  assert.deepEqual(mothersFor(all, ["po", "ops"]).map((s) => s.id), ["cto", "qa"]);
});
