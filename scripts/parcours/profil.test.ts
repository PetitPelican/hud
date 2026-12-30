// « Changer de profil » : la fiche posée dans le dossier et réglée à part dans l'Atelier, puis « Annuler » qui rend
// tout à l'identique. Le paquet est le faux des essais du service.
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { attendre, demarrerHud, JETON, jouer, ORDINATEUR, session, TELEPHONE, type Hud, type Page } from "./banc.ts";

let hud: Hud;
let cwd: string;
let fiches: string;
before(async () => {
  fiches = join(mkdtempSync(join(tmpdir(), "hud-fiches-")), "claude-profils");
  mkdirSync(fiches);
  for (const [id, titre, classe] of [["dev", "Développeur d'essai", "exécutants"], ["qa", "Qualité d'essai", "conseillers"]])
    writeFileSync(join(fiches, id + ".md"), `---\nprofil: ${id}\ntitre: ${titre}\nclasse: ${classe}\n---\n\nFiche.\n`);
  hud = await demarrerHud({
    env: { HUD_HARNAIS_ROOT: join(import.meta.dirname, "..", "..", "apps", "daemon", "test", "fixtures", "faux-paquet-profil"), HUD_PROFILS_DIR: fiches, FAKE_CONFIG: "1" },
  });
  cwd = join(hud.projets, "Agent-profil");
  mkdirSync(join(cwd, ".claude"), { recursive: true });
  writeFileSync(join(cwd, "CLAUDE.md"), "# Agent d'essai\n");
  writeFileSync(join(cwd, ".faux-profil.json"), "{}");
});
after(async () => {
  await hud?.fermer();
  if (fiches) rmSync(join(fiches, ".."), { recursive: true, force: true, maxRetries: 20, retryDelay: 250 });
});

const service = async <T>(chemin: string, corps?: unknown, methode = "GET"): Promise<T> => {
  const r = await fetch(hud.base + chemin, { method: methode, headers: { authorization: "Bearer " + JETON, ...(corps ? { "content-type": "application/json" } : {}) }, ...(corps ? { body: JSON.stringify(corps) } : {}) });
  assert.equal(r.status, 200, chemin);
  return (await r.json()) as T;
};
const aPart = async () => {
  const { reglages } = await service<{ reglages: { agents: Record<string, object> } }>("/api/reglages/moteurs");
  return Object.entries(reglages.agents).find(([cle]) => cle.toLowerCase().endsWith("/agent-profil"))?.[1];
};
/** Les fichiers de l'agent, hors des traces du faux paquet. */
const fichiers = (d: string, sous = ""): Record<string, string> =>
  Object.fromEntries(
    readdirSync(join(d, sous))
      .filter((n) => !n.startsWith(".faux-profil"))
      .flatMap((n) => {
        const rel = sous ? `${sous}/${n}` : n;
        return statSync(join(d, rel)).isDirectory() ? Object.entries(fichiers(d, rel)) : [[rel, readFileSync(join(d, rel), "utf8")]];
      }),
  );

/** Au téléphone, pas de sommaire : les pages sont les tuiles de l'accueil. */
const ouvrirFiche = async (p: Page, tuile = false) => {
  await p.cliquer("Atelier");
  await p.voir("au travail.");
  if (tuile) await p.cliquer(/Agents/, ".atv-tuiles button");
  else await p.cliquer(/^Agents/);
  await p.cliquer(/^Agent-profil/, "main button");
  await p.voir("Comment il travaille");
};
const choisirQualite = async (p: Page) => {
  await p.cliquer("Changer de profil");
  await p.cliquer("Fiche de Agent-profil");
  await p.cliquer(/^Qualité d'essai/, "[role=option]");
  await p.voir("Confirmer le changement");
};

test("ordinateur : changer le profil écrit la fiche et le réglage à part, « Annuler » rend tout à l'identique", () =>
  jouer(hud, "profil ordinateur", ORDINATEUR, async (p) => {
    await p.aller(await session(hud, cwd));
    await service("/api/reglages/moteurs", { agents: { [cwd]: { plafond: 100_000 } } }, "PUT");
    const avant = { fichiers: fichiers(cwd), reglage: await aPart() };
    await ouvrirFiche(p);
    await choisirQualite(p);
    await p.voir("Tu avais réglé à part : Plafond de contexte");
    await p.cliquer("Confirmer le changement");
    await p.voir("Fait.");
    // L'agent relancé a vraiment pris le modèle et l'effort de la fiche : aucun manque annoncé.
    assert.equal(await p.lire<boolean>(`document.body.innerText.includes("Il n'a pas pris")`), false);
    const posee = join(cwd, ".claude", "rules", "profil.md");
    assert.match(readFileSync(posee, "utf8"), /profil: qa/);
    assert.deepEqual(await aPart(), { modeles: { claude: "grand" }, effort: "haut", plafond: 400_000 });
    // La fiche se relit : son rôle reconnu et ses cases disent ce qui vient d'être écrit.
    await attendre("le plafond de la fiche à l'écran", () => p.lire<boolean>(`document.querySelector('[data-reglage="Plafond de contexte"]').innerText.includes('Réglé à part')`));
    assert.deepEqual(await p.debords(), []);
    await p.cliquer("Annuler le changement");
    await p.cliquer("Confirmer le retour");
    await attendre("la fiche retirée", () => !existsSync(posee));
    await p.voir("Fait.");
    assert.deepEqual({ fichiers: fichiers(cwd), reglage: await aPart() }, avant);
  }));

test("téléphone : le choix d'une fiche s'ouvre et montre ce qui changerait, sans rien écrire", () =>
  jouer(hud, "profil téléphone", TELEPHONE, async (p) => {
    const avant = fichiers(cwd);
    await ouvrirFiche(p, true);
    await choisirQualite(p);
    await p.voir("Sa mémoire, son travail en cours et son code ne sont pas touchés.");
    assert.deepEqual(fichiers(cwd), avant);
  }));

test("téléphone : pendant qu'il travaille, « Confirmer » attend la fin de son tour et le dit", () =>
  jouer(hud, "profil au travail", TELEPHONE, async (p) => {
    const id = new URL(await session(hud, cwd)).searchParams.get("session")!;
    await ouvrirFiche(p, true);
    await choisirQualite(p);
    const eteint = () => p.lire<boolean>(`[...document.querySelectorAll('button')].find((b) => b.textContent === 'Confirmer le changement').disabled`);
    await attendre("« Confirmer » allumé au repos", async () => !(await eteint()));
    await service(`/api/sessions/${id}/prompt`, { text: "lent" }, "POST");
    await p.voir("Il travaille : attends la fin de son tour.");
    assert.equal(await eteint(), true);
    // capture au-travail
    // Le tour s'interrompt par la connexion en direct de la page, déjà reconnue.
    await p.lire(`(() => { const ws = new WebSocket(location.origin.replace("http", "ws") + "/ws"); ws.onopen = () => ws.send(JSON.stringify({ type: "cancel", sessionId: "${id}" })); })()`);
    await p.disparu("Il travaille : attends la fin de son tour.");
    assert.equal(await eteint(), false);
  }));

test("des outils partagés trop anciens gardent la ligne Profil et le disent", () =>
  jouer(hud, "profil ancien", TELEPHONE, async (p) => {
    writeFileSync(join(cwd, ".faux-profil.json"), JSON.stringify({ absent: true }));
    await ouvrirFiche(p, true);
    await p.voir("Indisponible : outils partagés trop anciens");
    // capture ancien
    assert.ok((await p.lire<number>(`document.querySelector('[data-reglage="Rôle"] .atv-sel, .atv-li .atv-sel').getBoundingClientRect().height`)) >= 44);
  }));
