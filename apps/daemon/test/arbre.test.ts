// Audit du CTO, 22/12 : un agent arrêté par `kill()` laissait ses propres enfants tourner (orphelins).
// Sous Windows, un agent lancé par un raccourci `.cmd` passe par cmd.exe : `kill()` n'arrête que cmd.exe.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { test } from "node:test";
import { descendance, tuerArbre } from "../src/arbre.ts";

const vivant = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

test("arrêter un processus arrête aussi ses enfants", { skip: process.platform !== "win32" && "cmd.exe : Windows seulement" }, async () => {
  const petitCode = `console.log(process.pid); setTimeout(() => {}, 60000)`;
  const parent = spawn("cmd.exe", ["/d", "/s", "/c", `""${process.execPath}" -e "${petitCode}""`], { stdio: ["ignore", "pipe", "ignore"], windowsVerbatimArguments: true, windowsHide: true });
  const petit = await new Promise<number>((r) => parent.stdout!.once("data", (d) => r(Number(String(d).trim()))));
  try {
    assert.ok(vivant(petit));
    await tuerArbre(parent);
    for (let i = 0; i < 50 && (vivant(petit) || vivant(parent.pid!)); i++) await new Promise((r) => setTimeout(r, 100));
    assert.equal(vivant(parent.pid!), false, "le parent");
    assert.equal(vivant(petit), false, "le petit-enfant");
  } finally {
    if (vivant(petit)) process.kill(petit);
  }
});

test("la descendance se lit dans la liste du système (Mac et Linux), sans tourner en rond", () => {
  const ps = "    1     0\n   10     1\n   11    10\n   12    10\n   13    12\n   99     1\n    0     0\n";
  assert.deepEqual(descendance(ps, 10), [11, 12, 13]);
  assert.deepEqual(descendance(ps, 99), []);
  assert.deepEqual(descendance("5 6\n6 5\n", 5), [6]);
  assert.deepEqual(descendance("", 10), []);
});
