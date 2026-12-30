// « Valider » et « Retoucher » : l'avis vaut pour la dernière version montrée, et se relit dans le fil.
import assert from "node:assert/strict";
import { test } from "node:test";
import { aJuger, messageAvis, montres, type Montre } from "../src/lib/avis.ts";
import type { Item, Tool } from "../src/lib/timeline.ts";

const cwd = "C:\\Atelier\\Site";
let n = 0;
const user = (text = "va", plus: object = {}): Item => ({ kind: "user", key: "u" + ++n, text, ...plus }) as Item;
const montre = (path: string, title?: string): Item => ({ kind: "artifact", key: "p" + ++n, path, ...(title ? { title } : {}) });
const ecrit = (path: string, status: Tool["status"] = "completed"): Item => ({ kind: "tools", key: "g" + ++n, tools: [{ id: "t" + ++n, title: "Outil", kind: "edit", status, paths: [path] }] });
const lire = (items: Item[], attente: string[] = []) => [...montres(items, attente, cwd).values()];
const etats = (l: Montre[]) => l.map((m) => [m.nom, m.avis]);

test("seul un fichier montré exprès attend un avis, une fois, à son dernier titre", () => {
  assert.deepEqual(lire([user(), ecrit("C:/Atelier/Site/a.html")]), []);
  const l = lire([user(), montre("a.html", "Accueil"), user(), montre("C:/Atelier/Site/a.html", "Accueil  2"), montre("b.html")]);
  assert.deepEqual(etats(l), [["Accueil 2", null], ["b.html", null]]);
});

test("le message d'un avis se relit dans le fil : ce qui part est ce qui s'affiche", () => {
  const items = [user(), montre("a.html", "Accueil"), montre("b.html", "Contact"), montre("c.html", "Prix")];
  const [a, b, c] = lire(items) as [Montre, Montre, Montre];
  const texte = messageAvis([{ m: a, etat: "ok", mot: "" }, { m: b, etat: "non", mot: " plus d'air\nen haut " }], [a, b, c]);
  assert.equal(texte, "Validé : « Accueil »\nÀ retoucher : « Contact ». plus d'air\nen haut");
  assert.deepEqual(etats(lire([...items, user(texte)])), [["Accueil", "ok"], ["Contact", "non"], ["Prix", null]]);
  assert.deepEqual(etats(lire(items, [texte])), [["Accueil", "ok"], ["Contact", "non"], ["Prix", null]], "en file ou sans réseau, l'avis est déjà donné");
});

test("un avis ne vient que de l'humain, et seulement en toutes lettres", () => {
  const items = [user(), montre("a.html", "Accueil")];
  for (const u of [user("Validé : « Accueil »", { from: { id: "s", title: "QA", kind: "message" } }), user("Validé : « Accueil »", { lost: true }), user("Validé : « Accueil » ?"), user("ok")]) assert.equal(lire([...items, u])[0]!.avis, null);
});

test("remontré ou modifié, le fichier attend de nouveau un avis ; une écriture ratée ou ailleurs n'y change rien", () => {
  const donne = [user(), montre("a.html", "Accueil"), user("Validé : « Accueil »")];
  assert.equal(lire([...donne, ecrit("a.html", "failed"), ecrit("b.html")])[0]!.avis, "ok");
  assert.equal(lire([...donne, ecrit("C:/Atelier/Site/a.html")])[0]!.avis, null);
  assert.equal(lire([...donne, montre("a.html", "Accueil")])[0]!.avis, null);
});

test("deux fichiers du même nom ne se confondent pas", () => {
  const items = [user(), montre("a/index.html", "Page"), montre("b/index.html", "Page")];
  const l = lire(items);
  const texte = messageAvis([{ m: l[1]!, etat: "ok", mot: "" }], l);
  assert.equal(texte, "Validé : « Page » (b/index.html)");
  assert.deepEqual(lire([...items, user(texte)]).map((m) => m.avis), [null, "ok"]);
});

test("les avis se groupent par réponse", () => {
  const l = lire([user(), montre("a.html"), user("et la suite"), montre("b.html"), montre("c.html")]);
  assert.deepEqual(aJuger(l, l[1]!.reponse).map((m) => m.nom), ["b.html", "c.html"]);
  assert.deepEqual(aJuger(l, l[0]!.reponse).map((m) => m.nom), ["a.html"]);
});
