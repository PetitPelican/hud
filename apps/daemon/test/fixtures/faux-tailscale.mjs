// Un faux « tailscale » : le programme (`daemon`) attend, la commande (`cli`) lit et écrit un état dans un fichier.
// Aucun réseau. L'essai pilote l'état ; chaque appel est noté dans `<fichier>.appels`.
import { appendFileSync, existsSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs";

const [role, fichier, ...args] = process.argv.slice(2);
const lire = () => (existsSync(fichier) ? JSON.parse(readFileSync(fichier, "utf8")) : {});
const ecrire = (changes) => {
  writeFileSync(fichier + ".tmp", JSON.stringify({ ...lire(), ...changes }));
  renameSync(fichier + ".tmp", fichier);
};
const attendre = () => setInterval(() => {}, 1000);

if (role === "daemon") {
  appendFileSync(fichier + ".pids", `daemon ${process.pid}\n`);
  appendFileSync(fichier + ".appels", JSON.stringify(["daemon", ...args]) + "\n");
  if (lire().daemonMeurt) process.exit(3);
  attendre();
} else {
  const verbe = args.filter((a) => !a.startsWith("--socket="));
  appendFileSync(fichier + ".appels", JSON.stringify(verbe) + "\n");
  const etat = lire();
  const blindage = () => ({ ShieldsUp: etat.ignoreBlindage ? false : verbe.includes("--shields-up=true"), RouteAll: !verbe.includes("--accept-routes=false"), WantRunning: true });
  if (verbe[0] === "status") process.stdout.write(JSON.stringify({ BackendState: etat.BackendState ?? "NeedsLogin", AuthURL: etat.AuthURL ?? "", Peer: etat.Peer ?? {} }));
  else if (verbe[1] === "prefs") process.stdout.write(JSON.stringify(etat.prefs ?? { ShieldsUp: false, RouteAll: true, WantRunning: false }));
  else if (verbe[1] === "watch-ipn") {
    appendFileSync(fichier + ".pids", `veille ${process.pid}\n`);
    let vu = 0;
    setInterval(() => {
      const t = existsSync(fichier) ? statSync(fichier).mtimeMs : 0;
      if (t !== vu) process.stdout.write("{}\n"), (vu = t);
    }, 20);
  } else if (verbe[0] === "login") {
    appendFileSync(fichier + ".pids", `connexion ${process.pid}\n`);
    const lien = etat.lienDonne ?? "https://login.tailscale.com/a/secret-de-connexion";
    ecrire({ AuthURL: lien });
    process.stderr.write(`To authenticate, visit:\n\n\t${lien}\n`);
    if (etat.loginEchoue) process.exit(1);
    const t = setInterval(() => {
      if (!lire().autorise) return;
      clearInterval(t);
      ecrire({ BackendState: "Running", AuthURL: "", prefs: blindage() });
      process.exit(0);
    }, 20);
  } else if (verbe[0] === "up") ecrire({ BackendState: "Running", prefs: blindage() });
  else if (verbe[0] === "set") ecrire({ prefs: { ...etat.prefs, ShieldsUp: true, RouteAll: false } });
  else if (verbe[0] === "down") ecrire({ BackendState: "Stopped" });
}
