// La liste des mots à ne jamais envoyer : lue comme le paquet la lit, écrite en un coup sans écraser une liste changée
// ailleurs, et servie à l'écran seul. Tout se passe dans un dossier personnel d'essai.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { motsDeListe } from "../../../packages/protocol/src/mentions.ts";
import { ecrisMentions, etatMentions, fichierMentions, maison, texteMentions } from "../src/mentions.ts";
import { relayToken } from "../src/relay.ts";
import { buildServer } from "../src/server.ts";
import { SessionManager } from "../src/sessions.ts";
import { Store } from "../src/store.ts";

function essai(fn: (file: string, dossier: string) => void): void {
  const dossier = mkdtempSync(join(tmpdir(), "hud-mentions-"));
  try {
    mkdirSync(join(dossier, ".claude"));
    fn(fichierMentions(dossier), dossier);
  } finally {
    rmSync(dossier, { recursive: true, force: true });
  }
}

test("les mots : une ligne chacun, sans les blancs autour, ni lignes vides ni notes ; un # au milieu reste", () => {
  assert.deepEqual(motsDeListe("# note\r\n  Alpha  \r\n\n   # autre note\nbêta gamma\ndelta # pas une note\u2028epsilon\n"), ["Alpha", "bêta gamma", "delta # pas une note", "epsilon"]);
  assert.deepEqual(motsDeListe("# rien\n\n   \n"), []);
});

test("le dossier personnel est celui que le paquet lit : HOME, puis USERPROFILE", () => {
  const avant = { HOME: process.env.HOME, USERPROFILE: process.env.USERPROFILE };
  try {
    process.env.HOME = "h";
    process.env.USERPROFILE = "u";
    assert.equal(maison(), "h");
    delete process.env.HOME;
    assert.equal(maison(), "u");
    assert.equal(maison("donné"), "donné");
  } finally {
    for (const [k, v] of Object.entries(avant)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }
});

test("pas de liste, puis écrite ; les notes et les fins de ligne restent ; aucune copie de l'ancienne", () =>
  essai((file, dossier) => {
    assert.deepEqual(etatMentions(file), { etat: "absente", mots: 0, marque: false, raison: null });
    assert.deepEqual(texteMentions(file), { texte: "", version: "absente" });
    assert.equal((ecrisMentions(file, "# mes mots\nAlpha\nBêta", "absente") as { mots: number }).mots, 2);
    assert.equal(readFileSync(file, "utf8"), "# mes mots\nAlpha\nBêta\n");
    writeFileSync(file, "# gardée\r\nAlpha\r\n");
    const lu = texteMentions(file) as { texte: string; version: string };
    ecrisMentions(file, lu.texte.replace(/\r\n/g, "\n") + "Gamma\n", lu.version);
    assert.equal(readFileSync(file, "utf8"), "# gardée\r\nAlpha\r\nGamma\r\n");
    assert.deepEqual(readdirSync(join(dossier, ".claude")), ["harnais-sauvegarde-mentions"]);
  }));

test("une liste changée ailleurs n'est pas écrasée, qu'elle ait été créée, modifiée ou retirée", () =>
  essai((file) => {
    writeFileSync(file, "Ailleurs\n");
    const refus = ecrisMentions(file, "Alpha\n", "absente") as { code: number; corps: { code: string; error: string } };
    assert.equal(refus.code, 409);
    assert.equal(refus.corps.code, "conflit");
    assert.doesNotMatch(refus.corps.error, /Ailleurs|Alpha/);
    assert.equal(readFileSync(file, "utf8"), "Ailleurs\n");
    const { version } = texteMentions(file) as { version: string };
    rmSync(file);
    assert.equal((ecrisMentions(file, "Alpha\n", version) as { code: number }).code, 409);
  }));

test("une liste sans mot ne s'enregistre pas : le paquet la tient pour absente", () =>
  essai((file) => {
    for (const texte of ["", "\n  \n", "# seulement une note\n", "\uFEFF# note\n"]) assert.equal((ecrisMentions(file, texte, "absente") as { code: number }).code, 400);
    assert.equal(etatMentions(file).etat, "absente");
    writeFileSync(file, "# note\n\n");
    assert.equal(etatMentions(file).etat, "vide");
  }));

test("illisible (autre codage, ou un dossier à sa place) : dit, jamais écrasé", () =>
  essai((file) => {
    const utf16 = Buffer.from("\uFEFFAlpha\r\n", "utf16le");
    writeFileSync(file, utf16);
    assert.equal(etatMentions(file).etat, "illisible");
    assert.equal((texteMentions(file) as { code: number }).code, 409);
    assert.equal((ecrisMentions(file, "Bêta\n", "absente") as { corps: { code: string } }).corps.code, "illisible");
    assert.deepEqual(readFileSync(file), utf16);
    rmSync(file);
    mkdirSync(file);
    assert.equal(etatMentions(file).etat, "illisible");
    assert.equal((ecrisMentions(file, "Bêta\n", "absente") as { code: number }).code, 409);
  }));

test("la marque invisible en tête est signalée, retirée de la saisie et à l'enregistrement", () =>
  essai((file) => {
    writeFileSync(file, "\uFEFFAlpha\n");
    assert.equal(etatMentions(file).marque, true);
    const lu = texteMentions(file) as { texte: string; version: string };
    assert.equal(lu.texte, "Alpha\n");
    assert.equal((ecrisMentions(file, lu.texte, lu.version) as { marque: boolean }).marque, false);
    assert.equal(readFileSync(file, "utf8"), "Alpha\n");
  }));

test("les routes : connexion exigée, jamais le relais d'un agent, l'état ne porte aucun mot, rien en cache", async () => {
  const dir = mkdtempSync(join(tmpdir(), "hud-mentions-routes-"));
  const store = new Store(":memory:");
  const token = "jeton-d-essai-0123456789abcdef";
  const srv = await buildServer({ config: { dataDir: dir, host: "127.0.0.1", port: 0, token, roots: [dir], webDir: null }, manager: new SessionManager(store, { roots: [dir] }), providers: () => [], claudeAppDir: () => null, homeDir: dir });
  const url = "/api/sauvegarde/mentions";
  const h = { authorization: `Bearer ${token}`, "content-type": "application/json" };
  try {
    for (const u of [url, `${url}/texte`]) assert.equal((await srv.inject({ method: "GET", url: u })).statusCode, 401);
    assert.equal((await srv.inject({ method: "PUT", url, headers: { "content-type": "application/json" }, payload: { texte: "x", version: "absente" } })).statusCode, 401);
    const relais = { authorization: `Bearer ${relayToken(token, "s1")}`, "x-cockpit-session": "s1" };
    assert.equal((await srv.inject({ method: "GET", url: `${url}/texte`, headers: relais })).statusCode, 401);
    const ecrit = await srv.inject({ method: "PUT", url, headers: h, payload: { texte: "Motsecret\n", version: "absente" } });
    assert.equal(ecrit.statusCode, 200);
    const etat = await srv.inject({ method: "GET", url, headers: h });
    assert.deepEqual(etat.json(), { etat: "ok", mots: 1, marque: false, raison: null });
    assert.equal(etat.headers["cache-control"], "no-store");
    const texte = await srv.inject({ method: "GET", url: `${url}/texte`, headers: h });
    assert.equal(texte.json().texte, "Motsecret\n");
    assert.equal(texte.headers["cache-control"], "no-store");
    for (const payload of [{ texte: "Motsecret\n" }, { texte: "Motsecret".repeat(8000), version: "x" }, { texte: "Motsecret\n", version: "vieille" }]) {
      const r = await srv.inject({ method: "PUT", url, headers: h, payload });
      assert.ok(r.statusCode >= 400);
      assert.doesNotMatch(r.body, /Motsecret/);
    }
  } finally {
    await srv.close();
    store.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
