// Le décor de la démonstration, pour regarder le cockpit sans toucher aux vraies données :
// base et jeton à part, des dossiers d'essai, Claude remplacé par le faux agent des essais
// (COCKPIT_DEMO_CLAUDE=reel pour le vrai). Sert au service seul comme à l'application de bureau.
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";

/** Prépare les dossiers d'essai et règle l'environnement du processus ; rend le dossier de données. */
export function prepareDemo(): string {
  const home = join(tmpdir(), "cockpit-demo");
  // COCKPIT_DEMO_PROJETS : un dossier d'exemple neutre pour les captures publiques, sans le chemin personnel.
  const projets = process.env.COCKPIT_DEMO_PROJETS || join(homedir(), "essai-cockpit");
  mkdirSync(join(projets, "Projet-essai"), { recursive: true });
  // Une équipe « un dossier par agent », pour voir la barre latérale rangée en groupes.
  for (const agent of ["OPS", "QA"]) mkdirSync(join(projets, "Equipe", "agents", agent), { recursive: true });
  writeFileSync(join(projets, "Projet-essai", "note.txt"), "note d'essai\n");
  // Un dépôt git d'essai, avec un dépôt distant local : de quoi essayer la copie isolée, la validation
  // et l'envoi d'une branche sans que rien ne sorte de la machine.
  const depot = join(projets, "Depot-essai");
  if (!existsSync(join(depot, ".git"))) {
    const git = (cwd: string, ...args: string[]) => execFileSync("git", args, { cwd, stdio: "ignore" });
    mkdirSync(depot, { recursive: true });
    mkdirSync(home, { recursive: true });
    git(depot, "init", "-q", "-b", "main");
    git(depot, "config", "user.name", "Essai");
    git(depot, "config", "user.email", "essai@example.invalid");
    git(depot, "config", "commit.gpgsign", "false");
    writeFileSync(join(depot, "LISEZMOI.md"), ["# Dépôt d'essai", ""].join("\n"));
    git(depot, "add", "-A");
    git(depot, "commit", "-q", "-m", "Départ");
    const distant = join(home, "distant-essai.git");
    if (!existsSync(distant)) git(home, "init", "-q", "--bare", "distant-essai.git");
    git(depot, "remote", "add", "origin", distant);
  }
  // Une fausse app Claude, rangée comme la vraie (sections, sessions lancées par une autre) :
  // « Reprendre le rangement de l'app Claude » s'essaie sans toucher à la vraie.
  const app = join(home, "app-claude-essai");
  const scope = join(app, "claude-code-sessions", "compte", "orga");
  mkdirSync(scope, { recursive: true });
  const fiche = (id: string, title: string, cwd: string, parent?: string) =>
    writeFileSync(join(scope, `local_${id}.json`), JSON.stringify({ sessionId: `local_${id}`, cliSessionId: null, cwd, title, isArchived: false, lastActivityAt: Date.now(), ...(parent ? { spawnedFrom: { sessionId: `local_${parent}` } } : {}) }));
  fiche("qa", "EQ-QA", join(projets, "Equipe", "agents", "QA"));
  fiche("ops", "EQ-OPS", join(projets, "Equipe", "agents", "OPS"), "qa");
  fiche("projet", "Projet", join(projets, "Projet-essai"));
  writeFileSync(
    join(app, "claude_desktop_config.json"),
    JSON.stringify({
      preferences: {
        epitaxyPrefs: {
          "dframe-group-scopes": { "compte/orga": { groups: [{ id: "cg-projets", name: "Projets", mode: "code" }, { id: "cg-perso", name: "Perso", mode: "code" }], assignments: { "code:local_qa": "cg-projets", "code:local_projet": "cg-perso" } } },
          "dframe-code-sections": { "compte/orga": { sections: [{ id: "cg-projets", kind: "manual", order: 2 }, { id: "cg-perso", kind: "manual", order: 3 }] } },
        },
      },
    }),
  );
  process.env.COCKPIT_CLAUDE_APP_DIR ??= app;
  process.env.COCKPIT_HOME = home;
  process.env.COCKPIT_TOKEN = "demo-jeton-local-0123456789";
  process.env.COCKPIT_ROOTS = projets;
  process.env.COCKPIT_PORT ??= "4400";
  if (process.env.COCKPIT_DEMO_CLAUDE !== "reel") {
    // Le dossier personnel que le service et le paquet lisent pour la liste des mots à ne jamais envoyer : jamais la
    // vraie en démo. Le vrai Claude, lui, a besoin du sien.
    process.env.HOME = process.env.USERPROFILE = join(home, "maison");
    process.env.COCKPIT_AGENT_CLAUDE = JSON.stringify([process.execPath, join(import.meta.dirname, "..", "apps", "daemon", "test", "fake-agent.mjs")]);
    // Le faux Claude se dit connecté tant que ce fichier existe : Réglages, Comptes le montre et le change.
    // Il démarre connecté, comme un poste en service.
    process.env.FAKE_AUTH_FILE ??= join(home, "compte-claude-demo");
    writeFileSync(process.env.FAKE_AUTH_FILE, "1");
  }
  return home;
}
