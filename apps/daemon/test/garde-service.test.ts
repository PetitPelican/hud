// Audit du CTO, 22/12 : une exception imprévue tuait le service et tous ses agents, sans une ligne de journal.
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { test } from "node:test";
import { garderLeService } from "../src/garde-service.ts";

test("une promesse rejetée sans preneur est écrite au journal, et le service continue", () => {
  const proc = new EventEmitter(); // le vrai `process` est tenu par le lanceur d'essais
  const lignes: string[] = [];
  const arrets: number[] = [];
  const retirer = garderLeService({ log: (l) => lignes.push(l), arreter: (c) => void arrets.push(c), proc });
  try {
    proc.emit("unhandledRejection", new Error("relevé raté"), Promise.resolve());
    assert.equal(arrets.length, 0);
    assert.match(lignes.join("\n"), /promesse rejetée.*relevé raté/s);
  } finally {
    retirer();
  }
});

test("une exception imprévue est écrite au journal avec sa pile, puis le service s'arrête proprement (code 70)", () => {
  const proc = new EventEmitter(); // le vrai `process` est tenu par le lanceur d'essais
  const lignes: string[] = [];
  const arrets: number[] = [];
  const retirer = garderLeService({ log: (l) => lignes.push(l), arreter: (c) => void arrets.push(c), proc });
  try {
    proc.emit("uncaughtException", new Error("panne imprévue"), "uncaughtException");
    assert.deepEqual(arrets, [70]);
    assert.match(lignes.join("\n"), /exception imprévue.*panne imprévue.*at /s);
    // Une seconde panne pendant l'arrêt ne relance pas l'arrêt.
    proc.emit("uncaughtException", new Error("encore"), "uncaughtException");
    assert.deepEqual(arrets, [70]);
  } finally {
    retirer();
  }
});
