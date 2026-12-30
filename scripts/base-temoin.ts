// Fabrique une base témoin avec le code d'une ancienne version, pour l'essai de mise à jour
// (`apps/daemon/test/mise-a-jour.test.ts`). À lancer une fois par version à garder :
//   node scripts/base-temoin.ts <commit ou étiquette> <nom>
// C'est l'ancien code qui écrit, jamais une copie de son schéma tenue à la main.
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { pathToFileURL } from "node:url";

const [ref, nom] = process.argv.slice(2);
if (!ref || !nom) throw new Error("usage : node scripts/base-temoin.ts <commit ou étiquette> <nom>");
const racine = join(import.meta.dirname, "..");
const temp = mkdtempSync(join(tmpdir(), "hud-temoin-"));
try {
  const archive = join(temp, "code.tar");
  execFileSync("git", ["-C", racine, "archive", "--format=tar", "-o", archive, ref, "package.json", "apps/daemon", "packages"]);
  execFileSync("tar", ["-xf", "code.tar"], { cwd: temp });
  const version = (JSON.parse(readFileSync(join(temp, "package.json"), "utf8")) as { version?: string }).version ?? ref;
  const { Store } = await import(pathToFileURL(join(temp, "apps/daemon/src/store.ts")).href);
  const fichier = join(temp, "state.db");
  const s = new Store(fichier);

  s.createSection({ id: "sec-1", name: "Atelier", position: 1 });
  s.updateSection("sec-1", { collapsed: true });
  s.setSetting("reglage-temoin", { seuil: 50, texte: "été, « guillemets »" });
  s.savePush({ endpoint: "https://exemple.invalid/1", p256dh: "cle-publique-temoin", auth: "auth-temoin" });
  for (const [id, provider, model] of [["mere", "claude", "claude-opus-5-5"], ["fille", "antigravity", null], ["ancienne", "claude", null]] as const)
    s.createSession({ id, provider, title: `Session ${id}`, cwd: "/projets/temoin", model, mode: "default" });
  s.placeSession("mere", { sectionId: "sec-1" });
  s.placeSession("fille", { parentId: "mere" });
  s.updateSession("mere", { status: "running", effort: "high", titleFixed: true, pinned: true, providerSessionId: "chez-claude-1", always: ["Bash"] });
  s.updateSession("ancienne", { archived: true });
  for (let i = 1; i <= 3; i++) {
    s.appendEvent("mere", "claude", "user_message", { text: `Demande ${i} : relis la girafe`, clientId: `c${i}` });
    s.appendEvent("mere", "claude", "tool_use_start", { toolCallId: `t${i}`, title: "Edit", kind: "edit", status: "pending", input: { file_path: `/projets/temoin/f${i}.ts` }, paths: [`/projets/temoin/f${i}.ts`] });
    s.appendEvent("mere", "claude", "tool_use_update", { toolCallId: `t${i}`, status: "completed", output: "ok" });
    s.appendEvent("mere", "claude", "assistant_text_delta", { text: `Réponse ${i}, avec l'apostrophe` });
    s.appendEvent("mere", "claude", "turn_complete", { stopReason: "end_turn", durationMs: 1000 * i });
  }
  s.appendEvent("fille", "antigravity", "user_message", { text: "Chez la fille" });
  s.appendEvent("ancienne", "claude", "user_message", { text: "Une archive" });
  s.close();

  // En texte : le dépôt garde quelque chose qui se relit, et la base se refait à l'identique sur chaque système.
  const db = new DatabaseSync(fichier);
  const q = (v: unknown) => (v === null ? "NULL" : typeof v === "number" ? String(v) : `'${String(v).replaceAll("'", "''")}'`);
  const lignes = [`-- Base écrite par HUD ${version} (scripts/base-temoin.ts). Ne se modifie pas à la main.`];
  const tables = db.prepare("SELECT name, sql FROM sqlite_master WHERE type = 'table' AND name IN ('sessions','events','push_subs','sections','settings') ORDER BY name").all() as { name: string; sql: string }[];
  for (const t of tables) {
    lignes.push(`${t.sql};`);
    for (const r of db.prepare(`SELECT * FROM ${t.name}`).all()) lignes.push(`INSERT INTO ${t.name} (${Object.keys(r).join(", ")}) VALUES (${Object.values(r).map(q).join(", ")});`);
  }
  db.close();
  writeFileSync(join(racine, "apps/daemon/test/bases", `${nom}.sql`), `${lignes.join("\n")}\n`);
  console.log(`${nom}.sql : HUD ${version}, ${lignes.length} lignes`);
} finally {
  rmSync(temp, { recursive: true, force: true });
}
