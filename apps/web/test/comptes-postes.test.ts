// Le compte principal porte le même identifiant sur chaque poste : un relevé arrivé après un changement de poste ne doit rien y écrire.
import { test } from "node:test";
import assert from "node:assert/strict";
import type { Usage } from "../../../packages/protocol/src/index.ts";
import { useStore } from "../src/lib/store.ts";

const releve = (used: number): Usage => ({ available: true, reason: null, plan: null, checkedAt: 1, accountId: "claude-default", limits: [{ name: "Session", window: "session", used, resetsAt: null }] }) as Usage;
const active = { claude: "claude-default", antigravity: "antigravity-default", opencode: "opencode-default" };
const profil = { id: "claude-default", provider: "claude" as const, label: "Perso", configDir: null, agyAccount: null, createdAt: 0 };

const gestes: [string, () => Promise<unknown>][] = [
  ["le relevé général", () => useStore.getState().loadUsage(true)],
  ["le relevé d'un compte", () => useStore.getState().probeAccountProfileUsage("claude-default")],
  ["la liste des comptes", () => useStore.getState().loadAccountProfiles()],
];
for (const [nom, geste] of gestes)
  test(`parti d'un poste, arrivé sur un autre : ${nom} ne touche pas les chiffres du poste ouvert`, async () => {
    const vrai = globalThis.fetch;
    let repondre = () => {};
    const u = releve(60);
    globalThis.fetch = (() => new Promise((ok) => (repondre = () => ok(new Response(JSON.stringify({ providers: { claude: u }, usage: u, usages: { "claude-default": u }, active, profiles: [profil] })))))) as typeof fetch;
    const poser = () => useStore.setState({ usage: releve(9), usages: { claude: releve(9) }, accountProfiles: { active, profiles: [profil], usages: { "claude-default": releve(9) } } });
    const lus = () => [useStore.getState().usage?.limits[0]?.used, useStore.getState().accountProfiles?.usages["claude-default"]?.limits[0]?.used];
    try {
      useStore.setState({ activeHostId: null });
      poser();
      let fini = geste();
      useStore.setState({ activeHostId: "autre" });
      repondre();
      await fini;
      assert.deepEqual(lus(), [9, 9]);
      // Sans changement de poste, le relevé se range bien.
      fini = geste();
      repondre();
      await fini;
      assert.equal(lus()[1], 60);
    } finally {
      globalThis.fetch = vrai;
      useStore.setState({ activeHostId: null });
    }
  });
