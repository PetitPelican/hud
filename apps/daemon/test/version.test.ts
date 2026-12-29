import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const lire = (f: string) => readFileSync(new URL("../../../" + f, import.meta.url), "utf8");
const version = JSON.parse(lire("package.json")).version as string;

test("HUD porte un seul numéro de version, noté dans le journal des versions", () => {
  for (const p of ["apps/daemon", "apps/web", "apps/desktop", "packages/protocol"]) assert.equal(JSON.parse(lire(p + "/package.json")).version, version, p);
  assert.match(lire("apps/ios/Config.xcconfig"), new RegExp(`^MARKETING_VERSION = ${version.replaceAll(".", "\\.")}$`, "m"));
  assert.doesNotMatch(lire("apps/ios/project.yml"), /MARKETING_VERSION:/, "le projet iOS écraserait le numéro");
  assert.ok(lire("CHANGELOG.md").includes(`## ${version} `), "rien n'est noté pour " + version);
});
