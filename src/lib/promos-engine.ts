import { isWithinPriceFence } from "./analytics";
import { isNonFoodMerchant, isNonFoodProductText } from "./food-guard";
import {
  classifyAisle,
  containsPorkOrAlcohol,
  detectDietaryTags,
  detectFlyerTraps,
  detectLoyaltyReward,
  detectShrinkflation,
  estimateQuickDealScore10,
  formatCAD,
  formatPackSizeLabel,
  inferStandardQuebecUnitInfo,
  parseNormalizedUnit,
} from "./pricing";
import { canonicalizeQuebecMerchant } from "./product-matcher";
import { resolveHighResBannerLogo } from "./search-taxonomy";
import { getProductSeasonality } from "./seasonality-qc";
import type { RecordHistoryPoint, SnapshotDealRow } from "./db";
import type { FlyerItem } from "./types";

export type PromoCategoryKey =
  | "surprises"
  | "proteines"
  | "fruits_legumes"
  | "essentiels"
  | "boissons_collations"
  | "fidelite_eclair";

export interface PromoDealItem extends FlyerItem {
  quickScore10: number;
  surpriseScore: number;
  surpriseTag: string;
  surpriseReason: string;
  formatLabel?: string | null;
  isHistoricalLow: boolean;
  historicalMin: number | null;
  historicalMedian: number | null;
  historicalWeeksCount: number;
  seasonBadge: string | null;
  isFlashOffer: boolean;
}

export interface BannerPromoRank {
  merchant: string;
  merchantId: number;
  merchantLogo: string | null;
  greatDealCount: number;
  totalAnalyzed: number;
  avgScore10: number;
  bestDiscountPercent: number | null;
  topDealName: string;
  topDealPriceDisplay: string;
}

export interface WeeklyPromosResponse {
  postalCode: string;
  halalOnly: boolean;
  noTrapsOnly: boolean;
  generatedAt: string;
  weekLabel?: string;
  backend: "supabase" | "sqlite";
  headline: string;
  stats: {
    totalAnalyzed: number;
    greatDealsCount: number;
    historicalLowsCount: number;
    maxDiscountPercent: number | null;
    bannersCount: number;
  };
  biggestSurprises: PromoDealItem[];
  proteinShocks: PromoDealItem[];
  produceSurprises: PromoDealItem[];
  pantryDairyHits: PromoDealItem[];
  beveragesSnacksHits?: PromoDealItem[];
  loyaltyAndFlash: PromoDealItem[];
  bannerLeaderboard: BannerPromoRank[];
  /** V3.5/V4.1 : toutes les aubaines vérifiées (7.5/10+, records, ≥ 25 %) pour le bouton « Voir tout ». */
  allGreatDeals?: PromoDealItem[];
}

const CORE_QUEBEC_SUPERMARKETS = new Set([
  "maxi",
  "super c",
  "iga",
  "metro",
  "provigo",
  "walmart",
  "adonis",
  "costco",
]);

/**
 * Guards against legacy corrupted Costco variable-weight rebate-only rows already stored in Supabase
 * before v3.3 (where "-$5.00 INSTANT SAVINGS" on meat was falsely stored as price=5.00, orig=10.00).
 */
function isSuspiciousCostcoRebateRow(row: SnapshotDealRow): boolean {
  if (!row.merchant_name.toLowerCase().includes("costco")) return false;
  if (!row.sale_story || !/rabais instantan[eé]/i.test(row.sale_story)) return false;
  const orig = row.original_price;
  if (orig !== null && Math.abs(orig - row.price * 2) <= 0.05 && row.price <= 8) {
    const lowName = row.product_name.toLowerCase();
    if (
      row.aisle === "Viandes & poissons" ||
      /\b(poitrine|poulet|boeuf|bœuf|steak|saumon|porc|r[oô]ti|filet|cuisse|dinde|agneau|veau|fromage)\b/i.test(
        lowName
      )
    ) {
      return true;
    }
  }
  return false;
}

function extractSaleStoryPercent(saleStory?: string | null): number | null {
  if (!saleStory) return null;
  const pctMatch =
    saleStory.match(/(?:rabais|économisez|economisez|save|jusqu'?[àa]|up to)?\s*(\d{2})\s*%/i) ??
    saleStory.match(/-\s*(\d{2})\s*%/i);
  if (pctMatch) {
    const val = Number(pctMatch[1]);
    if (val >= 15 && val <= 85) return val;
  }
  if (/moiti[ée]\s+prix|half\s+price|50\s*%\s+de\s+rabais/i.test(saleStory)) return 50;
  return null;
}

function getDurationDays(validFrom: string | null, validTo: string | null): number | null {
  if (!validFrom || !validTo) return null;
  const f = Date.parse(validFrom);
  const t = Date.parse(validTo);
  if (Number.isNaN(f) || Number.isNaN(t) || t < f) return null;
  return Math.max(1, Math.round((t - f) / 86400000));
}

function isProteinProduct(item: FlyerItem): boolean {
  if (item.aisle === "Viandes & poissons") return true;
  const norm = item.name.toLowerCase();
  return /\b(oeufs?|œufs?|tofu|saumon|crevette|thon|poulet|boeuf|bœuf|dinde|agneau|veau|tilapia|morue|truites?)\b/i.test(
    norm
  );
}

function isBeverageOrSnack(item: FlyerItem): boolean {
  if (item.aisle === "Boissons") return true;
  return /\b(red\s*bull|monster|caf[eé]|jus|coca|pepsi|eau p[eé]tillante|bubly|perrier|croustilles|chips|doritos|biscuits?|chocolat|cr[eè]me glac[eé]e|gelato|sorbet|collation|barres? tendres?|noix|arachides?)\b/i.test(
    item.name
  );
}

function isPantryDairyEssential(item: FlyerItem): boolean {
  if (
    item.aisle === "Produits laitiers & œufs" ||
    item.aisle === "Garde-manger" ||
    item.aisle === "Boulangerie" ||
    item.aisle === "Surgelés" ||
    item.aisle === "Boissons"
  ) {
    return true;
  }
  return /\b(beurre|fromage|cheddar|lait|yogourt|cafe|café|huile|pates|pâtes|riz|papier|detergent|détergent|lessive|pizza)\b/i.test(
    item.name
  );
}

function hasStrictTrap(item: FlyerItem): boolean {
  return (item.trapWarnings ?? []).some(
    (w) => w.type === "multi_buy_required" || w.type === "member_only"
  );
}

export function buildWeeklyPromosReport(params: {
  postalCode: string;
  halalOnly: boolean;
  noTrapsOnly?: boolean;
  backend: "supabase" | "sqlite";
  activeRows: SnapshotDealRow[];
  historyByKey: Map<string, RecordHistoryPoint[]>;
  nowDate?: Date;
}): WeeklyPromosResponse {
  const { postalCode, halalOnly, noTrapsOnly = false, backend, activeRows, historyByKey } = params;
  const now = params.nowDate ?? new Date();
  const currentMonth = now.getMonth() + 1;

  const deduped: PromoDealItem[] = [];
  const seenKeys = new Set<string>();

  // Strictly deterministic input order (independent of DB row arrival order!)
  const sortedInput = [...activeRows].sort((a, b) => {
    if ((a.price ?? 999) !== (b.price ?? 999)) return (a.price ?? 999) - (b.price ?? 999);
    const nk = a.normalized_key.localeCompare(b.normalized_key);
    if (nk !== 0) return nk;
    const mn = a.merchant_name.localeCompare(b.merchant_name);
    if (mn !== 0) return mn;
    return a.flyer_item_id - b.flyer_item_id;
  });

  for (const row of sortedInput) {
    if (!row.price || row.price <= 0) continue;
    if (isSuspiciousCostcoRebateRow(row)) continue;
    if (isNonFoodMerchant(row.merchant_name)) continue;
    if (isNonFoodProductText(row.product_name, row.sale_story)) continue;
    if (halalOnly && containsPorkOrAlcohol(row.product_name)) continue;

    const canonicalMerchant = canonicalizeQuebecMerchant(row.merchant_name);
    const dedupKey = `${canonicalMerchant.toLowerCase()}|${row.normalized_key}`;
    if (seenKeys.has(dedupKey)) continue;
    seenKeys.add(dedupKey);

    const parsedUnit =
      parseNormalizedUnit(row.price, row.product_name, row.sale_story) ??
      inferStandardQuebecUnitInfo(row.price, row.product_name, row.sale_story);

    const unitInfo =
      parsedUnit ??
      (row.unit_badge
        ? {
            quantity: 1,
            rawUnit: "",
            per100g: row.per_100g,
            perLb: row.per_lb,
            per100ml: row.per_100ml,
            perUnit: null,
            displayBadge: row.unit_badge,
            secondaryBadge: null,
          }
        : null);

    const priceDisplay = formatCAD(row.price);
    const classified = classifyAisle(row.product_name);
    const aisle = (
      row.aisle && row.aisle !== "Autres" ? row.aisle : classified
    ) as FlyerItem["aisle"];
    const dietaryTags = detectDietaryTags(
      row.product_name,
      row.merchant_name,
      row.brand,
      row.sale_story
    );
    const loyaltyInfo = detectLoyaltyReward(
      row.price,
      row.merchant_name,
      row.product_name,
      row.sale_story
    );
    const shrinkflation = detectShrinkflation(row.product_name, unitInfo);
    const trapWarnings = detectFlyerTraps({
      name: row.product_name,
      saleStory: row.sale_story,
      price: row.price,
      validFrom: row.valid_from,
      validTo: row.valid_to,
      postPriceText: null,
    });

    if (noTrapsOnly && trapWarnings.some((w) => w.type === "multi_buy_required" || w.type === "member_only")) {
      continue;
    }

    const origDiscount =
      row.original_price && row.original_price > row.price
        ? Math.round(((row.original_price - row.price) / row.original_price) * 100)
        : null;
    const storyDiscount = extractSaleStoryPercent(row.sale_story);
    const discountPercent =
      origDiscount !== null && storyDiscount !== null
        ? Math.max(origDiscount, storyDiscount)
        : origDiscount ?? storyDiscount;

    // Historical analysis with ONS anti-outlier fence
    const rawHistory = historyByKey.get(row.normalized_key) ?? [];
    const cleanPrices = rawHistory
      .map((h) => h.price)
      .filter((p) => p > 0 && isWithinPriceFence(p, row.price))
      .sort((a, b) => a - b);
    const distinctWeeks = new Set(
      rawHistory
        .filter((h) => h.price > 0 && isWithinPriceFence(h.price, row.price))
        .map((h) => h.observed_week)
    ).size;

    const historicalMin = cleanPrices.length >= 2 ? cleanPrices[0] : null;
    const historicalMedian =
      cleanPrices.length >= 2 ? cleanPrices[Math.floor(cleanPrices.length / 2)] : null;
    const isHistoricalLow =
      distinctWeeks >= 2 && historicalMin !== null && row.price <= historicalMin + 0.01;

    const baseItem: FlyerItem = {
      id: row.flyer_item_id,
      flyerId: row.flyer_id,
      merchant: canonicalMerchant,
      merchantId: row.merchant_id ?? undefined,
      merchantLogo: resolveHighResBannerLogo(canonicalMerchant, null),
      name: row.product_name,
      brand: row.brand,
      description: null,
      saleStory: row.sale_story,
      price: row.price,
      originalPrice: row.original_price,
      priceDisplay,
      prePriceText: null,
      postPriceText: null,
      cutoutImageUrl: row.cutout_image_url,
      validFrom: row.valid_from,
      validTo: row.valid_to,
      left: 0,
      right: 100,
      top: 100,
      bottom: 0,
      aisle,
      normalizedKey: row.normalized_key,
      unitInfo,
      discountPercent,
      dietaryTags,
      loyaltyInfo,
      shrinkflation,
      trapWarnings,
    };

    const quickScore10 = estimateQuickDealScore10(baseItem);
    const seasonality = getProductSeasonality(row.product_name, currentMonth);
    const durationDays = getDurationDays(row.valid_from, row.valid_to);
    const isFlashOffer =
      (durationDays !== null && durationDays <= 3) ||
      trapWarnings.some((w) => w.type === "short_duration");

    // Compute composite Surprise Score (0..100)
    let surpriseScore = quickScore10 * 8.2;
    if (isHistoricalLow) surpriseScore += 18;
    if (discountPercent !== null && discountPercent >= 45) surpriseScore += 16;
    else if (discountPercent !== null && discountPercent >= 35) surpriseScore += 11;
    else if (discountPercent !== null && discountPercent >= 25) surpriseScore += 5;

    if (loyaltyInfo && loyaltyInfo.dollarValue >= 1.5) surpriseScore += 8;
    if (isFlashOffer) surpriseScore += 5;
    if (seasonality?.status === "peak_season") surpriseScore += 4;
    if (seasonality?.status === "off_season" && quickScore10 >= 7.8) surpriseScore += 9;
    // Slight preference for core Quebec supermarkets & everyday grocery aisles so major deals stay front & center
    if (CORE_QUEBEC_SUPERMARKETS.has(canonicalMerchant.toLowerCase())) surpriseScore += 3;
    if (hasStrictTrap(baseItem)) surpriseScore -= 7;
    if (aisle === "Autres") surpriseScore -= 12;

    surpriseScore = Math.max(0, Math.min(100, Math.round(surpriseScore)));

    // Build transparent, understandable Quebec French explanation
    let surpriseTag = `Note ${quickScore10.toFixed(1).replace(".", ",")}/10`;
    let surpriseReason = "Bon rabais repéré cette semaine";

    if (isHistoricalLow && historicalMedian && historicalMedian > row.price) {
      const pctUnder = Math.round(((historicalMedian - row.price) / historicalMedian) * 100);
      surpriseTag = "🏆 Record historique";
      surpriseReason =
        pctUnder >= 10
          ? `Plus bas vu sur ${distinctWeeks} sem. (-${pctUnder} % sous la médiane)`
          : `Égale son plus bas prix historique (${distinctWeeks} sem.)`;
    } else if (discountPercent !== null && discountPercent >= 40) {
      surpriseTag = `🔥 Rabais -${discountPercent} %`;
      surpriseReason =
        row.original_price && row.original_price > row.price
          ? `Économie de ${formatCAD(row.original_price - row.price)} sur le prix régulier (${formatCAD(row.original_price)})`
          : `Chute rare de ${discountPercent} % annoncée au circulaire`;
    } else if (seasonality?.status === "off_season" && quickScore10 >= 7.8) {
      surpriseTag = "❄️ Surprise hors-saison";
      surpriseReason = "Habituellement plus cher ce mois-ci au Québec";
    } else if (loyaltyInfo && loyaltyInfo.dollarValue >= 1.5 && loyaltyInfo.netPrice !== null) {
      surpriseTag = `🎁 Net ${formatCAD(loyaltyInfo.netPrice)}`;
      surpriseReason = `${formatCAD(loyaltyInfo.dollarValue)} remis en points ${loyaltyInfo.programLabel}`;
    } else if (isFlashOffer && quickScore10 >= 7.4) {
      surpriseTag = "⚡ Offre éclair";
      surpriseReason = "Promo courte durée — à saisir avant expiration";
    } else if (quickScore10 >= 8.2) {
      surpriseTag = `💎 Aubaine ${quickScore10.toFixed(1).replace(".", ",")}/10`;
      surpriseReason = unitInfo?.displayBadge
        ? `Excellent prix unitaire (${unitInfo.displayBadge})`
        : "Nettement sous le prix habituel au Québec";
    } else if (discountPercent !== null && discountPercent >= 25) {
      surpriseTag = `-${discountPercent} %`;
      surpriseReason = `Rabais solide de ${discountPercent} % cette semaine`;
    }

    const seasonBadge =
      seasonality?.status === "peak_season"
        ? "🌿 En saison QC"
        : seasonality?.status === "off_season" && quickScore10 >= 7.8
          ? "❄️ Rare hors-saison"
          : null;

    deduped.push({
      ...baseItem,
      quickScore10,
      surpriseScore,
      surpriseTag,
      surpriseReason,
      formatLabel: formatPackSizeLabel(unitInfo),
      isHistoricalLow,
      historicalMin,
      historicalMedian,
      historicalWeeksCount: distinctWeeks,
      seasonBadge,
      isFlashOffer,
    });
  }

  // Strictly deterministic total-order sort (identical output regardless of input row order!)
  // V3.5 (P0-6) : la note /10 AFFICHÉE est la clé primaire (le Podium #1 ≥ #2 ≥ #3 toujours),
  // `surpriseScore` (records, saison, fidélité) ne sert plus qu'à départager les égalités.
  const ranked = [...deduped].sort((a, b) => {
    if (b.quickScore10 !== a.quickScore10) return b.quickScore10 - a.quickScore10;
    if (b.surpriseScore !== a.surpriseScore) return b.surpriseScore - a.surpriseScore;
    if ((b.discountPercent ?? 0) !== (a.discountPercent ?? 0)) {
      return (b.discountPercent ?? 0) - (a.discountPercent ?? 0);
    }
    if ((a.price ?? 999) !== (b.price ?? 999)) return (a.price ?? 999) - (b.price ?? 999);
    const nk = a.normalizedKey.localeCompare(b.normalizedKey);
    if (nk !== 0) return nk;
    const m = a.merchant.localeCompare(b.merchant);
    if (m !== 0) return m;
    return a.id - b.id;
  });

  // Ensure fair banner diversity in Top Surprises (max 4 per banner so 6–7 Quebec banners shine, up to 28 deals!)
  const biggestSurprises: PromoDealItem[] = [];
  const surpriseMerchantCounts = new Map<string, number>();
  for (const item of ranked) {
    if (biggestSurprises.length >= 28) break;
    if (item.quickScore10 < 6.8 && !item.isHistoricalLow && (item.discountPercent ?? 0) < 25) {
      continue;
    }
    const mKey = item.merchant.toLowerCase();
    const c = surpriseMerchantCounts.get(mKey) ?? 0;
    if (c >= 4) continue;
    surpriseMerchantCounts.set(mKey, c + 1);
    biggestSurprises.push(item);
  }

  // Fallback if dataset is small (fill up to 20 deals so Aubaines never looks empty!)
  if (biggestSurprises.length < 16) {
    for (const item of ranked) {
      if (biggestSurprises.length >= 20) break;
      if (!biggestSurprises.some((x) => x.id === item.id)) {
        biggestSurprises.push(item);
      }
    }
  }

  const proteinShocks = ranked.filter((i) => isProteinProduct(i)).slice(0, 24);
  const produceSurprises = ranked.filter((i) => i.aisle === "Fruits & légumes").slice(0, 24);
  const pantryDairyHits = ranked
    .filter((i) => isPantryDairyEssential(i) && !isProteinProduct(i))
    .slice(0, 24);
  const beveragesSnacksHits = ranked.filter((i) => isBeverageOrSnack(i)).slice(0, 24);
  const loyaltyAndFlash = ranked
    .filter((i) => Boolean(i.loyaltyInfo && i.loyaltyInfo.dollarValue >= 0.5) || i.isFlashOffer)
    .slice(0, 24);

  // Banner Leaderboard (Duel des bannières cette semaine)
  const byMerchant = new Map<
    string,
    {
      merchant: string;
      merchantId: number;
      merchantLogo: string | null;
      items: PromoDealItem[];
    }
  >();

  for (const item of ranked) {
    const key = item.merchant.toLowerCase().trim();
    const existing = byMerchant.get(key);
    if (!existing) {
      byMerchant.set(key, {
        merchant: item.merchant,
        merchantId: item.merchantId ?? 0,
        merchantLogo: item.merchantLogo ?? resolveHighResBannerLogo(item.merchant, null),
        items: [item],
      });
    } else {
      existing.items.push(item);
    }
  }

  const bannerLeaderboard: BannerPromoRank[] = Array.from(byMerchant.values())
    .map((group) => {
      const greatDeals = group.items.filter(
        (i) => i.quickScore10 >= 7.8 || i.isHistoricalLow || (i.discountPercent ?? 0) >= 30
      );
      const top = group.items[0];
      // V3.5 (P0-6) : moyenne calculée sur les AUBAINES QUALIFIÉES (ou, à défaut, sur les 5 meilleures
      // offres) au lieu d'une moyenne plate tirée vers 5,4/10 par les articles sans prix barré.
      const scorePool = (greatDeals.length > 0 ? greatDeals : group.items.slice(0, 5)).map(
        (i) => i.quickScore10
      );
      const avgScore10 =
        Math.round((scorePool.reduce((sum, v) => sum + v, 0) / scorePool.length) * 10) / 10;
      const discounts = group.items
        .map((i) => i.discountPercent)
        .filter((d): d is number => d !== null);
      const bestDiscountPercent = discounts.length ? Math.max(...discounts) : null;

      return {
        merchant: group.merchant,
        merchantId: group.merchantId,
        merchantLogo: group.merchantLogo,
        greatDealCount: greatDeals.length,
        totalAnalyzed: group.items.length,
        avgScore10,
        bestDiscountPercent,
        topDealName: top.name,
        topDealPriceDisplay: top.priceDisplay,
      };
    })
    .filter((b) => b.totalAnalyzed >= 2)
    .sort((a, b) => {
      if (b.greatDealCount !== a.greatDealCount) return b.greatDealCount - a.greatDealCount;
      if (b.avgScore10 !== a.avgScore10) return b.avgScore10 - a.avgScore10;
      if (b.totalAnalyzed !== a.totalAnalyzed) return b.totalAnalyzed - a.totalAnalyzed;
      return a.merchant.localeCompare(b.merchant, "fr-CA");
    })
    .slice(0, 10);

  const allGreatDeals = ranked.filter(
    (i) => i.quickScore10 >= 7.5 || i.isHistoricalLow || (i.discountPercent ?? 0) >= 25
  );
  const greatDealsCount = allGreatDeals.length;
  const historicalLowsCount = ranked.filter((i) => i.isHistoricalLow).length;
  const allDiscounts = ranked
    .map((i) => i.discountPercent)
    .filter((d): d is number => d !== null);
  const maxDiscountPercent = allDiscounts.length ? Math.max(...allDiscounts) : null;

  const leaderNames = bannerLeaderboard
    .slice(0, 2)
    .map((b) => b.merchant)
    .join(" et ");

  // Compute human-readable circular week label (Quebec circular cycle runs Thu -> Wed)
  const day = now.getDay(); // 0=Sun..4=Thu
  const diffToThu = (day + 3) % 7;
  const thu = new Date(now.getTime() - diffToThu * 86400000);
  const wed = new Date(thu.getTime() + 6 * 86400000);
  const fmt = (d: Date) => d.toLocaleDateString("fr-CA", { day: "numeric", month: "short" });
  const weekLabel = `Semaine du ${fmt(thu)} au ${fmt(wed)}`;

  const headline =
    greatDealsCount > 0 && leaderNames
      ? `${greatDealsCount} vraies aubaines vérifiées sur ${ranked.length} offres — ${leaderNames} ${
          bannerLeaderboard.slice(0, 2).length > 1 ? "en comptent" : "en compte"
        } le plus cette semaine.`
      : ranked.length > 0
        ? `${ranked.length} offres analysées cette semaine autour de ${postalCode}.`
        : `Collecte des circulaires en cours pour le secteur ${postalCode}.`;

  return {
    postalCode,
    halalOnly,
    noTrapsOnly,
    generatedAt: now.toISOString(),
    weekLabel,
    backend,
    headline,
    stats: {
      totalAnalyzed: ranked.length,
      greatDealsCount,
      historicalLowsCount,
      maxDiscountPercent,
      bannersCount: byMerchant.size,
    },
    biggestSurprises,
    proteinShocks,
    produceSurprises,
    pantryDairyHits,
    beveragesSnacksHits,
    loyaltyAndFlash,
    bannerLeaderboard,
    allGreatDeals: allGreatDeals.slice(0, 120),
  };
}
