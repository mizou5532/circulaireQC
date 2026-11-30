"use client";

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
  Plus,
  Scale,
  ShieldCheck,
  Store,
  TrendingDown,
  X,
} from "lucide-react";
import { getClientCache, setClientCache } from "@/lib/client-cache";
import { detectFlyerTraps, estimateQuickDealScore10, formatCAD } from "@/lib/pricing";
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
} from "@/lib/types";
import { PriceChart } from "./PriceChart";

interface ProductModalProps {
  item: FlyerItem | null;
  postalCode: string;
  priceMatchStore: string;
  analyticsViewStyle: AnalyticsViewStyle;
  onChangeAnalyticsViewStyle: (style: AnalyticsViewStyle) => void;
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
}

type StoreSortMode = "cheapest" | "expensive" | "unit";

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
  { id: "expert", label: "Expert", icon: BarChart3 },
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

export function ProductModal({
  item,
  postalCode,
  priceMatchStore,
  analyticsViewStyle,
  onChangeAnalyticsViewStyle,
  isInList,
  isWatched,
  onClose,
  onAddToList,
  onAddComparableToList,
  onToggleWatch,
  onOpenPriceMatch,
}: ProductModalProps) {
  const [range, setRange] = useState<TimeRangeKey>("90d");
  const [storeSort, setStoreSort] = useState<StoreSortMode>("cheapest");
  const [analyticsCacheTick, setAnalyticsCacheTick] = useState(0);
  const [lastShownAnalytics, setLastShownAnalytics] =
    useState<ProductAnalyticsResponse | null>(null);
  const [detailTick, setDetailTick] = useState(0);
  const [targetPriceInput, setTargetPriceInput] = useState<string>(
    item?.price ? (item.price * 0.9).toFixed(2) : ""
  );
  const [showWatchForm, setShowWatchForm] = useState(false);

  const requestKey = item ? `analytics:v2:${item.id}:${postalCode}:${range}` : "";
  const detailKey = item ? `item_detail:v2:${item.id}:${postalCode}` : "";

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

    const params = new URLSearchParams({
      name: item.name,
      merchant: item.merchant,
      postalCode,
      range,
    });
    if (item.price !== null) params.set("price", String(item.price));
    if (item.originalPrice !== null) params.set("originalPrice", String(item.originalPrice));
    if (item.description) params.set("description", item.description);

    fetch(`/api/analytics?${params.toString()}`)
      .then((r) => r.json())
      .then((data: ProductAnalyticsResponse) => {
        if (!cancelled) {
          setClientCache(requestKey, data);
          setLastShownAnalytics(data);
          setAnalyticsCacheTick((t) => t + 1);

          // Silently prefetch the other 3 time ranges into memory cache for 0 ms switching
          const otherRanges = RANGES.map((r) => r.key).filter((k) => k !== range);
          for (const rk of otherRanges) {
            const otherKey = `analytics:v2:${item.id}:${postalCode}:${rk}`;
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
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [item, onClose]);

  // Enrich & sort cross-store offers (Product-First comparison across all Quebec banners)
  const storeOffers = useMemo(() => {
    if (!item) return [];
    const raw = analytics?.comparables ?? [];
    const enrichedList = raw.map((offer) => {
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
      };
    });

    const copy = [...enrichedList];
    if (storeSort === "expensive") {
      copy.sort((a, b) => (b.price ?? 0) - (a.price ?? 0));
    } else if (storeSort === "unit") {
      copy.sort((a, b) => {
        const ua = a.unitInfo?.per100g ?? a.unitInfo?.per100ml ?? 9999;
        const ub = b.unitInfo?.per100g ?? b.unitInfo?.per100ml ?? 9999;
        if (ua !== ub) return ua - ub;
        return (a.price ?? 999) - (b.price ?? 999);
      });
    } else {
      copy.sort((a, b) => (a.price ?? 999) - (b.price ?? 999));
    }
    return copy;
  }, [analytics, item, storeSort, enriched]);

  const cheapestOffer = useMemo(() => {
    const exactPriced = storeOffers.filter(
      (o) => o.isExactMatch !== false && o.price !== null && o.price > 0
    );
    const pool =
      exactPriced.length > 0
        ? exactPriced
        : storeOffers.filter((o) => o.price !== null && o.price > 0);
    if (!pool.length) return null;
    return pool.reduce((best, cur) => ((cur.price ?? 999) < (best.price ?? 999) ? cur : best));
  }, [storeOffers]);

  const highestOfferPrice = useMemo(() => {
    const prices = storeOffers
      .map((o) => o.price)
      .filter((p): p is number => p !== null && p > 0);
    return prices.length ? Math.max(...prices) : null;
  }, [storeOffers]);

  if (!item) return null;

  const added = isInList(item.id);
  const watched = isWatched(item.name);
  const hasUnitPrices = storeOffers.some(
    (o) => o.unitInfo?.per100g != null || o.unitInfo?.per100ml != null
  );

  const hasCheaperElsewhere = Boolean(
    cheapestOffer &&
      cheapestOffer.price !== null &&
      item.price !== null &&
      cheapestOffer.price < item.price - 0.04 &&
      cheapestOffer.merchant.toLowerCase() !== item.merchant.toLowerCase()
  );

  const isBestInQuebec = Boolean(
    cheapestOffer &&
      storeOffers.length >= 2 &&
      item.price !== null &&
      cheapestOffer.price !== null &&
      item.price <= cheapestOffer.price + 0.04
  );

  const effectiveRegularPrice =
    analytics?.regularPrice ?? enriched?.originalPrice ?? item.originalPrice ?? null;
  const discountPctAbs =
    enriched?.percentOff ??
    item.discountPercent ??
    (analytics?.percentVsRegular !== null &&
    analytics?.percentVsRegular !== undefined &&
    analytics.percentVsRegular < 0
      ? Math.abs(analytics.percentVsRegular)
      : null);

  const verdictStyle =
    analytics?.dealScore && analytics.dealScore >= 82
      ? "bg-[#E6F2EE] text-[#114B3C] border-[#B6DDD0]"
      : analytics?.dealScore && analytics.dealScore >= 65
        ? "bg-[#EFF7E8] text-[#2F6A1E] border-[#C9E2B6]"
        : analytics?.dealScore && analytics.dealScore < 45
          ? "bg-[#FCECE7] text-[#B83B19] border-[#F2C3B5]"
          : "bg-[#FDF4E3] text-[#8F5D0B] border-[#ECD5A6]";

  // Price gauge calculation for "Essentiel" (Glouton-style) view
  const gaugeRange = (() => {
    if (!analytics || analytics.currentPrice === null) return null;
    const low = Math.min(
      analytics.minPrice ?? analytics.currentPrice,
      analytics.currentPrice
    );
    const highCandidates = [
      analytics.maxPrice ?? analytics.currentPrice,
      effectiveRegularPrice ?? 0,
      analytics.currentPrice,
    ].filter((v) => v > 0);
    const high = Math.max(...highCandidates, low + 0.5);
    const pct = (val: number) =>
      Math.max(2, Math.min(98, ((val - low) / (high - low || 1)) * 100));
    return {
      low,
      high,
      currentPct: pct(analytics.currentPrice),
      medianPct: analytics.medianPrice !== null ? pct(analytics.medianPrice) : null,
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
          {/* Cheaper Elsewhere Alert Banner (Product-First) */}
          {hasCheaperElsewhere && cheapestOffer && item.price !== null && cheapestOffer.price !== null && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border-2 border-[#114B3C] bg-[#E6F2EE] px-4 py-3 text-[#0D3D30]">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#114B3C] text-white">
                  <ArrowDownRight className="h-5 w-5" />
                </div>
                <div className="min-w-0">
                  <div className="text-xs font-extrabold uppercase tracking-wide text-[#114B3C]">
                    Moins cher ailleurs cette semaine !
                  </div>
                  <div className="text-sm font-bold text-[#181C1A]">
                    <span className="font-mono text-[#114B3C] font-extrabold">
                      {cheapestOffer.priceDisplay}
                    </span>{" "}
                    chez <strong>{cheapestOffer.merchant}</strong>{" "}
                    <span className="text-xs font-semibold text-[#114B3C]">
                      (économise {formatCAD(item.price - cheapestOffer.price)} vs {item.merchant})
                    </span>
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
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
                      unitBadge: cheapestOffer.unitInfo?.displayBadge ?? null,
                    })
                  }
                  className="inline-flex items-center gap-1 rounded-xl bg-white border border-[#114B3C]/25 px-3 py-1.5 text-xs font-bold text-[#114B3C] hover:bg-[#F3FAF7] cursor-pointer"
                >
                  <ShieldCheck className="h-3.5 w-3.5" />
                  Preuve Imbattable
                </button>
                <button
                  type="button"
                  onClick={() =>
                    onAddComparableToList(cheapestOffer, {
                      isPriceMatch:
                        cheapestOffer.merchant.toLowerCase() !== priceMatchStore.toLowerCase(),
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
                  {(enriched?.unitInfo ?? item.unitInfo)?.displayBadge && (
                    <span className="inline-flex items-center gap-1 rounded-md bg-[#E6F2EE] px-2 py-0.5 text-xs font-mono font-semibold text-[#114B3C]">
                      <Scale className="h-3 w-3" />
                      {(enriched?.unitInfo ?? item.unitInfo)?.displayBadge}
                      {(enriched?.unitInfo ?? item.unitInfo)?.secondaryBadge
                        ? ` · ${(enriched?.unitInfo ?? item.unitInfo)?.secondaryBadge}`
                        : ""}
                    </span>
                  )}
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
                  <div className="mt-2 inline-flex items-center gap-1.5 rounded-lg bg-[#F3FAF7] border border-[#B6DDD0] px-2.5 py-1 text-xs font-bold text-[#114B3C]">
                    {(enriched?.loyaltyInfo ?? item.loyaltyInfo)?.programLabel} :{" "}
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
                    Prix chez {item.merchant}
                  </div>
                  <div className="flex items-baseline gap-2.5">
                    <span className="text-3xl font-extrabold font-mono text-[#D94E28] tabular-nums">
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
                    {added ? "Dans ma liste" : "Ajouter à ma liste"}
                  </button>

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
                        unitBadge: item.unitInfo?.displayBadge ?? null,
                      })
                    }
                    className="inline-flex items-center gap-1.5 rounded-xl border border-[#E5DFD3] bg-white px-3.5 py-2.5 text-sm font-semibold text-[#181C1A] hover:bg-[#F7F5F0] cursor-pointer"
                    title={`Afficher la preuve plein écran pour Imbattable chez ${priceMatchStore}`}
                  >
                    <ShieldCheck className="h-4 w-4 text-[#114B3C]" />
                    Imbattable
                  </button>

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

          {/* PRODUCT-FIRST MULTI-STORE COMPARISON (Prominent, sortable cheapest <-> expensive) */}
          <div className="qc-card p-4 sm:p-5 space-y-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2.5">
              <div>
                <h3 className="text-base font-extrabold text-[#181C1A] flex items-center gap-2">
                  <Store className="h-4 w-4 text-[#114B3C]" />
                  Prix dans tous les magasins cette semaine
                  {storeOffers.length > 0 && (
                    <span className="rounded-full bg-[#EFEAE0] px-2 py-0.5 text-xs font-bold text-[#535C57]">
                      {storeOffers.length}
                    </span>
                  )}
                </h3>
                <p className="text-xs text-[#535C57] mt-0.5">
                  Compare instantanément les bannières du Québec ({postalCode}) pour ce produit.
                </p>
              </div>

              {/* Sort pills */}
              <div className="inline-flex items-center gap-1 rounded-xl bg-[#F7F5F0] p-1 border border-[#E5DFD3]">
                <ArrowUpDown className="h-3.5 w-3.5 text-[#7F8782] ml-1.5" />
                {(
                  [
                    { id: "cheapest", label: "Moins cher" },
                    { id: "expensive", label: "Plus cher" },
                    ...(hasUnitPrices ? [{ id: "unit", label: "$/100g" }] : []),
                  ] as Array<{ id: StoreSortMode; label: string }>
                ).map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => setStoreSort(s.id)}
                    className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition cursor-pointer ${
                      storeSort === s.id
                        ? "bg-white text-[#114B3C] shadow-xs"
                        : "text-[#535C57] hover:text-[#181C1A]"
                    }`}
                  >
                    {s.label}
                  </button>
                ))}
              </div>
            </div>

            {loading && !analytics ? (
              <div className="py-7 flex items-center justify-center gap-2 text-sm text-[#7F8782]">
                <Loader2 className="h-4 w-4 animate-spin text-[#114B3C]" />
                Comparaison des circulaires du Québec en cours…
              </div>
            ) : storeOffers.length > 0 ? (
              <div className="divide-y divide-[#EFEAE0] border border-[#EFEAE0] rounded-xl overflow-hidden bg-white">
                {storeOffers.map((offer, idx) => {
                  const offerInList = isInList(offer.id);
                  const isCurrentStore =
                    offer.merchant.toLowerCase() === item.merchant.toLowerCase();
                  const isCheapestRow =
                    cheapestOffer !== null &&
                    offer.price !== null &&
                    cheapestOffer.price !== null &&
                    Math.abs(offer.price - cheapestOffer.price) < 0.01;
                  const barPct =
                    highestOfferPrice && offer.price
                      ? Math.max(18, Math.min(100, (offer.price / highestOfferPrice) * 100))
                      : 0;

                  return (
                    <div
                      key={`${offer.merchant}-${offer.id}-${idx}`}
                      className={`flex flex-wrap sm:flex-nowrap items-center justify-between gap-3 p-3.5 transition ${
                        isCheapestRow ? "bg-[#F3FAF7]" : "hover:bg-[#FAF8F4]"
                      }`}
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
                            className="h-12 w-12 rounded-lg object-contain bg-[#FAF8F4] p-1 border border-[#EFEAE0] shrink-0"
                          />
                        ) : (
                          <div className="h-12 w-12 rounded-lg bg-[#F7F5F0] border border-[#EFEAE0] flex items-center justify-center shrink-0">
                            <Store className="h-4 w-4 text-[#7F8782]" />
                          </div>
                        )}

                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            {offer.merchantLogo && (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img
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
                                Meilleur prix
                              </span>
                            )}
                            {isCurrentStore && (
                              <span className="rounded bg-[#EFEAE0] px-1.5 py-0.5 text-[10px] font-semibold text-[#535C57]">
                                Sélectionné
                              </span>
                            )}
                            {offer.isExactMatch === false && (
                              <span className="rounded bg-[#FDF4E3] px-1.5 py-0.5 text-[10px] font-semibold text-[#8F5D0B]">
                                Produit similaire
                              </span>
                            )}
                            {offer.isCheaper && offer.savingsVsCurrent && (
                              <span className="inline-flex items-center gap-0.5 rounded bg-[#E6F2EE] px-1.5 py-0.5 text-[10px] font-bold text-[#114B3C]">
                                <ArrowDownRight className="h-3 w-3" />-
                                {formatCAD(offer.savingsVsCurrent)}
                              </span>
                            )}
                          </div>
                          <div className="text-xs text-[#535C57] truncate max-w-md mt-0.5">
                            {offer.name}
                          </div>

                          {/* Visual comparative price bar */}
                          {storeOffers.length >= 2 && barPct > 0 && (
                            <div className="mt-1.5 flex items-center gap-2 max-w-xs">
                              <div className="h-1.5 flex-1 rounded-full bg-[#EFEAE0] overflow-hidden">
                                <div
                                  className={`h-full rounded-full ${
                                    isCheapestRow ? "bg-[#114B3C]" : "bg-[#B87A14]/70"
                                  }`}
                                  style={{ width: `${barPct}%` }}
                                />
                              </div>
                              {offer.unitInfo?.displayBadge && (
                                <span className="text-[10px] font-mono font-semibold text-[#114B3C] shrink-0">
                                  {offer.unitInfo.displayBadge}
                                </span>
                              )}
                            </div>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0 ml-auto">
                        <div className="text-right">
                          <div
                            className={`font-mono font-extrabold text-base tabular-nums ${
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
                          const offerLink = resolveStoreProductUrl(offer.merchant, offer.name);
                          if (!offerLink) return null;
                          return (
                            <a
                              href={offerLink.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="rounded-lg border border-[#E5DFD3] bg-white p-1.5 text-[#535C57] hover:bg-[#F3FAF7] hover:text-[#114B3C] transition"
                              title={`Ouvrir sur le site de ${offer.merchant}`}
                            >
                              <ExternalLink className="h-4 w-4" />
                            </a>
                          );
                        })()}

                        <button
                          type="button"
                          onClick={() =>
                            onOpenPriceMatch({
                              name: offer.name,
                              merchant: offer.merchant,
                              price: offer.price,
                              priceDisplay: offer.priceDisplay,
                              cutoutImageUrl: offer.cutoutImageUrl,
                              validFrom: offer.validFrom,
                              validTo: offer.validTo,
                              saleStory: offer.saleStory,
                              unitBadge: offer.unitInfo?.displayBadge ?? null,
                            })
                          }
                          className="rounded-lg border border-[#E5DFD3] bg-white p-1.5 text-[#114B3C] hover:bg-[#E6F2EE] transition cursor-pointer"
                          title={`Afficher la preuve Imbattable pour ${offer.merchant}`}
                        >
                          <ShieldCheck className="h-4 w-4" />
                        </button>

                        <button
                          type="button"
                          onClick={() =>
                            onAddComparableToList(offer, {
                              isPriceMatch:
                                offer.merchant.toLowerCase() !== priceMatchStore.toLowerCase(),
                            })
                          }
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
              <div className="rounded-xl bg-[#F7F5F0] p-4 text-center text-sm text-[#7F8782]">
                Aucune autre bannière n&apos;affiche ce produit exact en circulaire cette semaine.
              </div>
            )}
          </div>

          {/* ANALYTICS & PRICE HISTORY (With 3 Switchable Display Styles + 0 ms Range Cache) */}
          <div className="qc-card p-4 sm:p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-base font-extrabold text-[#181C1A] flex items-center gap-2">
                  <TrendingDown className="h-4 w-4 text-[#114B3C]" />
                  Analyse & Historique du prix
                </h3>
                <p className="text-xs text-[#535C57] mt-0.5">
                  Basé uniquement sur des prix vérifiés du même produit (aberrations filtrées).
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {/* 3 Display Styles Switcher */}
                <div
                  className="inline-flex rounded-xl bg-[#EFEAE0] p-1 border border-[#E5DFD3]"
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

            {loading && !analytics ? (
              <div className="flex h-44 items-center justify-center gap-2 text-sm text-[#535C57]">
                <Loader2 className="h-4 w-4 animate-spin text-[#114B3C]" />
                Calcul de l&apos;indice d&apos;aubaine en cours…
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
                          {analytics.dealScore10.toFixed(1).replace(".", ",")}
                        </span>
                        <span className="text-[10px] font-sans font-bold opacity-70 mt-0.5">
                          sur 10
                        </span>
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-extrabold text-base flex items-center gap-1.5">
                            <Award className="h-4 w-4" />
                            {analytics.verdict}
                          </span>
                          {analytics.percentVsRegular !== null && analytics.percentVsRegular < 0 && (
                            <span className="rounded-full bg-white/80 px-2.5 py-0.5 text-xs font-extrabold">
                              -{Math.abs(analytics.percentVsRegular)} % vs prix régulier
                            </span>
                          )}
                        </div>
                        <p className="text-xs sm:text-sm mt-1 leading-relaxed opacity-90">
                          {analytics.verdictSummary}
                        </p>
                      </div>
                    </div>

                    {/* Visual Price Position Gauge */}
                    {gaugeRange && (
                      <div className="rounded-2xl bg-[#FAF8F4] border border-[#EFEAE0] p-4 space-y-3">
                        <div className="flex items-center justify-between text-xs font-bold text-[#535C57]">
                          <span>Position du prix actuel</span>
                          <span className="font-mono text-[#114B3C]">
                            Actuel : {formatCAD(analytics.currentPrice)}
                          </span>
                        </div>
                        <div className="relative pt-5 pb-2">
                          <div className="h-3 w-full rounded-full bg-gradient-to-r from-[#114B3C] via-[#EAB308] to-[#D94E28]/80" />
                          {/* Median marker */}
                          {gaugeRange.medianPct !== null && (
                            <div
                              className="absolute top-4 -translate-x-1/2 flex flex-col items-center"
                              style={{ left: `${gaugeRange.medianPct}%` }}
                            >
                              <div className="h-5 w-0.5 bg-[#181C1A]/50" />
                            </div>
                          )}
                          {/* Current price pin */}
                          <div
                            className="absolute top-0 -translate-x-1/2 flex flex-col items-center"
                            style={{ left: `${gaugeRange.currentPct}%` }}
                          >
                            <span className="rounded-md bg-[#181C1A] px-1.5 py-0.5 font-mono text-[10px] font-extrabold text-white shadow">
                              {formatCAD(analytics.currentPrice)}
                            </span>
                            <div className="h-3 w-0.5 bg-[#181C1A]" />
                          </div>
                        </div>
                        <div className="grid grid-cols-3 gap-2 text-xs pt-1">
                          <div>
                            <div className="text-[10px] text-[#7F8782]">Plus bas observé</div>
                            <div className="font-mono font-extrabold text-[#114B3C]">
                              {formatCAD(analytics.minPrice)}
                            </div>
                          </div>
                          <div className="text-center">
                            <div className="text-[10px] text-[#7F8782]">Médiane</div>
                            <div className="font-mono font-extrabold text-[#181C1A]">
                              {formatCAD(analytics.medianPrice)}
                            </div>
                          </div>
                          <div className="text-right">
                            <div className="text-[10px] text-[#7F8782]">
                              {effectiveRegularPrice ? "Prix régulier" : "Plus haut observé"}
                            </div>
                            <div className="font-mono font-extrabold text-[#535C57]">
                              {formatCAD(effectiveRegularPrice ?? analytics.maxPrice)}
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
                        <div className="flex h-12 w-12 shrink-0 flex-col items-center justify-center rounded-xl bg-white/85 font-mono font-extrabold text-lg tabular-nums">
                          {analytics.dealScore}
                          <span className="text-[9px] font-sans font-semibold uppercase tracking-wide opacity-70">
                            /100
                          </span>
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 font-extrabold text-sm">
                            <Award className="h-4 w-4 shrink-0" />
                            {analytics.verdict}
                          </div>
                          <p className="text-xs mt-0.5 leading-relaxed opacity-90">
                            {analytics.verdictSummary}
                          </p>
                        </div>
                      </div>

                      <div className="md:col-span-6 grid grid-cols-3 gap-2.5">
                        <div className="rounded-xl bg-[#F7F5F0] border border-[#E5DFD3] p-3">
                          <div className="text-[11px] font-medium text-[#535C57]">Plus bas</div>
                          <div className="mt-0.5 font-mono text-base font-extrabold text-[#114B3C] tabular-nums">
                            {formatCAD(analytics.minPrice)}
                          </div>
                          <div className="text-[10px] text-[#7F8782]">vérifié</div>
                        </div>
                        <div className="rounded-xl bg-[#F7F5F0] border border-[#E5DFD3] p-3">
                          <div className="text-[11px] font-medium text-[#535C57]">Médiane</div>
                          <div className="mt-0.5 font-mono text-base font-extrabold text-[#181C1A] tabular-nums">
                            {formatCAD(analytics.medianPrice)}
                          </div>
                          <div className="text-[10px] text-[#7F8782]">
                            cycle ~{analytics.estimatedPromoCycleWeeks} sem.
                          </div>
                        </div>
                        <div className="rounded-xl bg-[#F7F5F0] border border-[#E5DFD3] p-3">
                          <div className="text-[11px] font-medium text-[#535C57]">
                            {effectiveRegularPrice ? "Prix rég." : "Plus haut"}
                          </div>
                          <div className="mt-0.5 font-mono text-base font-extrabold text-[#535C57] tabular-nums">
                            {formatCAD(effectiveRegularPrice ?? analytics.maxPrice)}
                          </div>
                          <div className="text-[10px] text-[#7F8782]">
                            {effectiveRegularPrice ? "tarif normal" : "observé"}
                          </div>
                        </div>
                      </div>
                    </div>

                    <div className="rounded-xl bg-[#FAF8F4] border border-[#EFEAE0] p-3.5">
                      <PriceChart
                        history={analytics.history}
                        medianPrice={analytics.medianPrice}
                        currentPrice={analytics.currentPrice}
                        regularPrice={effectiveRegularPrice}
                        variant="smooth"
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
                        <div className="mt-0.5 font-mono text-lg font-extrabold text-[#114B3C] tabular-nums">
                          {formatCAD(analytics.minPrice)}
                        </div>
                        <div className="text-[10px] text-[#535C57]">
                          Note {analytics.dealScore10.toFixed(1).replace(".", ",")}/10 ({analytics.dealScore}/100)
                        </div>
                      </div>
                      <div className="rounded-xl bg-[#FAF8F4] border border-[#E5DFD3] p-3">
                        <div className="text-[11px] font-semibold text-[#535C57]">Médiane</div>
                        <div className="mt-0.5 font-mono text-lg font-extrabold text-[#181C1A] tabular-nums">
                          {formatCAD(analytics.medianPrice)}
                        </div>
                        <div className="text-[10px] text-[#7F8782]">
                          {analytics.percentVsMedian !== null
                            ? `${analytics.percentVsMedian > 0 ? "+" : ""}${analytics.percentVsMedian} % vs actuel`
                            : `cycle ~${analytics.estimatedPromoCycleWeeks} sem.`}
                        </div>
                      </div>
                      <div className="rounded-xl bg-[#FAF8F4] border border-[#E5DFD3] p-3">
                        <div className="text-[11px] font-semibold text-[#535C57]">Plus haut</div>
                        <div className="mt-0.5 font-mono text-lg font-extrabold text-[#535C57] tabular-nums">
                          {formatCAD(analytics.maxPrice)}
                        </div>
                        <div className="text-[10px] text-[#7F8782]">dans la fenêtre</div>
                      </div>
                      <div className="rounded-xl bg-[#FFF6F2] border border-[#F2C3B5] p-3">
                        <div className="text-[11px] font-semibold text-[#B83B19]">Prix régulier</div>
                        <div className="mt-0.5 font-mono text-lg font-extrabold text-[#D94E28] tabular-nums">
                          {effectiveRegularPrice ? formatCAD(effectiveRegularPrice) : "—"}
                        </div>
                        <div className="text-[10px] text-[#7F8782]">
                          {analytics.percentVsRegular !== null && analytics.percentVsRegular < 0
                            ? `-${Math.abs(analytics.percentVsRegular)} % d'économie`
                            : "non déclaré"}
                        </div>
                      </div>
                    </div>

                    {/* Keepa-style Step Chart */}
                    <div className="rounded-xl bg-[#FAF8F4] border border-[#EFEAE0] p-3.5">
                      <PriceChart
                        history={analytics.history}
                        medianPrice={analytics.medianPrice}
                        currentPrice={analytics.currentPrice}
                        regularPrice={effectiveRegularPrice}
                        variant="step"
                      />
                    </div>

                    {/* Detailed Verified Observations Table */}
                    <div className="rounded-xl border border-[#E5DFD3] bg-white overflow-hidden">
                      <div className="flex items-center justify-between bg-[#F7F5F0] px-3.5 py-2 border-b border-[#E5DFD3]">
                        <span className="text-xs font-extrabold text-[#181C1A]">
                          Journal des relevés vérifiés ({analytics.history.length})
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
                              <th className="px-3.5 py-2 text-right">Prix</th>
                              <th className="px-3.5 py-2 text-right">Écart vs actuel</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-[#EFEAE0]">
                            {[...analytics.history].reverse().map((pt, idx) => {
                              const diff =
                                analytics.currentPrice !== null
                                  ? Math.round((pt.price - analytics.currentPrice) * 100) / 100
                                  : null;
                              return (
                                <tr key={`${pt.date}-${idx}`} className="hover:bg-[#FAF8F4]">
                                  <td className="px-3.5 py-2 font-medium text-[#535C57]">
                                    {pt.label}
                                  </td>
                                  <td className="px-3.5 py-2 font-semibold text-[#181C1A]">
                                    {pt.merchant}
                                  </td>
                                  <td className="px-3.5 py-2 text-right font-mono font-bold text-[#114B3C]">
                                    {formatCAD(pt.price)}
                                  </td>
                                  <td className="px-3.5 py-2 text-right font-mono">
                                    {diff === null || Math.abs(diff) < 0.01 ? (
                                      <span className="text-[#7F8782]">=</span>
                                    ) : diff > 0 ? (
                                      <span className="text-[#114B3C]">+{formatCAD(diff)}</span>
                                    ) : (
                                      <span className="text-[#D94E28]">{formatCAD(diff)}</span>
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
                    {analytics.dataSourceMode === "verified" ? (
                      <>
                        <strong>Historique multi-semaines vérifié</strong> (
                        {analytics.realSnapshotCount} relevés concordants dans votre base
                        CirculaireQC).
                      </>
                    ) : analytics.dataSourceMode === "market_snapshot" ? (
                      <>
                        <strong>Analyse en direct du marché QC</strong> : basée sur les circulaires
                        actifs et le tarif régulier observé ({analytics.realSnapshotCount} relevé
                        {analytics.realSnapshotCount > 1 ? "s" : ""} exact
                        {analytics.realSnapshotCount > 1 ? "s" : ""} archivé
                        {analytics.realSnapshotCount > 1 ? "s" : ""} — la courbe s&apos;enrichit
                        automatiquement chaque jeudi).
                      </>
                    ) : (
                      <>
                        <strong>Historique en démarrage</strong> : aucune donnée fabriquée — seul le
                        prix vérifié de cette semaine est affiché jusqu&apos;aux prochains relevés
                        hebdomadaires.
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
            const effectiveScore =
              analytics?.dealScore ?? Math.round(estimateQuickDealScore10(item) * 10);
            const isGreatStockUp = effectiveScore >= 75 && (advice.freezable || Boolean(advice.pantryMonths));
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
