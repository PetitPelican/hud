import assert from "node:assert/strict";
import { test } from "node:test";
import { lienDeConnexion } from "../../../packages/protocol/src/reseau.ts";
import { adressePrivee } from "../src/lib/reseauPrive.ts";

test("seules les adresses du réseau privé cochent la case d'office", () => {
  for (const u of ["https://bureau.essai.ts.net", "http://BUREAU.essai.ts.net.:4400", "http://100.64.0.2:4400", "http://100.127.255.1"]) assert.equal(adressePrivee(u), true, u);
  for (const u of ["", "pas une adresse", "https://poste.exemple.dev", "http://100.63.0.1", "http://100.128.0.1", "http://192.168.1.20", "https://ts.net.exemple.dev"]) assert.equal(adressePrivee(u), false, u);
});

test("seul un lien vers la connexion de Tailscale est proposé", () => {
  assert.equal(lienDeConnexion("https://login.tailscale.com/a/abc"), "https://login.tailscale.com/a/abc");
  for (const l of [undefined, "", "pas une adresse", "http://login.tailscale.com/a", "https://login.tailscale.com.invalid/a", "https://x.login.tailscale.com/a", "https://login.tailscale.com:8443/a", "https://moi@login.tailscale.com/a", "https://login.tailscale.com@invalid.invalid/a", "javascript:alert(1)"]) assert.equal(lienDeConnexion(l), null, String(l));
});
