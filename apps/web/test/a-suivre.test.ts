// « À suivre » : qui y monte, quand il en sort, et dans quel ordre.
import assert from "node:assert/strict";
import { test } from "node:test";
import { attendHumain, avancer, avecVides, etatsTenus, finTenue, ordreSuivi, origine, repliSuivi, SOURIS_CALME_MS, TENUE_MAX_MS, TRAVAIL_MS, type Etat, type Suivi } from "../src/lib/a-suivre.ts";
import { signeAgent } from "../src/lib/groups.ts";
import { see, type Seen } from "../src/lib/seen.ts";
import type { SessionSummary } from "../../../packages/protocol/src/index.ts";

const s = (id: string, status: SessionSummary["status"], patch: Partial<SessionSummary> = {}): SessionSummary =>
  ({ id, provider: "claude", title: id, cwd: "C:\\Atelier\\" + id, model: null, mode: null, status, createdAt: 0, updatedAt: 0, lastSeq: 0, models: [], modes: [], sousAgents: 0, ...patch }) as SessionSummary;
const T = 1_000_000;
const vide: Suivi = { etats: {}, attente: {} };
const pas = (suivi: Suivi | null, l: SessionSummary[], seen: Seen = {}, ouvertes: string[] = [], now = T) => avancer(suivi, l, seen, ouvertes, now);

test("une question, un accord et une erreur y montent tout de suite ; au repos et lu, personne", () => {
  const r = pas(vide, [s("q", "waiting_question"), s("a", "waiting_permission"), s("e", "error"), s("r", "idle"), s("f", "closed")], { r: "idle" });
  assert.deepEqual(r.suivi.etats, { q: "question", a: "accord", e: "erreur" });
  assert.equal(r.prochain, null);
});

test("au travail, seulement après trois secondes ; un court message n'y fait pas d'aller-retour", () => {
  const un = pas(vide, [s("t", "running")]);
  assert.deepEqual(un.suivi.etats, {});
  assert.equal(un.prochain, T + TRAVAIL_MS);
  const encore = pas(un.suivi, [s("t", "running")], {}, [], T + 1000);
  assert.equal(encore.suivi, un.suivi); // rien ne change : le même objet, donc aucun redessin
  assert.deepEqual(pas(un.suivi, [s("t", "running")], {}, [], T + TRAVAIL_MS).suivi.etats, { t: "travail" });
  assert.deepEqual(pas(un.suivi, [s("t", "idle")], { t: "idle" }, [], T + 2000).suivi, vide);
  // L'écran s'ouvre sur un agent déjà au travail : il y est d'emblée.
  assert.deepEqual(pas(null, [s("t", "running")]).suivi.etats, { t: "travail" });
  // Il y était pour une question : la réponse donnée, il y reste sans attendre.
  assert.deepEqual(pas({ etats: { t: "question" }, attente: {} }, [s("t", "running")]).suivi.etats, { t: "travail" });
});

test("au repos, mais un sous-agent travaille encore : au travail, pas « fini »", () => {
  const travail: Suivi = { etats: { t: "travail" }, attente: {} };
  assert.deepEqual(pas(travail, [s("t", "idle", { sousAgents: 2 })], { t: "new" }).suivi.etats, { t: "travail" });
  // Le signe dit la même chose que la section : jamais « Au travail » sans signe, ni avec le point « fini ».
  for (const neuf of [false, true]) assert.equal(signeAgent(s("t", "idle", { sousAgents: 2 }), neuf), "running");
  assert.deepEqual(pas(travail, [s("t", "idle", { sousAgents: 0 })], { t: "new" }).suivi.etats, { t: "fini" });
});

test("son tour est fini et lu, mais ses essais tournent en arrière-plan : il y reste ; une page servie ne le retient pas", () => {
  const tache = (kind: "shell" | "serve") => ({ tasks: [{ id: "b1", kind, title: "Tous les essais", since: T }] });
  const travail: Suivi = { etats: { t: "travail" }, attente: {} };
  // Pas encore lu : ce qu'il a dit passe devant.
  assert.deepEqual(pas(travail, [s("t", "idle", tache("shell"))], { t: "new" }).suivi.etats, { t: "fini" });
  // Lu, ouvert ou quitté : sa commande court toujours.
  for (const ouvertes of [["t"], []]) assert.deepEqual(pas(travail, [s("t", "idle", tache("shell"))], { t: "idle" }, ouvertes).suivi.etats, { t: "commande" });
  assert.equal(attendHumain("commande"), false);
  assert.deepEqual(pas(travail, [s("t", "idle", tache("serve"))], { t: "idle" }).suivi.etats, {});
  // Une commande brève ne le fait pas aller et venir, comme un tour bref.
  const un = pas(vide, [s("t", "idle", tache("shell"))], { t: "idle" });
  assert.deepEqual([un.suivi.etats, un.prochain], [{}, T + TRAVAIL_MS]);
  assert.deepEqual(ordreSuivi({ a: "commande", b: "travail" }, [s("a", "idle"), s("b", "running")], (x) => x.title), ["b", "a"]);
});

test("fini, il attend d'être lu ; ouvert, il est « Lu » sur-le-champ, garde sa place, puis retourne dans sa section", () => {
  const travail: Suivi = { etats: { t: "travail" }, attente: {} };
  const fini = pas(travail, [s("t", "idle")], { t: "new" }).suivi;
  assert.deepEqual(fini.etats, { t: "fini" });
  const ouvert = pas(fini, [s("t", "idle")], { t: "idle" }, ["t"]).suivi;
  assert.deepEqual(ouvert.etats, { t: "lu" });
  assert.equal(attendHumain("lu"), false, "lu : plus une carte, plus dans la pastille");
  // Ouvert, mais HUD derrière une autre fenêtre : rien n'est lu, il reste à relire.
  assert.deepEqual(pas(fini, [s("t", "idle")], { t: "new" }, ["t"]).suivi.etats, { t: "fini" });
  assert.deepEqual(pas(ouvert, [s("t", "idle")], { t: "idle" }, ["autre"]).suivi.etats, {});
  // Une conversation au repos qu'on ouvre n'y monte pas.
  assert.deepEqual(pas(vide, [s("t", "idle")], { t: "idle" }, ["t"]).suivi.etats, {});
});

test("lu ne change pas de place ; quitté sous la souris, il ne redevient pas « à relire » avant de partir", () => {
  const l = ["A", "B", "C"].map((id) => s(id, "idle"));
  assert.deepEqual(ordreSuivi({ A: "fini", B: "lu", C: "fini" }, l, (x) => x.title), ["A", "B", "C"]);
  assert.deepEqual(etatsTenus({ A: "fini", B: "travail" }, { B: "question" }), { A: "lu", B: "question" });
  assert.deepEqual(etatsTenus({ A: "fini" }, { A: "fini" }), { A: "fini" });
});

test("l'ordre : ce qui attend l'humain, les erreurs, les finis, le travail ; par nom dans un état", () => {
  const l = ["Zoé", "OPS", "Rédaction", "CTO", "Designer", "Accord"].map((id) => s(id, "idle"));
  const etats: Record<string, Etat> = { "Zoé": "question", OPS: "erreur", "Rédaction": "fini", Designer: "travail", CTO: "travail", Accord: "accord" };
  assert.deepEqual(ordreSuivi(etats, l, (x) => x.title), ["Accord", "Zoé", "OPS", "Rédaction", "CTO", "Designer"]);
});

test("au-delà de cinq au travail, les suivants se replient ; jamais une question, un fini ou la conversation ouverte", () => {
  const ids = ["q", "f", "t1", "t2", "t3", "t4", "t5", "t6", "t7", "t8"];
  const etats = Object.fromEntries(ids.map((id) => [id, id === "q" ? "question" : id === "f" ? "fini" : "travail"])) as Record<string, Etat>;
  assert.deepEqual(repliSuivi(ids, etats, [null]), { montres: ids.slice(0, 7), caches: 3 });
  assert.deepEqual(repliSuivi(ids, etats, ["t8"]), { montres: [...ids.slice(0, 7), "t8"], caches: 2 });
  assert.equal(repliSuivi(ids.slice(0, 7), etats, []).caches, 0);
});

test("la section d'origine, gardée en haut ou non : rangée, sinon son dossier ; un groupe vidé garde sa place", () => {
  const sections = [{ id: "s1", name: "Studio", position: 0, collapsed: false }] as any;
  assert.equal(origine(s("x", "idle", { pinned: true, sectionId: "s1" }), sections, []), "Studio");
  assert.equal(origine(s("x", "idle", { pinned: true }), sections, []), "Atelier");
  assert.equal(origine(s("x", "idle", { sectionId: "s1" }), sections, []), "Studio");
  assert.equal(origine(s("x", "idle"), sections, []), "Atelier");
  const g = (name: string, n: number) => ({ name, rows: Array.from({ length: n }, (_, i) => ({ s: s(name + i, "idle"), label: name + i })) });
  assert.deepEqual(avecVides([g("B", 1)], [g("A", 2), g("B", 3)]).map((x) => [x.name, x.rows.length]), [["A", 0], ["B", 1]]);
});

test("la souris sur la liste la retient le temps d'un clic, jamais assez pour cacher un agent qui travaille", () => {
  assert.equal(finTenue(1000, 1000), 1000 + SOURIS_CALME_MS); // elle vient d'arriver, puis se pose
  assert.equal(finTenue(1000, 2000), 2000 + SOURIS_CALME_MS); // elle a bougé depuis
  assert.equal(finTenue(1000, 4900), 1000 + TENUE_MAX_MS); // elle bouge sans cesse : la liste avance quand même
  assert.ok(TENUE_MAX_MS <= 5000);
});

test("la pastille compte ceux qui attendent l'humain, jamais ceux qui travaillent", () => {
  const etats: Etat[] = ["question", "accord", "erreur", "fini", "travail", "travail"];
  assert.deepEqual(etats.map(attendHumain), [true, true, true, true, false, false]);
});

test("un compactage lancé par HUD ne fait ni monter l'agent, ni redevenir « à relire »", () => {
  const compacte = s("c", "running", { compactage: true });
  const lu: Seen = { c: "idle" };
  assert.deepEqual(pas(null, [compacte], lu).suivi.etats, {});
  assert.deepEqual(pas(vide, [compacte], lu, [], T + 60_000).suivi, vide);
  assert.equal(see(lu, [compacte], []), lu, "il n'est pas vu au travail");
  assert.deepEqual(pas(vide, [s("c", "idle")], see(lu, [s("c", "idle")], [])).suivi.etats, {}, "fini : rien de neuf");
  // Un travail pas encore lu le reste pendant ce ménage ; un vrai tour, lui, monte.
  const neuf: Seen = { c: "new" };
  assert.deepEqual(pas(vide, [compacte], see(neuf, [compacte], [])).suivi.etats, { c: "fini" });
  assert.deepEqual(pas(null, [s("c", "running")], lu).suivi.etats, { c: "travail" });
  assert.equal(signeAgent(compacte, false), null);
});

test("arrêté par son quota : il y reste, même lu, avec son signe, jusqu'à ce qu'on le relance", () => {
  const arrete = s("t", "idle", { halted: "limit" });
  for (const vu of ["new", "idle"] as const) assert.deepEqual(pas(vide, [arrete], { t: vu }).suivi.etats, { t: "quota" });
  for (const neuf of [false, true]) assert.equal(signeAgent(arrete, neuf), "quota");
  assert.equal(attendHumain("quota"), true);
  // Une autre erreur de tour, un agent reparti ou dont un sous-agent travaille : ce n'est pas un arrêt par quota.
  assert.deepEqual(pas(vide, [s("t", "idle", { halted: "error" })], { t: "idle" }).suivi.etats, {});
  assert.equal(signeAgent(s("t", "running", { halted: "limit" }), false), "running");
  assert.equal(signeAgent(s("t", "idle", { halted: "limit", sousAgents: 1 }), false), "running");
});
