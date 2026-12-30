// Les conversations à part : leur ligne en bas de la barre, et le retour aux agents.
import assert from "node:assert/strict";
import { test } from "node:test";
import { estTravail, ONGLETS_TRAVAIL, phraseAttente, resumeConversations } from "../src/lib/conversations.ts";
import type { SessionSummary } from "../../../packages/protocol/src/index.ts";

const s = (id: string, over: Partial<SessionSummary>) => [id, { id, kind: "chat", status: "idle", archived: false, ...over } as SessionSummary] as const;

test("la ligne compte les conversations et celles qui attendent : ni le code, ni les archivées", () => {
  const sessions = Object.fromEntries([
    s("a", {}),
    s("b", { status: "waiting_permission" }),
    s("c", { status: "waiting_question" }),
    s("d", { status: "running" }),
    s("e", { status: "waiting_question", archived: true }),
    s("f", { kind: "code", status: "waiting_permission" }),
  ]);
  assert.deepEqual(resumeConversations(sessions), { total: 4, attente: 2 });
  assert.deepEqual(resumeConversations({}), { total: 0, attente: 0 });
  assert.equal(phraseAttente(1), "Une conversation t'attend");
  assert.equal(phraseAttente(2), "2 conversations t'attendent");
});

test("la pastille ne garde que Code, Pages, Atelier : on ne « revient » jamais aux conversations", () => {
  assert.deepEqual([...ONGLETS_TRAVAIL], ["code", "pages", "atelier"]);
  assert.equal(estTravail("chat"), false);
  assert.equal(estTravail("atelier"), true);
  assert.equal(estTravail(undefined), false);
});
