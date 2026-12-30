// Favoris, plis et « les plus utilisés » du menu des modèles : ce que le service garde et compte.
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { DatabaseSync } from "node:sqlite";
import Fastify from "fastify";
import { monterModeles } from "../src/modeles.ts";
import { Store } from "../src/store.ts";

const dir = mkdtempSync(join(tmpdir(), "hud-modeles-"));
after(() => rmSync(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }));

const session = (s: Store, id: string, model: string | null = null) => s.createSession({ id, provider: "opencode", title: id, cwd: dir, model });
const dit = (s: Store, id: string, text = "bonjour", plus: object = {}) => s.appendEvent(id, "opencode", "user_message", { text, ...plus });
const compte = (s: Store) => Object.fromEntries(s.modeles.usage().map((u) => [u.model, u.n]));

test("un favori et un pli se gardent, un geste à la fois", () => {
  const file = join(dir, "prefs.db");
  let s = new Store(file);
  assert.deepEqual(s.modeles.preferences(), { favoris: [], plis: {} });
  s.modeles.changer({ favori: { cle: "opencode:a", actif: true } });
  s.modeles.changer({ favori: { cle: "opencode:b", actif: true } });
  s.modeles.changer({ favori: { cle: "opencode:a", actif: true } });
  s.modeles.changer({ pli: { groupe: "favoris", ouvert: false } });
  s.modeles.changer({ favori: { cle: "opencode:b", actif: false } });
  s.close();
  s = new Store(file);
  assert.deepEqual(s.modeles.preferences(), { favoris: ["opencode:a"], plis: { favoris: false } });
  s.close();
});

test("chaque message compte pour le modèle de la session à cet instant ; un avis ne compte pas", () => {
  const s = new Store(":memory:");
  session(s, "s", "a");
  dit(s, "s");
  dit(s, "s", "avis", { info: true });
  s.updateSession("s", { model: "b" });
  dit(s, "s");
  dit(s, "s");
  assert.deepEqual(compte(s), { a: 1, b: 2 });
  s.close();
});

test("le premier message d'une session sans modèle prend celui que l'agent dit ensuite", () => {
  const s = new Store(":memory:");
  session(s, "s");
  dit(s, "s");
  assert.deepEqual(compte(s), {});
  s.updateSession("s", { model: "a" });
  assert.deepEqual(compte(s), { a: 1 });
  s.close();
});

test("au-delà de 30 jours, un message ne compte plus", () => {
  const s = new Store(":memory:");
  session(s, "s", "a");
  dit(s, "s");
  assert.equal(s.modeles.usage(Date.now() + 29 * 86_400_000).length, 1);
  assert.equal(s.modeles.usage(Date.now() + 31 * 86_400_000).length, 0);
  s.close();
});

test("reprise des anciens messages : modèle du changement noté, sinon de la session ; inconnu, non compté", async () => {
  const file = join(dir, "avant.db");
  let s = new Store(file);
  session(s, "simple", "a");
  dit(s, "simple");
  dit(s, "simple");
  session(s, "change", "c");
  dit(s, "change"); // avant le premier changement : modèle inconnu
  s.appendEvent("change", "opencode", "session_info", { model: "b" });
  dit(s, "change");
  s.appendEvent("change", "opencode", "session_info", { model: "c" });
  dit(s, "change");
  session(s, "bascule", "d");
  dit(s, "bascule"); // avant la bascule : un autre agent, modèle inconnu
  s.appendEvent("bascule", "opencode", "history", { role: "notice", text: "<handoff-agent>Bascule</handoff-agent>" });
  dit(s, "bascule");
  s.close();
  // La base telle qu'une version d'avant la laissait : sans la table des envois.
  const db = new DatabaseSync(file);
  db.exec("DELETE FROM envois_modele");
  db.close();
  s = new Store(file);
  s.preparerIndex();
  for (let i = 0; i < 200 && !s.getSetting("modeles.repris"); i++) await new Promise((r) => setTimeout(r, 25));
  assert.deepEqual(compte(s), { a: 2, b: 1, c: 1, d: 1 });
  s.close();
});

test("les routes : lire, changer, refuser un corps mal formé", async () => {
  const s = new Store(":memory:");
  session(s, "s", "a");
  dit(s, "s");
  const app = Fastify();
  monterModeles(app, s.modeles);
  const put = (payload: object) => app.inject({ method: "PUT", url: "/api/modeles", payload });
  assert.deepEqual((await app.inject("/api/modeles")).json(), { favoris: [], plis: {}, usage: [{ provider: "opencode", model: "a", n: 1 }] });
  assert.deepEqual((await put({ favori: { cle: "opencode:a", actif: true } })).json().favoris, ["opencode:a"]);
  for (const mauvais of [{}, { favoris: [] }, { favori: { cle: "", actif: true } }, { pli: { groupe: "g" } }]) assert.equal((await put(mauvais)).statusCode, 400);
  await app.close();
  s.close();
});
