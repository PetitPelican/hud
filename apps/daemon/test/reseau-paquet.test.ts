// Le paquet du réseau privé : empreinte, signature, puis fichiers inchangés. Faux téléchargement, faux déballage.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { EDITEUR, preparerPaquet, VerificationEchouee, type OptionsPaquet } from "../src/reseau-paquet.ts";

const racine = mkdtempSync(join(tmpdir(), "hud-paquet-"));
after(() => rmSync(racine, { recursive: true, force: true }));
const CONTENU = "faux paquet";
const EMPREINTE = createHash("sha256").update(CONTENU).digest("hex");

let n = 0;
function monter(o: Partial<OptionsPaquet> = {}) {
  const vu = { telecharge: 0, deballe: 0, urls: [] as string[], signes: [] as string[] };
  const options: OptionsPaquet = {
    dossier: join(racine, `p${++n}`),
    arch: "x64",
    version: "9.9.9",
    empreinte: EMPREINTE,
    telecharger: async (url) => (vu.telecharge++, vu.urls.push(url), new Response(CONTENU)),
    signature: async (f) => (vu.signes.push(f), { statut: "Valid", editeur: EDITEUR }),
    deballer: async (_msi, dest) => {
      vu.deballe++;
      mkdirSync(join(dest, "PFiles64", "Tailscale"), { recursive: true });
      for (const f of ["tailscaled.exe", "tailscale.exe"]) writeFileSync(join(dest, "PFiles64", "Tailscale", f), f);
    },
    ...o,
  };
  return { options, vu };
}
const preparer = (o: OptionsPaquet, phases: string[] = []) => preparerPaquet(o, (a) => phases.push(a.phase));

test("téléchargé du site officiel, contrôlé, déballé, puis repris sans rien retélécharger", async () => {
  const { options, vu } = monter();
  const phases: string[] = [];
  const p = await preparer(options, phases);
  assert.ok(existsSync(p.daemon) && existsSync(p.cli));
  assert.equal(vu.urls[0], "https://pkgs.tailscale.com/stable/tailscale-setup-9.9.9-amd64.msi");
  assert.equal(vu.signes.length, 3); // le paquet et les deux programmes
  assert.ok(phases.includes("telechargement") && phases.includes("verification"));
  assert.deepEqual(await preparer(options), p);
  assert.equal(vu.telecharge, 1);
});

test("empreinte différente : le paquet n'est ni ouvert ni gardé", async () => {
  const { options, vu } = monter({ empreinte: "0".repeat(64) });
  await assert.rejects(preparer(options), (e: VerificationEchouee) => /empreinte/.test(e.detail) && /La vérification du programme a échoué/.test(e.message));
  assert.equal(vu.deballe, 0);
  assert.equal(existsSync(join(options.dossier, "9.9.9")), false);
  assert.equal(existsSync(join(options.dossier, "9.9.9.partiel")), false);
});

test("signature absente, ou d'un autre éditeur : refusé", async () => {
  for (const s of [{ statut: "NotSigned", editeur: "" }, { statut: "Valid", editeur: "CN=Quelqu'un d'autre" }, { statut: "HashMismatch", editeur: EDITEUR }]) {
    const { options, vu } = monter({ signature: async () => s });
    await assert.rejects(preparer(options), (e: VerificationEchouee) => /signature refusée/.test(e.detail) && /Rien n'a été installé/.test(e.message));
    assert.equal(vu.deballe, 0);
  }
});

test("un programme changé après vérification n'est pas lancé", async () => {
  const { options } = monter();
  const p = await preparer(options);
  writeFileSync(p.daemon, "autre chose");
  await assert.rejects(preparer(options), /a changé/);
  assert.equal(existsSync(p.daemon), false);
});

test("un processeur sans empreinte connue n'est pas servi", async () => {
  const { options, vu } = monter({ arch: "ia32", empreinte: undefined });
  await assert.rejects(preparer(options), /processeur/);
  assert.equal(vu.telecharge, 0);
});

test("une marque de vérification illisible compte comme un changement : effacé, puis retéléchargé", async () => {
  for (const abime of ["{ coupé", "", "null", "{}", '{"fichiers":{}}', '{"fichiers":{"daemon":{"chemin":1}}}']) {
    const { options, vu } = monter();
    const p = await preparer(options);
    const dossier = join(options.dossier, "9.9.9");
    writeFileSync(join(dossier, "verifie.json"), abime);
    writeFileSync(join(dossier, "reste"), "x");
    assert.deepEqual(await preparer(options), p, abime);
    assert.equal(vu.telecharge, 2, abime);
    assert.equal(existsSync(join(dossier, "reste")), false, abime);
  }
});
