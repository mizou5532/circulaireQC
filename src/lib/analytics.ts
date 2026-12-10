import { getRealSnapshotsForKeyStore, recordPriceSnapshotsStore } from "./storage";
import { enrichFlyerItemsWithDetails, fetchItemDetail, searchFlyerItems } from "./flipp";
import { DEAL_TIER_VERDICT, dealTierFromScore10 } from "./deal-score";
import { offerScore10 } from "./offer-score";
import { resolveOfferTiming } from "./offer-timing";
import { cheaperListedOffer, isCheapestAmongListed } from "./listed-offers";
import {
  classifyAisle,
  detectShrinkflation,
  formatCAD,
  formatPackSizeLabel,
  inferStandardQuebecUnitInfo,
  normalizeProductKey,
  parseNormalizedUnit,
} from "./pricing";
import {
  buildComparisonSearchQueries,
  canonicalizeQuebecMerchant,
  classifyProductIdentity,
  evaluateProductMatch,
  extractBrand,
  merchantCanonicalKey,
} from "./product-matcher";
import { resolveStoreProductUrl } from "./search-taxonomy";
import { fetchStatCanQuebecBenchmark } from "./statcan-qc";
import {
  attachTargetUnitScaleToPrice,
  buildProductHistoryVerdict,
  extractSnapshotUnitMetrics,
  isWithinComparableHistoryFence,
  snapshotSortScore,
} from "./price-history";
import { isRegularShelfSnapshot } from "./regular-prices";
import { getIsoWeekKey } from "./week-key";
import type {
  ComparableOffer,
  DealVerdict,
  FlyerItem,
  PriceHistoryPoint,
  ProductAnalyticsResponse,
  StoreHistoryStats,
  TimeRangeKey,
} from "./types";

const RANGE_DAYS: Record<TimeRangeKey, number> = {
  "30d": 35,
  "90d": 95,
  "180d": 185,
  "365d": 370,
};

const STOPWORDS = new Set([
  "de",
  "du",
  "des",
  "la",
  "le",
  "les",
  "ou",
  "et",
  "au",
  "aux",
  "en",
  "avec",
  "sans",
  "chac",
  "chacun",
  "format",
  "varietes",
  "selectionnees",
  "selection",
  "choisis",
  "emballage",
  "paquet",
  "produit",
  "produits",
  "surgele",
  "surgelee",
  "surgeles",
  "surgelees",
  "frais",
  "fraiche",
  "fraiches",
  "original",
  "originale",
  "classique",
]);

function tokenizeMeaningful(text: string): string[] {
  return text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\b\d+(?:[.,]\d+)?\s*(?:g|kg|ml|l|lb|oz|un|pk|pack)\b/g, " ")
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length >= 3 && !STOPWORDS.has(w));
}

/**
 * Computes strict same-SKU semantic match confidence (0..1) between target product and a historical row.
 * Prevents generic single-word false matches and penalizes competing explicit brands for strict history.
 */
export function computeProductSimilarity(targetName: string, candidateName: string): {
  score: number;
  exactBrandMatch: boolean;
} {
  const targetTokens = new Set(tokenizeMeaningful(targetName));
  const candTokens = new Set(tokenizeMeaningful(candidateName));
  if (targetTokens.size === 0 || candTokens.size === 0) {
    return { score: 0, exactBrandMatch: false };
  }

  let shared = 0;
  for (const t of targetTokens) {
    if (candTokens.has(t)) shared += 1;
  }

  const targetBrand = extractBrand(targetName)?.key ?? null;
  const candBrand = extractBrand(candidateName)?.key ?? null;

  // If both have explicit brands and they are DIFFERENT brands, penalize strongly for strict SKU history
  if (targetBrand && candBrand && targetBrand !== candBrand) {
    return { score: shared >= 2 ? 0.35 : 0.1, exactBrandMatch: false };
  }

  const exactBrandMatch = Boolean(targetBrand && candBrand && targetBrand === candBrand);
  const union = new Set([...targetTokens, ...candTokens]).size;
  const jaccard = shared / Math.max(1, union);
  const coverage = shared / Math.max(1, Math.min(targetTokens.size, candTokens.size));

  // Require at least 2 shared tokens if target has >= 2 tokens (unless brand matches + 1 core word)
  if (targetTokens.size >= 2 && shared < 2 && !exactBrandMatch) {
    return { score: 0.15, exactBrandMatch: false };
  }

  const score = Math.min(1, jaccard * 0.45 + coverage * 0.45 + (exactBrandMatch ? 0.25 : 0));
  return { score, exactBrandMatch };
}

/**
 * ONS-inspired Price-Relative Fence:
 * Eliminates impossible outliers (e.g. $2.59 soup or $59.99 wholesale box for an $8.98 wings pack).
 */
export function isWithinPriceFence(candidatePrice: number, anchorPrice: number): boolean {
  if (!Number.isFinite(candidatePrice) || candidatePrice <= 0) return false;
  if (!Number.isFinite(anchorPrice) || anchorPrice <= 0) return true;
  const ratio = candidatePrice / anchorPrice;
  return ratio >= 0.48 && ratio <= 2.15;
}

function formatShortFrDate(date: Date): string {
  return date.toLocaleDateString("fr-CA", { month: "short", day: "numeric" });
}

function getComparableUnitValue(unitInfo: ComparableOffer["unitInfo"]): number | null {
  if (!unitInfo) return null;
  if (unitInfo.per100g !== null) return unitInfo.per100g;
  if (unitInfo.per100ml !== null) return unitInfo.per100ml;
  if (unitInfo.perUnit !== null) return unitInfo.perUnit;
  return null;
}

/**
 * Audit déc. 2026 (§6.1) : la note, le verdict et le résumé de la fiche. La note est CELLE DE LA CARTE
 * (`score10` envoyé par l'écran, sinon calculée avec la même fonction) : la comparaison avec les autres
 * magasins ne la change jamais. Une offre moins chère ailleurs est dite en mots dans le résumé.
 */
export function resolveOfferVerdict(params: {
  score10: number | null | undefined;
  computeScore10: () => number;
  isRebateOnly: boolean;
  price: number | null;
  regularPrice: number | null;
  percentVsRegular: number | null;
  statcanLatestPrice: number | null;
  cheapestComparable: Pick<
    ComparableOffer,
    "merchant" | "price" | "priceDisplay" | "savingsVsCurrent" | "unitInfo"
  > | null;
  hasAnyFormatDiff: boolean;
  unitBadge: string | null;
  /**
   * Audit déc. 2026 (§6.3) : l'offre est la moins chère des offres LISTÉES (au moins une autre).
   * Sans ça, jamais « meilleur prix observé » (avant : affiché avec Adonis listé moins cher).
   */
  isCheapestListed?: boolean;
}): { dealScore10: number; verdict: DealVerdict; verdictSummary: string } {
  if (params.isRebateOnly || params.price === null) {
    return {
      dealScore10: 5.0,
      verdict: "Prix courant en spécial",
      verdictSummary:
        "Rabais instantané par paquet à la caisse : le prix final dépend du poids de l'emballage en magasin. Compare les prix au /lb et au /100g ci-dessous.",
    };
  }
  const price = params.price;
  const dealScore10 =
    typeof params.score10 === "number" && Number.isFinite(params.score10)
      ? Math.round(params.score10 * 10) / 10
      : params.computeScore10();
  const tier = dealTierFromScore10(dealScore10);
  const verdict = DEAL_TIER_VERDICT[tier];
  const { regularPrice, percentVsRegular, statcanLatestPrice } = params;
  const cheaper = params.cheapestComparable;

  let verdictSummary = "Offre dans la norme des circulaires actuels au Québec.";
  const bestListed = params.isCheapestListed === true;
  if (cheaper) {
    const bestUnit = cheaper.unitInfo?.displayBadge;
    if (params.hasAnyFormatDiff && bestUnit && params.unitBadge) {
      verdictSummary = `Meilleur prix au format ailleurs cette semaine : ${cheaper.priceDisplay} (${bestUnit}) chez ${cheaper.merchant} contre ${params.unitBadge} ici.`;
    } else {
      verdictSummary = `${formatCAD(cheaper.savingsVsCurrent)} moins cher chez ${cheaper.merchant} (${formatCAD(
        cheaper.price
      )}) — idéal pour un Imbattable !`;
    }
  } else if (tier === "exceptional") {
    verdictSummary =
      percentVsRegular !== null && percentVsRegular <= -25
        ? `${Math.abs(percentVsRegular)} % sous le prix régulier (${formatCAD(regularPrice)})${
            bestListed ? " et meilleur prix des offres de la semaine listées ici." : "."
          }`
        : statcanLatestPrice && price < statcanLatestPrice * 0.85
          ? `${Math.round(((statcanLatestPrice - price) / statcanLatestPrice) * 100)} % sous la moyenne québécoise Statistique Canada (${formatCAD(
              statcanLatestPrice
            )}).`
          : bestListed
            ? "Meilleur prix des offres de la semaine listées ici."
            : "Excellent prix d'après le rabais et l'historique des prix.";
  } else if (tier === "very_good") {
    verdictSummary =
      percentVsRegular !== null && percentVsRegular < 0
        ? `${Math.abs(percentVsRegular)} % sous le prix régulier (${formatCAD(
            regularPrice
          )}). Bonne promotion hebdomadaire.`
        : "Tarif compétitif comparé aux autres épiceries québécoises cette semaine.";
  } else if (tier === "weak") {
    verdictSummary = "Rabais modeste : surveille le prix cible ou compare les formats au 100 g.";
  }
  return { dealScore10, verdict, verdictSummary };
}

export async function buildProductAnalytics(params: {
  itemId?: number | null;
  name: string;
  brand?: string | null;
  price: number | null;
  originalPrice?: number | null;
  merchant: string;
  description?: string | null;
  postPriceText?: string | null;
  saleStory?: string | null;
  isRebateOnly?: boolean;
  postalCode: string;
  range: TimeRangeKey;
  /** Audit déc. 2026 (§6.1) : la note /10 que la carte affiche ; la fiche reprend ce chiffre tel quel. */
  score10?: number | null;
}): Promise<ProductAnalyticsResponse> {
  const {
    itemId,
    name,
    brand: explicitBrand,
    price: rawPrice,
    originalPrice: rawOriginalPrice,
    merchant: rawMerchant,
    description: rawDescription,
    postPriceText,
    saleStory: rawSaleStory,
    isRebateOnly: rawIsRebateOnly,
    postalCode,
    range,
  } = params;

  const merchant = canonicalizeQuebecMerchant(rawMerchant);
  const merchantKey = merchantCanonicalKey(merchant);
  const normalizedKey = normalizeProductKey(name);

  // Detect rebate-only items even if flag wasn't forwarded explicitly (e.g. old cached Costco item)
  const isRebateOnly = Boolean(
    rawIsRebateOnly ||
      (rawPrice === null &&
        rawSaleStory &&
        /rabais instantan[eé].*paquet|instant savings/i.test(rawSaleStory))
  );
  const price = isRebateOnly ? null : rawPrice;

  // Build smart multi-queries right away (covering BOTH cross-brand equivalents AND same-brand offers)
  const initialQueries = buildComparisonSearchQueries(name, explicitBrand, rawDescription);
  const primaryQuery = initialQueries[0] || name.slice(0, 28);

  // 1. Run target item detail enrichment + multi-query Flipp search + real DB snapshots in parallel!
  const [targetDetail, searchBatches, rawRealRows] = await Promise.all([
    itemId && itemId > 0
      ? fetchItemDetail(itemId, postalCode, 3000).catch(() => null)
      : Promise.resolve(null),
    Promise.all(initialQueries.map((q) => searchFlyerItems(q, postalCode).catch(() => []))),
    getRealSnapshotsForKeyStore(normalizedKey, primaryQuery).catch(() => []),
  ]);

  const effectiveDescription = targetDetail?.description ?? rawDescription ?? null;
  const effectiveSaleStory = targetDetail?.saleStory ?? rawSaleStory ?? null;
  const effectiveBrand = extractBrand(name, targetDetail?.brand ?? explicitBrand);
  const effectiveOriginalPrice =
    isRebateOnly
      ? null
      : (rawOriginalPrice && price && rawOriginalPrice > price
          ? rawOriginalPrice
          : targetDetail?.originalPrice && price && targetDetail.originalPrice > price
            ? targetDetail.originalPrice
            : null);

  const computedUnitInfo = isRebateOnly
    ? null
    : ((postPriceText
        ? parseNormalizedUnit(price, name, effectiveDescription, postPriceText, effectiveSaleStory)
        : null) ??
        targetDetail?.unitInfo ??
        parseNormalizedUnit(price, name, effectiveDescription, postPriceText, effectiveSaleStory) ??
        inferStandardQuebecUnitInfo(
          price,
          name,
          effectiveDescription,
          postPriceText,
          effectiveSaleStory
        ));

  const targetMatchInput = {
    name,
    brand: effectiveBrand?.label ?? null,
    description: effectiveDescription,
    saleStory: effectiveSaleStory,
    postPriceText,
    price,
    unitInfo: computedUnitInfo,
    isRebateOnly,
  };
  const targetIdentity = classifyProductIdentity(targetMatchInput);

  // 2. Deduplicate raw Flipp hits & pre-filter obviously unrelated families BEFORE parallel detail enrichment
  // (Saves all detail calls for genuine comparable candidates -> ~140 ms total for 14 parallel calls!)
  const dedupRaw = new Map<number, FlyerItem>();
  for (const batch of searchBatches) {
    for (const item of batch) {
      if (!dedupRaw.has(item.id)) dedupRaw.set(item.id, item);
    }
  }
  const allLiveRaw = Array.from(dedupRaw.values());

  const preFilteredForEnrichment: FlyerItem[] = [];
  for (const m of allLiveRaw) {
    if (m.isRebateOnly || m.price === null || m.price <= 0) continue;
    const candIdentity = classifyProductIdentity({
      name: m.name,
      brand: m.brand,
      description: m.description,
      saleStory: m.saleStory,
      postPriceText: m.postPriceText,
      price: m.price,
      unitInfo: m.unitInfo,
      aisle: m.aisle,
      merchant: m.merchant,
    });
    // V3.5 (P0-3) : jamais de cosmétique / guitare / quincaillerie dans les comparables d'un aliment
    if ((candIdentity.family === "non_food") !== (targetIdentity.family === "non_food")) {
      continue;
    }
    // Quick family / prep pre-screen so we don't waste enrichment slots on soup or croissants
    if (targetIdentity.family !== "other" && candIdentity.family !== targetIdentity.family) {
      continue;
    }
    // Audit déc. 2026 (§5.1, §5.2) : ni lot « A OU B » de natures différentes, ni produit au porc,
    // face à un produit simple qui n'en contient pas (même règle que evaluateProductMatch).
    if (candIdentity.isMixedLot && !targetIdentity.isMixedLot) continue;
    if (candIdentity.containsPork && !targetIdentity.containsPork) continue;
    if (
      (targetIdentity.prepForm !== "other" || candIdentity.prepForm !== "other") &&
      targetIdentity.prepForm !== candIdentity.prepForm
    ) {
      continue;
    }
    if (targetIdentity.family !== "other" && targetIdentity.isOrganic !== candIdentity.isOrganic) {
      continue;
    }
    preFilteredForEnrichment.push(m);
  }

  // Sort pre-filtered candidates to prioritize diverse merchants & same-brand matches first
  preFilteredForEnrichment.sort((a, b) => {
    const aSame =
      Boolean(effectiveBrand && extractBrand(a.name, a.brand)?.key === effectiveBrand.key) ? 0 : 1;
    const bSame =
      Boolean(effectiveBrand && extractBrand(b.name, b.brand)?.key === effectiveBrand.key) ? 0 : 1;
    if (aSame !== bSame) return aSame - bSame;
    return (a.price ?? 999) - (b.price ?? 999);
  });

  // Limit enrichment to top 16 relevant candidates (covering diverse Quebec banners) + fetch StatCan in parallel!
  const enrichmentPool: FlyerItem[] = [];
  const perBannerEnrichCount = new Map<string, number>();
  for (const cand of preFilteredForEnrichment) {
    const mk = merchantCanonicalKey(cand.merchant);
    const cnt = perBannerEnrichCount.get(mk) ?? 0;
    if (cnt >= 2) continue;
    perBannerEnrichCount.set(mk, cnt + 1);
    enrichmentPool.push(cand);
    if (enrichmentPool.length >= 16) break;
  }

  const [enrichedCandidates, statcanBenchmark] = await Promise.all([
    enrichFlyerItemsWithDetails(enrichmentPool, postalCode, 16),
    fetchStatCanQuebecBenchmark({
      name,
      description: effectiveDescription,
      saleStory: effectiveSaleStory,
      postPriceText,
      unitInfo: computedUnitInfo,
      currentPrice: price,
      range,
    }),
  ]);

  if (enrichedCandidates.length > 0) {
    await recordPriceSnapshotsStore(enrichedCandidates, postalCode);
  }

  const anchorPrice =
    price ??
    enrichedCandidates.find((m) => m.price !== null && m.price > 0)?.price ??
    null;

  // 3. Evaluate & deduplicate comparables across ALL Quebec banners
  // Key by (canonicalMerchant, sameBrandBucket) so checking "Même marque seulement" NEVER loses a banner
  // that sells both its house brand and the target brand!
  const byMerchantAndBrand = new Map<string, ComparableOffer & { _sim: number }>();

  for (const m of enrichedCandidates) {
    if (m.isRebateOnly || m.price === null || m.price <= 0) continue;

    const match = evaluateProductMatch(targetMatchInput, {
      name: m.name,
      brand: m.brand,
      description: m.description,
      saleStory: m.saleStory,
      postPriceText: m.postPriceText,
      price: m.price,
      unitInfo: m.unitInfo,
      aisle: m.aisle,
      isRebateOnly: m.isRebateOnly,
      merchant: m.merchant,
    });
    if (!match.compatible) continue;

    const canonMerchant = canonicalizeQuebecMerchant(m.merchant);
    const canonKey = merchantCanonicalKey(canonMerchant);
    const bucketKey = `${canonKey}::${match.isSameBrand ? "same" : "cross"}`;
    const candBrand = extractBrand(m.name, m.brand);
    const existing = byMerchantAndBrand.get(bucketKey);

    const mUnitVal = getComparableUnitValue(m.unitInfo);
    const existingUnitVal = existing ? getComparableUnitValue(existing.unitInfo) : null;

    // Prefer better unit price when both exist, else lower sticker price
    const betterThanExisting =
      !existing ||
      (mUnitVal !== null && existingUnitVal !== null
        ? mUnitVal < existingUnitVal - 0.005 ||
          (Math.abs(mUnitVal - existingUnitVal) <= 0.005 && m.price < (existing.price ?? 999))
        : m.price < (existing.price ?? 999));

    if (betterThanExisting) {
      const savingsVsCurrent =
        price !== null ? Math.round((price - m.price) * 100) / 100 : null;
      const offerLink = resolveStoreProductUrl(canonMerchant, m.name);

      byMerchantAndBrand.set(bucketKey, {
        id: m.id,
        flyerId: m.flyerId,
        merchant: canonMerchant,
        merchantLogo: m.merchantLogo ?? null,
        name: m.name,
        brand: candBrand?.label ?? m.brand ?? null,
        price: m.price,
        originalPrice: m.originalPrice,
        priceDisplay: m.priceDisplay,
        saleStory: m.saleStory,
        cutoutImageUrl: m.cutoutImageUrl,
        validFrom: m.validFrom,
        validTo: m.validTo,
        unitInfo: m.unitInfo,
        formatLabel: formatPackSizeLabel(m.unitInfo),
        formatDiffers: match.formatDiffers,
        savingsVsCurrent,
        isCheaper: savingsVsCurrent !== null && savingsVsCurrent > 0.05,
        isExactMatch: match.isExactMatch,
        isSameBrand: match.isSameBrand,
        isRebateOnly: false,
        storeUrl: offerLink?.url ?? null,
        dietaryTags: m.dietaryTags,
        loyaltyInfo: m.loyaltyInfo,
        // §6.1 : la note de cette offre telle que sa propre carte l'affiche.
        score10: offerScore10(m),
        _sim: match.score,
      });
    }
  }

  // Ensure the currently viewed fixed-price store offer itself is included
  const currentSameKey = `${merchantKey}::same`;
  const currentCrossKey = `${merchantKey}::cross`;
  if (
    !isRebateOnly &&
    price !== null &&
    !byMerchantAndBrand.has(currentSameKey) &&
    !byMerchantAndBrand.has(currentCrossKey)
  ) {
    const offerLink = resolveStoreProductUrl(merchant, name);
    byMerchantAndBrand.set(currentSameKey, {
      id: itemId ?? 0,
      flyerId: 0,
      merchant,
      merchantLogo: null,
      name,
      brand: effectiveBrand?.label ?? null,
      price,
      originalPrice: effectiveOriginalPrice,
      priceDisplay: formatCAD(price),
      saleStory: effectiveSaleStory,
      cutoutImageUrl: targetDetail?.cutoutImageUrl ?? null,
      validFrom: targetDetail?.validFrom ?? null,
      validTo: targetDetail?.validTo ?? null,
      unitInfo: computedUnitInfo,
      formatLabel: formatPackSizeLabel(computedUnitInfo),
      formatDiffers: false,
      savingsVsCurrent: 0,
      isCheaper: false,
      isExactMatch: true,
      isSameBrand: true,
      isRebateOnly: false,
      storeUrl: targetDetail?.storeUrl ?? offerLink?.url ?? null,
      _sim: 1,
    });
  }

  // Audit déc. 2026 (§6.3) : la liste renvoyée = la liste affichée (sans offres expirées, 18 au plus).
  // « Moins cher chez », « meilleur prix » et le résumé ne citent QUE ces offres.
  const nowForTiming = new Date();
  const comparables: ComparableOffer[] = Array.from(byMerchantAndBrand.values())
    .sort((a, b) => (a.price ?? 999) - (b.price ?? 999))
    .map(({ _sim: _unused, ...rest }) => {
      void _unused;
      return rest;
    })
    .filter(
      (c) =>
        (merchantCanonicalKey(c.merchant) === merchantKey && (c.id === (itemId ?? 0) || c.id === 0)) ||
        !resolveOfferTiming(c, nowForTiming).isExpired
    )
    .slice(0, 18);

  // 4. Filter real historical snapshots from Supabase/SQLite with strict family + unit-aware outlier checks
  const cutoffTime = Date.now() - (RANGE_DAYS[range] ?? 95) * 86400 * 1000;
  const preferredDim: "g" | "ml" | null =
    computedUnitInfo && (computedUnitInfo.per100g !== null || computedUnitInfo.perLb !== null)
      ? "g"
      : computedUnitInfo?.per100ml !== null && computedUnitInfo?.per100ml !== undefined
        ? "ml"
        : null;

  let rejectedOutlierCount = 0;
  const matchedEntries: Array<{
    row: (typeof rawRealRows)[number];
    metrics: ReturnType<typeof extractSnapshotUnitMetrics>;
    isShelfRegular: boolean;
  }> = [];

  for (const r of rawRealRows) {
    const metrics = extractSnapshotUnitMetrics(r);
    const { score, exactBrandMatch } = computeProductSimilarity(name, r.product_name);
    const matchEval = evaluateProductMatch(targetMatchInput, {
      name: r.product_name,
      price: r.price,
      unitInfo: null,
      merchant: r.merchant_name,
    });
    const passesMatch =
      matchEval.compatible ||
      (matchEval.reason !== "non_food_mismatch" &&
        targetIdentity.family === "other" &&
        (exactBrandMatch ? score >= 0.5 : score >= 0.6));
    const passesFence = isWithinComparableHistoryFence(
      { price: r.price, metrics },
      { price: anchorPrice, unitInfo: computedUnitInfo }
    );
    if (!passesMatch || !passesFence) {
      rejectedOutlierCount += 1;
      continue;
    }
    const ts = Date.parse(r.valid_from || r.observed_at);
    if (!Number.isNaN(ts) && ts < cutoffTime) continue;
    matchedEntries.push({
      row: r,
      metrics,
      isShelfRegular: isRegularShelfSnapshot(r),
    });
  }

  const matchedRealRows = matchedEntries.map((e) => e.row);
  const matchedPromoEntries = matchedEntries.filter((e) => !e.isShelfRegular);
  const matchedShelfEntries = matchedEntries
    .filter((e) => e.isShelfRegular)
    .sort((a, b) =>
      (b.row.observed_at || b.row.valid_from || "").localeCompare(
        a.row.observed_at || a.row.valid_from || ""
      )
    );

  // Group verified real promo snapshots by week (Quebec-wide cheapest per week, unit-aware!)
  const realByWeek = new Map<string, { point: PriceHistoryPoint; sortScore: number }>();
  for (const { row: r, metrics } of matchedPromoEntries) {
    const d = new Date(r.valid_from || r.observed_at);
    const iso = Number.isNaN(d.getTime()) ? r.observed_at : d.toISOString();
    const scoreVal = snapshotSortScore(
      { price: r.price, per100g: metrics.per100g, perLb: metrics.perLb, per100ml: metrics.per100ml },
      preferredDim
    );
    const existing = realByWeek.get(r.observed_week);
    if (!existing || scoreVal < existing.sortScore) {
      realByWeek.set(r.observed_week, {
        sortScore: scoreVal,
        point: {
          date: iso,
          label: formatShortFrDate(new Date(iso)),
          price: r.price,
          merchant: canonicalizeQuebecMerchant(r.merchant_name),
          isRealSnapshot: true,
          sourceType: "snapshot",
          per100g: metrics.per100g,
          perLb: metrics.perLb,
          per100ml: metrics.per100ml,
          unitBadge: metrics.unitBadge,
        },
      });
    }
  }
  const sortedRealWeeks = Array.from(realByWeek.values())
    .map((entry) => entry.point)
    .sort((a, b) => a.date.localeCompare(b.date));

  // Store-specific real snapshots (strictly THIS banner + same brand when brand is known!)
  const storePromoEntries = matchedPromoEntries.filter(({ row: r }) => {
    if (merchantCanonicalKey(r.merchant_name) !== merchantKey) return false;
    if (effectiveBrand) {
      const rowBrand = extractBrand(r.product_name);
      if (rowBrand && rowBrand.key !== effectiveBrand.key) return false;
    }
    return true;
  });
  const storeShelfEntries = matchedShelfEntries.filter(({ row: r }) => {
    if (merchantCanonicalKey(r.merchant_name) !== merchantKey) return false;
    if (effectiveBrand) {
      const rowBrand = extractBrand(r.product_name);
      if (rowBrand && rowBrand.key !== effectiveBrand.key) return false;
    }
    return true;
  });

  const storeByWeek = new Map<string, { point: PriceHistoryPoint; sortScore: number }>();
  for (const { row: r, metrics } of storePromoEntries) {
    const d = new Date(r.valid_from || r.observed_at);
    const iso = Number.isNaN(d.getTime()) ? r.observed_at : d.toISOString();
    const scoreVal = snapshotSortScore(
      { price: r.price, per100g: metrics.per100g, perLb: metrics.perLb, per100ml: metrics.per100ml },
      preferredDim
    );
    const existing = storeByWeek.get(r.observed_week);
    if (!existing || scoreVal < existing.sortScore) {
      storeByWeek.set(r.observed_week, {
        sortScore: scoreVal,
        point: {
          date: iso,
          label: formatShortFrDate(new Date(iso)),
          price: r.price,
          merchant,
          isRealSnapshot: true,
          sourceType: "snapshot",
          per100g: metrics.per100g,
          perLb: metrics.perLb,
          per100ml: metrics.per100ml,
          unitBadge: metrics.unitBadge,
        },
      });
    }
  }
  const sortedStoreWeeks = Array.from(storeByWeek.values())
    .map((entry) => entry.point)
    .sort((a, b) => a.date.localeCompare(b.date));

  // Determine honest regular price (Flipp original_price -> same-brand comparables -> Option D shelf regular)
  const sameBrandOriginals = comparables
    .filter((c) => c.isSameBrand && !c.formatDiffers)
    .map((c) => c.originalPrice)
    .filter(
      (p): p is number => p !== null && p > 0 && (anchorPrice === null || p <= anchorPrice * 2.3)
    );
  const latestShelf = storeShelfEntries[0] ?? matchedShelfEntries[0] ?? null;
  const shelfRegularCandidate =
    latestShelf &&
    (anchorPrice === null ||
      (latestShelf.row.price >= anchorPrice * 0.75 && latestShelf.row.price <= anchorPrice * 2.5))
      ? latestShelf.row.price
      : null;

  const regularPrice =
    effectiveOriginalPrice ??
    (sameBrandOriginals.length > 0
      ? Math.round((sameBrandOriginals.reduce((a, b) => a + b, 0) / sameBrandOriginals.length) * 100) /
        100
      : shelfRegularCandidate);

  const currentPointUnitMeta = {
    per100g: computedUnitInfo?.per100g ?? null,
    perLb: computedUnitInfo?.perLb ?? null,
    per100ml: computedUnitInfo?.per100ml ?? null,
    unitBadge: computedUnitInfo?.displayBadge ?? null,
  };

  const nowMs = Date.now();
  const shelfRefIso = new Date(nowMs - 24 * 3600 * 1000).toISOString();
  const latestShelfPoint: PriceHistoryPoint | null = latestShelf
    ? {
        date: (() => {
          const rawIso = latestShelf.row.observed_at || latestShelf.row.valid_from || shelfRefIso;
          return rawIso > shelfRefIso ? shelfRefIso : rawIso;
        })(),
        label: "Prix rég. rayon",
        price: latestShelf.row.price,
        merchant: canonicalizeQuebecMerchant(latestShelf.row.merchant_name),
        isRealSnapshot: true,
        sourceType: "shelf_regular",
        per100g: latestShelf.metrics.per100g,
        perLb: latestShelf.metrics.perLb,
        per100ml: latestShelf.metrics.per100ml,
        unitBadge: latestShelf.metrics.unitBadge,
      }
    : null;

  const ensureCurrentPointLast = (pts: PriceHistoryPoint[]) => {
    pts.sort((a, b) => a.date.localeCompare(b.date));
    if (price === null) return;
    const last = pts[pts.length - 1];
    if (!last || last.sourceType !== "snapshot" || Math.abs(last.price - price) >= 0.01) {
      pts.push({
        date: new Date(nowMs).toISOString(),
        label: "Auj.",
        price,
        merchant,
        isRealSnapshot: true,
        sourceType: "snapshot",
        ...currentPointUnitMeta,
      });
    }
  };

  // 5. Build Quebec Market History (with StatCan official QC benchmark when < 3 real weeks!)
  const history: PriceHistoryPoint[] = [];
  let dataSourceMode: ProductAnalyticsResponse["dataSourceMode"] = "building";

  if (sortedRealWeeks.length >= 3) {
    dataSourceMode = "verified";
    history.push(...sortedRealWeeks);
    if (latestShelfPoint) {
      history.push(latestShelfPoint);
    }
    ensureCurrentPointLast(history);
  } else if (statcanBenchmark && statcanBenchmark.points.length >= 2) {
    dataSourceMode = "statcan_augmented";
    history.push(
      ...statcanBenchmark.points.map((pt) => ({
        ...pt,
        ...attachTargetUnitScaleToPrice(pt.price, computedUnitInfo, price),
      }))
    );
    if (latestShelfPoint) {
      history.push(latestShelfPoint);
    } else if (regularPrice && price !== null && regularPrice > price) {
      const oneWeekAgo = new Date(nowMs - 7 * 86400 * 1000);
      history.push({
        date: oneWeekAgo.toISOString(),
        label: "Prix rég.",
        price: regularPrice,
        merchant: `Tarif régulier (${merchant})`,
        isRealSnapshot: true,
        sourceType: "regular_price",
        ...attachTargetUnitScaleToPrice(regularPrice, computedUnitInfo, price),
      });
    }
    ensureCurrentPointLast(history);
  } else {
    dataSourceMode =
      comparables.length >= 2 || regularPrice || latestShelfPoint ? "market_snapshot" : "building";
    if (latestShelfPoint) {
      history.push(latestShelfPoint);
    } else if (regularPrice && price !== null && regularPrice > price) {
      const twoWeeksAgo = new Date(nowMs - 14 * 86400 * 1000);
      history.push({
        date: twoWeeksAgo.toISOString(),
        label: "Prix rég.",
        price: regularPrice,
        merchant: `Tarif régulier (${merchant})`,
        isRealSnapshot: true,
        sourceType: "regular_price",
        ...attachTargetUnitScaleToPrice(regularPrice, computedUnitInfo, price),
      });
    }
    for (const pt of sortedRealWeeks) {
      history.push(pt);
    }
    ensureCurrentPointLast(history);
  }

  // 6. Build Store-Specific History ("Chez [Magasin] seulement")
  const storeHistory: PriceHistoryPoint[] = [];
  const storeRegularPrice = effectiveOriginalPrice ?? storeShelfEntries[0]?.row.price ?? null;
  if (storeShelfEntries[0]) {
    const s = storeShelfEntries[0];
    const rawIso = s.row.observed_at || s.row.valid_from || shelfRefIso;
    storeHistory.push({
      date: rawIso > shelfRefIso ? shelfRefIso : rawIso,
      label: "Prix rég. rayon",
      price: s.row.price,
      merchant: `Rayon · ${merchant}`,
      isRealSnapshot: true,
      sourceType: "shelf_regular",
      per100g: s.metrics.per100g,
      perLb: s.metrics.perLb,
      per100ml: s.metrics.per100ml,
      unitBadge: s.metrics.unitBadge,
    });
  } else if (effectiveOriginalPrice && price !== null && effectiveOriginalPrice > price) {
    const twoWeeksAgo = new Date(nowMs - 14 * 86400 * 1000);
    storeHistory.push({
      date: twoWeeksAgo.toISOString(),
      label: "Prix rég.",
      price: effectiveOriginalPrice,
      merchant: `Tarif régulier · ${merchant}`,
      isRealSnapshot: true,
      sourceType: "regular_price",
      ...attachTargetUnitScaleToPrice(effectiveOriginalPrice, computedUnitInfo, price),
    });
  }
  for (const pt of sortedStoreWeeks) {
    storeHistory.push(pt);
  }
  ensureCurrentPointLast(storeHistory);

  const storePool = storeHistory
    .map((h) => h.price)
    .filter((p) => Number.isFinite(p) && p > 0)
    .sort((a, b) => a - b);
  const storeStats: StoreHistoryStats = {
    minPrice: storePool.length ? storePool[0] : price,
    medianPrice: storePool.length ? storePool[Math.floor(storePool.length / 2)] : price,
    maxPrice: storePool.length ? storePool[storePool.length - 1] : price,
    regularPrice: storeRegularPrice,
    realSnapshotCount: storePromoEntries.length + storeShelfEntries.length,
  };

  // Option C: Verdict historique unitaire + comparaison prix régulier rayon (Option D)
  const historyVerdict = buildProductHistoryVerdict({
    currentPrice: price,
    currentUnitInfo: computedUnitInfo,
    currentWeekKey: getIsoWeekKey(targetDetail?.validFrom ?? null),
    snapshots: matchedRealRows,
  });

  // 7. Compute Quebec-wide Min / Median / Max strictly from comparable same-scale prices
  const sameScaleCompPrices = comparables
    .filter((c) => !c.formatDiffers && c.price !== null && c.price > 0)
    .map((c) => c.price as number);

  const statPool = [
    ...history.map((h) => h.price),
    ...sameScaleCompPrices,
    ...(price !== null ? [price] : []),
  ]
    .filter((p) => Number.isFinite(p) && p > 0)
    .sort((a, b) => a - b);

  const minPrice = statPool.length ? statPool[0] : price;
  const maxPrice = statPool.length ? statPool[statPool.length - 1] : price;
  const medianPrice = statPool.length ? statPool[Math.floor(statPool.length / 2)] : price;

  const percentVsMedian =
    price !== null && medianPrice && medianPrice > 0
      ? Math.round(((price - medianPrice) / medianPrice) * 100)
      : null;

  const percentVsRegular =
    price !== null && regularPrice && regularPrice > 0
      ? Math.round(((price - regularPrice) / regularPrice) * 100)
      : null;

  // 8. Note d'aubaine — audit déc. 2026 (§6.1) : UNE seule note par offre, celle de la carte.
  // Le client envoie la note qu'il affiche (`score10`) ; sinon on la calcule avec la même fonction.
  // La comparaison avec les autres magasins ne change plus la note : elle est dite en mots.
  // Find best truly comparable alternative (by $/100g or $/100ml when formats differ!)
  const hasAnyFormatDiff = comparables.some((c) => c.formatDiffers);
  const listedRef = { merchant, price: isRebateOnly ? null : price, unitInfo: computedUnitInfo };
  const cheapestComparable = isRebateOnly ? null : (cheaperListedOffer(listedRef, comparables)?.offer ?? null);
  const isCheapestListed = !isRebateOnly && isCheapestAmongListed(listedRef, comparables);

  const { dealScore10, verdict, verdictSummary } = resolveOfferVerdict({
    score10: params.score10,
    computeScore10: () =>
      offerScore10({
        name,
        price: price ?? 0,
        originalPrice: regularPrice ?? null,
        discountPercent:
          price !== null && regularPrice && regularPrice > price
            ? Math.round(((regularPrice - price) / regularPrice) * 100)
            : null,
        unitInfo: computedUnitInfo,
        description: effectiveDescription,
        saleStory: effectiveSaleStory,
        postPriceText: postPriceText ?? null,
        loyaltyInfo: null,
        shrinkflation: null,
        aisle: classifyAisle(name, effectiveDescription),
      }),
    isRebateOnly,
    price,
    regularPrice: regularPrice ?? null,
    percentVsRegular,
    statcanLatestPrice: statcanBenchmark?.latestPrice ?? null,
    cheapestComparable,
    hasAnyFormatDiff,
    unitBadge: computedUnitInfo?.displayBadge ?? null,
    isCheapestListed,
  });

  const dealScore = Math.round(dealScore10 * 10);
  const shrinkflation = detectShrinkflation(
    `${name} ${effectiveDescription ?? ""}`,
    computedUnitInfo
  );

  return {
    queryKey: normalizedKey,
    productName: name,
    detectedBrand: effectiveBrand?.label ?? null,
    productFamilyLabel: targetIdentity.familyLabel,
    isRebateOnly,
    currentPrice: price,
    regularPrice,
    merchant,
    unitInfo: computedUnitInfo,
    dealScore,
    dealScore10,
    verdict,
    verdictSummary,
    percentVsMedian,
    percentVsRegular,
    minPrice,
    medianPrice,
    maxPrice,
    estimatedPromoCycleWeeks: estimatePromoCycleWeeks(
      matchedPromoEntries.map((e) => ({
        week: e.row.observed_week ?? null,
        price: snapshotSortScore(
          {
            price: e.row.price,
            per100g: e.metrics.per100g,
            perLb: e.metrics.perLb,
            per100ml: e.metrics.per100ml,
          },
          preferredDim
        ),
      }))
    ),
    dataSourceMode,
    realSnapshotCount: matchedRealRows.length,
    shelfRegularSnapshotCount: matchedShelfEntries.length,
    rejectedOutlierCount,
    history,
    storeHistory,
    storeStats,
    historyVerdict,
    statcanBenchmark,
    comparables,
    // §6.3 : l'offre citée par « moins cher chez » (l'écran vérifie qu'elle est bien affichée)
    verdictOffer: cheapestComparable ? { id: cheapestComparable.id, flyerId: cheapestComparable.flyerId } : null,
    shrinkflation,
  };
}

/**
 * V3.5 (P1-15) — Cycle promo HONNÊTE : `null` (« en cours d'observation ») tant qu'il n'y a pas
 * au moins 4 semaines distinctes de vrais relevés ; sinon, écart moyen (en semaines) entre deux
 * semaines « en promo » (prix ≤ médiane × 0,92), borné à 2–12 semaines.
 */
export function estimatePromoCycleWeeks(rows: Array<{ week: string | null; price: number }>): number | null {
  const byWeek = new Map<string, number>();
  for (const r of rows) {
    if (!r.week || !Number.isFinite(r.price) || r.price <= 0) continue;
    const prev = byWeek.get(r.week);
    byWeek.set(r.week, prev === undefined ? r.price : Math.min(prev, r.price));
  }
  if (byWeek.size < 4) return null;
  const weeks = Array.from(byWeek.entries()).sort((a, b) => a[0].localeCompare(b[0]));
  const prices = weeks.map(([, p]) => p).sort((a, b) => a - b);
  const median = prices[Math.floor(prices.length / 2)];
  const promoIdx = weeks
    .map(([, p], idx) => (p <= median * 0.92 ? idx : -1))
    .filter((i) => i >= 0);
  if (promoIdx.length < 2) return null;
  // V3.6 (QA 2) : écart en VRAIES semaines (« 2026-W40 » → ordinal), pas en rangs : deux relevés
  // à 6 semaines d'intervalle sans relevé entre eux ne font pas un cycle de « 1 semaine ».
  const weekOrdinal = (key: string, fallback: number): number => {
    const m = /^(\d{4})-W(\d{1,2})$/.exec(key);
    return m ? Number(m[1]) * 53 + Number(m[2]) : fallback;
  };
  const gaps: number[] = [];
  for (let i = 1; i < promoIdx.length; i++) {
    gaps.push(
      weekOrdinal(weeks[promoIdx[i]][0], promoIdx[i]) - weekOrdinal(weeks[promoIdx[i - 1]][0], promoIdx[i - 1])
    );
  }
  const avg = gaps.reduce((a, b) => a + b, 0) / gaps.length;
  return Math.max(2, Math.min(12, Math.round(avg)));
}

