// « Valider » sans tour : l'avis est noté, puis part en tête du premier tour qui suit, une seule fois, et seulement
// s'il vaut encore pour la version jugée.
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as pause } from "node:timers/promises";
import { after, before, beforeEach, test } from "node:test";
import { readClaudeTranscript } from "../src/claudeapp.ts";
import { History, SessionManager } from "../src/sessions.ts";
import { Store } from "../src/store.ts";
import type { Dehors } from "../src/suivi.ts";
import { blocAvis } from "../../../packages/protocol/src/avis.ts";
import type { NormalizedEvent } from "../../../packages/protocol/src/index.ts";

const FAKE = join(import.meta.dirname, "fake-agent.mjs");
let dir: string;
let appels: string;
let n = 0;
let store: Store;
let mgr: SessionManager;
let events: NormalizedEvent[] = [];
const tape: string[] = [];
let terminalEnPanne = false;

function manager(): SessionManager {
  const m = new SessionManager(store, {
    roots: [dir],
    claudeProjectsDir: null,
    antigravityBrainDir: null,
    antigravitySummaries: null,
    initTimeoutMs: 10000,
    filesDir: join(dir, "files"),
    command: () => ({ ok: true, cmd: { command: process.execPath, args: [FAKE], env: { ...process.env, FAKE_APPELS_FILE: appels, FAKE_STEER: "1", FAKE_RESUME: "1", FAKE_LOAD_ANY: "1" } } }),
    terminal: {
      send: async (_d: Dehors, texte: string) => {
        if (terminalEnPanne) throw new Error("volet fermé");
        tape.push(texte);
      },
    } as never,
  });
  m.on("event", (e: NormalizedEvent) => events.push(e));
  return m;
}

before(() => (dir = mkdtempSync(join(tmpdir(), "cockpit-avis-"))));
beforeEach(async () => {
  await mgr?.shutdown();
  store?.close();
  events = [];
  tape.length = 0;
  terminalEnPanne = false;
  appels = join(dir, `appels-${++n}`);
  store = new Store(join(dir, `base-${n}.db`));
  mgr = manager();
});
after(async () => {
  await mgr?.shutdown();
  store?.close();
  // En attente, pas en bloquant : un agent qu'on vient de fermer a besoin de la boucle pour finir et lâcher le dossier.
  await rm(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
});

async function attendre(quoi: string, vrai: () => boolean, ms = 8000): Promise<void> {
  for (const fin = Date.now() + ms; !vrai(); await pause(10)) if (Date.now() > fin) throw new Error(`jamais vu : ${quoi} ; reçus : ${events.map((e) => e.type).join(", ")}`);
}
const de = (type: string) => events.filter((e) => e.type === type);
const tours = () => de("turn_complete").length;
/** Les textes que l'agent a reçus, un par tour. */
const recus = (): string[] =>
  existsSync(appels) ? readFileSync(appels, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)).filter((a) => a.method === "session/prompt").map((a) => a.texte as string) : [];
const notes = (id: string) => store.avis.liste(id).map((x) => x.nom);
const traces = () => de("history").map((e) => (e.payload as { text: string }).text).filter((t) => t.startsWith("<hud-avis>"));
const message = async (id: string, texte: string) => {
  const avant = tours();
  await mgr.prompt(id, texte);
  await attendre("la fin du tour", () => tours() > avant);
};
/** Montre une page neuve, comme l'outil `show_artifact`, et rend de quoi la juger. */
function montrer(id: string, nom: string, titre: string): { seq: number; path: string; fichier: string } {
  const fichier = join(dir, nom);
  if (!existsSync(fichier)) writeFileSync(fichier, `<h1>${titre}</h1>`);
  const { path } = mgr.showArtifact(id, nom, titre);
  return { seq: de("artifact").at(-1)!.seq, path, fichier };
}
async function session(): Promise<string> {
  const s = await mgr.create({ provider: "claude", cwd: dir });
  await message(s.id, "bonjour");
  return s.id;
}

test("noter ne lance aucun tour, ne remonte pas la session, et survit à un redémarrage", async () => {
  const id = await session();
  const a = montrer(id, "a.html", "Accueil");
  const avant = { tours: recus().length, date: mgr.get(id)!.updatedAt };
  await pause(5);
  mgr.avis.noter(id, a.seq, a.path);
  assert.deepEqual(notes(id), ["Accueil"]);
  assert.equal(mgr.get(id)!.updatedAt, avant.date);
  assert.equal(recus().length, avant.tours);
  assert.equal(mgr.get(id)!.status, "idle");
  assert.deepEqual(de("avis").at(-1)!.payload, { notes: [{ seq: a.seq, path: a.path }] });
  await mgr.shutdown();
  store.close();
  store = new Store(join(dir, `base-${n}.db`));
  mgr = manager();
  assert.deepEqual(notes(id), ["Accueil"]);
  // Au chargement : même un écran qui ne lit que la queue du fil retrouve l'état.
  assert.ok(store.eventsTail(id, 1, "claude").some((e) => e.type === "avis"));
  await message(id, "la suite");
  assert.ok(recus().at(-1)!.startsWith("<hud-avis>\nValidé : « Accueil »\n"), recus().at(-1));
});

test("le message suivant porte les avis en tête, une seule fois, avec leur trace sous lui", async () => {
  const id = await session();
  const a = montrer(id, "b.html", "Accueil");
  const c = montrer(id, "c.html", "Contact");
  mgr.avis.noter(id, a.seq, a.path);
  mgr.avis.noter(id, c.seq, c.path);
  events = [];
  await message(id, "répète la suite");
  const lu = recus().at(-1)!;
  assert.ok(lu.startsWith("<hud-avis>\nValidé : « Accueil »\nValidé : « Contact »\n") && lu.includes("aucune action") && lu.endsWith("répète la suite"), lu);
  assert.equal((de("user_message")[0]!.payload as { text: string }).text, "répète la suite", "le texte joint ne passe pas pour le sien");
  assert.equal(traces().length, 1);
  const [u, t, r] = ["user_message", "history", "assistant_text_delta"].map((type) => de(type)[0]!.seq);
  assert.ok(u! < t! && t! < r!, "la trace suit le message et précède la réponse");
  assert.deepEqual(notes(id), []);
  assert.deepEqual(de("avis").at(-1)!.payload, { notes: [] });
  assert.throws(() => mgr.avis.annuler(id, a.seq), /trop tard/);
  await message(id, "encore");
  assert.equal(recus().at(-1), "encore");
});

test("le message d'un autre agent emporte les avis aussi ; une commande « / » et un compactage les laissent", async () => {
  const id = await session();
  const a = montrer(id, "d.html", "Prix");
  mgr.avis.noter(id, a.seq, a.path);
  await message(id, "/usage");
  assert.equal(recus().at(-1), "/usage");
  await message(id, "/compact");
  assert.equal(recus().at(-1), "/compact");
  assert.deepEqual(notes(id), ["Prix"]);
  const avant = tours();
  await mgr.prompt(id, "point d'étape", [], { id: "autre", title: "QA", kind: "message" });
  await attendre("le tour du pair", () => tours() > avant);
  assert.ok(recus().at(-1)!.startsWith("<hud-avis>\nValidé : « Prix »"), recus().at(-1));
  assert.deepEqual(notes(id), []);
});

test("rien ne se glisse dans un tour en cours, et le message en file emporte les avis à son départ", async () => {
  const id = await session();
  const a = montrer(id, "e.html", "Plan");
  await mgr.prompt(id, "sois lent");
  await attendre("le tour en cours", () => de("assistant_text_delta").some((e) => (e.payload as { text: string }).text.includes("j'attends")));
  mgr.avis.noter(id, a.seq, a.path);
  await mgr.tell((await mgr.create({ provider: "claude", cwd: dir })).id, id, "au passage");
  const glisse = () => de("assistant_text_delta").map((e) => (e.payload as { text: string }).text).find((t) => t.includes("glissé en cours"));
  await attendre("le message glissé", () => Boolean(glisse()));
  assert.doesNotMatch(glisse()!, /hud-avis|Validé/);
  await mgr.prompt(id, "et après");
  assert.deepEqual(notes(id), ["Plan"]);
  mgr.cancel(id);
  await attendre("le message suivant", () => recus().some((t) => t.includes("et après")));
  assert.ok(recus().at(-1)!.startsWith("<hud-avis>\nValidé : « Plan »"));
  await attendre("sa trace", () => traces().length === 1);
});

test("un départ raté garde les avis, comme une limite de quota dite en réponse", async () => {
  const id = await session();
  const a = montrer(id, "f.html", "Menu");
  mgr.avis.noter(id, a.seq, a.path);
  await message(id, "salut").catch(() => {});
  assert.deepEqual(notes(id), []);
  mgr.avis.noter(id, a.seq, a.path);
  await mgr.prompt(id, "refus net");
  await attendre("l'erreur", () => de("error").length === 1);
  await pause(30);
  assert.deepEqual(notes(id), ["Menu"]);
  const lignes = traces().length;
  await message(id, "à sec");
  await attendre("les avis rendus", () => notes(id).length === 1 && mgr.get(id)!.status === "idle");
  assert.ok(traces().length >= lignes);
  assert.deepEqual(de("avis").at(-1)!.payload, { notes: [{ seq: a.seq, path: a.path }] });
});

test("modifié, remontré ou parti, le fichier fait tomber l'avis, vérifié aussi juste avant l'envoi", async () => {
  const id = await session();
  const a = montrer(id, "g.html", "Un");
  const b = montrer(id, "h.html", "Deux");
  const c = montrer(id, "i.html", "Trois");
  for (const x of [a, b, c]) mgr.avis.noter(id, x.seq, x.path);
  const b2 = montrer(id, "h.html", "Deux");
  assert.deepEqual(notes(id), ["Un", "Trois"], "remontré : tombé tout de suite");
  assert.throws(() => mgr.avis.noter(id, b.seq, b.path), /remontré/);
  writeFileSync(a.fichier, "autre chose"); // hors de HUD : personne ne le dit
  unlinkSync(c.fichier);
  await message(id, "va");
  assert.equal(recus().at(-1), "va");
  assert.deepEqual(notes(id), []);
  assert.deepEqual(de("avis").at(-1)!.payload, { notes: [] });
  mgr.avis.noter(id, b2.seq, b2.path);
  mgr.avis.annuler(id, b2.seq);
  assert.deepEqual(notes(id), []);
});

test("« Prévenir l'agent » : un seul message et un seul tour, même demandé deux fois", async () => {
  const id = await session();
  const a = montrer(id, "j.html", "Accueil");
  const b = montrer(id, "k.html", "Contact");
  mgr.avis.noter(id, a.seq, a.path);
  mgr.avis.noter(id, b.seq, b.path);
  const avant = { recus: recus().length, tours: tours() };
  await Promise.all([mgr.prevenirAvis(id), mgr.prevenirAvis(id)]);
  await attendre("le tour", () => tours() > avant.tours);
  await mgr.prevenirAvis(id); // plus rien à dire
  assert.equal(recus().length, avant.recus + 1);
  assert.equal(recus().at(-1), "Validé : « Accueil »\nValidé : « Contact »");
  assert.deepEqual(notes(id), []);
  assert.equal(traces().length, 0, "le message les dit déjà : rien de joint");
});

test("agent au travail : « Prévenir » prend la file une fois, et un message retiré rend les avis", async () => {
  const id = await session();
  const a = montrer(id, "l.html", "Fiche");
  await mgr.prompt(id, "sois lent");
  await attendre("le tour en cours", () => de("assistant_text_delta").some((e) => (e.payload as { text: string }).text.includes("j'attends")));
  mgr.avis.noter(id, a.seq, a.path);
  await mgr.prevenirAvis(id);
  await mgr.prevenirAvis(id);
  assert.equal(de("message_queued").length, 1);
  mgr.unqueue(id, (de("message_queued")[0]!.payload as { queueId: string }).queueId);
  assert.deepEqual(notes(id), ["Fiche"]);
  mgr.cancel(id);
});

test("« Retoucher » emporte les autres avis : ce que le message dit déjà n'est pas redit, le reste est joint", async () => {
  const id = await session();
  const a = montrer(id, "m.html", "Accueil");
  const b = montrer(id, "n.html", "Contact");
  mgr.avis.noter(id, a.seq, a.path);
  mgr.avis.noter(id, b.seq, b.path);
  await message(id, "Validé : « Accueil »\nÀ retoucher : « Carte ». plus d'air");
  const lu = recus().at(-1)!;
  assert.equal(lu.split("Validé : « Accueil »").length, 2, lu);
  assert.equal(lu.split("Validé : « Contact »").length, 2, lu);
  assert.deepEqual(notes(id), []);
});

test("dans un terminal : l'avis part avec ce que l'humain écrit d'ici, et le journal ne le redit pas", async () => {
  const id = await session();
  const a = montrer(id, "o.html", "Accueil");
  mgr.avis.noter(id, a.seq, a.path);
  await attendre("au repos", () => mgr.get(id)!.status === "idle");
  const d: Dehors = { pid: 4242, conversation: "c", cwd: dir, name: "A", tmux: "a:@1.%2", projects: join(dir, "projects"), status: "idle", background: false, startedAt: Date.now() };
  assert.ok(mgr.setOutside(id, d));
  terminalEnPanne = true;
  await assert.rejects(mgr.prompt(id, "la suite"), /volet fermé/);
  assert.deepEqual(notes(id), ["Accueil"]);
  terminalEnPanne = false;
  events = [];
  await mgr.prompt(id, "la suite");
  assert.ok(tape[0]!.startsWith("<hud-avis>"), tape[0]);
  assert.deepEqual(notes(id), []);
  mgr.feed(id, [{ type: "user_message", payload: { text: "la suite" } }]);
  assert.equal(de("user_message").length, 1);
  assert.equal(traces().length, 1);
});

test("relu depuis le moteur, le message reste celui de l'humain et la trace vient dessous", () => {
  const bloc = blocAvis(["Validé : « Accueil »"]);
  const h = new History();
  const morceau = (sessionUpdate: string, text: string) => h.take({ sessionUpdate, content: { type: "text", text } });
  morceau("user_message_chunk", bloc);
  morceau("user_message_chunk", "la suite");
  morceau("agent_message_chunk", "bien");
  morceau("user_message_chunk", bloc + "collé au message");
  assert.deepEqual(h.messages(), [
    { role: "user", text: "la suite" },
    { role: "notice", text: bloc },
    { role: "assistant", text: "bien" },
    { role: "user", text: "collé au message" },
    { role: "notice", text: bloc },
  ]);
  const journal = join(dir, "projets", "p");
  const conv = "11111111-1111-1111-1111-111111111111";
  mkdirSync(journal, { recursive: true });
  writeFileSync(join(journal, conv + ".jsonl"), JSON.stringify({ type: "user", message: { content: [{ type: "text", text: bloc }, { type: "text", text: "la suite" }] } }));
  assert.deepEqual(readClaudeTranscript(dir, conv, join(dir, "projets")), [{ role: "user", text: "la suite" }, { role: "notice", text: bloc }]);
});
