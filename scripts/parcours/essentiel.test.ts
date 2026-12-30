// Les gestes de tous les jours, à l'écran, contre le vrai service et le faux agent.   npm run parcours
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { attendre, demarrerHud, JETON, jouer, ORDINATEUR, TELEPHONE, type Hud, type Page } from "./banc.ts";

let hud: Hud;
before(async () => void (hud = await demarrerHud()));
after(() => hud?.fermer());

const envoyer = async (p: Page, texte: string) => {
  // Au téléphone, la première demande part de l'accueil ; dans un fil, de la saisie.
  await p.ecrire(/^(Message à l'agent|Démarrer une session)/, texte);
  await p.cliquer(/^(Envoyer|Démarrer)$/);
};

for (const [ou, taille] of [["ordinateur", ORDINATEUR], ["téléphone", TELEPHONE]] as const) {
  test(`${ou} : se connecter avec le jeton`, () =>
    jouer(
      hud,
      `connexion ${ou}`,
      taille,
      async (p) => {
        await p.ecrire("Jeton d'accès", JETON);
        await p.touche("Enter");
        await attendre("la saisie d'un message", () => p.lire<boolean>(`Boolean(document.querySelector('[aria-label="Message à l\\'agent"]')?.offsetParent)`));
      },
      false,
    ));

  test(`${ou} : écrire à un agent, lire sa réponse, la retrouver après un rechargement`, () =>
    jouer(hud, `message ${ou}`, taille, async (p) => {
      await envoyer(p, `répète : le pélican du ${ou}`);
      await p.voir(`reçu : répète : le pélican du ${ou}`);
      await p.aller(await p.lire<string>("location.href"));
      // La liste ne montre plus le début des messages : c'est la conversation rouverte qui doit porter la réponse.
      await p.cliquer(/^Equipe/, "[data-sid] button");
      await p.voir(`reçu : répète : le pélican du ${ou}`);
    }));

  test(`${ou} : autoriser une commande`, () =>
    jouer(hud, `permission ${ou}`, taille, async (p) => {
      await envoyer(p, "une permission");
      await p.voir("echo bonjour");
      await p.cliquer(/^Autoriser( |$)/);
      await p.voir("commande exécutée");
      assert.ok(!(await p.texte()).includes("commande refusée"));
    }));

  test(`${ou} : interrompre un tour qui dure`, () =>
    jouer(hud, `interrompre ${ou}`, taille, async (p) => {
      await envoyer(p, "sois lent");
      await p.voir("j'attends…");
      await p.cliquer("Interrompre");
      await attendre("la fin du tour", () => p.lire<boolean>(`![...document.querySelectorAll('[aria-label="Interrompre"]')].some((e) => e.offsetParent)`));
    }));
}
