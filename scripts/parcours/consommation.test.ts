// Ce que les agents dépensent, ici et sur un autre poste, dans une seule liste.   npm run parcours
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { attendre, demarrerHud, JETON, jouer, ORDINATEUR, session, TELEPHONE, type Hud, type Page } from "./banc.ts";

const entetes = { authorization: "Bearer " + JETON, "content-type": "application/json" };
const appel = (id: string, neufs: number, relus: number) => JSON.stringify({ type: "assistant", timestamp: new Date().toISOString(), requestId: id, message: { id, usage: { input_tokens: neufs, cache_read_input_tokens: relus }, content: [] } }) + "\n";

/** Une conversation tenue hors de HUD, notée dans les journaux de ce poste. */
function depense(hud: Hud, conversation: string, lui: number, sous: number): void {
  const d = join(hud.maison, ".claude", "projects", "p");
  mkdirSync(join(d, conversation, "subagents"), { recursive: true });
  writeFileSync(join(d, `${conversation}.jsonl`), appel(conversation, lui, 3_000_000));
  if (sous) writeFileSync(join(d, conversation, "subagents", "a.jsonl"), appel(`${conversation}-s`, sous, 0));
}
const page = (p: Page) => p.lire<string>(`document.querySelector("[data-page-conso]")?.innerText ?? ""`);

test("la page Consommation : un poste, puis tous ; un poste qui s'éteint garde ses chiffres et le dit", async () => {
  const [ici, labas] = await Promise.all([demarrerHud(), demarrerHud()]);
  let arrete = false;
  try {
    await Promise.all([session(ici, join(ici.projets, "Projet-essai")), session(labas, join(labas.projets, "Projet-essai"))]);
    depense(ici, "un", 600_000, 400_000);
    depense(labas, "deux", 250_000, 0);
    await fetch(`${ici.base}/api/hosts`, { method: "POST", headers: entetes, body: JSON.stringify({ name: "Portable", url: labas.base, token: JETON }) });
    await jouer(ici, "consommation", ORDINATEUR, async (p) => {
      await p.cliquer("Atelier");
      await p.cliquer(/^Consommation/, "nav [data-aide=atelier-consommation]");
      await attendre("les chiffres d'ici", async () => /1 M\s*jetons neufs/.test(await page(p)));
      assert.match(await page(p), /dont 40 % par ses sous-agents/);
      assert.doesNotMatch(await page(p), /Portable/);
      await p.cliquer(/^Poste affiché/, "[data-ligne-postes] > button");
      await p.cliquer("Tous les postes", "[role=menuitemradio]");
      await attendre("les deux postes", async () => /Portable · Claude/.test(await page(p)) && /1,3 M\s*jetons neufs/.test(await page(p)));
      assert.match(await page(p), /sans sous-agent/);
      await p.cliquer(/Hors de HUD Portable/);
      await attendre("sa nature", async () => /Messages et réponses[^%]*100 %/.test(await p.lire<string>(`document.querySelector(".cn-a .cn-nat")?.innerText ?? ""`)));
      await p.capture("consommation tous");
      await p.cliquer(/Hors de HUD Portable/);
      await p.cliquer("Portable", "[aria-label=Poste] [role=radio]");
      await attendre("le seul Portable", async () => /250 k\s*jetons neufs/.test(await page(p)) && !/dont 40 %/.test(await page(p)));
      await p.capture("consommation filtre");
      await p.cliquer("Tous", "[aria-label=Poste] [role=radio]");
      await attendre("tous de nouveau", async () => /1,3 M\s*jetons neufs/.test(await page(p)));
      await labas.fermer();
      arrete = true;
      await p.cliquer("7 jours", "[role=radio]");
      await attendre("le poste éteint", async () => /Portable ne répond pas/.test(await page(p)), 40_000);
      assert.match(await page(p), /dont 40 %/, "les chiffres d'ici restent");
      await p.cliquer("5 h", "[role=radio]");
      await attendre("ses derniers chiffres", async () => /Ses chiffres datent de \d\d:\d\d/.test(await page(p)), 40_000);
      assert.match(await page(p), /Portable · Claude · relevé à/);
    });
    await jouer(ici, "consommation téléphone", TELEPHONE, async (p) => {
      await p.cliquer("Atelier");
      await p.cliquer(/^(\d+ |! )?Consommation/, "[data-aide=atelier-consommation]");
      await attendre("les chiffres", async () => /relus/.test(await page(p)) && /1 M/.test(await page(p)));
      await p.capture("consommation tel");
    });
  } finally {
    await Promise.all([ici.fermer(), arrete ? undefined : labas.fermer()]);
  }
});
