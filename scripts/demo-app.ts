// L'application de bureau en mode démonstration : le même décor que le service
// seul, et ses réglages de fenêtre rangés à part des vrais.
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { join } from "node:path";
import { prepareDemo } from "./demo-env.ts";

const home = prepareDemo();
process.env.COCKPIT_DESKTOP_HOME = join(home, "application");
// COCKPIT_APP_EXE : essayer l'application fabriquée (son programme) au lieu des sources d'ici.
const built = process.env.COCKPIT_APP_EXE || null;
// Hors d'Electron, son paquet rend le chemin de son programme.
const electron = built ?? (createRequire(import.meta.url)("electron") as unknown as string);
// Le faux agent tourne avec le programme de l'application, comme le fera le vrai connecteur de Claude.
if (process.env.COCKPIT_DEMO_CLAUDE !== "reel") process.env.COCKPIT_AGENT_CLAUDE = JSON.stringify([electron, join(import.meta.dirname, "..", "apps", "daemon", "test", "fake-agent.mjs")]);
const child = spawn(electron, [...(built ? [] : [join(import.meta.dirname, "..", "apps", "desktop")]), ...process.argv.slice(2)], { stdio: "inherit", env: process.env });
child.on("exit", (code) => process.exit(code ?? 0));
