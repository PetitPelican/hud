import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { amenerConversation, partagerCompte, preparateur } from "../src/compte-partage.ts";
import { memeDossier } from "../src/dossier.ts";
import { SessionManager } from "../src/sessions.ts";
import { Store } from "../src/store.ts";

const ecrire = (f: string, texte: string, age = 0) => {
  mkdirSync(dirname(f), { recursive: true });
  writeFileSync(f, texte);
  const t = new Date(Date.now() - age * 1000);
  utimesSync(f, t, t);
};
const lire = (f: string) => readFileSync(f, "utf8");

function maison(t: { after: (f: () => void) => void }) {
  const d = mkdtempSync(join(tmpdir(), "hud-partage-"));
  t.after(() => rmSync(d, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }));
  const principal = join(d, ".claude");
  const compte = join(d, "comptes", "b");
  const json = join(d, ".claude.json");
  mkdirSync(principal);
  mkdirSync(compte, { recursive: true });
  return { d, principal, compte, json, partager: () => partagerCompte(compte, principal, json) };
}

test("un compte ajouté a les conversations, les outils, les réglages et les serveurs du principal, et garde sa connexion", async (t) => {
  const m = maison(t);
  ecrire(join(m.principal, "projects", "p", "s1.jsonl"), "un");
  ecrire(join(m.principal, "plugins", "installed_plugins.json"), "principal");
  ecrire(join(m.principal, "settings.json"), '{"model":"opus"}');
  ecrire(m.json, JSON.stringify({ oauthAccount: { emailAddress: "a@a.fr" }, mcpServers: { base: { command: "x" } }, projects: { "/p": { hasTrustDialogAccepted: true } } }));
  ecrire(join(m.compte, ".claude.json"), JSON.stringify({ oauthAccount: { emailAddress: "b@b.fr" }, numStartups: 3 }));
  assert.deepEqual(await m.partager(), []);
  assert.equal(lire(join(m.compte, "projects", "p", "s1.jsonl")), "un");
  assert.equal(lire(join(m.compte, "plugins", "installed_plugins.json")), "principal");
  assert.equal(lire(join(m.compte, "settings.json")), '{"model":"opus"}');
  assert.deepEqual(JSON.parse(lire(join(m.compte, ".claude.json"))), { oauthAccount: { emailAddress: "b@b.fr" }, numStartups: 3, mcpServers: { base: { command: "x" } }, projects: { "/p": { hasTrustDialogAccepted: true } } });
  assert.equal(existsSync(join(m.compte, ".claude.json.lock")), false, "le verrou est rendu");
  assert.equal(existsSync(join(m.compte, "skills")), false, "ce que le principal n'a pas ne s'invente pas");
  // Ce que l'agent écrit sous un compte se lit sous l'autre.
  writeFileSync(join(m.compte, "projects", "p", "s2.jsonl"), "deux");
  assert.equal(lire(join(m.principal, "projects", "p", "s2.jsonl")), "deux");
  // Le refaire ne change rien.
  const avant = lire(join(m.compte, ".claude.json"));
  assert.deepEqual(await m.partager(), []);
  assert.equal(lire(join(m.compte, ".claude.json")), avant);
  assert.equal(existsSync(join(m.compte, "projects.avant-partage")), false);
});

test("un compte qui avait déjà ses conversations et ses outils n'en perd aucun", async (t) => {
  const m = maison(t);
  ecrire(join(m.principal, "projects", "p", "commune.jsonl"), "ancienne", 100);
  ecrire(join(m.principal, "projects", "p", "gardee.jsonl"), "récente");
  ecrire(join(m.principal, "plugins", "installed_plugins.json"), "principal");
  ecrire(join(m.compte, "projects", "p", "commune.jsonl"), "récente");
  ecrire(join(m.compte, "projects", "p", "gardee.jsonl"), "ancienne", 100);
  ecrire(join(m.compte, "projects", "q", "seule", "sortie.txt"), "à lui");
  ecrire(join(m.compte, "plugins", "installed_plugins.json"), "à lui");
  assert.deepEqual(await m.partager(), []);
  assert.ok(memeDossier(join(m.compte, "projects"), join(m.principal, "projects")));
  assert.equal(lire(join(m.principal, "projects", "p", "commune.jsonl")), "récente");
  assert.equal(lire(join(m.principal, "projects", "p", "commune.jsonl.hud-avant")), "ancienne");
  assert.equal(lire(join(m.principal, "projects", "p", "gardee.jsonl")), "récente");
  assert.equal(lire(join(m.principal, "projects", "q", "seule", "sortie.txt")), "à lui");
  assert.equal(lire(join(m.principal, "plugins", "installed_plugins.json")), "principal");
  assert.equal(lire(join(m.compte, "plugins.avant-partage", "installed_plugins.json")), "à lui");
});

test("un fichier de compte illisible n'est pas réécrit, et se dit ; le reste est partagé", async (t) => {
  const m = maison(t);
  ecrire(m.json, '{"mcpServers":{"base":{}}}');
  ecrire(join(m.compte, ".claude.json"), "{ abîmé");
  const rates = await m.partager();
  assert.equal(rates.length, 1);
  assert.match(rates[0]!, /^serveurs MCP : /);
  assert.equal(lire(join(m.compte, ".claude.json")), "{ abîmé");
  assert.ok(memeDossier(join(m.compte, "projects"), join(m.principal, "projects")));
});

test("un dossier de compte de l'humain n'est pas relié : la conversation la plus récente y arrive, dans les deux sens", (t) => {
  const m = maison(t);
  const pro = join(m.d, ".claude-pro");
  mkdirSync(pro);
  const tous = [m.principal, pro];
  const ici = join(m.principal, "projects", "p", "s1.jsonl");
  const la = join(pro, "projects", "p", "s1.jsonl");
  ecrire(ici, "début", 100);
  ecrire(join(m.principal, "projects", "p", "s1", "sortie.txt"), "longue");
  assert.equal(amenerConversation("s1", pro, tous), true);
  assert.equal(lire(la), "début");
  assert.equal(lire(join(pro, "projects", "p", "s1", "sortie.txt")), "longue");
  assert.equal(amenerConversation("s1", pro, tous), false, "déjà à jour");
  ecrire(la, "début, puis la suite");
  assert.equal(amenerConversation("s1", m.principal, tous), true);
  assert.equal(lire(ici), "début, puis la suite");
  assert.equal(lire(ici + ".hud-avant"), "début");
  assert.equal(amenerConversation("inconnue", pro, tous), false);
  assert.equal(amenerConversation("../s1", pro, tous), false);
});

test("un agent au repos passe au nouveau compte à son prochain message, sur la même conversation, et en revient", async (t) => {
  const m = maison(t);
  const hud = join(m.d, "hud");
  const ajoute = join(hud, "account-profiles", "claude", "claude-1");
  const pro = join(m.d, ".claude-pro");
  let actif = m.principal;
  const pris: string[] = [];
  const profils = [null, ajoute, pro].map((configDir, i) => ({ id: "claude-" + i, provider: "claude" as const, label: "c", configDir, agyAccount: null, createdAt: 0 }));
  const preparer = preparateur({ state: () => ({ active: {} as never, profiles: profils }) }, hud, (l) => assert.fail(l), m.d);
  const store = new Store(":memory:");
  const mgr = new SessionManager(store, {
    roots: [m.d],
    claudeProjectsDir: null,
    antigravityBrainDir: null,
    antigravitySummaries: null,
    compteActif: () => actif,
    preparerCompte: async (dossier, conversation) => {
      pris.push(dossier!);
      await preparer(dossier, conversation);
    },
    command: () => ({ ok: true, cmd: { command: process.execPath, args: [join(import.meta.dirname, "fake-agent.mjs")], env: { ...process.env, FAKE_RESUME: "1", FAKE_JOURNAL: "1", CLAUDE_CONFIG_DIR: actif } } }),
  });
  const erreurs: unknown[] = [];
  mgr.on("event", (e: { type: string }) => e.type === "error" && erreurs.push(e));
  const tour = async (id: string) => {
    const fini = new Promise<void>((ok) => {
      const voir = (e: { type: string }) => e.type === "turn_complete" && (mgr.off("event", voir), ok());
      mgr.on("event", voir);
    });
    await mgr.prompt(id, "bonjour");
    await fini;
  };
  try {
    const cwd = join(m.d, "travail");
    mkdirSync(cwd);
    const s = await mgr.create({ provider: "claude", cwd });
    await tour(s.id);
    const conversation = store.getSession(s.id)!.providerSessionId;
    for (const suivant of [ajoute, pro, m.principal]) {
      actif = suivant;
      await tour(s.id);
      assert.equal(pris.at(-1), suivant);
      assert.equal(store.getSession(s.id)!.providerSessionId, conversation, "la même conversation sous " + suivant);
    }
    const n = pris.length;
    await tour(s.id);
    assert.equal(pris.length, n, "le compte n'a pas changé : le même agent");

    // Un seul agent change de compte, l'actif restant le même ; `null` le lui fait suivre de nouveau.
    mgr.choisirCompte(s.id, pro);
    await tour(s.id);
    assert.equal(pris.at(-1), pro);
    // « nouveaux » : celui qui suivait l'ancien y reste. « tous » : lui aussi suit, sauf un agent réglé à part.
    const libre = await mgr.create({ provider: "claude", cwd });
    assert.equal(pris.at(-1), m.principal);
    mgr.changerComptes("nouveaux", m.principal);
    actif = ajoute;
    await tour(libre.id);
    assert.equal(pris.at(-1), m.principal);
    // Réglé à part, il garde son compte quand les autres en changent ; rendu au compte commun, il suit.
    assert.deepEqual([mgr.get(s.id)!.accountFixe, mgr.get(libre.id)!.accountFixe], ["choisi", "reste"]);
    assert.deepEqual(mgr.changerComptes("tous", m.principal), { changes: 1, terminal: [] });
    const lances = pris.length;
    await tour(s.id);
    assert.equal(pris.length, lances, "il tourne toujours sur le sien, sans être relancé");
    mgr.choisirCompte(s.id, null);
    assert.equal(mgr.get(s.id)!.accountFixe, undefined);
    assert.deepEqual(mgr.changerComptes("tous", m.principal), { changes: 2, terminal: [] });
    for (const id of [s.id, libre.id]) {
      await tour(id);
      assert.equal(pris.at(-1), ajoute);
    }
    // Le compte retiré ne garde personne.
    mgr.choisirCompte(s.id, pro);
    mgr.detacherDe(pro);
    const avant = pris.length;
    await tour(s.id);
    assert.equal(pris.length, avant, "il suit déjà le compte choisi");
    assert.equal(store.getSession(s.id)!.providerSessionId, conversation);
    assert.deepEqual(erreurs, []);
  } finally {
    await mgr.shutdown();
    store.close();
  }
});
