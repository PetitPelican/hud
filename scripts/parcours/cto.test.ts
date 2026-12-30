// Le CTO de départ : « Avant de commencer », l'arrivée dans sa conversation, une demande posée sans partir, l'accord,
// et l'agent qu'il propose, créé puis rouvert.
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { attendre, demarrerHud, ETROIT, jouer, ORDINATEUR, TELEPHONE, type Hud, type Page } from "./banc.ts";

const present = (p: Page, s: string) => p.lire<boolean>(`Boolean([...document.querySelectorAll(${JSON.stringify(s)})].find((e) => e.getClientRects().length))`);
const saisie = (p: Page) => p.lire<string>(`document.querySelector("textarea[aria-label=\\"Message à l'agent\\"]")?.value ?? ""`);
/** Ce que le poste répond sur Python, Git et le paquet : seule cette lecture est remplacée. */
const poste = async (p: Page, hud: Hud, python: "ok" | "absent", git: "ok" | "absent", harnais: "absent" | "installe" = "absent") => {
  const reponse = { python: { etat: python, version: python === "ok" ? "3.13" : null }, git, harnais: { etat: harnais, version: harnais === "installe" ? "1.4.2" : null, raison: null, detail: null } };
  await p.cdp("Page.addScriptToEvaluateOnNewDocument", { source: `(() => { const f = window.fetch.bind(window); window.fetch = (u, o) => (String(u).endsWith("/api/prerequis") ? Promise.resolve(new Response(JSON.stringify(${JSON.stringify(reponse)}), { headers: { "content-type": "application/json" } })) : f(u, o)); })()` });
  await p.aller(hud.base + "/");
};
const droite = (p: Page, besoin: string) => p.lire<string>(`document.querySelector('[data-besoin=${besoin}] .d')?.innerText.trim() ?? ""`);
const combien = (p: Page, s: string) => p.lire<number>(`document.querySelectorAll(${JSON.stringify(s)}).length`);
/** Le paquet et les commandes de Claude sont faux ; Python et Git sont ceux de la machine. En panne au départ. */
const fauxPaquet = () => {
  const faux = mkdtempSync(join(tmpdir(), "hud-parcours-pose-"));
  const chemin = (n: string) => join(faux, n);
  for (const d of ["maison/.claude", "marche/py", "marche/.claude-plugin"]) mkdirSync(chemin(d), { recursive: true });
  writeFileSync(chemin("marche/.claude-plugin/plugin.json"), JSON.stringify({ name: "harnais", version: "1.4.2" }));
  writeFileSync(chemin("marche/py/main.py"), 'print(\'{"format": 1, "ok": true, "echecs": []}\')\n');
  writeFileSync(chemin("panne"), "add");
  return {
    env: { HUD_HARNAIS_ROOT: "", HOME: chemin("maison"), USERPROFILE: chemin("maison"), FAKE_POSE: chemin("journal"), FAKE_PANNE: chemin("panne"), FAKE_MARCHE: chemin("marche"), FAKE_PAQUET_CHARGE: "1.4.2" },
    reparer: () => rmSync(chemin("panne")),
    retirer: () => rmSync(faux, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 }),
  };
};
const avec = async (fait: (hud: Hud) => Promise<void>) => {
  const hud = await demarrerHud();
  try {
    await fait(hud);
  } finally {
    await hud.fermer();
  }
};

for (const [ou, taille] of [["ordinateur", ORDINATEUR], ["étroit", ETROIT], ["téléphone", TELEPHONE]] as const)
  test(`${ou} : avant de commencer, puis le CTO, son accord, et l'agent qu'il propose`, () =>
    avec((hud) =>
      jouer(hud, `cto ${ou}`, taille, async (p) => {
        await poste(p, hud, "absent", "ok");
        await p.voir("Avant de commencer", 30_000);
        await p.voir(taille.largeur < 768 ? "Le CTO l'installe avec toi." : "Le CTO, un agent déjà là, l'installe avec toi.");
        assert.equal(await p.lire(`document.querySelector('[data-besoin=Python] a')?.href`), "https://www.python.org/downloads/");
        assert.equal(await p.lire(`document.querySelector('[data-besoin=Git] .d').innerText.trim()`), "Installé");
        assert.equal(await droite(p, "Harnais"), "Après Python et Git");
        if (!taille.tactile) assert.ok(await p.lire(`(() => { const e = document.querySelector('.av'); return e.scrollHeight <= e.clientHeight; })()`), "l'écran défile");
        assert.ok(!existsSync(join(hud.projets, "CTO")), "le CTO est né avant qu'on continue");

        await p.cliquer("Continuer");
        await p.voir("Voici le CTO, ton premier agent.", 30_000);
        await p.voir("Il manque Python. D'ici là, lis chaque demande avant d'accepter.");
        assert.ok(await p.lire(`document.querySelector("[data-installer=manque] button").disabled`), "le bouton s'offre sans Python");
        assert.equal(await saisie(p), "Vérifie que mon ordinateur est prêt et installe ce qui manque.");
        assert.equal(await p.lire(`document.querySelector("[data-mode-fixe]")?.innerText`), "Manual");
        // Le premier toucher de la saisie met le curseur au bout de la demande posée ; le suivant, où l'on touche.
        await p.lire(`document.activeElement?.blur()`);
        const curseur = () => p.lire<number>(`document.querySelector("textarea[aria-label=\\"Message à l'agent\\"]").selectionStart`);
        const longueur = (await saisie(p)).length;
        await p.cliquer("Message à l'agent", "textarea");
        assert.equal(await curseur(), longueur, "le curseur tombe au milieu de la demande");
        await p.cliquer("Message à l'agent", "textarea");
        assert.ok((await curseur()) < longueur, "le curseur ne va plus où l'on touche");
        await p.cliquer(/^3 ?Propose-moi/, "[data-demande]");
        await attendre("la troisième demande dans la saisie", async () => (await saisie(p)) === "Propose-moi mon premier agent.");
        await attendre("le curseur au bout de la demande", () => p.lire<boolean>(`(() => { const t = document.activeElement; return t.tagName === "TEXTAREA" && t.selectionStart === t.value.length && t.selectionEnd === t.value.length; })()`));
        assert.ok(await present(p, "[data-accueil-cto]"), "la demande est partie toute seule");

        // L'accord : une demande d'autorisation, sans « Toujours autoriser ».
        await p.lire(`(() => { const t = document.querySelector("textarea[aria-label=\\"Message à l'agent\\"]"); t.focus(); t.select(); })()`);
        await p.cdp("Input.insertText", { text: "une permission" });
        await p.cliquer("Envoyer");
        await p.voir("echo bonjour", 30_000);
        assert.ok(!(await present(p, "[data-accueil-cto]")), "l'accueil reste après le premier message");
        assert.equal(await combien(p, "[data-installer]"), 0, "la carte se montre pendant un accord");
        assert.ok(!/toujours autoriser/i.test(await p.texte()), "« Toujours autoriser » est offert");
        await p.cliquer(/^Autoriser( |$)/);
        await p.voir("commande exécutée", 30_000);

        await p.ecrire("Message à l'agent", "je suis fleuriste");
        await p.cliquer("Envoyer");
        await p.voir("Vérifier et créer", 30_000);
        assert.ok(!(await p.texte()).includes('"forme"'), "le bloc se lit brut");
        // À la fin du tour, la carte du harnais : une seule, sous tout le reste.
        await attendre("la carte du harnais au bout du fil", () => p.lire<boolean>(`(() => { const c = document.querySelectorAll("[data-fil] [data-installer=manque]"); return c.length === 1 && c[0] === c[0].parentElement.lastElementChild; })()`), 30_000);
        await p.cliquer("Vérifier et créer");
        await p.cliquer("Créer l'agent et ouvrir");
        await attendre("l'agent créé et ouvert", async () => existsSync(join(hud.projets, "Factures")) && !(await present(p, ".ad-cre")), 30_000);
        await attendre("son premier message, pas envoyé", async () => (await saisie(p)).startsWith("Voici mes factures."));
        if (taille.largeur < 900) await p.cliquer(/^Afficher (les sessions|ou masquer les sessions)/);
        await p.cliquer(/^CTO/, "[data-sid] button");
        await p.cliquer("Ouvrir Factures");
        await attendre("l'agent rouvert", async () => (await saisie(p)).startsWith("Voici mes factures."));
      }, true, false),
    ));

test("tout est déjà là : la première demande est cochée, la deuxième attend dans la saisie ; un bloc illisible laisse son texte", () =>
  avec((hud) =>
    jouer(hud, "cto prêt", ORDINATEUR, async (p) => {
      await poste(p, hud, "ok", "ok", "installe");
      await attendre("le harnais déjà là", async () => (await droite(p, "Harnais")) === "Installé");
      await p.cliquer("Continuer");
      await p.voir("Tout est déjà installé.", 30_000);
      assert.equal(await combien(p, "[data-installer]"), 0, "un bouton alors que tout est là");
      assert.equal(await saisie(p), "Voici ce que je voudrais faire : ");
      assert.ok(!(await p.texte()).includes("Il manque"));
      await p.ecrire("Message à l'agent", "fleuriste, brouillé");
      await p.cliquer("Envoyer");
      await p.voir("Je te propose celui-ci.", 30_000);
      await p.disparu("Écrit…", 30_000);
      assert.ok(!(await present(p, "[data-proposition]")));
      assert.ok(!(await p.texte()).includes("pas du JSON"), "le bloc illisible se lit brut");
    }, true, false),
  ));

for (const [ou, taille] of [["ordinateur", ORDINATEUR], ["téléphone", TELEPHONE]] as const)
  test(`${ou} : le harnais s'installe d'un clic, dès l'accueil ou chez le CTO ; raté, « Réessayer » ; « prêt » seulement une fois chargé`, async () => {
    const faux = fauxPaquet();
    const hud = await demarrerHud({ env: faux.env });
    try {
      await jouer(hud, `harnais du CTO ${ou}`, taille, async (p) => {
        await attendre("le bouton de l'accueil", async () => (await droite(p, "Harnais")) === "Installer", 30_000);
        await p.cliquer("Installer");
        await p.voir("Le téléchargement a échoué. Tu peux continuer sans.", 30_000);
        assert.equal(await droite(p, "Harnais"), "Réessayer");
        await p.cliquer("Continuer");
        await p.voir("Installe le harnais, puis dis-lui ce que tu veux faire", 30_000);
        assert.ok(!(await present(p, "[data-harnais]")), "la pose est partie sans clic");
        await p.cliquer("Installer le harnais");
        await p.voir("Le harnais n'a pas pu être mis en place", 30_000);
        await p.voir("Cause : le paquet harnais n'a pas pu être téléchargé.");
        assert.ok(!(await p.texte()).includes("réseau coupé"), "le détail technique se lit sur la carte");
        assert.ok(await present(p, "[data-harnais=echec] [data-copier-detail]"));
        faux.reparer();
        await p.cliquer("Réessayer");
        await p.voir("Presque prêt", 30_000);
        assert.ok(!(await p.texte()).includes("Ton ordinateur est prêt"), "dit prêt avant la preuve");
        assert.equal(await combien(p, "[data-installer]"), 0, "le bouton reste après la pose");
        await p.ecrire("Message à l'agent", " un site");
        await p.cliquer("Envoyer");
        await p.voir("Ton ordinateur est prêt", 30_000);
        assert.equal(await p.lire(`document.querySelectorAll("[data-harnais]").length`), 1, "une seule carte");
        await p.aller(hud.base + "/");
        await p.cliquer(/^CTO/, "[data-sid] button");
        await p.voir("un geste risqué est arrêté avant d'être fait", 30_000);
      }, true, false);
    } finally {
      await hud.fermer();
      faux.retirer();
    }
  });

for (const [ou, taille] of [["ordinateur", ORDINATEUR], ["téléphone", TELEPHONE]] as const)
  test(`${ou} : sans harnais, l'Entretien offre de l'installer, dit la cause d'un échec, puis retrouve son cadran`, async () => {
    const faux = fauxPaquet();
    const hud = await demarrerHud({ env: faux.env });
    const page = async (p: Page, nom: string) => {
      // Au téléphone, la tuile dit son compte avant son nom, et l'onglet ramène au sommaire.
      if (taille.tactile) await p.cliquer("Atelier");
      await p.cliquer(new RegExp(`^(\\d+ |! )?${nom}`), "[data-aide^=atelier-]");
    };
    try {
      await jouer(hud, `harnais entretien ${ou}`, taille, async (p) => {
        await p.cliquer("Atelier");
        await attendre("la pastille d'Entretien", async () => /^(1\s+Entretien|Entretien\s+1$)/.test(await p.lire<string>(`[...document.querySelectorAll("[data-aide=atelier-entretien]")].find((e) => e.getClientRects().length)?.innerText.trim() ?? ""`)), 30_000);
        await page(p, "Entretien");
        await p.voir("HUD vérifiera tes agents ici une fois le harnais installé.", 30_000);
        assert.equal(await combien(p, ".atv-cad"), 0, "le cadran reste");
        await p.cliquer("Installer le harnais");
        await p.voir("Cause : le paquet harnais n'a pas pu être téléchargé.", 30_000);
        assert.ok(await present(p, "[data-installer=echec] [data-copier-detail]"));
        faux.reparer();
        await p.cliquer("Réessayer");
        await p.voir("Le harnais est installé", 30_000);
        await p.cliquer("Voir mes agents");
        await attendre("la page des agents", async () => !(await present(p, "[data-installer]")));
        await page(p, "Entretien");
        await attendre("le cadran revenu", () => present(p, ".atv-cad"), 30_000);
      });
    } finally {
      await hud.fermer();
      faux.retirer();
    }
  });

for (const [ou, taille] of [["ordinateur", ORDINATEUR], ["téléphone", TELEPHONE]] as const)
  test(`${ou} : la page d'accueil se revoit depuis les Réglages, avec l'état du moment, et ne crée rien`, () =>
    avec((hud) =>
      jouer(hud, `revoir l'accueil ${ou}`, taille, async (p) => {
        await poste(p, hud, "absent", "ok");
        const ouvrir = async () => {
          await p.cliquer(/^Revoir la page d'accueil/);
          await p.voir("Avant de commencer");
        };
        await p.voir("Aucune session pour l'instant", 30_000); // le raccourci n'est écouté qu'une fois l'écran monté
        await p.lire(`window.dispatchEvent(new KeyboardEvent("keydown", { key: ",", ctrlKey: true, bubbles: true }))`);
        await p.cliquer(/^Système/, "button");
        await ouvrir();
        await attendre("l'état du compte", async () => (await droite(p, "Compte")) === "Connecté", 30_000);
        assert.equal(await droite(p, "Python"), "python.org");
        assert.ok(!(await p.texte()).includes("l'installe avec toi"), "promet un CTO qui n'existe pas");
        await p.cliquer("Fermer", ".av-pied button");
        await p.voir("Revoir la page d'accueil");
        await ouvrir();
        await p.cliquer("Fermer", "[data-passer]");
        await ouvrir();
        await p.lire(`window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }))`);
        await p.voir("Revoir la page d'accueil");
        assert.ok(!(await present(p, "[data-premier]")));
        assert.ok(!existsSync(join(hud.projets, "CTO")), "la revue a créé le CTO");
      }),
    ));

test("« Avant de commencer » ne se montre qu'une fois, et passer la connexion n'empêche pas le CTO d'arriver ensuite", () =>
  avec(async (hud) => {
    const neuf = await demarrerHud({ env: { FAKE_AUTH_FILE: join(hud.projets, "..", "pas-connecte"), FAKE_LOGIN_AUTO: "1" } });
    try {
      await jouer(neuf, "cto après passer", ORDINATEUR, async (p) => {
        await p.cliquer("Passer");
        await p.voir("Bienvenue dans HUD.", 30_000);
        await p.aller(neuf.base + "/");
        await p.voir("Bienvenue dans HUD.", 30_000);
        await p.cliquer("Passer");
        await attendre("la page partie", async () => !(await present(p, "[data-premier]")));
        assert.ok(!existsSync(join(neuf.projets, "CTO")));
        // Aucun service prêt : l'accueil reste celui de la connexion, sans saisie.
        await p.cliquer("Se connecter à Claude", "button");
        await p.voir("Voici le CTO, ton premier agent.", 30_000);
      }, true, false);
    } finally {
      await neuf.fermer();
    }
  }));
