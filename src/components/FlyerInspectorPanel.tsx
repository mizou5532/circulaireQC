"use client";

import { useEffect, useMemo, useState } from "react";
import {
  BarChart3,
  Check,
  Clock,
  ExternalLink,
  Loader2,
  Plus,
  Scale,
  Star,
  Store,
  X,
} from "lucide-react";
import { getClientCache, setClientCache } from "@/lib/client-cache";
import { isPriceMatchEligible, isUnpricedItem } from "@/lib/item-actions";
import { resolveOfferTiming } from "@/lib/offer-timing";
import { estimateQuickDealScore10, formatCAD } from "@/lib/pricing";
import { analyzeProductAnatomy } from "@/lib/product-anatomy";
import { getFoodEmoji } from "@/lib/search-taxonomy";
import type {
  ComparableOffer,
  FlyerItem,
  ProductAnalyticsResponse,
} from "@/lib/types";

interface FlyerInspectorPanelProps {
  item: FlyerItem | null;
  postalCode: string;
  priceMatchStore: string;
  isInList: (flyerItemId: number) => boolean;
  isWatched: (name: string) => boolean;
  onAddToList: (item: FlyerItem, options?: { isPriceMatch?: boolean }) => void;
  onRemoveFromListByFlyerItemId: (flyerItemId: number) => void;
  onAddComparableToList?: (offer: ComparableOffer, options?: { isPriceMatch?: boolean }) => void;
  onToggleWatch: (item: FlyerItem, targetPrice: number | null) => void;
  onOpenFullModal: (item: FlyerItem) => void;
  onClearSelection?: () => void;
}

function timingPillTone(tone: "emerald" | "amber" | "purple" | "red" | "slate"): string {
  switch (tone) {
    case "emerald":
      return "bg-[#E6F2EE] text-[#114B3C] border-[#B6DDD0]";
    case "amber":
      return "bg-[#FDF4E3] text-[#8F5D0B] border-[#ECD5A6]";
    case "purple":
      return "bg-[#F3E8FF] text-[#6B21A8] border-[#D8B4FE]";
    case "red":
      return "bg-[#FEE2E2] text-[#991B1B] border-[#FCA5A5]";
    default:
      return "bg-[#F4F1EA] text-[#535C57] border-[#E5DFD3]";
  }
}

export function FlyerInspectorPanel({
  item,
  postalCode,
  priceMatchStore,
  isInList,
  isWatched,
  onAddToList,
  onRemoveFromListByFlyerItemId,
  onAddComparableToList,
  onToggleWatch,
  onOpenFullModal,
  onClearSelection,
}: FlyerInspectorPanelProps) {
  const [tick, setTick] = useState(0);
  const [imgFailed, setImgFailed] = useState(false);
  void tick;

  const requestKey = item ? `analytics:v3:${item.id}:${postalCode}:90d` : "";
  const cachedAnalytics = requestKey
    ? getClientCache<ProductAnalyticsResponse>(requestKey)
    : undefined;
  const loading = Boolean(item && cachedAnalytics === undefined);

  useEffect(() => {
    if (!item || !requestKey) return;
    if (getClientCache<ProductAnalyticsResponse>(requestKey) !== undefined) return;
    let cancelled = false;

    const params = new URLSearchParams({
      name: item.name,
      merchant: item.merchant,
      postalCode,
      range: "90d",
      flyerItemId: String(item.id),
    });
    if (item.price !== null) params.set("price", String(item.price));
    if (item.originalPrice !== null) params.set("originalPrice", String(item.originalPrice));
    if (item.brand) params.set("brand", item.brand);
    if (item.description) params.set("description", item.description);
    if (item.saleStory) params.set("saleStory", item.saleStory);
    if (item.postPriceText) params.set("postPriceText", item.postPriceText);
    if (item.isRebateOnly) params.set("isRebateOnly", "1");

    fetch(`/api/analytics?${params.toString()}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((data: ProductAnalyticsResponse | null) => {
        if (!cancelled && data) {
          setClientCache(requestKey, data, 15 * 60 * 1000);
          setTick((t) => t + 1);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setTick((t) => t + 1);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [item, postalCode, requestKey]);

  const anatomy = useMemo(() => (item ? analyzeProductAnatomy(item) : null), [item]);
  const timing = useMemo(() => (item ? resolveOfferTiming(item) : null), [item]);

  if (!item || !anatomy || !timing) {
    return (
      <div className="p-6 text-center space-y-3 text-[#535C57]">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-[#F3FAF7] border border-[#D4E6DF] text-[#114B3C]">
          <BarChart3 className="h-6 w-6" />
        </div>
        <div className="space-y-1">
          <h3 className="text-sm font-extrabold text-[#181C1A]">
            Inspecteur produit prêt
          </h3>
          <p className="text-xs leading-relaxed">
            Clique sur n&apos;importe quel produit dans le circulaire pour voir sa note, son format
            détaillé et ses prix chez les concurrents <strong>sans cacher la page</strong>.
          </p>
        </div>
      </div>
    );
  }

  const inList = isInList(item.id);
  const watched = isWatched(item.name);
  const quickScore = estimateQuickDealScore10(item);
  const displayScore = cachedAnalytics?.dealScore10 ?? quickScore;
  const pmEligible = isPriceMatchEligible(item, priceMatchStore);
  const unpriced = isUnpricedItem(item);

  // Filter comparables to hide expired limited-day offers automatically
  const activeComparables = (cachedAnalytics?.comparables ?? [])
    .map((c) => ({ offer: c, timing: resolveOfferTiming(c) }))
    .filter((entry) => !entry.timing.isExpired)
    .slice(0, 6);

  // Compute gauge position (0 = lowest/best, 100 = highest)
  let gaugePct: number | null = null;
  if (
    cachedAnalytics &&
    cachedAnalytics.currentPrice !== null &&
    cachedAnalytics.minPrice !== null &&
    cachedAnalytics.maxPrice !== null &&
    cachedAnalytics.maxPrice > cachedAnalytics.minPrice
  ) {
    const raw =
      ((cachedAnalytics.currentPrice - cachedAnalytics.minPrice) /
        (cachedAnalytics.maxPrice - cachedAnalytics.minPrice)) *
      100;
    gaugePct = Math.max(4, Math.min(96, Math.round(raw)));
  }

  return (
    <div className="p-3.5 space-y-3.5 text-xs">
      {/* Header + Photo + Score */}
      <div className="flex items-start gap-3">
        <div className="qc-keep-light h-16 w-16 rounded-xl border border-[#E5DFD3] bg-white p-1.5 flex items-center justify-center shrink-0">
          {item.cutoutImageUrl && !imgFailed ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={item.cutoutImageUrl}
              alt={item.name}
              onError={() => setImgFailed(true)}
              className="max-h-full max-w-full object-contain"
            />
          ) : (
            <span className="text-2xl">{getFoodEmoji(item.name, item.aisle)}</span>
          )}
        </div>

        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex items-center justify-between gap-1">
            <span
              className={`inline-flex items-center rounded-md px-2 py-0.5 font-mono text-[11px] font-extrabold ${
                displayScore >= 8
                  ? "bg-[#114B3C] text-white"
                  : displayScore >= 6.8
                    ? "bg-[#E6F2EE] text-[#114B3C]"
                    : "bg-[#F4F1EA] text-[#535C57]"
              }`}
            >
              {displayScore >= 8 ? "🔥 " : ""}
              {displayScore.toFixed(1).replace(".", ",")}/10
            </span>

            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() =>
                  onToggleWatch(
                    item,
                    item.price !== null ? Math.round(item.price * 0.95 * 100) / 100 : null
                  )
                }
                aria-label={watched ? "Déjà suivi dans Mes Favoris" : "Suivre dans Mes Favoris"}
                className={`inline-flex items-center gap-1 rounded-lg border px-2 py-0.5 text-[11px] font-bold transition cursor-pointer ${
                  watched
                    ? "border-[#ECD5A6] bg-[#FDF4E3] text-[#8F5D0B]"
                    : "border-[#E5DFD3] bg-[#FAF8F4] text-[#535C57] hover:border-[#114B3C] hover:text-[#114B3C]"
                }`}
                title="Ajouter / suivre dans ⭐ Mes Favoris"
              >
                <Star className={`h-3 w-3 ${watched ? "fill-current" : ""}`} />
                {watched ? "Suivi" : "Suivre"}
              </button>
              {onClearSelection && (
                <button
                  type="button"
                  onClick={onClearSelection}
                  className="rounded-lg p-1 text-[#7F8782] hover:bg-[#EFEAE0] cursor-pointer"
                  aria-label="Fermer l'inspecteur"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          </div>

          <h3 className="font-extrabold text-[13px] text-[#181C1A] leading-snug line-clamp-2">
            {anatomy.cleanName}
          </h3>

          <div className="flex flex-wrap items-baseline gap-1.5">
            <span className="font-mono text-lg font-black text-[#D94E28] tabular-nums leading-none">
              {item.priceDisplay}
            </span>
            {item.originalPrice && item.price && item.originalPrice > item.price && (
              <span className="font-mono text-[11px] text-[#7F8782] line-through tabular-nums">
                {formatCAD(item.originalPrice)}
              </span>
            )}
          </div>
        </div>
      </div>

      {/* Temporal Status & Limited-Day Special Badge */}
      <div
        className={`flex items-start gap-2 rounded-xl border px-2.5 py-2 ${timingPillTone(
          timing.tone
        )}`}
      >
        <Clock className="h-3.5 w-3.5 shrink-0 mt-0.5" />
        <div className="min-w-0">
          <div className="font-extrabold text-[11px] leading-tight">{timing.shortBadge}</div>
          <div className="text-[10px] opacity-85 mt-0.5 leading-snug">{timing.detailLabel}</div>
        </div>
      </div>

      {/* Structured Product Anatomy Pills (Brand, Pack Count, Container, Unit Price, Variants) */}
      <div className="flex flex-wrap gap-1.5">
        {anatomy.brand && (
          <span className="rounded-lg border border-[#E5DFD3] bg-[#FAF8F4] px-2 py-0.5 text-[10px] font-extrabold text-[#181C1A]">
            🏷️ {anatomy.brand}
          </span>
        )}
        {anatomy.formatSummary && (
          <span className="rounded-lg border border-[#E5DFD3] bg-[#FAF8F4] px-2 py-0.5 font-mono text-[10px] font-bold text-[#535C57]">
            📦 {anatomy.formatSummary}
          </span>
        )}
        {anatomy.perContainerBadge && (
          <span className="rounded-lg bg-[#E6F2EE] border border-[#B6DDD0] px-2 py-0.5 font-mono text-[10px] font-extrabold text-[#114B3C]">
            {anatomy.perContainerBadge}
          </span>
        )}
        {anatomy.unitPriceBadge && anatomy.unitPriceBadge !== anatomy.perContainerBadge && (
          <span className="rounded-lg bg-[#F3FAF7] border border-[#D4E6DF] px-2 py-0.5 font-mono text-[10px] font-bold text-[#114B3C]">
            {anatomy.unitPriceBadge}
          </span>
        )}
        {anatomy.variants.map((v) => (
          <span
            key={v}
            className="rounded-lg bg-[#FDF4E3] border border-[#ECD5A6] px-2 py-0.5 text-[10px] font-bold text-[#8F5D0B]"
          >
            {v}
          </span>
        ))}
      </div>

      {/* Primary Quick Actions */}
      <div className="grid grid-cols-2 gap-2">
        <button
          type="button"
          onClick={() => {
            if (inList) {
              onRemoveFromListByFlyerItemId(item.id);
            } else {
              onAddToList(item);
            }
          }}
          className={`inline-flex items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-extrabold transition cursor-pointer ${
            inList
              ? "bg-[#E6F2EE] text-[#114B3C] border border-[#B6DDD0]"
              : "bg-[#114B3C] text-white hover:bg-[#0C392D]"
          }`}
        >
          {inList ? <Check className="h-3.5 w-3.5" /> : <Plus className="h-3.5 w-3.5" />}
          {inList ? "Dans Ma Liste" : unpriced ? "+ Rappel" : "+ Ma Liste"}
        </button>

        {pmEligible ? (
          <button
            type="button"
            onClick={() => onAddToList(item, { isPriceMatch: true })}
            className="inline-flex items-center justify-center gap-1 rounded-xl border border-[#ECD5A6] bg-[#FDF4E3] px-2.5 py-2 text-xs font-extrabold text-[#8F5D0B] hover:bg-[#F9E7C2] transition cursor-pointer"
            title={`Ajouter en preuve Imbattable chez ${priceMatchStore}`}
          >
            <Scale className="h-3.5 w-3.5" />
            Imbattable
          </button>
        ) : (
          <button
            type="button"
            onClick={() => onOpenFullModal(item)}
            className="inline-flex items-center justify-center gap-1 rounded-xl border border-[#E5DFD3] bg-[#FAF8F4] px-2.5 py-2 text-xs font-bold text-[#181C1A] hover:border-[#114B3C] transition cursor-pointer"
          >
            <BarChart3 className="h-3.5 w-3.5 text-[#114B3C]" />
            Graphique
          </button>
        )}
      </div>

      {/* 90-Day Price Gauge & Verdict */}
      {loading ? (
        <div className="rounded-xl border border-[#EFEAE0] bg-[#FAF8F4] p-3 flex items-center gap-2 text-[#535C57]">
          <Loader2 className="h-4 w-4 animate-spin text-[#114B3C] shrink-0" />
          <span>Analyse des prix et comparaison en direct…</span>
        </div>
      ) : cachedAnalytics ? (
        <>
          <div className="rounded-xl border border-[#EFEAE0] bg-[#FAF8F4] p-2.5 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="font-extrabold text-[#114B3C]">{cachedAnalytics.verdict}</span>
              {cachedAnalytics.medianPrice !== null && (
                <span className="text-[10px] font-mono text-[#535C57]">
                  Méd. {formatCAD(cachedAnalytics.medianPrice)}
                </span>
              )}
            </div>

            {gaugePct !== null && (
              <div className="space-y-1">
                <div
                  className="relative h-2 rounded-full"
                  style={{
                    background:
                      "linear-gradient(90deg, #16A34A 0%, #16A34A 32%, #EAB308 58%, #DC2626 100%)",
                  }}
                >
                  <div
                    className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 h-3.5 w-3.5 rounded-full bg-white border-2 border-[#181C1A] shadow"
                    style={{ left: `${gaugePct}%` }}
                  />
                </div>
                <div className="flex justify-between text-[10px] font-mono text-[#7F8782]">
                  <span>Bas {formatCAD(cachedAnalytics.minPrice)}</span>
                  <span>Haut {formatCAD(cachedAnalytics.maxPrice)}</span>
                </div>
              </div>
            )}

            <p className="text-[11px] text-[#535C57] leading-snug">
              {cachedAnalytics.verdictSummary}
            </p>
          </div>

          {/* Live Multi-Store Comparison */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="font-extrabold text-[#181C1A] flex items-center gap-1">
                <Store className="h-3.5 w-3.5 text-[#114B3C]" />
                Ailleurs cette semaine
              </span>
              <span className="text-[10px] text-[#7F8782]">
                {activeComparables.length} offre{activeComparables.length > 1 ? "s" : ""}
              </span>
            </div>

            {activeComparables.length === 0 ? (
              <div className="rounded-xl border border-[#EFEAE0] bg-[#FAF8F4] p-2.5 text-[11px] text-[#7F8782]">
                Aucune autre bannière n&apos;annonce ce produit en spécial pour l&apos;instant.
              </div>
            ) : (
              <div className="space-y-1.5">
                {activeComparables.map(({ offer, timing: ot }, idx) => (
                  <div
                    key={`${offer.flyerId}-${offer.id}`}
                    className={`flex items-center justify-between gap-2 rounded-xl border p-2 ${
                      idx === 0
                        ? "border-[#B6DDD0] bg-[#F3FAF7]"
                        : "border-[#EFEAE0] bg-white"
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="font-extrabold text-[#181C1A] truncate">
                          {offer.merchant}
                        </span>
                        {ot.isUpcoming && (
                          <span className="rounded bg-[#F3E8FF] px-1.5 py-0.2 text-[9px] font-bold text-[#6B21A8]">
                            {ot.shortBadge}
                          </span>
                        )}
                        {ot.isLimitedDays && !ot.isUpcoming && (
                          <span className="rounded bg-[#FDF4E3] px-1.5 py-0.2 text-[9px] font-bold text-[#8F5D0B]">
                            {ot.shortBadge}
                          </span>
                        )}
                      </div>
                      <div className="text-[10px] text-[#535C57] truncate">
                        {[offer.formatLabel, offer.unitInfo?.perContainerBadge ?? offer.unitInfo?.displayBadge]
                          .filter(Boolean)
                          .join(" · ") || offer.name}
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <span className="font-mono font-black text-[#D94E28] tabular-nums">
                        {offer.priceDisplay}
                      </span>
                      {onAddComparableToList && (
                        <button
                          type="button"
                          onClick={() => onAddComparableToList(offer)}
                          className="rounded-lg bg-[#114B3C] p-1 text-white hover:bg-[#0C392D] cursor-pointer"
                          title={`Ajouter l'offre ${offer.merchant} à Ma Liste`}
                          aria-label={`Ajouter l'offre ${offer.merchant} à Ma Liste`}
                        >
                          <Plus className="h-3 w-3" />
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </>
      ) : null}

      {/* Deep Analytics Modal Link */}
      <button
        type="button"
        onClick={() => onOpenFullModal(item)}
        className="w-full inline-flex items-center justify-center gap-1.5 rounded-xl border border-[#D4E6DF] bg-[#F3FAF7] px-3 py-2 text-xs font-extrabold text-[#114B3C] hover:bg-[#114B3C] hover:text-white transition cursor-pointer"
      >
        <ExternalLink className="h-3.5 w-3.5" />
        Analyse complète (courbe &amp; StatCan QC)
      </button>
    </div>
  );
}
