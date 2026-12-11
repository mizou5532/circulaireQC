/**
 * Audit 11 déc. 2026 (M7) : la poubelle des Favoris supprimait sans retour possible.
 * On garde l'élément retiré et sa place pour pouvoir le remettre avec « Annuler ».
 */
export interface RemovedEntry<T> {
  item: T;
  index: number;
}

export function removeWithUndo<T>(
  list: readonly T[],
  match: (item: T) => boolean
): { next: T[]; removed: RemovedEntry<T> | null } {
  const index = list.findIndex(match);
  if (index < 0) return { next: [...list], removed: null };
  return {
    next: [...list.slice(0, index), ...list.slice(index + 1)],
    removed: { item: list[index], index },
  };
}

/** Remet l'élément à sa place d'origine, sans doublon s'il est déjà revenu. */
export function restoreRemoved<T>(
  list: readonly T[],
  removed: RemovedEntry<T>,
  sameItem: (a: T, b: T) => boolean
): T[] {
  if (list.some((it) => sameItem(it, removed.item))) return [...list];
  const at = Math.min(Math.max(0, removed.index), list.length);
  return [...list.slice(0, at), removed.item, ...list.slice(at)];
}
