import { estimateQuickDealScore10, formatCAD } from "./pricing";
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
  // V3.6 (QA 6) : un article tarifé seulement en $/lb (ex. Aurès 5,44 $/lb) est converti au 100 g
  // au lieu d'être relégué en fin de tri.
  if (unitInfo?.perLb != null && unitInfo.perLb > 0) {
    return { rank: 0, value: Math.round((unitInfo.perLb / LB_TO_100G) * 10000) / 10000 };
  }
  if (unitInfo?.per100ml != null && unitInfo.per100ml > 0) return { rank: 1, value: unitInfo.per100ml };
  if (unitInfo?.perUnit != null && unitInfo.perUnit > 0) return { rank: 2, value: unitInfo.perUnit };
  return { rank: 3, value: Number.POSITIVE_INFINITY };
}

/** 1 lb = 453,592 g = 4,53592 × 100 g. */
const LB_TO_100G = 4.53592;

/** Libellé du groupe de dimension pour le tri au 100 g (séparateurs visuels du Comparateur). */
export function unitSortGroupLabel(rank: number): string {
  if (rank === 0) return "Au poids ($/100 g)";
  if (rank === 1) return "Au volume ($/100 ml)";
  if (rank === 2) return "À l'unité ($/u.)";
  return "Sans prix unitaire (format non indiqué) — non comparables au 100 g";
}

/**
 * V3.6 (QA 2) : « Meilleur prix » du Comparateur sans jamais présenter un prix à la livre comme
 * un prix total. Si l'offre la moins chère est vendue au poids, le libellé garde son unité
 * (« 2,63 $/lb »). Les deux familles (au poids / à l'emballage) ne sont jamais comparées entre elles :
 * on retient la famille majoritaire, puis la moins chère de cette famille.
 */
export function cheapestOfferSummary<T extends Pick<FlyerItem, "price" | "unitInfo" | "priceDisplay" | "merchant">>(
  items: T[]
): { item: T; label: string; soldByWeight: boolean } | null {
  const priced = items.filter((i) => i.price !== null && Number.isFinite(i.price) && (i.price ?? 0) > 0);
  if (!priced.length) return null;
  const byWeight = priced.filter((i) => isSoldByWeight(i.unitInfo) && i.unitInfo?.perLb);
  const byPack = priced.filter((i) => !(isSoldByWeight(i.unitInfo) && i.unitInfo?.perLb));
  const useWeight = byWeight.length > byPack.length;
  const pool = useWeight ? byWeight : byPack;
  const best = [...pool].sort((a, b) => (comparablePriceForSort(a) ?? 0) - (comparablePriceForSort(b) ?? 0))[0];
  const label = useWeight
    ? `${formatCAD(best.unitInfo!.perLb!)}/lb`
    : best.priceDisplay && /\d/.test(best.priceDisplay)
      ? best.priceDisplay
      : formatCAD(best.price!);
  return { item: best, label, soldByWeight: useWeight };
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
