// Un seul envoi à la fois : le premier tient un tube local propre au dossier de données, que le système libère
// même si le processus meurt. Le suivant s'y connecte pour ramener la fenêtre devant, et s'arrête. Le service s'y
// connecte sans rien dire, pour savoir si une fenêtre est ouverte.
import { createHash } from "node:crypto";
import { rmSync } from "node:fs";
import { connect, createServer, type Server } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

export function tubeVerrou(dataDir: string): string {
  const n = "hud-envoi-" + createHash("sha256").update(resolve(dataDir).toLowerCase()).digest("hex").slice(0, 24);
  return process.platform === "win32" ? `\\\\.\\pipe\\${n}` : join(tmpdir(), n + ".sock");
}

/** Prend le verrou, ou `null` s'il est tenu. `devant` : appelé quand un second envoi est demandé. */
export function prendreVerrou(dataDir: string, devant: () => void): Promise<Server | null> {
  const tube = tubeVerrou(dataDir);
  const essai = () =>
    new Promise<Server | null>((ok, ko) => {
      const s = createServer((c) => {
        c.on("error", () => c.destroy());
        c.on("data", (d: Buffer) => {
          if (d.toString("latin1").startsWith("devant")) devant();
          c.end();
        });
        c.on("end", () => c.end());
      });
      s.once("error", (e: NodeJS.ErrnoException) => (e.code === "EADDRINUSE" || e.code === "EACCES" ? ok(null) : ko(e)));
      s.listen(tube, () => ok(s));
    });
  return essai().then(async (s) => {
    if (s || process.platform === "win32" || (await envoiOuvert(dataDir))) return s;
    rmSync(tube, { force: true }); // hors de Windows, un processus tué laisse son fichier derrière lui
    return essai();
  });
}

/** Une fenêtre d'envoi est-elle ouverte ? `devant` la ramène au premier plan. */
export function envoiOuvert(dataDir: string, devant = false): Promise<boolean> {
  return new Promise((ok) => {
    const c = connect(tubeVerrou(dataDir), () => {
      if (devant) c.write("devant\n");
      c.end();
      ok(true);
    });
    c.setTimeout(2000, () => (c.destroy(), ok(false)));
    c.on("error", () => ok(false));
  });
}
