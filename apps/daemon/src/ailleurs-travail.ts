// Le côté « autre fil » de `ailleurs.ts` : il reçoit un nom de lecture et ses arguments, et rend le résultat.
import { parentPort } from "node:worker_threads";
import { gitState, listGitRepos, listProjects } from "./git.ts";
import { getHarnaisOverview } from "./harnais.ts";
import { lireDepot, racineDe } from "./depot.ts";
import type { VueHistorique } from "../../../packages/protocol/src/depot.ts";
import { lireAppels } from "./journaux-conso.ts";

/** Des lectures seules : c'est ce qui leur permet de tourner à part. Ce que `appels` garde d'un appel à l'autre ne sort pas d'ici. */
export const LECTURES = {
  git: (cwd: string) => gitState(cwd),
  // `tour` : après un geste, la lecture ne se confond pas avec celle d'avant.
  depot: (cwd: string, _tour: number, court?: boolean, vue?: VueHistorique) => lireDepot(cwd, court, vue),
  racine: (cwd: string) => racineDe(cwd),
  depots: (...a: Parameters<typeof listGitRepos>) => listGitRepos(...a),
  appels: (...a: Parameters<typeof lireAppels>) => lireAppels(...a),
  harnais: (roots: string[], compte?: string) => getHarnaisOverview(roots, listProjects(roots), compte),
};

parentPort?.on("message", async ({ n, nom, args }: { n: number; nom: keyof typeof LECTURES; args: unknown[] }) => {
  try {
    parentPort!.postMessage({ n, ok: await (LECTURES[nom] as (...a: unknown[]) => unknown)(...args) });
  } catch (e) {
    parentPort!.postMessage({ n, erreur: (e as Error).message });
  }
});
