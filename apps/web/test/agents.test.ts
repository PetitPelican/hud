// Ce que les agents envoient d'eux-mêmes et que l'écran montre : la liste de
// tâches, le message proposé, les commandes « / ».
import assert from "node:assert/strict";
import { test } from "node:test";
import { completeCommand, matchCommands, shortDescription, slashQuery } from "../src/lib/commands.ts";
import { fileSize, looksLike } from "../src/lib/files.ts";
import { keyBytes, pushHint, pushObstacle } from "../src/lib/push.ts";
import { emptyTimeline, planProgress, reduce, reduceAll } from "../src/lib/timeline.ts";
import type { Command, EventType, NormalizedEvent } from "../../../packages/protocol/src/index.ts";

let seq = 0;
const ev = (type: EventType, payload: unknown): NormalizedEvent => ({ seq: ++seq, sessionId: "s", provider: "antigravity", timestamp: 1000 + seq, type, payload });
const plan = (...statuts: string[]) => ev("plan", { entries: statuts.map((status, i) => ({ title: "étape " + (i + 1), status })) });

test("la liste de tâches : la dernière dite fait foi, et on sait où l'agent en est", () => {
  seq = 0;
  let tl = reduceAll([plan("in_progress", "pending", "pending"), plan("completed", "in_progress", "pending")]);
  assert.deepEqual(planProgress(tl.plan), { done: 1, total: 3, current: "étape 2" });
  // Rien en cours : la tâche du moment est la prochaine à faire.
  tl = reduce(tl, plan("completed", "pending", "pending"));
  assert.deepEqual(planProgress(tl.plan), { done: 1, total: 3, current: "étape 2" });
  tl = reduce(tl, plan("completed", "completed", "completed"));
  assert.deepEqual(planProgress(tl.plan), { done: 3, total: 3, current: null });
  // La liste n'entre pas dans le fil : elle a sa place à elle.
  assert.equal(tl.items.length, 0);
  assert.equal(planProgress(emptyTimeline().plan), null);
  // L'agent retire sa liste.
  assert.equal(reduce(tl, ev("plan", { entries: [] })).plan, null);
});

test("un nouveau message efface une liste finie, garde une liste en cours", () => {
  seq = 0;
  const finie = reduceAll([plan("completed", "completed"), ev("turn_complete", { stopReason: "end_turn", durationMs: 1 })]);
  // La fin du tour ne l'efface pas : on la lit encore.
  assert.equal(finie.plan?.length, 2);
  assert.equal(reduce(finie, ev("user_message", { text: "suite" })).plan, null);
  const enCours = reduceAll([plan("completed", "in_progress")]);
  assert.equal(reduce(enCours, ev("user_message", { text: "suite" })).plan?.length, 2);
});

test("le message proposé par l'agent tient jusqu'au message suivant, ou jusqu'à son retrait", () => {
  seq = 0;
  let tl = reduceAll([ev("suggestion", { text: "Lance les tests" }), ev("turn_complete", { stopReason: "end_turn", durationMs: 1 })]);
  assert.equal(tl.suggestion, "Lance les tests");
  assert.equal(reduce(tl, ev("suggestion", { text: "" })).suggestion, null);
  tl = reduce(tl, ev("user_message", { text: "autre chose" }));
  assert.equal(tl.suggestion, null);
});

test("un fichier produit : ce que son nom laisse attendre, et sa taille dite simplement", () => {
  assert.equal(looksLike("index.html"), "page");
  assert.equal(looksLike("Rapport.HTM"), "page");
  assert.equal(looksLike("logo.SVG"), "image");
  assert.equal(looksLike("notes.md"), "file");
  assert.equal(looksLike("html"), "file"); // un nom sans point n'a pas de genre
  assert.equal(looksLike("page.html.bak"), "file");
  assert.equal(fileSize(0), "0 o");
  assert.equal(fileSize(1023), "1023 o");
  assert.equal(fileSize(1024), "1 Ko");
  assert.equal(fileSize(3500), "3,4 Ko");
  assert.equal(fileSize(250 * 1024), "250 Ko");
  assert.equal(fileSize(1024 * 1024), "1 Mo");
  assert.equal(fileSize(1.25 * 1024 * 1024), "1,3 Mo");
  assert.equal(fileSize(-1), "");
});

test("les notifications poussées : pourquoi elles ne sont pas possibles ici, dit en clair", () => {
  const tout = { secure: true, worker: true, manager: true, notification: true, ios: false, installed: false };
  assert.equal(pushObstacle(tout), null);
  assert.match(pushObstacle({ ...tout, secure: false })!, /HTTPS/);
  // Sur iPhone, seul le cockpit ajouté à l'écran d'accueil peut notifier — et on le dit avant de parler du navigateur.
  assert.match(pushObstacle({ ...tout, ios: true, manager: false })!, /écran d'accueil/);
  assert.equal(pushObstacle({ ...tout, ios: true, installed: true }), null);
  assert.match(pushObstacle({ ...tout, manager: false })!, /ne sait pas/);
  assert.match(pushObstacle({ ...tout, worker: false })!, /ne sait pas/);
  assert.match(pushObstacle({ ...tout, notification: false })!, /ne sait pas/);
  // L'adresse d'abord : sans elle rien d'autre ne compte.
  assert.match(pushObstacle({ ...tout, secure: false, ios: true })!, /HTTPS/);
});

test("la clé du service arrive au navigateur dans la forme qu'il attend", () => {
  const octets = Uint8Array.from({ length: 65 }, (_, i) => (i * 37 + 4) % 256);
  const texte = Buffer.from(octets).toString("base64url");
  assert.equal(/[+/=]/.test(texte), false);
  assert.deepEqual([...keyBytes(texte)], [...octets]);
  assert.deepEqual([...keyBytes("-_8")], [251, 255]); // les deux signes propres à cette écriture, sans bourrage
});

// ── les commandes « / » ─────────────────────────────────────────────────

const CMDS: Command[] = [
  { name: "goal", description: "Run until the specified goal is completely finished." },
  { name: "compact", description: "Compact the conversation now (summarize history to free up the context window)." },
  { name: "agentic-clean", description: "Fait le ménage d'un projet ou de tout un atelier : supprime les caches régénérables et signale le reste." },
  { name: "plan" },
];

test("la liste des commandes s'ouvre sur une barre en tête, et se retire dès qu'une espace est tapée", () => {
  assert.equal(slashQuery("/"), "");
  assert.equal(slashQuery("/Go"), "go");
  assert.equal(slashQuery("/goal "), null); // la commande est choisie : on écrit sa suite
  assert.equal(slashQuery("/goal finir"), null);
  assert.equal(slashQuery("voir /goal"), null); // une barre au milieu d'une phrase n'est pas une commande
  assert.equal(slashQuery(""), null);
  assert.equal(slashQuery("/a\nb"), null);
});

test("la recherche d'une commande : celles qui commencent par le texte d'abord, puis celles qui le contiennent", () => {
  const noms = (q: string) => matchCommands(CMDS, q).map((c) => c.name);
  assert.deepEqual(noms(""), ["goal", "compact", "agentic-clean", "plan"]);
  assert.deepEqual(noms("c"), ["compact", "agentic-clean"]);
  assert.deepEqual(noms("PL"), ["plan"]);
  // « compact » vient avant « plan » dans la liste de l'agent, mais « plan » commence par la lettre cherchée.
  assert.deepEqual(noms("p"), ["plan", "compact"]);
  assert.deepEqual(noms("an"), ["agentic-clean", "plan"]);
  assert.deepEqual(noms("zzz"), []);
  assert.equal(completeCommand(CMDS[0]!), "/goal ");
});

test("la description d'une commande tient sur une ligne : sa première phrase, coupée si elle est trop longue", () => {
  assert.equal(shortDescription(CMDS[0]!), "Run until the specified goal is completely finished.");
  assert.equal(shortDescription(CMDS[2]!), "Fait le ménage d'un projet ou de tout un atelier :");
  assert.equal(shortDescription(CMDS[3]!), "");
  const longue = shortDescription({ name: "x", description: "mot ".repeat(80) }, 40);
  assert.equal(longue.length <= 40, true);
  assert.equal(longue.endsWith("…"), true);
});

test("la ligne des notifications dit pourquoi l'appareil ne peut pas, jamais « pas possible » tout court", () => {
  assert.equal(pushHint("unsupported", "Il faut l'adresse en HTTPS."), "Il faut l'adresse en HTTPS.");
  assert.match(pushHint("unsupported", null), /service de fond/);
  assert.match(pushHint("blocked", null), /navigateur/);
  assert.equal(pushHint(null, null), "Vérification…");
  assert.match(pushHint("off", null), /écran fermé/);
});
