// Les grosses lectures du disque, hors du fil principal. Le service n'en a qu'un : pendant qu'il parcourait les dossiers
// de l'atelier (1,2 s) ou lançait git (jusqu'à 0,4 s par lancement sous Windows), plus rien ne répondait, ni les
// messages, ni les autres pages (mesuré le 28/12).
import { SHARE_ENV, Worker } from "node:worker_threads";
import type { LECTURES } from "./ailleurs-travail.ts";

type Lectures = typeof LECTURES;
type Attente = { ok: (v: any) => void; ko: (e: Error) => void };

export class Ailleurs {
  private fil: Worker | null = null;
  private n = 0;
  private readonly attentes = new Map<number, Attente>();
  /** La même lecture demandée deux fois pendant qu'elle tourne n'est faite qu'une fois. */
  private readonly enCours = new Map<string, Promise<unknown>>();

  lire<K extends keyof Lectures>(nom: K, ...args: Parameters<Lectures[K]>): Promise<Awaited<ReturnType<Lectures[K]>>> {
    const cle = JSON.stringify([nom, args]);
    const deja = this.enCours.get(cle);
    if (deja) return deja as any;
    const p = new Promise<any>((ok, ko) => {
      const n = ++this.n;
      this.attentes.set(n, { ok, ko });
      this.ouvrir().postMessage({ n, nom, args });
    }).finally(() => this.enCours.delete(cle));
    this.enCours.set(cle, p);
    return p;
  }

  private ouvrir(): Worker {
    if (this.fil) return this.fil;
    // L'environnement est partagé, pas copié : dans une copie, Windows perd sa variable « Path » lue « PATH », et git
    // devient introuvable (vu sur la machine du CI le 30/12).
    const fil = new Worker(new URL("./ailleurs-travail.ts", import.meta.url), { env: SHARE_ENV });
    fil.unref(); // il ne retient jamais le service qui s'arrête
    fil.on("message", ({ n, ok, erreur }: { n: number; ok?: unknown; erreur?: string }) => {
      const a = this.attentes.get(n);
      this.attentes.delete(n);
      if (erreur !== undefined) a?.ko(new Error(erreur));
      else a?.ok(ok);
    });
    // Un fil qui tombe rend une erreur à ceux qui l'attendent ; la lecture suivante en ouvre un neuf.
    const tombe = (e: Error) => {
      if (this.fil !== fil) return;
      this.fil = null;
      const tous = [...this.attentes.values()];
      this.attentes.clear();
      for (const a of tous) a.ko(e);
    };
    fil.on("error", tombe);
    fil.on("exit", () => tombe(new Error("la lecture s'est interrompue")));
    return (this.fil = fil);
  }

  async fermer(): Promise<void> {
    await this.fil?.terminate();
  }
}
