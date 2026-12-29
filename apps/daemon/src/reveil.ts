// Le réveil : une voie réservée au harnais, pour qu'un agent Antigravity au repos sache qu'un message l'attend.
// Une prise locale, lisible du seul compte de la machine : sans jeton, et hors d'atteinte du réseau (la porte HTTP
// ne change pas). Elle ne reçoit qu'un dossier et un numéro ; le texte que l'agent lit est écrit ici.
import { chmodSync, rmSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { isAbsolute, join } from "node:path";

export type Reveil = "reveille" | "en_file" | "file_en_pause" | "file_pleine" | "deja_signale" | "pas_antigravity";

export const priseReveil = (dataDir: string): string => join(dataDir, "reveil.sock");

export const texteReveil = (numero: string): string => `Signal du harnais (n° ${numero}), pas un message de l'humain : un message d'un coéquipier t'attend.`;

export function ecouterReveil(chemin: string, reveiller: (dossier: string, numero: string) => Reveil): Promise<Server> {
  const server = createServer((req, res) => {
    const repondre = (code: number, corps: object) => res.writeHead(code, { "content-type": "application/json" }).end(JSON.stringify(corps));
    if (req.method !== "POST" || req.url !== "/reveil") return repondre(404, { erreur: "POST /reveil" });
    let recu = "";
    req.on("data", (d) => {
      recu += d;
      if (recu.length > 4096) req.destroy();
    });
    req.on("end", () => {
      let dossier: unknown, numero: unknown;
      try {
        ({ dossier, numero } = JSON.parse(recu) ?? {});
      } catch {
        /* illisible : refusé juste après */
      }
      const n = typeof numero === "number" ? String(numero) : numero;
      if (typeof dossier !== "string" || !isAbsolute(dossier) || typeof n !== "string" || !/^\d{1,12}$/.test(n)) return repondre(400, { erreur: "attendu : dossier (chemin complet) et numero (chiffres)" });
      try {
        const etat = reveiller(dossier, n);
        return repondre(etat === "pas_antigravity" ? 404 : 200, { etat });
      } catch (e) {
        return repondre(500, { erreur: (e as Error).message });
      }
    });
  });
  // Une prise restée d'un service arrêté empêcherait d'écouter. On n'arrive ici qu'une fois le port pris : il n'y en a pas d'autre.
  rmSync(chemin, { force: true });
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(chemin, () => {
      chmodSync(chemin, 0o600);
      resolve(server);
    });
  });
}
