// Chercher et lister les fichiers écrits sans relire tout le journal : l'index rend exactement ce que la lecture de
// référence rendait, à tout moment, après un arrêt comme pour une base d'avant. Audit d'Archi, H7.
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import type { EventType } from "../../../packages/protocol/src/index.ts";
import { writtenPaths } from "../src/files.ts";
import { written } from "../src/pages.ts";
import { searchSegments, segments } from "../src/search.ts";
import { Store } from "../src/store.ts";

const pause = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
/** Un tirage qui se rejoue : un essai qui échoue échoue toujours pareil. */
function hasard(graine: number) {
  let x = graine;
  return (n: number) => ((x = (x * 1103515245 + 12345) % 2147483648), Math.floor((x / 2147483648) * n));
}
const MOTS = ["Dépôt", "forêt", "le", "la", "ÉTÉ", "été", "code\"cité\"", "naïf", "œuvre", "100%", "a_b", "日本語", "x*y", "fin.", "\n", "retour  double", "Straße", "🙂 rire"];
const REQUETES = ["depot", "DÉPÔT", "ete", "été", "le la", "\"cité\"", "cité\"", "a_b", "100%", "日本語", "x*y", "le", "zzz", "oeuvre", "œuvre", "strasse", "straße", "🙂 r", "retour  double", "  naif  ", "f", ""];

/** Une session bavarde : paroles en miettes, réflexions au milieu, outils, écritures, artefacts, fins de tour. */
function remplir(store: Store, id: string, n: number, h: (n: number) => number): void {
  const dire = (type: EventType, payload: unknown) => store.appendEvent(id, "claude", type, payload);
  const mot = () => MOTS[h(MOTS.length)]!;
  // Comme un vrai agent : un geste garde son genre, et se met à jour après avoir commencé (il peut se redire).
  const commences = new Set<string>();
  for (let i = 0; i < n; i++) {
    const g = h(40);
    const appel = "t" + g;
    const k = h(20);
    if (k < 9) dire("assistant_text_delta", { text: mot() + (h(2) ? " " : "") });
    else if (k < 11) dire("thinking_delta", { text: "secret-reflexion" });
    else if (k < 12) dire("user_message", { text: `${mot()} ${mot()}` });
    else if (k < 15) commences.add(appel), dire("tool_use_start", { toolCallId: appel, ...(g % 8 === 4 ? { title: "Artifact", kind: "other" } : g % 8 === 6 ? { title: "mcp__claude-artifacts__publish_files", kind: "other" } : { title: "x", kind: g % 2 ? "edit" : "read" }), status: h(3) ? "pending" : "completed", paths: h(3) ? [`f${h(6)}.html`, "autre.txt"] : [], input: { gros: "secret-contenu", file_path: `p${g}.html`, files: [{ as: "style.css", path: "s.css" }, { as: "index.html", path: `q${g}.html` }] } });
    else if (k < 18) commences.has(appel) && dire("tool_use_update", { toolCallId: appel, ...(h(3) ? { status: h(3) ? "completed" : "failed" } : {}), ...(h(3) ? {} : { diff: { path: `d${h(6)}.html`, oldText: null, newText: "secret-contenu" } }), output: "secret-contenu" + (h(2) ? ` https://claude.ai/artifact/L${h(9)}` : "") });
    else if (k < 19) dire("artifact", { path: `a${h(3)}.html` });
    else dire("turn_complete", { stopReason: "end_turn" });
  }
}

/** Ce que le service rendait en relisant tout le journal. */
function reference(db: DatabaseSync) {
  const dits = db.prepare("SELECT e.session_id AS id, e.seq AS seq, e.type AS type, e.payload AS payload FROM events e JOIN sessions s ON s.id = e.session_id WHERE e.type IN ('user_message', 'assistant_text_delta', 'tool_use_start', 'turn_complete', 'error', 'question_request') ORDER BY s.updated_at DESC, e.session_id, e.seq").all() as { id: string; seq: number; type: string; payload: string }[];
  const outils = db.prepare("SELECT session_id AS id, type, payload FROM events WHERE type IN ('tool_use_start', 'tool_use_update', 'artifact') ORDER BY ts, session_id, seq").all() as { id: string; type: string; payload: string }[];
  return { cherche: (q: string) => searchSegments(segments(dits), q), ecrits: written(outils), outils };
}
function pareil(store: Store, fichier: string, ids: string[], quand: string): void {
  const db = new DatabaseSync(fichier, { readOnly: true });
  try {
    const ref = reference(db);
    for (const q of REQUETES) assert.deepEqual(store.search(q), { hits: ref.cherche(q), partiel: false }, `${quand} : « ${q} »`);
    assert.deepEqual(written(store.toolEvents().rows), ref.ecrits, `${quand} : les fichiers écrits`);
    for (const id of ids) {
      const chemins = (rows: { type: string; payload: string }[]) => writtenPaths(rows.map((r) => ({ type: r.type, payload: JSON.parse(r.payload) }))).sort();
      assert.deepEqual(chemins(store.toolEventsOf(id)), chemins(ref.outils.filter((o) => o.id === id)), `${quand} : ceux d'une session`);
    }
  } finally {
    db.close();
  }
}
const ouverts: { close: () => void }[] = [];
/** Une base ouverte par l'essai, fermée quoi qu'il arrive. */
function ouvrir(fichier: string, dire?: (l: string) => void): Store {
  const store = new Store(fichier, dire);
  let ouvert = true;
  const fermer = store.close.bind(store);
  store.close = () => void (ouvert && ((ouvert = false), fermer()));
  ouverts.push(store);
  return store;
}
function base(f: (fichier: string) => Promise<void> | void) {
  return async () => {
    const dir = mkdtempSync(join(tmpdir(), "hud-index-"));
    try {
      await f(join(dir, "state.db"));
    } finally {
      // Un essai qui échoue laisse sa base ouverte : on la ferme, pour que son erreur à lui se voie.
      for (const x of ouverts.splice(0)) x.close();
      rmSync(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
    }
  };
}

test("l'index rend ce que la relecture complète rendait, à tout moment et après un redémarrage", base((fichier) => {
  for (const graine of [1, 2, 3]) {
    const h = hasard(graine);
    let store = ouvrir(fichier);
    const ids = ["a", "b", "c"].map((x) => x + graine);
    for (const id of ids) store.createSession({ id, provider: "claude", title: id, cwd: "/" });
    for (let tour = 0; tour < 6; tour++) {
      remplir(store, ids[h(3)]!, 20 + h(120), h);
      pareil(store, fichier, ids, `graine ${graine}, tour ${tour}`);
      if (h(2)) {
        store.close(); // en plein tour : la parole en cours n'est pas rangée, elle ne doit ni se perdre ni se doubler
        store = ouvrir(fichier);
      }
    }
    store.close();
  }
}));

test("une base d'avant l'index se range en arrière-plan ; d'ici là, la réponse se dit partielle", base(async (fichier) => {
  const h = hasard(7);
  let store = ouvrir(fichier);
  for (const id of ["vieille", "autre"]) store.createSession({ id, provider: "claude", title: id, cwd: "/" });
  remplir(store, "vieille", 7000, h);
  remplir(store, "autre", 300, h);
  store.close();
  const db = new DatabaseSync(fichier);
  const avant = db.prepare("SELECT count(*) AS n, sum(length(payload)) AS o FROM events").get();
  for (const t of ["passages", "passages_mots", "gestes", "index_reperes"]) db.exec(`DROP TABLE ${t}`);
  db.close();
  store = ouvrir(fichier);
  assert.equal(store.search("depot").partiel, true);
  assert.equal(store.toolEvents().partiel, true);
  for (let i = 0; i < 400 && store.search("depot").partiel; i++) await pause(20);
  pareil(store, fichier, ["vieille", "autre"], "après la reprise");
  store.close();
  const apres = new DatabaseSync(fichier, { readOnly: true });
  assert.deepEqual(apres.prepare("SELECT count(*) AS n, sum(length(payload)) AS o FROM events").get(), avant, "le journal n'est pas touché");
  apres.close();
}));

test("une session supprimée quitte l'index ; ni les réflexions ni le contenu des fichiers n'y entrent", base((fichier) => {
  const store = ouvrir(fichier);
  for (const id of ["a", "b"]) store.createSession({ id, provider: "claude", title: id, cwd: "/" });
  remplir(store, "a", 400, hasard(3));
  remplir(store, "b", 400, hasard(4));
  store.search("depot");
  const compte = (t: string) => Number((db.prepare(`SELECT count(*) AS n FROM ${t}`).get() as { n: number }).n);
  const db = new DatabaseSync(fichier, { readOnly: true });
  ouverts.push({ close: () => void (db.isOpen && db.close()) });
  assert.ok(compte("passages") > 0 && compte("gestes") > 0);
  assert.equal(Number((db.prepare("SELECT count(*) AS n FROM passages WHERE texte LIKE '%secret-%'").get() as { n: number }).n), 0);
  assert.equal(Number((db.prepare("SELECT count(*) AS n FROM gestes WHERE payload LIKE '%secret-%'").get() as { n: number }).n), 0);
  store.deleteSession("a");
  assert.equal(store.updateSession("b", { title: "encore là" })!.title, "encore là", "le service écrit toujours après une suppression");
  assert.ok(store.search("depot").hits.every((x) => x.sessionId === "b"));
  store.deleteSession("b");
  assert.deepEqual(["passages", "passages_mots", "gestes", "index_reperes"].map(compte), [0, 0, 0, 0]);
  db.close();
  store.close();
}));

test("un index qui échoue se dit, et n'empêche pas le journal de s'écrire", base((fichier) => {
  const dits: string[] = [];
  const store = ouvrir(fichier, (l) => dits.push(l));
  store.createSession({ id: "a", provider: "claude", title: "a", cwd: "/" });
  const db = new DatabaseSync(fichier);
  db.exec("DROP TABLE passages");
  db.close();
  store.appendEvent("a", "claude", "user_message", { text: "bonjour" });
  assert.equal(store.appendEvent("a", "claude", "turn_complete", {}).seq, 2);
  assert.equal(store.eventsSince("a", 0, "claude").length, 2);
  assert.match(dits.join("\n"), /index/);
  store.close();
}));
