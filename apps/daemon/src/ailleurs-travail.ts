// Le côté « autre fil » de `ailleurs.ts` : il reçoit un nom de lecture et ses arguments, et rend le résultat.
import { parentPort } from "node:worker_threads";
import { gitState, listGitRepos, listProjects } from "./git.ts";
import { getHarnaisOverview } from "./harnais.ts";
import { lireDepot, racineDe } from "./depot.ts";

/** Des lectures seules, qui ne gardent rien d'un appel à l'autre : c'est ce qui leur permet de tourner à part. */
export const LECTURES = {
  git: (cwd: string) => gitState(cwd),
  // `tour` : après un geste, la lecture ne se confond pas avec celle d'avant.
  depot: (cwd: string, _tour: number, court?: boolean) => lireDepot(cwd, court),
  racine: (cwd: string) => racineDe(cwd),
  depots: (...a: Parameters<typeof listGitRepos>) => listGitRepos(...a),
  harnais: (roots: string[]) => getHarnaisOverview(roots, listProjects(roots)),
};

parentPort?.on("message", async ({ n, nom, args }: { n: number; nom: keyof typeof LECTURES; args: unknown[] }) => {
  try {
    parentPort!.postMessage({ n, ok: await (LECTURES[nom] as (...a: unknown[]) => unknown)(...args) });
  } catch (e) {
    parentPort!.postMessage({ n, erreur: (e as Error).message });
  }
});
