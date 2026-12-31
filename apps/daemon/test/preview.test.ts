// Les fichiers d'une session servis par le service : la fiche pour l'écran
// connecté, et l'adresse d'aperçu par laquelle une page de l'agent se charge, isolée.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import type { FastifyInstance } from "fastify";
import { buildServer } from "../src/server.ts";
import { SessionManager } from "../src/sessions.ts";
import { Store } from "../src/store.ts";

const FAKE = join(import.meta.dirname, "fake-agent.mjs");
const TOKEN = "jeton-d-essai-0123456789abcdef";
let dir: string;
let store: Store;
let mgr: SessionManager;
let app: FastifyInstance;
let base: string;
let sid: string;

const auth = { authorization: "Bearer " + TOKEN, "content-type": "application/json" };
const fiche = (path: string, headers: Record<string, string> = auth) => fetch(`http://${base}/api/sessions/${sid}/file?path=${encodeURIComponent(path)}`, { headers });

before(async () => {
  dir = mkdtempSync(join(tmpdir(), "cockpit-apercu-"));
  const projet = join(dir, "Projet");
  mkdirSync(join(projet, "site", ".brouillon"), { recursive: true });
  writeFileSync(join(projet, "site", "index.html"), "<!doctype html><script src=app.js></script><h1>Page de l'agent</h1>");
  writeFileSync(join(projet, "site", "app.js"), "document.title = 'chargé';");
  writeFileSync(join(projet, "site", ".brouillon", "note.txt"), "caché");
  writeFileSync(join(projet, "notes.md"), "# Notes\n");
  writeFileSync(join(dir, "hors.txt"), "hors du dossier de la session");
  store = new Store(":memory:");
  mgr = new SessionManager(store, { roots: [dir], command: () => ({ ok: true, cmd: { command: process.execPath, args: [FAKE], env: { ...process.env } } }) });
  const ecran = join(dir, "ecran");
  mkdirSync(ecran);
  writeFileSync(join(ecran, "index.html"), "<!doctype html><title>HUD</title>");
  writeFileSync(join(ecran, "sw.js"), "/* rien */");
  app = await buildServer({ config: { dataDir: dir, host: "127.0.0.1", port: 0, token: TOKEN, roots: [dir], webDir: ecran }, manager: mgr, providers: () => [{ id: "claude", name: "Claude", available: true }] });
  await app.listen({ host: "127.0.0.1", port: 0 });
  base = `127.0.0.1:${(app.server.address() as { port: number }).port}`;
  const r = await fetch(`http://${base}/api/sessions`, { method: "POST", headers: auth, body: JSON.stringify({ provider: "claude", cwd: projet }) });
  sid = ((await r.json()) as { id: string }).id;
});

after(async () => {
  await app.close();
  await mgr.shutdown();
  store.close();
  rmSync(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
});

test("la fiche d'un fichier ne se donne qu'à l'écran connecté, et jamais hors du dossier", async () => {
  assert.equal((await fiche("notes.md", {})).status, 401);
  const r = await fiche("notes.md");
  assert.equal(r.status, 200);
  const f = (await r.json()) as any;
  assert.deepEqual({ path: f.path, kind: f.kind, text: f.text, size: f.size }, { path: "notes.md", kind: "markdown", text: "# Notes\n", size: 8 });
  assert.match(f.raw, /^\/preview\/[A-Za-z0-9_-]{32}\/notes\.md$/);
  const dehors = await fiche("../hors.txt");
  assert.equal(dehors.status, 400);
  assert.match(((await dehors.json()) as any).error, /hors du dossier/);
  assert.equal((await fiche("absent.md")).status, 400);
  assert.equal((await fetch(`http://${base}/api/sessions/${sid}/file`, { headers: auth })).status, 400);
  assert.equal((await fetch(`http://${base}/api/sessions/inconnue/file?path=notes.md`, { headers: auth })).status, 404);
});

test("une page de l'agent se charge par son adresse d'aperçu, sans témoin de connexion, et isolée", async () => {
  const f = (await (await fiche("site/index.html")).json()) as any;
  assert.equal(f.kind, "html");
  // Aucun en-tête de connexion : l'adresse suffit, comme pour le cadre isolé qui n'a pas le témoin.
  const page = await fetch(`http://${base}${f.raw}`);
  assert.equal(page.status, 200);
  assert.equal(page.headers.get("content-type"), "text/html; charset=utf-8");
  assert.match(await page.text(), /Page de l'agent/);
  const csp = page.headers.get("content-security-policy") ?? "";
  // Isolée d'office, même ouverte dans son propre onglet ; et elle ne parle qu'à cette adresse-ci.
  assert.match(csp, /^sandbox allow-scripts allow-forms allow-modals; /);
  assert.equal(csp.includes(`connect-src http://${base};`), true);
  assert.equal(page.headers.get("access-control-allow-origin"), "*");
  assert.equal(page.headers.get("referrer-policy"), "no-referrer");
  assert.equal(page.headers.get("x-content-type-options"), "nosniff");
  assert.equal(page.headers.get("cache-control"), "no-store");
  // Le fichier voisin, par l'adresse relative que la page écrit.
  const script = await fetch(new URL("app.js", `http://${base}${f.raw}`));
  assert.equal(script.status, 200);
  assert.equal(script.headers.get("content-type"), "text/javascript; charset=utf-8");
});

test("l'adresse d'aperçu ne donne ni fichier caché, ni fichier hors du dossier, ni rien sans le bon jeton", async () => {
  const f = (await (await fiche("site/index.html")).json()) as any;
  const racine = `http://${base}${f.raw.replace(/site\/index\.html$/, "")}`;
  const etat = async (suite: string) => (await fetch(racine + suite)).status;
  assert.equal(await etat("notes.md"), 200);
  assert.equal(await etat("site/.brouillon/note.txt"), 404);
  assert.equal(await etat("..%2Fhors.txt"), 404);
  assert.equal(await etat("site/..%2F..%2Fhors.txt"), 404);
  assert.equal(await etat("absent.html"), 404);
  assert.equal(await etat("site"), 404);
  assert.equal(await etat(""), 404);
  assert.equal((await fetch(`http://${base}/preview/${"x".repeat(32)}/notes.md`)).status, 404);
  // L'écran connecté, lui, lit le fichier caché.
  assert.equal((await fiche("site/.brouillon/note.txt")).status, 200);
});

test("DÉFAUT DU 31/12 : une page rangée dans un dossier caché s'affiche avec ses pièces, et n'ouvre rien d'autre", async () => {
  const projet = join(dir, "Projet");
  const ranger = (chemin: string, texte: string) => (mkdirSync(join(projet, chemin, ".."), { recursive: true }), writeFileSync(join(projet, chemin), texte));
  ranger(".logs/essai/galerie.html", "<!doctype html><img src=img/un.png><h1>Galerie</h1>");
  ranger(".logs/essai/img/un.png", "image");
  ranger(".logs/essai/donnees.json", "{}");
  ranger(".logs/essai/.prive/deux.png", "image");
  ranger(".logs/autre/trois.png", "image");
  const f = (await (await fiche("site/index.html")).json()) as any;
  const racine = `http://${base}${f.raw.replace(/site\/index\.html$/, "")}`;
  const etat = async (suite: string) => (await fetch(racine + suite)).status;
  assert.equal(await etat(".logs/essai/galerie.html"), 404, "personne ne l'a ouverte : une page du dossier ne la lit pas");
  assert.equal((await fiche(".logs/essai/galerie.html")).status, 200);
  const page = await fetch(racine + ".logs/essai/galerie.html");
  assert.equal(page.status, 200);
  assert.match(await page.text(), /Galerie/);
  assert.equal(await etat(".logs/essai/img/un.png"), 200);
  for (const ferme of [".logs/essai/donnees.json", ".logs/essai/.prive/deux.png", ".logs/autre/trois.png", ".logs/essai/..%2Fautre/trois.png"]) assert.equal(await etat(ferme), 404, ferme);
  // Une image cachée, ouverte seule, ne donne que la sienne.
  assert.equal((await fiche(".logs/autre/trois.png")).status, 200);
  assert.equal(await etat(".logs/autre/trois.png"), 200);
  assert.equal(await etat(".logs/essai/.prive/deux.png"), 404);
});

test("un fichier trop gros pour son cadre se refuse avec sa raison, pas par une page blanche", async () => {
  const gros = join(dir, "Projet", "gros.html");
  writeFileSync(gros, Buffer.alloc(33 * 1024 * 1024, 32));
  const r = await fiche("gros.html");
  rmSync(gros);
  assert.equal(r.status, 400);
  assert.match(((await r.json()) as any).error, /trop gros pour un aperçu/);
});

test("une page isolée n'a aucune prise sur le service, même avec le jeton en main", async () => {
  // Son origine est opaque (« null ») : refusée proprement, pas une erreur du service.
  const r = await fetch(`http://${base}/api/sessions`, { headers: { ...auth, origin: "null" } });
  assert.equal(r.status, 403);
  const autre = await fetch(`http://${base}/api/sessions`, { headers: { ...auth, origin: "http://ailleurs.example" } });
  assert.equal(autre.status, 403);
  assert.equal((await fetch(`http://${base}/api/sessions`, { headers: { ...auth, origin: `http://${base}` } })).status, 200);
});

test("une session supprimée emporte son adresse d'aperçu", async () => {
  const f = (await (await fiche("notes.md")).json()) as any;
  assert.equal((await fetch(`http://${base}${f.raw}`)).status, 200);
  assert.equal((await fetch(`http://${base}/api/sessions/${sid}`, { method: "DELETE", headers: { authorization: auth.authorization } })).status, 200);
  assert.equal((await fetch(`http://${base}${f.raw}`)).status, 404);
});

test("toute page de l'écran porte sa politique de contenu ; un aperçu garde la sienne, même dans sa fenêtre", async () => {
  for (const adresse of ["/", "/index.html", "/session/quelconque"]) {
    const r = await fetch(`http://${base}${adresse}`);
    assert.match(await r.text(), /<title>HUD/);
    const csp = r.headers.get("content-security-policy") ?? "";
    assert.match(csp, /default-src 'self'; img-src 'self' data: blob:;/, adresse);
    assert.ok(csp.includes(`ws://${base} `) && csp.includes("frame-ancestors 'none'"), adresse);
  }
  assert.equal((await fetch(`http://${base}/sw.js`)).headers.get("content-security-policy"), null);

  const autre = (await (await fetch(`http://${base}/api/sessions`, { method: "POST", headers: auth, body: JSON.stringify({ provider: "claude", cwd: join(dir, "Projet") }) })).json()) as { id: string };
  const f = (await (await fetch(`http://${base}/api/sessions/${autre.id}/file?path=site/index.html`, { headers: auth })).json()) as { raw: string };
  assert.match((await fetch(`http://${base}${f.raw}`)).headers.get("content-security-policy") ?? "", /^sandbox /);
  const fenetre = await fetch(`http://${base}/fenetre${f.raw}`);
  assert.equal(fenetre.status, 200);
  assert.match(fenetre.headers.get("content-security-policy") ?? "", /^default-src 'none'; frame-src 'self';/);
  assert.ok((await fenetre.text()).includes(`src="${f.raw}"`));
  assert.equal((await fetch(`http://${base}/fenetre/api/sessions`)).status, 404);
});
