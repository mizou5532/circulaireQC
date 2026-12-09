import { formatCAD, weightMetricValue } from "./pricing";
import { offerScore10, type ScorableOffer } from "./offer-score";
import type { FlyerItem, NormalizedUnitInfo, WeightDisplayUnit } from "./types";

/**
 * V3.5 (P0-2) — Tri du Comparateur sans mélange d'unités.
 *
 * - `"price"` (par défaut) : « Meilleur prix » au prix unitaire (audit déc. 2026, §6.2). Le format
 *   le plus courant des résultats d'abord (au poids, au volume ou à l'unité), du moins cher au plus
 *   cher au 100 g / 100 ml / unité ; les offres « au choix » de formats différents après les offres
 *   claires ; puis les autres formats ; puis les offres sans prix unitaire, au prix affiché.
 * - `"unit"` : regroupe d'abord les offres comparables dans la même dimension (poids `$/100g` ou `$/lb`,
 *   puis volume `$/100ml`, puis `$/unité`, puis sans format) avant de trier par valeur.
 * - `"discount"` : plus gros rabais %.
 * - `"score"` : meilleure note d'aubaine `/10` (même estimateur que la grille et les Aubaines).
 */
export type CompareSortKey = "price" | "unit" | "discount" | "score";

export const COMPARE_SORT_OPTIONS: Array<{ value: CompareSortKey; label: string }> = [
  { value: "price", label: "Trier : Meilleur prix unitaire" },
  { value: "unit", label: "Trier : Prix au 100 g / 100 ml" },
  { value: "score", label: "Trier : Meilleure note (/10)" },
  { value: "discount", label: "Trier : Plus gros rabais %" },
];

export function compareSortOptions(
  weightUnit: WeightDisplayUnit = "100g"
): Array<{ value: CompareSortKey; label: string }> {
  return [
    { value: "price", label: "Trier : Meilleur prix unitaire" },
    {
      value: "unit",
      label:
        weightUnit === "lb"
          ? "Trier : Prix à la livre / 100 ml"
          : "Trier : Prix au 100 g / 100 ml",
    },
    { value: "score", label: "Trier : Meilleure note (/10)" },
    { value: "discount", label: "Trier : Plus gros rabais %" },
  ];
}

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

/** Libellé du groupe de dimension pour le tri unitaire (séparateurs visuels du Comparateur). */
export function unitSortGroupLabel(rank: number, weightUnit: WeightDisplayUnit = "100g"): string {
  if (rank === 0) return weightUnit === "lb" ? "Au poids ($/lb)" : "Au poids ($/100 g)";
  if (rank === 1) return "Au volume ($/100 ml)";
  if (rank === 2) return "À l'unité ($/u.)";
  return weightUnit === "lb"
    ? "Sans prix unitaire (format non indiqué) — non comparables à la livre"
    : "Sans prix unitaire (format non indiqué) — non comparables au 100 g";
}

/** Rang de dimension (0 poids, 1 volume, 2 unité, 3 sans format) et libellé de la valeur unitaire. */
function unitValueLabel(
  rank: number,
  value: number,
  unitInfo: NormalizedUnitInfo | null | undefined,
  weightUnit: WeightDisplayUnit = "100g"
): string | null {
  if (!Number.isFinite(value)) return null;
  if (rank === 0) {
    if (weightUnit === "lb") {
      const lb = weightMetricValue(unitInfo, "lb") ?? Math.round(value * LB_TO_100G * 100) / 100;
      return `${formatCAD(lb)}/lb`;
    }
    const g = weightMetricValue(unitInfo, "100g") ?? value;
    return `${formatCAD(g)}/100 g`;
  }
  if (rank === 1) return `${formatCAD(value)}/100 ml`;
  if (rank === 2) return `${formatCAD(value)}/u.`;
  return null;
}

const SIZE_RE = /(\d+(?:[.,]\d+)?)\s*(kg|g|ml|l|lb)\b/gi;
const SIZE_RANGE_RE = /\d+(?:[.,]\d+)?\s*(?:-|–|à|ou)\s*\d+(?:[.,]\d+)?\s*(?:kg|g|ml|l|lb)\b/i;
const OPTION_RE = /\s(?:ou|or)\s/i;

/**
 * Audit déc. 2026 (§6.2) : offre « au choix » dont le prix unitaire dépend du produit choisi
 * (« MONSTER (473 mL) ou RED BULL (355 mL) » à 3,00 $ = 0,63 ou 0,85 $/100 ml ; « râpé 300 ou
 * 320 g OU Philadelphia 250 g »). Il faut un « ou » ET plusieurs formats (ou une fourchette) :
 * « POMMES GALA OU MCINTOSH 3 lb » a un seul format, « 700-750 G » sans « ou » est un poids variable
 * du même produit.
 */
export function hasAmbiguousUnitPrice(item: Pick<FlyerItem, "name">): boolean {
  const name = item.name ?? "";
  if (!OPTION_RE.test(name)) return false;
  if (SIZE_RANGE_RE.test(name)) return true;
  const sizes = new Set<number>();
  for (const m of name.matchAll(SIZE_RE)) {
    const n = Number(m[1].replace(",", "."));
    const u = m[2].toLowerCase();
    const base = u === "kg" || u === "l" ? n * 1000 : u === "lb" ? n * 453.592 : n;
    sizes.add(Math.round(base));
  }
  return sizes.size >= 2;
}

type PricedItem = Pick<FlyerItem, "price" | "unitInfo">;

function hasPrice(i: PricedItem): boolean {
  return i.price !== null && Number.isFinite(i.price) && (i.price ?? 0) > 0;
}

/**
 * Audit déc. 2026 (§6.2) : le format le plus courant parmi les offres qui ont un prix unitaire
 * (0 poids, 1 volume, 2 unité ; égalité → le plus petit rang). -1 si aucune n'en a.
 */
export function primaryUnitRank(items: PricedItem[]): number {
  const counts = [0, 0, 0];
  for (const it of items) {
    if (!hasPrice(it)) continue;
    const r = unitSortKey(it.unitInfo).rank;
    if (r < 3) counts[r] += 1;
  }
  const max = Math.max(...counts);
  return max === 0 ? -1 : counts.indexOf(max);
}

/** Section d'une offre dans le tri « Meilleur prix » (sert aussi aux intertitres de l'écran). */
export interface BestPriceSection {
  /** Ordre de la section : plus petit = plus haut dans la liste. */
  order: number;
  label: string;
}

export function bestPriceSection(
  item: PricedItem & Pick<FlyerItem, "name">,
  primaryRank: number,
  weightUnit: WeightDisplayUnit = "100g"
): BestPriceSection {
  if (!hasPrice(item)) return { order: 99, label: "Sans prix (à vérifier en magasin)" };
  const rank = unitSortKey(item.unitInfo).rank;
  if (rank === 3) return { order: 90, label: unitSortGroupLabel(3, weightUnit) };
  const base = rank === primaryRank ? 0 : 10 + rank * 2;
  if (hasAmbiguousUnitPrice(item)) {
    return {
      order: base + 1,
      label: `${unitSortGroupLabel(rank, weightUnit)} — au choix : le prix unitaire dépend du produit choisi`,
    };
  }
  return { order: base, label: unitSortGroupLabel(rank, weightUnit) };
}

function sortBestPrice<T extends PricedItem & Pick<FlyerItem, "name" | "id">>(items: T[]): T[] {
  const primary = primaryUnitRank(items);
  const keyed = items.map((it) => ({
    it,
    section: bestPriceSection(it, primary).order,
    unit: unitSortKey(it.unitInfo).value,
    price: comparablePriceForSort(it),
  }));
  keyed.sort(
    (a, b) =>
      a.section - b.section ||
      (Number.isFinite(a.unit) && Number.isFinite(b.unit) ? a.unit - b.unit : 0) ||
      nullsLast(a.price, b.price) ||
      a.it.id - b.it.id
  );
  return keyed.map((k) => k.it);
}

/**
 * « Meilleur prix » du Comparateur = la carte nº 1 du tri par défaut (audit déc. 2026, §6.2) :
 * le meilleur prix unitaire du format le plus courant. `label` reprend le prix de la carte tel
 * qu'affiché (jamais un $/lb présenté comme un total) ; `unitLabel` donne son prix unitaire dans
 * l'unité choisie (`100g` ou `lb`) lorsqu'il n'est pas déjà redondant avec `label`.
 */
export function cheapestOfferSummary<
  T extends Pick<FlyerItem, "id" | "name" | "price" | "unitInfo" | "priceDisplay" | "merchant">,
>(
  items: T[],
  weightUnit?: WeightDisplayUnit
): { item: T; label: string; unitLabel: string | null; soldByWeight: boolean } | null {
  const priced = items.filter(hasPrice);
  if (!priced.length) return null;
  const best = sortBestPrice(priced)[0];
  const soldByWeight = isSoldByWeight(best.unitInfo);
  const label = best.priceDisplay && /\d/.test(best.priceDisplay) ? best.priceDisplay : formatCAD(best.price!);
  const key = unitSortKey(best.unitInfo);
  const effectiveUnit: WeightDisplayUnit = weightUnit ?? "100g";
  const alreadyMatchesWeightLabel =
    weightUnit !== undefined
      ? effectiveUnit === "lb"
        ? /\/\s*lbs?\b/i.test(label)
        : /\/\s*100\s*g\b/i.test(label)
      : /\/\s*(lb|kg|100\s*g)\b/i.test(label);
  const unitLabel = alreadyMatchesWeightLabel
    ? null
    : unitValueLabel(key.rank, key.value, best.unitInfo, effectiveUnit);
  return { item: best, label, unitLabel, soldByWeight };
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

type SortableItem = ScorableOffer &
  Pick<FlyerItem, "id" | "name" | "price" | "unitInfo" | "discountPercent">;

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
      s = it.price === null ? 0 : offerScore10(it);
      scoreCache.set(it, s);
    }
    return s;
  };

  if (sortBy === "price") return sortBestPrice(items);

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
