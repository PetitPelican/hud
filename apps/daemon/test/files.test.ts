// Les fichiers d'une session montrés à l'écran : ce qui se lit, ce qui se refuse,
// et les adresses à jeton des pages dans leur cadre.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { describe, hidden, kindOf, locate, MAX_TEXT, mimeOf, ecranPolicy, fenetreApercu, previewPolicy, Previews, secret, writtenPaths } from "../src/files.ts";

let base: string;
let cwd: string;

before(() => {
  base = mkdtempSync(join(tmpdir(), "cockpit-fichiers-"));
  cwd = join(base, "projet");
  mkdirSync(join(cwd, "site", "img"), { recursive: true });
  mkdirSync(join(cwd, ".cache"), { recursive: true });
  mkdirSync(join(base, "ailleurs"));
  writeFileSync(join(cwd, "notes.md"), "# Titre\n");
  writeFileSync(join(cwd, "site", "index.html"), "<h1>Bonjour</h1>");
  writeFileSync(join(cwd, "site", "img", "a b.png"), Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 1, 2]));
  writeFileSync(join(cwd, "donnees.bin"), Buffer.from([1, 2, 0, 3]));
  writeFileSync(join(cwd, "sans-extension"), "du texte, tout simplement");
  writeFileSync(join(cwd, ".cache", "etat.txt"), "caché");
  writeFileSync(join(cwd, "long.txt"), "x".repeat(MAX_TEXT + 10));
  writeFileSync(join(base, "ailleurs", "prive.txt"), "hors du dossier");
  mkdirSync(join(base, "projet-bis"));
  writeFileSync(join(base, "projet-bis", "voisin.txt"), "dossier voisin");
  // Un raccourci, dans le dossier, vers un dossier qui n'y est pas.
  symlinkSync(join(base, "ailleurs"), join(cwd, "raccourci"), "junction");
});
after(() => rmSync(base, { recursive: true, force: true }));

test("un chemin dit par l'agent se retrouve dans le dossier, quelle que soit sa façon de l'écrire", () => {
  assert.equal(locate(cwd, "notes.md").rel, "notes.md");
  assert.equal(locate(cwd, "site/index.html").rel, "site/index.html");
  // La barre inverse ne sépare les dossiers que sous Windows ; ailleurs elle fait partie du nom.
  if (process.platform === "win32") assert.equal(locate(cwd, "site\\index.html").rel, "site/index.html");
  assert.equal(locate(cwd, join(cwd, "site", "index.html")).rel, "site/index.html");
  assert.equal(locate(cwd, " ./site/../notes.md ").rel, "notes.md");
  assert.equal(locate(cwd, "notes.md").size, 8);
  // « /C:/… » : la façon d'écrire d'Antigravity sous Windows.
  if (process.platform === "win32") assert.equal(locate(cwd, "/" + join(cwd, "notes.md").replace(/\\/g, "/")).rel, "notes.md");
});

test("rien ne se lit hors du dossier de la session, même par un raccourci", () => {
  assert.throws(() => locate(cwd, "../ailleurs/prive.txt"), /hors du dossier/);
  assert.throws(() => locate(cwd, join(base, "ailleurs", "prive.txt")), /hors du dossier/);
  assert.throws(() => locate(cwd, "raccourci/prive.txt"), /hors du dossier/);
  // Un dossier voisin dont le nom commence pareil n'est pas le dossier de la session.
  assert.throws(() => locate(cwd, "../projet-bis/voisin.txt"), /hors du dossier/);
  assert.throws(() => locate(cwd, "absent.txt"), /n'existe pas/);
  assert.throws(() => locate(cwd, "site"), /pas un fichier/);
  assert.throws(() => locate(cwd, "."), /hors du dossier|pas un fichier/);
  assert.throws(() => locate(cwd, "  "), /vide/);
  assert.throws(() => locate(cwd, "a\0b"), /illisible/);
});

test("hors du dossier, seul un fichier que la session a écrit elle-même se lit — jamais ses voisins", () => {
  const ecrit = join(base, "ailleurs", "page.html");
  writeFileSync(ecrit, "<h1>écrite par l'agent</h1>");
  writeFileSync(join(base, "ailleurs", ".env.local"), "X=1");
  const vu = locate(cwd, ecrit, [ecrit]);
  assert.equal(vu.rel, realpathSync.native(ecrit).split("\\").join("/")); // hors du dossier : on le désigne par son vrai chemin entier (nom long, même si TEMP est en nom court)
  assert.equal(locate(cwd, vu.rel, [ecrit]).abs.toLowerCase(), vu.abs.toLowerCase()); // l'adresse d'aperçu le retrouve
  assert.throws(() => locate(cwd, join(base, "ailleurs", "prive.txt"), [ecrit]), /hors du dossier/); // son voisin, non
  assert.throws(() => locate(cwd, join(base, "ailleurs", ".env.local"), [join(base, "ailleurs", ".env.local")]), /secret/); // un secret, jamais
  const fiche = describe(cwd, ecrit, "/preview/j/", [ecrit]);
  assert.equal(fiche.kind, "html");
  assert.ok(fiche.raw.startsWith("/preview/j/"));
});

test("les fichiers écrits par une session : seules ses écritures finies, dites par l'agent pas à pas", () => {
  const ev = (type: string, payload: unknown) => ({ type, payload });
  const written = writtenPaths([
    ev("tool_use_start", { toolCallId: "a", kind: "edit", status: "pending", paths: [] }),
    ev("tool_use_update", { toolCallId: "a", diff: { path: "C:\\tmp\\sections.html" } }),
    ev("tool_use_update", { toolCallId: "a", status: "completed" }),
    ev("tool_use_start", { toolCallId: "b", kind: "edit", status: "pending", paths: ["C:/tmp/refus.html"] }),
    ev("tool_use_update", { toolCallId: "b", status: "failed" }),
    ev("tool_use_start", { toolCallId: "c", kind: "read", status: "pending", paths: ["C:/tmp/lu.txt"] }),
    ev("tool_use_update", { toolCallId: "c", status: "completed" }),
    ev("tool_use_start", { toolCallId: "d", kind: "edit", status: "in_progress", paths: ["/C:/tmp/styles.css"] }),
    ev("tool_use_update", { toolCallId: "d", status: "completed" }),
  ]);
  assert.deepEqual(written, ["C:\\tmp\\sections.html", "C:/tmp/styles.css"]);
});

test("un nom de fichier de secrets est refusé sur son nom seul, qu'il existe ou non", () => {
  // Aucun de ces fichiers n'existe ici : le refus ne dépend pas de leur présence, et ne la révèle pas.
  for (const p of ["conf/local.pem", "serveur.KEY", "coffre.p12", "sous\\dossier\\magasin.jks"]) assert.throws(() => locate(cwd, p), /secret/, p);
  for (const p of ["cle.pem", "serveur.KEY", "coffre.p12", "a/b/magasin.keystore", "credentials.json"]) assert.equal(secret(p), true, p);
  // Les fichiers d'environnement, reconnus à leur nom (aucun n'est créé ici).
  for (const p of [".env", "conf/.env.production", "a/.ENV.local"]) assert.equal(secret(p), true, p);
  for (const p of ["notes.md", "environnement.md", "src/keyboard.ts", "site/index.html", "cle.txt", "monkey.ts"]) assert.equal(secret(p), false, p);
  // Un fichier caché se lit depuis l'écran connecté, jamais depuis une page dans son cadre.
  assert.equal(locate(cwd, ".cache/etat.txt").rel, ".cache/etat.txt");
  assert.equal(hidden(".cache/etat.txt"), true);
  assert.equal(hidden("site/.tmp/x.js"), true);
  assert.equal(hidden("site/index.html"), false);
});

test("le genre d'un fichier : par son nom, sinon du texte tant qu'il n'a pas d'octet nul", () => {
  assert.equal(kindOf(join(cwd, "site", "index.html")), "html");
  assert.equal(kindOf(join(cwd, "notes.md")), "markdown");
  assert.equal(kindOf(join(cwd, "site", "img", "a b.png")), "image");
  assert.equal(kindOf(join(cwd, "donnees.bin")), "binary");
  assert.equal(kindOf(join(cwd, "sans-extension")), "text");
  assert.equal(mimeOf("a/B.HTML"), "text/html; charset=utf-8");
  assert.equal(mimeOf("x.png"), "image/png");
  assert.equal(mimeOf("x.inconnu"), "application/octet-stream");
});

test("la fiche d'un fichier : son texte quand il se lit, son adresse toujours", () => {
  assert.deepEqual(describe(cwd, "notes.md", "/preview/J/"), { path: "notes.md", name: "notes.md", size: 8, kind: "markdown", text: "# Titre\n", raw: "/preview/J/notes.md" });
  // Une image : pas de texte ; son adresse est écrite pour une adresse (l'espace du nom).
  assert.deepEqual(describe(cwd, "site/img/a b.png", "/preview/J/"), { path: "site/img/a b.png", name: "a b.png", size: 7, kind: "image", raw: "/preview/J/site/img/a%20b.png" });
  assert.equal(describe(cwd, "donnees.bin", "/p/").text, undefined);
  const long = describe(cwd, "long.txt", "/p/");
  assert.equal(long.text!.length, MAX_TEXT);
  assert.equal(long.truncated, true);
  assert.equal(describe(cwd, "sans-extension", "/p/").truncated, undefined);
});

test("une adresse d'aperçu vaut pour une session, se prolonge à l'usage, et s'éteint sans usage", () => {
  let t = 1_000_000;
  const p = new Previews(() => t);
  const a = p.grant("s1", "/dossier/un");
  assert.match(a, /^\/preview\/[A-Za-z0-9_-]{32}\/$/);
  // La même session garde la même adresse ; une autre en a une autre.
  assert.equal(p.grant("s1", "/dossier/un"), a);
  const b = p.grant("s2", "/dossier/deux");
  assert.notEqual(a, b);
  const partie = (adresse: string) => adresse.split("/")[2]!;
  assert.equal(p.resolve(partie(a))?.cwd, "/dossier/un");
  assert.equal(p.resolve(partie(b))?.cwd, "/dossier/deux");
  assert.equal(p.resolve(partie(b))?.sessionId, "s2"); // le jeton dit aussi sa session : ses fichiers écrits ailleurs s'y servent
  assert.equal(p.resolve("inconnu"), null);
  // Une heure et demie plus tard, s1 sert encore : son délai repart. s2, jamais relue, s'éteint au bout de deux heures.
  t += 90 * 60 * 1000;
  assert.equal(p.resolve(partie(a))?.cwd, "/dossier/un");
  t += 60 * 60 * 1000;
  assert.equal(p.resolve(partie(b)), null);
  assert.equal(p.resolve(partie(a))?.cwd, "/dossier/un");
  // Après extinction, la session reçoit une adresse neuve.
  assert.notEqual(p.grant("s2", "/dossier/deux"), b);
  p.revoke("s1");
  assert.equal(p.resolve(partie(a)), null);
});

test("une page dans son cadre est isolée, et ne peut rien envoyer ailleurs", () => {
  const csp = previewPolicy("http://localhost:4400");
  const regle = (nom: string) => csp.split("; ").find((r) => r.startsWith(nom + " ")) ?? "";
  // Isolée : elle n'a ni l'origine du cockpit ni son témoin de connexion.
  assert.equal(regle("sandbox"), "sandbox allow-scripts allow-forms allow-modals");
  assert.equal(regle("default-src"), "default-src 'none'");
  // Elle ne parle qu'à ses propres fichiers.
  assert.equal(regle("connect-src"), "connect-src http://localhost:4400");
  assert.equal(regle("img-src"), "img-src http://localhost:4400 data: blob:");
  assert.equal(regle("form-action"), "form-action 'none'");
  assert.equal(regle("frame-src"), "frame-src 'none'");
  assert.match(regle("script-src"), /cdnjs\.cloudflare\.com/);
  assert.equal(/allow-same-origin|allow-top-navigation|allow-popups/.test(csp), false);
});

test("l'écran ne charge que ce que ce poste sert", () => {
  const regles = ecranPolicy("127.0.0.1:4400").split("; ");
  for (const r of ["default-src 'self'", "img-src 'self' data: blob:", "frame-src 'self'", "frame-ancestors 'none'", "object-src 'none'", "base-uri 'none'", "connect-src 'self' ws://127.0.0.1:4400 wss://127.0.0.1:4400"]) assert.ok(regles.includes(r), r);
  assert.equal(/https:|\*|unsafe-eval|script-src/.test(regles.join(";")), false);
});

test("un aperçu dans sa fenêtre reste dans un cadre qui ne mène qu'à ce poste", () => {
  const f = fenetreApercu("preview/jeton_-1/mon%20site/a%26b.html")!;
  assert.match(f.html, /<iframe [^>]*src="\/preview\/jeton_-1\/mon%20site\/a%26b\.html" sandbox="allow-scripts allow-forms allow-modals"/);
  assert.match(f.html, /<title>a&#38;b\.html<\/title>/);
  assert.match(f.policy, /default-src 'none'; frame-src 'self';/);
  assert.ok(fenetreApercu("host-preview/poste-1/jeton/a.svg"));
  // Rien d'autre qu'un aperçu, et rien qui sorte des guillemets.
  for (const non of ["", "api/sessions", "/ailleurs.example/x", "https://ailleurs.example", "preview/jeton", "preview/jeton/../../api/x", "preview/jeton/a?b=1", "preview/jeton/a b", "preview\\jeton\\a"]) assert.equal(fenetreApercu(non), null, non);
  assert.equal(/<script|"onload/.test(fenetreApercu('preview/jeton/"onload="x"><script>')!.html), false);
});
