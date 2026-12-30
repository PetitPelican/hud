// Le CTO à l'écran : ses demandes, sa ligne dans la liste, sa proposition, et la carte du harnais dans le fil.
import assert from "node:assert/strict";
import { test } from "node:test";
import { agentCree, avecDemande, DEMANDES, ligneCto, porteProposition, sansBloc } from "../src/lib/cto.ts";
import { paquetManque, posteComplet, programmesManquants } from "../src/lib/harnais-poste.ts";
import { reduceAll } from "../src/lib/timeline.ts";
import { rangees } from "../src/lib/fil.ts";
import { toMarkdown } from "../src/lib/comfort.ts";

test("un poste pas encore lu, ou illisible, n'est jamais dit prêt", () => {
  assert.equal(posteComplet(null), null);
  assert.equal(posteComplet("erreur"), null);
  assert.equal(posteComplet({ python: { etat: "ok", version: "3.13" }, git: "ok" }), true);
  assert.equal(posteComplet({ python: { etat: "ancien", version: "3.8" }, git: "ok" }), false);
  assert.equal(posteComplet({ python: { etat: "ok", version: "3.13" }, git: "absent" }), false);
});

test("ce qui manque se nomme, et un paquet trop ancien ne manque pas", () => {
  assert.deepEqual(programmesManquants({ python: { etat: "absent", version: null }, git: "absent" }).map((m) => `${m.nom} (${m.site})`), ["Python (python.org)", "Git (git-scm.com)"]);
  assert.deepEqual(programmesManquants({ python: { etat: "ancien", version: "3.8" }, git: "ok" }).map((m) => m.nom), ["Python 3.9 ou plus"]);
  assert.deepEqual(programmesManquants("erreur"), []);
  const avec = (etat: "absent" | "ancien" | "en_cours" | "installe" | "echec", version: string | null) => paquetManque({ python: { etat: "ok", version: "3.13" }, git: "ok", harnais: { etat, version, raison: null, detail: null } });
  assert.deepEqual([avec("absent", null), avec("en_cours", null), avec("echec", null)], [true, true, true]);
  assert.deepEqual([avec("installe", "1.4.2"), avec("ancien", "1.3.0"), avec("en_cours", "1.3.0")], [false, false, false]);
  assert.equal(paquetManque({ python: { etat: "ok", version: "3.13" }, git: "ok" }), false, "un poste dont HUD est plus ancien ne dit rien du paquet");
});

test("une demande remplace une autre demande, jamais ce que l'humain a écrit", () => {
  const [un, deux, trois] = DEMANDES.map((d) => d.saisie) as [string, string, string];
  assert.equal(avecDemande("", un), un);
  assert.equal(avecDemande(un, deux), deux);
  assert.equal(avecDemande(deux.trim(), trois), trois);
  assert.equal(avecDemande("Voici ce que je voudrais faire : un site", trois), "Voici ce que je voudrais faire : un site\n" + trois);
});

test("la ligne sous son nom change une fois le harnais posé, ou dès qu'il a parlé là où il n'y a pas de gardes", () => {
  assert.equal(ligneCto({ gardesManquantes: true, provider: "claude", preview: "Bonjour" }), "Prépare ton ordinateur");
  assert.equal(ligneCto({ provider: "claude", preview: "" }), "Ton ordinateur et tes agents");
  assert.equal(ligneCto({ gardesManquantes: true, provider: "opencode", preview: "" }), "Prépare ton ordinateur");
  assert.equal(ligneCto({ gardesManquantes: true, provider: "opencode", preview: "Bonjour" }), "Ton ordinateur et tes agents");
});

test("le bloc de la proposition ne se lit jamais brut, même à moitié écrit", () => {
  assert.equal(sansBloc('Voici.\n\n```proposition\n{"nom":'), "Voici.");
  assert.equal(sansBloc('Voici.\n\n```proposition\n{"nom":"A"}\n```\nEt après.'), "Voici.\n\n\nEt après.");
  assert.equal(sansBloc("```js\nproposition\n```"), "```js\nproposition\n```");
  assert.ok(porteProposition("x\n```proposition\n{}") && !porteProposition("une proposition"));
});

test("une proposition retrouve l'agent qui en est né, même renommé, sans prendre le CTO ni un agent archivé", () => {
  const s = (id: string, cwd: string, plus = {}) => ({ [id]: { id, title: id, cwd, kind: "code" as const, archived: false, ...plus } });
  const p = { nom: "Mes factures" };
  assert.equal(agentCree("k", p, {}, {}), null);
  assert.equal(agentCree("k", p, {}, s("a", "C:\\Agents\\Mes-factures"))?.id, "a");
  assert.equal(agentCree("k", p, { k: "b" }, { ...s("a", "/x/Mes-factures"), ...s("b", "/x/Relances") })?.id, "b");
  assert.equal(agentCree("k", p, {}, s("a", "/x/Mes-factures", { archived: true })), null);
  assert.equal(agentCree("k", { nom: "CTO" }, {}, s("a", "/x/CTO", { cto: true })), null);
});

test("la pose du harnais est une seule carte, qui garde sa place d'un état à l'autre", () => {
  const e = (seq: number, type: string, payload: unknown) => ({ id: `e${seq}`, seq, sessionId: "s", provider: "claude", timestamp: seq, type, payload }) as never;
  const h = (seq: number, etat: string, raison?: string, detail?: string) => e(seq, "history", { role: "notice", harnaisCto: { etat, ...(raison ? { raison } : {}), ...(detail ? { detail } : {}) }, text: "Harnais" });
  const tl = reduceAll([h(1, "en_cours"), h(2, "echec", "pas de réseau"), e(3, "history", { role: "user", text: "Et maintenant ?" }), h(4, "en_place"), h(5, "inconnu")]);
  assert.deepEqual(tl.items.map((i) => i.kind), ["harnais", "user", "notice"]);
  const carte = tl.items[0]!;
  assert.ok(carte.kind === "harnais" && carte.etat === "en_place" && carte.raison === undefined);
  assert.equal(rangees(tl.items)[0]!.kind, "harnais");
  const rate = reduceAll([h(1, "en_cours"), h(2, "echec", "pas de réseau", "code 128")]).items[0]!;
  assert.ok(rate.kind === "harnais" && rate.raison === "pas de réseau" && rate.detail === "code 128", "la phrase et le détail restent séparés");
  // Relancée d'un échec, elle redescend là où la nouvelle pose commence.
  const refaite = reduceAll([h(1, "echec", "x"), e(2, "history", { role: "user", text: "un" }), h(3, "en_cours"), e(4, "history", { role: "user", text: "deux" }), h(5, "pose")]);
  assert.deepEqual(refaite.items.map((i) => i.kind), ["user", "harnais", "user"]);
  assert.match(toMarkdown({ title: "CTO", provider: "claude", cwd: "/x/CTO", createdAt: 0 } as never, tl), /Harnais en place/);
});
