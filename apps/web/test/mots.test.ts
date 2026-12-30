// Le nombre et son mot accordé, partagés par le service, l'écran et l'app de bureau.
import assert from "node:assert/strict";
import { test } from "node:test";
import { pluriel } from "../../../packages/protocol/src/mots.ts";

test("zéro et un au singulier, le reste au pluriel, et un pluriel dit exprès", () => {
  assert.deepEqual([0, 1, 2].map((n) => pluriel(n, "session")), ["0 session", "1 session", "2 sessions"]);
  assert.equal(pluriel(3, "agent mesuré", "agents mesurés"), "3 agents mesurés");
});
