// Le geste affiché ne clignote pas, même quand l'agent enchaîne.
import assert from "node:assert/strict";
import { test } from "node:test";
import { attendre, BREF_MS, TENUE_MS } from "../src/lib/geste-calme.ts";

/** Rejoue la règle : chaque geste voulu relance l'attente ; rend les gestes affichés et leur instant. */
function jouer(gestes: [number, string][], fin: number): [number, string][] {
  const vus: [number, string][] = [[0, "think"]];
  gestes.forEach(([t, g], i) => {
    const [depuis, affiche] = vus.at(-1)!;
    const quand = t + attendre(t - depuis);
    if (g !== affiche && quand <= (gestes[i + 1]?.[0] ?? fin)) vus.push([quand, g]);
  });
  return vus;
}

test("dix gestes à la seconde : rien ne bouge, puis le dernier s'affiche", () => {
  const rafale = Array.from({ length: 50 }, (_, i): [number, string] => [i * 100, i % 2 ? "read" : "execute"]);
  assert.deepEqual(jouer([...rafale, [5000, "fetch"]], 9000), [[0, "think"], [5000 + BREF_MS, "fetch"]]);
});

test("un geste montré reste au moins cinq secondes", () => {
  const vus = jouer([[6000, "read"], [7500, "execute"], [20_000, "search"]], 40_000);
  assert.deepEqual(vus.map(([, g]) => g), ["think", "read", "execute", "search"]);
  for (let i = 2; i < vus.length; i++) assert.ok(vus[i]![0] - vus[i - 1]![0] >= TENUE_MS);
});
