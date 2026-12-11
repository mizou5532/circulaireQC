"use client";

import { isPriceMatchEligible, isUnpricedItem, priceMatchUnavailableReason } from "@/lib/item-actions";
import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import {
  ArrowDownRight,
  ArrowUpDown,
  Award,
  BarChart3,
  Bell,
  Calendar,
  Check,
  CheckCircle2,
  ExternalLink,
  Filter,
  Gauge,
  Info,
  LineChart,
  Loader2,
  MapPin,
  Plus,
  Scale,
  ShieldCheck,
  Store,
  TrendingDown,
  X,
} from "lucide-react";
import { getClientCache, setClientCache } from "@/lib/client-cache";
import { formatInstantRebateLabel } from "@/lib/offer-pricing";
import { summaryForShownOffers } from "@/lib/listed-offers";
import {
  detectFlyerTraps,
  formatCAD,
  formatSecondaryUnitBadge,
  formatUnitBadge,
  isWeightUnitInfo,
  weightMetricValue,
} from "@/lib/pricing";
import { analyticsCacheKey, analyticsRequestParams } from "@/lib/analytics-request";
import { DEAL_TIER_VERDICT, dealTierFromScore10 } from "@/lib/deal-score";
import { offerScore10, offerScoreText } from "@/lib/offer-score";
import {
  formatHistoryVerdictBadge,
  formatHistoryVerdictDetail,
  projectHistoryForDisplay,
} from "@/lib/price-history";
import {
  getAisleEmoji,
  getFoodEmoji,
  resolveStoreProductUrl,
} from "@/lib/search-taxonomy";
import { getProductSeasonality } from "@/lib/seasonality-qc";
import { getStorageAdvice } from "@/lib/storage-guide";
import type {
  AnalyticsViewStyle,
  ComparableOffer,
  FlyerItem,
  FlyerTrapWarning,
  ProductAnalyticsResponse,
  TimeRangeKey,
  WeightDisplayUnit,
} from "@/lib/types";
import { PriceChart } from "./PriceChart";
import { isOfferQuickLookOpen } from "./OfferQuickLook";
import { WeightUnitToggle } from "./WeightUnitToggle";
import {
  isNavigableOffer,
  offerPeekFromComparable,
  offerPeekFromFlyerItem,
  type OfferPeek,
} from "@/lib/offer-navigation";

interface ProductModalProps {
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
  onToggleWatch: (item: FlyerItem, targetPrice: number | null) => void;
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

type StoreSortMode = "auto" | "cheapest" | "expensive" | "unit";
type ChartScopeMode = "market" | "store";

const RANGES: Array<{ key: TimeRangeKey; label: string }> = [
  { key: "30d", label: "30 jours" },
  { key: "90d", label: "3 mois" },
  { key: "180d", label: "6 mois" },
  { key: "365d", label: "1 an" },
];

const STYLE_OPTIONS: Array<{
  id: AnalyticsViewStyle;
  label: string;
  icon: typeof Gauge;
}> = [
  { id: "essentiel", label: "Essentiel", icon: Gauge },
  { id: "courbe", label: "Courbe", icon: LineChart },
  { id: "expert", label: "Expert (escalier)", icon: BarChart3 },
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

function formatDateFr(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleDateString("fr-CA", { day: "numeric", month: "short" });
}

function getOfferUnitMetric(offer: Pick<ComparableOffer, "unitInfo">): number | null {
  const u = offer.unitInfo;
  if (!u || u.needsCheck) return null;
  const weightVal = weightMetricValue(u, "100g");
  if (weightVal !== null) return weightVal;
  if (u.per100ml !== null) return u.per100ml;
  if (u.perUnit !== null) return u.perUnit;
  return null;
}

export function ProductModal({
  item,
  postalCode,
  priceMatchStore,
  analyticsViewStyle,
  onChangeAnalyticsViewStyle,
  weightUnit = "100g",
  onChangeWeightUnit,
  isInList,
  isWatched,
  onClose,
  onAddToList,
  onAddComparableToList,
  onToggleWatch,
  onOpenPriceMatch,
  onPeekOffers,
  onOpenInFlyer,
}: ProductModalProps) {
  const [range, setRange] = useState<TimeRangeKey>("90d");
  const [storeSort, setStoreSort] = useState<StoreSortMode>("auto");
  const [sameBrandOnly, setSameBrandOnly] = useState(false);
  const [chartScope, setChartScope] = useState<ChartScopeMode>("market");
  const [analyticsCacheTick, setAnalyticsCacheTick] = useState(0);
  const [lastShownAnalytics, setLastShownAnalytics] =
    useState<ProductAnalyticsResponse | null>(null);
  const [detailTick, setDetailTick] = useState(0);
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
        }
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, [item, postalCode, range, requestKey]);

  useEffect(() => {
    if (!item) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !isOfferQuickLookOpen()) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [item, onClose]);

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

  // Audit déc. 2026 (§6.1) : la note, le verdict et la couleur viennent du même chiffre que la carte.
  const verdictStyle =
    scoreTier === "exceptional"
      ? "bg-[#E6F2EE] text-[#114B3C] border-[#B6DDD0]"
      : scoreTier === "very_good"
        ? "bg-[#EFF7E8] text-[#2F6A1E] border-[#C9E2B6]"
        : scoreTier === "weak"
          ? "bg-[#FCECE7] text-[#B83B19] border-[#F2C3B5]"
          : "bg-[#FDF4E3] text-[#8F5D0B] border-[#ECD5A6]";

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

  if (typeof document === "undefined") return null;
  const portalTarget = document.fullscreenElement ?? document.body;

  return createPortal(
    <div
      className="fixed inset-0 z-[65] flex items-end sm:items-center justify-center bg-black/55 backdrop-blur-[2px] p-0 sm:p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={`Fiche produit : ${item.name}`}
    >
      <div
        className="relative flex max-h-[94vh] w-full max-w-4xl flex-col overflow-hidden rounded-t-2xl sm:rounded-2xl bg-[#F7F5F0] shadow-2xl border border-[#E5DFD3]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Product-First Top Bar */}
        <div className="flex items-center justify-between gap-3 border-b border-[#E5DFD3] bg-white px-5 py-3.5">
          <div className="flex items-center gap-2.5 min-w-0 flex-wrap">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-[#114B3C] px-2.5 py-1 text-[11px] font-extrabold text-white">
              <span>{getFoodEmoji(item.name, item.aisle)}</span>
              Fiche produit QC
            </span>
            <div className="flex items-center gap-1.5 text-xs text-[#535C57] min-w-0">
              <span>Vu chez</span>
              {item.merchantLogo && (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  loading="lazy"
                  decoding="async"
                  src={item.merchantLogo}
                  alt={item.merchant}
                  className="h-5 w-5 rounded object-contain border border-[#EFEAE0] bg-white p-0.5"
                />
              )}
              <strong className="text-[#181C1A] truncate">{item.merchant}</strong>
            </div>
            {storeOffers.length >= 2 && (
              <span className="hidden sm:inline-flex items-center gap-1 rounded-full bg-[#E6F2EE] px-2.5 py-0.5 text-[11px] font-bold text-[#114B3C]">
                <Store className="h-3 w-3" />
                {storeOffers.length} bannières comparées
              </span>
            )}
            {item.validFrom && item.validTo && (
              <span className="hidden md:inline-flex items-center gap-1 rounded-full bg-[#F7F5F0] px-2.5 py-0.5 text-xs text-[#535C57]">
                <Calendar className="h-3 w-3" />
                {formatDateFr(item.validFrom)} – {formatDateFr(item.validTo)}
              </span>
            )}
          </div>
          <button
            onClick={onClose}
            aria-label="Fermer la fiche produit"
            className="rounded-lg p-1.5 text-[#535C57] hover:bg-[#EFEAE0] hover:text-[#181C1A] cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Scrollable body */}
        <div className="overflow-y-auto p-4 sm:p-6 space-y-5">
          {/* Rebate-Only Warehouse Notice (e.g. Costco -$5.00 / pkg variable weight) */}
          {isRebateOnly && (
            <div className="flex items-start gap-3 rounded-2xl border border-[#ECD5A6] bg-[#FFF8EB] px-4 py-3 text-[#5E3B04]">
              <span className="text-xl shrink-0">🏷️</span>
              <div className="min-w-0 text-xs sm:text-sm leading-snug">
                <div className="font-extrabold text-[#8F5D0B]">
                  Rabais instantané par paquet à la caisse (article vendu au poids)
                </div>
                <p className="mt-0.5 opacity-90">
                  {formatInstantRebateLabel(item.instantRebateAmount) ?? "Rabais à la caisse"} sur
                  chaque paquet. Le prix total n&apos;est pas publié (il dépend du poids) : vois le
                  circulaire, ou compare les prix au /lb et au /100g des autres bannières ci-dessous.
                </p>
              </div>
            </div>
          )}

          {/* Cheaper Elsewhere Alert Banner (Product-First, unit-aware when formats differ) */}
          {hasCheaperElsewhere && cheapestOffer && item.price !== null && cheapestOffer.price !== null && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border-2 border-[#114B3C] bg-[#E6F2EE] px-4 py-3 text-[#0D3D30]">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#114B3C] text-white">
                  <ArrowDownRight className="h-5 w-5" />
                </div>
                <div className="min-w-0">
                  <div className="text-xs font-extrabold uppercase tracking-wide text-[#114B3C]">
                    {hasFormatDifferences && bestOfferUnitVal !== null && itemUnitVal !== null
                      ? "Meilleur prix unitaire ailleurs cette semaine !"
                      : "Moins cher ailleurs cette semaine !"}
                  </div>
                  <div className="text-sm font-bold text-[#181C1A]">
                    <span className="font-mono text-[#114B3C] font-extrabold">
                      {cheapestOffer.priceDisplay}
                    </span>{" "}
                    chez <strong>{cheapestOffer.merchant}</strong>{" "}
                    {(() => {
                      const cheapestBadge = formatUnitBadge(cheapestOffer.unitInfo, weightUnit);
                      const currentBadge = formatUnitBadge(effectiveItemUnit, weightUnit);
                      if (hasFormatDifferences && cheapestBadge && currentBadge) {
                        return (
                          <span className="text-xs font-semibold text-[#114B3C]">
                            ({cheapestBadge}
                            {cheapestOffer.formatLabel ? ` · ${cheapestOffer.formatLabel}` : ""} vs{" "}
                            {currentBadge} ici)
                          </span>
                        );
                      }
                      if (item.price > cheapestOffer.price) {
                        return (
                          <span className="text-xs font-semibold text-[#114B3C]">
                            (économise {formatCAD(item.price - cheapestOffer.price)} vs {item.merchant})
                          </span>
                        );
                      }
                      return null;
                    })()}
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {onPeekOffers && (
                  <button
                    type="button"
                    onClick={() => {
                      const peeks = storeOffers.map(offerPeekFromComparable);
                      const idx = storeOffers.findIndex(
                        (o) => o.id === cheapestOffer.id && o.flyerId === cheapestOffer.flyerId
                      );
                      onPeekOffers(
                        idx >= 0 ? peeks : [offerPeekFromComparable(cheapestOffer)],
                        Math.max(0, idx),
                        offerPeekFromFlyerItem(item)
                      );
                    }}
                    className="inline-flex items-center gap-1 rounded-xl bg-white border border-[#114B3C]/25 px-3 py-1.5 text-xs font-bold text-[#114B3C] hover:bg-[#F3FAF7] cursor-pointer"
                  >
                    <MapPin className="h-3.5 w-3.5" />
                    Voir l&apos;offre
                  </button>
                )}
                {isPriceMatchEligible(cheapestOffer, priceMatchStore) && (
                <button
                  type="button"
                  onClick={() =>
                    onOpenPriceMatch({
                      name: cheapestOffer.name,
                      merchant: cheapestOffer.merchant,
                      price: cheapestOffer.price,
                      priceDisplay: cheapestOffer.priceDisplay,
                      cutoutImageUrl: cheapestOffer.cutoutImageUrl,
                      validFrom: cheapestOffer.validFrom,
                      validTo: cheapestOffer.validTo,
                      saleStory: cheapestOffer.saleStory,
                      unitBadge: formatUnitBadge(cheapestOffer.unitInfo, weightUnit),
                    })
                  }
                  className="inline-flex items-center gap-1 rounded-xl bg-white border border-[#114B3C]/25 px-3 py-1.5 text-xs font-bold text-[#114B3C] hover:bg-[#F3FAF7] cursor-pointer"
                >
                  <ShieldCheck className="h-3.5 w-3.5" />
                  Preuve Imbattable
                </button>
                )}
                <button
                  type="button"
                  onClick={() =>
                    onAddComparableToList(cheapestOffer, {
                      isPriceMatch: isPriceMatchEligible(cheapestOffer, priceMatchStore),
                    })
                  }
                  className="inline-flex items-center gap-1 rounded-xl bg-[#114B3C] px-3 py-1.5 text-xs font-bold text-white hover:bg-[#0C392D] cursor-pointer"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Prendre ce prix
                </button>
              </div>
            </div>
          )}

          {/* Hero product summary */}
          <div className="qc-card p-4 sm:p-5 flex flex-col sm:flex-row gap-5">
            <div className="flex h-44 sm:h-48 sm:w-48 shrink-0 items-center justify-center rounded-xl bg-[#FAF8F4] border border-[#EFEAE0] p-3">
              {item.cutoutImageUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  loading="lazy"
                  decoding="async"
                  src={item.cutoutImageUrl}
                  alt={item.name}
                  className="max-h-full max-w-full object-contain"
                />
              ) : (
                <div className="text-center text-xs text-[#7F8782]">Aperçu indisponible</div>
              )}
            </div>

            <div className="flex-1 min-w-0 flex flex-col justify-between gap-3">
              <div>
                <div className="flex flex-wrap items-center gap-2 mb-1.5">
                  {isBestInQuebec && (
                    <span className="inline-flex items-center gap-1 rounded-md bg-[#114B3C] px-2 py-0.5 text-xs font-extrabold text-white">
                      <CheckCircle2 className="h-3 w-3" />
                      #1 Meilleur prix QC
                    </span>
                  )}
                  {isRebateOnly && (
                    <span className="inline-flex items-center gap-1 rounded-md bg-[#FDF4E3] border border-[#ECD5A6] px-2 py-0.5 text-xs font-extrabold text-[#8F5D0B]">
                      🏷️ Rabais à la caisse
                    </span>
                  )}
                  <span className="rounded-md bg-[#EFEAE0] px-2 py-0.5 text-xs font-medium text-[#535C57]">
                    {getAisleEmoji(item.aisle)} {item.aisle}
                  </span>
                  {Array.from(
                    new Set([...(item.dietaryTags ?? []), ...(enriched?.dietaryTags ?? [])])
                  ).includes("halal") && (
                    <span className="rounded-md bg-[#114B3C] px-2 py-0.5 text-xs font-extrabold text-white">
                      🌙 Halal
                    </span>
                  )}
                  {Array.from(
                    new Set([...(item.dietaryTags ?? []), ...(enriched?.dietaryTags ?? [])])
                  ).includes("quebec") && (
                    <span className="rounded-md bg-[#E6F2EE] px-2 py-0.5 text-xs font-bold text-[#114B3C]">
                      🍁 Aliments du Québec
                    </span>
                  )}
                  {discountPctAbs !== null && discountPctAbs >= 10 && (
                    <span className="rounded-md bg-[#FCECE7] px-2 py-0.5 text-xs font-bold text-[#D94E28]">
                      -{discountPctAbs} %
                      {enriched?.dollarsOff ? ` (-${formatCAD(enriched.dollarsOff)})` : ""}
                    </span>
                  )}
                  {(() => {
                    const heroUnitBadge = formatUnitBadge(effectiveItemUnit, weightUnit);
                    const heroSecBadge = formatSecondaryUnitBadge(effectiveItemUnit, weightUnit);
                    return heroUnitBadge ? (
                      <span className="inline-flex items-center gap-1 rounded-md bg-[#E6F2EE] px-2 py-0.5 text-xs font-mono font-semibold text-[#114B3C]">
                        <Scale className="h-3 w-3" />
                        {effectiveItemUnit?.isEstimated && !heroUnitBadge.includes("–") ? "~" : ""}
                        {heroUnitBadge}
                        {heroSecBadge && heroSecBadge !== heroUnitBadge
                          ? ` · ${heroSecBadge}`
                          : ""}
                      </span>
                    ) : null;
                  })()}
                </div>

                <h2 className="text-lg sm:text-xl font-extrabold text-[#181C1A] leading-snug">
                  {item.name}
                </h2>
                {(enriched?.description ||
                  item.description ||
                  item.saleStory ||
                  enriched?.disclaimerText) && (
                  <p className="mt-1 text-sm text-[#535C57]">
                    {[
                      enriched?.brand &&
                      !item.name.toLowerCase().includes(enriched.brand.toLowerCase())
                        ? enriched.brand
                        : null,
                      enriched?.description || item.description,
                      item.saleStory,
                      enriched?.disclaimerText,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </p>
                )}

                {(enriched?.loyaltyInfo ?? item.loyaltyInfo) && (
                  <div className="mt-2 inline-flex flex-wrap items-center gap-x-1.5 rounded-lg bg-[#F3FAF7] border border-[#B6DDD0] px-2.5 py-1 text-xs font-bold text-[#114B3C]">
                    {/* Audit 11 déc. 2026 (C1) : « Scène+ » ne se coupe plus en deux lignes. */}
                    <span className="whitespace-nowrap">{(enriched?.loyaltyInfo ?? item.loyaltyInfo)?.programLabel} :</span>{" "}
                    {(enriched?.loyaltyInfo ?? item.loyaltyInfo)?.points.toLocaleString("fr-CA")} pts
                    (-{formatCAD((enriched?.loyaltyInfo ?? item.loyaltyInfo)?.dollarValue)}) → Prix net{" "}
                    <span className="font-mono">
                      {formatCAD((enriched?.loyaltyInfo ?? item.loyaltyInfo)?.netPrice)}
                    </span>
                  </div>
                )}

                {(enriched?.shrinkflation ?? analytics?.shrinkflation ?? item.shrinkflation)
                  ?.detected && (
                  <div className="mt-2 rounded-xl bg-[#FDF4E3] border border-[#ECD5A6] px-3 py-2 text-xs text-[#7D4F07]">
                    <strong>⚠️ Alerte Réduflation :</strong>{" "}
                    {(enriched?.shrinkflation ?? analytics?.shrinkflation ?? item.shrinkflation)
                      ?.message}
                  </div>
                )}

                {(() => {
                  const baseTraps = item.trapWarnings ?? detectFlyerTraps(item);
                  const enrichedTraps = enriched?.trapWarnings ?? [];
                  const mergedMap = new Map<string, FlyerTrapWarning>();
                  for (const t of [...baseTraps, ...enrichedTraps]) {
                    mergedMap.set(t.type, t);
                  }
                  const traps = Array.from(mergedMap.values());
                  if (traps.length === 0) return null;
                  return (
                    <div className="mt-2.5 rounded-xl bg-[#FFF8EB] border border-[#ECD5A6] p-3 space-y-1.5">
                      <div className="text-[11px] font-extrabold uppercase tracking-wide text-[#8F5D0B]">
                        🚨 Conditions & pièges de circulaire détectés
                      </div>
                      <div className="space-y-1">
                        {traps.map((trap) => (
                          <div key={trap.type} className="text-xs text-[#5E3B04] leading-snug">
                            <span className="font-extrabold">
                              {trap.emoji} {trap.title} :
                            </span>{" "}
                            {trap.detail}
                          </div>
                        ))}
                      </div>
                    </div>
                  );
                })()}
              </div>

              <div className="flex flex-wrap items-end justify-between gap-3 pt-1">
                <div>
                  <div className="text-[11px] font-semibold text-[#535C57]">
                    {`Prix chez ${item.merchant}`}
                    {isRebateOnly && formatInstantRebateLabel(item.instantRebateAmount) && (
                      <span className="ml-1.5 font-extrabold text-[#8F5D0B]">
                        · {formatInstantRebateLabel(item.instantRebateAmount)}
                      </span>
                    )}
                  </div>
                  <div className="flex items-baseline gap-2.5">
                    <span
                      className={`text-3xl font-extrabold font-mono tabular-nums ${
                        isRebateOnly ? "text-[#8F5D0B]" : "text-[#D94E28]"
                      }`}
                    >
                      {item.priceDisplay}
                    </span>
                    {effectiveRegularPrice && item.price && effectiveRegularPrice > item.price && (
                      <span className="text-sm font-mono text-[#7F8782] line-through tabular-nums">
                        {formatCAD(effectiveRegularPrice)}
                      </span>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    onClick={() => onAddToList(item)}
                    className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2.5 text-sm font-bold transition cursor-pointer ${
                      added
                        ? "bg-[#E6F2EE] text-[#114B3C] border border-[#114B3C]/25"
                        : "bg-[#114B3C] text-white hover:bg-[#0C392D]"
                    }`}
                  >
                    {added ? <Check className="h-4 w-4" /> : <Plus className="h-4 w-4" />}
                    {added ? "Dans ma liste" : isUnpricedItem(item) ? "+ Rappel (prix à vérifier)" : "Ajouter à ma liste"}
                  </button>

                  {onOpenInFlyer && isNavigableOffer(item) && (
                    <button
                      type="button"
                      onClick={() => onOpenInFlyer(offerPeekFromFlyerItem(item))}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-[#114B3C]/30 bg-white px-3.5 py-2.5 text-sm font-bold text-[#114B3C] hover:bg-[#F3FAF7] cursor-pointer"
                      title={`Ouvrir le circulaire ${item.merchant} exactement à cet article`}
                      data-testid="modal-open-in-flyer"
                    >
                      <MapPin className="h-4 w-4" />
                      Voir dans le circulaire
                    </button>
                  )}

                  {/* V3.5 (P1-15) : jamais « Preuve Imbattable chez Maxi » pour un article déjà chez Maxi */}
                  {priceMatchUnavailableReason(item, priceMatchStore) ? (
                    <span
                      className="inline-flex items-center gap-1.5 rounded-xl border border-[#E5DFD3] bg-[#FAF8F4] px-3.5 py-2.5 text-xs font-semibold text-[#535C57]"
                      title={priceMatchUnavailableReason(item, priceMatchStore) ?? undefined}
                    >
                      <ShieldCheck className="h-4 w-4 text-[#7F8782]" />
                      {priceMatchUnavailableReason(item, priceMatchStore)}
                    </span>
                  ) : (
                  <button
                      onClick={() =>
                        onOpenPriceMatch({
                          name: item.name,
                          merchant: item.merchant,
                          price: item.price,
                          priceDisplay: item.priceDisplay,
                          cutoutImageUrl: item.cutoutImageUrl,
                          validFrom: item.validFrom,
                          validTo: item.validTo,
                          saleStory: item.saleStory,
                          unitBadge: formatUnitBadge(effectiveItemUnit, weightUnit),
                        })
                      }
                      className="inline-flex items-center gap-1.5 rounded-xl border border-[#E5DFD3] bg-white px-3.5 py-2.5 text-sm font-semibold text-[#181C1A] hover:bg-[#F7F5F0] cursor-pointer"
                      title={`Afficher la preuve plein écran pour Imbattable chez ${priceMatchStore}`}
                    >
                      <ShieldCheck className="h-4 w-4 text-[#114B3C]" />
                      Imbattable
                    </button>
                  )}

                  {storeLink && (
                    <a
                      href={storeLink.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 rounded-xl border border-[#114B3C]/25 bg-[#F3FAF7] px-3.5 py-2.5 text-sm font-semibold text-[#114B3C] hover:bg-[#114B3C] hover:text-white transition"
                      title={
                        storeLink.isDirect
                          ? `Ouvrir la fiche directe sur le site de ${item.merchant}`
                          : `Rechercher ce produit sur le site officiel de ${item.merchant}`
                      }
                    >
                      <ExternalLink className="h-4 w-4" />
                      {storeLink.isDirect ? "Ouvrir sur le site" : `Site ${item.merchant}`}
                    </a>
                  )}

                  <button
                    onClick={() => setShowWatchForm((v) => !v)}
                    className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2.5 text-sm font-semibold cursor-pointer ${
                      watched
                        ? "border-[#D94E28]/40 bg-[#FCECE7] text-[#D94E28]"
                        : "border-[#E5DFD3] bg-white text-[#535C57] hover:bg-[#F7F5F0]"
                    }`}
                    title="Suivre ce produit et définir une alerte de prix"
                  >
                    <Bell className="h-4 w-4" />
                    {watched ? "Suivi" : "Alerte"}
                  </button>
                </div>
              </div>

              {showWatchForm && (
                <div className="mt-2 flex flex-wrap items-center gap-2 rounded-xl bg-[#F7F5F0] border border-[#E5DFD3] p-3 text-sm">
                  <span className="font-medium text-[#181C1A]">M&apos;alerter sous :</span>
                  <div className="relative w-28">
                    <input
                      type="number"
                      step="0.10"
                      min="0"
                      value={targetPriceInput}
                      onChange={(e) => setTargetPriceInput(e.target.value)}
                      className="w-full rounded-lg border border-[#D5CEC0] bg-white px-2.5 py-1.5 pr-6 font-mono text-sm"
                      placeholder="4.99"
                    />
                    <span className="absolute right-2.5 top-1.5 text-[#7F8782]">$</span>
                  </div>
                  <button
                    onClick={() => {
                      const val = Number.parseFloat(targetPriceInput);
                      onToggleWatch(item, Number.isFinite(val) && val > 0 ? val : null);
                      setShowWatchForm(false);
                    }}
                    className="rounded-lg bg-[#D94E28] px-3 py-1.5 text-xs font-bold text-white hover:bg-[#BE411E] cursor-pointer"
                  >
                    Enregistrer l&apos;alerte
                  </button>
                </div>
              )}
            </div>
          </div>

          {/* PRODUCT-FIRST MULTI-STORE COMPARISON (Cross-Brand by default + Same-Brand checkbox + $/100g) */}
          <div className="qc-card p-4 sm:p-5 space-y-3.5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h3 className="text-base font-extrabold text-[#181C1A] flex items-center gap-2 flex-wrap">
                  <Store className="h-4 w-4 text-[#114B3C]" />
                  Prix dans tous les magasins cette semaine
                  {storeOffers.length > 0 && (
                    <span className="rounded-full bg-[#EFEAE0] px-2 py-0.5 text-xs font-bold text-[#535C57]">
                      {storeOffers.length}
                    </span>
                  )}
                  {analytics?.productFamilyLabel && (
                    <span className="rounded-full bg-[#E6F2EE] px-2.5 py-0.5 text-[11px] font-bold text-[#114B3C]">
                      {analytics.productFamilyLabel}
                    </span>
                  )}
                </h3>
                <p className="text-xs text-[#535C57] mt-0.5">
                  {sameBrandOnly
                    ? `Filtré uniquement sur la marque ${detectedBrand ?? "sélectionnée"} (${postalCode}).`
                    : `Compare les produits équivalents toutes marques confondues au Québec (${postalCode}).`}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {/* Same-brand only checkbox */}
                <label
                  className={`inline-flex items-center gap-2 rounded-xl border px-3 py-1.5 text-xs font-semibold transition cursor-pointer select-none ${
                    sameBrandOnly
                      ? "border-[#114B3C] bg-[#E6F2EE] text-[#114B3C]"
                      : "border-[#E5DFD3] bg-[#F7F5F0] text-[#535C57] hover:text-[#181C1A]"
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={sameBrandOnly}
                    onChange={(e) => setSameBrandOnly(e.target.checked)}
                    className="h-3.5 w-3.5 accent-[#114B3C] rounded cursor-pointer"
                  />
                  <span>
                    Même marque seulement
                    {detectedBrand ? ` (${detectedBrand})` : ""}
                    {sameBrandOfferCount > 0 ? ` · ${sameBrandOfferCount}` : ""}
                  </span>
                </label>

                {/* Sort pills */}
                <div className="inline-flex items-center gap-1 rounded-xl bg-[#F7F5F0] p-1 border border-[#E5DFD3]">
                  <ArrowUpDown className="h-3.5 w-3.5 text-[#7F8782] ml-1.5" />
                  {(
                    [
                      { id: "cheapest", label: "Moins cher" },
                      { id: "expensive", label: "Plus cher" },
                      ...(hasUnitPrices ? [{ id: "unit", label: unitSortLabel }] : []),
                    ] as Array<{ id: Exclude<StoreSortMode, "auto">; label: string }>
                  ).map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => setStoreSort(s.id)}
                      className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition cursor-pointer ${
                        effectiveStoreSort === s.id
                          ? "bg-white text-[#114B3C] shadow-xs"
                          : "text-[#535C57] hover:text-[#181C1A]"
                      }`}
                    >
                      {s.label}
                    </button>
                  ))}
                </div>
                {onChangeWeightUnit &&
                  (isWeightUnitInfo(effectiveItemUnit) ||
                    storeOffers.some((o) => isWeightUnitInfo(o.unitInfo))) && (
                    <WeightUnitToggle
                      value={weightUnit}
                      onChange={onChangeWeightUnit}
                      size="sm"
                    />
                  )}
              </div>
            </div>

            {hasFormatDifferences && hasUnitPrices && (
              <div className="flex items-center gap-2 rounded-xl bg-[#FFF8EB] border border-[#ECD5A6] px-3 py-2 text-xs text-[#6B4405]">
                <span>⚖️</span>
                <span>
                  <strong>Formats variés détectés :</strong> le classement privilégie le vrai prix en{" "}
                  <strong>{unitSortLabel}</strong> pour éviter les faux bons prix sur petits formats.
                </span>
              </div>
            )}

            {loading && !analytics ? (
              <div className="py-7 flex items-center justify-center gap-2 text-sm text-[#7F8782]">
                <Loader2 className="h-4 w-4 animate-spin text-[#114B3C]" />
                Comparaison des circulaires &amp; récolte des formats{" "}
                {weightUnit === "lb" ? "à la livre" : "au 100 g"}…
              </div>
            ) : storeOffers.length > 0 ? (
              <div className="divide-y divide-[#EFEAE0] border border-[#EFEAE0] rounded-xl overflow-hidden bg-white">
                {storeOffers.map((offer, idx) => {
                  const peeks = storeOffers.map(offerPeekFromComparable);
                  const openPeek = () =>
                    onPeekOffers?.(peeks, idx, offerPeekFromFlyerItem(item));
                  const offerInList = isInList(offer.id);
                  const isCurrentStore =
                    offer.merchant.toLowerCase() === item.merchant.toLowerCase();
                  const offerUnitMetric = getOfferUnitMetric(offer);
                  const isCheapestRow =
                    cheapestOffer !== null &&
                    offer.merchant.toLowerCase() === cheapestOffer.merchant.toLowerCase() &&
                    offer.id === cheapestOffer.id;

                  const barValue =
                    effectiveStoreSort === "unit" && offerUnitMetric !== null
                      ? offerUnitMetric
                      : offer.price;
                  const barPct =
                    highestOfferMetric && barValue
                      ? Math.max(18, Math.min(100, (barValue / highestOfferMetric) * 100))
                      : 0;

                  return (
                    <div
                      key={`${offer.merchant}-${offer.id}-${idx}`}
                      onClick={onPeekOffers ? openPeek : undefined}
                      data-testid="modal-store-offer"
                      title={onPeekOffers ? `Voir l'offre ${offer.merchant} en détail` : undefined}
                      className={`flex flex-wrap sm:flex-nowrap items-center justify-between gap-3 p-3.5 transition ${
                        onPeekOffers ? "cursor-pointer" : ""
                      } ${isCheapestRow ? "bg-[#F3FAF7] hover:bg-[#E9F5F0]" : "hover:bg-[#FAF8F4]"}`}
                    >
                      <div className="flex items-center gap-3 min-w-0 flex-1">
                        {/* Rank pill */}
                        <div
                          className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg font-mono text-xs font-extrabold ${
                            isCheapestRow
                              ? "bg-[#114B3C] text-white"
                              : "bg-[#EFEAE0] text-[#535C57]"
                          }`}
                        >
                          #{idx + 1}
                        </div>

                        {offer.cutoutImageUrl ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={offer.cutoutImageUrl}
                            alt={offer.name}
                            loading="lazy"
                            className="qc-keep-light h-16 w-16 sm:h-20 sm:w-20 rounded-xl object-contain bg-white p-1.5 border border-[#EFEAE0] shrink-0"
                          />
                        ) : (
                          <div className="h-16 w-16 sm:h-20 sm:w-20 rounded-xl bg-[#F7F5F0] border border-[#EFEAE0] flex items-center justify-center shrink-0">
                            <Store className="h-4 w-4 text-[#7F8782]" />
                          </div>
                        )}

                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            {offer.merchantLogo && (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img
                                loading="lazy"
                                decoding="async"
                                src={offer.merchantLogo}
                                alt={offer.merchant}
                                className="h-4 w-4 object-contain"
                              />
                            )}
                            <span className="font-extrabold text-sm text-[#181C1A]">
                              {offer.merchant}
                            </span>
                            {isCheapestRow && storeOffers.length >= 2 && (
                              <span className="rounded bg-[#114B3C] px-1.5 py-0.5 text-[10px] font-bold text-white">
                                {hasFormatDifferences && effectiveStoreSort === "unit"
                                  ? `Meilleur ${unitSortLabel}`
                                  : "Meilleur prix"}
                              </span>
                            )}
                            {isCurrentStore && (
                              <span className="rounded bg-[#EFEAE0] px-1.5 py-0.5 text-[10px] font-semibold text-[#535C57]">
                                Sélectionné
                              </span>
                            )}
                            {offer.isSameBrand && detectedBrand && !isCurrentStore && (
                              <span className="rounded bg-[#E6F2EE] px-1.5 py-0.5 text-[10px] font-bold text-[#114B3C]">
                                Même marque
                              </span>
                            )}
                            {!offer.isSameBrand && offer.brand && (
                              <span className="rounded bg-[#F7F5F0] border border-[#E5DFD3] px-1.5 py-0.5 text-[10px] font-semibold text-[#535C57]">
                                {offer.brand}
                              </span>
                            )}
                            {offer.formatDiffers && (
                              <span className="rounded bg-[#FDF4E3] border border-[#ECD5A6] px-1.5 py-0.5 text-[10px] font-bold text-[#8F5D0B]">
                                ⚠️ Format différent
                              </span>
                            )}
                            {!offer.formatDiffers && offer.isCheaper && offer.savingsVsCurrent && (
                              <span className="inline-flex items-center gap-0.5 rounded bg-[#E6F2EE] px-1.5 py-0.5 text-[10px] font-bold text-[#114B3C]">
                                <ArrowDownRight className="h-3 w-3" />-
                                {formatCAD(offer.savingsVsCurrent)}
                              </span>
                            )}
                          </div>
                          <div className="text-xs text-[#535C57] truncate max-w-md mt-0.5">
                            {offer.name}
                          </div>

                          {/* Format & Unit Price Strip (ALWAYS visible when available!) */}
                          <div className="mt-1.5 flex items-center gap-2 flex-wrap">
                            {storeOffers.length >= 2 && barPct > 0 && (
                              <div className="h-1.5 w-24 sm:w-32 rounded-full bg-[#EFEAE0] overflow-hidden shrink-0">
                                <div
                                  className={`h-full rounded-full ${
                                    isCheapestRow ? "bg-[#114B3C]" : "bg-[#B87A14]/70"
                                  }`}
                                  style={{ width: `${barPct}%` }}
                                />
                              </div>
                            )}
                            {offer.formatLabel && (
                              <span className="rounded bg-[#F7F5F0] border border-[#E5DFD3] px-1.5 py-0.5 text-[10px] font-semibold text-[#535C57]">
                                {offer.formatLabel}
                              </span>
                            )}
                            {(() => {
                              const rowUnitBadge = formatUnitBadge(offer.unitInfo, weightUnit);
                              return rowUnitBadge ? (
                                <span className="text-[11px] font-mono font-bold text-[#114B3C]">
                                  {offer.unitInfo?.isEstimated && !rowUnitBadge.includes("–") ? "~" : ""}
                                  {rowUnitBadge}
                                </span>
                              ) : (
                                <span className="text-[10px] text-[#8B938E]">Format non précisé</span>
                              );
                            })()}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0 ml-auto max-w-[45%]">
                        <div className="text-right min-w-0">
                          <div
                            className={`font-mono font-extrabold text-base tabular-nums leading-tight ${
                              isCheapestRow ? "text-[#114B3C]" : "text-[#181C1A]"
                            }`}
                          >
                            {offer.priceDisplay}
                          </div>
                          {offer.originalPrice &&
                            offer.price &&
                            offer.originalPrice > offer.price && (
                              <div className="text-[10px] font-mono text-[#7F8782] line-through">
                                rég. {formatCAD(offer.originalPrice)}
                              </div>
                            )}
                          {offer.validTo && (
                            <div className="text-[10px] text-[#7F8782]">
                              jusqu&apos;au {formatDateFr(offer.validTo)}
                            </div>
                          )}
                        </div>

                        {(() => {
                          const offerLink = offer.storeUrl
                            ? { url: offer.storeUrl }
                            : resolveStoreProductUrl(offer.merchant, offer.name);
                          if (!offerLink) return null;
                          return (
                            <a
                              href={offerLink.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              onClick={(e) => e.stopPropagation()}
                              className="rounded-lg border border-[#E5DFD3] bg-white p-1.5 text-[#535C57] hover:bg-[#F3FAF7] hover:text-[#114B3C] transition"
                              title={`Ouvrir sur le site de ${offer.merchant}`}
                            >
                              <ExternalLink className="h-4 w-4" />
                            </a>
                          );
                        })()}

                        {isPriceMatchEligible(offer, priceMatchStore) && (
                        <button
                          aria-label={`Afficher la preuve Imbattable pour ${offer.merchant}`}
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onOpenPriceMatch({
                              name: offer.name,
                              merchant: offer.merchant,
                              price: offer.price,
                              priceDisplay: offer.priceDisplay,
                              cutoutImageUrl: offer.cutoutImageUrl,
                              validFrom: offer.validFrom,
                              validTo: offer.validTo,
                              saleStory: offer.saleStory,
                              unitBadge: formatUnitBadge(offer.unitInfo, weightUnit),
                            });
                          }}
                          className="rounded-lg border border-[#E5DFD3] bg-white p-1.5 text-[#114B3C] hover:bg-[#E6F2EE] transition cursor-pointer"
                          title={`Afficher la preuve Imbattable pour ${offer.merchant}`}
                        >
                          <ShieldCheck className="h-4 w-4" />
                        </button>
                        )}

                        {onOpenInFlyer && isNavigableOffer(offer) && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onOpenInFlyer(offerPeekFromComparable(offer));
                            }}
                            className="rounded-lg border border-[#E5DFD3] bg-white p-1.5 text-[#114B3C] hover:bg-[#E6F2EE] transition cursor-pointer"
                            title={`Voir cette offre dans le circulaire ${offer.merchant}`}
                            aria-label={`Voir cette offre dans le circulaire ${offer.merchant}`}
                          >
                            <MapPin className="h-4 w-4" />
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onAddComparableToList(offer, {
                              isPriceMatch:
                                offer.merchant.toLowerCase() !== priceMatchStore.toLowerCase(),
                            });
                          }}
                          className={`rounded-lg px-2.5 py-1.5 text-xs font-bold transition cursor-pointer ${
                            offerInList
                              ? "bg-[#E6F2EE] text-[#114B3C]"
                              : "bg-[#EFEAE0] text-[#181C1A] hover:bg-[#114B3C] hover:text-white"
                          }`}
                          title={`Ajouter à la liste (avec option Imbattable pour ${priceMatchStore})`}
                        >
                          {offerInList ? "Ajouté ✓" : "+ Liste"}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="rounded-xl bg-[#F7F5F0] p-4 text-center text-sm text-[#7F8782] space-y-2">
                <div>
                  {sameBrandOnly
                    ? `Aucune autre bannière n'affiche la marque ${detectedBrand ?? "sélectionnée"} en circulaire cette semaine.`
                    : "Aucune autre bannière n'affiche ce produit comparable en circulaire cette semaine."}
                </div>
                {sameBrandOnly && rawEnrichedOffers.length > storeOffers.length && (
                  <button
                    type="button"
                    onClick={() => setSameBrandOnly(false)}
                    className="inline-flex items-center gap-1 rounded-lg bg-[#114B3C] px-3 py-1.5 text-xs font-bold text-white hover:bg-[#0C392D] cursor-pointer"
                  >
                    Comparer toutes les marques ({rawEnrichedOffers.length})
                  </button>
                )}
              </div>
            )}

            {sameBrandOnly && storeOffers.length <= 1 && rawEnrichedOffers.length > 1 && (
              <div className="flex items-center justify-between gap-2 rounded-xl bg-[#F7F5F0] border border-[#E5DFD3] px-3 py-2 text-xs text-[#535C57]">
                <span>
                  D&apos;autres marques équivalentes sont en spécial ailleurs cette semaine.
                </span>
                <button
                  type="button"
                  onClick={() => setSameBrandOnly(false)}
                  className="font-bold text-[#114B3C] hover:underline cursor-pointer shrink-0"
                >
                  Voir toutes les marques →
                </button>
              </div>
            )}
          </div>

          {/* ANALYTICS & PRICE HISTORY (Market QC vs This Store + StatCan QC Benchmark + 3 Styles) */}
          <div className="qc-card p-4 sm:p-5 space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h3 className="text-base font-extrabold text-[#181C1A] flex items-center gap-2">
                  <TrendingDown className="h-4 w-4 text-[#114B3C]" />
                  Analyse &amp; Historique du prix
                </h3>
                <p className="text-xs text-[#535C57] mt-0.5">
                  {chartScope === "store"
                    ? `Vue ciblée uniquement chez ${item.merchant} pour vérifier s'il s'agit d'une vraie promo en magasin.`
                    : "Vue globale Québec : combine nos relevés CirculaireQC et les moyennes officielles de Statistique Canada."}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {/* Scope switcher: Quebec Market vs This Specific Store */}
                <div
                  className="inline-flex rounded-xl bg-[#E6F2EE] p-1 border border-[#B6DDD0]"
                  role="group"
                  aria-label="Portée du graphique d'historique"
                >
                  <button
                    type="button"
                    onClick={() => setChartScope("market")}
                    className={`rounded-lg px-2.5 py-1 text-xs font-bold transition cursor-pointer ${
                      chartScope === "market"
                        ? "bg-[#114B3C] text-white shadow-xs"
                        : "text-[#114B3C] hover:bg-white/60"
                    }`}
                  >
                    🌐 Marché QC
                  </button>
                  <button
                    type="button"
                    onClick={() => setChartScope("store")}
                    className={`rounded-lg px-2.5 py-1 text-xs font-bold transition cursor-pointer ${
                      chartScope === "store"
                        ? "bg-[#114B3C] text-white shadow-xs"
                        : "text-[#114B3C] hover:bg-white/60"
                    }`}
                  >
                    🏪 Chez {item.merchant}
                  </button>
                </div>

                {/* 3 Display Styles Switcher */}
                <div
                  className="inline-flex flex-wrap max-w-full rounded-xl bg-[#EFEAE0] p-1 border border-[#E5DFD3]"
                  role="group"
                  aria-label="Style d'affichage des statistiques"
                >
                  {STYLE_OPTIONS.map((opt) => {
                    const Icon = opt.icon;
                    const active = analyticsViewStyle === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => onChangeAnalyticsViewStyle(opt.id)}
                        className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-bold transition cursor-pointer ${
                          active
                            ? "bg-[#114B3C] text-white shadow-xs"
                            : "text-[#535C57] hover:text-[#181C1A]"
                        }`}
                      >
                        <Icon className="h-3.5 w-3.5" />
                        {opt.label}
                      </button>
                    );
                  })}
                </div>

                {/* Time range pills (0 ms instant switch via client cache) */}
                <div className="inline-flex rounded-xl bg-[#F7F5F0] p-1 border border-[#E5DFD3]">
                  {RANGES.map((r) => (
                    <button
                      key={r.key}
                      type="button"
                      onClick={() => setRange(r.key)}
                      className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition cursor-pointer ${
                        range === r.key
                          ? "bg-white text-[#114B3C] shadow-xs"
                          : "text-[#535C57] hover:text-[#181C1A]"
                      }`}
                    >
                      {r.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Option C: Historical Verdict Banner (All-time low / Cheaper before / Shelf regular trap) */}
            {modalHistoryBadge && modalHistoryDetail && !isRebateOnly && (
              <div
                data-testid="modal-history-verdict"
                className={`rounded-xl border px-3.5 py-2.5 text-xs flex flex-wrap items-center justify-between gap-2 ${
                  modalHistoryBadge.tone === "green"
                    ? "border-[#B6DDD0] bg-[#E6F2EE] text-[#114B3C]"
                    : modalHistoryBadge.tone === "red"
                      ? "border-[#F2C3B5] bg-[#FCECE7] text-[#B83B19]"
                      : "border-[#ECD5A6] bg-[#FDF4E3] text-[#8F5D0B]"
                }`}
              >
                <div className="flex flex-wrap items-center gap-2 min-w-0">
                  <span className="font-extrabold">{modalHistoryBadge.label}</span>
                  <span className="opacity-90">{modalHistoryDetail}</span>
                </div>
                {projectedHistory.basisLabel && (
                  <span className="rounded-full bg-white/90 px-2 py-0.5 text-[10px] font-extrabold text-[#114B3C] shrink-0">
                    Base {projectedHistory.basisLabel}
                  </span>
                )}
              </div>
            )}

            {/* Store-Specific Clarity Banner */}
            {chartScope === "store" && analytics && !isRebateOnly && (
              <div className="rounded-xl bg-[#F3FAF7] border border-[#B6DDD0] px-3.5 py-2.5 text-xs text-[#114B3C] flex flex-wrap items-center justify-between gap-2">
                <span>
                  <strong>🏪 Suivi chez {item.merchant} :</strong>{" "}
                  {analytics.storeStats?.regularPrice &&
                  analytics.currentPrice !== null &&
                  analytics.storeStats.regularPrice > analytics.currentPrice ? (
                    <>
                      En promotion à{" "}
                      <strong className="font-mono">{formatCAD(analytics.currentPrice)}</strong> vs
                      tarif régulier affiché de{" "}
                      <strong className="font-mono">
                        {formatCAD(analytics.storeStats.regularPrice)}
                      </strong>{" "}
                      (
                      <strong>
                        -
                        {Math.round(
                          ((analytics.storeStats.regularPrice - analytics.currentPrice) /
                            analytics.storeStats.regularPrice) *
                            100
                        )}{" "}
                        %
                      </strong>
                      ).
                    </>
                  ) : (analytics.storeStats?.realSnapshotCount ?? 0) >= 2 ? (
                    <>
                      {analytics.storeStats?.realSnapshotCount} relevés archivés chez {item.merchant}{" "}
                      (min {formatCAD(activeMinPrice)}{chartUnitSuffix} · médiane{" "}
                      {formatCAD(activeMedianPrice)}{chartUnitSuffix}).
                    </>
                  ) : (
                    <>
                      Premier relevé enregistré chez {item.merchant} cette semaine — passe en vue{" "}
                      <strong>🌐 Marché QC</strong> pour voir la courbe officielle de Statistique
                      Canada.
                    </>
                  )}
                </span>
              </div>
            )}

            {loading && !analytics ? (
              <div className="flex h-44 items-center justify-center gap-2 text-sm text-[#535C57]">
                <Loader2 className="h-4 w-4 animate-spin text-[#114B3C]" />
                Calcul de l&apos;indice d&apos;aubaine &amp; repères Statistique Canada…
              </div>
            ) : analytics ? (
              <>
                {/* STYLE 1: ESSENTIEL (Glouton-inspired /10 score + clean price gauge) */}
                {analyticsViewStyle === "essentiel" && (
                  <div className="space-y-4">
                    <div
                      className={`rounded-2xl border p-4 sm:p-5 flex flex-col sm:flex-row items-start sm:items-center gap-4 ${verdictStyle}`}
                    >
                      <div className="flex h-16 w-20 shrink-0 flex-col items-center justify-center rounded-2xl bg-white/90 shadow-xs font-mono">
                        <span className="text-2xl font-extrabold leading-none tabular-nums">
                          {scoreText}
                        </span>
                        {scoreText !== "—" && (
                          <span className="text-[10px] font-sans font-bold opacity-70 mt-0.5">
                            sur 10
                          </span>
                        )}
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-extrabold text-base flex items-center gap-1.5">
                            <Award className="h-4 w-4" />
                            {verdictLabel}
                          </span>
                          {analytics.percentVsRegular !== null && analytics.percentVsRegular < 0 && (
                            <span className="rounded-full bg-white/90 px-2.5 py-0.5 text-xs font-extrabold">
                              -{Math.abs(analytics.percentVsRegular)} % vs prix régulier
                            </span>
                          )}
                          {analytics.statcanBenchmark?.latestPrice &&
                            chartScope === "market" && (
                              <span className="rounded-full bg-[#E8F4F8] text-[#0E5A6F] px-2.5 py-0.5 text-[11px] font-bold">
                                Moy. QC StatCan : {formatCAD(analytics.statcanBenchmark.latestPrice)}
                              </span>
                            )}
                        </div>
                        <p className="text-xs sm:text-sm mt-1 leading-relaxed opacity-90">
                          {shownVerdictSummary}
                        </p>
                      </div>
                    </div>

                    {/* Visual Price Position Gauge */}
                    {gaugeRange && (
                      <div className="rounded-2xl bg-[#FAF8F4] border border-[#EFEAE0] p-4 space-y-3 overflow-hidden">
                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-bold text-[#535C57]">
                          <span>
                            Position du prix actuel (
                            {chartScope === "store" ? `chez ${item.merchant}` : "marché QC"}
                            {projectedHistory.basisLabel ? ` · ${projectedHistory.basisLabel}` : ""})
                          </span>
                          <span className="font-mono text-[#114B3C]">
                            Actuel : {formatCAD(activeCurrentMetric)}{chartUnitSuffix}
                          </span>
                        </div>
                        <div className="relative pt-6 pb-2">
                          <div className="h-3 w-full rounded-full bg-gradient-to-r from-[#114B3C] via-[#EAB308] to-[#D94E28]/80" />
                          {/* Median marker */}
                          {gaugeRange.medianPct !== null && (
                            <div
                              className="absolute top-5 -translate-x-1/2 flex flex-col items-center"
                              style={{ left: `${gaugeRange.medianPct}%` }}
                            >
                              <div className="h-5 w-0.5 bg-[#181C1A]/50" />
                            </div>
                          )}
                          {/* Current price pill clamped inside card width so 320px never clips */}
                          <span
                            className="absolute top-0 -translate-x-1/2 rounded-md bg-[#181C1A] px-1.5 py-0.5 font-mono text-[10px] font-extrabold text-white shadow whitespace-nowrap"
                            style={{ left: `${Math.max(16, Math.min(84, gaugeRange.currentPct))}%` }}
                          >
                            {formatCAD(activeCurrentMetric)}{chartUnitSuffix}
                          </span>
                          <div
                            className="absolute top-5 -translate-x-1/2 h-3.5 w-0.5 bg-[#181C1A]"
                            style={{ left: `${gaugeRange.currentPct}%` }}
                          />
                        </div>
                        <div className="grid grid-cols-3 gap-2 text-xs pt-1">
                          <div>
                            <div className="text-[10px] text-[#7F8782]">Plus bas observé</div>
                            <div className="font-mono font-extrabold text-[#114B3C]">
                              {formatCAD(activeMinPrice)}{chartUnitSuffix}
                            </div>
                          </div>
                          <div className="text-center">
                            <div className="text-[10px] text-[#7F8782]">Médiane</div>
                            <div className="font-mono font-extrabold text-[#181C1A]">
                              {formatCAD(activeMedianPrice)}{chartUnitSuffix}
                            </div>
                          </div>
                          <div className="text-right">
                            <div className="text-[10px] text-[#7F8782]">
                              {activeRegularPrice ? "Prix régulier" : "Plus haut observé"}
                            </div>
                            <div className="font-mono font-extrabold text-[#535C57]">
                              {formatCAD(activeRegularPrice ?? activeMaxPrice)}{chartUnitSuffix}
                            </div>
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {/* STYLE 2: COURBE CLASSIQUE */}
                {analyticsViewStyle === "courbe" && (
                  <>
                    <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
                      <div
                        className={`md:col-span-6 rounded-xl border p-3.5 flex items-center gap-3.5 ${verdictStyle}`}
                      >
                        <div className="flex h-12 w-12 shrink-0 flex-col items-center justify-center rounded-xl bg-white/90 font-mono font-extrabold text-lg tabular-nums">
                          {scoreText}
                          {scoreText !== "—" && (
                            <span className="text-[9px] font-sans font-semibold uppercase tracking-wide opacity-70">
                              /10
                            </span>
                          )}
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 font-extrabold text-sm">
                            <Award className="h-4 w-4 shrink-0" />
                            {verdictLabel}
                          </div>
                          <p className="text-xs mt-0.5 leading-relaxed opacity-90">
                            {shownVerdictSummary}
                          </p>
                        </div>
                      </div>

                      <div className="md:col-span-6 grid grid-cols-2 min-[380px]:grid-cols-3 gap-2">
                        <div className="rounded-xl bg-[#F7F5F0] border border-[#E5DFD3] p-2.5 sm:p-3">
                          <div className="text-[11px] font-medium text-[#535C57]">Plus bas</div>
                          <div className="mt-0.5 font-mono text-sm sm:text-base font-extrabold text-[#114B3C] tabular-nums">
                            {formatCAD(activeMinPrice)}{chartUnitSuffix}
                          </div>
                          <div className="text-[10px] text-[#7F8782]">vérifié</div>
                        </div>
                        <div className="rounded-xl bg-[#F7F5F0] border border-[#E5DFD3] p-2.5 sm:p-3">
                          <div className="text-[11px] font-medium text-[#535C57]">Médiane</div>
                          <div className="mt-0.5 font-mono text-sm sm:text-base font-extrabold text-[#181C1A] tabular-nums">
                            {formatCAD(activeMedianPrice)}{chartUnitSuffix}
                          </div>
                          <div className="text-[10px] text-[#7F8782]">
                            {analytics.estimatedPromoCycleWeeks
                              ? `cycle ~${analytics.estimatedPromoCycleWeeks} sem.`
                              : "cycle en cours d'observation"}
                          </div>
                        </div>
                        <div className="col-span-2 min-[380px]:col-span-1 rounded-xl bg-[#F7F5F0] border border-[#E5DFD3] p-2.5 sm:p-3">
                          <div className="text-[11px] font-medium text-[#535C57]">
                            {activeRegularPrice ? "Prix rég." : "Plus haut"}
                          </div>
                          <div className="mt-0.5 font-mono text-sm sm:text-base font-extrabold text-[#535C57] tabular-nums">
                            {formatCAD(activeRegularPrice ?? activeMaxPrice)}{chartUnitSuffix}
                          </div>
                          <div className="text-[10px] text-[#7F8782]">
                            {activeRegularPrice ? "tarif normal" : "observé"}
                          </div>
                        </div>
                      </div>
                    </div>

                    <div className="rounded-xl bg-[#FAF8F4] border border-[#EFEAE0] p-3.5">
                      <PriceChart
                        history={projectedHistory.points}
                        medianPrice={activeMedianPrice}
                        currentPrice={activeCurrentMetric}
                        regularPrice={activeRegularPrice}
                        variant="smooth"
                        unitSuffix={projectedHistory.unitSuffix}
                        basisLabel={projectedHistory.basisLabel}
                      />
                    </div>
                  </>
                )}

                {/* STYLE 3: EXPERT KEEPA (Step chart + 4 metrics + verified observations table) */}
                {analyticsViewStyle === "expert" && (
                  <div className="space-y-4">
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                      <div className="rounded-xl bg-[#F3FAF7] border border-[#B6DDD0] p-3">
                        <div className="text-[11px] font-semibold text-[#114B3C]">Plus bas</div>
                        <div className="mt-0.5 font-mono text-base sm:text-lg font-extrabold text-[#114B3C] tabular-nums">
                          {formatCAD(activeMinPrice)}{chartUnitSuffix}
                        </div>
                        <div className="text-[10px] text-[#535C57]">
                          Note {scoreText === "—" ? "—" : `${scoreText}/10`}
                        </div>
                      </div>
                      <div className="rounded-xl bg-[#FAF8F4] border border-[#E5DFD3] p-3">
                        <div className="text-[11px] font-semibold text-[#535C57]">Médiane</div>
                        <div className="mt-0.5 font-mono text-base sm:text-lg font-extrabold text-[#181C1A] tabular-nums">
                          {formatCAD(activeMedianPrice)}{chartUnitSuffix}
                        </div>
                        <div className="text-[10px] text-[#7F8782]">
                          {(() => {
                            const activePctVsMedian =
                              activeCurrentMetric !== null && activeMedianPrice && activeMedianPrice > 0
                                ? Math.round(((activeCurrentMetric - activeMedianPrice) / activeMedianPrice) * 100)
                                : null;
                            if (activePctVsMedian !== null && chartScope === "market") {
                              return `${activePctVsMedian > 0 ? "+" : ""}${activePctVsMedian} % vs actuel`;
                            }
                            return analytics.estimatedPromoCycleWeeks
                              ? `cycle ~${analytics.estimatedPromoCycleWeeks} sem.`
                              : "cycle en cours d'observation";
                          })()}
                        </div>
                      </div>
                      <div className="rounded-xl bg-[#FAF8F4] border border-[#E5DFD3] p-3">
                        <div className="text-[11px] font-semibold text-[#535C57]">Plus haut</div>
                        <div className="mt-0.5 font-mono text-base sm:text-lg font-extrabold text-[#535C57] tabular-nums">
                          {formatCAD(activeMaxPrice)}{chartUnitSuffix}
                        </div>
                        <div className="text-[10px] text-[#7F8782]">dans la fenêtre</div>
                      </div>
                      <div className="rounded-xl bg-[#FFF6F2] border border-[#F2C3B5] p-3">
                        <div className="text-[11px] font-semibold text-[#B83B19]">Prix régulier</div>
                        <div className="mt-0.5 font-mono text-base sm:text-lg font-extrabold text-[#D94E28] tabular-nums">
                          {activeRegularPrice ? `${formatCAD(activeRegularPrice)}${chartUnitSuffix}` : "—"}
                        </div>
                        <div className="text-[10px] text-[#7F8782]">
                          {activeRegularPrice &&
                          activeCurrentMetric !== null &&
                          activeRegularPrice > activeCurrentMetric
                            ? `-${Math.round(
                                ((activeRegularPrice - activeCurrentMetric) /
                                  activeRegularPrice) *
                                  100
                              )} % d'économie`
                            : "non déclaré"}
                        </div>
                      </div>
                    </div>

                    {/* Keepa-style Step Chart */}
                    <div className="rounded-xl bg-[#FAF8F4] border border-[#EFEAE0] p-3.5">
                      <PriceChart
                        history={projectedHistory.points}
                        medianPrice={activeMedianPrice}
                        currentPrice={activeCurrentMetric}
                        regularPrice={activeRegularPrice}
                        variant="step"
                        unitSuffix={projectedHistory.unitSuffix}
                        basisLabel={projectedHistory.basisLabel}
                      />
                    </div>

                    {/* Detailed Verified Observations Table */}
                    <div className="rounded-xl border border-[#E5DFD3] bg-white overflow-hidden">
                      <div className="flex flex-wrap items-center justify-between gap-2 bg-[#F7F5F0] px-3.5 py-2 border-b border-[#E5DFD3]">
                        <span className="text-xs font-extrabold text-[#181C1A]">
                          Journal des relevés vérifiés ({projectedHistory.points.length})
                          {projectedHistory.basisLabel ? ` · ${projectedHistory.basisLabel}` : ""}
                        </span>
                        {analytics.rejectedOutlierCount > 0 && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-[#E6F2EE] px-2 py-0.5 text-[10px] font-bold text-[#114B3C]">
                            <Filter className="h-3 w-3" />
                            {analytics.rejectedOutlierCount} hors-sujet filtré
                            {analytics.rejectedOutlierCount > 1 ? "s" : ""}
                          </span>
                        )}
                      </div>
                      <div className="overflow-x-auto">
                        <table className="w-full text-left text-xs">
                          <thead className="border-b border-[#EFEAE0] text-[10px] uppercase tracking-wider text-[#7F8782]">
                            <tr>
                              <th className="px-3.5 py-2">Date</th>
                              <th className="px-3.5 py-2">Bannière / Source</th>
                              <th className="px-3.5 py-2 text-right">
                                {projectedHistory.unitSuffix ? `Prix (${projectedHistory.unitSuffix.slice(1)})` : "Prix"}
                              </th>
                              <th className="px-3.5 py-2 text-right">Écart vs actuel</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-[#EFEAE0]">
                            {[...projectedHistory.points].reverse().map((pt, idx) => {
                              const diff =
                                activeCurrentMetric !== null
                                  ? Math.round((pt.displayPrice - activeCurrentMetric) * 100) / 100
                                  : null;
                              const showPack =
                                isUnitHistoryMode && Math.abs(pt.rawPrice - pt.displayPrice) > 0.02;
                              return (
                                <tr key={`${pt.date}-${idx}`} className="hover:bg-[#FAF8F4]">
                                  <td className="px-3.5 py-2 font-medium text-[#535C57]">
                                    {pt.label}
                                  </td>
                                  <td className="px-3.5 py-2 font-semibold text-[#181C1A]">
                                    {pt.merchant}
                                    {pt.sourceType === "shelf_regular" && (
                                      <span className="ml-1.5 rounded bg-[#FCECE7] px-1.5 py-0.2 text-[9px] font-bold text-[#B83B19]">
                                        Rayon
                                      </span>
                                    )}
                                  </td>
                                  <td className="px-3.5 py-2 text-right font-mono font-bold text-[#114B3C]">
                                    {formatCAD(pt.displayPrice)}{projectedHistory.unitSuffix}
                                    {showPack && (
                                      <span className="ml-1 text-[10px] font-normal text-[#7F8782]">
                                        ({formatCAD(pt.rawPrice)})
                                      </span>
                                    )}
                                  </td>
                                  <td className="px-3.5 py-2 text-right font-mono">
                                    {diff === null || Math.abs(diff) < 0.01 ? (
                                      <span className="text-[#7F8782]">=</span>
                                    ) : diff > 0 ? (
                                      <span className="text-[#114B3C]">+{formatCAD(diff)}{projectedHistory.unitSuffix}</span>
                                    ) : (
                                      <span className="text-[#D94E28]">{formatCAD(diff)}{projectedHistory.unitSuffix}</span>
                                    )}
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  </div>
                )}

                {/* Transparent Provenance Footer */}
                <div className="flex items-start gap-2 rounded-lg bg-[#F7F5F0] px-3 py-2 text-[11px] text-[#535C57]">
                  <Info className="h-3.5 w-3.5 shrink-0 mt-0.5 text-[#114B3C]" />
                  <span>
                    {chartScope === "store" ? (
                      <>
                        <strong>Historique ciblé chez {item.merchant}</strong> :{" "}
                        {analytics.storeStats?.realSnapshotCount ?? 0} relevé
                        {(analytics.storeStats?.realSnapshotCount ?? 0) > 1 ? "s" : ""} archivé
                        {(analytics.storeStats?.realSnapshotCount ?? 0) > 1 ? "s" : ""} pour cette
                        bannière (notre robot enregistre automatiquement les nouveaux circulaires
                        chaque semaine).
                      </>
                    ) : analytics.dataSourceMode === "verified" ? (
                      <>
                        <strong>Historique multi-semaines vérifié</strong> (
                        {analytics.realSnapshotCount} relevés concordants dans votre base
                        CirculaireQC).
                      </>
                    ) : analytics.dataSourceMode === "statcan_augmented" &&
                      analytics.statcanBenchmark ? (
                      <>
                        <strong>
                          Repère officiel Statistique Canada (Tableau{" "}
                          {analytics.statcanBenchmark.tableId})
                        </strong>{" "}
                        : « {analytics.statcanBenchmark.productLabelFr} » (
                        {analytics.statcanBenchmark.unitLabel}) —{" "}
                        {analytics.statcanBenchmark.points.length} dernier
                        {analytics.statcanBenchmark.points.length > 1 ? "s" : ""} mois publié
                        {analytics.statcanBenchmark.points.length > 1 ? "s" : ""} par StatCan
                        {analytics.statcanBenchmark.points.length > 0
                          ? ` (${analytics.statcanBenchmark.points[0].label} → ${
                              analytics.statcanBenchmark.points[analytics.statcanBenchmark.points.length - 1].label
                            })`
                          : ""}
                        , combiné à vos relevés CirculaireQC
                        hebdomadaires ({analytics.realSnapshotCount} archivé
                        {analytics.realSnapshotCount > 1 ? "s" : ""}).
                      </>
                    ) : analytics.dataSourceMode === "market_snapshot" ? (
                      <>
                        <strong>Analyse en direct du marché QC</strong> : basée sur les circulaires
                        actifs et le tarif régulier observé ({analytics.realSnapshotCount} relevé
                        {analytics.realSnapshotCount > 1 ? "s" : ""} archivé
                        {analytics.realSnapshotCount > 1 ? "s" : ""} — la courbe s&apos;enrichit
                        automatiquement chaque semaine).
                      </>
                    ) : (
                      <>
                        <strong>Historique en démarrage</strong> : aucune donnée fabriquée — seul le
                        prix vérifié de cette semaine est affiché jusqu&apos;aux prochains relevés
                        hebdomadaires.
                      </>
                    )}
                    {(analytics.shelfRegularSnapshotCount ?? 0) > 0 && (
                      <>
                        {" "}
                        ·{" "}
                        <span className="font-semibold text-[#B83B19]">
                          {analytics.shelfRegularSnapshotCount} prix régulier
                          {(analytics.shelfRegularSnapshotCount ?? 0) > 1 ? "s" : ""} rayon vérifié
                          {(analytics.shelfRegularSnapshotCount ?? 0) > 1 ? "s" : ""}
                        </span>
                      </>
                    )}
                    {analytics.rejectedOutlierCount > 0 && (
                      <>
                        {" "}
                        ·{" "}
                        <span className="font-semibold text-[#114B3C]">
                          {analytics.rejectedOutlierCount} article
                          {analytics.rejectedOutlierCount > 1 ? "s" : ""} non comparable
                          {analytics.rejectedOutlierCount > 1 ? "s" : ""} exclu
                          {analytics.rejectedOutlierCount > 1 ? "s" : ""}
                        </span>
                      </>
                    )}
                  </span>
                </div>
              </>
            ) : null}

            {/* V3 #8 — Quebec Seasonality Badge & Price Cycle Tip */}
            {(() => {
              const seasonality = getProductSeasonality(item.name);
              if (!seasonality) return null;
              const badgeCls =
                seasonality.status === "peak_season"
                  ? "bg-[#E6F2EE] border-[#B6DDD0] text-[#114B3C]"
                  : seasonality.status === "good_season"
                    ? "bg-[#FDF4E3] border-[#ECD5A6] text-[#8F5D0B]"
                    : "bg-[#F3F1EC] border-[#D5CEC0] text-[#535C57]";
              return (
                <div className={`rounded-xl border p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 ${badgeCls}`}>
                  <div className="space-y-0.5 min-w-0">
                    <div className="flex flex-wrap items-center gap-2 text-xs font-extrabold">
                      <span>
                        {seasonality.emoji} Calendrier QC · {seasonality.statusLabel}
                      </span>
                      <span className="rounded-full bg-white/80 px-2 py-0.5 text-[10px] font-bold">
                        Meilleurs mois : {seasonality.bestMonths.join(", ")}
                      </span>
                    </div>
                    <p className="text-xs leading-snug opacity-90">{seasonality.message}</p>
                  </div>
                </div>
              );
            })()}
          </div>

          {/* V3 #7 — Conseiller Stockage & Congélation sur les grosses aubaines */}
          {(() => {
            const advice = getStorageAdvice(item.name, item.aisle);
            if (!advice) return null;
            // Même note que la carte (audit déc. 2026, §6.1) ; seuil inchangé : 7,5/10.
            const isGreatStockUp = score10 >= 7.5 && (advice.freezable || Boolean(advice.pantryMonths));
            return (
              <div
                className={`qc-card p-4 sm:p-5 space-y-3 ${
                  isGreatStockUp
                    ? "bg-[#F3FAF7] border-[#9FD0BE]"
                    : "bg-white border-[#E5DFD3]"
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="text-xl">{advice.emoji}</span>
                    <div>
                      <h3 className="text-sm sm:text-base font-extrabold text-[#181C1A]">
                        ❄️ Conseiller Réserve &amp; Congélation · {advice.category}
                      </h3>
                      {isGreatStockUp && (
                        <p className="text-xs font-bold text-[#114B3C]">
                          ✨ Excellente aubaine pour faire des réserves !{" "}
                          {advice.freezerMonths
                            ? `Se congèle ${advice.freezerMonths}.`
                            : advice.pantryMonths
                              ? `Se conserve ${advice.pantryMonths} au garde-manger.`
                              : ""}
                        </p>
                      )}
                    </div>
                  </div>
                  <span
                    className={`rounded-full px-2.5 py-1 text-[11px] font-extrabold ${
                      advice.freezable
                        ? "bg-[#114B3C] text-white"
                        : "bg-[#EFEAE0] text-[#535C57]"
                    }`}
                  >
                    {advice.freezable ? "❄️ Congélation OK" : "🚫 Éviter congélation"}
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  {advice.fridgeDays && (
                    <div className="rounded-xl bg-white/90 border border-[#E5DFD3] px-3 py-2">
                      <div className="text-[10px] font-bold uppercase tracking-wide text-[#7F8782]">
                        🧊 Réfrigérateur
                      </div>
                      <div className="text-xs font-extrabold text-[#181C1A] mt-0.5">
                        {advice.fridgeDays}
                      </div>
                    </div>
                  )}
                  {advice.freezerMonths && (
                    <div className="rounded-xl bg-white/90 border border-[#B6DDD0] px-3 py-2">
                      <div className="text-[10px] font-bold uppercase tracking-wide text-[#114B3C]">
                        ❄️ Congélateur
                      </div>
                      <div className="text-xs font-extrabold text-[#114B3C] mt-0.5">
                        {advice.freezerMonths}
                      </div>
                    </div>
                  )}
                  {advice.pantryMonths && (
                    <div className="rounded-xl bg-white/90 border border-[#E5DFD3] px-3 py-2">
                      <div className="text-[10px] font-bold uppercase tracking-wide text-[#7F8782]">
                        🥫 Garde-manger / Comptoir
                      </div>
                      <div className="text-xs font-extrabold text-[#181C1A] mt-0.5">
                        {advice.pantryMonths}
                      </div>
                    </div>
                  )}
                </div>

                <p className="text-xs text-[#2D4F44] bg-white/75 rounded-xl border border-[#EFEAE0] px-3 py-2 leading-relaxed">
                  <strong>💡 Astuce QC :</strong> {advice.stockUpTip}
                </p>
              </div>
            );
          })()}
        </div>
      </div>
    </div>,
    portalTarget
  );
}
