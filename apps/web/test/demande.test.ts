// La demande d'autorisation : ce qu'on lit avant de dire oui.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { annonceSuivantes, lignesCommande, lignesDiff, outilMcp, porteeToujours, programme, quiDemande, rangerChoix, sorteDe, titreDemande } from "../src/lib/demande.ts";
import type { Permission } from "../src/lib/timeline.ts";

const OUI = { optionId: "allow-once", name: "Yes", kind: "allow_once" as const };
const NON = { optionId: "reject", name: "No", kind: "reject_once" as const };
const toujours = (name: string, optionId = "allow-with-updates") => ({ optionId, name, kind: "allow_always" as const });
const p = (o: Partial<Permission> = {}): Permission => ({ requestId: "r", title: "npm test", kind: "execute", detail: "npm test", options: [OUI, NON], ...o });

test("une commande par ligne, sans jamais en perdre un caractère utile", () => {
  assert.deepEqual(lignesCommande("cd site; npm run build && git add -A || echo non"), ["cd site;", "npm run build &&", "git add -A ||", "echo non"]);
  assert.deepEqual(lignesCommande(`git commit -m "a; b && c"; (cd x && ls); echo 'd;e'`), [`git commit -m "a; b && c";`, "(cd x && ls);", "echo 'd;e'"]);
  assert.deepEqual(lignesCommande("echo a\\; b; ls"), ["echo a\\; b;", "ls"]);
  assert.deepEqual(lignesCommande('echo "jamais refermé; rm -rf x'), ['echo "jamais refermé; rm -rf x'], "guillemet ouvert : telle quelle");
  assert.deepEqual(lignesCommande("a; b\nc"), ["a; b", "c"], "déjà sur plusieurs lignes : telle quelle");
  for (const c of ["cd a;b&&c", "x | y; z", "for i in 1 2; do echo $i; done"]) assert.equal(lignesCommande(c).join("").replace(/\s/g, ""), c.replace(/\s/g, ""));
  assert.deepEqual(programme("npm run build -- --x"), ["npm run build", " -- --x"]);
  assert.deepEqual(programme("git push --force"), ["git push", " --force"]);
});

test("le titre et qui demande : les mots de l'agent s'il en a, sinon le geste ; la garde l'emporte", () => {
  assert.equal(titreDemande(p({ description: "Lancer les essais" })), "Lancer les essais");
  assert.equal(quiDemande(p({ description: "Lancer les essais" }), "CTO"), "CTO veut lancer cette commande");
  assert.equal(titreDemande(p()), "Lancer une commande");
  assert.equal(quiDemande(p(), "CTO"), "CTO attend ton accord");
  assert.equal(titreDemande(p({ kind: "edit", title: "Edit C:\\site\\visites.html", detail: "C:\\site\\visites.html" })), "Modifier visites.html");
  assert.equal(titreDemande(p({ kind: "fetch", title: "Fetch", detail: "https://exemple.fr/a" })), "Lire une page sur exemple.fr");
  assert.equal(titreDemande(p({ kind: "fetch", title: "Chercher", detail: undefined })), "Chercher");
  assert.equal(quiDemande(p({ subagent: "Relire" }), "CTO"), "Le sous-agent « Relire » attend ton accord");
  assert.equal(sorteDe(p({ guard: "motif" })), "garde");
  assert.equal(quiDemande(p({ guard: "motif", subagent: "Relire" }), "CTO"), "Une garde de l'atelier demande ton accord");
});

test("« toujours » dit ce qu'il couvre vraiment, et pour combien de temps quand on le sait", () => {
  const dit = (name: string, kind: Permission["kind"] = "execute") => porteeToujours(toujours(name), kind);
  assert.equal(dit("Yes, and don't ask again for npm test commands"), "les commandes npm test dans ce projet");
  assert.equal(dit("Yes, and don't ask again for exemple.fr", "fetch"), "exemple.fr dans ce projet");
  assert.equal(dit("Yes, and don't ask again for WebSearch commands", "search"), "WebSearch dans ce projet");
  assert.equal(dit("Yes, during this session", "read"), "les lectures dans cette session");
  assert.equal(dit("Yes, allow all edits during this session", "edit"), "les modifications dans cette session");
  assert.equal(dit("Yes, allow all edits in docs/ during this session", "edit"), "les modifications dans docs/ pour cette session");
  assert.equal(dit("Yes, and always allow access to docs/ from this project"), "l'accès à docs/ dans ce projet");
  assert.equal(dit("Yes, and allow access to docs/ and wc commands"), "les commandes wc et l'accès à docs/ dans ce projet");
  assert.equal(dit("Yes, and allow docs/, a/ access and wc commands"), "les commandes wc et l'accès à docs/, a/ dans ce projet");
  assert.equal(dit("Yes, something new"), null, "un nom inconnu n'est pas traduit au hasard");
  assert.equal(porteeToujours(toujours("Toujours autoriser l'outil run_command dans cette session", "cockpit:always"), "execute"), "les commandes dans cette session");
  assert.equal(porteeToujours(toujours("Toujours autoriser l'outil jira_create dans cette session", "cockpit:always"), "other"), "jira_create dans cette session");
});

test("les choix : oui, non, et aucun autre n'est caché ; ceux lus dans un terminal gardent leurs mots", () => {
  const inconnu = toujours("Yes, something new");
  const r = rangerChoix(p({ options: [NON, inconnu, OUI] }));
  assert.deepEqual([r.oui, r.non], [OUI, NON], "l'ordre donné par l'agent ne compte pas");
  assert.deepEqual(r.autres, [{ o: inconnu, debut: "Yes, something new", portee: null }]);
  const tty = rangerChoix(p({ requestId: "tty_1", options: [OUI, toujours("Yes, during this session", "1"), toujours("Yes, for all", "2"), NON] }));
  assert.deepEqual(tty.autres.map((x) => x.debut), ["Yes, during this session", "Yes, for all"]);
  assert.deepEqual(rangerChoix(p({ guard: "x" })).autres, [], "une garde n'offre jamais « toujours »");
});

test("les lignes changées : bouts communs écartés, fichier neuf et texte vidé sans ligne inventée", () => {
  assert.deepEqual(lignesDiff("a\nb\nc", "a\nB\nc", 0), [{ sign: "-", text: "b" }, { sign: "+", text: "B" }]);
  assert.deepEqual(lignesDiff("a\nb\nc", "a\nB\nc", 2).map((l) => l.sign + l.text), [" a", "-b", "+B", " c"]);
  assert.deepEqual(lignesDiff(null, "x", 0), [{ sign: "+", text: "x" }]);
  assert.deepEqual(lignesDiff("x", "", 2), [{ sign: "-", text: "x" }]);
});

test("un outil branché : son nom et son service, jamais l'adresse technique", () => {
  assert.deepEqual(outilMcp("mcp__suivi__creer_tache"), { service: "suivi", outil: "creer_tache" });
  assert.equal(outilMcp("npm test"), null);
  assert.equal(titreDemande(p({ kind: "other", title: "mcp__suivi__creer_tache", detail: undefined })), "Utiliser creer_tache");
  assert.equal(porteeToujours(toujours("Yes, and don't ask again for mcp__suivi__creer_tache commands"), "other"), "creer_tache dans ce projet");
});

test("une carte à la fois : ce qui attend derrière est annoncé, sur un accord comme sur un plan", () => {
  assert.equal(annonceSuivantes(0), null);
  assert.equal(annonceSuivantes(1), "puis 1 autre");
  assert.equal(annonceSuivantes(2), "puis 2 autres");
  const carte = readFileSync(new URL("../src/components/Demande.tsx", import.meta.url), "utf8");
  for (const nom of ["PlanCarte", "AccordCarte"]) assert.match(carte, new RegExp(`<${nom} [^\\n]*suivantes=\\{suivantes\\}`), `${nom} reçoit le nombre de demandes derrière elle`);
});
