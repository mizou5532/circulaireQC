import { computeProductSimilarity, isWithinPriceFence } from "./analytics";
import type { RecordHistoryPoint, SnapshotDealRow } from "./db";
import { withStructuredTraps } from "./deal-filters";
import { enrichItemsWithDetails } from "./flipp";
import {
  classifyAisle,
  detectDietaryTags,
  detectFlyerTraps,
  detectLoyaltyReward,
  detectShrinkflation,
  estimateQuickDealScore10,
  formatCAD,
  parseNormalizedUnit,
} from "./pricing";
import { passesFoodGuard } from "./query-relevance";
import { resolveHighResBannerLogo } from "./search-taxonomy";
import type { FlyerItem, GroceryAisle, WeeklyRecordItem } from "./types";

/**
 * Audit déc. 2026 (§4.2, §4.3, §4.4, §4.6) — bandeaux « Vedettes de la semaine » et « Records ».
 *
 * Ces deux bandeaux partent des prix enregistrés en base, souvent tirés de la LISTE du circulaire
 * (sans le détail Flipp) : pas de condition « membre », pas de « 3 pour 5 $ », pas de prix à la livre,
 * et des rabais calculés sur un régulier au kilo pris pour un régulier à la livre. Avant de les
 * montrer, on relit le détail Flipp des seules offres retenues : la carte du bandeau dit alors
 * exactement la même chose que la carte du circulaire et que la fiche.
 */

/** Relit des offres avec leur détail Flipp ; le calcul du détail fait foi (prix, rabais, unité). */
export type OfferRefresher = (items: FlyerItem[]) => Promise<FlyerItem[]>;

/**
 * Construit le relecteur : `loadDetails` fusionne chaque offre avec son détail (en production,
 * `enrichItemsWithDetails`), puis on ajoute les avertissements « carte membre » et « achat multiple »
 * lus dans les champs structurés du détail, comme dans les Aubaines.
 */
export function makeOfferRefresher(loadDetails: (items: FlyerItem[]) => Promise<FlyerItem[]>): OfferRefresher {
  return async (items) => {
    if (items.length === 0) return items;
    const refreshed = await loadDetails(items);
    return refreshed.map((it) => ({ ...it, trapWarnings: withStructuredTraps(it.trapWarnings ?? [], it) }));
  };
}

/** En production : détail Flipp de chaque offre (gardé 30 min en mémoire), 24 lectures à la fois. */
export function liveOfferRefresher(postalCode: string): OfferRefresher {
  return makeOfferRefresher(async (items) => {
    const { items: enriched } = await enrichItemsWithDetails(items, postalCode, { concurrency: 24, timeoutMs: 3000 });
    return enriched;
  });
}

// ---------------------------------------------------------------------------------------------
// « Vedettes de la semaine » (/api/deals)
// ---------------------------------------------------------------------------------------------

/** Ligne de la base → offre (rabais et unité enregistrés ; le détail les corrige ensuite). */
export function topDealFromSnapshot(r: SnapshotDealRow): FlyerItem {
  const discountPercent =
    r.original_price && r.original_price > r.price
      ? Math.round(((r.original_price - r.price) / r.original_price) * 100)
      : null;

  const unitInfo = r.unit_badge
    ? {
        quantity: 100,
        rawUnit: r.unit_badge.includes("ml") ? "ml" : "g",
        per100g: r.per_100g,
        perLb: r.per_lb,
        per100ml: r.per_100ml,
        perUnit: null,
        displayBadge: r.unit_badge,
        secondaryBadge: r.per_lb && !r.unit_badge.includes("/lb") ? `${formatCAD(r.per_lb)}/lb` : null,
      }
    : null;

  return {
    id: r.flyer_item_id,
    flyerId: r.flyer_id,
    merchant: r.merchant_name,
    merchantId: r.merchant_id ?? undefined,
    merchantLogo: null,
    name: r.product_name,
    brand: r.brand,
    description: null,
    saleStory: r.sale_story,
    price: r.price,
    originalPrice: r.original_price,
    priceDisplay: formatCAD(r.price),
    prePriceText: null,
    postPriceText: null,
    cutoutImageUrl: r.cutout_image_url,
    validFrom: r.valid_from,
    validTo: r.valid_to,
    left: 0,
    right: 0,
    top: 0,
    bottom: 0,
    aisle: (r.aisle as GroceryAisle) || "Autres",
    normalizedKey: r.normalized_key,
    unitInfo,
    discountPercent,
    dietaryTags: detectDietaryTags(r.product_name, r.merchant_name, null, r.sale_story),
    loyaltyInfo: detectLoyaltyReward(r.price, r.merchant_name, r.product_name, r.sale_story),
    shrinkflation: detectShrinkflation(r.product_name, unitInfo),
  };
}

/**
 * V3.5 (B22) — « Vedettes de la semaine » : UNIQUEMENT des aliments vendus par des épiceries
 * (plus jamais de chaîne zinguée Princess Auto à 0,99 $), triés par note d'aubaine /10.
 */
export function keepFoodDealsOnly(items: FlyerItem[], limit: number): FlyerItem[] {
  return items
    .map((it) => ({ ...it, aisle: classifyAisle(it.name, it.description) }))
    .filter((it) => it.aisle !== "Pharmacie & maison" && passesFoodGuard(it, ""))
    .map((it) => ({ it, score: it.price === null ? 0 : estimateQuickDealScore10(it) }))
    .sort((a, b) => b.score - a.score || (a.it.price ?? 999) - (b.it.price ?? 999) || a.it.id - b.it.id)
    .slice(0, limit)
    .map((x) => x.it);
}

/**
 * Classe les candidats, relit le détail des 2 × `limit` premiers, puis reclasse avec les vrais
 * chiffres (un rabais gonflé par une erreur d'unité ne garde pas sa place).
 */
export async function selectTopDeals(
  candidates: FlyerItem[],
  limit: number,
  refresh: OfferRefresher
): Promise<FlyerItem[]> {
  const shortlist = keepFoodDealsOnly(candidates, limit * 2);
  return keepFoodDealsOnly(await refresh(shortlist), limit);
}

// ---------------------------------------------------------------------------------------------
// « Records de la semaine » (/api/records)
// ---------------------------------------------------------------------------------------------

export function extractSaleStoryPercent(saleStory?: string | null): number | null {
  if (!saleStory) return null;
  if (/moiti[eé]\s*prix|50\s*%/i.test(saleStory)) return 50;
  const m = saleStory.match(/(\d{2})\s*%/);
  if (!m) return null;
  const val = Number.parseInt(m[1], 10);
  return val >= 15 && val <= 75 ? val : null;
}

/** Ligne de la base → candidat aux records (régulier plafonné à 2,6 × le prix). */
export function recordCandidateFromSnapshot(r: SnapshotDealRow): FlyerItem {
  const validOriginal =
    r.original_price && r.original_price > r.price && r.original_price <= r.price * 2.6 ? r.original_price : null;

  const discountPercent = validOriginal
    ? Math.round(((validOriginal - r.price) / validOriginal) * 100)
    : extractSaleStoryPercent(r.sale_story);

  const parsedUnit = parseNormalizedUnit(r.price, r.product_name, r.sale_story);
  const unitInfo =
    parsedUnit ??
    (r.unit_badge
      ? {
          quantity: 100,
          rawUnit: r.unit_badge.includes("ml") ? "ml" : "g",
          per100g: r.per_100g,
          perLb: r.per_lb,
          per100ml: r.per_100ml,
          perUnit: null,
          displayBadge: r.unit_badge,
          secondaryBadge: r.per_lb && !r.unit_badge.includes("/lb") ? `${formatCAD(r.per_lb)}/lb` : null,
        }
      : null);

  return {
    id: r.flyer_item_id,
    flyerId: r.flyer_id,
    merchant: r.merchant_name,
    merchantId: r.merchant_id ?? undefined,
    merchantLogo: resolveHighResBannerLogo(r.merchant_name, null),
    name: r.product_name,
    brand: r.brand,
    description: null,
    saleStory: r.sale_story,
    price: r.price,
    originalPrice: validOriginal,
    priceDisplay: formatCAD(r.price),
    prePriceText: null,
    postPriceText: null,
    cutoutImageUrl: r.cutout_image_url,
    validFrom: r.valid_from,
    validTo: r.valid_to,
    left: 0,
    right: 0,
    top: 0,
    bottom: 0,
    aisle: (r.aisle as GroceryAisle) || "Autres",
    normalizedKey: r.normalized_key,
    unitInfo,
    discountPercent,
    dietaryTags: detectDietaryTags(r.product_name, r.merchant_name, null, r.sale_story),
    loyaltyInfo: detectLoyaltyReward(r.price, r.merchant_name, r.product_name, r.sale_story),
    shrinkflation: detectShrinkflation(r.product_name, unitInfo),
    trapWarnings: detectFlyerTraps({
      name: r.product_name,
      price: r.price,
      saleStory: r.sale_story,
      validFrom: r.valid_from,
      validTo: r.valid_to,
    }),
  };
}

export interface WeeklyRecordSelection {
  historicalLows: WeeklyRecordItem[];
  rareDiscounts: WeeklyRecordItem[];
}

/** Plus bas vérifiés (2 semaines et plus) et rabais rares, du meilleur au moins bon. */
export function classifyWeeklyRecords(
  items: Iterable<FlyerItem>,
  historyByKey: Map<string, RecordHistoryPoint[]>
): WeeklyRecordSelection {
  const historicalLows: WeeklyRecordItem[] = [];
  const rareDiscounts: WeeklyRecordItem[] = [];

  const seenHistKeys = new Set<string>();
  const seenRareKeys = new Set<string>();

  for (const item of items) {
    if (item.price === null || item.price <= 0) continue;
    const quickScore10 = estimateQuickDealScore10(item);

    // Check verified multi-week history using ONS anti-outlier fence + strict product similarity
    const rawHistory = historyByKey.get(item.normalizedKey) ?? [];
    const verifiedHist = rawHistory.filter((h) => {
      if (!isWithinPriceFence(h.price, item.price!)) return false;
      const sim = computeProductSimilarity(item.name, h.product_name);
      return sim.exactBrandMatch ? sim.score >= 0.5 : sim.score >= 0.58;
    });

    const weekMinMap = new Map<string, number>();
    for (const h of verifiedHist) {
      const prev = weekMinMap.get(h.observed_week);
      if (prev === undefined || h.price < prev) {
        weekMinMap.set(h.observed_week, h.price);
      }
    }

    const weeklyPrices = Array.from(weekMinMap.values()).sort((a, b) => a - b);
    const weeksCount = weeklyPrices.length;
    const histMin = weeksCount > 0 ? weeklyPrices[0] : null;
    const histMax = weeksCount > 0 ? weeklyPrices[weeklyPrices.length - 1] : null;
    const histMedian = weeksCount > 0 ? weeklyPrices[Math.floor(weeklyPrices.length / 2)] : null;

    // Category 1: Verified Historical Low (2+ distinct weeks, current <= min, real drop vs history)
    if (
      weeksCount >= 2 &&
      histMin !== null &&
      histMax !== null &&
      item.price <= histMin + 0.01 &&
      item.price < histMax - 0.05 &&
      !seenHistKeys.has(item.normalizedKey)
    ) {
      seenHistKeys.add(item.normalizedKey);
      const dropPct =
        histMedian && histMedian > item.price ? Math.round(((histMedian - item.price) / histMedian) * 100) : null;
      historicalLows.push({
        ...item,
        recordKind: "historical_low",
        recordLabel:
          dropPct && dropPct >= 5
            ? `🏆 Plus bas (${weeksCount} sem. · -${dropPct} %)`
            : `🏆 Plus bas sur ${weeksCount} sem.`,
        historicalMin: histMin,
        historicalMedian: histMedian,
        historicalWeeksCount: weeksCount,
        quickScore10,
      });
    }

    // Category 2: Rare & Shock Discounts (verified >= 35% off regular OR Quebec staple shock >= 8.2/10)
    const hasRarePercent = item.discountPercent != null && item.discountPercent >= 35 && item.discountPercent <= 75;
    const hasShockScore = quickScore10 >= 8.2;

    if ((hasRarePercent || hasShockScore) && !seenRareKeys.has(item.normalizedKey)) {
      seenRareKeys.add(item.normalizedKey);
      rareDiscounts.push({
        ...item,
        recordKind: "rare_discount",
        recordLabel: hasRarePercent
          ? `💎 Rabais rare -${item.discountPercent} %`
          : `💎 Prix choc ${quickScore10.toFixed(1).replace(".", ",")}/10`,
        historicalMin: histMin,
        historicalMedian: histMedian,
        historicalWeeksCount: weeksCount,
        quickScore10,
      });
    }
  }

  // Sort cleanly: highest score / biggest drop first
  historicalLows.sort((a, b) => {
    if (b.quickScore10 !== a.quickScore10) return b.quickScore10 - a.quickScore10;
    return b.historicalWeeksCount - a.historicalWeeksCount;
  });

  rareDiscounts.sort((a, b) => {
    const da = a.discountPercent ?? 0;
    const db = b.discountPercent ?? 0;
    if (b.quickScore10 !== a.quickScore10) return b.quickScore10 - a.quickScore10;
    return db - da;
  });

  return { historicalLows, rareDiscounts };
}

/**
 * Classe tout le lot, relit le détail des 2 × N premiers de chaque catégorie, puis reclasse avec
 * les vrais chiffres : le libellé « Rabais rare -X % » est le rabais de la carte et de la fiche.
 */
export async function selectWeeklyRecords(
  pool: FlyerItem[],
  historyByKey: Map<string, RecordHistoryPoint[]>,
  refresh: OfferRefresher,
  limits: { historicalLows: number; rareDiscounts: number } = { historicalLows: 16, rareDiscounts: 20 }
): Promise<WeeklyRecordSelection> {
  const first = classifyWeeklyRecords(pool, historyByKey);
  const shortlist = new Map<number, FlyerItem>();
  for (const it of [
    ...first.historicalLows.slice(0, limits.historicalLows * 2),
    ...first.rareDiscounts.slice(0, limits.rareDiscounts * 2),
  ]) {
    if (!shortlist.has(it.id)) shortlist.set(it.id, it);
  }
  const final = classifyWeeklyRecords(await refresh(Array.from(shortlist.values())), historyByKey);
  return {
    historicalLows: final.historicalLows.slice(0, limits.historicalLows),
    rareDiscounts: final.rareDiscounts.slice(0, limits.rareDiscounts),
  };
}
