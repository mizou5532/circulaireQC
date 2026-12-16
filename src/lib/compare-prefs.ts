/**
 * Audit déc. 2026 (§7.6) — la « Précision stricte » du Comparer reste comme l'utilisateur l'a laissée
 * (avant : elle revenait à ON à chaque chargement, sans le dire). Gardée sur cet appareil seulement.
 */
export const STRICT_RELEVANCE_KEY = "circulaireqc_compare_strict_v1";

interface PrefStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

function browserStorage(): PrefStorage | null {
  try {
    return typeof window !== "undefined" ? window.localStorage : null;
  } catch {
    return null;
  }
}

/** ON par défaut ; OFF seulement si l'utilisateur l'a éteinte. */
export function readStrictRelevance(storage: PrefStorage | null = browserStorage()): boolean {
  try {
    return storage?.getItem(STRICT_RELEVANCE_KEY) !== "off";
  } catch {
    return true;
  }
}

export function writeStrictRelevance(on: boolean, storage: PrefStorage | null = browserStorage()): void {
  try {
    storage?.setItem(STRICT_RELEVANCE_KEY, on ? "on" : "off");
  } catch {
    // Stockage plein ou bloqué (navigation privée) : le réglage vaut pour la séance.
  }
}

/**
 * Audit 16 déc. 2026 (5.D4) — le tri choisi DANS les Aubaines survit au rechargement complet :
 * même mécanisme que la « Précision stricte » ci-dessus (appareil seulement). Sans choix gardé,
 * la vue repart du tri par défaut des Réglages.
 */
export const PROMOS_SORT_KEY = "circulaireqc_promos_sort_v1";

const VALID_PROMOS_SORT_IDS: ReadonlySet<string> = new Set(["score", "discount", "price", "unit"]);

export function readPromosSort<T extends string>(
  fallback: T,
  storage: PrefStorage | null = browserStorage()
): T {
  try {
    const raw = storage?.getItem(PROMOS_SORT_KEY);
    return raw && VALID_PROMOS_SORT_IDS.has(raw) ? (raw as T) : fallback;
  } catch {
    return fallback;
  }
}

export function writePromosSort(sort: string, storage: PrefStorage | null = browserStorage()): void {
  try {
    if (VALID_PROMOS_SORT_IDS.has(sort)) storage?.setItem(PROMOS_SORT_KEY, sort);
  } catch {
    // Stockage plein ou bloqué : le tri vaut pour la séance.
  }
}
