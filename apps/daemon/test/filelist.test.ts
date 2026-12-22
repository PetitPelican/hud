import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { listTree } from "../src/filelist.ts";

test("listTree trie dossiers avant fichiers, masque les secrets, grise node_modules et bloque hors dossier", () => {
  const dir = mkdtempSync(join(tmpdir(), "hud-tree-"));
  try {
    mkdirSync(join(dir, "src"), { recursive: true });
    mkdirSync(join(dir, "node_modules", "pkg"), { recursive: true });
    mkdirSync(join(dir, ".git"), { recursive: true });
    writeFileSync(join(dir, "README.md"), "# doc\n");
    writeFileSync(join(dir, ".env"), "SECRET=1\n");
    writeFileSync(join(dir, "src", "index.ts"), "export const a = 1;\n");

    const root = listTree(dir);
    assert.deepEqual(
      root.map((e) => [e.name, e.kind, Boolean(e.dimmed)]),
      [
        ["node_modules", "dir", true],
        ["src", "dir", false],
        ["README.md", "file", false],
      ],
    );
    assert.ok(!root.some((e) => e.name === ".env"), ".env ne doit jamais apparaître");
    assert.ok(!root.some((e) => e.name === ".git"), ".git ne doit pas apparaître");

    const sub = listTree(dir, "src");
    assert.deepEqual(
      sub.map((e) => e.path),
      ["src/index.ts"],
    );

    assert.throws(() => listTree(dir, "../"), /hors du dossier/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// Audit du CTO, 22/12 : une jonction posée dans le dossier de la session menait ailleurs sur le disque.
test("listTree ne suit pas une jonction qui sort du dossier de la session", () => {
  const base = mkdtempSync(join(tmpdir(), "cockpit-jonction-"));
  try {
    const projet = join(base, "projet");
    const dehors = join(base, "dehors");
    mkdirSync(projet);
    mkdirSync(dehors);
    writeFileSync(join(dehors, "prive.txt"), "x");
    symlinkSync(dehors, join(projet, "porte"), "junction");
    assert.throws(() => listTree(projet, "porte"), /hors du dossier/);
    assert.equal(listTree(projet).some((e) => e.name === "porte"), false);
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});
