"use client";

/**
 * Données et calculs de la fiche produit (détail, comparaison des magasins, note, historique),
 * communs à la fiche classique (`ProductModal`) et à la fiche Vitrine (`VitrineProduct`).
 */
import { useEffect, useMemo, useState } from "react";
import { getClientCache, setClientCache } from "@/lib/client-cache";
import { summaryForShownOffers } from "@/lib/listed-offers";
import { isWeightUnitInfo, weightMetricValue } from "@/lib/pricing";
import { analyticsCacheKey, analyticsRequestParams } from "@/lib/analytics-request";
import { DEAL_TIER_VERDICT, dealTierFromScore10 } from "@/lib/deal-score";
import { offerScore10, offerScoreText } from "@/lib/offer-score";
import {
  formatHistoryVerdictBadge,
  formatHistoryVerdictDetail,
  projectHistoryForDisplay,
} from "@/lib/price-history";
import { resolveStoreProductUrl } from "@/lib/search-taxonomy";
import type {
  AnalyticsViewStyle,
  ComparableOffer,
  FlyerItem,
  FlyerTrapWarning,
  ProductAnalyticsResponse,
  TimeRangeKey,
  WeightDisplayUnit,
} from "@/lib/types";
import { type OfferPeek } from "@/lib/offer-navigation";

export interface ProductSheetProps {
  item: FlyerItem | null;
  postalCode: string;
  priceMatchStore: string;
  analyticsViewStyle: AnalyticsViewStyle;
  onChangeAnalyticsViewStyle: (style: AnalyticsViewStyle) => void;
  weightUnit?: WeightDisplayUnit;
  onChangeWeightUnit?: (unit: WeightDisplayUnit) => void;
  isInList: (flyerItemId: number) => boolean;
  isWatched: (query: string) => boolean;
  onClose: () => void;
  onAddToList: (item: FlyerItem, options?: { isPriceMatch?: boolean }) => void;
  onAddComparableToList: (offer: ComparableOffer, options?: { isPriceMatch?: boolean }) => void;
  /** `keep` : le produit reste suivi, seule sa cible change. */
  onToggleWatch: (item: FlyerItem, targetPrice: number | null, options?: { keep?: boolean }) => void;
  onOpenPriceMatch: (item: {
    name: string;
    merchant: string;
    price: number | null;
    priceDisplay: string;
    cutoutImageUrl: string | null;
    validFrom: string | null;
    validTo: string | null;
    saleStory: string | null;
    unitBadge: string | null;
  }) => void;
  /** V4.3 : Aperçu d'offre (photo, format, carrousel) sur une offre de la comparaison */
  onPeekOffers?: (offers: OfferPeek[], index: number, reference: OfferPeek | null) => void;
  /** V4.3 : ouvre le circulaire exactement à l'endroit où l'offre est affichée */
  onOpenInFlyer?: (offer: OfferPeek) => void;
}

export type StoreSortMode = "auto" | "cheapest" | "expensive" | "unit";
export type ChartScopeMode = "market" | "store";

export const RANGES: Array<{ key: TimeRangeKey; label: string }> = [
  { key: "30d", label: "30 jours" },
  { key: "90d", label: "3 mois" },
  { key: "180d", label: "6 mois" },
  { key: "365d", label: "1 an" },
];

interface EnrichedDetailPayload {
  id: number;
  description: string | null;
  disclaimerText: string | null;
  brand: string | null;
  dollarsOff: number | null;
  percentOff: number | null;
  originalPrice: number | null;
  unitInfo: FlyerItem["unitInfo"];
  dietaryTags?: FlyerItem["dietaryTags"];
  loyaltyInfo?: FlyerItem["loyaltyInfo"];
  shrinkflation?: FlyerItem["shrinkflation"];
  trapWarnings?: FlyerTrapWarning[];
  storeUrl?: string | null;
  storeUrlLabel?: string | null;
  isDirectStoreLink?: boolean;
  inStoreOnly?: boolean;
}

/** Prix comparable d'une offre : au 100 g, au 100 ml ou à l'unité. */
export function getOfferUnitMetric(offer: Pick<ComparableOffer, "unitInfo">): number | null {
  const u = offer.unitInfo;
  if (!u || u.needsCheck) return null;
  const weightVal = weightMetricValue(u, "100g");
  if (weightVal !== null) return weightVal;
  if (u.per100ml !== null) return u.per100ml;
  if (u.perUnit !== null) return u.perUnit;
  return null;
}

export function useProductSheet({
  item,
  postalCode,
  weightUnit,
  isInList,
  isWatched,
}: Pick<ProductSheetProps, "item" | "postalCode" | "isInList" | "isWatched"> & { weightUnit: WeightDisplayUnit }) {
  const [range, setRange] = useState<TimeRangeKey>("90d");
  const [storeSort, setStoreSort] = useState<StoreSortMode>("auto");
  const [sameBrandOnly, setSameBrandOnly] = useState(false);
  const [chartScope, setChartScope] = useState<ChartScopeMode>("market");
  const [analyticsCacheTick, setAnalyticsCacheTick] = useState(0);
  const [lastShownAnalytics, setLastShownAnalytics] =
    useState<ProductAnalyticsResponse | null>(null);
  const [detailTick, setDetailTick] = useState(0);
  const [failedKey, setFailedKey] = useState<string | null>(null);
  const [targetPriceInput, setTargetPriceInput] = useState<string>(
    item?.price ? (item.price * 0.9).toFixed(2) : ""
  );
  const [showWatchForm, setShowWatchForm] = useState(false);

  const requestKey = item ? analyticsCacheKey(item.id, postalCode, range) : "";
  const detailKey = item ? `item_detail:v3:${item.id}:${postalCode}` : "";

  // Read synchronously from memory cache (0 ms switching between time ranges!)
  void analyticsCacheTick;
  void detailTick;
  const cachedAnalytics = requestKey
    ? getClientCache<ProductAnalyticsResponse>(requestKey)
    : undefined;
  const analytics = cachedAnalytics ?? lastShownAnalytics;
  const loading = Boolean(item && !cachedAnalytics);
  /** Le calcul n'a pas abouti (service en panne, hors ligne) : l'écran le dit au lieu de tourner sans fin. */
  const failed = loading && !analytics && failedKey === requestKey;
  const enriched = detailKey
    ? (getClientCache<EnrichedDetailPayload>(detailKey) ?? null)
    : null;

  useEffect(() => {
    if (!item || !item.id || !detailKey) return;
    if (getClientCache<EnrichedDetailPayload>(detailKey)) return;
    let cancelled = false;
    fetch(`/api/item/${item.id}?postalCode=${encodeURIComponent(postalCode)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((res: { item?: EnrichedDetailPayload } | null) => {
        if (!cancelled && res?.item) {
          setClientCache(detailKey, res.item);
          setDetailTick((t) => t + 1);
        }
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, [item, postalCode, detailKey]);

  useEffect(() => {
    if (!item || !requestKey) return;
    if (getClientCache<ProductAnalyticsResponse>(requestKey)) return;
    let cancelled = false;

    // Même demande et même clé de cache que l'inspecteur et les favoris (audit déc. 2026, §6.1).
    const params = analyticsRequestParams(item, postalCode, range);

    fetch(`/api/analytics?${params.toString()}`)
      // Une réponse d'erreur n'est plus mise en cache comme si c'étaient des statistiques.
      .then((r) => (r.ok ? r.json() : null))
      .then((data: ProductAnalyticsResponse | null) => {
        if (!cancelled && data) {
          setClientCache(requestKey, data);
          setLastShownAnalytics(data);
          setAnalyticsCacheTick((t) => t + 1);

          // Silently prefetch the other 3 time ranges into memory cache for 0 ms switching
          const otherRanges = RANGES.map((r) => r.key).filter((k) => k !== range);
          for (const rk of otherRanges) {
            const otherKey = analyticsCacheKey(item.id, postalCode, rk);
            if (getClientCache<ProductAnalyticsResponse>(otherKey)) continue;
            const p2 = new URLSearchParams(params);
            p2.set("range", rk);
            fetch(`/api/analytics?${p2.toString()}`)
              .then((res2) => (res2.ok ? res2.json() : null))
              .then((d2: ProductAnalyticsResponse | null) => {
                if (d2) setClientCache(otherKey, d2);
              })
              .catch(() => {});
          }
        } else if (!cancelled) {
          setFailedKey(requestKey);
        }
      })
      .catch(() => {
        if (!cancelled) setFailedKey(requestKey);
      });

    return () => {
      cancelled = true;
    };
  }, [item, postalCode, range, requestKey]);

  const detectedBrand = analytics?.detectedBrand ?? enriched?.brand ?? item?.brand ?? null;

  // All enriched comparables before brand filter (used to show count and collapse per merchant cleanly)
  const rawEnrichedOffers = useMemo(() => {
    if (!item) return [];
    const raw = analytics?.comparables ?? [];
    return raw.map((offer) => {
      const isCurrent =
        offer.id === item.id ||
        (offer.id === 0 && offer.merchant.toLowerCase() === item.merchant.toLowerCase());
      if (!isCurrent) return offer;
      return {
        ...offer,
        id: item.id,
        flyerId: item.flyerId,
        merchantLogo: offer.merchantLogo ?? item.merchantLogo ?? null,
        cutoutImageUrl: offer.cutoutImageUrl ?? item.cutoutImageUrl,
        validFrom: offer.validFrom ?? item.validFrom,
        validTo: offer.validTo ?? item.validTo,
        saleStory: offer.saleStory ?? item.saleStory,
        unitInfo: offer.unitInfo ?? enriched?.unitInfo ?? item.unitInfo,
        brand: offer.brand ?? detectedBrand,
        isSameBrand: true,
      };
    });
  }, [analytics, item, enriched, detectedBrand]);

  const sameBrandOfferCount = useMemo(() => {
    const keys = new Set<string>();
    for (const o of rawEnrichedOffers) {
      if (o.isSameBrand) keys.add(o.merchant.toLowerCase());
    }
    return keys.size;
  }, [rawEnrichedOffers]);

  const hasUnitPrices = useMemo(
    () =>
      rawEnrichedOffers.some(
        (o) =>
          isWeightUnitInfo(o.unitInfo) ||
          o.unitInfo?.per100ml != null ||
          o.unitInfo?.perUnit != null
      ),
    [rawEnrichedOffers]
  );

  const hasFormatDifferences = useMemo(
    () => rawEnrichedOffers.some((o) => Boolean(o.formatDiffers)),
    [rawEnrichedOffers]
  );

  // When pack formats differ (e.g. Tropicana 325 ml vs 1,36 L) and $/100ml is known, default to unit-price sort!
  const effectiveStoreSort: Exclude<StoreSortMode, "auto"> =
    storeSort === "auto"
      ? hasFormatDifferences && hasUnitPrices
        ? "unit"
        : "cheapest"
      : storeSort;

  const storeOffers = useMemo(() => {
    if (!item) return [];
    const filtered = sameBrandOnly
      ? rawEnrichedOffers.filter(
          (o) => o.isSameBrand || o.id === item.id
        )
      : rawEnrichedOffers;

    // Collapse to 1 best offer per banner (so a store with both house-brand & same-brand doesn't appear twice!)
    const byBanner = new Map<string, ComparableOffer>();
    for (const offer of filtered) {
      const key = offer.merchant.toLowerCase();
      const existing = byBanner.get(key);
      if (!existing) {
        byBanner.set(key, offer);
        continue;
      }
      const oUnit = getOfferUnitMetric(offer);
      const eUnit = getOfferUnitMetric(existing);
      const isBetter =
        effectiveStoreSort === "unit" && oUnit !== null && eUnit !== null
          ? oUnit < eUnit - 0.005 ||
            (Math.abs(oUnit - eUnit) <= 0.005 && (offer.isSameBrand && !existing.isSameBrand))
          : (offer.price ?? 999) < (existing.price ?? 999) - 0.005 ||
            (Math.abs((offer.price ?? 999) - (existing.price ?? 999)) <= 0.005 &&
              Boolean(offer.isSameBrand) &&
              !existing.isSameBrand);
      if (isBetter) {
        byBanner.set(key, offer);
      }
    }

    const copy = Array.from(byBanner.values());
    if (effectiveStoreSort === "expensive") {
      copy.sort((a, b) => (b.price ?? 0) - (a.price ?? 0));
    } else if (effectiveStoreSort === "unit") {
      copy.sort((a, b) => {
        const ua = getOfferUnitMetric(a) ?? 9999;
        const ub = getOfferUnitMetric(b) ?? 9999;
        if (ua !== ub) return ua - ub;
        return (a.price ?? 999) - (b.price ?? 999);
      });
    } else {
      copy.sort((a, b) => (a.price ?? 999) - (b.price ?? 999));
    }
    return copy;
  }, [rawEnrichedOffers, item, sameBrandOnly, effectiveStoreSort]);

  const cheapestOffer = useMemo(() => {
    const priced = storeOffers.filter((o) => !o.isRebateOnly && o.price !== null && o.price > 0);
    if (!priced.length) return null;

    // If formats differ (e.g. 325 ml vs 1,36 L), crown the best unit-price value ($/100g or $/100ml)!
    if (hasFormatDifferences && hasUnitPrices) {
      const withUnit = priced.filter((o) => getOfferUnitMetric(o) !== null);
      if (withUnit.length >= 2) {
        return withUnit.reduce((best, cur) =>
          (getOfferUnitMetric(cur) ?? 9999) < (getOfferUnitMetric(best) ?? 9999) ? cur : best
        );
      }
    }

    return priced.reduce((best, cur) => ((cur.price ?? 999) < (best.price ?? 999) ? cur : best));
  }, [storeOffers, hasFormatDifferences, hasUnitPrices]);

  const highestOfferMetric = useMemo(() => {
    if (effectiveStoreSort === "unit") {
      const vals = storeOffers
        .map((o) => getOfferUnitMetric(o))
        .filter((v): v is number => v !== null && v > 0);
      return vals.length ? Math.max(...vals) : null;
    }
    const prices = storeOffers
      .map((o) => o.price)
      .filter((p): p is number => p !== null && p > 0);
    return prices.length ? Math.max(...prices) : null;
  }, [storeOffers, effectiveStoreSort]);

  if (!item) return null;

  // Audit déc. 2026 (§6.1) : UNE note par offre, celle de sa carte. La fiche l'affiche telle quelle.
  const score10 = offerScore10(item);
  // Audit 11 déc. 2026 (M4) : « — » quand rien ne permet de noter l'offre (plus de 5,4 par défaut).
  const scoreText = offerScoreText(item);
  const scoreTier = dealTierFromScore10(score10);
  const verdictLabel = DEAL_TIER_VERDICT[scoreTier];

  const isRebateOnly = Boolean(item.isRebateOnly || analytics?.isRebateOnly);
  const added = isInList(item.id);
  const watched = isWatched(item.name);
  // V3.6.1 (retest) : un article affiché « $/lb » dans la liste garde SON unité (le détail Flipp
  // omet le « /lb » et pouvait donner 0,35 $/100 g pour 3,49 $/lb).
  const effectiveItemUnit =
    item.unitInfo?.rawUnit === "lb" && item.unitInfo.quantity === 1
      ? item.unitInfo
      : (enriched?.unitInfo ?? analytics?.unitInfo ?? item.unitInfo);
  // V3.5 (P1-15) : un article vendu à la livre affiche toujours « /lb » dans ses statistiques
  const priceUnitSuffix =
    effectiveItemUnit?.rawUnit === "lb" && effectiveItemUnit.quantity === 1 ? "/lb" : "";
  const unitSortLabel =
    effectiveItemUnit?.per100ml !== null && effectiveItemUnit?.per100ml !== undefined
      ? "$/100ml"
      : effectiveItemUnit?.perUnit !== null &&
          effectiveItemUnit?.perUnit !== undefined &&
          !isWeightUnitInfo(effectiveItemUnit)
        ? "$/u."
        : weightUnit === "lb"
          ? "$/lb"
          : "$/100g";

  const itemUnitVal = getOfferUnitMetric({ unitInfo: effectiveItemUnit });
  const bestOfferUnitVal = cheapestOffer ? getOfferUnitMetric(cheapestOffer) : null;

  const hasCheaperElsewhere = Boolean(
    !isRebateOnly &&
      cheapestOffer &&
      cheapestOffer.price !== null &&
      item.price !== null &&
      cheapestOffer.merchant.toLowerCase() !== item.merchant.toLowerCase() &&
      (hasFormatDifferences && itemUnitVal !== null && bestOfferUnitVal !== null
        ? bestOfferUnitVal < itemUnitVal * 0.94
        : cheapestOffer.price < item.price - 0.04)
  );

  // Audit déc. 2026 (§6.3) : le résumé ne cite qu'une offre affichée dans la liste ci-dessous.
  const shownVerdictSummary = analytics
    ? summaryForShownOffers(
        analytics.verdictSummary,
        analytics.verdictOffer,
        { merchant: item.merchant, price: isRebateOnly ? null : item.price, unitInfo: effectiveItemUnit },
        storeOffers,
        weightUnit
      )
    : "";

  const isBestInQuebec = Boolean(
    !isRebateOnly &&
      cheapestOffer &&
      storeOffers.length >= 2 &&
      item.price !== null &&
      cheapestOffer.price !== null &&
      (hasFormatDifferences && itemUnitVal !== null && bestOfferUnitVal !== null
        ? itemUnitVal <= bestOfferUnitVal * 1.02
        : item.price <= cheapestOffer.price + 0.04)
  );

  const effectiveRegularPrice = isRebateOnly
    ? null
    : (analytics?.regularPrice ?? enriched?.originalPrice ?? item.originalPrice ?? null);
  const discountPctAbs = isRebateOnly
    ? null
    : (enriched?.percentOff ??
      item.discountPercent ??
      (analytics?.percentVsRegular !== null &&
      analytics?.percentVsRegular !== undefined &&
      analytics.percentVsRegular < 0
        ? Math.abs(analytics.percentVsRegular)
        : null));

  // Scope-aware chart & statistics (Market QC vs This Store only), unit-projected when formats differ!
  const activeHistory =
    chartScope === "store" && analytics?.storeHistory?.length
      ? analytics.storeHistory
      : (analytics?.history ?? []);
  const rawMinPrice =
    chartScope === "store" && analytics?.storeStats
      ? analytics.storeStats.minPrice
      : (analytics?.minPrice ?? null);
  const rawMedianPrice =
    chartScope === "store" && analytics?.storeStats
      ? analytics.storeStats.medianPrice
      : (analytics?.medianPrice ?? null);
  const rawMaxPrice =
    chartScope === "store" && analytics?.storeStats
      ? analytics.storeStats.maxPrice
      : (analytics?.maxPrice ?? null);
  const rawRegularPrice =
    chartScope === "store" && analytics?.storeStats
      ? analytics.storeStats.regularPrice
      : effectiveRegularPrice;

  const projectedHistory = projectHistoryForDisplay(activeHistory, {
    weightUnit,
    targetUnitInfo: effectiveItemUnit,
    currentPrice: analytics?.currentPrice ?? item.price,
    regularPrice: rawRegularPrice,
  });

  const isUnitHistoryMode = projectedHistory.mode === "unit";
  const chartUnitSuffix = isUnitHistoryMode ? projectedHistory.unitSuffix : priceUnitSuffix;
  const activeMinPrice = isUnitHistoryMode ? projectedHistory.minValue : rawMinPrice;
  const activeMedianPrice = isUnitHistoryMode ? projectedHistory.medianValue : rawMedianPrice;
  const activeMaxPrice = isUnitHistoryMode ? projectedHistory.maxValue : rawMaxPrice;
  const activeCurrentMetric = isUnitHistoryMode
    ? (projectedHistory.currentValue ?? analytics?.currentPrice ?? null)
    : (analytics?.currentPrice ?? null);
  const activeRegularPrice = isUnitHistoryMode
    ? projectedHistory.regularValue
    : rawRegularPrice;

  const modalHistoryVerdict = analytics?.historyVerdict ?? item.historyVerdict ?? null;
  const modalHistoryBadge = formatHistoryVerdictBadge(modalHistoryVerdict, weightUnit);
  const modalHistoryDetail = formatHistoryVerdictDetail(modalHistoryVerdict, weightUnit);

  // Price gauge calculation for "Essentiel" (Glouton-style) view
  const gaugeRange = (() => {
    if (!analytics || activeCurrentMetric === null || isRebateOnly) return null;
    const low = Math.min(activeMinPrice ?? activeCurrentMetric, activeCurrentMetric);
    const highCandidates = [
      activeMaxPrice ?? activeCurrentMetric,
      activeRegularPrice ?? 0,
      activeCurrentMetric,
    ].filter((v) => v > 0);
    const minSpan = isUnitHistoryMode ? 0.1 : 0.5;
    const high = Math.max(...highCandidates, low + minSpan);
    const pct = (val: number) =>
      Math.max(2, Math.min(98, ((val - low) / (high - low || 1)) * 100));
    return {
      low,
      high,
      currentPct: pct(activeCurrentMetric),
      medianPct: activeMedianPrice !== null ? pct(activeMedianPrice) : null,
    };
  })();

  const storeLink = enriched?.storeUrl
    ? {
        url: enriched.storeUrl,
        isDirect: Boolean(enriched.isDirectStoreLink),
        label: enriched.storeUrlLabel || `Ouvrir sur ${item.merchant}`,
      }
    : resolveStoreProductUrl(item.merchant, item.name);

  return {
    range,
    setRange,
    storeSort,
    setStoreSort,
    sameBrandOnly,
    setSameBrandOnly,
    chartScope,
    setChartScope,
    targetPriceInput,
    setTargetPriceInput,
    showWatchForm,
    setShowWatchForm,
    analytics,
    loading,
    failed,
    enriched,
    detectedBrand,
    rawEnrichedOffers,
    sameBrandOfferCount,
    hasUnitPrices,
    hasFormatDifferences,
    effectiveStoreSort,
    storeOffers,
    cheapestOffer,
    highestOfferMetric,
    score10,
    scoreText,
    scoreTier,
    verdictLabel,
    isRebateOnly,
    added,
    watched,
    effectiveItemUnit,
    priceUnitSuffix,
    unitSortLabel,
    itemUnitVal,
    bestOfferUnitVal,
    hasCheaperElsewhere,
    shownVerdictSummary,
    isBestInQuebec,
    effectiveRegularPrice,
    discountPctAbs,
    activeMinPrice,
    activeMedianPrice,
    activeMaxPrice,
    activeCurrentMetric,
    activeRegularPrice,
    projectedHistory,
    isUnitHistoryMode,
    chartUnitSuffix,
    modalHistoryVerdict,
    modalHistoryBadge,
    modalHistoryDetail,
    gaugeRange,
    storeLink,
  };
}

export type ProductSheetData = NonNullable<ReturnType<typeof useProductSheet>>;
