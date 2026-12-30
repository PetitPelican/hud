// Sauvegarde de l'atelier côté service : le choix, la préparation locale, le journal des envois lu ; et AUCUNE
// route d'envoi (avis d'Archi du 27/12, garde d.1) — l'envoi part de la fenêtre de bureau.
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { findPython } from "../src/harnais.ts";
import { prendreVerrou } from "../../desktop/src/envoi/verrou.ts";
import { cleValide, depotSauvegarde, dernierEnvoi, ecrisChoix, envEnvoi, etatAvecFenetre, etatSauvegarde, inventaireSauvegarde, lisChoix, ouvrirEnvoi, preparerSauvegarde } from "../src/sauvegarde.ts";
import { TETE_REQUISE } from "../../../packages/protocol/src/index.ts";
import { buildServer } from "../src/server.ts";
import { SessionManager } from "../src/sessions.ts";
import { Store } from "../src/store.ts";

/** Un faux paquet : note chaque appel et rend un JSON de préparation au format 1.3.0. */
function fauxPaquet(root: string, opts: { ancien?: boolean; bloque?: boolean; sansReponse?: boolean } = {}): string {
  const dir = join(root, "paquet");
  mkdirSync(join(dir, "py"), { recursive: true });
  mkdirSync(join(dir, ".claude-plugin"), { recursive: true });
  writeFileSync(join(dir, ".claude-plugin", "plugin.json"), JSON.stringify({ version: "1.3.0" }), "utf8");
  const appels = join(root, "appels.jsonl");
  writeFileSync(
    join(dir, "py", "main.py"),
    [
      "import json, os, sys",
      "a = sys.argv[1:]",
      `with open(${JSON.stringify(appels)}, "a", encoding="utf-8") as h:`,
      "    h.write(json.dumps({'argv': a}) + '\\n')",
      opts.ancien ? "sys.stderr.write('harnais sauvegarde : verbe inconnu « ' + a[1] + ' »\\n'); sys.exit(2)" : "",
      "def v(k):",
      "    return a[a.index(k) + 1] if k in a else None",
      "go = '--go' in a",
      opts.sansReponse ? "if go and '--tete-distante' not in a:\n    print(json.dumps({'erreur': 'relire GitHub', 'code': 'tete_distante_requise'})); sys.exit(1)" : "",
      "cles = [c for c in (v('--agents') or '').split(',') if c]",
      `bloque = [{'chemin': 'atelier/A/x.md', 'liste': 'secret'}] if ${opts.bloque ? "True" : "False"} and go else []`,
      "print(json.dumps({'format': 1, 'depot': v('--depot-local'), 'go': go, 'rien_coche': not cles, 'inconnus': [],",
      "    'exclus_poste': [], 'commit': 'c0ffee' if go and not bloque else None, 'rien_de_neuf': None if not go or bloque else False,",
      "    'bloque': bloque, 'arbre': 'a1b2' if go else None, 'contenu': ['atelier/A/CLAUDE.md', 'sauvegarde.json'] if go else [],",
      "    'unites': [{'cle': c, 'nom': c, 'sorte': 'agent', 'retenus': ['CLAUDE.md'], 'ecartes': [], 'retires': []} for c in cles]}))",
    ].join("\n"),
    "utf8",
  );
  return dir;
}

function appels(root: string): { argv: string[] }[] {
  const f = join(root, "appels.jsonl");
  return existsSync(f) ? readFileSync(f, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l)) : [];
}

async function avec<T>(root: string, paquet: string, fn: (data: string) => Promise<T>): Promise<T> {
  const prev = process.env.HUD_HARNAIS_ROOT;
  process.env.HUD_HARNAIS_ROOT = paquet;
  try {
    return await fn(join(root, "data"));
  } finally {
    if (prev === undefined) delete process.env.HUD_HARNAIS_ROOT;
    else process.env.HUD_HARNAIS_ROOT = prev;
  }
}

const INVENTAIRE = { format: 1, quand: "2026-12-29T00:00:00", racine: "R", maison: "M", unites: [{ nom: "NOM", cle: "A", sorte: "agent", dossier: "R/A", fichiers: [], exclus: [], octets: 0 }], total: { unites: 1, fichiers: 0, octets: 0, exclus: 0 }, jamais: [] };
const sansPython = !findPython();

test("l'inventaire : le dernier lu est rendu tout de suite, le frais une seule fois à la fois, jamais celui d'un autre atelier", { skip: sansPython }, async () => {
  const root = mkdtempSync(join(tmpdir(), "hud-inventaire-"));
  try {
    const dir = fauxPaquet(root);
    const main = join(dir, "py", "main.py");
    const paquet = (nom: string) =>
      writeFileSync(main, `import json, time\nopen(${JSON.stringify(join(root, "lus"))}, "a").write("x")\ntime.sleep(0.3)\nprint(json.dumps(${JSON.stringify(INVENTAIRE).replace("NOM", nom)}))`, "utf8");
    const lus = () => readFileSync(join(root, "lus"), "utf8").length;
    paquet("Un");
    await avec(root, dir, async (data) => {
      const [a, b] = await Promise.all([inventaireSauvegarde([root], data, false), inventaireSauvegarde([root], data, true)]);
      assert.equal(a.error, null);
      assert.equal(a.inventaire!.unites[0]!.nom, "Un");
      assert.equal(a, b);
      assert.equal(lus(), 1, "deux demandes ensemble : une seule lecture");
      paquet("Deux");
      assert.equal((await inventaireSauvegarde([root], data, false)).inventaire!.unites[0]!.nom, "Un", "le dernier lu, sans attendre");
      assert.equal(lus(), 1);
      assert.equal((await inventaireSauvegarde([root], data, true)).inventaire!.unites[0]!.nom, "Deux");
      writeFileSync(main, "import sys\nsys.exit(3)", "utf8");
      assert.equal((await inventaireSauvegarde([root], data, true)).etat, "erreur");
      assert.equal((await inventaireSauvegarde([root], data, false)).inventaire!.unites[0]!.nom, "Deux", "une lecture ratée n'efface pas la bonne");
      assert.equal((await inventaireSauvegarde([join(root, "paquet")], data, false)).etat, "erreur", "un autre atelier relit, il ne reprend pas celui-ci");
    });
  } finally {
    rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
});

test("cleValide : compte, un chemin relatif ; jamais une remontée, une virgule, une option", () => {
  for (const ok of ["compte", "Harness", "Boutique/agents/PO"]) assert.ok(cleValide(ok), ok);
  for (const ko of ["", "../x", "a/../b", "a,b", "-x", "/abs", "C:/x", "a\\b", "a//b"]) assert.ok(!cleValide(ko), ko);
});

test("le choix : rien coché par défaut, enregistré trié, refusé en bloc sur une clé invalide", () => {
  const root = mkdtempSync(join(tmpdir(), "hud-sauv-choix-"));
  try {
    const data = join(root, "data");
    const e = etatSauvegarde(data);
    assert.deepEqual(e.choix, [], "TÉMOIN : aucun agent coché d'office");
    assert.equal(e.preparation, null);
    assert.equal(e.envoi, null);
    assert.deepEqual(ecrisChoix(data, ["compte", "Alpha", "Alpha"]), ["Alpha", "compte"]);
    assert.deepEqual(lisChoix(data), ["Alpha", "compte"]);
    assert.throws(() => ecrisChoix(data, ["Beta", "../evade"]));
    assert.deepEqual(lisChoix(data), ["Alpha", "compte"], "rien à moitié");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("préparer à blanc : les cochés, sans --go, rien gardé comme dernière préparation", { skip: sansPython }, async () => {
  const root = mkdtempSync(join(tmpdir(), "hud-sauv-blanc-"));
  try {
    await avec(root, fauxPaquet(root), async (data) => {
      ecrisChoix(data, ["Alpha", "compte"]);
      const r = await preparerSauvegarde([root], data, false);
      assert.equal(r.ok, true, r.error ?? "");
      assert.equal(r.preparation?.go, false);
      const argv = appels(root)[0]!.argv;
      assert.deepEqual(argv.slice(0, 2), ["sauvegarde", "preparer"]);
      assert.equal(argv[argv.indexOf("--agents") + 1], "Alpha,compte");
      assert.equal(argv[argv.indexOf("--depot-local") + 1], depotSauvegarde(data));
      assert.ok(!argv.includes("--go"));
      assert.equal(etatSauvegarde(data).preparation, null);
    });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("préparer pour de bon : --go, l'arbre et le contenu rendus, gardés comme dernière préparation", { skip: sansPython }, async () => {
  const root = mkdtempSync(join(tmpdir(), "hud-sauv-go-"));
  try {
    await avec(root, fauxPaquet(root), async (data) => {
      ecrisChoix(data, ["Alpha"]);
      const r = await preparerSauvegarde([root], data, true);
      assert.equal(r.ok, true, r.error ?? "");
      assert.ok(appels(root)[0]!.argv.includes("--go"));
      assert.equal(r.preparation?.arbre, "a1b2");
      assert.deepEqual(r.preparation?.contenu, ["atelier/A/CLAUDE.md", "sauvegarde.json"]);
      assert.equal(etatSauvegarde(data).preparation?.preparation?.commit, "c0ffee");
      for (const a of appels(root)) assert.ok(!a.argv.includes("envoyer"), "TÉMOIN : le service n'envoie jamais");
    });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("dernier envoi sans réponse : le code du paquet est rendu et gardé ; avec la tête relue, la préparation passe", { skip: sansPython }, async () => {
  const root = mkdtempSync(join(tmpdir(), "hud-sauv-tete-"));
  try {
    await avec(root, fauxPaquet(root, { sansReponse: true }), async (data) => {
      ecrisChoix(data, ["Alpha"]);
      const r = await preparerSauvegarde([root], data, true);
      assert.equal(r.ok, false);
      assert.equal(r.code, TETE_REQUISE);
      assert.equal(etatSauvegarde(data).preparation?.code, TETE_REQUISE, "la fenêtre d'envoi le relit là");
      const tete = "b".repeat(40);
      const passe = await preparerSauvegarde([root], data, true, tete);
      assert.equal(passe.ok, true, passe.error ?? "");
      assert.equal(passe.code, undefined);
      await preparerSauvegarde([root], data, true, null);
      const donnees = appels(root).map(({ argv }) => (argv.includes("--tete-distante") ? argv[argv.indexOf("--tete-distante") + 1] : undefined));
      assert.deepEqual(donnees, [undefined, tete, "aucune"], "le service, sans accès, ne donne jamais de tête");
    });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("une touche au contrôle de ce qui part : pas ok, et dit pourquoi", { skip: sansPython }, async () => {
  const root = mkdtempSync(join(tmpdir(), "hud-sauv-bloque-"));
  try {
    await avec(root, fauxPaquet(root, { bloque: true }), async (data) => {
      ecrisChoix(data, ["Alpha"]);
      const r = await preparerSauvegarde([root], data, true);
      assert.equal(r.ok, false);
      assert.match(r.error ?? "", /rien n'est commité/);
      assert.deepEqual(r.preparation?.bloque, [{ chemin: "atelier/A/x.md", liste: "secret" }]);
    });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("rien de coché : le paquet n'est pas lancé ; un ancien paquet est dit", { skip: sansPython }, async () => {
  const root = mkdtempSync(join(tmpdir(), "hud-sauv-rien-"));
  try {
    await avec(root, fauxPaquet(root, { ancien: true }), async (data) => {
      const r = await preparerSauvegarde([root], data, true);
      assert.match(r.error ?? "", /Aucun agent coché/);
      assert.equal(appels(root).length, 0);
      ecrisChoix(data, ["Alpha"]);
      assert.match((await preparerSauvegarde([root], data, false)).error ?? "", /il faut la 1\.2\.0/);
    });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("le dernier envoi se lit dans le journal du paquet, une ligne coupée passée", () => {
  const root = mkdtempSync(join(tmpdir(), "hud-sauv-journal-"));
  try {
    const data = join(root, "data");
    assert.equal(dernierEnvoi(data), null);
    const git = join(depotSauvegarde(data), ".git");
    mkdirSync(git, { recursive: true });
    const ligne = (etat: string, commit: string) =>
      JSON.stringify({ quand: "2026-12-28T10:00:00", url: "https://h/x.git", etat, raison: null, commit, arbre: "a1", premier: false, fichiers: null });
    writeFileSync(join(git, "harnais-envois.jsonl"), [ligne("a_voir", "c1"), ligne("ok", "c2"), '{"quand": "coup'].join("\n"), "utf8");
    assert.equal(dernierEnvoi(data)?.etat, "ok");
    assert.equal(etatSauvegarde(data).envoi?.commit, "c2");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("relié : seulement avec la clé de l'app, qui n'est jamais rendue", async () => {
  const dir = mkdtempSync(join(tmpdir(), "hud-sauv-cle-"));
  const store = new Store(":memory:");
  const token = "jeton-d-essai-0123456789abcdef";
  const srv = await buildServer({ config: { dataDir: dir, host: "127.0.0.1", port: 0, token, roots: [dir], webDir: null }, manager: new SessionManager(store, { roots: [dir] }), providers: () => [], claudeAppDir: () => null });
  const h = { authorization: `Bearer ${token}`, "content-type": "application/json" };
  try {
    const fichier = join(dir, "sauvegarde", "envoi-github.json");
    mkdirSync(join(dir, "sauvegarde"), { recursive: true });
    const app = { id: 77, slug: "hud-sauvegarde-abc", client_id: "Iv23client", owner: "moi" };
    const depot = { id: 900, full_name: "moi/memoires" };
    // Une liaison d'avant la clé, ou coupée en route : HUD ne pourrait rien envoyer.
    for (const garde of [{ app, depot }, { app, depot, cle: null }, { app, depot, cle: 12 }]) {
      writeFileSync(fichier, JSON.stringify(garde));
      assert.equal(etatSauvegarde(dir).relie, null, JSON.stringify(garde));
    }
    writeFileSync(fichier, JSON.stringify({ app, depot, cle: "CLE-CHIFFREE-TEMOIN" }));
    assert.deepEqual(etatSauvegarde(dir).relie, { app: { slug: app.slug, owner: "moi" }, depot });
    for (const r of [
      await srv.inject({ method: "GET", url: "/api/sauvegarde/etat", headers: h }),
      await srv.inject({ method: "PUT", url: "/api/sauvegarde/choix", headers: h, payload: { choix: [] } }),
    ]) {
      assert.equal(r.json().relie.depot.full_name, "moi/memoires");
      assert.doesNotMatch(r.body, /CLE-CHIFFREE-TEMOIN|"cle"|client_id/);
    }
  } finally {
    await srv.close();
    store.close();
    rmSync(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
  }
});

test("ouvrir l'envoi : lancé sans rien lui dire, sans le jeton du service ; une seule fenêtre à la fois", { skip: process.platform !== "win32" }, async () => {
  const data = mkdtempSync(join(tmpdir(), "hud-sauv-ouvrir-"));
  const avant = process.env.COCKPIT_TOKEN;
  process.env.COCKPIT_TOKEN = "jeton-maitre-0123456789";
  try {
    const lances: { entree: string; env: NodeJS.ProcessEnv }[] = [];
    assert.deepEqual(await ouvrirEnvoi(data, (entree, env) => void lances.push({ entree, env })), { ok: true });
    assert.ok(existsSync(lances[0]!.entree), "le programme de l'envoi existe");
    assert.equal(lances[0]!.env.COCKPIT_HOME, data);
    assert.ok(!JSON.stringify(lances).includes("jeton-maitre"), "TÉMOIN : le jeton du service ne passe pas");
    assert.deepEqual(Object.keys(envEnvoi({ PATH: "p", COCKPIT_TOKEN: "x", ANTHROPIC_API_KEY: "x", NODE_OPTIONS: "--import x", GIT_SSH: "x", HTTPS_PROXY: "x" })), ["PATH"]);
    let devant = 0;
    const verrou = (await prendreVerrou(data, () => devant++))!;
    assert.equal((await etatAvecFenetre(data)).fenetre, "ouverte");
    await ouvrirEnvoi(data, () => assert.fail("une seconde fenêtre ne s'ouvre pas"));
    for (let i = 0; i < 50 && !devant; i++) await new Promise((r) => setTimeout(r, 10));
    assert.equal(devant, 1, "la première revient devant");
    await new Promise<void>((ok) => verrou.close(() => ok()));
    assert.equal((await etatAvecFenetre(data)).fenetre, "fermee");
  } finally {
    if (avant === undefined) delete process.env.COCKPIT_TOKEN;
    else process.env.COCKPIT_TOKEN = avant;
    rmSync(data, { recursive: true, force: true });
  }
});

test("par le service : choix et préparation répondent, aucune route n'envoie", async () => {
  const dir = mkdtempSync(join(tmpdir(), "hud-sauv-routes-"));
  const store = new Store(":memory:");
  const token = "jeton-d-essai-0123456789abcdef";
  const srv = await buildServer({
    config: { dataDir: dir, host: "127.0.0.1", port: 0, token, roots: [dir], webDir: null },
    manager: new SessionManager(store, { roots: [dir] }),
    providers: () => [],
    claudeAppDir: () => null,
  });
  const h = { authorization: `Bearer ${token}`, "content-type": "application/json" };
  try {
    const etat = await srv.inject({ method: "GET", url: "/api/sauvegarde/etat", headers: h });
    assert.equal(etat.statusCode, 200);
    assert.deepEqual(etat.json().choix, []);
    assert.equal((await srv.inject({ method: "PUT", url: "/api/sauvegarde/choix", headers: h, payload: { choix: "x" } })).statusCode, 400);
    assert.equal((await srv.inject({ method: "POST", url: "/api/sauvegarde/preparer", headers: h, payload: { go: "oui" } })).statusCode, 400);
    const rien = await srv.inject({ method: "POST", url: "/api/sauvegarde/preparer", headers: h, payload: { go: true } });
    assert.match(rien.json().error, /Aucun agent coché/);
    for (const url of ["/api/sauvegarde/envoyer", "/api/sauvegarde/sauvegarder", "/api/sauvegarde/pousser"]) {
      const r = await srv.inject({ method: "POST", url, headers: h, payload: {} });
      assert.equal(r.statusCode, 404, `${url} ne doit pas exister`);
    }
  } finally {
    await srv.close();
    store.close();
    rmSync(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
  }
});
