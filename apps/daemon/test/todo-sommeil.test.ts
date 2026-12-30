// « En sommeil » : lire `todo-sommeil.md`, et « Reprendre » un bloc. Toujours sur des dossiers temporaires.
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { Todos } from "../src/todo.ts";

const racine = mkdtempSync(join(tmpdir(), "hud-sommeil-"));
after(() => rmSync(racine, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }));

let n = 0;
function monde(todo: string | null, sommeil: string | null) {
  const cwd = join(racine, "p" + n++);
  const mind = join(cwd, "brain", "mind");
  mkdirSync(mind, { recursive: true });
  const t = join(mind, "todo.md");
  const d = join(mind, "todo-sommeil.md");
  if (todo !== null) writeFileSync(t, todo);
  if (sommeil !== null) writeFileSync(d, sommeil);
  const notes: string[] = [];
  const todos = new Todos({ roots: [racine], notes: { ajouter: (_s: string, _i: string, x: string) => void notes.push(x), retirer: () => false } as never, maintenant: async () => {} });
  const s = { id: "s", cwd };
  const vue = () => {
    const v = todos.vue(s);
    assert.ok(v.presente);
    return v;
  };
  const reprendre = (titre: string) => todos.geste(s, { type: "reprendre", cle: vue().sommeil!.find((x) => x.t === titre)!.cle });
  return { t, d, todos, s, vue, reprendre, notes, lit: (f: string) => readFileSync(f, "utf8") };
}

const ENTETE = "# En sommeil\n\nTâches sans mouvement depuis 14 jours. Pour en reprendre une, la remettre dans la todo.\n";
const SOMMEIL = `${ENTETE}
## Mises en sommeil le 2026-12-01

- [ ] **Ranger la cave**
  au sec, d'abord les cartons
  - [ ] jeter les vieux pots
- [ ] Repeindre le portail

## Mises en sommeil le 2026-12-20

## Parcours — Jardin
- [x] bêcher
- [ ] semer
`;

test("la section est absente sans fichier, ou quand il est vide", () => {
  for (const sommeil of [null, "", ENTETE]) assert.equal(monde("- [ ] un\n", sommeil).vue().sommeil, undefined);
});

test("les blocs : une tâche avec ses lignes en retrait, un chantier entier, leur jour", () => {
  const v = monde("- [ ] un\n", SOMMEIL).vue();
  assert.deepEqual(v.sommeil!.map((x) => [x.t, x.le, x.etapes]), [
    ["Ranger la cave", "2026-12-01", undefined],
    ["Repeindre le portail", "2026-12-01", undefined],
    ["Jardin", "2026-12-20", 2],
  ]);
  assert.deepEqual(v.lignes.map((l) => l.t), ["Un"]);
});

test("reprendre remet le bloc entier et le retire du sommeil ; le titre vidé part", async () => {
  const m = monde("# À faire\n\n- [ ] un\n", SOMMEIL);
  const r = await m.reprendre("Ranger la cave");
  assert.equal(r.dit, "Reprise à la suite");
  assert.equal(m.lit(m.t), "# À faire\n\n- [ ] un\n- [ ] **Ranger la cave**\n  au sec, d'abord les cartons\n  - [ ] jeter les vieux pots\n");
  assert.equal(m.lit(m.d), SOMMEIL.replace("- [ ] **Ranger la cave**\n  au sec, d'abord les cartons\n  - [ ] jeter les vieux pots\n", ""));
  await m.reprendre("Jardin");
  assert.match(m.lit(m.t), /## Parcours — Jardin\n- \[x\] bêcher\n- \[ \] semer\n/);
  assert.ok(!m.lit(m.d).includes("2026-12-20"));
  await m.reprendre("Repeindre le portail");
  assert.equal(m.lit(m.d), ENTETE);
  assert.equal(m.vue().sommeil, undefined);
  assert.deepEqual(m.notes[0], "reprise du sommeil : « Ranger la cave »");
});

test("fins de ligne, marque de début et dernière ligne sont gardées, dans les deux fichiers", async () => {
  const crlf = (x: string) => "\uFEFF" + x.replaceAll("\n", "\r\n");
  // La todo en CRLF, le sommeil en LF : chacun garde les siennes.
  const m = monde(crlf("- [ ] un\n"), SOMMEIL);
  await m.reprendre("Ranger la cave");
  assert.equal(m.lit(m.t), crlf("- [ ] un\n- [ ] **Ranger la cave**\n  au sec, d'abord les cartons\n  - [ ] jeter les vieux pots\n"));
  assert.ok(!m.lit(m.d).includes("\r"));
  const k = monde("- [ ] un", crlf(SOMMEIL));
  await k.reprendre("Repeindre le portail");
  assert.equal(k.lit(k.t), "- [ ] un\n- [ ] Repeindre le portail");
  assert.equal(k.lit(k.d), crlf(SOMMEIL.replace("- [ ] Repeindre le portail\n", "")));
});

test("après une coupure entre les deux écritures, le second essai ne double pas", async () => {
  for (const dans of ["- [ ] Repeindre le portail\n", "- [>] Repeindre le portail — venu de « Plus tard »\n"]) {
    const todo = "- [ ] un\n" + dans;
    const m = monde(todo, SOMMEIL);
    const r = await m.reprendre("Repeindre le portail");
    assert.equal(r.dit, "Elle était déjà dans ta liste : retirée du sommeil");
    assert.equal(m.lit(m.t), todo);
    assert.ok(!m.lit(m.d).includes("portail"));
  }
});

test("la même tâche déjà cochée dans la todo n'efface pas celle qui dort", async () => {
  const m = monde("- [x] Repeindre le portail\n", SOMMEIL);
  await m.reprendre("Repeindre le portail");
  assert.equal(m.lit(m.t), "- [x] Repeindre le portail\n- [ ] Repeindre le portail\n");
});

test("la todo est écrite d'abord : le sommeil qui refuse laisse la tâche des deux côtés, et le dit", async () => {
  const m = monde("- [ ] un\n", SOMMEIL);
  // Un dossier à la place du fichier écarté : la réécriture du sommeil ne peut pas se faire.
  mkdirSync(join(m.d + ".hud-deplace", "plein"), { recursive: true });
  await assert.rejects(m.reprendre("Repeindre le portail"), /reste aussi en sommeil/);
  assert.match(m.lit(m.t), /portail/);
  assert.equal(m.lit(m.d), SOMMEIL);
  rmSync(m.d + ".hud-deplace", { recursive: true });
  await m.reprendre("Repeindre le portail");
  assert.equal(m.lit(m.t).match(/portail/g)!.length, 1);
  assert.ok(!m.lit(m.d).includes("portail"));
});

test("un sommeil changé depuis l'affichage se dit, rien n'est écrit", async () => {
  const m = monde("- [ ] un\n", SOMMEIL);
  const cle = m.vue().sommeil![1]!.cle;
  const neuf = SOMMEIL.replace("Repeindre le portail", "Repeindre le portail en vert");
  writeFileSync(m.d, neuf);
  await assert.rejects(m.todos.geste(m.s, { type: "reprendre", cle }), /Le sommeil vient de changer/);
  assert.equal(m.lit(m.t), "- [ ] un\n");
  assert.equal(m.lit(m.d), neuf);
});

test("sans todo, elle naît ; « Annuler » rend les deux fichiers", async () => {
  const sans = monde(null, SOMMEIL);
  await sans.reprendre("Repeindre le portail");
  assert.equal(sans.lit(sans.t), "# À faire\n\n- [ ] Repeindre le portail\n");
  const m = monde("- [ ] un\n", SOMMEIL);
  const r = await m.reprendre("Jardin");
  m.todos.annuler(m.s, r.annule);
  assert.equal(m.lit(m.t), "- [ ] un\n");
  assert.equal(m.lit(m.d), SOMMEIL);
  assert.ok(existsSync(m.d));
});

test("un sommeil illisible se dit, la todo reste montrée", () => {
  const m = monde("- [ ] un\n", null);
  writeFileSync(m.d, Buffer.from([0x2d, 0xff, 0xfe]));
  const v = m.vue();
  assert.equal(v.lignes.length, 1);
  assert.match(v.sommeilErreur!, /UTF-8/);
});
