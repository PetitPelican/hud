// Ce que le harnais demande au poste : Python absent, trop ancien, muet, Git absent, tout présent.
import assert from "node:assert/strict";
import { test } from "node:test";
import { lirePrerequis, type Sondes } from "../src/prerequis.ts";

const poste = (python: string | null, version: string | null, git = true): Sondes => ({
  python: () => python,
  git: () => (git ? "git" : null),
  version: async () => version,
});

test("tout présent", async () => {
  assert.deepEqual(await lirePrerequis(poste("py", "3.9")), { python: { etat: "ok", version: "3.9" }, git: "ok" });
  assert.equal((await lirePrerequis(poste("py", "3.14"))).python.etat, "ok");
});

test("Python absent, trop ancien, ou qui ne répond pas", async () => {
  assert.deepEqual((await lirePrerequis(poste(null, null))).python, { etat: "absent", version: null });
  assert.deepEqual((await lirePrerequis(poste("py", "3.8"))).python, { etat: "ancien", version: "3.8" });
  assert.equal((await lirePrerequis(poste("py", "2.7"))).python.etat, "ancien");
  assert.equal((await lirePrerequis(poste("py", null))).python.etat, "muet");
});

test("Git absent", async () => {
  assert.deepEqual(await lirePrerequis(poste("py", "3.12", false)), { python: { etat: "ok", version: "3.12" }, git: "absent" });
});
