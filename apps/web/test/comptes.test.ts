import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import type { AccountState, ProviderId, Usage } from "../../../packages/protocol/src/index.ts";
import { aucunService, comptesReunis, cibleConnexion, ciblesBascule, compteDe, epuise, estCePoste, etatService, libelleService, serviceDeRepli, jaugesCompte, nomNouveauCompte, plusieursComptes, profilsDe, quiChange, resteAuTerminal, compteVu, nomCompte, teinteCompte } from "../src/lib/comptes.ts";
import { lireEntree, SOMMAIRE } from "../src/lib/atelier.ts";

const lire = (f: string) => readFileSync(new URL(`../src/${f}`, import.meta.url), "utf8");

test("un compte ajouté reçoit son nom d'office : le premier numéro libre", () => {
  assert.equal(nomNouveauCompte("Claude", ["Compte principal"]), "Claude 2");
  assert.equal(nomNouveauCompte("Claude", ["Compte principal", "Claude 2", "Claude 4"]), "Claude 3");
});

test("un autre compte ne se propose que là où HUD sait les tenir séparés", () => {
  assert.equal(plusieursComptes("claude"), true);
  assert.equal(plusieursComptes("antigravity"), false);
  assert.equal(plusieursComptes("opencode"), false);
});

test("les comptes vivent dans les Paramètres, plus dans l'Atelier", () => {
  assert.ok(!SOMMAIRE.map((x) => x.id as string).includes("comptes"));
  assert.equal(lireEntree("comptes"), "accueil", "une entrée gardée sur l'appareil revient à l'accueil");
  assert.match(lire("components/Sheets.tsx"), /tab === "comptes" && <Comptes \/>/);
});

const etat = (connected: boolean | null) => ({ connected }) as AccountState;
const profil = (id: string, provider: ProviderId = "claude") => ({ id, provider });

test("se connecter : le compte connu et libre d'abord, le principal en tête ; sinon il faut en créer un", () => {
  const deux = [profil("claude-ab"), profil("claude-default")];
  assert.equal(cibleConnexion(deux, { "claude-ab": etat(false), "claude-default": etat(false) }), "claude-default");
  assert.equal(cibleConnexion(deux, { "claude-ab": etat(false), "claude-default": etat(true) }), "claude-ab");
  assert.equal(cibleConnexion(deux, { "claude-ab": etat(true), "claude-default": etat(true) }), null);
});

test("un faux deuxième compte Antigravity, gardé d'une ancienne version, ne se montre pas", () => {
  const tous = [profil("claude-default"), profil("claude-ab"), profil("antigravity-default", "antigravity"), profil("antigravity-cd", "antigravity")];
  assert.deepEqual(profilsDe("claude", tous).map((p) => p.id), ["claude-default", "claude-ab"]);
  assert.deepEqual(profilsDe("antigravity", tous).map((p) => p.id), ["antigravity-default"]);
});

const T = new Date(2026, 11, 28, 12).getTime(); // un lundi, midi
const releve = (limits: Usage["limits"]): Usage => ({ available: true, reason: null, plan: null, limits, checkedAt: T }) as Usage;

test("deux jauges par compte : la session et la semaine de tous les modèles ; le reste se déplie", () => {
  const u = releve([
    { name: "Fable", window: "week", used: 80, resetsAt: null },
    { name: "Tous les modèles", window: "week", used: 62, resetsAt: new Date(2026, 11, 30, 9).getTime() },
    { name: "Session en cours", window: "session", used: 0, resetsAt: null },
  ]);
  const { principales, autres } = jaugesCompte(u, T);
  assert.deepEqual(principales.map((j) => [j.nom, j.pct, j.ton, j.pied]), [
    ["Session", 0, "live", "pas commencée"],
    ["Semaine", 62, "live", "repart mercredi à 09:00"],
  ]);
  assert.deepEqual(autres.map((j) => [j.nom, j.pct, j.ton]), [["Fable · Semaine", 80, "accent"]]);
});

test("les jauges sans relevé, sans fenêtre nommée, et au bout", () => {
  assert.deepEqual(jaugesCompte(null, T), { principales: [], autres: [] });
  const sans = jaugesCompte(releve([10, 90, 40].map((used, i) => ({ name: `L${i}`, window: null, used, resetsAt: null })) as Usage["limits"]), T);
  assert.deepEqual(sans.principales.map((j) => j.nom), ["L1", "L2"]);
  assert.equal(epuise(releve([{ name: "s", window: "session", used: 100, resetsAt: null }]), T), true);
  assert.equal(epuise(releve([{ name: "s", window: "session", used: 99, resetsAt: null }]), T), false);
  assert.equal(epuise(null, T), false);
});

test("« Gérer les services branchés » et « Gérer les extensions » mènent aux outils, qui les montrent, pas à une page qui ne les a plus", () => {
  const src = lire("components/PlusMenu.tsx");
  assert.doesNotMatch(src, /sheet: "settings"/);
  assert.equal([...src.matchAll(/atelierEntree: "outils"/g)].length, 2);
  // Chacun ouvre sa sorte : la page range les outils en trois onglets.
  assert.match(src, /montrer\("services"\)[\s\S]*Gérer les services branchés[\s\S]*montrer\("extensions"\)[\s\S]*Gérer les extensions/);
  assert.match(lire("components/AtelierTaches.tsx"), /nom: "Services branchés"[\s\S]*nom: "Extensions"/);
});

test("« ton navigateur » : seulement quand l'écran est ouvert sur la machine du service", () => {
  for (const h of ["localhost", "127.0.0.1", "[::1]"]) assert.equal(estCePoste(h), true, h);
  for (const h of ["hud.example.com", "192.168.1.20", "127.0.0.1.example.com", "poste"]) assert.equal(estCePoste(h), false, h);
});

test("un service est prêt, à connecter ou absent ; tant qu'on ne sait pas, on ne barre rien", () => {
  assert.equal(etatService(true, etat(true)), "pret");
  assert.equal(etatService(true, etat(false)), "a-connecter");
  assert.equal(etatService(true, etat(null)), "inconnu", "un état illisible n'est pas une déconnexion");
  assert.equal(etatService(true, undefined), "inconnu", "pas encore relevé");
  assert.equal(etatService(false, etat(true)), "absent");
  assert.equal(etatService(true, { connected: false, installed: false } as AccountState), "absent");
  assert.equal(compteDe("claude", { claude: "claude-ab" }), "claude-ab");
  assert.equal(compteDe("opencode", null), "opencode-default");
});

test("le choix du service dit le geste qui manque", () => {
  assert.equal(libelleService("OpenCode", "a-connecter"), "OpenCode, se connecter");
  assert.equal(libelleService("OpenCode", "absent"), "OpenCode, à installer");
  assert.equal(libelleService("Claude", "pret"), "Claude");
  assert.equal(libelleService("Claude", "inconnu"), "Claude");
});

test("les cartes de connexion ne prennent l'accueil que si l'on est sûr que rien n'est connecté", () => {
  assert.equal(aucunService(["a-connecter", "absent", "a-connecter"]), true);
  assert.equal(aucunService(["a-connecter", "inconnu"]), false);
  assert.equal(aucunService(["a-connecter", "pret"]), false);
  assert.equal(aucunService([]), false, "avant la première réponse du service");
});

test("le service choisi n'est pas connecté : on part sur un autre qui l'est, sinon le choix reste", () => {
  const s = (claude: "pret" | "a-connecter" | "inconnu", opencode: "pret" | "a-connecter") => [{ id: "claude" as const, etat: claude }, { id: "opencode" as const, etat: opencode }];
  assert.equal(serviceDeRepli("claude", s("a-connecter", "pret")), "opencode");
  assert.equal(serviceDeRepli("claude", s("pret", "pret")), null);
  assert.equal(serviceDeRepli("claude", s("inconnu", "pret")), null);
  assert.equal(serviceDeRepli("claude", s("a-connecter", "a-connecter")), null);
});

test("changer de moteur : tous ceux qui peuvent travailler se proposent, OpenCode compris", () => {
  const services = [{ id: "claude", etat: "pret" }, { id: "antigravity", etat: "pret" }, { id: "opencode", etat: "pret" }] as const;
  assert.deepEqual(ciblesBascule("claude", services), ["antigravity", "opencode"]);
  assert.deepEqual(ciblesBascule("opencode", services), ["claude", "antigravity"]);
  // Pas connecté ou pas installé : pas proposé ; pas encore relevé : on ne barre rien.
  assert.deepEqual(ciblesBascule("claude", [{ id: "antigravity", etat: "a-connecter" }, { id: "opencode", etat: "inconnu" }]), ["opencode"]);
  assert.deepEqual(ciblesBascule("claude", [{ id: "antigravity", etat: "absent" }]), []);
});

test("changer de compte : ne comptent que ceux qui changent ; un agent réglé à part ou dans un terminal garde le sien", () => {
  const a = (accountId: string, plus: object = {}) => ({ provider: "claude" as const, archived: false, accountId, ...plus });
  const l = [a("un"), a("un", { accountFixe: "reste" }), a("un", { accountFixe: "choisi" }), a("deux"), a("un", { accountNext: { id: "deux", nom: "Deux" } }), a("un", { outside: true }), a("un", { archived: true }), { ...a("un"), provider: "opencode" as const }];
  assert.deepEqual(quiChange(l as Parameters<typeof quiChange>[0], "deux"), { changent: 2, aPart: 1 });
  assert.match(resteAuTerminal(["CTO"]), /^CTO garde son compte : il est ouvert/);
  assert.match(resteAuTerminal(["CTO", "QA"]), /^CTO, QA gardent leur compte : ils sont ouverts/);
});

test("sous « Tous », un compte garde sa couleur d'un poste à l'autre, et un seul par poste se montre s'ils diffèrent", () => {
  const p = (id: string, nom: string, provider: "claude" | "antigravity" = "claude") => ({ id, provider, label: nom });
  const r = comptesReunis([{ cle: "", profils: [p("a", "Pro"), p("g", "Gemini", "antigravity"), p("b", "Perso")] }, { cle: "mac", profils: [p("a", "Perso"), p("c", "Client")] }]);
  assert.deepEqual([...r.rang], [["|a", 0], ["|b", 1], ["mac|a", 1], ["mac|c", 2]]);
  assert.equal(r.plusieurs, true);
  assert.equal(comptesReunis([{ cle: "", profils: [p("a", "Pro")] }, { cle: "mac", profils: [p("a", "Client")] }]).plusieurs, true);
  assert.equal(comptesReunis([{ cle: "", profils: [p("a", "Pro")] }, { cle: "mac", profils: [p("z", "Pro")] }]).plusieurs, false);
});

test("le compte montré est celui où l'agent tourne ; celui du réglage s'annonce à part", () => {
  const profils = [{ id: "a", provider: "claude" as const }, { id: "x", provider: "antigravity" as const }, { id: "b", provider: "claude" as const }];
  const s = { provider: "claude" as const, account: "Un", accountId: "a" };
  assert.deepEqual(compteVu(s, profils), { id: "a", nom: "Un", vers: null, phrase: "Un", plusieurs: true });
  assert.equal(compteVu({ ...s, accountNext: { id: "b", nom: "Deux" } }, profils)!.phrase, "Un, passera sur Deux au redémarrage");
  assert.equal(compteVu(s, profils.slice(0, 2))!.plusieurs, false);
  assert.equal(compteVu({ ...s, provider: "opencode" }, profils), null);
  // Une couleur par compte Claude ; un compte inconnu n'emprunte celle de personne.
  assert.notEqual(teinteCompte(profils, "a"), teinteCompte(profils, "b"));
  assert.equal(teinteCompte(profils, "inconnu"), "var(--muted)");
  assert.deepEqual([nomCompte({ label: "Atelier · a@exemple.fr" }), nomCompte({ nom: "Bureau", label: "a@exemple.fr" })], ["Atelier", "Bureau"]);
});
