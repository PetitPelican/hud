// Les messages écrits sans réseau : gardés, rendus dans l'ordre, chacun à son poste.
import assert from "node:assert/strict";
import { test } from "node:test";
import { hold, load, pendingFor, save, type Envoi } from "../src/lib/outbox.ts";

const envoi = (clientId: string, sessionId: string, host: string | null = null): Envoi => ({ type: "prompt", sessionId, text: clientId, images: [], clientId, host, at: 1 });

test("un envoi gardé se relit après la fermeture de la page, et se montre dans sa session et son poste", () => {
  const disk = new Map<string, string>();
  const storage = { getItem: (k: string) => disk.get(k) ?? null, setItem: (k: string, v: string) => void disk.set(k, v), removeItem: (k: string) => void disk.delete(k) };
  const box = new Map<string, Envoi>();
  hold(box, envoi("un", "a"));
  hold(box, envoi("deux", "a"));
  hold(box, envoi("trois", "a", "poste"));
  save(box, storage);
  const back = load(storage);
  assert.deepEqual(pendingFor(back, "a", null).map((e) => e.clientId), ["un", "deux"]);
  assert.deepEqual(pendingFor(back, "a", "poste").map((e) => e.clientId), ["trois"]);
  assert.deepEqual(load({ ...storage, getItem: () => "{ abîmé" }).size, 0);
});
