/**
 * Audit déc. 2026 (§3.1, PERF-5) — en-têtes de cache des routes API publiques.
 *
 * Les caches serveur en mémoire sont propres à chaque instance Vercel : deux chargements
 * consécutifs pouvaient tomber sur deux instances différentes et montrer deux résultats différents.
 * Une réponse COMPLÈTE est donc mise en cache par le CDN de Vercel (partagé par tous les visiteurs) :
 * tout le monde reçoit exactement la même réponse pendant `sMaxAge` secondes, puis la copie
 * périmée est servie tout de suite pendant qu'une nouvelle se prépare en arrière-plan.
 *
 * Une réponse PARTIELLE (un magasin ou des détails Flipp n'ont pas répondu) n'est jamais mise en
 * cache : le prochain chargement réessaie au lieu de garder un résultat incomplet.
 *
 * Ces routes ne lisent ni témoin (cookie) ni identité : la même adresse donne la même réponse à
 * tout le monde, donc rien de personnel n'est mis en cache.
 */

export interface CdnCacheOptions {
  /** Durée pendant laquelle le CDN sert la copie sans revalider (secondes). */
  sMaxAge?: number;
  /** Durée pendant laquelle une copie périmée peut être servie pendant la revalidation (secondes). */
  staleWhileRevalidate?: number;
  /** Durée de fraîcheur dans le navigateur lui-même (secondes). */
  browserMaxAge?: number;
}

export function publicCacheControl(options: CdnCacheOptions = {}): string {
  const sMaxAge = options.sMaxAge ?? 600;
  const swr = options.staleWhileRevalidate ?? 3600;
  const browserMaxAge = options.browserMaxAge ?? 30;
  return `public, max-age=${browserMaxAge}, s-maxage=${sMaxAge}, stale-while-revalidate=${swr}`;
}

export const NO_STORE = "no-store";

/** En-têtes pour une réponse : partagée par le CDN si complète, jamais mise en cache sinon. */
export function cacheHeadersFor(complete: boolean, options?: CdnCacheOptions): Record<string, string> {
  return { "Cache-Control": complete ? publicCacheControl(options) : NO_STORE };
}
