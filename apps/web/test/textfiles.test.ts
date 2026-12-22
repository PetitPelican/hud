// Fichiers texte/code joints à un message : protection secrets, binaire, taille et empaquetage.
import assert from "node:assert/strict";
import { test } from "node:test";
import { formatBytes, isSecretFileName, MAX_TEXT_BYTES, MAX_TEXT_FILES, packTextFiles, prepareTextFile } from "../src/lib/textfiles.ts";

test("isSecretFileName bloque .env, clés privées et credentials mais autorise .env.example et le code", () => {
  assert.equal(isSecretFileName(".env"), true);
  assert.equal(isSecretFileName(".env.local"), true);
  assert.equal(isSecretFileName("id_rsa"), true);
  assert.equal(isSecretFileName("cert.pem"), true);
  assert.equal(isSecretFileName("server.key"), true);
  assert.equal(isSecretFileName("credentials.json"), true);
  assert.equal(isSecretFileName(".env.example"), false);
  assert.equal(isSecretFileName("app.ts"), false);
});

test("prepareTextFile et packTextFiles valident taille, binaire, secrets et formatent proprement", async () => {
  const ok = new File(["const x = 1;"], "demo.ts", { type: "text/plain" });
  const d = await prepareTextFile(ok, 0);
  assert.equal(d.name, "demo.ts");
  assert.equal(d.text, "const x = 1;");
  assert.equal(formatBytes(512), "512 o");
  assert.equal(formatBytes(2048), "2,0 Ko");

  await assert.rejects(() => prepareTextFile(new File(["SECRET=1"], ".env"), 0), /secrets/);
  await assert.rejects(() => prepareTextFile(new File(["ok"], "a.txt"), MAX_TEXT_FILES), /au plus/);
  await assert.rejects(() => prepareTextFile(new File(["a".repeat(MAX_TEXT_BYTES + 1)], "gros.txt"), 0), /200 Ko/);
  await assert.rejects(() => prepareTextFile(new File([new Uint8Array([65, 0, 66])], "bin.dat"), 0), /binaire/);

  assert.equal(
    packTextFiles([{ name: 'note "1".md', text: "bonjour" }], "résume"),
    `<fichier-joint nom="note '1'.md">\nbonjour\n</fichier-joint>\n\nrésume`,
  );
  assert.equal(packTextFiles([], "seul"), "seul");
});
