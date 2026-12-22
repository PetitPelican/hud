import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { nextRevealLength } from "../src/lib/stream.ts";

describe("lissage du streaming (nextRevealLength)", () => {
  it("termine immédiatement quand le retard est minuscule (<= 3 caractères)", () => {
    assert.equal(nextRevealLength(0, 3, "abc"), 3);
    assert.equal(nextRevealLength(5, 7, "abcdefg"), 7);
    assert.equal(nextRevealLength(7, 7, "abcdefg"), 7);
  });

  it("progresse de façon fluide sur un gros paquet sans jamais dépasser la cible", () => {
    const text = "Bonjour Alice, voici une réponse longue qui arrive en un seul bloc réseau pour tester le lissage.";
    let pos = 0;
    let frames = 0;
    while (pos < text.length && frames < 100) {
      const next = nextRevealLength(pos, text.length, text);
      assert.ok(next > pos, "doit toujours avancer");
      assert.ok(next <= text.length, "ne doit jamais dépasser la cible");
      pos = next;
      frames++;
    }
    assert.equal(pos, text.length);
    assert.ok(frames >= 3 && frames <= 25, `nombre de trames attendu raisonnable, reçu ${frames}`);
  });

  it("gère un raccourcissement de texte (nouveau message)", () => {
    assert.equal(nextRevealLength(50, 10, "court text"), 10);
  });
});
