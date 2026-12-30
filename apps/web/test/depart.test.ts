// Le modèle et le mode de départ d'un agent, et la file des vérifications lancées depuis l'Entretien.
import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { modeKey } from "../src/lib/comfort.ts";
import { useStore } from "../src/lib/store.ts";

const vrai = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = vrai;
});
type Appel = { url: string; methode: string; corps: Record<string, unknown> | null };
const intercepte = (repond: (a: Appel) => unknown): Appel[] => {
  const appels: Appel[] = [];
  globalThis.fetch = (async (url: unknown, init?: RequestInit) => {
    const a = { url: String(url), methode: init?.method ?? "GET", corps: init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : null };
    appels.push(a);
    return new Response(JSON.stringify(repond(a)), { headers: { "content-type": "application/json" } });
  }) as typeof fetch;
  return appels;
};

test("un choix de départ se garde par service et par dossier ; « Automatique » le rend au service", () => {
  const { choisirDepart } = useStore.getState();
  choisirDepart("claude", "C:/w/Nova", { model: "opus", mode: "plan" });
  choisirDepart("antigravity", "C:/w/Nova", { model: "autre" });
  const cle = modeKey("claude", "C:/w/Nova");
  assert.equal(useStore.getState().modeles[cle], "opus");
  assert.equal(useStore.getState().modes[cle], "plan");
  choisirDepart("claude", "C:/w/Nova", { model: null });
  assert.equal(cle in useStore.getState().modeles, false);
  assert.equal(useStore.getState().modes[cle], "plan", "l'autre réglage ne bouge pas");
  assert.equal(useStore.getState().modeles[modeKey("antigravity", "C:/w/Nova")], "autre");
});

test("la session ouverte pour un agent part avec ses choix, et sans eux quand il n'en a pas", async () => {
  useStore.getState().choisirDepart("claude", "C:/w/Atlas", { model: "sonnet", mode: null });
  const appels = intercepte(() => ({ error: "arrêt voulu" }));
  await useStore.getState().openAgentSession("C:/w/Atlas", "claude", "Atlas");
  await useStore.getState().openAgentSession("C:/w/Neuf", "claude", "Neuf");
  const crees = appels.filter((a) => a.methode === "POST" && a.url.endsWith("/api/sessions")).map((a) => a.corps);
  assert.deepEqual(crees, [
    { provider: "claude", cwd: "C:/w/Atlas", model: "sonnet", title: "Atlas" },
    { provider: "claude", cwd: "C:/w/Neuf", title: "Neuf" },
  ]);
});

test("« Tout vérifier » : l'une après l'autre, une seule file, et l'échec d'une n'arrête pas les autres", async () => {
  let enCours = 0;
  let max = 0;
  const lancees: string[] = [];
  useStore.setState({
    lancerVerification: async (nom) => {
      enCours++;
      max = Math.max(max, enCours);
      lancees.push(nom);
      await new Promise((r) => setTimeout(r, 5));
      enCours--;
      return nom === "b" ? { ok: false as const, error: "trop long" } : { ok: true as const };
    },
    loadMonitoring: async () => ({}) as never,
    loadSante: async () => (lancees.push("santé"), {}) as never,
  } as never);
  const file = useStore.getState().verifier(["a", "b", "c"], true);
  assert.deepEqual(useStore.getState().verification, { noms: ["a", "b", "c"], fait: 0, total: 4 });
  await useStore.getState().verifier(["d"]);
  await file;
  assert.deepEqual(lancees, ["a", "b", "c", "santé"]);
  assert.equal(max, 1);
  assert.equal(useStore.getState().verification, null);
  assert.deepEqual(useStore.getState().verifErreurs, { b: "trop long" });
});
