// Les écrans sont relevés dans un vrai Claude Code 2.1.358 (24/12/2026).
import assert from "node:assert/strict";
import { test } from "node:test";
import { answerDialog, choiceOpen, permissionDialog, sansNom } from "../src/demandeTerminal.ts";

const filet = "─".repeat(120), tirets = "╌".repeat(120);
const commande = (cursor = 0) => `⏺ Creating empty file essai.txt
  ⎿  $ touch essai.txt

${filet}
 Bash command
 Create empty file essai.txt
${tirets}
 touch essai.txt
${tirets}
 Do you want to proceed?
 ${["Yes", "Yes, and always allow access to /tmp/essai from this\n      project", "Yes, and switch to auto mode · auto mode handles these prompts for you", "No"].map((l, i) => `${i === cursor ? "❯" : " "} ${i + 1}. ${l}`).join("\n ")}

 tab to amend · ctrl+x r to report unwanted prompt · esc to cancel
`;

test("la demande d'une commande se lit avec ce qu'elle ferait et ses choix", () => {
  const d = permissionDialog(commande())!;
  assert.equal(d.title, "Bash command");
  assert.match(d.detail, /Create empty file essai\.txt/);
  assert.match(d.detail, /^touch essai\.txt$/m);
  assert.deepEqual(d.options.map((o) => [o.optionId, o.kind]), [["0", "allow_once"], ["1", "allow_always"], ["2", "allow_always"], ["3", "reject_once"]]);
  assert.equal(d.options[0]!.name, "Autoriser");
  assert.match(d.options[1]!.name, /from this project/);
  assert.equal(d.options[3]!.name, "Refuser");
  assert.equal(permissionDialog(commande(2))!.key, d.key, "la place du curseur ne fait pas une autre demande");
});

test("une demande recopiée dans une réponse, ou dont le haut est hors de l'écran, ne donne aucun bouton", () => {
  assert.equal(permissionDialog(`${commande()}\n⏺ Voilà ce qu'il demandait.\n❯ \n  ⏸ manual mode on`), null);
  assert.equal(permissionDialog(commande().split(filet)[1]!.split("\n").slice(3).join("\n")), null);
  assert.equal(permissionDialog("❯ Try \"how does <filepath> work?\""), null);
});

function volet(screens: (cursor: number) => string) {
  let cursor = 0;
  const keys: string[] = [];
  return {
    keys,
    screen: async () => screens(cursor),
    type: async () => {},
    key: async (k: string) => {
      keys.push(k);
      if (k === "Down") cursor++;
      if (k === "Up") cursor--;
    },
    wait: async () => {},
  };
}

test("répondre amène le curseur sur le choix avant de valider", async () => {
  const v = volet(commande);
  await answerDialog(v, permissionDialog(commande())!.key, "3");
  assert.deepEqual(v.keys, ["Down", "Down", "Down", "Enter"]);
});

test("une demande qui a changé, ou un curseur qui ne suit pas, ne valide rien", async () => {
  const autre = volet(() => commande().replaceAll("touch essai.txt", "rm -r dossier"));
  await assert.rejects(answerDialog(autre, permissionDialog(commande())!.key, "0"), /a changé/);
  assert.deepEqual(autre.keys, []);
  const fige = volet(() => commande(0));
  await assert.rejects(answerDialog(fige, permissionDialog(commande())!.key, "3"), /a changé/);
  assert.ok(!fige.keys.includes("Enter"));
});

const plan = (cursor = 0, lignes = ["Plan", "1. Run touch b.txt."]) => `⏺ Updated plan
  ⎿  /plan to preview
${"▔".repeat(120)}
   Ready to code?

   Here is Claude's plan:
  ${tirets}
   ${lignes.join("\n   ")}
  ${tirets}

  ${"─".repeat(116)}
   Would you like to proceed?

   ${["Yes, and use auto mode", "Yes, manually approve edits", "Tell Claude what to change"].map((l, i) => `${i === cursor ? "❯" : " "} ${i + 1}. ${l}`).join("\n     ")}
        shift+tab to approve with this feedback

   ctrl+g to edit in Vim · ~/.claude/plans/essai.md · esc to cancel
`;

test("la validation d'un plan se lit avec le plan en entier, et deux façons de valider", () => {
  const d = permissionDialog(plan())!;
  assert.equal(d.title, "Valider le plan ?");
  assert.equal(d.detail, "Plan\n1. Run touch b.txt.");
  assert.deepEqual(d.options.map((o) => [o.optionId, o.name, o.kind]), [
    ["0", "Valider et passer en mode auto", "allow_always"],
    ["1", "Valider, et demander avant de modifier", "allow_once"],
    ["esc", "Continuer le plan", "reject_once"],
  ]);
  assert.equal(permissionDialog(plan().split("\n").slice(5).join("\n")), null, "le début du plan hors de l'écran : pas de bouton");
});

test("valider un plan descend sur le choix ; le refuser ferme la fenêtre sans rien valider", async () => {
  const oui = volet(plan);
  await answerDialog(oui, permissionDialog(plan())!.key, "1");
  assert.deepEqual(oui.keys, ["Down", "Enter"]);
  const non = volet(plan);
  await answerDialog(non, permissionDialog(plan())!.key, "esc");
  assert.deepEqual(non.keys, ["Escape"]);
});

// Un plan long est coupé à l'écran (« ↓ », pas de filet de fin) : son texte vient du fichier que le pied nomme.
const long = () => plan(0, ["Plan", "1. Première étape.      ↓"]).replace(new RegExp(`  ${tirets}\n\n  ─`), "\n  ─").replace("~/.claude/plans/essai.md", "…an-long-kay.md");

test("un plan coupé à l'écran se montre en entier, ou ne se valide pas d'ici", () => {
  assert.equal(permissionDialog(long()), null);
  const d = permissionDialog(long(), (fin) => (fin === "an-long-kay.md" ? "# Plan\n1. Première étape.\n70. Dernière étape.\n" : null))!;
  assert.match(d.detail, /70\. Dernière étape\.$/);
  assert.equal(d.options.length, 3);
});

test("une fenêtre de choix ouverte se reconnaît, même illisible : rien ne s'y colle", () => {
  assert.equal(choiceOpen(long()), true);
  assert.equal(choiceOpen(`${commande()}\n⏺ Voilà.\n❯ \n  ⏸ manual mode on`), false);
});

// Une conversation qui porte un nom le montre sur un filet, tout en bas, sous la fenêtre.
const nomme = (screen: string) => `${screen}${"─".repeat(99)} create-empty-c-txt ─\n`;

test("le nom de la conversation sous la fenêtre ne cache pas la demande", () => {
  assert.equal(permissionDialog(nomme(commande()))?.key, permissionDialog(commande())!.key);
  assert.equal(choiceOpen(nomme(commande())), true);
  assert.equal(sansNom(nomme(commande())).split("\n").at(-1), commande().trimEnd().split("\n").at(-1));
});
