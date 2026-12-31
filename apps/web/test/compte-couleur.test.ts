import { test } from "node:test";
import assert from "node:assert/strict";
import { comptesReunis, NOMS_TEINTES, TEINTES, teinteCompte } from "../src/lib/comptes.ts";

test("la couleur choisie l'emporte sur celle de la place, sur tous les postes", () => {
  const a = { id: "a", provider: "claude" as const, label: "Pro" };
  const b = { id: "b", provider: "claude" as const, label: "Perso", teinte: 5 };
  assert.equal(teinteCompte([a, b], "a"), "var(--compte-1)");
  assert.equal(teinteCompte([a, b], "b"), "var(--compte-5)");
  const r = comptesReunis([{ cle: "", profils: [a, { ...b, teinte: undefined }] }, { cle: "mac", profils: [b] }]);
  assert.deepEqual([r.rang.get("|a"), r.rang.get("|b"), r.rang.get("mac|b")], [0, 4, 4]);
  assert.equal(NOMS_TEINTES.length, TEINTES);
});
