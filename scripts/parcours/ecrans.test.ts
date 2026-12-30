// Chaque écran s'ouvre par un vrai clic, sans erreur de script ni rien qui dépasse, aux tailles livrées, clair et sombre.
import { after, before, test } from "node:test";
import { demarrerHud, ETROIT, jouer, ORDINATEUR, TELEPHONE, type Hud } from "./banc.ts";

let hud: Hud;
before(async () => void (hud = await demarrerHud()));
after(() => hud?.fermer());

const REGLAGES = ["Comptes", "Apparence", "Raccourcis", "Système", "Accès distant", "Liste"];

for (const [ou, taille] of [["ordinateur", ORDINATEUR], ["fenêtre étroite", ETROIT], ["téléphone", TELEPHONE]] as const)
  for (const theme of ["dark", "light"] as const)
    test(`${ou}, ${theme === "dark" ? "sombre" : "clair"} : tous les écrans s'ouvrent et tiennent`, () =>
      jouer(hud, `écrans ${ou} ${theme}`, taille, async (p) => {
        await p.theme(theme);
        const tient = async (ecran: string) => {
          const d = await p.debords();
          if (d.length) throw new Error(`${ecran} déborde : ${d.join(" · ")}`);
        };
        for (const onglet of ["Pages", "Atelier", "Code"]) {
          await p.cliquer(new RegExp(`^${onglet}`), "[role=tab]");
          await tient(onglet);
        }
        await p.cliquer(/^(Réglages$|Paramètres de HUD)/);
        for (const r of REGLAGES) {
          await p.cliquer(new RegExp(`^${r}`), "nav[aria-label='Catégories de réglages'] button");
          await tient(`Réglages, ${r}`);
          if (taille.tactile) await p.cliquer("Retour aux réglages");
        }
        await p.cliquer("Fermer");
      }));
