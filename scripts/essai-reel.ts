// Essai réel : une session avec un vrai agent, pilotée par le chef d'orchestre.
//   node scripts/essai-reel.ts <claude|antigravity> <dossier> ["message"]
// Répond « autoriser » à chaque demande et affiche les événements normalisés.
import { SessionManager } from "../apps/daemon/src/sessions.ts";
import { Store } from "../apps/daemon/src/store.ts";
import type { NormalizedEvent, ProviderId } from "../packages/protocol/src/index.ts";

const provider = (process.argv[2] ?? "antigravity") as ProviderId;
const cwd = process.argv[3] ?? process.cwd();
const text = process.argv[4] ?? "Lis le fichier note.txt puis exécute la commande : echo bonjour. Réponds en une phrase.";
const store = new Store(":memory:");
const mgr = new SessionManager(store, { roots: [cwd] });
const counts: Record<string, number> = {};
let answer = "";
mgr.on("event", (e: NormalizedEvent) => {
  counts[e.type] = (counts[e.type] ?? 0) + 1;
  const p = e.payload as any;
  if (e.type === "assistant_text_delta") answer += p.text;
  else if (e.type === "tool_use_start") console.log(`  outil      ${p.kind.padEnd(8)} ${p.title}`);
  else if (e.type === "tool_use_update" && p.status) console.log(`  outil →    ${p.status}${p.output ? " : " + String(p.output).slice(0, 80).replace(/\n/g, " ") : ""}`);
  else if (e.type === "permission_request") {
    console.log(`  DEMANDE    ${p.title} | ${p.detail ?? ""} | options : ${p.options.map((o: any) => o.optionId).join(", ")}`);
    const allow = p.options.find((o: any) => o.kind === "allow_once");
    setTimeout(() => mgr.resolvePermission(e.sessionId, p.requestId, allow.optionId), 300);
  } else if (e.type === "error") console.log("  ERREUR     " + p.message);
  else if (e.type === "turn_complete") console.log(`  fin        ${p.stopReason} en ${Math.round(p.durationMs / 100) / 10} s`);
  else if (e.type === "session_info") console.log("  session    " + JSON.stringify(p));
});
const s = await mgr.create({ provider, cwd });
console.log(`session ${provider} : modèle ${s.model}, mode ${s.mode}, ${s.models.length} modèles, ${s.modes.length} modes`);
// ESSAI_MODE=accept-edits (ou auto, plan) : le mode de la session, pour voir ce qui demande encore.
if (process.env.ESSAI_MODE) {
  await mgr.setMode(s.id, process.env.ESSAI_MODE);
  console.log("mode       : " + process.env.ESSAI_MODE);
}
const done = new Promise<void>((r) => mgr.on("event", (e: NormalizedEvent) => (e.type === "turn_complete" || e.type === "error") && r()));
await mgr.prompt(s.id, text);
await Promise.race([done, new Promise((r) => setTimeout(r, 240000))]);
console.log("réponse    : " + answer.trim().replace(/\s+/g, " ").slice(0, 300));
console.log("événements : " + JSON.stringify(counts));
await mgr.shutdown();
store.close();
process.exit(counts.turn_complete ? 0 : 1);
