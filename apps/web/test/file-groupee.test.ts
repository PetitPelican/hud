import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { annonceCourte, annonceGroupe, hauteurMinFile, partagerFile, prochainDepart } from "../src/lib/file.ts";
import { reduce, emptyTimeline, type Queued } from "../src/lib/timeline.ts";

const humain = (id: string): Queued => ({ queueId: id, text: id });
/** Un message décoché : il part seul. */
const seul = (id: string): Queued => ({ ...humain(id), seul: true });
const agent = (id: string, auteur: string, info = false): Queued => ({
  queueId: id,
  text: id,
  from: { id: auteur, title: auteur.toUpperCase(), kind: "message" },
  ...(info ? { info: true as const } : {}),
});

test("la file d'une seule ligne ne réserve pas la place d'une deuxième", () => {
  assert.equal(hauteurMinFile(0), "min-h-9"); // repliée ou vide : l'en-tête seul
  assert.equal(hauteurMinFile(1), "min-h-[4.75rem]");
  assert.equal(hauteurMinFile(2), "min-h-[7.5rem]");
  assert.equal(hauteurMinFile(12), hauteurMinFile(2)); // au-delà, elle défile
});

test("les messages de l'humain gardent leur ligne et leur rang ; ceux des agents vont au bloc", () => {
  const f = partagerFile([seul("h1"), humain("h2"), agent("a1", "harness"), agent("a2", "cto", true), agent("a3", "harness")], false);
  assert.deepEqual(
    f.humains.map((h) => [h.q.queueId, h.rang]),
    [
      ["h1", 0],
      ["h2", 1],
    ],
  );
  assert.deepEqual(
    f.agents.map((q) => q.queueId),
    ["a1", "a2", "a3"],
  );
  assert.deepEqual(
    f.auteurs.map((a) => a.title),
    ["HARNESS", "CTO"],
    "chaque auteur une fois, dans l'ordre d'arrivée",
  );
  assert.equal(f.avec, "avec #1");
  assert.equal(f.quand, "partent juste après #1");
});

test("le rang d'un message de l'humain est sa place dans toute la file, même si un agent est passé devant", () => {
  const f = partagerFile([agent("a1", "harness"), humain("h1"), humain("h2")], false);
  assert.deepEqual(
    f.humains.map((h) => h.rang),
    [1, 2],
  );
  assert.equal(f.avec, "", "le bloc ne part pas avec #1 : il est en tête");
  assert.equal(f.quand, "partent à la fin du tour");
});

test("sans message de l'humain : le bloc dit quand il part", () => {
  assert.equal(partagerFile([agent("a1", "harness")], false).quand, "partent à la fin du tour");
  assert.equal(partagerFile([agent("a1", "harness")], true).quand, "partent à la reprise de la file");
  assert.equal(partagerFile([agent("a1", "cto", true)], false).quand, "partent à la fin du tour", "des informations seules n'attendent pas l'humain");
  assert.equal(partagerFile([agent("a1", "cto", true)], true).quand, "partent à la reprise de la file");
  const muette = { ...agent("a1", "cto", true), muet: true as const };
  assert.equal(partagerFile([muette], false).quand, "à lire à son prochain tour, sans le réveiller", "au bout d'une suite d'informations : elle ne réveille personne");
  assert.equal(partagerFile([muette, agent("a2", "harness", true)], false).quand, "partent à la fin du tour", "la seconde emporte la première");
  // Le nom du bloc dit que rien n'est bloqué (l'humain, 28/12 : « pourquoi le message n'est pas parti ? »).
  assert.equal(partagerFile([agent("a1", "cto", true)], false).nom, "1 message pour information");
  assert.equal(partagerFile([agent("a1", "cto", true), agent("a2", "harness")], false).nom, "2 messages d'agents");
});

test("aucun agent en file : pas de bloc", () => {
  const f = partagerFile([humain("h1")], false);
  assert.equal(f.agents.length, 0);
  assert.equal(f.humains.length, 1);
});

test("cases de la file : tout coché, les agents partent avec tout, et l'en-tête dit combien partent ensemble dès deux", () => {
  const file = [humain("h1"), humain("h2"), agent("a1", "Harness")];
  const f = partagerFile(file, false);
  assert.equal(f.quand, "partent avec tes messages");
  assert.equal(f.avec, "avec tout");
  assert.equal(annonceGroupe(file), "2 partent ensemble");
  assert.equal(annonceGroupe([humain("h1")]), "");
  assert.equal(annonceGroupe([seul("h1"), humain("h2")]), "", "le premier est décoché : il part seul");
  assert.equal(annonceGroupe([humain("h1"), agent("i1", "Harness", true)]), "", "une information n'est pas une demande");
});

test("cases de la file : ce qui part au prochain tour, comme le service", () => {
  const part = (file: Queued[]) => [...prochainDepart(file)];
  assert.deepEqual(part([humain("h1"), seul("h2"), humain("h3")]), ["h1", "h3"], "le décoché du milieu attend");
  assert.deepEqual(part([seul("h1"), humain("h2")]), ["h1"], "l'ordre d'abord");
  assert.deepEqual(part([humain("h1"), humain("/review"), humain("h2")]), ["h1"], "une commande coupe le groupe");
  assert.deepEqual(part([humain("/compact"), humain("h1")]), ["/compact"], "une commande part seule");
  assert.deepEqual(part([agent("a1", "cto")]), []);
  assert.equal(partagerFile([humain("h1"), seul("h2"), humain("h3"), agent("a1", "cto")], false).quand, "partent avec tes messages cochés");
});

test("la case se lit dans le fil ; l'ancien interrupteur n'existe plus", () => {
  const ev = (seq: number, queued: unknown[]) => ({ sessionId: "s", seq, ts: seq, provider: "claude", type: "queue_updated", payload: { queued, paused: false } }) as unknown as Parameters<typeof reduce>[1];
  const tl = reduce(emptyTimeline(), ev(1, [{ queueId: "a", text: "a", seul: true }, { queueId: "b", text: "b" }]));
  assert.deepEqual(tl.queued.map((q) => Boolean(q.seul)), [true, false]);
  const ecran = readFileSync(new URL("../src/components/Composer.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(ecran, /Un par tour|En un message/);
  assert.match(ecran, /setQueuedTogether\(q\.queueId, e\.target\.checked\)/);
});

test("au téléphone, l'annonce tient en deux mots", () => {
  assert.equal(annonceCourte([humain("h1"), humain("h2")]), "2 ensemble");
  assert.equal(annonceCourte([humain("h1")]), "");
});
