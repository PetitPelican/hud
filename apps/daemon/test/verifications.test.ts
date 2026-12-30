import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { findPython } from "../src/harnais.ts";
import type { ResultatVerification } from "../../../packages/protocol/src/index.ts";
import { cibleEcart, EnvoisVerif, envoyerEcart, lancerVerification, lireMonitoring, texteEcart } from "../src/verifications.ts";

const LISTE = [
  { numero: 1, nom: "versions", libelle: "Version du paquet par agent", frequence_h: 24, livree: true, duree_max_s: 30 },
  { numero: 2, nom: "marche", libelle: "Le marché pointe sur le bon dépôt", frequence_h: 24, livree: true, duree_max_s: 45 },
  { numero: 3, nom: "battements", libelle: "Battement de chaque garde", frequence_h: 24, livree: false, duree_max_s: null },
];
const resultat = (nom: string, quand: string, etat: "bon" | "mauvais" | "pas_mesure" = "mauvais"): ResultatVerification => ({
  numero: 1,
  nom,
  etat,
  quand,
  duree_s: 4.2,
  paquet: "1.0.0",
  claude_code: "2.1.3",
  ecarts: [
    { agent: "Archi", constat: "sert la 0.9.4", geste: "relancer l'agent au repos", destinataire: "agent" },
    { agent: "Projet/OPS", constat: "inscrit 1.0.0 mais sert 0.9.4", geste: "rouvrir la session", destinataire: "CTO" },
  ],
  pas_mesure: [],
});

/** Un faux paquet : `verifie --liste --json`, `--dossier`, et `verifie <nom> --json` qui écrit son résultat. Chaque appel est noté. */
function fauxPaquet(root: string): { dir: string; journal: string; dossier: string } {
  const dir = join(root, "claude-harnais");
  const dossier = join(root, "verifications");
  const journal = join(root, "appels.jsonl");
  mkdirSync(join(dir, "py"), { recursive: true });
  mkdirSync(join(dir, ".claude-plugin"), { recursive: true });
  mkdirSync(dossier, { recursive: true });
  writeFileSync(join(dir, ".claude-plugin", "plugin.json"), JSON.stringify({ version: "1.0.0" }), "utf8");
  writeFileSync(
    join(dir, "py", "main.py"),
    [
      "import json, sys, time",
      "a = sys.argv[1:]",
      `open(${JSON.stringify(journal)}, "a", encoding="utf-8").write(json.dumps(a) + "\\n")`,
      `D = ${JSON.stringify(dossier)}`,
      "if a == ['verifie', '--liste', '--json']:",
      `    sys.stdout.write(${JSON.stringify(JSON.stringify(LISTE))})`,
      "elif a == ['verifie', '--dossier']:",
      "    sys.stdout.write(D + '\\n')",
      "elif len(a) == 3 and a[0] == 'verifie' and a[2] == '--json':",
      "    time.sleep(0.3)",
      `    r = ${JSON.stringify(JSON.stringify(resultat("NOM", "2026-12-22T15:00:00+0100", "bon")))}.replace('NOM', a[1])`,
      "    open(D + '/' + a[1] + '.json', 'w', encoding='utf-8').write(r)",
      "    sys.stdout.write(r)",
      "",
    ].join("\n"),
    "utf8",
  );
  return { dir, journal, dossier };
}

async function avecPaquet<T>(dir: string, fn: () => Promise<T>): Promise<T> {
  const prev = process.env.HUD_HARNAIS_ROOT;
  process.env.HUD_HARNAIS_ROOT = dir;
  try {
    return await fn();
  } finally {
    if (prev === undefined) delete process.env.HUD_HARNAIS_ROOT;
    else process.env.HUD_HARNAIS_ROOT = prev;
  }
}
const appels = (journal: string) =>
  readFileSync(journal, "utf8")
    .trim()
    .split("\n")
    .map((l) => JSON.parse(l) as string[]);

test("lireMonitoring : la liste, les résultats présents, un résultat illisible dit comme tel, sans rien lancer", async (t) => {
  if (!findPython()) return t.skip("aucun Python 3 sur ce poste");
  const root = mkdtempSync(join(tmpdir(), "hud-monitoring-"));
  try {
    const { dir, journal, dossier } = fauxPaquet(root);
    writeFileSync(join(dossier, "versions.json"), JSON.stringify(resultat("versions", "2026-12-22T14:05:00+01:00")), "utf8");
    writeFileSync(join(dossier, "marche.json"), "{pas du json", "utf8");
    const envois = new EnvoisVerif(join(root, "envois.json"));
    const rep = await avecPaquet(dir, () => lireMonitoring([root], { envois, sessions: [] }));
    assert.equal(rep.etat, "ok", rep.error ?? "");
    assert.equal(rep.version, "1.0.0");
    assert.deepEqual(
      rep.liste.map((v) => v.nom),
      ["versions", "marche", "battements"],
    );
    assert.equal(rep.resultats.versions?.etat, "mauvais");
    assert.equal(rep.resultats.marche, undefined, "illisible : pas un résultat");
    assert.ok(rep.illisibles.marche);
    assert.equal(rep.resultats.battements, undefined);
    assert.equal(rep.cibles.versions?.[0]?.nom, "Archi", "« agent » : l'écart revient à l'agent lui-même");
    assert.equal(rep.cibles.versions?.[1]?.nom, "CTO");
    assert.deepEqual(
      appels(journal).map((a) => a.join(" ")),
      ["verifie --liste --json", "verifie --dossier"],
      "lire ne lance aucune vérification",
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("lancerVerification : liste FERMÉE — un nom hors liste ou pas livré est refusé sans rien lancer", async (t) => {
  if (!findPython()) return t.skip("aucun Python 3 sur ce poste");
  const root = mkdtempSync(join(tmpdir(), "hud-monitoring-"));
  try {
    const { dir, journal } = fauxPaquet(root);
    for (const nom of ["inconnue", "battements", "--liste", "versions --json; calc", "../versions"]) {
      const r = await avecPaquet(dir, () => lancerVerification([root], nom));
      assert.equal(r.ok, false, nom);
      if (!r.ok) assert.equal(r.code, 400, nom);
    }
    assert.ok(
      appels(journal).every((a) => a.join(" ") === "verifie --liste --json"),
      "seule la liste a été lue",
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("lancerVerification : lance `verifie <nom> --json`, rend le résultat ; deux clics pendant le passage n'en lancent qu'un", async (t) => {
  if (!findPython()) return t.skip("aucun Python 3 sur ce poste");
  const root = mkdtempSync(join(tmpdir(), "hud-monitoring-"));
  try {
    const { dir, journal } = fauxPaquet(root);
    const [a, b] = await avecPaquet(dir, () => Promise.all([lancerVerification([root], "versions"), lancerVerification([root], "versions")]));
    assert.equal(a.ok, true, a.ok ? "" : a.error);
    assert.equal(b.ok, true);
    if (a.ok) assert.equal(a.resultat.etat, "bon");
    assert.equal(appels(journal).filter((x) => x[0] === "verifie" && x[1] === "versions").length, 1);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("cibleEcart : la session de HUD du destinataire, par titre ou par dossier ; aucune, null", () => {
  const s = (id: string, title: string, cwd: string, updatedAt: number, archived = false) => ({ id, title, cwd, updatedAt, archived });
  const sessions = [s("1", "Archi", "C:/a/Archi", 10), s("2", "autre", "C:/a/CTO", 5), s("3", "CTO", "C:/b/x", 20, true), s("4", "Archi", "C:/a/Archi", 30)];
  assert.deepEqual(cibleEcart({ agent: "Archi", constat: "", geste: "", destinataire: "agent" }, sessions), { nom: "Archi", sessionId: "4", titre: "Archi" });
  assert.equal(cibleEcart({ agent: "x", constat: "", geste: "", destinataire: "CTO" }, sessions).sessionId, "2", "une session rangée ne passe qu'en dernier recours");
  assert.equal(cibleEcart({ agent: "Projet/OPS", constat: "", geste: "", destinataire: "agent" }, sessions).sessionId, null);
  assert.equal(cibleEcart({ agent: "C:/a/Archi", constat: "", geste: "", destinataire: "agent" }, sessions).sessionId, "4", "un chemin : la session de ce dossier");
});

test("cibleEcart : « Projet/Agent » vise l'agent de CE projet ; un nom porté par plusieurs dossiers ne devine jamais", () => {
  const s = (id: string, title: string, cwd: string, updatedAt: number) => ({ id, title, cwd, updatedAt, archived: false });
  const sessions = [
    s("site", "Site-PO", "C:/a/Site/agents/PO", 10),
    s("bout", "Boutique-PO", "C:/a/Boutique/agents/PO", 50),
    s("stock", "Stock-OPS", "C:/a/Stock/agents/OPS", 5),
    s("ed", "Editor", "C:/a/Editeur", 5),
  ];
  const e = (agent: string, destinataire = "agent") => ({ agent, constat: "", geste: "", destinataire });
  assert.equal(cibleEcart(e("Site/PO"), sessions).sessionId, "site", "jamais le PO d'un autre projet, même plus récent");
  assert.equal(cibleEcart(e("Stock/OPS"), sessions).sessionId, "stock");
  assert.equal(cibleEcart(e("Contacts/QA"), sessions).sessionId, null);
  assert.equal(cibleEcart(e("x", "PO"), sessions).sessionId, null, "deux dossiers « PO » : ambigu, rien ne part");
  assert.equal(cibleEcart(e("Editeur"), sessions).sessionId, "ed", "le nom du dossier suffit quand il est seul");
});

test("envoyerEcart : rien ne part sans appel ; un écart part une fois par résultat ; un résultat changé est refusé", async () => {
  const root = mkdtempSync(join(tmpdir(), "hud-monitoring-"));
  try {
    const envois = new EnvoisVerif(join(root, "envois.json"));
    const r = resultat("versions", "2026-12-22T14:05:00+01:00");
    const parti: Array<[string, string]> = [];
    const deps = { envois, prompt: async (id: string, text: string) => void parti.push([id, text]), maintenant: () => 1000 };
    const cible = { nom: "Archi", sessionId: "s1", titre: "Archi" };
    assert.equal(parti.length, 0);
    const un = await envoyerEcart(deps, r, 0, r.quand, cible);
    assert.deepEqual(un, { ok: true, envoi: { a: "Archi", at: 1000 } });
    assert.equal(parti.length, 1);
    assert.equal(parti[0]![0], "s1");
    assert.equal(parti[0]![1], texteEcart(r, r.ecarts[0]!));
    assert.match(parti[0]![1], /versions/);
    assert.match(parti[0]![1], /sert la 0\.9\.4/);
    assert.match(parti[0]![1], /relancer l'agent au repos/);
    const deux = await envoyerEcart(deps, r, 0, r.quand, cible);
    assert.equal(deux.ok, false, "déjà envoyé");
    assert.equal(parti.length, 1);
    const vieux = await envoyerEcart(deps, r, 1, "2026-12-21T10:00:00+01:00", cible);
    assert.equal(vieux.ok, false, "l'écran montrait un autre résultat");
    const sans = await envoyerEcart(deps, r, 1, r.quand, { nom: "CTO", sessionId: null, titre: null });
    assert.equal(sans.ok, false, "aucune session : rien ne part");
    assert.equal(parti.length, 1);
    // Gardé sur disque : un redémarrage du service ne le renvoie pas.
    assert.deepEqual(new EnvoisVerif(join(root, "envois.json")).pour(r).get(0), { a: "Archi", at: 1000 });
    // Un nouveau résultat : ses écarts sont neufs.
    assert.equal(envois.pour({ ...r, quand: "2026-12-23T09:00:00+01:00" }).size, 0);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
