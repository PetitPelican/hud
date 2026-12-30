// La forme du fil : une carte par fichier et par réponse, les gestes en une ligne, la fin de réponse.
import assert from "node:assert/strict";
import { test } from "node:test";
import { cleFichier, decoupeErreur, memeRangee, nomLangage, pagesEcrites, premieresLignes, rangees, sorteDeNom, suitLeBas, titreDuTexte, type Rangee } from "../src/lib/fil.ts";
import type { Item, Tool } from "../src/lib/timeline.ts";

const cwd = "C:\\Atelier\\Site";
let n = 0;
const outil = (kind: Tool["kind"], path: string, plus: Partial<Tool> = {}): Tool => ({ id: "t" + ++n, title: "Outil", kind, status: "completed", paths: [path], ...plus });
const gestes = (...tools: Tool[]): Item => ({ kind: "tools", key: "g" + ++n, tools });
const user = (): Item => ({ kind: "user", key: "u" + ++n, text: "va" });
const parle = (text = "Voilà."): Item => ({ kind: "assistant", key: "a" + ++n, text });
const montre = (path: string, title?: string): Item => ({ kind: "artifact", key: "p" + ++n, path, ...(title ? { title } : {}) });
const pense = (ended = true): Item => ({ kind: "thinking", key: "r" + ++n, text: "je pense", startedAt: 0, endedAt: ended ? 4000 : null });
const fin = (durationMs: number): Item => ({ kind: "turn_end", key: "f" + ++n, stopReason: "end_turn", durationMs });
const genres = (r: Rangee[]) => r.map((x) => x.kind);
const cartes = (r: Rangee[]) => r.flatMap((x) => (x.kind === "livrables" ? x.liste : []));

test("un fichier écrit puis montré donne une seule carte, au titre de l'agent, là où il est montré", () => {
  const r = rangees([user(), gestes(outil("edit", "C:/Atelier/Site/visites.html")), parle(), montre("visites.html", "Tableau"), montre("docs/plan.md", "Plan")], { cwd });
  assert.deepEqual(genres(r), ["user", "gestes", "assistant", "fin", "livrables"]);
  assert.deepEqual(cartes(r).map((c) => [c.path, c.titre]), [["visites.html", "Tableau"], ["docs/plan.md", "Plan"]]);
});

test("une page écrite et jamais montrée a sa carte, une par réponse ; un fichier de code n'en a pas", () => {
  const page = () => gestes(outil("edit", "C:/Atelier/Site/a.html"), outil("edit", "C:/Atelier/Site/a.ts"));
  const r = rangees([user(), page(), gestes(outil("edit", "/C:/Atelier/Site/a.html")), parle(), user(), page()], { cwd });
  assert.deepEqual(genres(r), ["user", "gestes", "livrables", "assistant", "fin", "user", "gestes", "livrables"]);
  assert.equal(cartes(r).length, 2);
  assert.equal(pagesEcrites([outil("edit", "a.html", { status: "failed" })]).length, 0);
});

test("la réflexion finie entre des gestes n'a pas de ligne à elle ; en cours, ou réglage « réflexion », elle la garde", () => {
  const items = [user(), pense(), gestes(outil("read", "a")), pense(), gestes(outil("edit", "b"))];
  const r = rangees(items, { cwd });
  assert.deepEqual(genres(r), ["user", "gestes"]);
  const g = r[1] as Extract<Rangee, { kind: "gestes" }>;
  assert.deepEqual([g.groupes.length, g.reflexions.length], [2, 2]);
  assert.deepEqual(genres(rangees(items, { cwd, reflexionSeule: true })), ["user", "thinking", "gestes", "thinking", "gestes"]);
  assert.deepEqual(genres(rangees([user(), gestes(outil("read", "a")), pense(false)], { cwd, running: true })), ["user", "gestes", "thinking"]);
});

test("un avis et un message d'agent gardent chacun leur ligne", () => {
  const r = rangees([user(), gestes(outil("read", "a")), { kind: "notice", key: "n", tag: "avis", text: "x" }, { kind: "user", key: "m", text: "fini", from: { id: "s", title: "QA", kind: "message" } }], { cwd });
  assert.deepEqual(genres(r), ["user", "gestes", "notice", "user"]);
});

test("la fin d'une réponse : tout son texte à copier, la durée du tour, rien tant qu'il court", () => {
  const items = [user(), parle("Un."), gestes(outil("read", "a")), parle("Deux."), fin(180_000)];
  const f = rangees(items, { cwd }).find((x) => x.kind === "fin") as Extract<Rangee, { kind: "fin" }>;
  assert.deepEqual([f.texte, f.durationMs], ["Un.\n\nDeux.", 180_000]);
  assert.equal((rangees([user(), parle(), fin(0)]).find((x) => x.kind === "fin") as any).durationMs, null);
  assert.ok(!genres(rangees([user(), parle()], { running: true })).includes("fin"));
  assert.ok(!genres(rangees([user(), gestes(outil("read", "a"))])).includes("fin"));
});

test("un plan approuvé est une carte, renvoyé il reste une ligne", () => {
  const plan = (state: "approved" | "rejected", path?: string): Item => ({ kind: "plan", key: "p" + ++n, plan: { requestId: "r" + n, state, title: "Plan : refonte", content: "# Plan", ...(path ? { path } : {}) } });
  const r = rangees([user(), plan("rejected"), plan("approved", "C:/Atelier/Site/plan.md"), montre("plan.md")], { cwd });
  assert.deepEqual(genres(r), ["user", "plan", "livrables"]);
  assert.deepEqual(cartes(r).map((c) => [c.titre, c.plan]), [["refonte", "# Plan"]]);
});

test("une rangée inchangée ne se redessine pas", () => {
  const items = [user(), gestes(outil("read", "a")), montre("a.html"), parle()];
  const [a, b] = [rangees(items), rangees(items)];
  assert.ok(a.every((x, i) => memeRangee(x, b[i]!)));
  const c = rangees([...items.slice(0, 2), montre("a.html", "Titre"), items[3]!]);
  assert.ok(!memeRangee(a[2]!, c[2]!));
});

test("un artefact d'Antigravity se reconnaît sous ses deux écritures", () => {
  assert.equal(cleFichier("@artifact/plan.md"), cleFichier("C:/u/.gemini/antigravity-cli/brain/abc/plan.md"));
});

test("sorte, titre, premières lignes, langage, erreur", () => {
  assert.deepEqual(["a.html", "a.PNG", "a.md", "a.pdf", "a.zip"].map(sorteDeNom), ["page", "image", "document", "pdf", "fichier"]);
  assert.equal(titreDuTexte("<title> Mes  visites </title>", "page"), "Mes visites");
  assert.equal(titreDuTexte("x\n# Le **plan**\n", "document"), "Le plan");
  assert.deepEqual(premieresLignes("# T\n\n## S\n|---|\ntexte"), [{ genre: "titre", texte: "T" }, { genre: "section", texte: "S" }, { genre: "texte", texte: "texte" }]);
  assert.equal(nomLangage("hljs language-js"), "JavaScript");
  assert.equal(nomLangage("language-constructor"), undefined);
  assert.deepEqual(decoupeErreur("Connexion perdue. Le tour s'est arrêté."), { titre: "Connexion perdue", suite: "Le tour s'est arrêté." });
  assert.deepEqual(decoupeErreur("Délai dépassé"), { titre: "Délai dépassé", suite: "Le tour s'est arrêté." });
});

test("écrit dans une réponse, montré plus loin : une seule carte dans tout le fil, là où il est montré", () => {
  const page = () => gestes(outil("edit", "C:/Atelier/Site/a.html"));
  const r = rangees([user(), page(), parle(), user(), parle(), montre("a.html", "Maquette")], { cwd });
  assert.deepEqual(cartes(r).map((c) => [c.titre, Boolean(c.montre)]), [["Maquette", true]]);
  // Réécrit après avoir été montré : un contenu neuf, sa carte revient.
  const apres = rangees([user(), montre("a.html"), user(), page()], { cwd });
  assert.equal(cartes(apres).length, 2);
});

test("le fil suit le bas tant que l'humain ne remonte pas : un bloc qui arrive ne l'arrête pas", () => {
  const el = (scrollTop: number, scrollHeight = 1000) => ({ scrollTop, scrollHeight, clientHeight: 400 });
  assert.equal(suitLeBas(true, 600, el(600)), true);
  assert.equal(suitLeBas(true, 600, el(600, 1200)), true, "un bloc de 200 px arrivé entre-temps");
  assert.equal(suitLeBas(true, 600, el(400)), false, "l'humain remonte");
  assert.equal(suitLeBas(true, 600, el(500, 1200)), false, "il remonte pendant que ça arrive");
  assert.equal(suitLeBas(false, 300, el(400)), false, "il redescend sans atteindre le bas");
  assert.equal(suitLeBas(false, 400, el(560)), true, "revenu près du bas");
});
