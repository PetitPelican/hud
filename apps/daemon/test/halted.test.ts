// « La session s'est arrêtée » : une erreur qui finit le tour le dit, un avertissement en route non.
import assert from "node:assert/strict";
import { test } from "node:test";
import { Store } from "../src/store.ts";

test("un avertissement en route ne dit pas la session arrêtée, et n'efface pas un arrêt d'avant", () => {
  const store = new Store(":memory:");
  store.createSession({ id: "s", provider: "claude", cwd: "projet", title: "s" });
  store.appendEvent("s", "claude", "user_message", { text: "va" });
  store.appendEvent("s", "claude", "error", { message: "Conversation neuve", enCours: true });
  assert.equal(store.halted("s"), undefined);
  store.appendEvent("s", "claude", "error", { message: "panne" });
  store.appendEvent("s", "claude", "error", { message: "Mode de départ gardé", enCours: true });
  assert.equal(store.halted("s"), "error");
  store.close();
});
