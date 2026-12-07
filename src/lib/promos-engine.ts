import { isWithinPriceFence } from "./analytics";
import { isTrapFreeDeal, withStructuredTraps } from "./deal-filters";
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
import { getIsoWeekKey } from "./week-key";

export type PromoCategoryKey =
  | "surprises"
  | "page1"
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
  /** V4.2 : True when item is featured on Page 1 (front cover) of the grocer's circular */
  isFrontPage?: boolean;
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

export interface BannerFrontPageSpotlight {
  merchant: string;
  merchantLogo: string | null;
  flyerId: number | null;
  greatDealsCount: number;
  frontPageCount: number;
  items: PromoDealItem[];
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
    frontPageDealsCount?: number;
  };
  biggestSurprises: PromoDealItem[];
  /** V4.2 : Vedettes Page 1 groupées par grande épicerie du Québec (style SOSCuisine + Glouton) */
  frontPageSpotlights?: BannerFrontPageSpotlight[];
  proteinShocks: PromoDealItem[];
  produceSurprises: PromoDealItem[];
  pantryDairyHits: PromoDealItem[];
  beveragesSnacksHits?: PromoDealItem[];
  loyaltyAndFlash: PromoDealItem[];
  bannerLeaderboard: BannerPromoRank[];
  /** V4.2 : Catalogue complet équilibré (jusqu'à 480 aubaines vérifiées, 35–65 par épicerie) */
  allGreatDeals?: PromoDealItem[];
  /**
   * Audit déc. 2026 (§3.1) : faux quand un circulaire, le détail de certaines offres ou l'historique
   * n'a pas pu être lu. L'écran le dit au lieu de présenter un résultat partiel comme final.
   */
  complete?: boolean;
  /** Bannières dont le circulaire n'a pas répondu (résultat incomplet). */
  incompleteMerchants?: string[];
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
  "tigre géant",
  "tigre geant",
]);

const SPOTLIGHT_BANNER_ORDER = [
  "maxi",
  "super c",
  "iga",
  "metro",
  "provigo",
  "walmart",
  "adonis",
  "costco",
  "tigre géant",
];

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
  return /\b(oeufs?|œufs?|tofu|saumon|crevettes?|thon|poulet|boeuf|bœuf|porc|dinde|agneau|veau|tilapia|morue|truites?|saucisses?|bacon)\b/i.test(
    norm
  );
}

function isBeverageOrSnack(item: FlyerItem): boolean {
  if (item.aisle === "Boissons") return true;
  return /\b(red\s*bull|monster|caf[eé]|jus|coca|pepsi|eau p[eé]tillante|bubly|perrier|croustilles|chips|doritos|biscuits?|craquelins?|chocolat|cr[eè]me glac[eé]e|gelato|sorbet|collation|barres? tendres?|noix|arachides?)\b/i.test(
    item.name
  );
}

function isPantryDairyEssential(item: FlyerItem): boolean {
  if (
    item.aisle === "Produits laitiers & œufs" ||
    item.aisle === "Garde-manger" ||
    item.aisle === "Boulangerie" ||
    item.aisle === "Surgelés"
  ) {
    return true;
  }
  return /\b(beurre|margarine|fromage|cheddar|lait|yogourt|cafe|café|huile|pates|pâtes|riz|papier|detergent|détergent|lessive|pizza)\b/i.test(
    item.name
  );
}

function hasStrictTrap(item: FlyerItem): boolean {
  return (item.trapWarnings ?? []).some(
    (w) => w.type === "multi_buy_required" || w.type === "member_only"
  );
}

interface UnifiedCandidateRow extends SnapshotDealRow {
  page_number?: number;
  post_price_text?: string | null;
  description?: string | null;
  /**
   * Audit déc. 2026 (§4, §7.2) : l'offre du circulaire d'origine. Ses conditions de prix (membre,
   * « 3 pour 5 $ », unité, rabais recalculé) sont conservées telles quelles : la carte des Aubaines
   * dit la même chose que le circulaire et la fiche.
   */
  source?: FlyerItem;
}

function liveItemToCandidateRow(it: FlyerItem): UnifiedCandidateRow {
  return {
    flyer_id: it.flyerId,
    flyer_item_id: it.id,
    merchant_id: it.merchantId ?? null,
    merchant_name: it.merchant,
    product_name: it.name,
    normalized_key: it.normalizedKey,
    brand: it.brand ?? null,
    aisle: it.aisle,
    price: it.price ?? 0,
    original_price: it.originalPrice ?? null,
    per_100g: it.unitInfo?.per100g ?? null,
    per_lb: it.unitInfo?.perLb ?? null,
    per_100ml: it.unitInfo?.per100ml ?? null,
    unit_badge: it.unitInfo?.displayBadge ?? null,
    sale_story: it.saleStory ?? null,
    cutout_image_url: it.cutoutImageUrl ?? null,
    valid_from: it.validFrom ?? null,
    valid_to: it.validTo ?? null,
    page_number: it.pageNumber,
    post_price_text: it.postPriceText ?? null,
    description: it.description ?? null,
    source: it,
  };
}

export function buildWeeklyPromosReport(params: {
  postalCode: string;
  halalOnly: boolean;
  noTrapsOnly?: boolean;
  backend: "supabase" | "sqlite";
  activeRows: SnapshotDealRow[];
  /** V4.2 : Articles directs des circulaires complets en cours & semaine prochaine (avec pageNumber = 1 !) */
  liveItems?: FlyerItem[];
  historyByKey: Map<string, RecordHistoryPoint[]>;
  nowDate?: Date;
}): WeeklyPromosResponse {
  const {
    postalCode,
    halalOnly,
    noTrapsOnly = false,
    backend,
    activeRows,
    liveItems = [],
    historyByKey,
  } = params;
  const now = params.nowDate ?? new Date();
  const currentMonth = now.getMonth() + 1;

  // Merge live circular items FIRST (rich metadata: pageNumber, postPriceText, description) + DB snapshot rows
  const byItemId = new Map<number, UnifiedCandidateRow>();
  for (const it of liveItems) {
    if (it.price !== null && it.price > 0 && !it.isRebateOnly) {
      byItemId.set(it.id, liveItemToCandidateRow(it));
    }
  }
  for (const r of activeRows) {
    const existing = byItemId.get(r.flyer_item_id);
    if (!existing) {
      byItemId.set(r.flyer_item_id, r);
    }
  }

  const deduped: PromoDealItem[] = [];
  const seenKeys = new Set<string>();

  // Strictly deterministic input order (live Page 1 items win ties so pageNumber === 1 is preserved!)
  const sortedInput = Array.from(byItemId.values()).sort((a, b) => {
    const p1a = a.page_number === 1 ? 0 : 1;
    const p1b = b.page_number === 1 ? 0 : 1;
    if (p1a !== p1b) return p1a - p1b;
    if ((a.price ?? 999) !== (b.price ?? 999)) return (a.price ?? 999) - (b.price ?? 999);
    const nk = a.normalized_key.localeCompare(b.normalized_key);
    if (nk !== 0) return nk;
    const mn = a.merchant_name.localeCompare(b.merchant_name);
    if (mn !== 0) return mn;
    return a.flyer_item_id - b.flyer_item_id;
  });

  for (const row of sortedInput) {
    if (!row.price || row.price <= 0) continue;
    // Never include phantom fallback "Circulaire" rows!
    if (row.merchant_name.trim().toLowerCase() === "circulaire") continue;
    if (isSuspiciousCostcoRebateRow(row)) continue;
    if (isNonFoodMerchant(row.merchant_name)) continue;
    if (isNonFoodProductText(row.product_name, row.sale_story)) continue;
    if (halalOnly && containsPorkOrAlcohol(row.product_name)) continue;

    const canonicalMerchant = canonicalizeQuebecMerchant(row.merchant_name);
    if (canonicalMerchant.toLowerCase() === "circulaire") continue;

    // Separate active vs upcoming circular weeks in dedup key so Wednesday has BOTH weeks intact!
    const vfMs = row.valid_from ? Date.parse(row.valid_from) : NaN;
    const weekSlot = !Number.isNaN(vfMs) && vfMs > now.getTime() + 6 * 3600 * 1000 ? "up" : "act";
    const dedupKey = `${canonicalMerchant.toLowerCase()}|${weekSlot}|${row.normalized_key}`;
    if (seenKeys.has(dedupKey)) continue;
    seenKeys.add(dedupKey);

    const parsedUnit =
      parseNormalizedUnit(
        row.price,
        row.product_name,
        row.description,
        row.post_price_text,
        row.sale_story
      ) ??
      inferStandardQuebecUnitInfo(
        row.price,
        row.product_name,
        row.description,
        row.post_price_text,
        row.sale_story
      );

    const src = row.source;
    const unitInfo =
      src?.unitInfo ??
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

    const priceDisplay = src?.priceDisplay || formatCAD(row.price);
    const classified = classifyAisle(row.product_name, row.description);
    const aisle = (
      row.aisle && row.aisle !== "Autres" ? row.aisle : classified
    ) as FlyerItem["aisle"];
    // Exclude non-food household items unless exceptional paper/laundry staple
    if (
      aisle === "Pharmacie & maison" &&
      !/\b(papier hygienique|essuie[\s-]?tout|lessive|detergent)\b/i.test(
        row.product_name.normalize("NFD").replace(/[\u0300-\u036f]/g, "")
      )
    ) {
      continue;
    }

    const dietaryTags = Array.from(
      new Set([
        ...(src?.dietaryTags ?? []),
        ...detectDietaryTags(row.product_name, row.merchant_name, row.brand, row.sale_story),
      ])
    );
    const loyaltyInfo =
      src?.loyaltyInfo ??
      detectLoyaltyReward(row.price, row.merchant_name, row.product_name, row.sale_story);
    const shrinkflation = detectShrinkflation(row.product_name, unitInfo);
    const trapWarnings = withStructuredTraps(
      detectFlyerTraps({
        name: row.product_name,
        saleStory: row.sale_story,
        description: row.description,
        price: row.price,
        validFrom: row.valid_from,
        validTo: row.valid_to,
        postPriceText: row.post_price_text ?? null,
        prePriceText: src?.prePriceText ?? null,
        disclaimerText: src?.disclaimerText ?? null,
      }),
      src
    );

    if (noTrapsOnly && !isTrapFreeDeal({ ...(src ?? {}), price: row.price, trapWarnings })) {
      continue;
    }

    // Audit déc. 2026 (§4.3) : pour une offre de circulaire, on garde SON rabais (déjà ramené dans la
    // même unité que le prix) : le badge des Aubaines = la carte = la fiche.
    const originalPrice = src ? src.originalPrice : row.original_price;
    const origDiscount =
      originalPrice && originalPrice > row.price
        ? Math.round(((originalPrice - row.price) / originalPrice) * 100)
        : null;
    const storyDiscount = extractSaleStoryPercent(row.sale_story);
    const discountPercent = src
      ? src.discountPercent
      : origDiscount !== null && storyDiscount !== null
        ? Math.max(origDiscount, storyDiscount)
        : origDiscount ?? storyDiscount;

    // Historical analysis with ONS anti-outlier fence.
    // Audit déc. 2026 (§3.1) : seules les semaines ANTÉRIEURES à l'offre comptent. Les prix vus cette
    // semaine (y compris par la navigation des autres visiteurs) ne changent donc plus le résultat.
    const offerWeek = getIsoWeekKey(row.valid_from);
    const rawHistory = (historyByKey.get(row.normalized_key) ?? []).filter(
      (h) => h.observed_week < offerWeek
    );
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
    const isFrontPage = row.page_number === 1;

    const baseItem: FlyerItem = {
      id: row.flyer_item_id,
      flyerId: row.flyer_id,
      merchant: canonicalMerchant,
      merchantId: row.merchant_id ?? undefined,
      merchantLogo: resolveHighResBannerLogo(canonicalMerchant, null),
      name: row.product_name,
      brand: row.brand,
      description: row.description ?? null,
      saleStory: row.sale_story,
      price: row.price,
      originalPrice,
      priceDisplay,
      prePriceText: src?.prePriceText ?? null,
      postPriceText: row.post_price_text ?? null,
      memberPricing: src?.memberPricing ?? null,
      multiBuy: src?.multiBuy ?? null,
      priceUnit: src?.priceUnit ?? null,
      disclaimerText: src?.disclaimerText ?? null,
      unitPriceCheck: src?.unitPriceCheck ?? null,
      detailChecked: src?.detailChecked,
      cutoutImageUrl: row.cutout_image_url,
      validFrom: row.valid_from,
      validTo: row.valid_to,
      left: 0,
      right: 100,
      top: 100,
      bottom: 0,
      pageNumber: row.page_number,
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
    if (isFrontPage) surpriseScore += 9;
    if (discountPercent !== null && discountPercent >= 45) surpriseScore += 16;
    else if (discountPercent !== null && discountPercent >= 35) surpriseScore += 11;
    else if (discountPercent !== null && discountPercent >= 25) surpriseScore += 5;

    if (loyaltyInfo && loyaltyInfo.dollarValue >= 1.5) surpriseScore += 8;
    if (isFlashOffer) surpriseScore += 5;
    if (seasonality?.status === "peak_season") surpriseScore += 4;
    if (seasonality?.status === "off_season" && quickScore10 >= 7.8) surpriseScore += 9;
    if (CORE_QUEBEC_SUPERMARKETS.has(canonicalMerchant.toLowerCase())) surpriseScore += 4;
    if (hasStrictTrap(baseItem)) surpriseScore -= 7;
    if (aisle === "Autres") surpriseScore -= 12;

    surpriseScore = Math.max(0, Math.min(100, Math.round(surpriseScore)));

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
        originalPrice && originalPrice > row.price
          ? `Économie de ${formatCAD(originalPrice - row.price)} sur le prix régulier (${formatCAD(originalPrice)})`
          : `Chute rare de ${discountPercent} % annoncée au circulaire`;
    } else if (isFrontPage && quickScore10 >= 7.8) {
      surpriseTag = "⭐ Vedette Page 1";
      surpriseReason = unitInfo?.displayBadge
        ? `Spécial de couverture (${unitInfo.displayBadge})`
        : `Spécial vedette en couverture chez ${canonicalMerchant}`;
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
      isFrontPage,
    });
  }

  // Strictly deterministic total-order sort (quickScore10 primary!)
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

  // Top Surprises global digest (max 4 per banner so 7+ banners shine in the global podium/grid, up to 32)
  const biggestSurprises: PromoDealItem[] = [];
  const surpriseMerchantCounts = new Map<string, number>();
  for (const item of ranked) {
    if (biggestSurprises.length >= 32) break;
    if (item.quickScore10 < 6.8 && !item.isHistoricalLow && (item.discountPercent ?? 0) < 25) {
      continue;
    }
    const mKey = item.merchant.toLowerCase();
    const c = surpriseMerchantCounts.get(mKey) ?? 0;
    if (c >= 4) continue;
    surpriseMerchantCounts.set(mKey, c + 1);
    biggestSurprises.push(item);
  }

  if (biggestSurprises.length < 16) {
    for (const item of ranked) {
      if (biggestSurprises.length >= 20) break;
      if (!biggestSurprises.some((x) => x.id === item.id)) {
        biggestSurprises.push(item);
      }
    }
  }

  // Qualified great deals pool across all banners
  const qualifiedPool = ranked.filter(
    (i) =>
      i.quickScore10 >= 7.5 ||
      i.isHistoricalLow ||
      Boolean(i.isFrontPage && i.quickScore10 >= 7.2) ||
      (i.discountPercent ?? 0) >= 25
  );

  // Rich per-aisle pools (up to 90 each so store + aisle combinations always have rich results!)
  const proteinShocks = qualifiedPool.filter((i) => isProteinProduct(i)).slice(0, 90);
  const produceSurprises = qualifiedPool
    .filter((i) => i.aisle === "Fruits & légumes")
    .slice(0, 90);
  const pantryDairyHits = qualifiedPool
    .filter((i) => isPantryDairyEssential(i) && !isProteinProduct(i))
    .slice(0, 90);
  const beveragesSnacksHits = qualifiedPool.filter((i) => isBeverageOrSnack(i)).slice(0, 90);
  const loyaltyAndFlash = ranked
    .filter((i) => Boolean(i.loyaltyInfo && i.loyaltyInfo.dollarValue >= 0.5) || i.isFlashOffer)
    .slice(0, 90);

  // Group items by merchant for Leaderboard + Page 1 Spotlights + Balanced 480-item catalog
  const byMerchant = new Map<
    string,
    {
      merchant: string;
      merchantId: number;
      merchantLogo: string | null;
      items: PromoDealItem[];
      greatItems: PromoDealItem[];
    }
  >();

  for (const item of ranked) {
    const key = item.merchant.toLowerCase().trim();
    const isGreat =
      item.quickScore10 >= 7.5 ||
      item.isHistoricalLow ||
      Boolean(item.isFrontPage && item.quickScore10 >= 7.2) ||
      (item.discountPercent ?? 0) >= 25;

    const existing = byMerchant.get(key);
    if (!existing) {
      byMerchant.set(key, {
        merchant: item.merchant,
        merchantId: item.merchantId ?? 0,
        merchantLogo: item.merchantLogo ?? resolveHighResBannerLogo(item.merchant, null),
        items: [item],
        greatItems: isGreat ? [item] : [],
      });
    } else {
      existing.items.push(item);
      if (isGreat) existing.greatItems.push(item);
    }
  }

  // Build balanced full catalog (up to 65 verified deals per banner, max 480 total) so clicking ANY store
  // like Super C, Maxi, IGA, Metro, Walmart, or Adonis shows 30–65+ deals instead of 2!
  const balancedGreatDeals: PromoDealItem[] = [];
  const perBannerCounts = new Map<string, number>();
  for (const item of qualifiedPool) {
    if (balancedGreatDeals.length >= 480) break;
    const mk = item.merchant.toLowerCase();
    const c = perBannerCounts.get(mk) ?? 0;
    if (c >= 65) continue;
    perBannerCounts.set(mk, c + 1);
    balancedGreatDeals.push(item);
  }

  // Build "Vedettes Page 1 par épicerie" showcase (ordered by Quebec's top supermarkets)
  const frontPageSpotlights: BannerFrontPageSpotlight[] = Array.from(byMerchant.values())
    .filter((g) => g.greatItems.length >= 3)
    .sort((a, b) => {
      const ia = SPOTLIGHT_BANNER_ORDER.findIndex((s) => a.merchant.toLowerCase().includes(s));
      const ib = SPOTLIGHT_BANNER_ORDER.findIndex((s) => b.merchant.toLowerCase().includes(s));
      const ra = ia === -1 ? 99 : ia;
      const rb = ib === -1 ? 99 : ib;
      if (ra !== rb) return ra - rb;
      return b.greatItems.length - a.greatItems.length;
    })
    .slice(0, 8)
    .map((g) => {
      const frontPageItems = g.greatItems.filter((i) => i.isFrontPage);
      const showcasePool = [
        ...frontPageItems,
        ...g.greatItems.filter((i) => !i.isFrontPage),
      ].slice(0, 6);
      return {
        merchant: g.merchant,
        merchantLogo: g.merchantLogo,
        flyerId: showcasePool[0]?.flyerId ?? g.items[0]?.flyerId ?? null,
        greatDealsCount: g.greatItems.length,
        frontPageCount: frontPageItems.length,
        items: showcasePool,
      };
    });

  // Audit déc. 2026 (§3.2) : le Duel compte les aubaines du MÊME catalogue que le filtre par
  // enseigne (Duel = filtre, bannière par bannière), sans coupure à 14 bannières.
  const catalogByMerchant = new Map<string, PromoDealItem[]>();
  for (const item of balancedGreatDeals) {
    const key = item.merchant.toLowerCase().trim();
    const arr = catalogByMerchant.get(key) ?? [];
    arr.push(item);
    catalogByMerchant.set(key, arr);
  }

  const bannerLeaderboard: BannerPromoRank[] = Array.from(byMerchant.entries())
    .filter(([key]) => catalogByMerchant.has(key))
    .map(([key, group]) => {
      const greatDeals = catalogByMerchant.get(key) ?? [];
      // If a supermarket has < 6 items scoring >= 7.5 (e.g. small flyer), still expose its top deals when clicked
      const top = greatDeals[0] ?? group.items[0];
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
    .sort((a, b) => {
      const aCore = CORE_QUEBEC_SUPERMARKETS.has(a.merchant.toLowerCase()) ? 1 : 0;
      const bCore = CORE_QUEBEC_SUPERMARKETS.has(b.merchant.toLowerCase()) ? 1 : 0;
      if (b.greatDealCount !== a.greatDealCount) return b.greatDealCount - a.greatDealCount;
      if (bCore !== aCore) return bCore - aCore;
      if (b.avgScore10 !== a.avgScore10) return b.avgScore10 - a.avgScore10;
      if (b.totalAnalyzed !== a.totalAnalyzed) return b.totalAnalyzed - a.totalAnalyzed;
      return a.merchant.localeCompare(b.merchant, "fr-CA");
    });

  // Audit déc. 2026 (§3.2) : « X aubaines » = le catalogue affiché (et non un autre ensemble).
  const greatDealsCount = balancedGreatDeals.length;
  const historicalLowsCount = ranked.filter((i) => i.isHistoricalLow).length;
  const frontPageDealsCount = balancedGreatDeals.filter((i) => i.isFrontPage).length;
  const allDiscounts = ranked
    .map((i) => i.discountPercent)
    .filter((d): d is number => d !== null);
  const maxDiscountPercent = allDiscounts.length ? Math.max(...allDiscounts) : null;

  const leaderNames = bannerLeaderboard
    .slice(0, 2)
    .map((b) => b.merchant)
    .join(" et ");

  // Compute human-readable circular week label (Quebec circular cycle runs Thu -> Wed)
  const day = now.getDay();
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
      bannersCount: catalogByMerchant.size,
      frontPageDealsCount,
    },
    biggestSurprises,
    frontPageSpotlights,
    proteinShocks,
    produceSurprises,
    pantryDairyHits,
    beveragesSnacksHits,
    loyaltyAndFlash,
    bannerLeaderboard,
    allGreatDeals: balancedGreatDeals,
  };
}
