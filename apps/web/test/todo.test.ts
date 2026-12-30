import assert from "node:assert/strict";
import { test } from "node:test";
import type { TodoLigne } from "../../../packages/protocol/src/todo.ts";
import { avantDe, avecListe, DE_SESSION, parEtat } from "../src/lib/todo.ts";

const l = (cle: string, s: TodoLigne["s"]): TodoLigne => ({ cle, s, c: " ", t: cle, d: "", fin: "" });

test("la liste de la session donne les étapes de Maintenant tant qu'il lui reste une ligne", () => {
  const plan = [
    { title: "lire", status: "completed" as const },
    { title: "écrire", status: "in_progress" as const },
    { title: "relire", status: "pending" as const },
  ];
  const avec = avecListe([l("a", "cours"), l("b", "suite")], plan);
  assert.equal(avec[0]!.n, 2);
  assert.deepEqual(avec[0]!.etapes!.map((e) => e.etat), ["fait", "ici", "a-faire"]);
  assert.equal(avec[1]!.etapes, undefined);
  const seule = avecListe([l("b", "suite")], plan);
  assert.deepEqual(parEtat(seule).cours.map((x) => [x.cle, x.t]), [[DE_SESSION, "écrire"]]);
  const finie = plan.map((p) => ({ ...p, status: "completed" as const }));
  assert.deepEqual(avecListe([l("b", "suite")], finie), [l("b", "suite")]);
  assert.deepEqual(avecListe([], null), []);
});

test("déplacer : la clé devant laquelle poser, la fin de la suite, ou rien", () => {
  const s = ["a", "b", "c", "d"];
  assert.equal(avantDe(s, 2, 0), "a");
  assert.equal(avantDe(s, 0, 1), "c");
  assert.equal(avantDe(s, 0, 3), null);
  assert.equal(avantDe(s, 1, 1), undefined);
  assert.equal(avantDe(s, 0, -1), undefined);
  assert.equal(avantDe(s, 3, 4), undefined);
});
