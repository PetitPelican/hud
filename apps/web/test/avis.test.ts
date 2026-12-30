// « Valider » et « Retoucher » : l'avis vaut pour la dernière version montrée, et se relit dans le fil.
import assert from "node:assert/strict";
import { test } from "node:test";
import { aJuger, messageAvis, montres, seqDe, type Montre } from "../src/lib/avis.ts";
import { reduceAll } from "../src/lib/timeline.ts";
import { blocAvis, comptesAvis, separerAvis } from "../../../packages/protocol/src/avis.ts";
import type { NormalizedEvent } from "../../../packages/protocol/src/index.ts";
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

test("validé sans tour : noté par le service, puis parti, et c'est le fil qui le dit", () => {
  const items = [user(), montre("a.html", "Accueil"), montre("b.html", "Contact")];
  const notes = [{ seq: seqDe({ montre: items[1]!.key.replace("p", "e") } as Montre), path: "a.html" }];
  const fil = items.map((i) => (i.kind === "artifact" ? { ...i, key: i.key.replace("p", "e") } : i));
  const vu = (plus: Item[] = [], attente: string[] = [], n = notes) => [...montres([...fil, ...plus], attente, cwd, n).values()].map((m) => [m.nom, m.avis, m.note]);
  assert.deepEqual(vu(), [["Accueil", null, true], ["Contact", null, false]]);
  assert.deepEqual(aJuger(montres(fil, [], cwd, notes).values(), "u" + Number(items[0]!.key.slice(1))).map((m) => m.nom), ["Accueil", "Contact"], "noté, pas parti : la ligne du bas reste");
  assert.deepEqual(vu([], ["Validé : « Accueil »"])[0], ["Accueil", "ok", false], "en file : plus rien à annuler");
  assert.deepEqual(vu([user("Validé : « Accueil »")])[0], ["Accueil", null, true], "un message que l'agent n'a pas pris ne retire pas l'avis noté");
  const parti: Item = { kind: "avis", key: "e999", text: blocAvis(["Validé : « Accueil »"]) };
  assert.deepEqual(vu([user("la suite"), parti], [], [])[0], ["Accueil", "ok", false]);
  assert.deepEqual(vu([parti, ecrit("a.html")], [], [])[0], ["Accueil", null, false]);
});

test("le fil garde l'état noté et pose la trace sous le message, sans le texte joint dans la bulle", () => {
  let seq = 0;
  const e = (type: NormalizedEvent["type"], payload: unknown): NormalizedEvent => ({ seq: ++seq, sessionId: "s", provider: "claude", timestamp: seq, type, payload });
  const bloc = blocAvis(["Validé : « Accueil »", "Validé : « Contact »"]);
  const tl = reduceAll([e("artifact", { path: "a.html" }), e("avis", { notes: [{ seq: 1, path: "a.html" }] })]);
  assert.deepEqual(tl.notes, [{ seq: 1, path: "a.html" }]);
  const suite = reduceAll([e("user_message", { text: "la suite" }), e("avis", { notes: [] }), e("history", { role: "notice", text: bloc })], tl);
  assert.deepEqual(suite.notes, []);
  assert.deepEqual(suite.items.slice(-2).map((i) => [i.kind, "text" in i ? i.text : ""]), [["user", "la suite"], ["avis", bloc]]);
  assert.equal(comptesAvis(bloc), 2);
  assert.deepEqual(separerAvis(bloc + "la suite"), { avis: bloc, reste: "la suite" });
});
