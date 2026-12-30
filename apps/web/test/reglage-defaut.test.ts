// Les réglages par défaut côté écran : les valeurs dites, le lot, la jauge, la reprise, et les dessins.
import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import type { ReglagesEtat } from "../../../packages/protocol/src/reglages.ts";
import { arc, etapesVues, poidsOutils } from "../src/lib/atelier-visuel.ts";
import { carteModeles, meilleurs } from "../src/lib/carte-modeles.ts";
import { modeKey } from "../src/lib/comfort.ts";
import { agentsDits, corpsLot, departsAReprendre, ditInactivite, ditJetons, jauge, LOT_VIDE, lotPret, modeleParDefaut, niveaux, niveauxReunis, optionsNombre, PLAFONDS, sousReglable } from "../src/lib/reglage-defaut.ts";
import { reprendreDeparts, useReglages } from "../src/lib/reglages-service.ts";
import { useStore, type BenchmarkEntry } from "../src/lib/store.ts";

const vrai = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = vrai;
});

const etat = {
  reglages: { defaut: { modele: null, effort: null, plafond: 300000, autocompact: true, inactivite: 50 }, roles: {}, sousAgents: {}, agents: {} },
  enService: { claude: { modele: { id: "opus", name: "Opus" } } },
  catalogue: {
    claude: {
      modeles: [{ id: "opus", name: "Opus" }, { id: "haiku", name: "Haiku" }],
      efforts: { opus: [{ id: "default", name: "Default" }, { id: "max", name: "Max" }, { id: "low", name: "Low" }], haiku: [] },
      sousAgents: { modele: true, effort: false },
    },
  },
  agents: [],
} as unknown as ReglagesEtat;

test("les valeurs se disent en clair, et un défaut jamais touché montre celui en service", () => {
  assert.deepEqual([ditJetons(null), ditJetons(250_000), ditJetons(1_000_000)], ["Maximum", "250 k", "1 M"]);
  assert.deepEqual([ditInactivite(null), ditInactivite(50), ditInactivite(120)], ["Jamais", "50 min", "2 h"]);
  assert.deepEqual(modeleParDefaut(etat, "claude"), { service: "claude", id: "opus" });
  assert.equal(modeleParDefaut({ ...etat, enService: {} }, "claude"), null);
  assert.equal(agentsDits(2), "2 agents");
});

test("les niveaux sont ceux du modèle : liste, fixés, ou pas encore vus", () => {
  assert.equal(niveaux(etat, { service: "claude", id: "haiku" }).sorte, "fixe");
  assert.equal(niveaux(etat, { service: "claude", id: "sonnet" }).sorte, "inconnus");
  assert.deepEqual(niveauxReunis(etat, [{ service: "claude", id: "opus" }]).map((c) => c.id), ["low", "max"]);
  assert.equal(sousReglable(etat, "claude", "effort"), false);
  assert.equal(sousReglable(etat, "opencode", "effort"), true);
  // Une valeur en service hors des paliers reste dans la liste.
  assert.ok(optionsNombre(PLAFONDS, 123_000, ditJetons).some((o) => o.value === "123000"));
});

test("le lot n'envoie que ce qui change", () => {
  assert.equal(lotPret(LOT_VIDE), false);
  assert.deepEqual(corpsLot(["a"], { ...LOT_VIDE, modele: "claude|opus", effort: "suit" }), { agents: ["a"], changements: { modele: { service: "claude", id: "opus" }, effort: "suit" } });
});

test("la jauge se rapporte au plafond et change de couleur à 65 et 85 %", () => {
  const c = (utilises: number) => ({ sessionId: "s", utilises, taille: 1_000_000, mesureLe: 0 });
  assert.equal(jauge(undefined, 300_000), null);
  assert.equal(jauge(c(100), 1000)?.ton, "live");
  assert.equal(jauge(c(650), 1000)?.ton, "accent");
  assert.equal(jauge(c(850), 1000)?.ton, "bad");
  assert.equal(jauge(c(500_000), null)?.pct, 50);
});

test("la reprise envoie les modèles de l'appareil puis les efface ; refusée, elle les garde et le dit", async () => {
  const cle = modeKey("claude", "C:\\p\\nova");
  assert.deepEqual(departsAReprendre({ "antigravity|c:/b": "g", "claude|c:/a": "s", "claude|c:/vide": "" }, "claude").map((d) => d.provider), ["claude", "antigravity"]);
  useStore.setState({ activeHostId: null, modeles: { [cle]: "sonnet" } });
  globalThis.fetch = async () => new Response(JSON.stringify({ error: "refusé" }), { status: 400 });
  await reprendreDeparts();
  assert.equal(useStore.getState().modeles[cle], "sonnet");
  assert.equal(useReglages.getState().repriseErreur, "refusé");
  globalThis.fetch = async () => new Response(JSON.stringify({ etat, repris: [], ignores: [] }), { status: 200 });
  await reprendreDeparts();
  assert.equal(useStore.getState().modeles[cle], undefined);
  assert.equal(useReglages.getState().repriseErreur, null);
});

test("les dessins : un segment par étape, le poids des outils, rien sans donnée", () => {
  assert.equal(etapesVues(null), null);
  assert.deepEqual(etapesVues({ done: 12, total: 24, current: null } as never), { faites: 6, total: 12 });
  assert.match(arc(0, 3, 46), /^M[\d. ]+A46 46 0 0 1 /);
  const types = [{ id: "a", estimatedTokens: 10 }, { id: "b", estimatedTokens: 90 }];
  assert.equal(poidsOutils(types, ["a"])?.mot, "Léger");
  assert.equal(poidsOutils(types, ["b"])?.mot, "Lourd");
  assert.equal(poidsOutils([], []), null);
});

test("la carte : moins cher à droite, un point par modèle jusqu'à ce qu'on le choisisse", () => {
  const e = (model: string, effort: string, aaIndex: number, costPerTaskUsd: number | null): BenchmarkEntry =>
    ({ id: model + effort, model, effort, provider: "claude", aaIndex, costPerTaskUsd, speedTps: null, priceInPerM: null, priceOutPerM: null }) as BenchmarkEntry;
  const l = [e("A", "low", 40, 0.1), e("A", "high", 60, 1), e("B", "high", 70, 5)];
  const taille = { largeur: 940, hauteur: 380 };
  const c = carteModeles(l, "cost", [], taille)!;
  assert.deepEqual(c.modeles.map((m) => m.points.length), [1, 1]);
  const x = (nom: string) => c.modeles.find((m) => m.nom === nom)!.points.at(-1)!.x;
  assert.ok(x("A") > x("B"));
  assert.equal(carteModeles(l, "cost", ["A"], taille)!.modeles.find((m) => m.nom === "A")!.points.length, 2);
  assert.equal(carteModeles(l, "speed", [], taille), null);
  assert.equal(meilleurs(l).doue?.model, "B");
  assert.equal(meilleurs(l).rapide, null);
  assert.equal(meilleurs(l).econome?.effort, "low");
});

test("un geste qui lève des choix faits à la main se dit et s'annule tel quel ; « Les faire suivre » aussi", async () => {
  const annulation = { conversations: [] };
  const recus: [string, string, unknown][] = [];
  const repond: Record<string, unknown> = {
    "PUT /api/reglages": { ...etat, levees: 2, annulation },
    "POST /api/reglages/suivre": { etat, suivies: 1, annulation },
  };
  globalThis.fetch = async (u, i) => {
    recus.push([i!.method!, String(u), i!.body ? JSON.parse(String(i!.body)) : null]);
    return new Response(JSON.stringify(repond[`${i!.method} ${String(u)}`]), { status: 200 });
  };
  await useReglages.getState().changer({ agents: { a: { effort: "low" } } });
  assert.match(useReglages.getState().fait!.detail, /même dans les conversations/);
  await useReglages.getState().annuler();
  assert.deepEqual(recus.at(-1), ["PUT", "/api/reglages", annulation]);
  assert.equal(useReglages.getState().fait, null, "annuler ne propose pas d'annuler l'annulation");
  await useReglages.getState().suivre();
  assert.equal(useReglages.getState().fait!.texte, "1 conversation suit le réglage");
});
