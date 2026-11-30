import { estimateQuickDealScore10 } from "./pricing";
import type { FlyerItem, NormalizedUnitInfo } from "./types";

/**
 * V3.5 (P0-2) — Tri du Comparateur sans mélange d'unités.
 *
 * - `"price"` : un article vendu AU POIDS (« 1,99 $/100 g », « 2,09 $/lb », « 8,80 $/kg ») est
 *   comparé sur son équivalent `$/lb` (1,99 $/100 g = 9,03 $/lb ne passe JAMAIS devant 2,09 $/lb).
 * - `"unit"` : regroupe d'abord les offres comparables dans la même dimension (poids `$/100g`,
 *   puis volume `$/100ml`, puis `$/unité`, puis sans format) avant de trier par valeur.
 * - `"discount"` : plus gros rabais %.
 * - `"score"` : meilleure note d'aubaine `/10` (même estimateur que la grille et les Aubaines).
 */
export type CompareSortKey = "price" | "unit" | "discount" | "score";

export const COMPARE_SORT_OPTIONS: Array<{ value: CompareSortKey; label: string }> = [
  { value: "price", label: "Trier : Prix croissant" },
  { value: "unit", label: "Trier : Prix au 100 g / 100 ml" },
  { value: "score", label: "Trier : Meilleure note (/10)" },
  { value: "discount", label: "Trier : Plus gros rabais %" },
];

/** L'article est-il vendu au poids (prix affiché /lb, /kg ou /100 g) plutôt qu'à l'emballage ? */
export function isSoldByWeight(unitInfo: NormalizedUnitInfo | null | undefined): boolean {
  if (!unitInfo) return false;
  if (unitInfo.rawUnit === "lb" && unitInfo.quantity === 1) return true;
  if (unitInfo.rawUnit === "g" && (unitInfo.quantity === 1000 || unitInfo.quantity === 100)) {
    return unitInfo.perLb !== null;
  }
  return false;
}

/** Prix comparable pour le tri « Prix croissant » : `$/lb` pour le vendu au poids, sinon prix affiché. */
export function comparablePriceForSort(item: Pick<FlyerItem, "price" | "unitInfo">): number | null {
  if (item.price === null || !Number.isFinite(item.price)) return null;
  if (isSoldByWeight(item.unitInfo) && item.unitInfo?.perLb) return item.unitInfo.perLb;
  return item.price;
}

/** Dimension + valeur unitaire pour le tri au 100 g / 100 ml. */
export function unitSortKey(unitInfo: NormalizedUnitInfo | null | undefined): { rank: number; value: number } {
  if (unitInfo?.per100g != null && unitInfo.per100g > 0) return { rank: 0, value: unitInfo.per100g };
  if (unitInfo?.per100ml != null && unitInfo.per100ml > 0) return { rank: 1, value: unitInfo.per100ml };
  if (unitInfo?.perUnit != null && unitInfo.perUnit > 0) return { rank: 2, value: unitInfo.perUnit };
  return { rank: 3, value: Number.POSITIVE_INFINITY };
}

/** Les résultats mélangent-ils du vendu au poids et des emballages fixes ? (bandeau d'aide) */
export function hasMixedPricingBases(items: Array<Pick<FlyerItem, "price" | "unitInfo">>): boolean {
  let weight = false;
  let pack = false;
  for (const it of items) {
    if (it.price === null) continue;
    if (isSoldByWeight(it.unitInfo)) weight = true;
    else pack = true;
    if (weight && pack) return true;
  }
  return false;
}

type SortableItem = Parameters<typeof estimateQuickDealScore10>[0] &
  Pick<FlyerItem, "id" | "price" | "unitInfo" | "discountPercent">;

function nullsLast(a: number | null, b: number | null): number {
  if (a === null && b === null) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  return a - b;
}

export function sortCompareItems<T extends SortableItem>(items: T[], sortBy: CompareSortKey): T[] {
  const scoreCache = new Map<T, number>();
  const scoreOf = (it: T) => {
    let s = scoreCache.get(it);
    if (s === undefined) {
      s = it.price === null ? 0 : estimateQuickDealScore10(it);
      scoreCache.set(it, s);
    }
    return s;
  };

  return [...items].sort((a, b) => {
    if (sortBy === "unit") {
      const ua = unitSortKey(a.unitInfo);
      const ub = unitSortKey(b.unitInfo);
      if (ua.rank !== ub.rank) return ua.rank - ub.rank;
      if (ua.value !== ub.value) return ua.value - ub.value;
    } else if (sortBy === "discount") {
      const da = a.discountPercent ?? 0;
      const db = b.discountPercent ?? 0;
      if (da !== db) return db - da;
    } else if (sortBy === "score") {
      const sa = scoreOf(a);
      const sb = scoreOf(b);
      if (sa !== sb) return sb - sa;
    }
    const byPrice = nullsLast(comparablePriceForSort(a), comparablePriceForSort(b));
    if (byPrice !== 0) return byPrice;
    return a.id - b.id;
  });
}
