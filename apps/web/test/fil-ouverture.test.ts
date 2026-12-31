// Ouvrir un livrable : le fichier se demande au poste qui le tient, et un même fichier n'a qu'une entrée au menu.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { SessionSummary } from "../../../packages/protocol/src/index.ts";
import { useStore } from "../src/lib/store.ts";

test("un autre poste : le fichier lui est demandé, et son adresse reste la sienne si l'on change de poste pendant la lecture", async () => {
  const vrai = globalThis.fetch;
  const demandes: string[] = [];
  let repondre = () => {};
  globalThis.fetch = ((url: string) => {
    demandes.push(url);
    return new Promise((ok) => (repondre = () => ok(new Response(JSON.stringify({ path: "a.html", name: "a.html", size: 1, kind: "html", raw: "/preview/jeton/a.html" })))));
  }) as typeof fetch;
  try {
    for (const apres of [null, "autre"]) {
      useStore.setState({ activeHostId: "portable" });
      const lu = useStore.getState().file("s1", "a.html");
      useStore.setState({ activeHostId: apres });
      repondre();
      const r = await lu;
      assert.ok("view" in r);
      assert.equal(r.view.raw, "/host-preview/portable/jeton/a.html");
    }
    assert.equal(demandes[0], "/api/host/portable/sessions/s1/file?path=a.html");
  } finally {
    globalThis.fetch = vrai;
    useStore.setState({ activeHostId: null });
  }
});

test("un même fichier, écrit en entier puis montré depuis le dossier, n'a qu'une entrée parmi les fichiers ouverts", () => {
  useStore.setState({ activeId: "s1", sessions: { s1: { id: "s1", cwd: "C:\\Atelier\\Site" } as SessionSummary }, openFiles: [], activeFile: null });
  try {
    const { openFile } = useStore.getState();
    openFile("C:/Atelier/Site/visites.html");
    openFile("docs/plan.md");
    openFile("visites.html");
    assert.deepEqual(useStore.getState().openFiles, ["C:/Atelier/Site/visites.html", "docs/plan.md"]);
    assert.equal(useStore.getState().activeFile, "C:/Atelier/Site/visites.html");
  } finally {
    useStore.setState({ activeId: null, sessions: {}, openFiles: [], activeFile: null, viewing: null });
  }
});
