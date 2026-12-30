// Un agent qui ferme son entrée ou meurt pendant une écriture ne ferme que sa connexion : sans écouteur, l'erreur
// devenait une exception imprévue et arrêtait tout le service (audit d'Archi, 28/12, H4).
import assert from "node:assert/strict";
import { test } from "node:test";
import { AcpConnection } from "../src/acp.ts";

const attendre = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** Un agent qui ne lit rien puis sort, ou qui ferme son entrée et reste en vie un moment (Windows ne le dit qu'à sa fin). */
const agent = (genre: "sort" | "ferme") =>
  new AcpConnection(
    {
      command: process.execPath,
      args: ["-e", genre === "sort" ? "process.stdin.pause(); process.stdout.write('pret\\n'); setTimeout(() => process.exit(3), 500)" : "require('fs').closeSync(0); process.stdout.write('pret\\n'); setTimeout(() => process.exit(0), 1500)"],
    },
    process.cwd(),
  );

for (const genre of ["sort", "ferme"] as const) {
  test(`une écriture vers un agent qui ${genre === "sort" ? "meurt" : "ferme son entrée"} : sa connexion se ferme, rien d'autre`, async () => {
    const imprevues: Error[] = [];
    const noter = (e: Error) => imprevues.push(e);
    process.on("uncaughtException", noter);
    try {
      const c = agent(genre);
      const ferme = new Promise<string>((r) => c.once("close", r));
      await attendre(250);
      const demande = c.request("session/prompt", { t: "x".repeat(300_000) }).then(() => "répondu", (e: Error) => e.message);
      const coups = setInterval(() => c.notify("session/cancel", { t: "x".repeat(1000) }), 20);
      const raison = await Promise.race([ferme, attendre(3500).then(() => "jamais fermée")]);
      clearInterval(coups);
      assert.notEqual(raison, "jamais fermée");
      assert.notEqual(await demande, "répondu", "la demande en vol échoue, elle n'attend pas pour rien");
      await attendre(100);
      assert.deepEqual(imprevues.map((e) => e.message), []);
      c.close();
    } finally {
      process.off("uncaughtException", noter);
    }
  });
}
