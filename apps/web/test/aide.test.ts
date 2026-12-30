// L'aide et le premier lancement, côté écran : ce qui se décide sans rien afficher.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { blocageAide, montrerPremierLancement, phrasesBlocage, retourForfait } from "../src/lib/aide-logique.ts";
import { cleanFolderName, demandeCreation, membresEquipe, PREMIER_MESSAGE, prefixeEquipe, workflowsDe } from "../src/lib/creation.ts";
import { aideDe, SOMMAIRE } from "../src/lib/atelier.ts";
import type { Usage } from "../../../packages/protocol/src/index.ts";

const M = new Date(2026, 11, 29, 14, 0).getTime();
const pleine = (resetsAt: number | null): Usage => ({ available: true, reason: null, plan: null, checkedAt: M, limits: [{ name: "Session", window: "session", used: 100, resetsAt }] }) as Usage;
const etats = (claude: "pret" | "a-connecter" | "absent" | "inconnu", autre: "pret" | "a-connecter" = "a-connecter") => [
  { id: "claude" as const, etat: claude },
  { id: "antigravity" as const, etat: autre },
];

test("l'aide ne se barre que sur ce qui est su", () => {
  assert.equal(blocageAide(etats("pret"), null, M), null);
  assert.equal(blocageAide(etats("inconnu"), null, M), null);
  assert.equal(blocageAide(etats("a-connecter"), null, M), "compte");
  assert.equal(blocageAide(etats("absent"), null, M), "absent");
  assert.equal(blocageAide(etats("a-connecter", "pret"), null, M), "modele");
  assert.equal(blocageAide(etats("absent", "pret"), null, M), "modele");
  assert.equal(blocageAide(etats("pret"), pleine(M + 3600_000), M), "epuise");
});

test("l'heure du retour ne se dit que si le relevé la donne", () => {
  assert.equal(retourForfait(pleine(new Date(2026, 11, 29, 16, 40).getTime()), M), "à 16 h 40");
  assert.match(retourForfait(pleine(new Date(2026, 11, 31, 9, 5).getTime()), M)!, /31 à 9 h 05$/);
  assert.equal(retourForfait(pleine(null), M), null);
  assert.equal(retourForfait(null, M), null);
  assert.equal(phrasesBlocage("epuise", null, null).texte, "Le guide répondra de nouveau en même temps que tes agents. Ses pages restent ouvertes.");
  assert.match(phrasesBlocage("epuise", null, "à 16 h 40").texte, /^Il se recharge à 16 h 40\. /);
  assert.match(phrasesBlocage("modele", "antigravity", null).texte, /avec Antigravity\./);
});

test("la page du premier lancement : seulement sans aucun agent, sur ce poste, et jamais après", () => {
  const o = { fait: false, poste: null, sessions: {} };
  assert.equal(montrerPremierLancement(o), true);
  assert.equal(montrerPremierLancement({ ...o, sessions: { a: { kind: "chat" } } }), true); // une conversation n'est pas un agent
  assert.equal(montrerPremierLancement({ ...o, sessions: { a: {} } }), false);
  assert.equal(montrerPremierLancement({ ...o, fait: true }), false);
  assert.equal(montrerPremierLancement({ ...o, poste: "autre" }), false);
});

test("la demande de création suit la proposition et la fiche", () => {
  const fiche = { id: "dev", name: "Dev", path: null, harnaisProfil: "developpeur", recommendedTools: ["recherche web"] } as never;
  const p = { forme: "seul" as const, nom: " Factures ", profil: "dev", objectif: "Suivre les impayés", premier_message: PREMIER_MESSAGE };
  const r = demandeCreation({ p, fiche, parentDir: "/atelier", provider: "claude", dryRun: false });
  assert.deepEqual([r.name, r.mode, r.cap, r.harnaisProfil, r.enabledToolTypes, r.enabledWorkflows, r.dryRun], ["Factures", "solo", "Suivre les impayés", "developpeur", ["recherche web"], ["parcours", "ecart"], false]);
  const e = demandeCreation({ p: { ...p, forme: "equipe", profil: "" }, fiche: null, parentDir: "/atelier", provider: "claude", dryRun: true });
  assert.deepEqual([e.mode, e.profileSheet, e.teamMembers?.map((m) => m.role), e.enabledWorkflows], ["team_project", null, ["po", "qa", "ops"], ["parcours"]]);
  assert.deepEqual(workflowsDe("bi"), ["parcours", "pbi"]);
  assert.equal(cleanFolderName("  Mes <factures> "), "Mes-factures");
});

test("une équipe s'ouvre QA en tête, au préfixe du projet", () => {
  const a = (name: string, role: string | null) => ({ cwd: "/p/" + name, name, role });
  assert.equal(prefixeEquipe("Réservations 2"), "RSERVATI-");
  assert.equal(prefixeEquipe("  "), "");
  const m = membresEquipe([a("Site · PO", "po"), a("Site · OPS", "ops"), a("Site · QA", "qa")], "SITE-");
  assert.deepEqual(m.map((x) => [x.title, x.isParent]), [["SITE-QA", true], ["SITE-PO", false], ["SITE-OPS", false]]);
  assert.deepEqual(membresEquipe([a("Un", null), a("Deux", null)], "").map((x) => x.isParent), [true, false]);
});

test("chaque repère posé pour l'aide est toujours dans le code", () => {
  const code = ["RightPanelBar", "Composer", "PlusMenu", "Reglages"].map((f) => readFileSync(join(import.meta.dirname, "../src/components", f + ".tsx"), "utf8")).join("\n");
  for (const id of ["suivi", "fichiers", "modifications", "saisie", "joindre", "service", "modele", "effort", "mode", "interrompre", "file"])
    assert.match(code, new RegExp(`(data-aide=|aide=|aide: |aide=\\{effort \\? )"${id}"`), id);
});

test("la liste des éléments et l'écran disent la même chose : chaque identifiant posé, aucun de trop", () => {
  const src = join(import.meta.dirname, "../src");
  const liste = JSON.parse(readFileSync(join(import.meta.dirname, "../../../packages/guide/aide/elements.json"), "utf8")) as { id: string }[];
  const poses = new Set<string>();
  // Les formes de pose : aide("x"), data-aide="x", aide="x", aide: "x", aide={… ? "x"}, et le sommaire de l'Atelier.
  const formes = [/\baide\("([\w-]+)"\)/g, /\bdata-aide="([\w-]+)"/g, /\baide(?:=|: )"([\w-]+)"/g, /\baide=\{\w+ \? "([\w-]+)"/g];
  for (const f of readdirSync(src, { recursive: true, encoding: "utf8" })) {
    if (!/\.tsx?$/.test(f)) continue;
    const texte = readFileSync(join(src, f), "utf8");
    for (const forme of formes) for (const m of texte.matchAll(forme)) poses.add(m[1]!);
    if (texte.includes("data-aide={aideDe(")) for (const x of SOMMAIRE) if (aideDe(x.id)) poses.add(aideDe(x.id)!);
  }
  assert.deepEqual([...poses].sort(), liste.map((e) => e.id).sort());
  // « Montre-le-moi » depuis une question toute prête : son élément est posé, comme tout le chemin qui y mène.
  const ecrans = JSON.parse(readFileSync(join(import.meta.dirname, "../../../packages/guide/aide/ecrans.json"), "utf8"));
  const montres = [...JSON.stringify(ecrans).matchAll(/"montre":"([^"]+)"/g)].map((m) => m[1]!);
  assert.ok(montres.length > 0);
  for (const id of [...montres, ...(liste as { id: string; apres?: string | null }[]).flatMap((e) => e.apres ?? [])]) assert.ok(poses.has(id), id);
});
