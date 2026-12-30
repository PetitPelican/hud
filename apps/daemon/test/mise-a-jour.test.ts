// Mettre HUD à jour ne perd rien : des bases écrites par d'anciennes versions (scripts/base-temoin.ts) s'ouvrent avec
// le code d'aujourd'hui, tout s'y retrouve, et l'ancienne version peut encore y écrire si l'installation revient en arrière.
import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { Store } from "../src/store.ts";

const BASES = join(import.meta.dirname, "bases");
const TABLES = ["sessions", "events", "push_subs", "sections", "settings"];
type Ligne = Record<string, unknown>;

function lire(fichier: string): { lignes: Record<string, Ligne[]>; colonnes: Record<string, { name: string; notnull: number; dflt_value: unknown; pk: number }[]> } {
  const db = new DatabaseSync(fichier, { readOnly: true });
  try {
    return {
      lignes: Object.fromEntries(TABLES.map((t) => [t, db.prepare(`SELECT * FROM ${t} ORDER BY 1, 2`).all().map((r) => ({ ...r }))])),
      colonnes: Object.fromEntries(TABLES.map((t) => [t, db.prepare(`PRAGMA table_info(${t})`).all() as never])),
    };
  } finally {
    db.close();
  }
}

const temoins = readdirSync(BASES).filter((f) => f.endsWith(".sql"));

test("il y a une base témoin de la première version publique et une récente", () => {
  assert.ok(temoins.includes("premiere.sql") && temoins.length >= 2, temoins.join(", "));
});

for (const temoin of temoins) {
  test(`mise à jour depuis ${temoin} : rien ne se perd, et le retour arrière reste possible`, () => {
    const dossier = mkdtempSync(join(tmpdir(), "hud-maj-"));
    const fichier = join(dossier, "state.db");
    let s: Store | null = null;
    try {
      const db = new DatabaseSync(fichier);
      db.exec(readFileSync(join(BASES, temoin), "utf8"));
      db.close();
      const avant = lire(fichier);
      assert.equal(avant.lignes.sessions!.length, 3);

      s = new Store(fichier);
      s.preparerIndex();
      const mere = s.getSession("mere")!;
      assert.equal(mere.title, "Session mere");
      assert.equal(mere.effort, "high");
      assert.equal(mere.pinned, true);
      assert.equal(mere.titleFixed, true);
      assert.equal(mere.sectionId, "sec-1");
      assert.equal(mere.providerSessionId, "chez-claude-1");
      assert.deepEqual(mere.always, ["Bash"]);
      assert.equal(s.getSession("fille")!.parentId, "mere");
      assert.equal(s.getSession("ancienne")!.archived, true);
      assert.deepEqual(s.listSections().map((x) => [x.name, x.collapsed]), [["Atelier", true]]);
      assert.deepEqual(s.getSetting("reglage-temoin"), { seuil: 50, texte: "été, « guillemets »" });
      assert.equal(s.listPush().length, 1);
      assert.equal(s.eventsSince("mere", 0, "claude").length, 15);
      assert.ok(s.historiqueDepuis("mere", 0, "claude").length > 0);
      s.close();
      s = null;

      // Aucune ligne ni aucune valeur d'origine n'a bougé : de nouvelles colonnes, jamais d'anciennes changées.
      const apres = lire(fichier);
      for (const t of TABLES) {
        const reste = apres.lignes[t]!.map((r, i) => Object.fromEntries(Object.keys(avant.lignes[t]![i] ?? {}).map((c) => [c, r[c]])));
        assert.deepEqual(reste, avant.lignes[t], t);
        // L'ancienne version ignore les colonnes neuves : sans valeur par défaut, elle ne pourrait plus rien créer.
        const connues = new Set(avant.colonnes[t]!.map((c) => c.name));
        for (const c of apres.colonnes[t]!) if (!connues.has(c.name)) assert.ok(!c.notnull || c.dflt_value !== null, `${t}.${c.name} : obligatoire et sans valeur par défaut`);
      }

      // Le journal continue où il en était, et la recherche trouve l'ancien comme le neuf.
      s = new Store(fichier);
      s.preparerIndex();
      assert.equal(s.appendEvent("mere", "claude", "user_message", { text: "Après la mise à jour, un pélican" }).seq, 16);
      for (const [mot, seq] of [["girafe", 1], ["pélican", 16]] as const)
        assert.ok(s.search(mot).hits.some((h) => h.sessionId === "mere" && h.seq >= seq), mot);
      s.close();
      s = null;
    } finally {
      s?.close(); // une base restée ouverte cacherait, sous Windows, la raison de l'échec derrière celle du ménage
      rmSync(dossier, { recursive: true, force: true });
    }
  });
}
