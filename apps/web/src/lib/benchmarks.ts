// La lecture du Benchmark par l'écran. Avant le 22/12, tout échec était avalé : la feuille restait sur
// « Chargement… » pour toujours, sans dire pourquoi, alors que le service répondait bien.

/** Le pire relevé du service : 5 pages d'Artificial Analysis à 15 s chacune, plus une marge. */
export const BENCHMARK_WAIT_MS = 90_000;

export type Charge<T> = { ok: true; data: T } | { ok: false; error: string };

/** Lance la lecture ; un échec ou un silence au-delà de `waitMs` devient une erreur à afficher. */
export async function chargeBenchmark<T>(lire: () => Promise<T>, waitMs: number = BENCHMARK_WAIT_MS): Promise<Charge<T>> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const silence = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`le service ne répond pas après ${Math.round(waitMs / 1000)} s`)), waitMs);
  });
  try {
    return { ok: true, data: await Promise.race([lire(), silence]) };
  } catch (e) {
    const raison = (e instanceof Error ? e.message : String(e)).replace(/\.+$/, "") || "erreur inconnue";
    return { ok: false, error: `Le benchmark n'a pas pu être lu : ${raison}.` };
  } finally {
    clearTimeout(timer);
  }
}
