import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { AccountProfileStore, accountsOf, discoverClaudeConfigDirs, mainClaudeAccount } from "../src/accountProfiles.ts";

const compte = (dir: string, email: string, org: string | null) => {
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, ".claude.json"), JSON.stringify({ oauthAccount: { emailAddress: email, organizationName: org, accountUuid: "u-" + email } }));
};

test("un second compte Claude déjà connecté (~/.claude-pro) est trouvé ; le principal, un lien ou un dossier sans compte, non", () => {
  const home = mkdtempSync(join(tmpdir(), "hud-comptes-"));
  try {
    compte(home, "moi@perso.fr", "Perso"); // ~/.claude.json : le compte principal
    compte(join(home, ".claude-pro"), "moi@boite.fr", "Boîte");
    compte(join(home, ".claude-copie"), "moi@perso.fr", "Perso"); // même compte que le principal
    mkdirSync(join(home, ".claude-competences")); // pas de compte
    symlinkSync(join(home, ".claude-pro"), join(home, ".claude-lien"), "junction"); // une jonction : Windows la crée sans droit particulier
    const found = discoverClaudeConfigDirs(home);
    assert.equal(found.length, 1);
    assert.equal(found[0]!.id, "claude-dir-pro");
    assert.equal(found[0]!.configDir, join(home, ".claude-pro"));
    assert.equal(found[0]!.label, "Boîte · moi@boite.fr");

    const data = join(home, "data");
    const store = new AccountProfileStore(data, () => discoverClaudeConfigDirs(home));
    assert.ok(store.state().profiles.some((p) => p.id === "claude-dir-pro"));
    assert.deepEqual(store.envFor("claude", "claude-dir-pro"), { CLAUDE_CONFIG_DIR: join(home, ".claude-pro") });
    // L'activer : il reste découvert (jamais écrit dans le fichier), mais actif.
    store.activate("claude-dir-pro");
    assert.equal(store.activeProfile("claude").id, "claude-dir-pro");
    // Le retirer le cache sans toucher au dossier ; il ne revient pas.
    store.remove("claude-dir-pro");
    assert.ok(!store.state().profiles.some((p) => p.id === "claude-dir-pro"));
    assert.equal(store.activeProfile("claude").id, "claude-default");
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test("le compte principal porte son vrai nom, sauf si l'humain lui en a donné un ; rien n'est écrit", () => {
  const home = mkdtempSync(join(tmpdir(), "hud-comptes-"));
  try {
    const store = new AccountProfileStore(join(home, "data"), () => [], () => mainClaudeAccount(home));
    const principal = () => store.state().profiles.find((p) => p.id === "claude-default")!;
    assert.equal(principal().label, "Compte principal"); // aucun compte connecté
    compte(home, "moi@perso.fr", "moi@perso.fr's Organization");
    assert.equal(principal().label, "Perso · moi@perso.fr");
    assert.equal(principal().email, "moi@perso.fr");
    compte(home, "moi@boite.fr", "Boîte");
    assert.equal(principal().label, "Boîte · moi@boite.fr");
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test("l'abonnement d'un agent se nomme d'après son compte relevé, sinon d'après le compte actif", () => {
  const home = mkdtempSync(join(tmpdir(), "cockpit-noms-"));
  const pro = join(home, ".claude-pro");
  mkdirSync(pro, { recursive: true });
  const store = new AccountProfileStore(join(home, "donnees"), () => [{ id: "claude-pro", provider: "claude", label: "Équipe · quelqu'un", configDir: pro, agyAccount: null, createdAt: 0, discovered: true }], () => ({ label: "Perso · quelqu'un", email: "quelqu'un" }));
  const compte = accountsOf(store, home);
  const nom = (...a: Parameters<typeof compte>) => compte(...a)?.nom;
  assert.equal(nom("claude", pro), "Équipe");
  assert.equal(nom("claude", ""), "Perso");
  assert.equal(nom("claude", undefined), "Perso");
  assert.equal(nom("claude", join(home, ".claude-inconnu")), undefined);
  rmSync(home, { recursive: true, force: true });
});

test("le nom donné à un compte suit ses agents, vaut aussi pour le principal et pour un compte trouvé, et s'efface", () => {
  const home = mkdtempSync(join(tmpdir(), "hud-noms-"));
  try {
    const pro = join(home, ".claude-pro");
    compte(home, "un@exemple.fr", null);
    compte(pro, "deux@exemple.fr", "Atelier");
    const neuf = () => new AccountProfileStore(home, () => discoverClaudeConfigDirs(home), () => mainClaudeAccount(home));
    const store = neuf();
    const trouve = store.state().profiles.find((p) => p.configDir === pro)!.id;
    const nom = accountsOf(store, home);
    assert.equal(nom("claude", pro)!.nom, "Atelier");
    store.renommer(trouve, "  Bureau ");
    store.renommer("claude-default", "Maison");
    assert.deepEqual([nom("claude", pro)!.nom, nom("claude", "")!.nom], ["Bureau", "Maison"]);
    // Coup sur coup, dans la même milliseconde : le dernier nom est toujours celui qu'on lit.
    for (let i = 0; i < 100; i++) {
      store.renommer(trouve, "B" + i);
      nom("claude", "");
      store.renommer("claude-default", "M" + i);
      assert.equal(nom("claude", "")!.nom, "M" + i);
    }
    store.renommer(trouve, "Bureau");
    // Gardé d'une fois sur l'autre, et l'adresse reste lisible.
    const relu = neuf().state().profiles.find((p) => p.id === trouve)!;
    assert.deepEqual([relu.nom, relu.email], ["Bureau", "deux@exemple.fr"]);
    neuf().renommer(trouve, "");
    assert.equal(neuf().state().profiles.find((p) => p.id === trouve)!.nom, undefined);
    assert.throws(() => store.renommer("inconnu", "x"), /compte inconnu/);
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});
