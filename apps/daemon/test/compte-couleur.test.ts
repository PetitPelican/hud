// La couleur choisie pour un compte : gardée d'une lecture à l'autre, rendue à l'automatique sur demande.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { AccountProfileStore } from "../src/accountProfiles.ts";

test("la couleur choisie d'un compte, le principal compris, se garde et se retire", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "hud-teinte-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const ouvre = () => new AccountProfileStore(dir, () => [], () => null);
  ouvre().colorer("claude-default", 3);
  assert.equal(ouvre().get("claude-default")!.teinte, 3);
  ouvre().renommer("claude-default", "Bureau");
  assert.equal(ouvre().get("claude-default")!.teinte, 3);
  for (const t of [0, 7, 1.5]) assert.throws(() => ouvre().colorer("claude-default", t), /couleur inconnue/);
  assert.throws(() => ouvre().colorer("personne", 1), /compte inconnu/);
  ouvre().colorer("claude-default", null);
  assert.equal(ouvre().get("claude-default")!.teinte, undefined);
});
