// À quoi va chaque jeton : la nature d'une commande, et le partage d'un appel entre ce qu'il lit et ce qu'il écrit.
import assert from "node:assert/strict";
import { appendFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { lireAppels } from "../src/journaux-conso.ts";
import { natureOutil } from "../src/nature-conso.ts";
import { consoAgents, Periodes } from "../src/qui-consomme.ts";
import { Store } from "../src/store.ts";

const NOW = new Date(2026, 11, 31, 14, 0).getTime();
type Outil = { nom: string; entree?: object };
/** Un appel tel que Claude Code l'écrit : une ligne par outil, la consommation redite sur chacune. */
const appel = (id: string, u: { lu?: number; ecrit?: number; relus?: number }, ...outils: Outil[]) =>
  (outils.length ? outils : [null])
    .map((o, i) =>
      JSON.stringify({
        type: "assistant",
        timestamp: new Date(NOW - 1000).toISOString(),
        requestId: id,
        message: { id, usage: { input_tokens: 0, cache_creation_input_tokens: u.lu ?? 0, output_tokens: u.ecrit ?? 0, cache_read_input_tokens: u.relus ?? 0 }, content: [o ? { type: "tool_use", id: `${id}-${i}`, name: o.nom, input: o.entree ?? {} } : { type: "text", text: "Voilà." }] },
      }) + "\n",
    )
    .join("");
const dossier = (t: { after: (f: () => void) => void }) => {
  const d = mkdtempSync(join(tmpdir(), "hud-natures-"));
  t.after(() => rmSync(d, { recursive: true, force: true }));
  mkdirSync(join(d, "p"));
  return d;
};
const natures = async (d: string) => (await lireAppels([d], NOW - 3_600_000, NOW)).flatMap((c) => c.appels.map((a) => a.natures));

test("la nature d'une commande se lit dans la commande", () => {
  const c = (command: string) => natureOutil("Bash", { command });
  for (const x of ["npm test", "cd a && node --test b.ts", "npx tsc --noEmit", "npm run app:build", "bash /x/suite.sh", "pytest -q", "xcodebuild test"]) assert.equal(c(x), "essais", x);
  for (const x of ["git commit -m x", "git status", "cd a; git -C b push", "gh pr list"]) assert.equal(c(x), "git", x);
  for (const x of ["cat > a.txt <<'F'\nnpm test\nF", "sed -i s/a/b/ f", "echo a > b"]) assert.equal(c(x), "ecrire", x);
  for (const x of ["grep -n a b", "cat a | head", "ls 2>/dev/null", "sed -n 1,4p f 2>&1"]) assert.equal(c(x), "lire", x);
  assert.equal(c("curl -s https://exemple.invalid"), "web");
  assert.equal(c("sleep 3"), "autres");
  assert.equal(natureOutil("PowerShell", { command: "Get-Content a" }), "lire");
  assert.equal(natureOutil("mcp__base__lire", {}), "branches");
  assert.equal(natureOutil("Agent", {}), "sousAgents");
  assert.equal(natureOutil("Bash", null), "autres");
});

test("l'écrit va à l'outil appelé, le lu à celui dont le résultat arrive, et rien ne se perd", async (t) => {
  const d = dossier(t);
  writeFileSync(join(d, "p", "c.jsonl"), appel("1", { lu: 1000, ecrit: 10 }, { nom: "Read" }) + appel("2", { lu: 500, ecrit: 40, relus: 1000 }, { nom: "Edit" }, { nom: "Bash", entree: { command: "npm test" } }) + appel("3", { lu: 300, ecrit: 5, relus: 1500 }));
  assert.deepEqual(await natures(d), [
    { messages: 1000, lire: 10 },
    { lire: 500, ecrire: 20, essais: 20 },
    { ecrire: 150, essais: 150, messages: 5 },
  ]);
});

test("la conversation sortie du cache se compte à part, pas sur l'outil d'avant", async (t) => {
  const d = dossier(t);
  writeFileSync(join(d, "p", "c.jsonl"), appel("1", { lu: 100_000 }, { nom: "Read" }) + appel("2", { lu: 100_700, ecrit: 0, relus: 0 }));
  assert.deepEqual((await natures(d))[1], { recharge: 100_000, lire: 700 });
});

test("un journal lu en plusieurs fois donne le même partage", async (t) => {
  const d = dossier(t);
  const f = join(d, "p", "c.jsonl");
  const [un, deux] = [appel("1", { lu: 1000, ecrit: 10 }, { nom: "Read" }), appel("2", { lu: 500, ecrit: 40, relus: 1000 }, { nom: "Edit" }, { nom: "Write" })];
  writeFileSync(f, un + deux.split("\n")[0]);
  await natures(d);
  appendFileSync(f, deux.slice(deux.indexOf("\n")));
  assert.deepEqual(await natures(d), [{ messages: 1000, lire: 10 }, { lire: 500, ecrire: 40 }]);
});

test("chaque agent Claude porte ses natures, sous-agents compris ; un autre moteur n'en dit rien", async (t) => {
  const d = dossier(t);
  const store = new Store(":memory:");
  t.after(() => store.close());
  store.createSession({ id: "cto", provider: "claude", providerSessionId: "conv", cwd: d, title: "CTO" } as never);
  store.createSession({ id: "veille", provider: "opencode", providerSessionId: null, cwd: d, title: "Veille" } as never);
  mkdirSync(join(d, "p", "conv", "subagents"), { recursive: true });
  writeFileSync(join(d, "p", "conv.jsonl"), appel("1", { lu: 100, ecrit: 10 }, { nom: "Read" }));
  writeFileSync(join(d, "p", "conv", "subagents", "s.jsonl"), appel("2", { ecrit: 30 }, { nom: "WebSearch" }));
  t.mock.timers.enable({ apis: ["Date"], now: NOW - 1000 });
  store.appendEvent("veille", "opencode", "turn_complete", { stopReason: "end_turn", usage: { inputTokens: 20, outputTokens: 5 } });
  const { lignes } = await consoAgents({ store, periodes: new Periodes(store, () => NOW), racines: [d], comptes: [], now: NOW }, "5h");
  assert.deepEqual(lignes.map((l) => [l.titre, l.natures]), [["CTO", { messages: 100, lire: 10, web: 30 }], ["Veille", undefined]]);
});
