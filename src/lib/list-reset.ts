/**
 * 17 déc. 2026 : vider ou réinitialiser une liste d'épicerie en un geste.
 * - "uncheck"  : tout décocher (on garde les articles, pour refaire la même épicerie)
 * - "checked"  : retirer seulement les articles cochés (déjà dans le panier)
 * - "all"      : vider la liste au complet (la liste elle-même reste)
 * Tout est réversible : on garde une copie des articles d'avant pour « Annuler ».
 */
export type ListResetMode = "uncheck" | "checked" | "all";

export interface ResettableItem {
  id: string;
  checked: boolean;
}

export function applyListReset<T extends ResettableItem>(items: readonly T[], mode: ListResetMode): T[] {
  switch (mode) {
    case "uncheck":
      return items.map((i) => (i.checked ? { ...i, checked: false } : i));
    case "checked":
      return items.filter((i) => !i.checked);
    case "all":
      return [];
  }
}

/** Nombre d'articles touchés par l'action (0 = rien à faire, bouton désactivé). */
export function countAffected(items: readonly ResettableItem[], mode: ListResetMode): number {
  if (mode === "all") return items.length;
  return items.filter((i) => i.checked).length;
}

function plural(n: number, word: string): string {
  return `${n} ${word}${n > 1 ? "s" : ""}`;
}

/** Message court du bandeau après l'action (avec bouton « Annuler »). */
export function resetToastMessage(mode: ListResetMode, count: number): string {
  const s = count > 1 ? "s" : "";
  switch (mode) {
    case "uncheck":
      return `${plural(count, "article")} décoché${s}`;
    case "checked":
      return `${plural(count, "article")} coché${s} retiré${s}`;
    case "all":
      return `Liste vidée (${plural(count, "article")})`;
  }
}

/**
 * Remet les articles d'avant dans la bonne liste (même si une autre liste est active entre-temps).
 * Si la liste a été supprimée depuis, on ne fait rien.
 */
export function restoreListItems<L extends { id: string; items: I[] }, I>(
  lists: readonly L[],
  listId: string,
  snapshot: readonly I[]
): L[] {
  return lists.map((l) => (l.id === listId ? { ...l, items: [...snapshot] } : l));
}
