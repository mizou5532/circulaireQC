/**
 * Audit déc. 2026 (§3.1, PERF-4, PERF-5) — petits outils asynchrones sans dépendance.
 *
 *  - `mapWithConcurrency` : traite une liste avec au plus N appels réseau simultanés (au lieu de
 *    lancer 600 requêtes d'un coup vers Flipp ou de les enchaîner une par une).
 *  - `singleFlight` : si la même tâche (même clé) est déjà en cours, les appels suivants attendent
 *    son résultat au lieu de relancer une reconstruction complète (deux visiteurs à cache froid =
 *    UNE seule reconstruction).
 */

export async function mapWithConcurrency<T, R>(
  items: readonly T[],
  limit: number,
  worker: (item: T, index: number) => Promise<R>
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;
  const lanes = Math.max(1, Math.min(limit, items.length));
  await Promise.all(
    Array.from({ length: lanes }, async () => {
      while (next < items.length) {
        const index = next++;
        results[index] = await worker(items[index], index);
      }
    })
  );
  return results;
}

const inflight = new Map<string, Promise<unknown>>();

export function singleFlight<T>(key: string, task: () => Promise<T>): Promise<T> {
  const existing = inflight.get(key);
  if (existing) return existing as Promise<T>;
  const promise = task();
  inflight.set(key, promise);
  const clear = () => {
    if (inflight.get(key) === promise) inflight.delete(key);
  };
  promise.then(clear, clear);
  return promise;
}

/** Nombre de tâches en cours (tests). */
export function inflightCount(): number {
  return inflight.size;
}
