// Le canal par lequel git reçoit le jeton : un tube local au nom tiré au sort, ouvert le temps d'un envoi.
// Le jeton ne passe ni en argument, ni en variable d'environnement, ni par un fichier. Le paquet interroge
// GitHub deux fois (lire la branche, puis pousser) : le canal répond deux fois au plus, puis se ferme.
import { randomBytes, timingSafeEqual } from "node:crypto";
import { createServer, type Socket } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";

export const REPONSES = 2;

export type Canal = {
  /** À donner à git : l'adresse du tube et la clé d'une demande. Sans le tube ouvert, elles ne valent rien. */
  env: { HUD_CANAL: string; HUD_CANAL_CLE: string };
  fermer: () => Promise<void>;
};

const adresse = (nom: string) => (process.platform === "win32" ? `\\\\.\\pipe\\${nom}` : join(tmpdir(), nom + ".sock"));

export function ouvrirCanal(jeton: string, reponses = REPONSES): Promise<Canal> {
  const cle = randomBytes(32).toString("hex");
  const tube = adresse("hud-canal-" + randomBytes(16).toString("hex"));
  const vivants = new Set<Socket>();
  let reste = reponses;
  const s = createServer((c) => {
    vivants.add(c);
    c.on("close", () => vivants.delete(c));
    c.on("error", () => c.destroy());
    c.setTimeout(10_000, () => c.destroy());
    let recu = "";
    c.on("data", (d: Buffer) => {
      recu += d.toString("latin1");
      if (recu.length > 200) return void c.destroy();
      if (!recu.includes("\n")) return;
      const donnee = Buffer.from(recu.split("\n")[0]!);
      const attendue = Buffer.from(cle);
      if (reste <= 0 || donnee.length !== attendue.length || !timingSafeEqual(donnee, attendue)) return void c.destroy();
      reste--;
      if (reste <= 0) s.close();
      c.end(jeton);
    });
  });
  return new Promise((resolve, reject) => {
    s.once("error", reject);
    s.listen(tube, () => {
      resolve({
        env: { HUD_CANAL: tube, HUD_CANAL_CLE: cle },
        fermer: () =>
          new Promise<void>((fin) => {
            for (const c of vivants) c.destroy();
            if (!s.listening) return fin();
            s.close(() => fin());
          }),
      });
    });
  });
}
