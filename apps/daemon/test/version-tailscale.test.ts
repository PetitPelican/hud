// Le contrôle de la version épinglée du réseau privé, avec de fausses réponses : aucun réseau.
import assert from "node:assert/strict";
import { test } from "node:test";
import { verifierVersion } from "../../../scripts/version-tailscale.ts";
import { EMPREINTES, VERSION } from "../src/reseau-paquet.ts";

const [majeur, mineur] = VERSION.split(".").map(Number) as [number, number];
const vus: string[] = [];
function site(publiee: unknown, empreinte: (arch: string) => Response = (a) => new Response(EMPREINTES[a === "amd64" ? "x64" : a]!)) {
  return async (url: string) => {
    vus.push(url);
    if (url.endsWith("?mode=json")) return publiee instanceof Response ? publiee : Response.json({ MSIsVersion: publiee });
    return empreinte(/-(amd64|arm64)\.msi\.sha256$/.exec(url)![1]!);
  };
}

test("à jour, ou une seule version stable de retard : rien à dire", async () => {
  for (const v of [VERSION, `${majeur}.${mineur}.99`, `${majeur}.${mineur + 2}.0`]) assert.deepEqual((await verifierVersion(site(v))).problemes, [], v);
  assert.ok(vus.includes("https://pkgs.tailscale.com/stable/?mode=json"));
  assert.ok(vus.includes(`https://pkgs.tailscale.com/stable/tailscale-setup-${VERSION}-arm64.msi.sha256`));
});

test("deux versions stables de retard, ou une majeure : échec", async () => {
  for (const v of [`${majeur}.${mineur + 4}.0`, `${majeur + 1}.0.0`]) assert.match((await verifierVersion(site(v))).problemes.join(), new RegExp(`retard.*${v.replaceAll(".", "\\.")}`), v);
});

test("une empreinte publiée qui diffère : échec ; illisible : dite, sans échec", async () => {
  const autre = await verifierVersion(site(VERSION, () => new Response("0".repeat(64))));
  assert.equal(autre.problemes.length, 2);
  assert.match(autre.problemes[0]!, /empreinte/);
  for (const r of [() => new Response("absent", { status: 404 }), () => new Response("<html>")]) {
    const bilan = await verifierVersion(site(VERSION, r));
    assert.deepEqual(bilan.problemes, []);
    assert.match(bilan.lignes.join(), /empreinte publiée non lue/);
  }
});

test("une liste des versions illisible fait échouer : rien n'est supposé à jour", async () => {
  await assert.rejects(verifierVersion(site(new Response("panne", { status: 500 }))), /HTTP 500/);
  await assert.rejects(verifierVersion(site(undefined)), /version publiée/);
});
