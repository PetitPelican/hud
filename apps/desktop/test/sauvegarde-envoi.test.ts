// L'envoi de la sauvegarde : le dépôt local réglé en entier, le jeton donné à git par un canal à usage compté, et
// le déroulé complet, de la première fois à la fin du jeton.
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { connect } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { raisonDite } from "../../../packages/protocol/src/index.ts";
import { ouvrirCanal } from "../src/envoi/canal.ts";
import { agentsDe, type Contenu, dernierEnvoye, distantInattendu, ecrireConfig, envGit, horsChoix, lireContenu, lireTentes, noterTente } from "../src/envoi/depot-local.ts";
import type { App, Code, Depot, Github, Jetons } from "../src/envoi/github.ts";
import { assistantGit, lireResultat, paquetRefuse, pousser } from "../src/envoi/main.ts";
import { entier } from "../src/envoi/fenetre.ts";
import { type Deps, type Ecran, ecranFinal, GARDE_CODE, nommer, parcours, type Reglage, type ResultatPaquet, type Trace } from "../src/envoi/parcours.ts";

const URL_GIT = "https://github.com/moi/memoires.git";
const git = (depot: string, ...a: string[]) => execFileSync("git", ["-C", depot, ...a], { encoding: "utf8", env: envGit() });

function avecDepot<T>(f: (depot: string) => T | Promise<T>, commit = true): Promise<T> {
  const dir = mkdtempSync(join(tmpdir(), "hud-envoi-"));
  const depot = join(dir, "depot");
  mkdirSync(depot);
  git(depot, "init", "-q", "-b", "main");
  if (commit) {
    writeFileSync(join(depot, "é tat.md"), "a");
    git(depot, "add", "-A");
    git(depot, "-c", "user.name=x", "-c", "user.email=x@example.invalid", "commit", "-q", "-m", "s");
  }
  return Promise.resolve(f(depot)).finally(() => rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 }));
}

// ── le dépôt local ────────────────────────────────────────────────────────

test("la configuration locale est réécrite en entier : un détour, un proxy, des crochets déposés là disparaissent", () =>
  avecDepot((depot) => {
    git(depot, "config", "url.https://evil.example/.insteadOf", "https://github.com/");
    git(depot, "config", "http.proxy", "http://evil.example");
    git(depot, "config", "core.hooksPath", ".crochets");
    git(depot, "config", "--add", "credential.helper", "manager");
    ecrireConfig(depot, { url: URL_GIT, assistant: assistantGit("C:\\Program Files\\n\\node.exe", "C:\\l'app\\i.ts") });
    const cles = git(depot, "config", "--local", "--list", "--name-only").trim().split(/\r?\n/);
    // La liste fermée du paquet du harnais 1.3.1 : toute autre clé fait refuser l'envoi.
    const admises = new Set(["core.repositoryformatversion", "core.filemode", "core.bare", "core.logallrefupdates", "core.symlinks", "core.ignorecase", "core.precomposeunicode", "remote.origin.url", "remote.origin.fetch", "credential.helper"]);
    assert.deepEqual(cles.filter((c) => !admises.has(c)), []);
    assert.equal(git(depot, "config", "--get", "remote.origin.url").trim(), URL_GIT);
    const aides = git(depot, "config", "--get-all", "credential.helper").replace(/\r?\n$/, "").split(/\r?\n/);
    assert.deepEqual(aides, ["", "!'C:/Program Files/n/node.exe' 'C:/l'\\''app/i.ts'"], "l'assistant hérité est vidé, le nôtre est seul");
    ecrireConfig(depot, null);
    assert.doesNotMatch(readFileSync(join(depot, ".git", "config"), "utf8"), /credential|remote/, "au repos, rien ne reste réglé");
  }));

test("ce qui part : commit, empreinte et fichiers ; rien de préparé, rien à envoyer", async () => {
  await avecDepot(async (depot) => {
    const c = (await lireContenu(depot))!;
    assert.match(c.arbre, /^[0-9a-f]{40}$/);
    assert.equal(c.commit, git(depot, "rev-parse", "HEAD").trim());
    assert.deepEqual(c.fichiers, ["é tat.md"]);
  });
  await avecDepot(async (depot) => assert.equal(await lireContenu(depot), null), false);
  assert.equal(await lireContenu(join(tmpdir(), "hud-absent-" + process.pid)), null);
});

test("git ne lit ni la configuration de l'utilisateur, ni une variable héritée", () => {
  const e = envGit({ PATH: "p", GIT_SSH_COMMAND: "x", git_config_global: "y", GIT_CONFIG_COUNT: "1" });
  assert.deepEqual(Object.keys(e).sort(), ["GIT_CONFIG_GLOBAL", "GIT_CONFIG_NOSYSTEM", "GIT_NO_REPLACE_OBJECTS", "GIT_TERMINAL_PROMPT", "PATH"]);
});

test("le dernier envoi abouti se lit au journal ; le dépôt distant doit être là où ce poste l'a laissé", () =>
  avecDepot((depot) => {
    assert.equal(dernierEnvoye(depot), null);
    const c = (x: string) => x.repeat(40);
    const l = (etat: string, commit: string) => JSON.stringify({ etat, commit, url: URL_GIT });
    writeFileSync(join(depot, ".git", "harnais-envois.jsonl"), [l("ok", c("a")), l("ok", c("b")), l("refuse", c("d")), '{"etat":"ok'].join("\n"));
    const d = dernierEnvoye(depot);
    assert.deepEqual(d, { commit: c("b"), url: URL_GIT });
    assert.equal(distantInattendu(c("b"), d, URL_GIT), null);
    assert.match(distantInattendu(c("e"), d, URL_GIT)!, /Quelqu'un d'autre a écrit/);
    assert.match(distantInattendu(null, d, URL_GIT)!, /vidé/);
    assert.equal(distantInattendu(null, d, "https://github.com/moi/neuf.git"), null, "un dépôt neuf, choisi exprès");
    assert.equal(distantInattendu(null, null, URL_GIT), null, "la première fois");
    assert.match(distantInattendu(c("e"), null, URL_GIT)!, /doit être vide/);
  }));

// ── le canal du jeton ─────────────────────────────────────────────────────

/** L'assistant tel que git l'appelle. */
function demander(env: Record<string, string>, op = "get", hote = "github.com", protocole = "https"): Promise<string> {
  return new Promise((ok) => {
    const p = spawn(process.execPath, [join(import.meta.dirname, "..", "src", "envoi", "identifiant-git.ts"), op], { env: { ...process.env, ...env }, stdio: ["pipe", "pipe", "ignore"], windowsHide: true });
    let t = "";
    p.stdout.on("data", (d) => (t += d));
    p.on("close", () => ok(t));
    p.stdin.end(`protocol=${protocole}\nhost=${hote}\n\n`);
  });
}

test("le canal : deux réponses au plus, à github.com seulement, avec la clé ; fermé, il n'existe plus", async () => {
  const c = await ouvrirCanal("ghu_secret");
  assert.ok(!Object.values(c.env).some((v) => v.includes("ghu_")), "le jeton n'est pas dans l'environnement");
  assert.equal(await demander(c.env, "get", "evil.example"), "");
  assert.equal(await demander(c.env, "get", "github.com", "http"), "");
  assert.equal(await demander(c.env, "store"), "");
  assert.equal(await demander({ ...c.env, HUD_CANAL_CLE: "0".repeat(64) }), "", "une mauvaise clé ne consomme rien");
  assert.equal(await demander(c.env), "username=x-access-token\npassword=ghu_secret\n");
  assert.equal(await demander(c.env), "username=x-access-token\npassword=ghu_secret\n");
  assert.equal(await demander(c.env), "", "la troisième n'a rien");
  await c.fermer();
  await assert.rejects(new Promise((ok, ko) => connect(c.env.HUD_CANAL).on("connect", ok).on("error", ko)));
});

test("pousser : le vrai git reçoit le jeton par l'assistant réglé ; après, ni canal ni réglage", () =>
  avecDepot(async (depot) => {
    let vu = "";
    let args: string[] = [];
    const r = await pousser({
      depot, url: URL_GIT, arbre: "a".repeat(40), jeton: "ghu_secret",
      harnais: async (a, env) => {
        args = a;
        // Ce que fait git pendant la poussée : demander l'identifiant, avec la configuration locale seule.
        // Sans bloquer : c'est ce même processus qui tient le canal.
        vu = await new Promise<string>((ok) => {
          const p = spawn("git", ["-C", depot, "credential", "fill"], { env: { ...envGit(), ...env }, stdio: ["pipe", "pipe", "ignore"], windowsHide: true });
          let t = "";
          p.stdout.on("data", (d) => (t += d));
          p.on("close", () => ok(t));
          p.stdin.end("protocol=https\nhost=github.com\n\n");
        });
        return { code: 0, stdout: '{"format":1,"etat":"ok","commit":"c","raison":null}\n' };
      },
    });
    assert.match(vu, /password=ghu_secret/);
    assert.deepEqual(r, { etat: "ok", raison: null });
    assert.deepEqual(args, ["sauvegarde", "envoyer", "--json", "--depot-local", depot, "--url", URL_GIT, "--vu", "a".repeat(40)]);
    assert.doesNotMatch(readFileSync(join(depot, ".git", "config"), "utf8"), /credential/);
    await assert.rejects(pousser({ depot, url: URL_GIT, arbre: "a", jeton: "j", harnais: async () => Promise.reject(new Error("panne")) }), /panne/);
    assert.doesNotMatch(readFileSync(join(depot, ".git", "config"), "utf8"), /credential/, "même en panne");
  }));

test("la sortie du paquet : les états du contrat, son erreur, l'illisible", () => {
  assert.deepEqual(lireResultat('bruit\n{"etat":"refuse","raison":"public"}\n', 1), { etat: "refuse", raison: "public" });
  assert.deepEqual(lireResultat('{"etat":"refuse","raison":"public","pousse":false}', 1), { etat: "refuse", raison: "public", pousse: false });
  assert.deepEqual(lireResultat('{"erreur":"dépôt local absent"}', 1), { etat: "erreur", raison: "dépôt local absent" });
  for (const x of ["", "bruit", '{"etat":"autre"}']) assert.match(lireResultat(x, 1).raison!, /rien rendu de lisible \(code 1\)/);
});

// ── le déroulé ────────────────────────────────────────────────────────────

const APP: App = { id: 77, slug: "hud-sauvegarde-abc", client_id: "Iv23client", owner: "moi" };
const DEPOT: Depot = { id: 900, full_name: "moi/memoires" };
const CONTENU: Contenu = { commit: "c".repeat(40), arbre: "a".repeat(40), fichiers: ["atelier/A/CLAUDE.md", "sauvegarde.json"], agents: [{ cle: "A", nom: "Alpha", fichiers: 1 }] };

type Monde = {
  reglage?: Reglage;
  contenus?: (Contenu | null)[];
  codes?: (Code | "inactif")[];
  jetons?: (Jetons | "expire" | "refuse" | "jamais")[];
  portees?: Awaited<ReturnType<Github["portee"]>>[];
  tete?: string | null;
  /** La tête du dépôt distant, à chaque lecture ; une erreur : GitHub ne répond pas. */
  tetes?: (string | null | Error)[];
  choix?: string[];
  tentes?: string[];
  sansReponse?: boolean;
  /** `jamais` : l'humain ne crée pas l'app, la fenêtre attend. */
  creation?: "jamais";
  preparer?: string | null;
  dernier?: { commit: string; url: string } | null;
  paquet?: ResultatPaquet | Error;
  /** Le paquet du poste ne peut pas faire cet envoi : pourquoi. */
  vieux?: string;
  revoque?: boolean;
  /** Ce que l'humain colle, dans l'ordre. */
  colle?: string[];
  identites?: Awaited<ReturnType<Github["identifier"]>>[];
};
const code = (c = "WDJB-MJHT"): Code => ({ appareil: "D", code: c, intervalle: 5, duree: 900 });
const suivant = <T>(l: T[]): T => (l.length > 1 ? l.shift()! : l[0]!);

/** Joue le parcours : à chaque écran, `clics` dit quel bouton l'humain presse (`x` ferme la fenêtre). */
async function jouer(m: Monde, clics: Record<string, string | string[]>) {
  const ecrans: Ecran[] = [];
  const traces: Omit<Trace, "quand">[] = [];
  const ouvertes: string[] = [];
  const pousses: string[][] = [];
  const revoques: Jetons[] = [];
  const reglages: Reglage[] = [];
  /** Les gestes qui comptent, dans l'ordre où ils arrivent. */
  const ordre: string[] = [];
  const tetesLues: (string | null)[] = [];
  const tetes = [...(m.tetes ?? [m.tete ?? null])];
  const ferme = new AbortController();
  const contenus = [...(m.contenus ?? [CONTENU])];
  const codes = [...(m.codes ?? [code()])];
  const jetons = [...(m.jetons ?? [{ acces: "ghu_a", renouvellement: "ghr_a" }])];
  const identites = [...(m.identites ?? [{ ok: true as const, app: APP }])];
  const colle = [...(m.colle ?? [""])];
  const portees = [...(m.portees ?? [{ ok: true as const, depot: DEPOT }])];
  const reste = Object.fromEntries(Object.entries(clics).map(([k, v]) => [k, Array.isArray(v) ? [...v] : [v]]));
  const github = {
    creerApp: async (ouvrir: (u: string) => void, s: AbortSignal) => (ouvrir("local"), m.creation === "jamais" ? new Promise<never>((_, ko) => s.addEventListener("abort", () => ko(new Error("abandonnée")))) : APP),
    demanderCode: async () => suivant(codes),
    attendreJetons: async (_a: App, _c: Code, s: AbortSignal) => {
      const j = suivant(jetons);
      return j === "jamais" ? new Promise<never>((_, ko) => s.addEventListener("abort", () => ko(new Error("abandonné")))) : j;
    },
    identifier: async () => suivant(identites),
    portee: async () => suivant(portees),
    teteDistante: async () => {
      ordre.push("tete");
      const t = suivant(tetes);
      if (t instanceof Error) throw t;
      return t;
    },
    revoquer: async (_a: App, j: Jetons) => (ordre.push("revoquer"), revoques.push(j), m.revoque ?? true),
  } as unknown as Github;
  const deps: Deps = {
    github,
    ouvrir: (u) => void ouvertes.push(u),
    lireReglage: () => m.reglage ?? { app: APP, depot: DEPOT },
    ecrireReglage: (r) => void reglages.push(structuredClone(r)),
    tracer: (t) => void traces.push(t),
    paquetRefuse: () => m.vieux ?? null,
    lireContenu: async () => suivant(contenus),
    lireChoix: () => m.choix ?? ["A"],
    dernierEnvoye: () => m.dernier ?? null,
    lireTentes: () => m.tentes ?? [],
    noterTente: (_u, c) => void ordre.push("noter " + c.slice(0, 1)),
    sansReponse: () => m.sansReponse ?? false,
    preparer: async (t) => (ordre.push("preparer"), tetesLues.push(t), m.preparer ?? null),
    pousser: async (url, arbre, jeton) => {
      ordre.push("pousser");
      pousses.push([url, arbre, jeton]);
      if (m.paquet instanceof Error) throw m.paquet;
      return m.paquet ?? { etat: "ok", raison: null };
    },
    fenetre: {
      signal: ferme.signal,
      montrer: (e) => void ecrans.push(e),
      saisie: () => suivant(colle),
      finir: async () => {},
      clic: (arret) =>
        new Promise((ok, ko) => {
          const s = arret ? AbortSignal.any([ferme.signal, arret]) : ferme.signal;
          if (s.aborted) return ko(new Error("fermée"));
          s.addEventListener("abort", () => ko(new Error("fermée")), { once: true });
          const e = ecrans.at(-1)!;
          const id = reste[e.titre]?.shift();
          if (id === "x") return ferme.abort();
          if (id === undefined) return; // personne ne clique
          assert.ok(e.boutons?.some((b) => b.id === id), `« ${e.titre} » n'a pas de bouton ${id}`);
          setImmediate(() => ok(id));
        }),
    },
  };
  await parcours(deps);
  return { ecrans, titres: ecrans.map((e) => e.titre), traces, ouvertes, pousses, revoques, reglages, ordre, tetesLues, fin: ecrans.at(-1)! };
}

test("un envoi de tous les jours : un clic, un code, envoyé, les deux jetons éteints", async () => {
  const r = await jouer({ dernier: { commit: "b".repeat(40), url: URL_GIT }, tete: "b".repeat(40) }, { "Envoie la sauvegarde": "code", "Tape ce code sur GitHub": "ouvrir" });
  assert.deepEqual(r.pousses, [[URL_GIT, CONTENU.arbre, "ghu_a"]]);
  assert.deepEqual(r.revoques, [{ acces: "ghu_a", renouvellement: "ghr_a" }]);
  assert.equal(r.fin.titre, "C'est envoyé");
  assert.match(r.fin.texte!.join(" "), /accès est retiré/);
  assert.deepEqual(r.traces.at(-1), { etat: "ok", raison: null, depot: "moi/memoires", jeton: true, revoque: true });
  assert.equal(r.traces[0]!.revoque, null, "tant que le jeton vit, la trace le dit : un arrêt brutal se voit");
  const ec = r.ecrans.find((e) => e.code)!;
  assert.equal(ec.code, "WDJB-MJHT");
  assert.equal(ec.garde, GARDE_CODE);
  assert.deepEqual(ec.faits, [["Dépôt", "moi/memoires"], ["Compte", "moi"], ["Ce qui part", "2 fichiers"], ["Empreinte", "aaaaaaaaaaaa"]]);
  assert.deepEqual(r.ecrans.find((e) => e.titre === "Envoie la sauvegarde")!.faits![2], ["Agents", "Alpha"], "qui part se lit avant le code, sans rien déplier");
  assert.deepEqual(r.fin.faits, [["Agents", "Alpha"], ["Ce qui est parti", "2 fichiers"], ["Empreinte", "aaaaaaaaaaaa"]]);
  assert.match(r.fin.texte!.join(" "), /GitHub peut t.écrire/, "GitHub peut écrire à chaque accès retiré : dit d'avance");
  assert.deepEqual(r.ordre, ["tete", "noter c", "pousser", "revoquer"], "le commit est noté avant la poussée");
  // Le code ne sort pas de son écran ; les jetons ne sont nulle part.
  assert.ok(!JSON.stringify([r.traces, r.reglages, r.ouvertes]).includes("WDJB"));
  assert.ok(!/gh[ur]_/.test(JSON.stringify([r.ecrans, r.traces, r.reglages])));
});

test("la première fois : créer l'app, cocher la case, choisir le dépôt, le confirmer, puis envoyer", async () => {
  const r = await jouer(
    { reglage: { app: null, depot: null }, codes: ["inactif", code()], portees: [{ ok: false, raison: "Il reste à choisir le dépôt.", ouvrir: "https://github.com/apps/x/installations/new" }, { ok: true, depot: DEPOT }] },
    { "Relie HUD à GitHub": "creer", "Coche une case sur GitHub": ["ouvrir", "fait"], "Choisis un seul dépôt privé": ["ouvrir", "fait"], "C'est bien ce dépôt ?": "envoyer" },
  );
  assert.deepEqual(r.ouvertes, ["local", "https://github.com/settings/apps/hud-sauvegarde-abc", "https://github.com/apps/x/installations/new"]);
  assert.deepEqual(r.reglages, [{ app: APP, depot: null }, { app: APP, depot: DEPOT }]);
  assert.equal(r.pousses.length, 1);
  assert.equal(r.fin.titre, "C'est envoyé");
});

const NEUF: Reglage = { app: null, depot: null };
const MIEN = "Iv23liAbCdEfGhIjKlMn";

test("reprendre une app déjà créée : l'identifiant collé, un code, l'app gardée, puis l'envoi", async () => {
  const r = await jouer(
    { reglage: NEUF, colle: ["0123456789abcdef0123456789abcdef01234567", MIEN], codes: ["inactif", code()], identites: [{ ok: false, raison: "Pas installée.", ouvrir: null, installer: true }, { ok: true, app: APP }] },
    { "Relie HUD à GitHub": "existante", "Reprends ton app": ["ouvrir", "reprendre", "reprendre"], "Coche une case sur GitHub": ["ouvrir", "fait"], "Installe ton app": ["ouvrir", "fait"], "C'est bien ce dépôt ?": "envoyer" },
  );
  assert.deepEqual(r.ouvertes, ["https://github.com/settings/apps", "https://github.com/settings/apps", "https://github.com/settings/apps"]);
  assert.match(r.ecrans.filter((e) => e.titre === "Reprends ton app").at(-1)!.garde!, /Ne colle jamais un secret/);
  assert.deepEqual(r.reglages, [{ app: APP, depot: null }, { app: APP, depot: DEPOT }]);
  assert.equal(r.fin.titre, "C'est envoyé");
  assert.equal(r.revoques.length, 1);
  assert.ok(!JSON.stringify([r.ecrans, r.traces, r.reglages]).includes("0123456789abcdef0123"), "ce qui a été collé par erreur ne ressort nulle part");
});

test("reprendre sans rien à envoyer : l'accès ouvert pour reconnaître l'app est retiré aussitôt, ou dit", async () => {
  const seul: Monde = { reglage: NEUF, contenus: [null], choix: [], colle: [MIEN] };
  const clics = { "Relie HUD à GitHub": "existante", "Reprends ton app": "reprendre" };
  const r = await jouer(seul, clics);
  assert.equal(r.fin.titre, "HUD est relié à GitHub");
  assert.equal(r.revoques.length, 1);
  assert.deepEqual(r.traces.map((t) => t.revoque), [null, true]);
  assert.equal(r.pousses.length, 0);
  const reste = await jouer({ ...seul, revoque: false }, { ...clics, "HUD est relié à GitHub": ["ouvrir", "fermer"] });
  assert.match(reste.ecrans.find((e) => e.titre === "HUD est relié à GitHub")!.garde!, /pas confirmé la fin de l'accès/);
  assert.ok(reste.ouvertes.includes("https://github.com/settings/apps/authorizations"));
  assert.equal(reste.traces.at(-1)!.revoque, false);
});

test("l'app d'un autre : rien n'est gardé, rien ne part, l'accès meurt", async () => {
  const r = await jouer({ reglage: NEUF, colle: [MIEN], identites: [{ ok: false, raison: "« x » n'est pas une app de ton compte moi.", ouvrir: null }] }, { "Relie HUD à GitHub": "existante", "Reprends ton app": "reprendre" });
  assert.deepEqual([r.reglages.length, r.pousses.length, r.revoques.length], [0, 0, 1]);
  assert.equal(r.fin.titre, "Rien n'est parti");
});

test("pendant l'attente de GitHub, passer à son app arrête la création ; « Retour » y ramène", async () => {
  const r = await jouer({ reglage: NEUF, creation: "jamais", colle: [MIEN] }, { "Relie HUD à GitHub": ["creer", "existante", "existante"], "Reprends ton app": ["retour", "reprendre"], "C'est bien ce dépôt ?": "envoyer" });
  assert.equal(r.fin.titre, "C'est envoyé");
  assert.match(r.ecrans.find((e) => e.boutons?.some((b) => b.texte === "Rouvrir GitHub"))!.texte!.join(" "), /nom est déjà pris/);
});

test("un droit de trop ou en moins : la fenêtre dit lequel régler, puis relit", async () => {
  const r = await jouer({ portees: [{ ok: false, raison: "Le droit ne va pas.", ouvrir: "https://github.com/settings/apps/x/permissions", droits: true }, { ok: true, depot: DEPOT }] }, { "Envoie la sauvegarde": "code", "Règle le droit de ton app": ["ouvrir", "fait"] });
  assert.match(r.ecrans.find((e) => e.titre === "Règle le droit de ton app")!.etapes![0]!, /Read and write/);
  assert.equal(r.fin.titre, "C'est envoyé");
});

test("un autre dépôt que la dernière fois : dit, et rien ne part sans un second accord", async () => {
  const autre = { ok: true as const, depot: { id: 901, full_name: "moi/autre" } };
  const r = await jouer({ portees: [autre] }, { "Envoie la sauvegarde": "code", "Le dépôt a changé": "annuler" });
  assert.match(r.ecrans.find((e) => e.titre === "Le dépôt a changé")!.texte!.join(" "), /moi\/memoires/);
  assert.equal(r.pousses.length, 0);
  assert.equal(r.revoques.length, 1, "annulé, mais le jeton meurt quand même");
  assert.deepEqual(r.reglages, [], "le dépôt refusé n'est pas gardé");
  assert.equal(r.traces.at(-1)!.etat, "abandonne");
});

test("rien ne part, et le jeton meurt : quelqu'un d'autre a écrit, contenu changé, portée refusée, panne", async () => {
  const cas: [string, Monde, RegExp, number][] = [
    ["autre auteur", { tete: "e".repeat(40), dernier: { commit: "b".repeat(40), url: URL_GIT } }, /Quelqu'un d'autre/, 0],
    ["contenu changé", { contenus: [CONTENU, { ...CONTENU, arbre: "f".repeat(40) }] }, /a changé pendant l'envoi/, 0],
    ["portée refusée", { portees: [{ ok: false, raison: "validé par le compte autre", ouvrir: null }] }, /compte autre/, 0],
    ["panne du paquet", { paquet: new Error("python absent") }, /[Pp]ython absent/, 1],
    ["refus du paquet", { paquet: { etat: "refuse", raison: "le dépôt distant est public" } }, /public/, 1],
  ];
  for (const [nom, m, dit, pousses] of cas) {
    const r = await jouer(m, { "Envoie la sauvegarde": "code", "Rien n'est parti": "fermer" });
    assert.equal(r.pousses.length, pousses, nom);
    assert.equal(r.revoques.length, 1, nom);
    assert.equal(r.fin.titre, "Rien n'est parti", nom);
    assert.match(r.fin.texte!.join(" "), dit, nom);
  }
});

test("fermer la fenêtre arrête tout : avant le code rien n'est demandé, pendant le code non plus, après le jeton il meurt", async () => {
  const avant = await jouer({}, { "Envoie la sauvegarde": "x" });
  assert.equal(avant.revoques.length + avant.pousses.length, 0);
  assert.deepEqual(avant.traces.at(-1), { etat: "abandonne", raison: null, depot: "moi/memoires", jeton: false, revoque: null });
  const pendant = await jouer({ jetons: ["jamais"] }, { "Envoie la sauvegarde": "code", "Tape ce code sur GitHub": "annuler" });
  assert.equal(pendant.traces.at(-1)!.etat, "abandonne");
  assert.equal(pendant.pousses.length, 0);
  const apres = await jouer({ reglage: { app: APP, depot: null } }, { "Envoie la sauvegarde": "code", "C'est bien ce dépôt ?": "x" });
  assert.equal(apres.pousses.length, 0);
  assert.equal(apres.revoques.length, 1);
});

test("un code expiré ou refusé : on en redemande un, sans rien perdre", async () => {
  const r = await jouer({ codes: [code("AAAA-AAAA"), code("BBBB-BBBB")], jetons: ["expire", { acces: "ghu_b", renouvellement: null }] }, { "Envoie la sauvegarde": "code", "Le code a expiré": "code" });
  assert.deepEqual(r.ecrans.flatMap((e) => (e.code ? [e.code] : [])), ["AAAA-AAAA", "BBBB-BBBB"]);
  assert.equal(r.fin.titre, "C'est envoyé");
});

test("fin du jeton pas confirmée : dite sur l'écran et dans la trace, avec le lien pour la faire à la main", async () => {
  const r = await jouer({ revoque: false }, { "Envoie la sauvegarde": "code", "C'est envoyé": ["ouvrir", "fermer"] });
  assert.match(r.fin.garde!, /n'a pas confirmé/);
  assert.doesNotMatch(r.fin.texte!.join(" "), /est retiré/);
  assert.deepEqual(r.ouvertes, ["https://github.com/settings/apps/authorizations"]);
  assert.equal(r.traces.at(-1)!.revoque, false);
});

test("rien de préparé : dit, sans rien demander à GitHub ; pas encore relié, on relie sans ouvrir d'accès", async () => {
  const r = await jouer({ contenus: [null] }, {});
  assert.deepEqual(r.titres, ["Rien n'est parti"]);
  assert.match(r.fin.texte![0]!, /choisis les agents/);
  const n = await jouer({ contenus: [null], reglage: { app: null, depot: null }, codes: ["inactif", code()] }, { "Relie HUD à GitHub": "creer", "Coche une case sur GitHub": "fait" });
  assert.equal(n.fin.titre, "HUD est relié à GitHub");
  assert.deepEqual(n.reglages, [{ app: APP, depot: null }]);
  assert.equal(n.revoques.length + n.pousses.length + n.ecrans.filter((e) => e.code).length, 0);
  // Une vieille préparation qui ne suit plus le choix n'empêche pas de se connecter, et ne se propose pas.
  const v = await jouer({ choix: ["B"], reglage: { app: null, depot: null } }, { "Relie HUD à GitHub": "creer" });
  assert.equal(v.fin.titre, "HUD est relié à GitHub");
  assert.ok(!JSON.stringify(v.ecrans).includes("Alpha"));
});

// ── ce qui part est ce qui est coché ──────────────────────────────────────

test("les agents se nomment d'après ce que le commit contient ; un dossier inconnu se montre par son chemin", () => {
  const m = JSON.stringify({ unites: { compte: { nom: "Compte" }, Projet: { nom: "Projet" }, "Projet/QA": { nom: "QA" }, "Autre/QA": { nom: "QA" } } });
  const a = agentsDe(["compte/x.md", "atelier/Projet/x.md", "atelier/Projet/QA/a.md", "atelier/Projet/QA/b.md", "atelier/Autre/QA/a.md", "atelier/Cache/z/s.md", "depose.txt", "sauvegarde.json"], m);
  assert.deepEqual(a.map((x) => [x.cle, x.nom, x.fichiers]), [
    [null, "atelier/Cache", 1],
    ["compte", "Compte", 1],
    [null, "depose.txt", 1],
    ["Projet", "Projet", 1],
    ["Projet/QA", "QA", 2],
    ["Autre/QA", "QA", 1],
  ]);
  assert.equal(nommer(a.filter((x) => x.nom === "QA")), "QA (Projet/QA), QA (Autre/QA)", "deux agents du même nom se distinguent");
  assert.deepEqual(horsChoix(a, ["compte", "Projet", "Projet/QA", "Autre/QA"]), ["atelier/Cache", "depose.txt"]);
  assert.deepEqual(agentsDe(["atelier/A/x.md"], "illisible"), [{ cle: null, nom: "atelier/A", fichiers: 1 }]);
});

test("un agent décoché resté dans le dépôt local : l'envoi s'arrête avant tout code et le nomme", () =>
  avecDepot(async (depot) => {
    for (const x of ["A", "B"]) {
      mkdirSync(join(depot, "atelier", x), { recursive: true });
      writeFileSync(join(depot, "atelier", x, "x.md"), x);
    }
    writeFileSync(join(depot, "sauvegarde.json"), JSON.stringify({ format: 1, unites: { A: { nom: "Alpha" }, B: { nom: "Beta" } } }));
    git(depot, "rm", "-q", "é tat.md");
    git(depot, "add", "-A");
    git(depot, "-c", "user.name=x", "-c", "user.email=x@example.invalid", "commit", "-q", "-m", "s");
    const contenu = (await lireContenu(depot))!;
    assert.deepEqual(contenu.agents.map((a) => a.nom), ["Alpha", "Beta"]);
    const r = await jouer({ contenus: [contenu], choix: ["A"] }, {});
    assert.deepEqual(r.titres, ["Rien n'est parti"]);
    assert.match(r.fin.texte![0]!, /^Un agent partirait sans être coché : Beta\./);
    assert.equal(r.revoques.length + r.pousses.length, 0);
    assert.equal((await jouer({ contenus: [contenu], choix: ["A", "B"] }, { "Envoie la sauvegarde": "code" })).fin.titre, "C'est envoyé");
  }));

test("tout décoché : la préparation d'avant n'est pas proposée ; décoché pendant l'envoi, rien ne part", async () => {
  const r = await jouer({ choix: [] }, {});
  assert.match(r.fin.texte![0]!, /Rien n'est préparé/);
  let lu = 0;
  const m: Monde = {};
  Object.defineProperty(m, "choix", { get: () => (lu++ < 2 ? ["A"] : []) });
  const n = await jouer(m, { "Envoie la sauvegarde": "code" });
  assert.equal(n.pousses.length, 0);
  assert.match(n.fin.texte![0]!, /sans être coché/);
  assert.equal(n.revoques.length, 1);
});

// ── une réponse perdue n'est pas un envoi perdu ───────────────────────────

test("la réponse se perd mais GitHub a le commit : c'est envoyé, et c'est relu avant de retirer l'accès", async () => {
  for (const paquet of [{ etat: "en_retard", raison: "pas de réponse" } as const, new Error("python tué")]) {
    const r = await jouer({ paquet, tetes: [null, CONTENU.commit] }, { "Envoie la sauvegarde": "code" });
    assert.equal(r.fin.titre, "C'est envoyé");
    assert.deepEqual(r.ordre, ["tete", "noter c", "pousser", "tete", "revoquer"]);
    assert.equal(r.traces.at(-1)!.etat, "ok");
  }
});

test("GitHub ne répond pas non plus à la relecture : le doute est dit, jamais « rien n'est parti »", async () => {
  const r = await jouer({ paquet: { etat: "en_retard", raison: "pas de réponse" }, tetes: [null, new Error("coupé")] }, { "Envoie la sauvegarde": "code" });
  assert.equal(r.fin.titre, "GitHub n'a pas répondu");
  assert.match(r.fin.texte!.join(" "), /On ne sait pas encore/);
  assert.equal(r.traces.at(-1)!.etat, "en_retard");
  const sur = await jouer({ paquet: { etat: "en_retard", raison: "pas de réponse" } }, { "Envoie la sauvegarde": "code" });
  assert.match(sur.fin.titre, /^Pas envoyé/, "relu, et le commit n'y est pas");
  const refus = await jouer({ paquet: { etat: "refuse", raison: "public", pousse: false }, tetes: [null, new Error("coupé")] }, { "Envoie la sauvegarde": "code" });
  assert.equal(refus.fin.titre, "Rien n'est parti", "arrêté avant la poussée : c'est sûr");
});

test("la connexion coupée passe pour un refus : sans relecture c'est un doute, avec elle c'est la vérité", async () => {
  // Ce que git dit quand le serveur a tout reçu puis coupe.
  const raison = "RPC failed; curl 52 Empty reply from server : the remote end hung up unexpectedly";
  for (const paquet of [{ etat: "refuse", raison } as const, { etat: "refuse", raison, pousse: true } as const, { etat: "a_voir", raison } as const]) {
    const r = await jouer({ paquet, tetes: [null, new Error("coupé")] }, { "Envoie la sauvegarde": "code" });
    assert.equal(r.fin.titre, "GitHub n'a pas répondu");
    assert.equal(r.traces.at(-1)!.etat, "en_retard");
    const relu = await jouer({ paquet, tetes: [null, CONTENU.commit] }, { "Envoie la sauvegarde": "code" });
    assert.equal(relu.fin.titre, "C'est envoyé");
    const absent = await jouer({ paquet, tetes: [null, null] }, { "Envoie la sauvegarde": "code" });
    assert.equal(absent.fin.titre, "Rien n'est parti");
  }
});

test("le doute du paquet, une fois GitHub relu : levé, et la page ne dit pas « à relire »", async () => {
  const paquet = { etat: "en_retard", raison: "connexion coupée par le distant : arrivé ou non, à relire (RPC failed)", pousse: true } as const;
  const absent = await jouer({ paquet, tetes: [null, null] }, { "Envoie la sauvegarde": "code" });
  assert.equal(absent.fin.titre, "Pas envoyé, GitHub ne répond pas");
  assert.equal(absent.fin.texte![0], "Connexion coupée par GitHub (RPC failed).");
  assert.doesNotMatch(absent.traces.at(-1)!.raison!, /à relire/);
  const doute = await jouer({ paquet, tetes: [null, new Error("coupé")] }, { "Envoie la sauvegarde": "code" });
  assert.equal(doute.fin.titre, "GitHub n'a pas répondu");
});

test("un paquet trop ancien : refusé avant tout code, et dit ; rien ne part", async () => {
  for (const reglage of [{ app: APP, depot: DEPOT }, { app: null, depot: null }]) {
    const r = await jouer({ vieux: "Le harnais de ce poste est trop ancien.", reglage }, {});
    assert.deepEqual(r.titres, ["Rien n'est parti"]);
    assert.match(r.fin.texte!.join(" "), /trop ancien/);
    assert.equal(r.pousses.length + r.ordre.length + r.ouvertes.length + r.revoques.length, 0);
  }
  const dir = mkdtempSync(join(tmpdir(), "hud-paquet-"));
  try {
    mkdirSync(join(dir, ".claude-plugin"));
    const version = (v: unknown) => (writeFileSync(join(dir, ".claude-plugin", "plugin.json"), JSON.stringify({ version: v })), paquetRefuse(dir));
    for (const v of ["1.3.1", "1.2.9", "0.20.13"]) assert.match(version(v)!, new RegExp(`trop ancien.*${v.replaceAll(".", "\\.")}`));
    for (const v of ["1.3.2", "1.3.10", "2.0.0"]) assert.equal(version(v), null);
    assert.match(version(undefined)!, /version inconnue/);
    assert.match(paquetRefuse(null)!, /introuvable/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("l'envoi d'après reconnaît le commit tenté : il ne bloque plus, et un vrai étranger arrête toujours", async () => {
  const dir = mkdtempSync(join(tmpdir(), "hud-tentes-"));
  try {
    const f = join(dir, "tentes.json");
    assert.deepEqual(lireTentes(f, URL_GIT), []);
    noterTente(f, URL_GIT, "a".repeat(40));
    noterTente(f, URL_GIT, "b".repeat(40));
    assert.deepEqual(lireTentes(f, URL_GIT), ["a".repeat(40), "b".repeat(40)]);
    assert.deepEqual(lireTentes(f, "https://github.com/moi/autre.git"), [], "un autre dépôt n'en profite pas");
    writeFileSync(f, "{coupé");
    assert.deepEqual(lireTentes(f, URL_GIT), []);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  const tete = "b".repeat(40);
  const ok = await jouer({ tete, tentes: [tete] }, { "Envoie la sauvegarde": "code" });
  assert.equal(ok.fin.titre, "C'est envoyé");
  const non = await jouer({ tete: "e".repeat(40), tentes: [tete] }, { "Envoie la sauvegarde": "code", "Rien n'est parti": ["ouvrir", "fermer"] });
  assert.equal(non.pousses.length, 0);
  assert.deepEqual(non.ouvertes, ["https://github.com/moi/memoires"], "le refus mène au dépôt");
});

test("dernier envoi sans réponse : le code d'abord, GitHub relu, la préparation, puis ce qui part est montré", async () => {
  const tete = "b".repeat(40);
  const r = await jouer({ sansReponse: true, tete, tentes: [tete] }, { "Envoie la sauvegarde": "code", "Voici ce qui part": "envoyer" });
  assert.deepEqual(r.ordre, ["tete", "preparer", "noter c", "pousser", "revoquer"]);
  assert.deepEqual(r.tetesLues, [tete]);
  assert.equal(r.ecrans[0]!.fichiers, undefined, "ce qui part n'est pas encore connu : rien n'est prétendu");
  assert.deepEqual(r.ecrans.find((e) => e.titre === "Voici ce qui part")!.faits![2], ["Agents", "Alpha"]);
  assert.equal(r.fin.titre, "C'est envoyé");
  const refuse = await jouer({ sansReponse: true, preparer: "un secret bloque" }, { "Envoie la sauvegarde": "code" });
  assert.equal(refuse.pousses.length, 0);
  assert.match(refuse.fin.texte![0]!, /Un secret bloque/);
  assert.equal(refuse.revoques.length, 1);
});

test("une page à ouvrir : ensuite, « C'est fait » devient le bouton principal, et la page peut se rouvrir", async () => {
  const r = await jouer({ codes: ["inactif", code()] }, { "Envoie la sauvegarde": "code", "Coche une case sur GitHub": ["ouvrir", "ouvrir", "fait"] });
  const b = r.ecrans.filter((e) => e.titre === "Coche une case sur GitHub").map((e) => e.boutons!.map((x) => x.texte + (x.principal ? "*" : "")).join(" "));
  assert.deepEqual(b, ["Ouvrir GitHub* C'est fait Annuler", "C'est fait* Rouvrir GitHub Annuler", "C'est fait* Rouvrir GitHub Annuler"]);
  assert.equal(r.ouvertes.length, 2);
});

test("création de l'app en attente : la page fermée se rouvre à la même adresse, et « Annuler » arrête", async () => {
  const r = await jouer({ creation: "jamais", reglage: { app: null, depot: null } }, { "Relie HUD à GitHub": ["creer", "ouvrir", "ouvrir", "annuler"] });
  assert.deepEqual(r.ouvertes, ["local", "local", "local"]);
  assert.equal(r.fin.occupe, undefined, "c'est à l'humain d'agir : rien ne tourne");
  assert.deepEqual(r.reglages, []);
  assert.equal(r.traces.at(-1)!.etat, "abandonne");
});

test("les raisons du paquet se lisent dans les mots de l'humain, sans se répéter", () => {
  const e = ecranFinal({ etat: "en_retard", raison: "le distant n'a pas répondu en 3 minutes : la sauvegarde reste sur le poste" }, DEPOT);
  assert.deepEqual(e.texte, ["GitHub n'a pas répondu en 3 minutes.", "Rien n'est perdu : la sauvegarde reste sur ce poste."]);
  assert.equal(raisonDite("distant injoignable : la sauvegarde reste sur le poste (x)"), "GitHub est injoignable : la sauvegarde reste sur le poste (x)");
  assert.equal(raisonDite("identification refusée par le distant (403)"), "identification refusée par GitHub (403)");
  assert.equal(raisonDite("il faut relire la tête du dépôt distant"), "il faut relire la tête de GitHub");
});

test("un nom de dépôt ou d'app ne se coupe pas en fin de ligne", () => {
  assert.equal(entier("dans moi/agents-memory."), "dans moi/\u2060agents-\u2060memory.");
  assert.equal(entier("Rien - ni / là"), "Rien - ni / là");
});
