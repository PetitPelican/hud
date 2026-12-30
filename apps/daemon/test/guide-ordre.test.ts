// Les pages du guide suivent le tableau de son README, pas leur numéro.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { lireGuide } from "../src/aide-lecture.ts";

test("l'ordre du tableau, et une page absente du tableau à la fin", () => {
  const dir = mkdtempSync(join(tmpdir(), "guide-"));
  try {
    mkdirSync(join(dir, "aide"));
    writeFileSync(join(dir, "aide", "agent.md"), "notice\n---\nrôle");
    writeFileSync(join(dir, "aide", "elements.json"), "[]");
    writeFileSync(join(dir, "aide", "ecrans.json"), "[]");
    for (const id of ["01", "02", "03", "18"]) writeFileSync(join(dir, `${id}-p.md`), `# Page ${id}`);
    writeFileSync(join(dir, "README.md"), "| Page | Elle répond à |\n|---|---|\n| [A](01-p.md) | a |\n| [C](18-p.md) | c |\n| [B](03-p.md) | b |\n");
    assert.deepEqual(lireGuide(dir).pages.map((p) => p.id), ["01", "18", "03", "02"]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
