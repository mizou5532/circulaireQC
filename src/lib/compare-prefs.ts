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
