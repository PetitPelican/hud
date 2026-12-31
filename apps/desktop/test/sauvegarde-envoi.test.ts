// L'envoi de la sauvegarde : le dépôt local réglé en entier, l'accès donné à git par un canal à usage compté, le
// déroulé complet, de la première fois à la fin de l'accès, et la clé de l'app gardée sur le poste.
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { generateKeyPairSync } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { connect } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { raisonDite } from "../../../packages/protocol/src/index.ts";
import { ouvrirCanal } from "../src/envoi/canal.ts";
import { CoffreMuet, proteger, reprendre } from "../src/envoi/coffre.ts";
import { agentsDe, type Contenu, dernierEnvoye, distantInattendu, ecrireConfig, envGit, horsChoix, lireContenu, lireTentes, noterTente } from "../src/envoi/depot-local.ts";
import { type App, AppMorte, type Depot, Github, type Lien, Refus } from "../src/envoi/github.ts";
import { assistantGit, ecrireReglage, lireReglage, lireResultat, ouvrirPage, paquetRefuse, pousser } from "../src/envoi/main.ts";
import { entier, lireClic } from "../src/envoi/fenetre.ts";
import { effacerFichierCle, lireFichierCle } from "../src/envoi/fichier-cle.ts";
import { PAGE_PERIMEE_MS, type Deps, type Ecran, ecranFinal, nommer, parcours, type Reglage, type ResultatPaquet, type Trace } from "../src/envoi/parcours.ts";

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

// ── le canal de l'accès ───────────────────────────────────────────────────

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
  const c = await ouvrirCanal("ghs_secret");
  assert.ok(!Object.values(c.env).some((v) => v.includes("ghs_")), "le jeton n'est pas dans l'environnement");
  assert.equal(await demander(c.env, "get", "evil.example"), "");
  assert.equal(await demander(c.env, "get", "github.com", "http"), "");
  assert.equal(await demander(c.env, "store"), "");
  assert.equal(await demander({ ...c.env, HUD_CANAL_CLE: "0".repeat(64) }), "", "une mauvaise clé ne consomme rien");
  assert.equal(await demander(c.env), "username=x-access-token\npassword=ghs_secret\n");
  assert.equal(await demander(c.env), "username=x-access-token\npassword=ghs_secret\n");
  assert.equal(await demander(c.env), "", "la troisième n'a rien");
  await c.fermer();
  await assert.rejects(new Promise((ok, ko) => connect(c.env.HUD_CANAL).on("connect", ok).on("error", ko)));
});

test("pousser : le vrai git reçoit le jeton par l'assistant réglé ; après, ni canal ni réglage", () =>
  avecDepot(async (depot) => {
    let vu = "";
    let args: string[] = [];
    const r = await pousser({
      depot, url: URL_GIT, arbre: "a".repeat(40), jeton: "ghs_secret",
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
    assert.match(vu, /password=ghs_secret/);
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
/** Des témoins : ni une vraie clé, ni un vrai accès. Aucun ne doit ressortir du parcours. */
const CLE = "CLE-TEMOIN-DE-L-APP";
const ACCES = "ghs_temoin_envoi";
const RELIE: Reglage = { app: APP, cle: CLE, depot: DEPOT };
const NEUF: Reglage = { app: null, cle: null, depot: null };

const OK: Lien = { ok: true, depot: DEPOT, installation: 5 };
const AUTRE: Lien = { ok: true, depot: { id: 901, full_name: "moi/autre" }, installation: 5 };
const ABSENTE: Lien = { ok: false, raison: "Il reste à choisir le dépôt privé où partira la sauvegarde.", ouvrir: "https://github.com/apps/x/installations/new", absente: true };
const nonLie = (raison: string, o: Partial<Extract<Lien, { ok: false }>> = {}): Lien => ({ ok: false, raison, ouvrir: "https://github.com/settings/installations/5", ...o });

type Monde = {
  reglage?: Reglage;
  contenus?: (Contenu | null)[];
  /** Ce que GitHub dit du lien, à chaque regard ; ou d'après les pages déjà ouvertes par l'humain. */
  liens?: (Lien | Error)[] | ((ouvertes: string[]) => Lien);
  tete?: string | null;
  /** La tête du dépôt distant, à chaque lecture ; une erreur : GitHub ne répond pas. */
  tetes?: (string | null | Error)[];
  choix?: string[];
  tentes?: string[];
  sansReponse?: boolean;
  /** `jamais` : l'humain ne crée pas l'app, la fenêtre attend. */
  creation?: "jamais" | Error;
  /** Combien de fois la page de GitHub expire sous les yeux de l'humain. */
  perimees?: number;
  /** L'accès d'envoi que GitHub refuse d'ouvrir. */
  ouverture?: Error;
  preparer?: string | null;
  dernier?: { commit: string; url: string } | null;
  paquet?: ResultatPaquet | Error;
  /** Ce qui a changé sur le dépôt, relu juste avant la poussée. */
  bouge?: { raison: string; ouvrir: string | null } | Error;
  /** Le paquet du poste ne peut pas faire cet envoi : pourquoi. */
  vieux?: string;
  revoque?: boolean;
  /** L'humain ferme la fenêtre pendant que la clé se chiffre. */
  fermeEnEcrivant?: boolean;
  /** Ce que la fenêtre rend à chaque choix de fichier : le numéro écrit et le chemin. */
  saisies?: { id: string; chemin: string }[];
  /** Ce que porte le fichier choisi ; `null` : pas une clé. */
  fichierCle?: string | null;
  /** Ce que GitHub dit à chaque preuve ; une erreur : refusée. */
  preuves?: (App | Error)[];
  effacement?: boolean;
  /** Windows ne peut pas chiffrer la clé. */
  coffre?: Error;
};
const CHEMIN = "C:\\essai\\app.private-key.pem";
const SAISIE = { id: "77", chemin: CHEMIN };

const suivant = <T>(l: T[]): T => (l.length > 1 ? l.shift()! : l[0]!);

/** Joue le parcours : à chaque écran, `clics` dit quel bouton l'humain presse (`x` ferme la fenêtre). */
async function jouer(m: Monde, clics: Record<string, string | string[]>, github?: Github) {
  const ecrans: Ecran[] = [];
  const traces: Omit<Trace, "quand">[] = [];
  const ouvertes: string[] = [];
  const pousses: string[][] = [];
  const revoques: string[] = [];
  const ouverts: [number, Depot][] = [];
  const reglages: Reglage[] = [];
  /** Les gestes qui comptent, dans l'ordre où ils arrivent. */
  const ordre: string[] = [];
  const tetesLues: (string | null)[] = [];
  const tetes = [...(m.tetes ?? [m.tete ?? null])];
  const ferme = new AbortController();
  const contenus = [...(m.contenus ?? [CONTENU])];
  const liens = Array.isArray(m.liens) ? [...m.liens] : null;
  let regards = 0;
  let perimees = m.perimees ?? 0;
  const reste = Object.fromEntries(Object.entries(clics).map(([k, v]) => [k, Array.isArray(v) ? [...v] : [v]]));
  const preuves = [...(m.preuves ?? [APP])];
  const saisies = [...(m.saisies ?? [SAISIE])];
  let saisie: { id: string; chemin: string } | null = null;
  const prouves: [number, string][] = [];
  const faux = {
    reprendreApp: async (id: number, cle: string) => {
      // Comme le vrai, essayé à part : sans numéro ou sans clé lisible, rien n'est demandé à GitHub.
      if (!id) throw new Refus("Écris d'abord l'App ID.");
      if (!cle) throw new Refus("Ce fichier ne porte pas une clé d'app lisible.");
      ordre.push("prouver");
      prouves.push([id, cle]);
      const p = suivant(preuves);
      if (p instanceof Error) throw p;
      return p;
    },
    creerApp: async (ouvrir: (u: string) => void, s: AbortSignal) => {
      ouvrir("local");
      if (m.creation instanceof Error) throw m.creation;
      if (m.creation === "jamais") return new Promise<never>((_, ko) => s.addEventListener("abort", () => ko(new Error("abandonnée"))));
      return { app: APP, cle: CLE };
    },
    lien: async () => {
      regards++;
      if (typeof m.liens === "function") return m.liens(ouvertes);
      const l = liens ? suivant(liens) : OK;
      if (l instanceof Error) throw l;
      return l;
    },
    ouvrirAcces: async (_a: App, _c: string, installation: number, depot: Depot) => {
      if (m.ouverture) throw m.ouverture;
      ordre.push("ouvrir");
      ouverts.push([installation, depot]);
      return ACCES;
    },
    teteDistante: async () => {
      ordre.push("tete");
      const t = suivant(tetes);
      if (t instanceof Error) throw t;
      return t;
    },
    changeDepuis: async (_a: App, _d: Depot, _i: number, j: string) => {
      assert.equal(j, ACCES, "relu par l'accès déjà ouvert");
      ordre.push("relire");
      if (m.bouge instanceof Error) throw m.bouge;
      return m.bouge ?? null;
    },
    revoquer: async (j: string) => (ordre.push("revoquer"), revoques.push(j), m.revoque ?? true),
  } as unknown as Github;

  // Comme dans la vraie fenêtre : un clic vaut pour l'écran montré à cet instant, même montré après qu'on l'attende.
  let attente: ((id: string) => void) | null = null;
  /** L'écran que l'humain regarde sans cliquer (« - »). */
  let laisse: Ecran | null = null;
  const jouerClic = () =>
    void setImmediate(() => {
      const e = ecrans.at(-1);
      if (!attente || !e || e === laisse) return;
      const id = reste[e.titre]?.shift();
      if (id === undefined) return; // personne ne clique
      if (id === "-") return void (laisse = e);
      if (id === "x") return ferme.abort();
      assert.ok(e.boutons?.some((b) => b.id === id), `« ${e.titre} » n'a pas de bouton ${id}`);
      if (e.boutons!.find((b) => b.id === id)!.saisie) saisie = suivant(saisies);
      const ok = attente;
      attente = null;
      ok(id);
    });
  const deps: Deps = {
    github: github ?? faux,
    ouvrir: (u) => void ouvertes.push(u),
    lireReglage: async () => m.reglage ?? RELIE,
    lireFichierCle: (chemin) => (ordre.push("lire " + chemin), m.fichierCle === undefined ? CLE : m.fichierCle),
    effacerFichierCle: (chemin, cle) => {
      assert.equal(cle, CLE);
      ordre.push("effacer " + chemin);
      return m.effacement ?? true;
    },
    ecrireReglage: async (r) => {
      if (m.coffre) throw m.coffre;
      if (m.saisies) ordre.push("garder");
      reglages.push(structuredClone(r));
      if (m.fermeEnEcrivant) ferme.abort();
    },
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
    dormir: (ms, s) =>
      new Promise<void>((ok, ko) => {
        // Le délai de la page de GitHub ne passe que si l'essai le demande.
        if (ms === PAGE_PERIMEE_MS && perimees-- <= 0) return void s?.addEventListener("abort", () => ko(new Error("abandonné")), { once: true });
        setImmediate(() => (s?.aborted ? ko(new Error("abandonné")) : ok()));
      }),
    fenetre: {
      signal: ferme.signal,
      montrer: (e) => {
        ecrans.push(e);
        jouerClic();
      },
      finir: async () => {},
      saisie: () => saisie,
      clic: (arret) =>
        new Promise((ok, ko) => {
          const s = arret ? AbortSignal.any([ferme.signal, arret]) : ferme.signal;
          if (s.aborted) return ko(new Error("fermée"));
          const stop = () => ((attente = null), ko(new Error("fermée")));
          s.addEventListener("abort", stop, { once: true });
          attente = (id) => (s.removeEventListener("abort", stop), ok(id));
          jouerClic();
        }),
    },
  };
  await parcours(deps);
  // Quoi qu'il se soit passé : ni la clé ni un accès sur un écran, dans un compte rendu ou dans une adresse.
  assert.doesNotMatch(JSON.stringify([ecrans, traces, ouvertes]), /CLE-TEMOIN|gh[a-z]_|PRIVATE KEY/);
  return { ecrans, titres: ecrans.map((e) => e.titre), traces, ouvertes, pousses, revoques, ouverts, reglages, ordre, tetesLues, regards, prouves, fin: ecrans.at(-1)! };
}
const boutons = (e: Ecran) => e.boutons!.map((x) => x.texte + (x.principal ? "*" : "")).join(" | ");

test("un envoi de tous les jours : un clic, envoyé, l'accès retiré", async () => {
  const r = await jouer({ dernier: { commit: "b".repeat(40), url: URL_GIT }, tete: "b".repeat(40) }, { "Envoie la sauvegarde": "envoyer" });
  assert.deepEqual(r.pousses, [[URL_GIT, CONTENU.arbre, ACCES]]);
  assert.deepEqual(r.ouverts, [[5, DEPOT]], "un accès, pour ce dépôt");
  assert.deepEqual(r.revoques, [ACCES]);
  assert.equal(r.fin.titre, "C'est envoyé");
  assert.match(r.fin.texte!.join(" "), /accès est retiré/);
  assert.deepEqual(r.traces.at(-1), { etat: "ok", raison: null, depot: "moi/memoires", jeton: true, revoque: true });
  assert.equal(r.traces[0]!.revoque, null, "tant que l'accès vit, la trace le dit : un arrêt brutal se voit");
  const premier = r.ecrans[0]!;
  assert.equal(premier.titre, "Envoie la sauvegarde");
  assert.deepEqual(premier.faits, [["Dépôt", "moi/memoires"], ["Compte", "moi"], ["Agents", "Alpha"], ["Ce qui part", "2 fichiers"], ["Empreinte", "aaaaaaaaaaaa"]]);
  assert.deepEqual(premier.fichiers, CONTENU.fichiers);
  assert.equal(boutons(premier), "Envoyer* | Annuler");
  assert.deepEqual(r.fin.faits, [["Agents", "Alpha"], ["Ce qui est parti", "2 fichiers"], ["Empreinte", "aaaaaaaaaaaa"]]);
  assert.deepEqual(r.ordre, ["ouvrir", "tete", "relire", "noter c", "pousser", "revoquer"], "le dépôt est relu puis le commit est noté avant la poussée");
  assert.deepEqual(r.reglages, [RELIE]);
  assert.deepEqual(r.ouvertes, [], "aucune page à ouvrir");
});

test("tant que « Envoyer » n'est pas cliqué, rien n'est demandé à GitHub", async () => {
  for (const clic of ["annuler", "x"]) {
    const r = await jouer({}, { "Envoie la sauvegarde": clic });
    assert.equal(r.regards, 0);
    assert.equal(r.ordre.length, 0);
    assert.deepEqual(r.traces.at(-1), { etat: "abandonne", raison: null, depot: "moi/memoires", jeton: false, revoque: null });
  }
});

test("la première fois : créer l'app, choisir le dépôt, le confirmer, puis envoyer", async () => {
  const r = await jouer(
    { reglage: NEUF, liens: (o) => (o.length >= 2 ? OK : ABSENTE) },
    { "Relie HUD à GitHub": "creer", "Choisis le dépôt privé": "ouvrir", "C'est bien ce dépôt ?": "envoyer" },
  );
  assert.deepEqual(r.ouvertes, ["local", "https://github.com/apps/x/installations/new"]);
  assert.deepEqual(r.reglages, [{ app: APP, cle: CLE, depot: null }, RELIE], "la clé gardée dès la création ; le dépôt une fois vérifié et confirmé");
  assert.equal(r.pousses.length, 1);
  assert.equal(r.fin.titre, "C'est envoyé");
  const debut = r.ecrans[0]!;
  assert.deepEqual([debut.faits![1], debut.faits![2]], [["Ce qui partira", "2 fichiers"], ["Empreinte", "aaaaaaaaaaaa"]], "ce qui partira se lit avant de relier");
  const choix = r.ecrans.find((e) => e.titre === "Choisis le dépôt privé")!;
  assert.equal(boutons(choix), "Rouvrir GitHub | Créer un dépôt | Annuler", "la page est déjà devant l'humain");
  assert.match(choix.etapes!.join(" "), /Only select repositories.*Install/);
  assert.deepEqual(choix.faits, [["Compte", "moi"]]);
});

test("pas encore de dépôt : la page de création s'ouvre, puis on revient le choisir", async () => {
  const r = await jouer(
    { reglage: NEUF, contenus: [null], liens: (o) => (o.length >= 3 ? OK : ABSENTE) },
    { "Relie HUD à GitHub": "creer", "Choisis le dépôt privé": "neuf", "Crée ton dépôt privé": "ouvrir" },
  );
  assert.deepEqual(r.ouvertes, ["local", "https://github.com/new?name=hud-sauvegarde&visibility=private", "https://github.com/apps/x/installations/new"]);
  const neuf = r.ecrans.find((e) => e.titre === "Crée ton dépôt privé")!;
  assert.equal(boutons(neuf), "Choisir le dépôt* | Annuler");
  assert.match(neuf.etapes!.join(" "), /Create repository/);
  assert.equal(r.fin.titre, "HUD est relié à GitHub");
});

test("« relié » ne se dit qu'une fois le dépôt vérifié ; un refus se lit, avec sa page", async () => {
  const r = await jouer({ reglage: NEUF, contenus: [null], liens: [nonLie("moi/memoires n'est pas privé : rien n'y part.")] }, { "Relie HUD à GitHub": "creer", "Choisis le dépôt privé": ["ouvrir", "annuler"] });
  assert.ok(!r.titres.includes("HUD est relié à GitHub"));
  assert.deepEqual(r.reglages, [{ app: APP, cle: CLE, depot: null }], "aucun dépôt gardé");
  assert.equal(r.ouverts.length + r.pousses.length, 0);
  const ecran = r.ecrans.find((e) => e.texte?.[0]?.includes("pas privé"))!;
  assert.match(ecran.etapes!.join(" "), /Save/);
  assert.equal(r.ouvertes.length, 2);
});

test("plusieurs dépôts puis un seul : la fenêtre le dit et continue d'elle-même", async () => {
  let n = 0;
  const r = await jouer({ liens: () => (n++ < 3 ? nonLie("L'app a accès à 2 dépôts : un seul est admis.") : OK) }, { "Envoie la sauvegarde": "envoyer" });
  assert.ok(r.ecrans.some((e) => e.texte?.[0] === "L'app a accès à 2 dépôts : un seul est admis."));
  assert.equal(r.fin.titre, "C'est envoyé");
  assert.equal(r.ecrans.filter((e) => e.titre === "Choisis le dépôt privé").length, 2, "redessiné seulement quand la raison change");
});

test("un droit de trop ou en moins : la fenêtre dit lequel régler, puis relit", async () => {
  const page = "https://github.com/settings/apps/x/permissions";
  const r = await jouer(
    { liens: (o) => (o.length ? OK : nonLie("Le droit ne va pas.", { ouvrir: page, droits: true })) },
    { "Envoie la sauvegarde": "envoyer", "Règle le droit de ton app": "ouvrir" },
  );
  const e = r.ecrans.find((e) => e.titre === "Règle le droit de ton app")!;
  assert.match(e.etapes![0]!, /Read and write/);
  assert.equal(boutons(e), "Ouvrir GitHub* | Annuler", "pas de « Créer un dépôt » ici");
  assert.deepEqual(r.ouvertes, [page]);
  assert.equal(r.fin.titre, "C'est envoyé");
});

test("GitHub muet pendant le choix : dit, réessayé, puis repris", async () => {
  let n = 0;
  const liens = () => {
    n++;
    if (n === 1) return ABSENTE;
    if (n < 4) throw new Error("réseau");
    return OK;
  };
  const r = await jouer({ liens }, { "Envoie la sauvegarde": "envoyer" });
  assert.equal(r.ecrans.filter((e) => e.garde === "GitHub ne répond pas. HUD réessaie.").length, 1);
  assert.equal(r.fin.titre, "C'est envoyé");
});

test("une app toute neuve met quelques secondes à se connaître : on patiente avant de la croire morte", async () => {
  const morte = new AppMorte("« hud-sauvegarde-abc » n'existe plus sur GitHub.");
  const patient = await jouer({ reglage: NEUF, contenus: [null], liens: [morte, morte, morte, morte, OK] }, { "Relie HUD à GitHub": "creer" });
  assert.equal(patient.fin.titre, "HUD est relié à GitHub");
  assert.ok(!patient.titres.includes("Relie HUD de nouveau"));
  const mort = await jouer({ reglage: NEUF, contenus: [null], liens: [morte] }, { "Relie HUD à GitHub": "creer", "Relie HUD de nouveau": "annuler" });
  assert.equal(mort.regards, 5);
  assert.ok(mort.titres.includes("Relie HUD de nouveau"));
});

test("app supprimée sur GitHub : « Relie HUD de nouveau », une app neuve, et le dépôt reconfirmé", async () => {
  const message = "« hud-sauvegarde-abc » n'existe plus sur GitHub, ou sa clé a été retirée.";
  const r = await jouer(
    { liens: [new AppMorte(message), OK] },
    { "Envoie la sauvegarde": "envoyer", "Relie HUD de nouveau": "relier", "Relie HUD à GitHub": "creer", "C'est bien ce dépôt ?": "envoyer" },
  );
  const e = r.ecrans.find((e) => e.titre === "Relie HUD de nouveau")!;
  assert.deepEqual([e.texte, e.ton], [[message], "attention"]);
  assert.ok(!JSON.stringify(r.ecrans).includes("Ton ancienne app"), "elle n'existe plus : rien à supprimer");
  assert.deepEqual(r.ouvertes, ["local"]);
  assert.equal(r.fin.titre, "C'est envoyé");
  const non = await jouer({ liens: [new AppMorte(message)] }, { "Envoie la sauvegarde": "envoyer", "Relie HUD de nouveau": "annuler" });
  assert.equal(non.ouverts.length + non.pousses.length + non.reglages.length + non.ouvertes.length, 0);
  assert.equal(non.traces.at(-1)!.etat, "abandonne");
});

test("un ancien réglage sans clé : on relie de nouveau, l'ancienne app est nommée, rien ne part avant", async () => {
  const r = await jouer({ reglage: { app: { ...APP, slug: "vieille-app" }, cle: null, depot: DEPOT } }, { "Relie HUD à GitHub": "creer", "C'est bien ce dépôt ?": "envoyer" });
  assert.equal(r.titres[0], "Relie HUD à GitHub");
  assert.match(r.ecrans[0]!.texte!.join(" "), /vieille-app.*ne servira plus/);
  assert.equal(r.fin.titre, "C'est envoyé");
  const non = await jouer({ reglage: { app: APP, cle: null, depot: DEPOT } }, { "Relie HUD à GitHub": "annuler" });
  assert.equal(non.regards + non.ouverts.length + non.reglages.length, 0);
});

test("un autre dépôt que la dernière fois : dit, et rien ne part sans un second accord", async () => {
  const r = await jouer({ liens: [AUTRE] }, { "Envoie la sauvegarde": "envoyer", "Le dépôt a changé": "annuler" });
  const e = r.ecrans.find((e) => e.titre === "Le dépôt a changé")!;
  assert.match(e.texte!.join(" "), /moi\/memoires/);
  assert.deepEqual([e.faits![0], e.ton], [["Dépôt", "moi/autre"], "attention"]);
  assert.equal(r.pousses.length, 0);
  assert.equal(r.revoques.length, 1, "annulé, mais l'accès meurt quand même");
  assert.deepEqual(r.reglages, [], "le dépôt refusé n'est pas gardé");
  assert.equal(r.traces.at(-1)!.etat, "abandonne");
});

test("même identifiant, autre nom : le nom gardé ne vaut pas accord", async () => {
  const garde: Reglage = { app: { ...APP, owner: "tiers" }, cle: CLE, depot: { id: 900, full_name: "moi/s" } };
  const vrai: Lien = { ok: true, depot: { id: 900, full_name: "tiers/s" }, installation: 5 };
  const r = await jouer({ reglage: garde, liens: [vrai] }, { "Envoie la sauvegarde": "envoyer", "Le dépôt a changé": "annuler" });
  const e = r.ecrans.find((x) => x.titre === "Le dépôt a changé")!;
  assert.match(e.texte!.join(" "), /partait dans moi\/s\./);
  assert.deepEqual([e.faits![0], e.ton], [["Dépôt", "tiers/s"], "attention"]);
  assert.equal(r.pousses.length, 0);
});

test("réglage remplacé en entier : le journal porte encore l'ancienne adresse, et c'est dit", async () => {
  const tiers: Depot = { id: 901, full_name: "moi/autre" };
  const m: Monde = { reglage: { ...RELIE, depot: tiers }, liens: [AUTRE], dernier: { commit: "b".repeat(40), url: URL_GIT } };
  const non = await jouer(structuredClone(m), { "Envoie la sauvegarde": "envoyer", "Le dépôt a changé": "annuler" });
  assert.match(non.ecrans.find((x) => x.titre === "Le dépôt a changé")!.texte!.join(" "), /partait dans moi\/memoires\./);
  assert.equal(non.pousses.length, 0);
  const oui = await jouer(structuredClone(m), { "Envoie la sauvegarde": "envoyer", "Le dépôt a changé": "envoyer" });
  assert.deepEqual(oui.pousses.map((p) => p[0]), ["https://github.com/moi/autre.git"], "accepté, il part");
  const neuf = await jouer({ ...m, reglage: NEUF }, { "Relie HUD à GitHub": "creer", "Le dépôt a changé": "annuler" });
  assert.equal(neuf.pousses.length, 0, "même relié à neuf");
});

test("le dépôt change après le dernier clic : relu juste avant la poussée, rien ne part ni n'est noté", async () => {
  for (const bouge of [{ raison: "moi/memoires n'est pas privé : rien n'y part.", ouvrir: null }, new Error("GitHub répond 500")]) {
    const r = await jouer({ reglage: NEUF, bouge }, { "Relie HUD à GitHub": "creer", "C'est bien ce dépôt ?": "envoyer", "Rien n'est parti": "fermer" });
    assert.equal(r.fin.titre, "Rien n'est parti");
    assert.equal(r.pousses.length, 0);
    assert.deepEqual(r.ordre, ["ouvrir", "tete", "relire", "revoquer"]);
  }
});

test("la clé vit sur ce PC : ce qu'elle permet et comment la retirer se lisent avant de relier", async () => {
  const r = await jouer({ reglage: NEUF }, { "Relie HUD à GitHub": "annuler" });
  assert.match(r.ecrans[0]!.garde!, /agents compris.*sans clic.*copiée.*Pour la retirer/);
});

test("annuler ou fermer, à chaque écran : rien ne part, et tout accès ouvert est retiré", async () => {
  const morte = new AppMorte("plus là");
  const droits = nonLie("Le droit ne va pas.", { droits: true });
  const cas: [string, Monde, (stop: string) => Record<string, string | string[]>][] = [
    ["envoyer", {}, (s) => ({ "Envoie la sauvegarde": s })],
    ["relier", { reglage: NEUF }, (s) => ({ "Relie HUD à GitHub": s })],
    ["attente de la création", { reglage: NEUF, creation: "jamais" }, (s) => ({ "Relie HUD à GitHub": ["creer", s] })],
    ["choix du dépôt", { reglage: NEUF, liens: [ABSENTE] }, (s) => ({ "Relie HUD à GitHub": "creer", "Choisis le dépôt privé": s })],
    ["dépôt neuf", { liens: [ABSENTE] }, (s) => ({ "Envoie la sauvegarde": "envoyer", "Choisis le dépôt privé": "neuf", "Crée ton dépôt privé": s })],
    ["droit à régler", { liens: [droits] }, (s) => ({ "Envoie la sauvegarde": "envoyer", "Règle le droit de ton app": s })],
    ["app morte", { liens: [morte] }, (s) => ({ "Envoie la sauvegarde": "envoyer", "Relie HUD de nouveau": s })],
    ["premier dépôt", { reglage: NEUF }, (s) => ({ "Relie HUD à GitHub": "creer", "C'est bien ce dépôt ?": s })],
    ["dépôt changé", { liens: [AUTRE] }, (s) => ({ "Envoie la sauvegarde": "envoyer", "Le dépôt a changé": s })],
    ["après une réponse perdue", { sansReponse: true }, (s) => ({ "Envoie la sauvegarde": "envoyer", "Voici ce qui part": s })],
  ];
  for (const [nom, m, clics] of cas) {
    for (const stop of ["annuler", "x"]) {
      const r = await jouer(m, clics(stop));
      assert.equal(r.pousses.length, 0, `${nom} (${stop})`);
      assert.equal(r.revoques.length, r.ouverts.length, `${nom} (${stop}) : accès retiré`);
      assert.deepEqual([r.traces.at(-1)!.etat, r.traces.at(-1)!.raison], ["abandonne", null], `${nom} (${stop})`);
    }
  }
});

test("fermer pendant que la clé se chiffre, juste avant de partir : rien ne part", async () => {
  const r = await jouer({ fermeEnEcrivant: true }, { "Envoie la sauvegarde": "envoyer" });
  assert.equal(r.pousses.length, 0);
  assert.equal(r.revoques.length, 1);
  assert.equal(r.traces.at(-1)!.etat, "abandonne");
  assert.ok(!r.ordre.includes("relire"));
  assert.ok(!r.ordre.includes("noter c"));
});

test("rien ne part, et l'accès meurt : quelqu'un d'autre a écrit, contenu changé, panne", async () => {
  const cas: [string, Monde, RegExp, number][] = [
    ["autre auteur", { tete: "e".repeat(40), dernier: { commit: "b".repeat(40), url: URL_GIT } }, /Quelqu'un d'autre/, 0],
    ["contenu changé", { contenus: [CONTENU, { ...CONTENU, arbre: "f".repeat(40) }] }, /a changé pendant l'envoi/, 0],
    ["branches illisibles", { tetes: [new Error("GitHub a rendu des branches illisibles")] }, /illisibles/, 0],
    ["panne du paquet", { paquet: new Error("python absent") }, /[Pp]ython absent/, 1],
    ["refus du paquet", { paquet: { etat: "refuse", raison: "le dépôt distant est public" } }, /public/, 1],
  ];
  for (const [nom, m, dit, pousses] of cas) {
    const r = await jouer(m, { "Envoie la sauvegarde": "envoyer", "Rien n'est parti": "fermer" });
    assert.equal(r.pousses.length, pousses, nom);
    assert.equal(r.revoques.length, 1, nom);
    assert.equal(r.fin.titre, "Rien n'est parti", nom);
    assert.match(r.fin.texte!.join(" "), dit, nom);
  }
  const sans = await jouer({ ouverture: new Error("GitHub répond 500 sur /app/installations/5/access_tokens") }, { "Envoie la sauvegarde": "envoyer" });
  assert.deepEqual(sans.traces.at(-1), { etat: "erreur", raison: "GitHub répond 500 sur /app/installations/5/access_tokens", depot: "moi/memoires", jeton: false, revoque: null });
  assert.equal(sans.pousses.length + sans.revoques.length, 0, "aucun accès ouvert, aucun à retirer");
  const creation = await jouer({ reglage: NEUF, creation: new Error("GitHub n'a pas créé l'app (422)") }, { "Relie HUD à GitHub": "creer" });
  assert.equal(creation.fin.titre, "Rien n'est parti");
  assert.deepEqual(creation.reglages, []);
});

test("le vrai client GitHub, de bout en bout : un autre auteur arrête l'envoi, et les deux accès sont retirés", async () => {
  const demandes: { permissions: { contents: string }; repository_ids?: number[] }[] = [];
  const eteints: string[] = [];
  const reponses: Record<string, unknown> = {
    "GET /app": { id: 77 },
    "GET /app/installations": [{ id: 5, app_id: 77, account: { login: "moi" }, repository_selection: "selected", permissions: { contents: "write", metadata: "read" } }],
    "GET /installation/repositories": { total_count: 1, repositories: [DEPOT] },
    "GET /repositories/900": { ...DEPOT, private: true, fork: false },
    "GET /repositories/900/branches": [{ name: "main", commit: { sha: "e".repeat(40) } }],
  };
  // Comme GitHub : un accès retiré est refusé ensuite.
  const gh = new Github((async (u: string | URL, init: RequestInit = {}) => {
    const acces = (init.headers as Record<string, string>).authorization!.replace("Bearer ", "");
    const chemin = `${init.method} ${new URL(String(u)).pathname}`;
    if (chemin === "POST /app/installations/5/access_tokens") {
      demandes.push(JSON.parse(String(init.body)));
      return Response.json({ token: `ghs_${demandes.at(-1)!.permissions.contents}` });
    }
    if (eteints.includes(acces)) return Response.json({}, { status: 401 });
    if (chemin === "DELETE /installation/token") return (eteints.push(acces), new Response(null, { status: 204 }));
    return Response.json(reponses[chemin] ?? {}, { status: chemin in reponses ? 200 : 404 });
  }) as typeof fetch);
  const r = await jouer({ reglage: { ...RELIE, cle: paire().privateKey }, dernier: { commit: "b".repeat(40), url: URL_GIT } }, { "Envoie la sauvegarde": "envoyer", "Rien n'est parti": "fermer" }, gh);
  assert.match(r.fin.texte![0]!, /Quelqu'un d'autre a écrit/);
  assert.equal(r.pousses.length, 0);
  assert.deepEqual(demandes.map((d) => d.permissions.contents), ["read", "write"]);
  assert.deepEqual(demandes[1]!.repository_ids, [900]);
  assert.deepEqual(eteints, ["ghs_read", "ghs_write"]);
  assert.equal(r.traces.at(-1)!.revoque, true);
});

test("fin de l'accès pas confirmée : dite sur l'écran et dans la trace, même après un abandon", async () => {
  const r = await jouer({ revoque: false }, { "Envoie la sauvegarde": "envoyer" });
  assert.match(r.fin.garde!, /n'a pas confirmé.*seul dans l'heure/);
  assert.doesNotMatch(r.fin.texte!.join(" "), /est retiré/);
  assert.equal(r.fin.ton, "attention");
  assert.equal(r.traces.at(-1)!.revoque, false);
  const annule = await jouer({ revoque: false, liens: [AUTRE] }, { "Envoie la sauvegarde": "envoyer", "Le dépôt a changé": "annuler" });
  assert.equal(annule.fin.titre, "Envoi abandonné");
  assert.match(annule.fin.garde!, /n'a pas confirmé/);
});

test("rien de préparé : dit, sans rien demander à GitHub ; pas encore relié, on relie sans ouvrir d'accès", async () => {
  const r = await jouer({ contenus: [null] }, {});
  assert.deepEqual(r.titres, ["Rien n'est parti"]);
  assert.match(r.fin.texte![0]!, /choisis les agents/);
  assert.equal(r.regards, 0);
  const n = await jouer({ contenus: [null], reglage: NEUF }, { "Relie HUD à GitHub": "creer" });
  assert.equal(n.fin.titre, "HUD est relié à GitHub");
  assert.deepEqual(n.reglages, [{ app: APP, cle: CLE, depot: null }, RELIE]);
  assert.deepEqual(n.fin.faits, [["Dépôt", "moi/memoires"], ["Compte", "moi"]]);
  assert.equal(n.ouverts.length + n.revoques.length + n.pousses.length, 0);
  // Une vieille préparation qui ne suit plus le choix n'empêche pas de se connecter, et ne se propose pas.
  const v = await jouer({ choix: ["B"], reglage: NEUF }, { "Relie HUD à GitHub": "creer" });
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

test("un agent décoché resté dans le dépôt local : l'envoi s'arrête avant tout accès et le nomme", () =>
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
    assert.equal((await jouer({ contenus: [contenu], choix: ["A", "B"] }, { "Envoie la sauvegarde": "envoyer" })).fin.titre, "C'est envoyé");
  }));

test("tout décoché : la préparation d'avant n'est pas proposée ; décoché pendant l'envoi, rien ne part", async () => {
  const r = await jouer({ choix: [] }, {});
  assert.match(r.fin.texte![0]!, /Rien n'est préparé/);
  let lu = 0;
  const m: Monde = {};
  Object.defineProperty(m, "choix", { get: () => (lu++ < 2 ? ["A"] : []) });
  const n = await jouer(m, { "Envoie la sauvegarde": "envoyer" });
  assert.equal(n.pousses.length, 0);
  assert.match(n.fin.texte![0]!, /sans être coché/);
  assert.equal(n.revoques.length, 1);
});

// ── une réponse perdue n'est pas un envoi perdu ───────────────────────────

test("la réponse se perd mais GitHub a le commit : c'est envoyé, et c'est relu avant de retirer l'accès", async () => {
  for (const paquet of [{ etat: "en_retard", raison: "pas de réponse" } as const, new Error("python tué")]) {
    const r = await jouer({ paquet, tetes: [null, CONTENU.commit] }, { "Envoie la sauvegarde": "envoyer" });
    assert.equal(r.fin.titre, "C'est envoyé");
    assert.deepEqual(r.ordre, ["ouvrir", "tete", "relire", "noter c", "pousser", "tete", "revoquer"]);
    assert.equal(r.traces.at(-1)!.etat, "ok");
  }
});

test("GitHub ne répond pas non plus à la relecture : le doute est dit, jamais « rien n'est parti »", async () => {
  const r = await jouer({ paquet: { etat: "en_retard", raison: "pas de réponse" }, tetes: [null, new Error("coupé")] }, { "Envoie la sauvegarde": "envoyer" });
  assert.equal(r.fin.titre, "GitHub n'a pas répondu");
  assert.match(r.fin.texte!.join(" "), /On ne sait pas encore/);
  assert.equal(r.traces.at(-1)!.etat, "en_retard");
  const sur = await jouer({ paquet: { etat: "en_retard", raison: "pas de réponse" } }, { "Envoie la sauvegarde": "envoyer" });
  assert.match(sur.fin.titre, /^Pas envoyé/, "relu, et le commit n'y est pas");
  const refus = await jouer({ paquet: { etat: "refuse", raison: "public", pousse: false }, tetes: [null, new Error("coupé")] }, { "Envoie la sauvegarde": "envoyer" });
  assert.equal(refus.fin.titre, "Rien n'est parti", "arrêté avant la poussée : c'est sûr");
});

test("la connexion coupée passe pour un refus : sans relecture c'est un doute, avec elle c'est la vérité", async () => {
  // Ce que git dit quand le serveur a tout reçu puis coupe.
  const raison = "RPC failed; curl 52 Empty reply from server : the remote end hung up unexpectedly";
  for (const paquet of [{ etat: "refuse", raison } as const, { etat: "refuse", raison, pousse: true } as const, { etat: "a_voir", raison } as const]) {
    const r = await jouer({ paquet, tetes: [null, new Error("coupé")] }, { "Envoie la sauvegarde": "envoyer" });
    assert.equal(r.fin.titre, "GitHub n'a pas répondu");
    assert.equal(r.traces.at(-1)!.etat, "en_retard");
    const relu = await jouer({ paquet, tetes: [null, CONTENU.commit] }, { "Envoie la sauvegarde": "envoyer" });
    assert.equal(relu.fin.titre, "C'est envoyé");
    const absent = await jouer({ paquet, tetes: [null, null] }, { "Envoie la sauvegarde": "envoyer" });
    assert.equal(absent.fin.titre, "Rien n'est parti");
  }
});

test("le doute du paquet, une fois GitHub relu : levé, et la page ne dit pas « à relire »", async () => {
  const paquet = { etat: "en_retard", raison: "connexion coupée par le distant : arrivé ou non, à relire (RPC failed)", pousse: true } as const;
  const absent = await jouer({ paquet, tetes: [null, null] }, { "Envoie la sauvegarde": "envoyer" });
  assert.equal(absent.fin.titre, "Pas envoyé, GitHub ne répond pas");
  assert.equal(absent.fin.texte![0], "Connexion coupée par GitHub (RPC failed).");
  assert.doesNotMatch(absent.traces.at(-1)!.raison!, /à relire/);
  const doute = await jouer({ paquet, tetes: [null, new Error("coupé")] }, { "Envoie la sauvegarde": "envoyer" });
  assert.equal(doute.fin.titre, "GitHub n'a pas répondu");
});

test("un paquet trop ancien : refusé avant tout accès, et dit ; rien ne part", async () => {
  for (const reglage of [RELIE, NEUF]) {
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
  const ok = await jouer({ tete, tentes: [tete] }, { "Envoie la sauvegarde": "envoyer" });
  assert.equal(ok.fin.titre, "C'est envoyé");
  const non = await jouer({ tete: "e".repeat(40), tentes: [tete] }, { "Envoie la sauvegarde": "envoyer", "Rien n'est parti": ["ouvrir", "fermer"] });
  assert.equal(non.pousses.length, 0);
  assert.deepEqual(non.ouvertes, ["https://github.com/moi/memoires"], "le refus mène au dépôt");
});

test("dernier envoi sans réponse : l'accord d'abord, GitHub relu, la préparation, puis ce qui part est montré", async () => {
  const tete = "b".repeat(40);
  const r = await jouer({ sansReponse: true, tete, tentes: [tete] }, { "Envoie la sauvegarde": "envoyer", "Voici ce qui part": "envoyer" });
  assert.deepEqual(r.ordre, ["ouvrir", "tete", "preparer", "relire", "noter c", "pousser", "revoquer"]);
  assert.deepEqual(r.tetesLues, [tete]);
  assert.equal(r.ecrans[0]!.fichiers, undefined, "ce qui part n'est pas encore connu : rien n'est prétendu");
  assert.equal(boutons(r.ecrans[0]!), "Continuer* | Annuler");
  assert.deepEqual(r.ecrans.find((e) => e.titre === "Voici ce qui part")!.faits![2], ["Agents", "Alpha"]);
  assert.equal(r.fin.titre, "C'est envoyé");
  const bloque = await jouer({ sansReponse: true, preparer: "un secret bloque" }, { "Envoie la sauvegarde": "envoyer" });
  assert.equal(bloque.pousses.length, 0);
  assert.match(bloque.fin.texte![0]!, /Un secret bloque/);
  assert.equal(bloque.revoques.length, 1);
});

test("création de l'app en attente : la page fermée se rouvre à la même adresse, et « Annuler » arrête", async () => {
  const r = await jouer({ creation: "jamais", reglage: NEUF }, { "Relie HUD à GitHub": ["creer", "ouvrir", "ouvrir", "annuler"] });
  assert.deepEqual(r.ouvertes, ["local", "local", "local"]);
  assert.equal(r.fin.occupe, undefined, "c'est à l'humain d'agir : rien ne tourne");
  assert.match(r.fin.garde!, /Rouvrir GitHub/);
  assert.deepEqual(r.reglages, []);
  assert.equal(r.traces.at(-1)!.etat, "abandonne");
});

test("la page de GitHub expire : la fenêtre le dit avant lui, « Rouvrir GitHub » la refait, et l'annulation tient", async () => {
  assert.ok(PAGE_PERIMEE_MS < 5 * 60_000, "GitHub l'oublie à cinq minutes");
  const r = await jouer({ creation: "jamais", perimees: 1, reglage: NEUF }, { "Relie HUD à GitHub": ["creer", "-", "annuler"], "La page de GitHub a expiré": "ouvrir" });
  assert.deepEqual(r.titres, ["Relie HUD à GitHub", "Relie HUD à GitHub", "La page de GitHub a expiré", "Relie HUD à GitHub"]);
  assert.deepEqual(r.ouvertes, ["local", "local"]);
  assert.equal(boutons(r.ecrans[2]!), "Rouvrir GitHub* | Annuler");
  // Le message exact de GitHub, celui que l'humain a sous les yeux.
  for (const e of r.ecrans.slice(1)) assert.match(e.garde!, /We didn't find an App Manifest/);
  assert.equal(r.traces.at(-1)!.etat, "abandonne");
});

// ── la clé sur le poste ───────────────────────────────────────────────────

const paire = () => generateKeyPairSync("rsa", { modulusLength: 2048, publicKeyEncoding: { type: "spki", format: "pem" }, privateKeyEncoding: { type: "pkcs1", format: "pem" } });
const sansCoffre = process.platform === "win32" ? false : "le coffre est celui de Windows (DPAPI, compte courant) : rien à chiffrer ici";

async function avecDossier(f: (dir: string) => Promise<void>): Promise<void> {
  const dir = mkdtempSync(join(tmpdir(), "hud-coffre-"));
  try {
    await f(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
  }
}

test("le coffre de Windows : une fausse clé chiffrée puis relue à l'identique", { skip: sansCoffre }, async () => {
  const cle = paire().privateKey;
  const garde = await proteger(cle);
  assert.match(garde, /^[A-Za-z0-9+/]+=*$/);
  assert.ok(!Buffer.from(garde, "base64").includes("PRIVATE KEY"), "chiffrée, pas seulement réécrite");
  assert.notEqual(garde, Buffer.from(cle).toString("base64"));
  assert.equal(await reprendre(garde), cle);
  await assert.rejects(reprendre(Buffer.from("abîmée").toString("base64")), /n'a pas pu relire la clé/);
});

test("le réglage gardé : la clé n'y est jamais en clair, et se relit", { skip: sansCoffre }, () =>
  avecDossier(async (dir) => {
    const f = join(dir, "envoi-github.json");
    const cle = paire().privateKey;
    await ecrireReglage(f, { app: APP, cle, depot: DEPOT });
    const ecrit = readFileSync(f, "utf8");
    assert.doesNotMatch(ecrit, /PRIVATE KEY/);
    for (const ligne of cle.split("\n").filter((l) => l.length > 40)) assert.ok(!ecrit.includes(ligne));
    assert.ok(!ecrit.includes(Buffer.from(cle).toString("base64").slice(0, 60)));
    assert.deepEqual(await lireReglage(f), { app: APP, cle, depot: DEPOT });
    assert.deepEqual(readdirSync(dir), ["envoi-github.json"], "ni copie de l'ancien, ni fichier à moitié");
  }));

test("si Windows ne peut pas chiffrer, rien n'est écrit", () =>
  avecDossier(async (dir) => {
    const f = join(dir, "envoi-github.json");
    const racine = process.env.SystemRoot;
    // Un PowerShell introuvable ; hors de Windows, le coffre refuse de lui-même.
    process.env.SystemRoot = join(dir, "absent");
    try {
      await assert.rejects(ecrireReglage(f, { app: APP, cle: paire().privateKey, depot: DEPOT }));
    } finally {
      if (racine === undefined) delete process.env.SystemRoot;
      else process.env.SystemRoot = racine;
    }
    assert.deepEqual(readdirSync(dir), []);
  }));

test("un réglage sans clé, abîmé ou d'un autre compte vaut « pas relié » : le dépôt ne compte plus", () =>
  avecDossier(async (dir) => {
    const f = join(dir, "envoi-github.json");
    const rien = { app: null, cle: null, depot: null };
    assert.deepEqual(await lireReglage(f), rien, "jamais relié");
    for (const x of ["{coupé", "null", "12"]) {
      writeFileSync(f, x);
      assert.deepEqual(await lireReglage(f), rien, x);
    }
    // Ancien réglage, clé en clair posée à la main, ou chiffrée ailleurs : l'app reste nommée, rien d'autre.
    for (const cle of [undefined, null, 12, paire().privateKey, Buffer.from("autre compte").toString("base64")]) {
      writeFileSync(f, JSON.stringify({ app: APP, cle, depot: DEPOT }));
      assert.deepEqual(await lireReglage(f), { app: APP, cle: null, depot: null });
    }
    writeFileSync(f, JSON.stringify({ app: { ...APP, slug: "../x" }, cle: "x", depot: DEPOT }));
    assert.deepEqual(await lireReglage(f), rien);
  }));

test("Windows trop lent à relire la clé n'est pas une clé perdue : l'envoi s'arrête, aucune app n'est refaite", () =>
  avecDossier(async (dir) => {
    const f = join(dir, "envoi-github.json");
    writeFileSync(f, JSON.stringify({ app: APP, cle: "x", depot: DEPOT }));
    await assert.rejects(lireReglage(f, () => Promise.reject(new CoffreMuet("Windows a mis trop de temps"))), /trop de temps/);
    assert.equal((await lireReglage(f, () => Promise.reject(new Error("illisible")))).cle, null);
  }));

test("la fenêtre n'ouvre que GitHub ou la page locale de création", () => {
  // Que des refus : une adresse admise ouvrirait un vrai navigateur.
  for (const url of ["https://evil.example/", "http://github.com/moi", "https://github.com.evil.example/x", "https://github.com/a?next=https://evil.example", "https://github.com@evil.example/", "file:///C:/Windows", "http://127.0.0.1:5/creer?state=a&x=1", "http://localhost:5/creer?state=ab", "http://127.0.0.1:5/autre?state=ab"]) {
    assert.throws(() => ouvrirPage(url), /adresse refusée/, url);
  }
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

test("la fenêtre se présente comme HUD, n'a qu'un champ, chiffres seulement, et ne touche pas au presse-papiers", () => {
  const src = join(import.meta.dirname, "..", "src", "envoi");
  const ps = readFileSync(join(src, "fenetre.ps1"), "utf8");
  assert.ok(/^[\x00-\x7f]*$/.test(ps), "Windows PowerShell lit ce fichier dans sa propre table : ASCII seul");
  const identite = ps.indexOf("SetCurrentProcessExplicitAppUserModelID($Identite)");
  assert.ok(identite > 0 && identite < ps.indexOf("XamlReader]::Load"), "l'identité se pose avant la première fenêtre");
  assert.match(readFileSync(join(src, "fenetre.ts"), "utf8"), /"-Identite", APP_ID/);
  assert.doesNotMatch(ps, /PasswordBox|Clipboard/, "ni secret à taper, ni presse-papiers");
  assert.equal(ps.match(/TextBox/g)?.length, 1, "un seul champ : l'App ID");
  assert.match(ps, /<TextBox x:Name="champ" MaxLength="12"/);
  assert.match(ps, /\$el\.champ\.Add_TextChanged\(\{ \$t = \$el\.champ\.Text -replace '\[\^0-9\]', ''/, "chiffres seulement, frappés ou collés");
  assert.doesNotMatch(ps, /Get-Content|ReadAll|OpenRead|OpenText|\.OpenFile\(/, "le fichier choisi n'est pas lu par la fenêtre");
  assert.equal(ps.match(/\.FileName\b/g)?.length, 1);
  assert.match(ps, /ConvertTo-Json -Compress @\{ id = \$numero; chemin = \$chemin \}/, "le numéro et le chemin, rien d'autre");
  assert.doesNotMatch(ps, /Out-File|Set-Content|Add-Content/, "rien n'est écrit");
  assert.deepEqual([...ps.matchAll(/\[Console\]::Out\.WriteLine\(([^)]*)\)/g)].map((m) => m[1]), ['"clic " + $s.Tag + " " + $paquet', '"clic " + $s.Tag'], "seuls les clics repartent");
});

test("le code de l'envoi ne pousse jamais de force et ne journalise rien", () => {
  const src = join(import.meta.dirname, "..", "src", "envoi");
  for (const f of readdirSync(src).filter((f) => f.endsWith(".ts"))) {
    const code = readFileSync(join(src, f), "utf8");
    assert.doesNotMatch(code, /--force|"-f"|\+refs\/heads\/main:/, `${f} : jamais de force`);
    assert.doesNotMatch(code, /console\.(log|error|warn|info|debug)/, `${f} : rien au journal`);
  }
});

// ── reprendre une app déjà créée ──────────────────────────────────────────

const REPRENDRE = { "Relie HUD à GitHub": "reprise", "Reprends ton app": "cle", "C'est bien ce dépôt ?": "envoyer" };

test("« J'ai déjà une app » : un troisième bouton, sans la liste des fichiers ; le numéro connu est prérempli", async () => {
  const r = await jouer({ reglage: { app: APP, cle: null, depot: null } }, { "Relie HUD à GitHub": "reprise", "Reprends ton app": ["apps", "annuler"] });
  const premier = r.ecrans[0]!;
  assert.equal(boutons(premier), "Ouvrir GitHub* | J'ai déjà une app | Annuler");
  assert.equal(premier.fichiers, undefined, "la place manque pour un bouton de plus");
  const e = r.ecrans[1]!;
  assert.deepEqual(e.champ, { libelle: "App ID", valeur: "77" });
  assert.equal(boutons(e), "Choisir le fichier* | Ouvrir mes apps | Annuler");
  assert.deepEqual(e.boutons!.filter((b) => b.saisie).map((b) => b.id), ["cle"]);
  assert.match([...e.etapes!, e.garde].join(" "), /Generate a private key.*qu'une fois.*si tu annules, efface-le toi-même/);
  assert.deepEqual(r.ouvertes, ["https://github.com/settings/apps"]);
  assert.equal(r.titres.length, 2, "ouvrir la page n'efface pas ce qui est écrit");
  assert.equal(r.ordre.length + r.reglages.length, 0);
  const neuf = await jouer({ reglage: NEUF }, { "Relie HUD à GitHub": "reprise", "Reprends ton app": "annuler" });
  assert.equal(neuf.ecrans[1]!.champ!.valeur, "");
});

test("reprendre : prouver, garder la clé, PUIS effacer le fichier, puis les vérifications du dépôt", async () => {
  const r = await jouer({ reglage: NEUF, saisies: [SAISIE] }, REPRENDRE);
  assert.deepEqual(r.prouves, [[77, CLE]]);
  assert.deepEqual(r.ordre, [`lire ${CHEMIN}`, "prouver", "garder", `effacer ${CHEMIN}`, "ouvrir", "tete", "garder", "relire", "noter c", "pousser", "revoquer"]);
  assert.deepEqual(r.reglages, [{ app: APP, cle: CLE, depot: null }, RELIE]);
  assert.equal(r.fin.titre, "C'est envoyé");
  assert.ok(r.regards >= 1, "l'installation et le dépôt sont vérifiés comme pour une app neuve");
  assert.ok(!JSON.stringify(r.ecrans).includes("essai"), "effacé : le chemin ne se montre pas");
});

test("reprendre : un dépôt refusé se corrige comme d'habitude", async () => {
  const r = await jouer({ reglage: NEUF, saisies: [SAISIE], contenus: [null], liens: (o) => (o.length ? OK : ABSENTE) }, { ...REPRENDRE, "Choisis le dépôt privé": "ouvrir" });
  const choix = r.ecrans.find((e) => e.titre === "Choisis le dépôt privé")!;
  assert.equal(boutons(choix), "Ouvrir GitHub* | Créer un dépôt | Annuler");
  assert.equal(r.fin.titre, "HUD est relié à GitHub");
});

test("reprendre : un refus se dit, rien n'est gardé ni effacé, et on corrige sans tout refaire", async () => {
  const faute = new Refus("GitHub ne connaît aucune app sous ce numéro. Vérifie l'App ID.");
  const r = await jouer({ reglage: NEUF, preuves: [faute, APP], saisies: [{ id: "12", chemin: CHEMIN }, SAISIE] }, { ...REPRENDRE, "Reprends ton app": ["cle", "cle"] });
  const essais = r.ecrans.filter((e) => e.titre === "Reprends ton app");
  assert.equal(essais.length, 2);
  assert.deepEqual([essais[1]!.texte, essais[1]!.ton, essais[1]!.champ!.valeur], [[faute.message], "attention", "12"]);
  assert.deepEqual(r.ordre.slice(0, 7), [`lire ${CHEMIN}`, "prouver", `lire ${CHEMIN}`, "prouver", "garder", `effacer ${CHEMIN}`, "ouvrir"]);
  assert.equal(r.fin.titre, "C'est envoyé");
  const sans: [Monde, RegExp][] = [
    [{ saisies: [{ id: "", chemin: "" }] }, /App ID/],
    [{ saisies: [SAISIE], fichierCle: null }, /clé d'app lisible/],
  ];
  for (const [m, dit] of sans) {
    const non = await jouer({ reglage: NEUF, ...m }, { "Relie HUD à GitHub": "reprise", "Reprends ton app": ["cle", "annuler"] });
    assert.match(non.ecrans.filter((e) => e.titre === "Reprends ton app")[1]!.texte![0]!, dit);
    assert.equal(non.prouves.length + non.reglages.length, 0);
    assert.ok(!non.ordre.some((x) => x.startsWith("effacer")));
  }
});

test("reprendre : si Windows ne peut pas chiffrer, le fichier reste, et c'est dit avec son chemin", async () => {
  const r = await jouer({ reglage: NEUF, saisies: [SAISIE], coffre: new Error("Windows n'a pas pu protéger la clé") }, REPRENDRE);
  assert.equal(r.fin.titre, "Rien n'est parti");
  assert.ok(!r.ordre.some((x) => x.startsWith("effacer")));
  assert.deepEqual(r.fin.faits!.at(-1), ["Fichier de clé", CHEMIN]);
  assert.match(r.fin.garde!, /resté sur ce PC.*efface-le/);
  assert.equal(r.ouverts.length + r.pousses.length, 0);
});

test("reprendre : fichier pas effacé, c'est dit avec son chemin avant d'aller plus loin", async () => {
  const r = await jouer({ reglage: NEUF, saisies: [SAISIE], effacement: false }, { ...REPRENDRE, "Efface le fichier de la clé": "suite" });
  const e = r.ecrans.find((x) => x.titre === "Efface le fichier de la clé")!;
  assert.deepEqual(e.faits, [["Fichier", CHEMIN]]);
  assert.equal(e.ton, "attention");
  assert.equal(r.fin.titre, "C'est envoyé");
});

test("la ligne d'un clic : le bouton, et pour le fichier le numéro et le chemin seulement", () => {
  const b = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64");
  assert.deepEqual(lireClic("clic 3 envoyer\r"), { n: 3, id: "envoyer", saisie: null });
  const chemin = "C:\\Téléchargements\\a b.pem";
  assert.deepEqual(lireClic(`clic 4 cle ${b({ id: "123", chemin, pem: "x" })}`), { n: 4, id: "cle", saisie: { id: "123", chemin } });
  for (const ko of ["", "clic x cle", "bruit", `clic 4 cle ${b({ id: "1a", chemin })}`, `clic 4 cle ${b({ id: 1, chemin })}`, `clic 4 cle ${b({ id: "1" })}`, `clic 4 cle ${b(null)}`, "clic 4 cle abc=", `clic 4 cle ${b({ id: "1", chemin })} en trop`]) assert.equal(lireClic(ko), null, ko);
});

test("le fichier de la clé : lu s'il ne porte qu'une clé, effacé seulement s'il porte bien celle gardée", () =>
  avecDossier(async (dir) => {
    const f = join(dir, "app.pem");
    const cle = paire().privateKey;
    writeFileSync(f, cle);
    assert.equal(lireFichierCle(f), cle);
    assert.equal(effacerFichierCle(f, paire().privateKey), false, "une autre clé");
    assert.ok(existsSync(f));
    assert.equal(effacerFichierCle(f, cle), true);
    assert.ok(!existsSync(f));
    assert.equal(effacerFichierCle(f, cle), false, "déjà parti : pas confirmé");
    for (const x of ["", "pas une clé", cle + "autre chose à garder", "notes\n" + cle, cle + cle, cle + " ".repeat(20_000)]) {
      writeFileSync(f, x);
      assert.equal(lireFichierCle(f), null);
    }
    assert.equal(lireFichierCle(dir), null);
    assert.equal(lireFichierCle(join(dir, "absent.pem")), null);
    writeFileSync(f, cle);
    assert.equal(lireFichierCle("app.pem"), null, "un chemin entier seulement");
  }));
