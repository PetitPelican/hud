// Une commande proposée au fil, lancée dans le terminal : ce qui part au shell.
import assert from "node:assert/strict";
import { test } from "node:test";
import { commandFamily, commandKeys } from "../src/lib/term.ts";

test("un bloc ne se lance que dans le shell pour lequel il est écrit", () => {
  assert.equal(commandFamily("hljs language-powershell"), "powershell");
  assert.equal(commandFamily("language-pwsh"), "powershell");
  assert.equal(commandFamily("language-bash"), "posix");
  assert.equal(commandFamily("language-sh"), "posix");
  assert.equal(commandFamily("language-cmd"), "cmd");
  // Invites et sorties mêlées, ou pas une commande : jamais lancés.
  assert.equal(commandFamily("language-console"), null);
  assert.equal(commandFamily("language-terminal"), null);
  assert.equal(commandFamily("language-ts"), null);
  assert.equal(commandFamily(""), null);
});

test("une commande part ligne à ligne, chacune validée, sans ligne vide en trop", () => {
  assert.equal(commandKeys("git status"), "git status\r");
  assert.equal(commandKeys("git status\n"), "git status\r");
  assert.equal(commandKeys("cd x\r\nls\n\n"), "cd x\rls\r");
  assert.equal(commandKeys('$env:A="1"; & "C:\\outil.cmd" auth'), '$env:A="1"; & "C:\\outil.cmd" auth\r');
});

// Les couleurs du terminal : seize teintes douces, lisibles sur le fond du thème.
import { ANSI_NAMES, ansiPalette } from "../src/lib/term.ts";

function lum(hex: string): number {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0]! + 0.7152 * c[1]! + 0.0722 * c[2]!;
}
const contrast = (a: string, b: string) => {
  const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m);
  return (x! + 0.05) / (y! + 0.05);
};

test("le terminal a ses seize couleurs, en clair comme en sombre", () => {
  for (const dark of [true, false]) {
    const p = ansiPalette(dark);
    assert.deepEqual(Object.keys(p).sort(), [...ANSI_NAMES].sort());
    for (const v of Object.values(p)) assert.match(v, /^#[0-9a-f]{6}$/);
  }
});

test("les couleurs écrites par les programmes se lisent sur le fond du terminal", () => {
  const bg = { dark: "#191918", light: "#faf9f5" }; // le fond du terminal : celui de la page, comme dans l'app Claude
  for (const dark of [true, false]) {
    const p = ansiPalette(dark);
    for (const name of ANSI_NAMES) {
      if (name === "black" && dark) continue; // le noir sur fond sombre est un fond, pas un texte
      if (name === "brightWhite" && !dark) continue;
      const c = contrast(p[name], dark ? bg.dark : bg.light);
      assert.ok(c >= 4.5, `${dark ? "sombre" : "clair"} ${name} : ${c.toFixed(2)}`);
    }
  }
});
