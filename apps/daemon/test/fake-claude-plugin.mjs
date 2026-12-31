// Les commandes « plugin » de Claude Code, simulées : le marché se « télécharge » depuis FAKE_MARCHE et l'inscription
// s'écrit dans le dossier du compte d'essai. FAKE_POSE : le journal ; FAKE_PANNE : un fichier qui dit quoi faire rater.
import { appendFileSync, cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

export function plugin(a, done) {
  const compte = process.env.CLAUDE_CONFIG_DIR || join(homedir(), ".claude");
  appendFileSync(process.env.FAKE_POSE, JSON.stringify({ qui: "claude", args: a, cwd: process.cwd() }) + "\n");
  const panne = existsSync(process.env.FAKE_PANNE) ? readFileSync(process.env.FAKE_PANNE, "utf8") : "";
  const paquet = join(compte, "plugins", "marketplaces", "atelier");
  if (/^plugin marketplace (add|update) /.test(a)) {
    const geste = a.split(" ")[2];
    if (panne === geste) done(1, "réseau coupé");
    cpSync(process.env.FAKE_MARCHE, paquet, { recursive: true });
    done(0, "{}");
  }
  if (a === "plugin install harnais@atelier --scope project --json") {
    if (panne === "install") done(1, "inscription refusée");
    const { version } = JSON.parse(readFileSync(join(paquet, ".claude-plugin", "plugin.json"), "utf8"));
    mkdirSync(join(process.cwd(), ".claude"), { recursive: true });
    const lire = (f) => (existsSync(f) ? JSON.parse(readFileSync(f, "utf8")) : {});
    const reglages = join(process.cwd(), ".claude", "settings.json");
    const dit = lire(reglages);
    writeFileSync(reglages, JSON.stringify({ ...dit, enabledPlugins: { ...dit.enabledPlugins, "harnais@atelier": true } }));
    const registre = join(compte, "plugins", "installed_plugins.json");
    const deja = (lire(registre).plugins?.["harnais@atelier"] ?? []).filter((x) => x.projectPath !== process.cwd());
    writeFileSync(registre, JSON.stringify({ plugins: { "harnais@atelier": [...deja, { projectPath: process.cwd(), version }] } }));
    done(0, "{}");
  }
  done(2, "commande inconnue : " + a);
}
