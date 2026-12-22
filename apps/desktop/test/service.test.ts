// Le service vu de l'application : reconnaître ce qui répond sur un port, lancer
// le service en fils, attendre qu'il réponde, l'arrêter — de gré, sinon de force.
import assert from "node:assert/strict";
import { createServer, type Server, type Socket } from "node:net";
import { join } from "node:path";
import { afterEach, test } from "node:test";
import { decide } from "../src/plan.ts";
import { freePort, launch, probe, waitReady, type Launched } from "../src/service.ts";

const FAUX = join(import.meta.dirname, "faux-service.mjs");
const JETON = "jeton-d-essai-0123456789abcdef";
const env = (over: Record<string, string> = {}) => ({ ...process.env, FAUX_JETON: JETON, ...over });

// Un essai qui échoue ne laisse pas de service derrière lui : il tiendrait le fichier d'essais ouvert.
const lances: Launched[] = [];
const lancer = (opts: Parameters<typeof launch>[0]): Launched => {
  const s = launch(opts);
  lances.push(s);
  return s;
};
afterEach(async () => {
  for (const s of lances.splice(0)) await s.stop(300);
});

test("un port libre est donné par le système, et on peut l'ouvrir", async () => {
  const port = await freePort();
  assert.ok(port > 1024 && port < 65536);
  const s: Server = createServer();
  await new Promise<void>((resolve, reject) => s.once("error", reject).listen(port, "127.0.0.1", resolve));
  await new Promise((r) => s.close(r));
});

test("le service se lance, répond, se reconnaît à notre jeton, puis s'arrête sur demande", async () => {
  const port = await freePort();
  assert.equal(await probe(port, JETON), "free");
  const lignes: string[] = [];
  const s = lancer({ entry: FAUX, port, env: env(), log: (l) => lignes.push(l) });
  await waitReady(port, s, 10000);
  assert.deepEqual(await probe(port, JETON), { cockpit: true, ours: true });
  assert.equal(decide(await probe(port, JETON)), "attach");
  // Un cockpit qui refuse notre jeton n'est pas le nôtre : on n'y branche pas la fenêtre.
  assert.deepEqual(await probe(port, "un-autre-jeton-0123456789"), { cockpit: true, ours: false });
  const t = Date.now();
  await s.stop();
  assert.equal(await s.exited, 0);
  assert.ok(Date.now() - t < 4000, "arrêt de gré, sans attendre le délai de force");
  assert.equal(await probe(port, JETON), "free");
  // Ce que dit le service arrive au journal, ligne par ligne.
  assert.deepEqual(lignes, ["service : faux service prêt", "service : seconde ligne"]);
  await s.stop(); // arrêter deux fois ne fait rien de plus
});

test("un port tenu par autre chose qu'un cockpit est pris, pas à nous", async () => {
  const port = await freePort();
  // Il écoute quand il le dit : sous charge, son démarrage peut dépasser le délai d'attente
  // ci-dessous, et une sonde lancée avant trouverait le port libre.
  let ecoute!: () => void;
  const pret = new Promise<void>((r) => (ecoute = r));
  const s = lancer({ entry: FAUX, port, env: env({ FAUX_MODE: "autre" }), log: (l) => l.includes("prêt") && ecoute() });
  // Il répond à la route de santé, mais sous un autre nom : ce n'est pas un cockpit.
  await assert.rejects(waitReady(port, s, 1200), /ne répond pas/);
  await pret;
  assert.equal(await probe(port, JETON), "busy");
  assert.equal(decide(await probe(port, JETON)), "elsewhere");
  await s.stop();
  // Quelque chose écoute sans jamais répondre : pris aussi.
  const prises: Socket[] = [];
  const muet = createServer((prise) => void prises.push(prise));
  await new Promise<void>((resolve) => muet.listen(port, "127.0.0.1", resolve));
  assert.equal(await probe(port, JETON, fetch, 400), "busy");
  for (const p of prises) p.destroy(); // il ne lit rien : il ne verrait jamais la connexion se fermer
  await new Promise((r) => muet.close(r));
});

test("un service qui sort au démarrage est dit tout de suite, avec son code", async () => {
  const port = await freePort();
  const lignes: string[] = [];
  const s = lancer({ entry: FAUX, port, env: env({ FAUX_MODE: "meurt" }), log: (l) => lignes.push(l) });
  const t = Date.now();
  await assert.rejects(waitReady(port, s, 10000), /arrêté au démarrage \(code 7\)/);
  assert.ok(Date.now() - t < 5000, "sans attendre le délai entier");
  assert.deepEqual(lignes, ["service : je ne démarre pas"]);
  await s.stop();
});

test("un service qui ne répond jamais fait échouer l'attente, et s'arrête quand même", async () => {
  const port = await freePort();
  const s = lancer({ entry: FAUX, port, env: env({ FAUX_MODE: "muet" }) });
  await assert.rejects(waitReady(port, s, 700), /ne répond pas/);
  await s.stop();
  assert.equal(await s.exited, 0);
});

test("un service sourd à la demande d'arrêt est coupé de force après le délai", async () => {
  const port = await freePort();
  const s = lancer({ entry: FAUX, port, env: env({ FAUX_MODE: "sourd" }) });
  await waitReady(port, s, 10000);
  const t = Date.now();
  await s.stop(500);
  const duree = Date.now() - t;
  assert.ok(duree >= 450 && duree < 4000, `coupé après le délai (${duree} ms)`);
  assert.notEqual(await s.exited, 0);
  assert.equal(await probe(port, JETON), "free");
});

test("si l'application disparaît, le canal se ferme et le service sort de lui-même", async () => {
  const port = await freePort();
  const s = lancer({ entry: FAUX, port, env: env() });
  await waitReady(port, s, 10000);
  s.child.disconnect();
  assert.equal(await s.exited, 3);
});

test("le port demandé est bien celui donné au service, quel que soit l'environnement reçu", async () => {
  const port = await freePort();
  const s = lancer({ entry: FAUX, port, env: env({ COCKPIT_PORT: "1" }) });
  await waitReady(port, s, 10000);
  await s.stop();
});
