// Le nom de ce poste-ci : gardé d'une lecture à l'autre, et rendu à « Local » quand on le vide.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { HostStore } from "../src/hosts.ts";

test("le nom de ce poste se garde, se nettoie et se vide", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "hud-ici-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  assert.equal(new HostStore(dir).nomIci(), null);
  new HostStore(dir).nommerIci("  PC   bureau ");
  assert.equal(new HostStore(dir).nomIci(), "PC bureau");
  assert.deepEqual(new HostStore(dir).list(), []);
  new HostStore(dir).nommerIci("");
  assert.equal(new HostStore(dir).nomIci(), null);
});
