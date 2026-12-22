// Réécrire un fichier de réglages d'un autre programme (le settings.json de Claude) : jamais à moitié, et l'ancien
// gardé à côté (audit d'Archi, 22/12).
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { ecrireReglages } from "../src/atomique.ts";

const dir = mkdtempSync(join(tmpdir(), "cockpit-atomique-"));
after(() => rmSync(dir, { recursive: true, force: true }));

test("le fichier est remplacé d'un coup, l'ancien gardé à côté, aucun reste", () => {
  const f = join(dir, "settings.json");
  writeFileSync(f, '{"a":1}\n');
  ecrireReglages(f, '{"a":2}\n');
  assert.equal(readFileSync(f, "utf8"), '{"a":2}\n');
  assert.equal(readFileSync(f + ".hud-avant", "utf8"), '{"a":1}\n');
  assert.deepEqual(readdirSync(dir).sort(), ["settings.json", "settings.json.hud-avant"]);
});

test("un fichier absent est créé, sans copie d'avant", () => {
  const f = join(dir, "neuf", "settings.json");
  ecrireReglages(f, "{}\n");
  assert.equal(readFileSync(f, "utf8"), "{}\n");
  assert.equal(existsSync(f + ".hud-avant"), false);
});
