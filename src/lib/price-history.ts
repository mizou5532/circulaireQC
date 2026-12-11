/**
 * Options B & C — Moteur pur d'historique au prix unitaire ($/100g ↔ $/lb, $/100ml)
 * et verdict historique concis (« Plus bas sur N sem. », « Déjà vu moins cher », « Faux spécial vs rayon »).
 */
import {
  formatCAD,
  isWeightUnitInfo,
  parseNormalizedUnit,
  weightMetricValue,
} from "./pricing";
import { canonicalizeQuebecMerchant } from "./product-matcher";
import { isRegularShelfSnapshot } from "./regular-prices";
import type {
  NormalizedUnitInfo,
  PriceHistoryPoint,
  ProductHistoryVerdict,
  WeightDisplayUnit,
} from "./types";

const GRAMS_PER_LB = 453.59237;
const LB_TO_100G = GRAMS_PER_LB / 100;

export interface HistorySnapshotInput {
  price: number;
  merchant_name: string;
  product_name: string;
  valid_from?: string | null;
  observed_at?: string | null;
  observed_week: string;
  per_100g?: number | null;
  per_lb?: number | null;
  per_100ml?: number | null;
  unit_badge?: string | null;
  sale_story?: string | null;
  flyer_id?: number | null;
}

export interface SnapshotUnitMetrics {
  per100g: number | null;
  perLb: number | null;
  per100ml: number | null;
  unitBadge: string | null;
  dimension: "g" | "ml" | null;
  /** Vrai si le relevé provient d'un prix au poids (/lb, /kg, /100g). */
  soldByWeight: boolean;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function positiveFinite(v: number | null | undefined): number | null {
  return typeof v === "number" && Number.isFinite(v) && v > 0 ? v : null;
}

function parseUnitBadgeFallback(badge: string | null | undefined): {
  per100g: number | null;
  perLb: number | null;
  per100ml: number | null;
  soldByWeight: boolean;
} {
  if (!badge) return { per100g: null, perLb: null, per100ml: null, soldByWeight: false };
  const m = badge.trim().match(/(\d+[.,]\d{2})\s*\$\/\s*(100\s*g|lb|100\s*ml)\b/i);
  if (!m) return { per100g: null, perLb: null, per100ml: null, soldByWeight: false };
  const val = Number.parseFloat(m[1].replace(",", "."));
  if (!Number.isFinite(val) || val <= 0) {
    return { per100g: null, perLb: null, per100ml: null, soldByWeight: false };
  }
  const unit = m[2].replace(/\s+/g, "").toLowerCase();
  if (unit === "100g") {
    return { per100g: round2(val), perLb: round2(val * LB_TO_100G), per100ml: null, soldByWeight: false };
  }
  if (unit === "lb") {
    return { per100g: round2(val / LB_TO_100G), perLb: round2(val), per100ml: null, soldByWeight: true };
  }
  return { per100g: null, perLb: null, per100ml: round2(val), soldByWeight: false };
}

/**
 * Extrait les métriques unitaires ($/100g, $/lb, $/100ml) d'une ligne de `price_snapshots`,
 * en complétant automatiquement les anciens relevés si seules certaines colonnes sont remplies.
 */
export function extractSnapshotUnitMetrics(row: HistorySnapshotInput): SnapshotUnitMetrics {
  let per100g = positiveFinite(row.per_100g);
  let perLb = positiveFinite(row.per_lb);
  let per100ml = positiveFinite(row.per_100ml);
  let unitBadge = row.unit_badge ?? null;
  let soldByWeight = Boolean(unitBadge && /\$\/\s*lb\b/i.test(unitBadge) && Math.abs((perLb ?? -1) - row.price) <= 0.03);

  if (per100g === null && perLb !== null) {
    per100g = round2(perLb / LB_TO_100G);
  } else if (perLb === null && per100g !== null) {
    perLb = round2(per100g * LB_TO_100G);
  }

  if (per100g === null && perLb === null && per100ml === null && row.unit_badge) {
    const parsedBadge = parseUnitBadgeFallback(row.unit_badge);
    per100g = parsedBadge.per100g;
    perLb = parsedBadge.perLb;
    per100ml = parsedBadge.per100ml;
    if (parsedBadge.soldByWeight) soldByWeight = true;
  }

  if (per100g === null && perLb === null && per100ml === null && row.price > 0) {
    const inferred = parseNormalizedUnit(row.price, row.product_name, null, null);
    if (inferred && !inferred.needsCheck) {
      per100g = positiveFinite(inferred.per100g);
      perLb = positiveFinite(inferred.perLb);
      per100ml = positiveFinite(inferred.per100ml);
      if (per100g === null && perLb !== null) per100g = round2(perLb / LB_TO_100G);
      if (perLb === null && per100g !== null) perLb = round2(per100g * LB_TO_100G);
      if (!unitBadge) unitBadge = inferred.displayBadge ?? null;
      if (inferred.pricedPer === "lb" || inferred.pricedPer === "kg" || inferred.pricedPer === "100g") {
        soldByWeight = true;
      }
    }
  }

  const dimension: "g" | "ml" | null =
    per100g !== null || perLb !== null ? "g" : per100ml !== null ? "ml" : null;

  return { per100g, perLb, per100ml, unitBadge, dimension, soldByWeight };
}

/**
 * Clôture anti-aberrations sensible aux unités (Option B) :
 * - Quand la cible et le relevé historique ont tous deux un prix unitaire comparable (`$/100g` ou `$/100ml`),
 *   compare leurs prix UNITAIRES (0,42× à 2,35×) : un sac 1,36 kg à 2,88 $ (0,21 $/100g) et une offre
 *   à 1,88 $/lb (0,41 $/100g) ou un gros sac 3 kg à 6,49 $ (0,22 $/100g) restent comparables,
 *   tandis qu'une soupe 2,59 $ ou un produit hors échelle reste rejeté !
 * - Sinon, retombe sur la clôture classique sur le prix brut (0,48× à 2,15×).
 */
export function isWithinComparableHistoryFence(
  candidate: { price: number; metrics: SnapshotUnitMetrics },
  anchor: { price: number | null; unitInfo: NormalizedUnitInfo | null | undefined }
): boolean {
  if (!Number.isFinite(candidate.price) || candidate.price <= 0) return false;
  const anchorPer100g = weightMetricValue(anchor.unitInfo, "100g");
  if (anchorPer100g !== null && candidate.metrics.per100g !== null) {
    const ratio = candidate.metrics.per100g / anchorPer100g;
    return ratio >= 0.42 && ratio <= 2.35;
  }
  const anchorPer100ml = positiveFinite(anchor.unitInfo?.per100ml);
  if (anchorPer100ml !== null && candidate.metrics.per100ml !== null) {
    const ratio = candidate.metrics.per100ml / anchorPer100ml;
    return ratio >= 0.42 && ratio <= 2.35;
  }
  if (anchor.price === null || !Number.isFinite(anchor.price) || anchor.price <= 0) return true;
  const ratio = candidate.price / anchor.price;
  return ratio >= 0.48 && ratio <= 2.15;
}

/**
 * Valeur numérique comparable pour départager deux relevés dans une même semaine :
 * utilise `per100g` (ou `per100ml`) quand les deux l'ont dans la même dimension, sinon le prix brut.
 */
export function snapshotSortScore(
  row: { price: number; per100g?: number | null; perLb?: number | null; per100ml?: number | null },
  preferredDim: "g" | "ml" | null
): number {
  if (preferredDim === "g") {
    const g = positiveFinite(row.per100g) ?? (positiveFinite(row.perLb) !== null ? round2(row.perLb! / LB_TO_100G) : null);
    if (g !== null) return g;
  }
  if (preferredDim === "ml") {
    const ml = positiveFinite(row.per100ml);
    if (ml !== null) return ml;
  }
  return row.price;
}

/**
 * Calcule les métriques unitaires d'un point StatCan déjà ramené à l'échelle de la cible
 * (ex. StatCan ajusté pour 1,36 kg → on divise par 13,6 pour avoir $/100g et ×4,5359 pour $/lb).
 */
export function attachTargetUnitScaleToPrice(
  price: number,
  targetUnitInfo: NormalizedUnitInfo | null | undefined,
  currentPrice: number | null
): { per100g: number | null; perLb: number | null; per100ml: number | null } {
  if (!Number.isFinite(price) || price <= 0 || !targetUnitInfo || targetUnitInfo.needsCheck) {
    return { per100g: null, perLb: null, per100ml: null };
  }
  if (currentPrice !== null && currentPrice > 0) {
    const scale = price / currentPrice;
    const g = weightMetricValue(targetUnitInfo, "100g");
    if (g !== null) {
      const p100 = round2(g * scale);
      return { per100g: p100, perLb: round2(p100 * LB_TO_100G), per100ml: null };
    }
    const ml = positiveFinite(targetUnitInfo.per100ml);
    if (ml !== null) {
      return { per100g: null, perLb: null, per100ml: round2(ml * scale) };
    }
  }
  return { per100g: null, perLb: null, per100ml: null };
}

export interface ProjectedHistoryPoint extends PriceHistoryPoint {
  /** Valeur affichée sur la courbe (soit prix unitaire $/100g ou $/lb, soit prix d'emballage). */
  displayPrice: number;
  /** Prix d'emballage brut d'origine (utile quand displayPrice est un prix unitaire). */
  rawPrice: number;
}

export interface ProjectedHistorySeries {
  mode: "unit" | "price";
  dimension: "g" | "ml" | null;
  unitSuffix: string;
  basisLabel: string | null;
  points: ProjectedHistoryPoint[];
  minValue: number | null;
  medianValue: number | null;
  maxValue: number | null;
  currentValue: number | null;
  regularValue: number | null;
}

function pointUnitValue(
  pt: PriceHistoryPoint,
  dim: "g" | "ml",
  weightUnit: WeightDisplayUnit
): number | null {
  if (dim === "g") {
    if (weightUnit === "lb") {
      if (positiveFinite(pt.perLb) !== null) return round2(pt.perLb!);
      if (positiveFinite(pt.per100g) !== null) return round2(pt.per100g! * LB_TO_100G);
      return null;
    }
    if (positiveFinite(pt.per100g) !== null) return round2(pt.per100g!);
    if (positiveFinite(pt.perLb) !== null) return round2(pt.perLb! / LB_TO_100G);
    return null;
  }
  return positiveFinite(pt.per100ml) !== null ? round2(pt.per100ml!) : null;
}

/**
 * Projette une série historique (`history` ou `storeHistory`) sur la bonne échelle d'affichage :
 * - Bascule automatiquement en mode unitaire (`$/100g`, `$/lb` ou `$/100ml`) quand les relevés
 *   couvrent des formats variés (> 3 % d'écart de taille) ou des ventes au poids (`/lb`, `/kg`).
 * - Garde le prix d'emballage brut quand tous les relevés ont exactement le même format.
 * - Synchronise la courbe, la médiane, le prix régulier et le prix courant sur la MÊME échelle.
 */
export function projectHistoryForDisplay(
  history: PriceHistoryPoint[],
  options: {
    weightUnit?: WeightDisplayUnit;
    targetUnitInfo?: NormalizedUnitInfo | null;
    currentPrice?: number | null;
    regularPrice?: number | null;
  } = {}
): ProjectedHistorySeries {
  const weightUnit: WeightDisplayUnit = options.weightUnit ?? "100g";
  const targetUnit = options.targetUnitInfo ?? null;
  const currentPrice = positiveFinite(options.currentPrice);
  const regularPrice = positiveFinite(options.regularPrice);

  const dim: "g" | "ml" | null = isWeightUnitInfo(targetUnit)
    ? "g"
    : positiveFinite(targetUnit?.per100ml) !== null
      ? "ml"
      : history.some((h) => positiveFinite(h.per100g) !== null || positiveFinite(h.perLb) !== null)
        ? "g"
        : history.some((h) => positiveFinite(h.per100ml) !== null)
          ? "ml"
          : null;

  // Vérifier si les formats varient ou si le produit est vendu au poids
  let useUnitScale = false;
  if (dim && history.length > 0) {
    const withMetric = history
      .map((h) => ({ h, uVal: pointUnitValue(h, dim, "100g") }))
      .filter((x): x is { h: PriceHistoryPoint; uVal: number } => x.uVal !== null && x.uVal > 0);

    const targetIsSoldByWeight = Boolean(
      targetUnit &&
        (targetUnit.pricedPer === "lb" ||
          targetUnit.pricedPer === "kg" ||
          targetUnit.pricedPer === "100g" ||
          (targetUnit.rawUnit === "lb" && targetUnit.quantity === 1))
    );
    const anyPointSoldByWeight = withMetric.some(
      ({ h }) => Boolean(h.unitBadge && /\$\/\s*lb\b/i.test(h.unitBadge) && positiveFinite(h.perLb) !== null && Math.abs(h.perLb! - h.price) <= 0.03)
    );

    // Taille implicite de chaque relevé (prix / prix_au_100g = nb de tranches de 100g)
    const impliedSizes = withMetric
      .filter(({ h }) => h.price > 0)
      .map(({ h, uVal }) => h.price / uVal);
    const hasMixedFormats =
      impliedSizes.length >= 2 && Math.max(...impliedSizes) > Math.min(...impliedSizes) * 1.04;

    if (withMetric.length >= 2 && (targetIsSoldByWeight || anyPointSoldByWeight || hasMixedFormats)) {
      useUnitScale = true;
    } else if (withMetric.length >= 1 && targetIsSoldByWeight) {
      useUnitScale = true;
    }
  }

  if (useUnitScale && dim) {
    const projected: ProjectedHistoryPoint[] = [];
    for (const h of history) {
      const val = pointUnitValue(h, dim, weightUnit);
      if (val === null) continue;
      projected.push({
        ...h,
        price: val,
        displayPrice: val,
        rawPrice: h.price,
      });
    }

    if (projected.length > 0) {
      const currentVal =
        dim === "g"
          ? weightMetricValue(targetUnit, weightUnit)
          : positiveFinite(targetUnit?.per100ml);
      let regularVal: number | null = null;
      const shelfPt = projected.find((p) => p.sourceType === "shelf_regular");
      if (shelfPt && regularPrice !== null && Math.abs(shelfPt.rawPrice - regularPrice) <= 0.02) {
        regularVal = shelfPt.displayPrice;
      } else if (regularPrice !== null) {
        if (currentPrice !== null && currentVal !== null) {
          regularVal = round2((regularPrice / currentPrice) * currentVal);
        } else {
          regularVal = shelfPt?.displayPrice ?? null;
        }
      }

      const pool = projected.map((p) => p.displayPrice).sort((a, b) => a - b);
      const mid = Math.floor(pool.length / 2);
      const medianValue =
        pool.length % 2 ? pool[mid] : round2((pool[mid - 1] + pool[mid]) / 2);
      const unitSuffix =
        dim === "g" ? (weightUnit === "lb" ? "/lb" : "/100g") : "/100ml";
      const basisLabel =
        dim === "g" ? (weightUnit === "lb" ? "à la livre" : "au 100 g") : "au 100 ml";

      return {
        mode: "unit",
        dimension: dim,
        unitSuffix,
        basisLabel,
        points: projected,
        minValue: pool[0],
        medianValue,
        maxValue: pool[pool.length - 1],
        currentValue: currentVal,
        regularValue: regularVal,
      };
    }
  }

  const rawPoints: ProjectedHistoryPoint[] = history.map((h) => ({
    ...h,
    displayPrice: h.price,
    rawPrice: h.price,
  }));
  const rawPool = rawPoints
    .map((p) => p.displayPrice)
    .filter((v) => Number.isFinite(v) && v > 0)
    .sort((a, b) => a - b);
  const mid = Math.floor(rawPool.length / 2);
  const medianValue =
    rawPool.length === 0
      ? null
      : rawPool.length % 2
        ? rawPool[mid]
        : round2((rawPool[mid - 1] + rawPool[mid]) / 2);

  return {
    mode: "price",
    dimension: null,
    unitSuffix: "",
    basisLabel: null,
    points: rawPoints,
    minValue: rawPool.length ? rawPool[0] : null,
    medianValue,
    maxValue: rawPool.length ? rawPool[rawPool.length - 1] : null,
    currentValue: currentPrice,
    regularValue: regularPrice,
  };
}

/**
 * Construit le verdict historique synthétique (Option C) pour une offre actuelle face à ses
 * relevés passés (circulaires + prix réguliers rayon Option D).
 * Compare au prix unitaire (`$/100g` / `$/100ml`) dès que disponible pour éviter tout piège de format.
 */
export function buildProductHistoryVerdict(params: {
  currentPrice: number | null;
  currentUnitInfo?: NormalizedUnitInfo | null;
  currentWeekKey?: string | null;
  snapshots: HistorySnapshotInput[];
}): ProductHistoryVerdict {
  const empty: ProductHistoryVerdict = {
    status: "building",
    weeksObserved: 0,
    snapshotCount: 0,
    basis: "price",
    dimension: null,
    bestPastPrice: null,
    bestPastMerchant: null,
    bestPastDate: null,
    bestPastWeek: null,
    pctVsBestPast: null,
  };

  if (params.currentPrice === null || !Number.isFinite(params.currentPrice) || params.currentPrice <= 0) {
    return empty;
  }

  const currentPer100g = weightMetricValue(params.currentUnitInfo, "100g");
  const currentPer100ml = positiveFinite(params.currentUnitInfo?.per100ml);
  const targetDim: "g" | "ml" | null =
    currentPer100g !== null ? "g" : currentPer100ml !== null ? "ml" : null;
  const currentMetric =
    targetDim === "g" ? currentPer100g : targetDim === "ml" ? currentPer100ml : null;

  const promoRows: Array<{ row: HistorySnapshotInput; metrics: SnapshotUnitMetrics }> = [];
  const shelfRows: Array<{ row: HistorySnapshotInput; metrics: SnapshotUnitMetrics }> = [];

  for (const row of params.snapshots) {
    if (!Number.isFinite(row.price) || row.price <= 0) continue;
    const metrics = extractSnapshotUnitMetrics(row);
    if (!isWithinComparableHistoryFence({ price: row.price, metrics }, { price: params.currentPrice, unitInfo: params.currentUnitInfo })) {
      continue;
    }
    if (isRegularShelfSnapshot(row)) {
      shelfRows.push({ row, metrics });
    } else {
      promoRows.push({ row, metrics });
    }
  }

  // Semaines strictement PASSÉES (< currentWeekKey) : exclut la semaine courante ET les circulaires à venir (W+1)
  const pastPromoRows = params.currentWeekKey
    ? promoRows.filter((e) => e.row.observed_week < params.currentWeekKey!)
    : promoRows;
  const distinctPastWeeks = new Set(pastPromoRows.map((e) => e.row.observed_week));
  const distinctAllWeeks = new Set(pastPromoRows.map((e) => e.row.observed_week));
  if (params.currentWeekKey) distinctAllWeeks.add(params.currentWeekKey);

  // Déterminer si on compare sur l'échelle unitaire ou au prix brut
  const pastWithUnit =
    targetDim !== null && currentMetric !== null
      ? pastPromoRows.filter((e) =>
          targetDim === "g" ? e.metrics.per100g !== null : e.metrics.per100ml !== null
        )
      : [];
  const useUnitBasis = targetDim !== null && currentMetric !== null && pastWithUnit.length > 0;
  // Audit 11 déc. 2026 (I4) : une offre au format connu (lait 4 L) ne se compare jamais au prix brut
  // d'un autre format (2 L à 4,57 $) : sans relevé passé en $/100 ml, pas de « déjà vu moins cher ».
  const evalPool = useUnitBasis ? pastWithUnit : targetDim !== null ? [] : pastPromoRows;

  // Trouver le meilleur prix passé (plus bas)
  let bestEntry: { row: HistorySnapshotInput; metrics: SnapshotUnitMetrics; metric: number } | null = null;
  for (const entry of evalPool) {
    const val = useUnitBasis
      ? targetDim === "g"
        ? entry.metrics.per100g!
        : entry.metrics.per100ml!
      : entry.row.price;
    if (!bestEntry || val < bestEntry.metric) {
      bestEntry = { ...entry, metric: val };
    }
  }

  // Trouver le prix régulier rayon le plus récent (Option D)
  let shelfRegularPrice: number | null = null;
  let shelfRegularPer100g: number | null = null;
  let shelfRegularPerLb: number | null = null;
  let shelfRegularPer100ml: number | null = null;
  let shelfRegularBasis: "unit" | "price" | null = null;
  let shelfRegularMerchant: string | null = null;
  let shelfRegularDate: string | null = null;
  let pctVsShelfRegular: number | null = null;

  if (shelfRows.length > 0) {
    const sortedShelf = [...shelfRows].sort((a, b) =>
      (b.row.observed_at ?? b.row.valid_from ?? "").localeCompare(a.row.observed_at ?? a.row.valid_from ?? "")
    );
    const latestShelf = sortedShelf[0];
    shelfRegularPrice = round2(latestShelf.row.price);
    shelfRegularPer100g = latestShelf.metrics.per100g;
    shelfRegularPerLb = latestShelf.metrics.perLb;
    shelfRegularPer100ml = latestShelf.metrics.per100ml;
    shelfRegularMerchant = canonicalizeQuebecMerchant(latestShelf.row.merchant_name);
    shelfRegularDate = latestShelf.row.observed_at ?? latestShelf.row.valid_from ?? null;

    if (targetDim === "g" && currentPer100g !== null && shelfRegularPer100g !== null && shelfRegularPer100g > 0) {
      shelfRegularBasis = "unit";
      pctVsShelfRegular = Math.round(((currentPer100g - shelfRegularPer100g) / shelfRegularPer100g) * 100);
    } else if (targetDim === "ml" && currentPer100ml !== null && shelfRegularPer100ml !== null && shelfRegularPer100ml > 0) {
      shelfRegularBasis = "unit";
      pctVsShelfRegular = Math.round(((currentPer100ml - shelfRegularPer100ml) / shelfRegularPer100ml) * 100);
    } else if (shelfRegularPrice > 0) {
      shelfRegularBasis = "price";
      pctVsShelfRegular = Math.round(((params.currentPrice - shelfRegularPrice) / shelfRegularPrice) * 100);
    }
  }

  const currentCompVal = useUnitBasis ? currentMetric! : params.currentPrice;
  const pctVsBestPast =
    bestEntry && bestEntry.metric > 0
      ? Math.round(((currentCompVal - bestEntry.metric) / bestEntry.metric) * 100)
      : null;

  const weeksObserved = distinctAllWeeks.size;
  const pastWeeksCount = distinctPastWeeks.size;

  let status: ProductHistoryVerdict["status"] = "building";
  if (pctVsShelfRegular !== null && pctVsShelfRegular >= -2) {
    // Prix en circulaire égal ou supérieur au prix régulier observé en rayon → faux spécial !
    status = "above_regular";
  } else if (bestEntry && pastWeeksCount >= 1 && pctVsBestPast !== null && pctVsBestPast >= 6) {
    // Déjà vu au moins 6 % moins cher dans le passé (vrai fait même avec 1 seule semaine antérieure)
    status = "cheaper_before";
  } else if (bestEntry && weeksObserved >= 3 && pctVsBestPast !== null && pctVsBestPast <= 1) {
    // Plus bas observé sur au moins 3 semaines distinctes
    status = "all_time_low";
  } else if (bestEntry && weeksObserved >= 3 && pctVsBestPast !== null && pctVsBestPast <= 5) {
    // À ≤ 5 % du plus bas observé
    status = "near_low";
  } else if (pctVsShelfRegular !== null && pctVsShelfRegular <= -10) {
    // Pas encore 3 semaines de circulaires, mais vrai rabais confirmé vs le prix régulier rayon
    status = "below_regular";
  }

  return {
    status,
    weeksObserved,
    snapshotCount: promoRows.length + shelfRows.length,
    basis: useUnitBasis ? "unit" : "price",
    dimension: useUnitBasis ? targetDim : shelfRegularBasis === "unit" ? targetDim : null,
    bestPastPrice: bestEntry ? round2(bestEntry.row.price) : null,
    bestPastPer100g: bestEntry?.metrics.per100g ?? null,
    bestPastPerLb: bestEntry?.metrics.perLb ?? null,
    bestPastPer100ml: bestEntry?.metrics.per100ml ?? null,
    bestPastMerchant: bestEntry ? canonicalizeQuebecMerchant(bestEntry.row.merchant_name) : null,
    bestPastDate: bestEntry ? (bestEntry.row.valid_from ?? bestEntry.row.observed_at ?? null) : null,
    bestPastWeek: bestEntry?.row.observed_week ?? null,
    shelfRegularPrice,
    shelfRegularPer100g,
    shelfRegularPerLb,
    shelfRegularPer100ml,
    shelfRegularBasis,
    shelfRegularMerchant,
    shelfRegularDate,
    pctVsBestPast,
    pctVsShelfRegular,
  };
}

function formatFrShortDate(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleDateString("fr-CA", { day: "numeric", month: "short" });
}

function formatVerdictPrice(
  verdict: ProductHistoryVerdict,
  weightUnit: WeightDisplayUnit
): string {
  if (verdict.basis === "unit") {
    if (verdict.dimension === "g") {
      if (weightUnit === "lb" && positiveFinite(verdict.bestPastPerLb) !== null) {
        return `${formatCAD(verdict.bestPastPerLb)}/lb`;
      }
      if (positiveFinite(verdict.bestPastPer100g) !== null) {
        return `${formatCAD(verdict.bestPastPer100g)}/100g`;
      }
    }
    if (verdict.dimension === "ml" && positiveFinite(verdict.bestPastPer100ml) !== null) {
      return `${formatCAD(verdict.bestPastPer100ml)}/100ml`;
    }
  }
  return formatCAD(verdict.bestPastPrice);
}

function formatShelfPrice(
  verdict: ProductHistoryVerdict,
  weightUnit: WeightDisplayUnit
): string {
  const shelfUsesUnit = verdict.shelfRegularBasis === "unit" || verdict.basis === "unit";
  if (shelfUsesUnit) {
    if (verdict.dimension === "g" || positiveFinite(verdict.shelfRegularPer100g) !== null) {
      if (weightUnit === "lb" && positiveFinite(verdict.shelfRegularPerLb) !== null) {
        return `${formatCAD(verdict.shelfRegularPerLb)}/lb`;
      }
      if (positiveFinite(verdict.shelfRegularPer100g) !== null) {
        return `${formatCAD(verdict.shelfRegularPer100g)}/100g`;
      }
    }
    if (positiveFinite(verdict.shelfRegularPer100ml) !== null) {
      return `${formatCAD(verdict.shelfRegularPer100ml)}/100ml`;
    }
  }
  return formatCAD(verdict.shelfRegularPrice);
}

/**
 * Audit 11 déc. 2026 (I4) : `pctVsBestPast` dit de combien le prix actuel DÉPASSE le meilleur prix passé
 * (+101 % = le double). « X % moins cher » se calcule sur le prix actuel : 4,57 $ au lieu de 9,19 $
 * = 50 % moins cher, jamais « 101 % moins cher ». Toujours entre 0 et 99.
 */
export function savingsPercentVsBestPast(pctVsBestPast: number | null | undefined): number {
  const pct = typeof pctVsBestPast === "number" && Number.isFinite(pctVsBestPast) ? pctVsBestPast : 0;
  if (pct <= 0) return 0;
  return Math.min(99, Math.round((pct / (100 + pct)) * 100));
}

/** Pastille courte (Option C) pour cartes Comparer, Favoris et Fiche produit. */
export function formatHistoryVerdictBadge(
  verdict: ProductHistoryVerdict | null | undefined,
  weightUnit: WeightDisplayUnit = "100g"
): { label: string; tone: "green" | "amber" | "red" | "neutral" } | null {
  if (!verdict || verdict.status === "building") return null;
  switch (verdict.status) {
    case "all_time_low":
      return {
        label:
          verdict.weeksObserved >= 8
            ? `🏆 Plus bas (${Math.round(verdict.weeksObserved / 4)}\u00A0mois)`
            : `🏆 Plus bas (${verdict.weeksObserved}\u00A0sem.)`,
        tone: "green",
      };
    case "near_low":
      return {
        label: `✨ Proche du record`,
        tone: "green",
      };
    case "cheaper_before":
      return {
        label: `📉 Déjà vu à ${formatVerdictPrice(verdict, weightUnit)}`,
        tone: "amber",
      };
    case "below_regular":
      return {
        label: `🏷️ ${verdict.pctVsShelfRegular ?? 0}\u00A0% vs rayon`,
        tone: "green",
      };
    case "above_regular":
      return {
        label: `⚠️ Prix régulier en rayon`,
        tone: "red",
      };
    default:
      return null;
  }
}

/** Phrase détaillée (Option C) avec date, magasin et prix dans l'unité active. */
export function formatHistoryVerdictDetail(
  verdict: ProductHistoryVerdict | null | undefined,
  weightUnit: WeightDisplayUnit = "100g"
): string | null {
  if (!verdict || verdict.status === "building") return null;
  const pastPriceText = formatVerdictPrice(verdict, weightUnit);
  const pastDate = formatFrShortDate(verdict.bestPastDate);
  const pastWhere = [verdict.bestPastMerchant, pastDate].filter(Boolean).join(" · ");
  const shelfPriceText = formatShelfPrice(verdict, weightUnit);

  switch (verdict.status) {
    case "all_time_low":
      return pastWhere
        ? `Meilleur prix observé sur ${verdict.weeksObserved}\u00A0semaines (précédent bas : ${pastPriceText} chez ${pastWhere}).`
        : `Meilleur prix observé sur ${verdict.weeksObserved}\u00A0semaines de relevés.`;
    case "near_low":
      return pastWhere
        ? `Très proche du meilleur prix vu (${pastPriceText} chez ${pastWhere}).`
        : `Très proche du plus bas prix observé (${pastPriceText}).`;
    case "cheaper_before":
      return pastWhere
        ? `Déjà vu ${savingsPercentVsBestPast(verdict.pctVsBestPast)}\u00A0% moins cher : ${pastPriceText} chez ${pastWhere}.`
        : `Déjà vu moins cher dans le passé (${pastPriceText}).`;
    case "below_regular":
      return verdict.shelfRegularMerchant
        ? `${Math.abs(verdict.pctVsShelfRegular ?? 0)}\u00A0% sous le prix régulier relevé en rayon (${shelfPriceText} chez ${verdict.shelfRegularMerchant}).`
        : `${Math.abs(verdict.pctVsShelfRegular ?? 0)}\u00A0% sous le prix régulier relevé en rayon (${shelfPriceText}).`;
    case "above_regular":
      return verdict.shelfRegularMerchant
        ? `Attention : prix régulier hors circulaire déjà relevé à ${shelfPriceText} chez ${verdict.shelfRegularMerchant}.`
        : `Attention : prix égal ou supérieur au prix régulier relevé en rayon (${shelfPriceText}).`;
    default:
      return null;
  }
}
