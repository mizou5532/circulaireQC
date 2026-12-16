"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { defaultFavoriteTarget } from "@/lib/item-actions";
import { useResettableState } from "@/lib/use-resettable-state";
import {
  MapPin,
  AlertTriangle,
  ArrowRight,
  ArrowUpDown,
  Award,
  BookOpen,
  Check,
  ChevronDown,
  ChevronUp,
  Coffee,
  Flame,
  Gift,
  Heart,
  HelpCircle,
  Leaf,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Star,
  Trophy,
  Utensils,
  X,
} from "lucide-react";
import { selectAlertMatches } from "@/lib/alert-matching";
import type { DefaultPromosSortId } from "@/lib/appearance";
import { offerPeekFromFlyerItem, type OfferPeek } from "@/lib/offer-navigation";
import { getClientCache, getStaleClientCache } from "@/lib/client-cache";
import { fetchPromosReport, promosCacheKey, storePromosReport } from "@/lib/promos-prefetch";
import { isHalalBadgedDeal } from "@/lib/deal-filters";
import { resolveFavoriteComparisonPlan } from "@/lib/favorite-filters";
import { classifyFlyerSchedule, resolveOfferTiming } from "@/lib/offer-timing";
import { analyzeProductAnatomy, cleanProductTitle } from "@/lib/product-anatomy";
import { merchantCanonicalKey } from "@/lib/product-matcher";
import type {
  BannerPromoRank,
  PromoDealItem,
  WeeklyPromosResponse,
} from "@/lib/promos-engine";
import {
  buildBannerDuel,
  buildPromosHeadline,
  comparePromoDealsByScore,
  CORE_BANNER_ORDER,
  countPromosByBanner,
  countPromosByTiming,
  filterPromosReport,
  matchesPromoTiming,
  totalsFromLeaderboard,
} from "@/lib/promos-view";
import { getFoodEmoji, resolveHighResBannerLogo } from "@/lib/search-taxonomy";
import {
  adaptWeightTextInSentence,
  formatCAD,
  formatUnitBadge,
  searchTextMatches,
} from "@/lib/pricing";
import { useProgressiveList } from "@/lib/progressive-list";
import { readPromosSort, writePromosSort } from "@/lib/compare-prefs";
import type {
  FavoriteMerchant,
  FavoriteProduct,
  FlyerItem,
  FlyerSummary,
  OfferTimingFilter,
  WeightDisplayUnit,
} from "@/lib/types";
import { WeightUnitToggle } from "./WeightUnitToggle";

export type PromosAspectTab =
  | "surprises"
  | "page1"
  | "proteines"
  | "fruits_legumes"
  | "essentiels"
  | "boissons_collations"
  | "fidelite_eclair"
  | "duel";

type AspectTab = PromosAspectTab;

interface PromosViewProps {
  postalCode: string;
  defaultHalal: boolean;
  defaultTimingFilter?: OfferTimingFilter;
  defaultSort?: DefaultPromosSortId;
  initialAspect?: PromosAspectTab;
  aspectResetKey?: number;
  weightUnit?: WeightDisplayUnit;
  onChangeWeightUnit?: (unit: WeightDisplayUnit) => void;
  favoriteMerchants: FavoriteMerchant[];
  favoriteProducts?: FavoriteProduct[];
  flyers?: FlyerSummary[];
  isInList: (flyerItemId: number) => boolean;
  isWatched?: (name: string) => boolean;
  /** V4.3 : ouvre le circulaire exactement à l'endroit où l'aubaine est affichée */
  onOpenInFlyer?: (offer: OfferPeek) => void;
  onSelectItem: (item: FlyerItem) => void;
  onAddToList: (item: FlyerItem) => void;
  onToggleWatch?: (item: FlyerItem, targetPrice: number | null) => void;
  onOpenFlyer?: (flyer: FlyerSummary) => void;
  onNavigateToFavorites?: () => void;
}

const ASPECT_TABS: Array<{ id: AspectTab; label: string; emoji: string }> = [
  { id: "surprises", label: "Vue d'ensemble", emoji: "🔥" },
  { id: "page1", label: "Vedettes Page 1", emoji: "⭐" },
  { id: "proteines", label: "Viandes & protéines", emoji: "🥩" },
  { id: "fruits_legumes", label: "Fruits & légumes", emoji: "🥬" },
  { id: "essentiels", label: "Essentiels & laitiers", emoji: "🧈" },
  { id: "boissons_collations", label: "Boissons & collations", emoji: "🥤" },
  { id: "fidelite_eclair", label: "Points & éclair", emoji: "🎁" },
  { id: "duel", label: "Duel bannières", emoji: "🏆" },
];

const CORE_SPOTLIGHT_ORDER = CORE_BANNER_ORDER;

/** Nouvelles tentatives automatiques quand un circulaire n'a pas répondu. */
const MAX_AUTO_RETRIES = 3;

// Dernier rapport reçu par secteur : reste affiché si le cache expire pendant la visite.
const lastPromosByKey = new Map<string, WeeklyPromosResponse>();
function rememberPromos(key: string, payload: WeeklyPromosResponse): void {
  lastPromosByKey.delete(key);
  lastPromosByKey.set(key, payload);
  if (lastPromosByKey.size > 6) {
    const oldest = lastPromosByKey.keys().next().value;
    if (oldest) lastPromosByKey.delete(oldest);
  }
}

/** Sous-titre de la sélection : il décrit le tri réellement appliqué. */
const SORT_SUBTITLES: Record<DefaultPromosSortId, string> = {
  score:
    "Classé par note /10 (prix au 100 g, spéciaux Page 1 et repères québécois), records historiques en départage.",
  discount: "Classé par rabais, du plus grand au plus petit (note /10 en départage).",
  price: "Classé par prix, du plus bas au plus élevé (note /10 en départage).",
  unit: "Classé par prix au 100 g ou au 100 ml, du plus bas au plus élevé ; les offres sans prix unitaire viennent après.",
};

function PodiumDealCard({
  item,
  rank,
  weightUnit = "100g",
  inList,
  watched,
  onSelect,
  onAdd,
  onToggleWatch,
  onOpenFlyer,
}: {
  item: PromoDealItem;
  rank: 1 | 2 | 3;
  weightUnit?: WeightDisplayUnit;
  inList: boolean;
  watched: boolean;
  onSelect: () => void;
  onAdd: () => void;
  onToggleWatch?: () => void;
  onOpenFlyer?: () => void;
}) {
  const medalStyle =
    rank === 1
      ? "bg-[#B87A14] text-white"
      : rank === 2
        ? "bg-[#114B3C] text-white"
        : "bg-[#D94E28] text-white";
  const timing = resolveOfferTiming({
    validFrom: item.validFrom,
    validTo: item.validTo,
    saleStory: item.saleStory,
    description: item.description,
    name: item.name,
  });
  const showTiming =
    timing.isLimitedDays || timing.status === "ending_soon" || timing.isUpcoming;
  const formattedUnitBadge = formatUnitBadge(item.unitInfo, weightUnit);

  return (
    <div
      onClick={onSelect}
      className="qc-card qc-card-interactive group flex gap-3.5 p-3.5 bg-white cursor-pointer"
    >
      <div className="qc-keep-light relative flex h-24 w-24 shrink-0 items-center justify-center rounded-xl bg-[#FAF8F4] border border-[#EFEAE0] p-2">
        {item.cutoutImageUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={item.cutoutImageUrl}
            alt={item.name}
            loading="lazy"
            className="max-h-full max-w-full object-contain transition duration-200 group-hover:scale-105"
          />
        ) : (
          <span className="text-3xl">{getFoodEmoji(item.name, item.aisle)}</span>
        )}
        <span
          className={`absolute -top-2 -left-2 flex h-6 min-w-6 items-center justify-center rounded-full px-1.5 font-mono text-[11px] font-black shadow ${medalStyle}`}
        >
          #{rank}
        </span>
      </div>

      <div className="flex-1 min-w-0 flex flex-col justify-between gap-1.5">
        <div>
          <div className="flex items-center justify-between gap-1.5">
            <div className="flex items-center gap-1.5 min-w-0">
              {item.merchantLogo && (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  loading="lazy"
                  decoding="async"
                  src={item.merchantLogo}
                  alt={item.merchant}
                  className="h-4 max-w-[54px] object-contain shrink-0"
                />
              )}
              <span className="text-[11px] font-bold text-[#535C57] truncate">
                {item.merchant}
              </span>
              {item.isFrontPage && (
                <span className="rounded bg-[#FEF3C7] px-1.5 py-0.2 text-[9px] font-extrabold text-[#92400E] shrink-0">
                  Page 1
                </span>
              )}
              {isHalalBadgedDeal(item) && (
                <span className="rounded bg-[#114B3C] px-1.5 py-0.2 text-[9px] font-extrabold text-white shrink-0">
                  🌙 Halal
                </span>
              )}
            </div>
            <span className="rounded-md bg-[#114B3C] px-1.5 py-0.5 font-mono text-[10px] font-extrabold text-white shrink-0">
              {item.quickScore10.toFixed(1).replace(".", ",")}/10
            </span>
          </div>

          <h3 className="font-extrabold text-sm text-[#181C1A] line-clamp-2 leading-snug mt-1">
            {cleanProductTitle(item.name)}
          </h3>
          <div className="mt-0.5 flex flex-wrap items-center gap-1">
            {showTiming && (
              <span
                title={timing.detailLabel}
                className={`inline-flex items-center rounded px-1.5 py-0.5 text-[9px] font-extrabold border ${
                  timing.isUpcoming
                    ? "bg-[#F3EEFF] border-[#D7C4FF] text-[#6D28D9]"
                    : "bg-[#FDF4E3] border-[#ECD5A6] text-[#9A5B04]"
                }`}
              >
                {timing.shortBadge}
              </span>
            )}
            <p className="text-[11px] text-[#114B3C] font-semibold line-clamp-1">
              {adaptWeightTextInSentence(item.surpriseReason, weightUnit)}
            </p>
          </div>
        </div>

        <div className="flex items-end justify-between gap-2 pt-1">
          <div className="min-w-0">
            <div className="flex items-baseline gap-1.5">
              <span className="font-mono text-lg font-black text-[#D94E28] tabular-nums leading-none">
                {item.priceDisplay}
              </span>
              {item.originalPrice && item.price && item.originalPrice > item.price && (
                <span className="font-mono text-[11px] text-[#7F8782] line-through tabular-nums">
                  {formatCAD(item.originalPrice)}
                </span>
              )}
            </div>
            {(item.unitInfo?.perContainerBadge || formattedUnitBadge || item.formatLabel) && (
              <div className="text-[10px] font-mono font-semibold text-[#535C57] mt-0.5 truncate">
                {[
                  item.formatLabel,
                  item.unitInfo?.perContainerBadge,
                  formattedUnitBadge,
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </div>
            )}
          </div>

          <div className="flex items-center gap-1 shrink-0">
            {onOpenFlyer && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onOpenFlyer();
                }}
                className="rounded-xl border border-[#E5DFD3] bg-[#FAF8F4] p-1.5 text-[#114B3C] hover:border-[#114B3C] hover:bg-[#F3FAF7] transition cursor-pointer"
                aria-label={`Voir ${item.name} dans le circulaire ${item.merchant}`}
                title={`Voir dans le circulaire ${item.merchant}`}
              >
                <MapPin className="h-3.5 w-3.5" />
              </button>
            )}
            {onToggleWatch && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onToggleWatch();
                }}
                className={`rounded-xl border p-1.5 transition cursor-pointer ${
                  watched
                    ? "border-[#B87A14] bg-[#FDF4E3] text-[#B87A14]"
                    : "border-[#E5DFD3] bg-[#FAF8F4] text-[#7F8782] hover:border-[#B87A14] hover:text-[#B87A14]"
                }`}
                aria-label={watched ? `Retirer ${item.name} des favoris` : `Suivre ${item.name} dans mes favoris`}
                title={watched ? "Suivi dans Mes Favoris" : "Suivre dans Mes Favoris"}
              >
                <Star className={`h-3.5 w-3.5 ${watched ? "fill-current" : ""}`} />
              </button>
            )}
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onAdd();
              }}
              className={`shrink-0 inline-flex items-center gap-1 rounded-xl px-2.5 py-1.5 text-xs font-bold transition cursor-pointer ${
                inList
                  ? "bg-[#E6F2EE] text-[#114B3C] border border-[#B6DDD0]"
                  : "bg-[#114B3C] text-white hover:bg-[#0C392D]"
              }`}
            >
              {inList ? <Check className="h-3.5 w-3.5" /> : <Plus className="h-3.5 w-3.5" />}
              {inList ? "Ajouté" : "Liste"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

function PromoDealCard({
  item,
  weightUnit = "100g",
  inList,
  watched,
  onSelect,
  onAdd,
  onToggleWatch,
  onOpenFlyer,
}: {
  item: PromoDealItem;
  weightUnit?: WeightDisplayUnit;
  inList: boolean;
  watched: boolean;
  onSelect: () => void;
  onAdd: () => void;
  onToggleWatch?: () => void;
  onOpenFlyer?: () => void;
}) {
  const topTrap = item.trapWarnings?.[0];
  const timing = resolveOfferTiming({
    validFrom: item.validFrom,
    validTo: item.validTo,
    saleStory: item.saleStory,
    description: item.description,
    name: item.name,
  });
  const anatomy = analyzeProductAnatomy(item);
  const formattedUnitBadge = formatUnitBadge(item.unitInfo, weightUnit);
  const showTiming =
    timing.isLimitedDays || timing.status === "ending_soon" || timing.isUpcoming;

  return (
    <div
      onClick={onSelect}
      className="qc-card qc-card-interactive group flex flex-col overflow-hidden cursor-pointer bg-white"
    >
      {/* Image Stage */}
      <div className="qc-keep-light relative flex h-34 w-full items-center justify-center bg-[#FAF8F4] border-b border-[#EFEAE0] p-3">
        {item.cutoutImageUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={item.cutoutImageUrl}
            alt={item.name}
            loading="lazy"
            className="max-h-full max-w-full object-contain transition duration-200 group-hover:scale-105"
          />
        ) : (
          <span className="text-4xl">{getFoodEmoji(item.name, item.aisle)}</span>
        )}

        {/* Top-left Surprise Pill */}
        <span
          className={`absolute top-2 left-2 rounded-full px-2 py-0.5 text-[10px] font-extrabold shadow-xs ${
            item.isHistoricalLow
              ? "bg-[#114B3C] text-white"
              : item.discountPercent && item.discountPercent >= 40
                ? "bg-[#D94E28] text-white"
                : item.isFrontPage
                  ? "bg-[#92400E] text-white"
                  : "bg-[#B87A14] text-white"
          }`}
        >
          {item.surpriseTag}
        </span>

        {/* Top-right Official Banner Badge */}
        <div className="absolute top-2 right-2 flex items-center gap-1 rounded-lg border border-[#E5DFD3] bg-white/95 px-1.5 py-1 shadow-xs max-w-[96px]">
          {item.merchantLogo ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              loading="lazy"
              decoding="async"
              src={item.merchantLogo}
              alt={item.merchant}
              className="h-4 max-w-[64px] object-contain"
            />
          ) : (
            <span className="text-[10px] font-extrabold text-[#181C1A] truncate">
              {item.merchant}
            </span>
          )}
        </div>

        {/* Bottom-left Score /10 + Page indicator */}
        <div className="absolute bottom-2 left-2 flex items-center gap-1">
          <span className="rounded-md bg-black/75 px-1.5 py-0.5 font-mono text-[10px] font-extrabold text-white">
            {item.quickScore10.toFixed(1).replace(".", ",")}/10
          </span>
          {item.pageNumber && (
            <span className="rounded-md bg-white/95 border border-[#E5DFD3] px-1.5 py-0.5 font-mono text-[9px] font-bold text-[#535C57]">
              P.{item.pageNumber}
            </span>
          )}
          {isHalalBadgedDeal(item) && (
            <span className="rounded-md bg-[#114B3C] px-1.5 py-0.5 text-[9px] font-extrabold text-white">
              🌙 Halal
            </span>
          )}
        </div>

        {item.seasonBadge && (
          <span className="absolute bottom-2 right-2 rounded-full bg-white/95 border border-[#E5DFD3] px-2 py-0.5 text-[9px] font-bold text-[#114B3C]">
            {item.seasonBadge}
          </span>
        )}
      </div>

      {/* Card Body */}
      <div className="p-3.5 flex flex-col gap-2 flex-1">
        <div>
          <div className="flex flex-wrap items-center gap-1 text-[10px] font-bold uppercase tracking-wide text-[#7F8782]">
            <span className="truncate">
              {item.merchant} · {item.aisle}
            </span>
            {anatomy.brand && (
              <span className="rounded bg-[#F4F1EA] px-1.5 py-0.2 normal-case text-[#181C1A]">
                {anatomy.brand}
              </span>
            )}
          </div>
          <h4 className="font-extrabold text-xs sm:text-sm text-[#181C1A] line-clamp-2 leading-snug mt-0.5">
            {anatomy.cleanName}
          </h4>
        </div>

        <p className="text-[11px] font-medium text-[#114B3C] leading-snug line-clamp-2">
          {adaptWeightTextInSentence(item.surpriseReason, weightUnit)}
        </p>

        {(showTiming || topTrap) && (
          <div className="flex flex-wrap items-center gap-1">
            {showTiming && (
              <span
                title={timing.detailLabel}
                className={`inline-flex items-center rounded-md border px-1.5 py-0.5 text-[10px] font-extrabold ${
                  timing.isUpcoming
                    ? "bg-[#F3EEFF] border-[#D7C4FF] text-[#6D28D9]"
                    : "bg-[#FDF4E3] border-[#ECD5A6] text-[#9A5B04]"
                }`}
              >
                {timing.shortBadge}
              </span>
            )}
            {topTrap && (
              <div className="inline-flex items-center gap-1 text-[10px] font-bold text-[#8F5D0B] bg-[#FDF4E3] border border-[#ECD5A6] rounded-md px-2 py-0.5 w-fit max-w-full">
                <AlertTriangle className="h-3 w-3 shrink-0" />
                <span className="truncate">{topTrap.badge}</span>
              </div>
            )}
          </div>
        )}

        {/* Price + $/100g + Quick Add + Watch */}
        <div className="mt-auto pt-2 flex items-end justify-between gap-2 border-t border-[#EFEAE0]">
          <div className="min-w-0">
            <div className="flex items-baseline gap-1.5">
              <span className="font-mono text-lg font-black text-[#D94E28] tabular-nums leading-none">
                {item.priceDisplay}
              </span>
              {item.originalPrice && item.price && item.originalPrice > item.price && (
                <span className="font-mono text-[11px] text-[#7F8782] line-through tabular-nums">
                  {formatCAD(item.originalPrice)}
                </span>
              )}
            </div>
            {(item.unitInfo?.perContainerBadge || formattedUnitBadge || item.formatLabel) && (
              <div className="text-[10px] font-mono font-semibold text-[#535C57] mt-0.5 truncate">
                {[
                  item.formatLabel ?? anatomy.formatSummary,
                  item.unitInfo?.perContainerBadge,
                  formattedUnitBadge
                    ? `${item.unitInfo?.isEstimated && !formattedUnitBadge.includes("–") ? "~" : ""}${formattedUnitBadge}`
                    : null,
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </div>
            )}
          </div>

          <div className="flex items-center gap-1 shrink-0">
            {onOpenFlyer && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onOpenFlyer();
                }}
                className="rounded-xl border border-[#E5DFD3] bg-[#FAF8F4] p-1.5 text-[#114B3C] hover:border-[#114B3C] hover:bg-[#F3FAF7] transition cursor-pointer"
                aria-label={`Voir ${item.name} dans le circulaire ${item.merchant}`}
                title={`Voir dans le circulaire ${item.merchant}`}
              >
                <MapPin className="h-3.5 w-3.5" />
              </button>
            )}
            {onToggleWatch && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onToggleWatch();
                }}
                className={`rounded-xl border p-1.5 transition cursor-pointer ${
                  watched
                    ? "border-[#B87A14] bg-[#FDF4E3] text-[#B87A14]"
                    : "border-[#E5DFD3] bg-[#FAF8F4] text-[#7F8782] hover:border-[#B87A14] hover:text-[#B87A14]"
                }`}
                aria-label={watched ? `Retirer ${item.name} des favoris` : `Suivre ${item.name} dans mes favoris`}
                title={watched ? "Suivi dans Mes Favoris" : "Suivre dans Mes Favoris"}
              >
                <Star className={`h-3.5 w-3.5 ${watched ? "fill-current" : ""}`} />
              </button>
            )}
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onAdd();
              }}
              className={`shrink-0 inline-flex items-center gap-1 rounded-xl px-2.5 py-1.5 text-xs font-bold transition cursor-pointer ${
                inList
                  ? "bg-[#E6F2EE] text-[#114B3C] border border-[#B6DDD0]"
                  : "bg-[#114B3C] text-white hover:bg-[#0C392D]"
              }`}
              aria-label={inList ? "Déjà dans ta liste" : `Ajouter ${item.name} à la liste`}
            >
              {inList ? <Check className="h-3.5 w-3.5" /> : <Plus className="h-3.5 w-3.5" />}
              {inList ? "Ajouté" : "Liste"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

export function PromosView({
  postalCode,
  defaultHalal,
  defaultTimingFilter = "active",
  defaultSort = "score",
  initialAspect = "surprises",
  aspectResetKey = 0,
  weightUnit = "100g",
  onChangeWeightUnit,
  favoriteMerchants,
  favoriteProducts = [],
  flyers = [],
  isInList,
  isWatched,
  onSelectItem,
  onOpenInFlyer,
  onAddToList,
  onToggleWatch,
  onOpenFlyer,
  onNavigateToFavorites,
}: PromosViewProps) {
  const [aspect, setAspect] = useState<AspectTab>(initialAspect);
  const [prevAspectResetKey, setPrevAspectResetKey] = useState(aspectResetKey);
  if (prevAspectResetKey !== aspectResetKey) {
    setPrevAspectResetKey(aspectResetKey);
    setAspect(initialAspect);
  }
  const [halalOnly, setHalalOnly] = useResettableState(defaultHalal);
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const [noTrapsOnly, setNoTrapsOnly] = useState(false);
  const [timingFilter, setTimingFilter] = useResettableState<OfferTimingFilter>(defaultTimingFilter);
  const [sortBy, setSortByState] = useResettableState<DefaultPromosSortId>(defaultSort);
  // Audit 16 déc. 2026 (5.D4) : le tri choisi ici est gardé sur l'appareil et restauré au
  // rechargement complet (avant : retour silencieux au tri par défaut des Réglages).
  useEffect(() => {
    const saved = readPromosSort(defaultSort);
    if (saved !== defaultSort) setSortByState(saved);
    // Une seule restauration, au montage.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const setSortBy = (next: DefaultPromosSortId) => {
    setSortByState(next);
    writePromosSort(next);
  };
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedBanner, setSelectedBanner] = useState<string | null>(null);
  const [showHowItWorks, setShowHowItWorks] = useState(false);
  const [refreshNonce, setRefreshNonce] = useState(0);
  const [retryNonce, setRetryNonce] = useState(0);
  const [autoRetry, setAutoRetry] = useState<{ key: string; count: number }>({ key: "", count: 0 });
  const [cacheTick, setCacheTick] = useState(0);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const handledNonces = useRef({ refresh: 0, retry: 0 });

  const favNamesParam = useMemo(
    () =>
      favoritesOnly && favoriteMerchants.length > 0
        ? favoriteMerchants.map((m) => m.merchantName).join(",")
        : "",
    [favoritesOnly, favoriteMerchants]
  );

  // Audit déc. 2026 (§3.1, §7.2, §7.3) : un seul rapport par secteur ; 🌙 Halal et « Sans pièges »
  // filtrent ce même rapport sur l'appareil (instantané, toujours un sous-ensemble).
  const cacheKey = promosCacheKey(postalCode, favNamesParam);
  void cacheTick;
  // Le dernier rapport reçu reste affiché quand le cache expire : jamais d'écran vide en pleine visite.
  const data =
    getClientCache<WeeklyPromosResponse>(cacheKey) ??
    lastPromosByKey.get(cacheKey) ??
    // PERF-3 : après un rechargement, le dernier rapport gardé sur l'appareil (≤ 24 h).
    getStaleClientCache<WeeklyPromosResponse>(cacheKey) ??
    null;
  const loading = !data && !errorMsg;

  useEffect(() => {
    const forcedRefresh = refreshNonce !== handledNonces.current.refresh;
    const forcedRetry = retryNonce !== handledNonces.current.retry;
    handledNonces.current = { refresh: refreshNonce, retry: retryNonce };
    const existing = getClientCache<WeeklyPromosResponse>(cacheKey);
    // Un résultat incomplet n'est jamais gardé comme définitif : on redemande au prochain passage.
    if (existing && existing.complete !== false && !forcedRefresh && !forcedRetry) return;

    let cancelled = false;
    // PERF-4 : partage la demande déjà lancée en arrière-plan depuis l'accueil, s'il y en a une.
    fetchPromosReport(postalCode, favNamesParam, forcedRefresh)
      .then((payload) => {
        if (cancelled) return;
        // Un résultat incomplet n'est gardé qu'une minute : le prochain passage réessaie.
        storePromosReport(cacheKey, payload);
        rememberPromos(cacheKey, payload);
        setErrorMsg(null);
        setCacheTick((t) => t + 1);
      })
      .catch(() => {
        if (!cancelled) setErrorMsg("Impossible de charger les grandes promotions pour le moment.");
      });

    return () => {
      cancelled = true;
    };
  }, [cacheKey, postalCode, favNamesParam, refreshNonce, retryNonce]);

  // Résultat incomplet (un circulaire n'a pas répondu) : jusqu'à 3 nouvelles tentatives automatiques.
  const isIncomplete = data?.complete === false;
  const autoRetriesDone = autoRetry.key === cacheKey ? autoRetry.count : 0;
  const autoRetriesLeft = autoRetriesDone < MAX_AUTO_RETRIES;
  useEffect(() => {
    if (!isIncomplete || !autoRetriesLeft) return;
    const timer = setTimeout(() => {
      setAutoRetry({ key: cacheKey, count: autoRetriesDone + 1 });
      setRetryNonce((n) => n + 1);
    }, 8000 * (autoRetriesDone + 1));
    return () => clearTimeout(timer);
  }, [isIncomplete, autoRetriesLeft, autoRetriesDone, cacheKey, data?.generatedAt]);

  const view = useMemo(
    () => (data ? filterPromosReport(data, { halalOnly, noTrapsOnly }) : null),
    [data, halalOnly, noTrapsOnly]
  );

  const catalogPool = useMemo(
    () =>
      (view?.allGreatDeals?.length ?? 0) > 0
        ? (view?.allGreatDeals ?? [])
        : (view?.biggestSurprises ?? []),
    [view]
  );

  // Liste complète de l'onglet ouvert (le Duel compte le catalogue, comme le filtre par enseigne).
  const aspectSource = useMemo((): PromoDealItem[] => {
    if (!view) return [];
    switch (aspect) {
      case "page1":
        return catalogPool.filter((i) => i.isFrontPage);
      case "proteines":
        return view.proteinShocks;
      case "fruits_legumes":
        return view.produceSurprises;
      case "essentiels":
        return view.pantryDairyHits;
      case "boissons_collations":
        return view.beveragesSnacksHits ?? [];
      case "fidelite_eclair":
        return view.loyaltyAndFlash;
      default:
        return catalogPool;
    }
  }, [view, aspect, catalogPool]);

  const matchesQuery = (i: PromoDealItem): boolean => {
    const q = searchQuery.trim();
    return q.length < 2 || searchTextMatches(`${i.name} ${i.brand ?? ""} ${i.merchant} ${i.aisle}`, q);
  };
  const matchesBanner = (i: PromoDealItem): boolean =>
    !selectedBanner || i.merchant.toLowerCase() === selectedBanner.toLowerCase();

  // Audit déc. 2026 (§3.2) : chaque compteur = le nombre de cartes qu'il annonce. Les pastilles de
  // période appliquent tous les AUTRES filtres (enseigne, recherche, Halal, Sans pièges) ; une offre
  // expirée n'est comptée nulle part, donc « En cours » + « Semaine prochaine » = « Tous ».
  const timingCounts = useMemo(
    () => countPromosByTiming(aspectSource.filter((i) => matchesBanner(i) && matchesQuery(i))),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [aspectSource, selectedBanner, searchQuery]
  );

  // Audit 16 déc. 2026 (5.D8) : les pastilles de période comptent le RAYON courant
  // (`aspectSource`), pas tout le catalogue — leur portée est libellée à côté d'elles.
  const aspectScopeLabel =
    aspect === "surprises" || aspect === "duel"
      ? "tout le catalogue"
      : (ASPECT_TABS.find((t) => t.id === aspect)?.label ?? "ce rayon");

  // Pastilles d'enseignes : TOUTES les enseignes (aucune coupure), dont la somme = le total affiché.
  const bannerPillsWithCounts = useMemo(
    () =>
      countPromosByBanner(
        aspectSource.filter((i) => matchesPromoTiming(i, timingFilter) && matchesQuery(i))
      ).map((b) => ({
        merchant: b.merchant,
        logo: b.merchantLogo ?? resolveHighResBannerLogo(b.merchant, null),
        count: b.count,
      })),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [aspectSource, timingFilter, searchQuery]
  );
  const bannerPillsTotal = bannerPillsWithCounts.reduce((sum, b) => sum + b.count, 0);

  // Duel des bannières : même catalogue et mêmes filtres que la grille — période, recherche
  // ET enseigne sélectionnée (audit 16 déc. 2026, 5.D1 : le Duel ignorait `selectedBanner`
  // alors que l'ancien commentaire prétendait le contraire).
  const duelBoard = useMemo((): BannerPromoRank[] => {
    if (!data) return [];
    return buildBannerDuel(
      catalogPool.filter(
        (i) => matchesPromoTiming(i, timingFilter) && matchesQuery(i) && matchesBanner(i)
      ),
      totalsFromLeaderboard(data.bannerLeaderboard)
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, catalogPool, timingFilter, searchQuery, selectedBanner]);

  // En-tête de la semaine (En cours + Semaine prochaine), avec les filtres 🌙 / Sans pièges.
  const weekCatalogCount = useMemo(() => countPromosByTiming(catalogPool).all, [catalogPool]);
  const headline = useMemo(() => {
    if (!view) return null;
    const leaders = buildBannerDuel(catalogPool.filter((i) => matchesPromoTiming(i, "all"))).map(
      (b) => b.merchant
    );
    return buildPromosHeadline({
      greatDealsCount: weekCatalogCount,
      totalAnalyzed: view.stats.totalAnalyzed,
      leaders,
      postalCode,
    });
  }, [view, catalogPool, weekCatalogCount, postalCode]);
  // Nombre d'aubaines une fois tous les filtres retirés (bouton « Afficher toutes les promotions »).
  const unfilteredAllCount = useMemo(
    () =>
      data
        ? countPromosByTiming(
            (data.allGreatDeals?.length ?? 0) > 0 ? data.allGreatDeals! : (data.biggestSurprises ?? [])
          ).all
        : 0,
    [data]
  );

  // Section 1: User's watched FavoriteProducts that have great deals right now!
  const favoriteHits = useMemo(() => {
    if (!favoriteProducts.length || !catalogPool.length) return [];
    const hits: Array<{ fav: FavoriteProduct; deal: PromoDealItem; moreCount: number }> = [];
    for (const fav of favoriteProducts) {
      const plan = resolveFavoriteComparisonPlan(fav);
      const matches = selectAlertMatches(catalogPool, plan.intentQuery, 8, {
        timingFilter,
        includeExpired: false,
      }) as PromoDealItem[];
      if (matches.length > 0) {
        hits.push({
          fav,
          deal: matches[0],
          moreCount: Math.max(0, matches.length - 1),
        });
      }
    }
    return hits.slice(0, 6);
  }, [favoriteProducts, catalogPool, timingFilter]);

  // Section 2: Front-Page Store Spotlights dynamically filtered by active timing period!
  const liveBannerSpotlights = useMemo(() => {
    const groups = new Map<
      string,
      { merchant: string; logo: string | null; deals: PromoDealItem[] }
    >();
    for (const i of catalogPool) {
      if (!matchesPromoTiming(i, timingFilter)) continue;
      const key = i.merchant.toLowerCase();
      const g = groups.get(key);
      if (g) g.deals.push(i);
      else {
        groups.set(key, {
          merchant: i.merchant,
          logo: i.merchantLogo ?? resolveHighResBannerLogo(i.merchant, null),
          deals: [i],
        });
      }
    }

    return Array.from(groups.values())
      .filter((g) => g.deals.length >= 3)
      .sort((a, b) => {
        const ia = CORE_SPOTLIGHT_ORDER.findIndex((s) => a.merchant.toLowerCase().includes(s));
        const ib = CORE_SPOTLIGHT_ORDER.findIndex((s) => b.merchant.toLowerCase().includes(s));
        const ra = ia === -1 ? 99 : ia;
        const rb = ib === -1 ? 99 : ib;
        if (ra !== rb) return ra - rb;
        return b.deals.length - a.deals.length;
      })
      .slice(0, 8)
      .map((g) => {
        const p1 = g.deals.filter((d) => d.isFrontPage);
        const top4 = [...p1, ...g.deals.filter((d) => !d.isFrontPage)].slice(0, 4);
        const matchingFlyer = flyers
          .filter((f) => merchantCanonicalKey(f.merchant) === merchantCanonicalKey(g.merchant))
          .sort((a, b) => classifyFlyerSchedule(a).sortRank - classifyFlyerSchedule(b).sortRank)[0] ?? null;
        return {
          merchant: g.merchant,
          logo: g.logo,
          totalCount: g.deals.length,
          frontPageCount: p1.length,
          topDeals: top4,
          flyer: matchingFlyer,
        };
      });
  }, [catalogPool, timingFilter, flyers]);

  const filterAndSortDeals = (list: PromoDealItem[]) => {
    const filtered = list.filter(
      (i) => matchesBanner(i) && matchesQuery(i) && matchesPromoTiming(i, timingFilter)
    );

    // Audit déc. 2026 (§6.1) : le tri « par note » est vraiment appliqué, dès le premier affichage
    // (avant, la liste gardait l'ordre reçu : une carte à 9,2 pouvait précéder des cartes à 9,8).
    if (sortBy === "score") return [...filtered].sort(comparePromoDealsByScore);
    return [...filtered].sort((a, b) => {
      if (sortBy === "discount") {
        const da = a.discountPercent ?? -1;
        const db = b.discountPercent ?? -1;
        if (db !== da) return db - da;
        return b.quickScore10 - a.quickScore10;
      }
      if (sortBy === "price") {
        const pa = a.price ?? 999;
        const pb = b.price ?? 999;
        if (pa !== pb) return pa - pb;
        return b.quickScore10 - a.quickScore10;
      }
      const unitMetric = (it: PromoDealItem): number | null => {
        const u = it.unitInfo;
        if (u?.per100g !== null && u?.per100g !== undefined) return u.per100g;
        if (u?.per100ml !== null && u?.per100ml !== undefined) return u.per100ml;
        if (u?.perLb !== null && u?.perLb !== undefined) return u.perLb / 4.53592;
        return null;
      };
      const ua = unitMetric(a);
      const ub = unitMetric(b);
      if (ua !== null && ub !== null && Math.abs(ua - ub) > 0.005) return ua - ub;
      if (ua !== null && ub === null) return -1;
      if (ua === null && ub !== null) return 1;
      return b.quickScore10 - a.quickScore10;
    });
  };

  const [showAllGreat, setShowAllGreat] = useState(false);

  // CRITICAL V4.2 FIX: When a specific store (e.g. Super C) or search is selected, ALWAYS pull from
  // the full 480-deal `catalogPool` instead of the 4-per-store `biggestSurprises`!
  const surprises = useMemo(
    () =>
      filterAndSortDeals(
        selectedBanner || showAllGreat || searchQuery.trim().length >= 2
          ? catalogPool
          : (view?.biggestSurprises ?? [])
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [catalogPool, view?.biggestSurprises, selectedBanner, showAllGreat, timingFilter, sortBy, searchQuery]
  );

  const page1Deals = useMemo(
    () => filterAndSortDeals(catalogPool.filter((i) => i.isFrontPage)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [catalogPool, selectedBanner, timingFilter, sortBy, searchQuery]
  );
  const proteins = useMemo(
    () => filterAndSortDeals(view?.proteinShocks ?? []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [view?.proteinShocks, selectedBanner, timingFilter, sortBy, searchQuery]
  );
  const produce = useMemo(
    () => filterAndSortDeals(view?.produceSurprises ?? []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [view?.produceSurprises, selectedBanner, timingFilter, sortBy, searchQuery]
  );
  const essentials = useMemo(
    () => filterAndSortDeals(view?.pantryDairyHits ?? []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [view?.pantryDairyHits, selectedBanner, timingFilter, sortBy, searchQuery]
  );
  const beveragesSnacks = useMemo(
    () => filterAndSortDeals(view?.beveragesSnacksHits ?? []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [view?.beveragesSnacksHits, selectedBanner, timingFilter, sortBy, searchQuery]
  );
  const loyaltyFlash = useMemo(
    () => filterAndSortDeals(view?.loyaltyAndFlash ?? []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [view?.loyaltyAndFlash, selectedBanner, timingFilter, sortBy, searchQuery]
  );

  const activeItems =
    aspect === "surprises"
      ? surprises
      : aspect === "page1"
        ? page1Deals
        : aspect === "proteines"
          ? proteins
          : aspect === "fruits_legumes"
            ? produce
            : aspect === "essentiels"
              ? essentials
              : aspect === "boissons_collations"
                ? beveragesSnacks
                : aspect === "fidelite_eclair"
                  ? loyaltyFlash
                  : [];

  const showPodium =
    aspect === "surprises" &&
    !selectedBanner &&
    sortBy === "score" &&
    searchQuery.trim().length < 2 &&
    surprises.length >= 3;
  // Audit 16 déc. 2026 (5.D2) : le podium fait partie de la grille pour les COMPTES — la liste
  // progressive couvre toutes les aubaines (podium compris), donc l'étiquette « affichées ici »
  // inclut les 3 cartes du podium et le restant « Afficher plus » est le même quel que soit le
  // tri (avant : −3 en tri « Note /10 », là où le podium existe). L'affichage, lui, retire les
  // 3 cartes du podium de la grille (voir `gridCards`).
  const gridItems = activeItems;
  // PERF-8 : le catalogue complet (~460 cartes) s'affiche par tranches de 60 ; le compteur garde le total.
  const {
    visible: visibleGridItems,
    remaining: hiddenGridCount,
    showMore: showMoreGridItems,
    sentinelRef: gridSentinelRef,
  } = useProgressiveList(
    gridItems,
    [aspect, selectedBanner ?? "", showAllGreat, timingFilter, sortBy, searchQuery.trim(), halalOnly, favoritesOnly, noTrapsOnly].join("|")
  );
  // Les 3 premières cartes visibles sont rendues par le podium : la grille les saute.
  const gridCards = showPodium ? visibleGridItems.slice(3) : visibleGridItems;

  const selectedBannerFlyer = useMemo(() => {
    if (!selectedBanner || !flyers.length) return null;
    const key = merchantCanonicalKey(selectedBanner);
    return (
      flyers
        .filter((f) => merchantCanonicalKey(f.merchant) === key)
        .sort((a, b) => classifyFlyerSchedule(a).sortRank - classifyFlyerSchedule(b).sortRank)[0] ??
      null
    );
  }, [selectedBanner, flyers]);

  // Audit déc. 2026 (§3.3) : l'indice ne propose jamais un réglage déjà actif.
  const otherFiltersActive =
    Boolean(selectedBanner) ||
    searchQuery.trim().length >= 2 ||
    halalOnly ||
    noTrapsOnly ||
    favoritesOnly;
  const emptyHint = (() => {
    if (timingFilter === "active" && timingCounts.upcoming > 0) {
      return `Les nouvelles circulaires sont dans « 🟣 Sem. proc. (${timingCounts.upcoming}) » ou « 📋 Tous » !`;
    }
    if (timingFilter === "upcoming" && timingCounts.active > 0) {
      return `Les offres de cette semaine sont dans « 🟢 En cours (${timingCounts.active}) ».`;
    }
    if (otherFiltersActive) {
      return "Retire un filtre actif (enseigne, recherche, 🌙 Halal, Sans pièges ou Mes bannières).";
    }
    if (aspect === "fidelite_eclair") {
      return "Aucune offre avec points fidélité, prix membre ou promo éclair dans les circulaires de cette semaine.";
    }
    return "Aucune offre de ce type dans les circulaires de cette semaine.";
  })();

  const activeCategoryMeta: Record<
    Exclude<AspectTab, "duel">,
    { title: string; subtitle: string; icon: React.ReactNode }
  > = {
    surprises: {
      title: selectedBanner
        ? `Toutes les aubaines vérifiées · ${selectedBanner}`
        : "Sélection vérifiée de la semaine",
      subtitle: selectedBanner
        ? `Tous les spéciaux qualifiés (Page 1, viandes, fruits & légumes, laitiers, garde-manger) repérés chez ${selectedBanner}.`
        : adaptWeightTextInSentence(SORT_SUBTITLES[sortBy], weightUnit),
      icon: <Sparkles className="h-4 w-4" />,
    },
    page1: {
      title: "Spéciaux de Page 1 (Couverture des circulaires)",
      subtitle:
        "Les offres d'appel mises en première page par les épiceries du Québec pour attirer les clients cette semaine.",
      icon: <Star className="h-4 w-4" />,
    },
    proteines: {
      title: "Viandes, volailles & protéines",
      subtitle: "Meilleurs prix vérifiés au /lb et au /100g pour cuisiner ou congeler.",
      icon: <Utensils className="h-4 w-4" />,
    },
    fruits_legumes: {
      title: "Fruits & légumes frais",
      subtitle: "Repères saisonniers Québec inclus (pics de saison et rares aubaines hors-saison).",
      icon: <Leaf className="h-4 w-4" />,
    },
    essentiels: {
      title: "Essentiels, produits laitiers & garde-manger",
      subtitle: "Beurre, lait, fromages, yogourt, pâtes, huiles et incontournables sous leur prix habituel.",
      icon: <ShoppingBag className="h-4 w-4" />,
    },
    boissons_collations: {
      title: "Boissons, café & collations",
      subtitle: "Boissons énergisantes (Red Bull), café, jus, eau pétillante, croustilles et crème glacée.",
      icon: <Coffee className="h-4 w-4" />,
    },
    fidelite_eclair: {
      title: "Points fidélité & offres éclair",
      subtitle: "Prix membres, retours PC Optimum / Scène+ / Moi qui abaissent le vrai prix net + promos 1–3 jours.",
      icon: <Gift className="h-4 w-4" />,
    },
  };

  return (
    <div className="space-y-5">
      {/* Calm, Clear Digest Header */}
      <div className="qc-card p-4 sm:p-5 bg-white space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-[#FCECE7] border border-[#F2C3B5] px-2.5 py-0.5 text-[11px] font-extrabold text-[#D94E28]">
                <Flame className="h-3.5 w-3.5" />
                {data?.weekLabel ?? `Aubaines de la semaine · ${postalCode}`}
              </span>
              {data && view && (
                <span className="text-[11px] font-semibold text-[#535C57]">
                  {weekCatalogCount} aubaine{weekCatalogCount > 1 ? "s" : ""} vérifiée{weekCatalogCount > 1 ? "s" : ""}
                  {halalOnly || noTrapsOnly ? " (filtres actifs)" : ""} sur {view.stats.totalAnalyzed} offres ·{" "}
                  {view.stats.bannersCount} bannières alimentaires analysées ({postalCode})
                  {data.generatedAt && !Number.isNaN(Date.parse(data.generatedAt)) && (
                    <span className="text-[#7F8782]">
                      {" "}· calculé à{" "}
                      {new Date(data.generatedAt).toLocaleTimeString("fr-CA", {
                        hour: "2-digit",
                        minute: "2-digit",
                      })}
                    </span>
                  )}
                </span>
              )}
            </div>
            <h1 className="text-lg sm:text-xl font-black text-[#181C1A] tracking-tight">
              Meilleures aubaines de la semaine
            </h1>
            <p className="text-xs sm:text-sm text-[#535C57]">
              {headline ??
                "Analyse en direct des circulaires complets du Québec (Page 1, prix au 100g/lb et favoris)…"}
            </p>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setShowHowItWorks((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#E5DFD3] bg-[#FAF8F4] px-3 py-1.5 text-xs font-semibold text-[#535C57] hover:border-[#114B3C] hover:text-[#114B3C] cursor-pointer"
            >
              <HelpCircle className="h-3.5 w-3.5" />
              Comment c&apos;est classé
              {showHowItWorks ? (
                <ChevronUp className="h-3.5 w-3.5" />
              ) : (
                <ChevronDown className="h-3.5 w-3.5" />
              )}
            </button>

            <button
              type="button"
              onClick={() => setRefreshNonce((n) => n + 1)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#E5DFD3] bg-[#FAF8F4] px-3 py-1.5 text-xs font-bold text-[#114B3C] hover:border-[#114B3C] cursor-pointer"
              title="Recalculer à partir des circulaires en cours"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
              <span className="hidden sm:inline">Actualiser</span>
            </button>
          </div>
        </div>

        {/* Audit déc. 2026 (§3.1) : un résultat partiel n'est jamais présenté comme final. */}
        {isIncomplete && (
          <div
            role="status"
            className="rounded-xl border border-[#F2C3B5] bg-[#FCECE7] px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
          >
            <span className="font-bold text-[#9A3412]">
              ⏳ Résultat incomplet :{" "}
              {(data?.incompleteMerchants?.length ?? 0) > 0
                ? `${data!.incompleteMerchants!.join(", ")} ${data!.incompleteMerchants!.length > 1 ? "n'ont" : "n'a"} pas encore répondu`
                : "une partie des circulaires n'a pas encore été lue"}
              . Les chiffres peuvent encore changer.
              {autoRetriesLeft ? " Nouvel essai automatique dans quelques secondes…" : ""}
            </span>
            <button
              type="button"
              onClick={() => setRetryNonce((n) => n + 1)}
              className="inline-flex items-center gap-1 rounded-lg bg-[#D94E28] px-3 py-1 font-extrabold text-white hover:bg-[#B93F1F] cursor-pointer"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Réessayer maintenant
            </button>
          </div>
        )}

        {/* Smart Wednesday Night / Preview Callout when next week's circulars are already live! */}
        {data && timingFilter === "active" && timingCounts.upcoming > 25 && timingCounts.active < timingCounts.upcoming && (
          <div className="rounded-xl border border-[#D7C4FF] bg-[#FAF7FF] px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-bold text-[#6D28D9]">
              🟣 Les nouvelles circulaires de jeudi sont déjà publiées ({timingCounts.upcoming} aubaines prêtes pour la semaine prochaine) !
            </span>
            <button
              type="button"
              onClick={() => setTimingFilter("all")}
              className="inline-flex items-center gap-1 rounded-lg bg-[#6D28D9] px-3 py-1 font-extrabold text-white hover:bg-[#5B21B6] cursor-pointer"
            >
              Afficher En cours + Sem. prochaine ({timingCounts.all}) →
            </button>
          </div>
        )}

        {/* Collapsible Transparent Methodology Explainer */}
        {showHowItWorks && (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5 rounded-2xl bg-[#FAF8F4] border border-[#E5DFD3] p-3.5 text-xs">
            <div className="rounded-xl bg-white border border-[#EFEAE0] p-3 space-y-1">
              <div className="font-extrabold text-[#114B3C]">1. Circulaires complets + Page 1</div>
              <p className="text-[#535C57] leading-relaxed">
                Les circulaires hebdomadaires complets de Maxi, Super C, IGA, Metro, Provigo, Walmart,
                Adonis et Tigre Géant sont lus intégralement — y compris les spéciaux Page 1 sans
                prix barré.
              </p>
            </div>
            <div className="rounded-xl bg-white border border-[#EFEAE0] p-3 space-y-1">
              <div className="font-extrabold text-[#D94E28]">2. Note /10 québécoise unifiée</div>
              <p className="text-[#535C57] leading-relaxed">
                Chaque article est évalué au vrai prix (/100 g, /lb, /canette) face aux repères
                alimentaires québécois et à l&apos;historique des prix.
              </p>
            </div>
            <div className="rounded-xl bg-white border border-[#EFEAE0] p-3 space-y-1">
              <div className="font-extrabold text-[#B87A14]">3. Chaque enseigne en détail</div>
              <p className="text-[#535C57] leading-relaxed">
                Clique sur une enseigne (ex. Super C ou Maxi) pour voir toutes ses aubaines retenues
                cette semaine (jusqu&apos;à 65 par enseigne), classées par note ou par rayon.
              </p>
            </div>
          </div>
        )}

        {/* Primary Category Tabs + Clean Filters */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 pt-2 border-t border-[#EFEAE0]">
          <div className="flex flex-wrap items-center gap-1.5">
            {ASPECT_TABS.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setAspect(t.id)}
                className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-bold transition cursor-pointer ${
                  aspect === t.id
                    ? "bg-[#114B3C] text-white shadow-xs"
                    : "bg-[#F4F1EA] text-[#535C57] hover:bg-[#EAE5DA]"
                }`}
              >
                <span>{t.emoji}</span>
                {t.label}
              </button>
            ))}
          </div>

          <div className="flex min-w-0 max-w-full flex-wrap items-center gap-1.5">
            {/* 320 px : les trois choix passent sur deux lignes plutôt que de sortir de la carte. */}
            <div className="flex max-w-full flex-wrap items-center rounded-2xl border border-[#E5DFD3] bg-[#FAF8F4] p-0.5 sm:inline-flex sm:rounded-full">
              {(
                [
                  { id: "active", label: `🟢 En cours${data ? ` (${timingCounts.active})` : ""}` },
                  // Audit 16 déc. 2026 (4.D3) : aux Aubaines, « Sem. proc. » inclut AUSSI les
                  // spéciaux à jours limités à venir de la semaine en cours — le libellé le dit,
                  // contrairement aux Circulaires (dates des circulaires seulement).
                  { id: "upcoming", label: `🟣 Sem. proc. (jours limités inclus)${data ? ` (${timingCounts.upcoming})` : ""}` },
                  { id: "all", label: `📋 Tous${data ? ` (${timingCounts.all})` : ""}` },
                ] as Array<{ id: OfferTimingFilter; label: string }>
              ).map((pill) => (
                <button
                  key={pill.id}
                  type="button"
                  onClick={() => setTimingFilter(pill.id)}
                  className={`rounded-full px-1.5 py-0.5 text-[11px] font-bold transition cursor-pointer whitespace-nowrap sm:px-2.5 ${
                    timingFilter === pill.id
                      ? pill.id === "upcoming"
                        ? "bg-[#6D28D9] text-white"
                        : "bg-[#114B3C] text-white"
                      : "text-[#535C57] hover:text-[#181C1A]"
                  }`}
                >
                  {pill.label}
                </button>
              ))}
            </div>
            {/* Audit 16 déc. 2026 (5.D8) : portée des chiffres des pastilles de période. */}
            <span className="text-[11px] font-semibold text-[#7F8782]">dans {aspectScopeLabel}</span>

            <button
              type="button"
              onClick={() => setHalalOnly((v) => !v)}
              aria-pressed={halalOnly}
              title="Seulement les produits portant le badge Halal"
              className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-bold transition cursor-pointer ${
                halalOnly
                  ? "border-[#114B3C] bg-[#114B3C] text-white"
                  : "border-[#E5DFD3] bg-white text-[#535C57] hover:border-[#114B3C]"
              }`}
            >
              🌙 Halal
            </button>

            <button
              type="button"
              disabled={favoriteMerchants.length === 0}
              onClick={() => setFavoritesOnly((v) => !v)}
              className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-bold transition cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                favoritesOnly
                  ? "border-[#D94E28] bg-[#D94E28] text-white"
                  : "border-[#E5DFD3] bg-white text-[#535C57] hover:border-[#D94E28]"
              }`}
              title={
                favoriteMerchants.length === 0
                  ? "Épingle au moins une bannière en favori pour activer ce filtre"
                  : "Afficher seulement mes bannières favorites"
              }
            >
              <Heart className={`h-3 w-3 ${favoritesOnly ? "fill-current" : ""}`} />
              Mes bannières
            </button>

            <button
              type="button"
              onClick={() => setNoTrapsOnly((v) => !v)}
              aria-pressed={noTrapsOnly}
              className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-bold transition cursor-pointer ${
                noTrapsOnly
                  ? "border-[#114B3C] bg-[#E6F2EE] text-[#114B3C]"
                  : "border-[#E5DFD3] bg-white text-[#535C57] hover:border-[#114B3C]"
              }`}
              title="Exclure les prix membres, les offres groupées (ex. 3 pour 5 $), les offres sans prix et les prix unitaires à vérifier"
            >
              <ShieldCheck className="h-3.5 w-3.5" />
              Sans pièges
            </button>

            {onChangeWeightUnit && (
              <WeightUnitToggle
                value={weightUnit}
                onChange={onChangeWeightUnit}
                size="sm"
              />
            )}
          </div>
        </div>

        {/* Inline Search + Sort Bar inside Aubaines */}
        {aspect !== "duel" && (
          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <div className="relative flex-1 min-w-[200px] max-w-sm">
              <Search className="absolute left-3 top-2.5 h-3.5 w-3.5 text-[#7F8782]" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Filtrer les aubaines (ex. poulet, bleuets, beurre, Red Bull…)"
                className="w-full rounded-xl border border-[#E5DFD3] bg-[#FAF8F4] py-1.5 pl-8.5 pr-7 text-xs font-medium text-[#181C1A] focus:border-[#114B3C] focus:bg-white focus:outline-none"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery("")}
                  aria-label="Effacer le filtre"
                  className="absolute right-2 top-2 text-[#7F8782] hover:text-[#181C1A] cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            <div
              className="flex flex-wrap items-center gap-1"
              role="group"
              aria-label="Trier les aubaines"
            >
              <ArrowUpDown className="h-3.5 w-3.5 text-[#7F8782] mr-0.5 hidden sm:inline" />
              {(
                [
                  { id: "score", label: "Note /10" },
                  { id: "discount", label: "Rabais %" },
                  { id: "price", label: "Prix bas" },
                  { id: "unit", label: weightUnit === "lb" ? "$/lb-ml" : "$/100g-ml" },
                ] as Array<{ id: DefaultPromosSortId; label: string }>
              ).map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => setSortBy(s.id)}
                  className={`rounded-lg border px-2.5 py-1 text-[11px] font-bold transition cursor-pointer ${
                    sortBy === s.id
                      ? "border-[#114B3C] bg-[#114B3C] text-white"
                      : "border-[#E5DFD3] bg-[#FAF8F4] text-[#535C57] hover:border-[#114B3C]"
                  }`}
                >
                  {s.label}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Quick Banner Filter Chips with LIVE Deal Counts per Store */}
        {data && bannerPillsWithCounts.length > 0 && aspect !== "duel" && (
          <div className="relative">
            <div className="pointer-events-none absolute inset-y-0 right-0 z-10 w-8 bg-gradient-to-l from-white to-transparent sm:hidden" />
            <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 pr-8 sm:pr-0">
              <span className="text-[11px] font-semibold text-[#7F8782] shrink-0 mr-0.5">
                Enseigne
                <span className="sm:hidden"> (glisse →)</span> :
              </span>
              <button
                type="button"
                onClick={() => setSelectedBanner(null)}
                className={`shrink-0 rounded-full px-2.5 py-1 text-[11px] font-bold transition cursor-pointer ${
                  selectedBanner === null
                    ? "bg-[#181C1A] text-white"
                    : "bg-[#F4F1EA] text-[#535C57] hover:bg-[#EAE5DA]"
                }`}
              >
                Toutes ({bannerPillsTotal})
              </button>
              {bannerPillsWithCounts.map((b) => {
                const active = selectedBanner?.toLowerCase() === b.merchant.toLowerCase();
                return (
                  <button
                    key={b.merchant}
                    type="button"
                    onClick={() =>
                      setSelectedBanner((curr) =>
                        curr?.toLowerCase() === b.merchant.toLowerCase() ? null : b.merchant
                      )
                    }
                    className={`shrink-0 inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-bold transition cursor-pointer ${
                      active
                        ? "border-[#114B3C] bg-[#E6F2EE] text-[#114B3C] ring-1 ring-[#114B3C]/25"
                        : "border-[#E5DFD3] bg-white text-[#535C57] hover:border-[#CFC6B5]"
                    }`}
                  >
                    {b.logo && (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        loading="lazy"
                        decoding="async"
                        src={b.logo}
                        alt={b.merchant}
                        className="h-3.5 max-w-[36px] object-contain"
                      />
                    )}
                    <span>{b.merchant}</span>
                    <span className="font-mono text-[10px] opacity-75">({b.count})</span>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* Loading State */}
      {loading && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
          {Array.from({ length: 8 }).map((_, i) => (
            <div key={i} className="qc-card h-60 animate-pulse bg-white p-3" />
          ))}
        </div>
      )}

      {/* Error State */}
      {errorMsg && !data && (
        <div className="qc-card p-8 text-center space-y-2 bg-white">
          <p className="font-bold text-[#181C1A]">{errorMsg}</p>
          <button
            type="button"
            onClick={() => setRefreshNonce((n) => n + 1)}
            className="rounded-xl bg-[#114B3C] px-4 py-2 text-xs font-bold text-white cursor-pointer"
          >
            Réessayer
          </button>
        </div>
      )}

      {/* ==================== SECTION 1 (GLOUTON-STYLE): TES FAVORIS EN AUBAINE ==================== */}
      {data &&
        aspect === "surprises" &&
        !selectedBanner &&
        searchQuery.trim().length < 2 &&
        favoriteHits.length > 0 && (
          <section className="qc-card bg-gradient-to-r from-[#F3FAF7] via-white to-[#FFFBF2] p-4 space-y-3 border border-[#B6DDD0]">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Star className="h-4 w-4 text-[#B87A14] fill-current" />
                <h2 className="font-extrabold text-sm sm:text-base text-[#181C1A]">
                  Tes produits favoris en aubaine ({favoriteHits.length})
                </h2>
              </div>
              {onNavigateToFavorites && (
                <button
                  type="button"
                  onClick={onNavigateToFavorites}
                  className="inline-flex items-center gap-1 text-xs font-extrabold text-[#114B3C] hover:underline cursor-pointer"
                >
                  Ouvrir mon Radar Favoris
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
              {favoriteHits.map(({ fav, deal, moreCount }) => {
                const added = isInList(deal.id);
                return (
                  <div
                    key={fav.id}
                    onClick={() => onSelectItem(deal)}
                    className="rounded-xl border border-[#E5DFD3] bg-white p-2.5 flex flex-wrap items-center justify-between gap-2.5 cursor-pointer hover:border-[#114B3C] transition"
                  >
                    <div className="flex min-w-[8.5rem] flex-1 items-center gap-2.5">
                      <div className="qc-keep-light h-11 w-11 rounded-lg border border-[#EFEAE0] bg-[#FAF8F4] p-1 flex items-center justify-center shrink-0">
                        {deal.cutoutImageUrl ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            loading="lazy"
                            decoding="async"
                            src={deal.cutoutImageUrl}
                            alt={deal.name}
                            className="max-h-full max-w-full object-contain"
                          />
                        ) : (
                          <span className="text-lg">{getFoodEmoji(fav.label)}</span>
                        )}
                      </div>
                      <div className="min-w-0">
                        <div className="text-xs font-extrabold text-[#181C1A] truncate">
                          {fav.label}
                        </div>
                        <div className="text-[11px] text-[#535C57] truncate">
                          chez <strong className="text-[#114B3C]">{deal.merchant}</strong>
                          {moreCount > 0 ? ` (+${moreCount} autre${moreCount > 1 ? "s" : ""})` : ""}
                        </div>
                      </div>
                    </div>

                    <div className="ml-auto flex items-center gap-2 shrink-0">
                      {/* Audit déc. 2026 (captures) : un long prix membre passe à la ligne au lieu de
                          recouvrir la photo et le nom. */}
                      <div className="text-right max-w-[8.5rem]">
                        <div className="font-mono text-sm font-black text-[#D94E28] tabular-nums leading-tight">
                          {deal.priceDisplay}
                        </div>
                        <div className="font-mono text-[10px] font-bold text-[#114B3C]">
                          {deal.quickScore10.toFixed(1).replace(".", ",")}/10
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onAddToList(deal);
                        }}
                        className={`flex h-8 w-8 items-center justify-center rounded-lg font-bold cursor-pointer ${
                          added
                            ? "bg-[#E6F2EE] text-[#114B3C]"
                            : "bg-[#114B3C] text-white hover:bg-[#0C392D]"
                        }`}
                        aria-label={`Ajouter ${deal.name} à ma liste`}
                      >
                        {added ? <Check className="h-3.5 w-3.5" /> : <Plus className="h-3.5 w-3.5" />}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        )}

      {/* ==================== SECTION 2 (SOSCUISINE + GLOUTON): VEDETTES PAGE 1 PAR ÉPICERIE ==================== */}
      {data &&
        aspect === "surprises" &&
        !selectedBanner &&
        searchQuery.trim().length < 2 &&
        liveBannerSpotlights.length > 0 && (
          <section className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Flame className="h-4 w-4 text-[#D94E28]" />
                <div>
                  <h2 className="font-extrabold text-sm sm:text-base text-[#181C1A]">
                    Vedettes Page 1 par épicerie
                  </h2>
                  <p className="text-xs text-[#535C57]">
                    Compare en un coup d&apos;œil les spéciaux d&apos;appel de chaque enseigne — clique pour afficher toutes ses aubaines.
                  </p>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3.5">
              {liveBannerSpotlights.map((spot) => (
                <div
                  key={spot.merchant}
                  className="qc-card bg-white p-3.5 flex flex-col justify-between gap-3 border border-[#E5DFD3]"
                >
                  <div className="space-y-2.5">
                    {/* Store Header */}
                    <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[#EFEAE0]">
                      <div className="flex min-w-[9rem] flex-1 items-center gap-2">
                        <div className="qc-keep-light h-8 w-16 rounded-lg border border-[#EFEAE0] bg-white px-1.5 py-0.5 flex items-center justify-center shrink-0">
                          {spot.logo ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img
                              loading="lazy"
                              decoding="async"
                              src={spot.logo}
                              alt={spot.merchant}
                              className="max-h-full max-w-full object-contain"
                            />
                          ) : (
                            <span className="text-xs font-extrabold text-[#181C1A] truncate">
                              {spot.merchant}
                            </span>
                          )}
                        </div>
                        <div className="min-w-0">
                          <div className="font-extrabold text-xs text-[#181C1A] truncate">
                            {spot.merchant}
                          </div>
                          <div className="text-[10px] font-bold text-[#114B3C]">
                            <span className="whitespace-nowrap">{spot.totalCount} aubaines</span>
                            {spot.frontPageCount > 0 ? (
                              <span className="whitespace-nowrap">{` · ${spot.frontPageCount} Page 1`}</span>
                            ) : null}
                          </div>
                        </div>
                      </div>

                      {spot.flyer && onOpenFlyer && (
                        <button
                          type="button"
                          onClick={() => onOpenFlyer(spot.flyer!)}
                          className="inline-flex items-center gap-1 rounded-lg border border-[#E5DFD3] bg-[#FAF8F4] px-2 py-1 text-[10px] font-bold text-[#535C57] hover:border-[#114B3C] hover:text-[#114B3C] cursor-pointer shrink-0"
                          title={`Ouvrir le circulaire complet ${spot.merchant}`}
                        >
                          <BookOpen className="h-3 w-3" />
                          Circulaire
                        </button>
                      )}
                    </div>

                    {/* Top 4 Front-Page Deals inside this Grocery Store */}
                    <div className="divide-y divide-[#F4F1EA]">
                      {spot.topDeals.map((d) => {
                        const added = isInList(d.id);
                        return (
                          <div
                            key={d.id}
                            onClick={() => onSelectItem(d)}
                            className="py-1.5 first:pt-0 last:pb-0 flex flex-wrap items-center justify-between gap-x-2 gap-y-1 cursor-pointer group"
                          >
                            <div className="flex min-w-[7.5rem] flex-1 items-center gap-2">
                              <div className="qc-keep-light h-8 w-8 rounded-md bg-[#FAF8F4] border border-[#EFEAE0] p-0.5 flex items-center justify-center shrink-0">
                                {d.cutoutImageUrl ? (
                                  // eslint-disable-next-line @next/next/no-img-element
                                  <img
                                    src={d.cutoutImageUrl}
                                    alt={d.name}
                                    loading="lazy"
                                    className="max-h-full max-w-full object-contain"
                                  />
                                ) : (
                                  <span className="text-sm">{getFoodEmoji(d.name, d.aisle)}</span>
                                )}
                              </div>
                              <div className="min-w-0">
                                <div className="text-[11px] font-bold text-[#181C1A] truncate group-hover:text-[#114B3C]">
                                  {cleanProductTitle(d.name)}
                                </div>
                                <div className="flex items-center gap-1 text-[9px] text-[#7F8782]">
                                  {d.isFrontPage && (
                                    <span className="font-extrabold text-[#92400E]">⭐ P.1</span>
                                  )}
                                  {isHalalBadgedDeal(d) && (
                                    <span className="font-extrabold text-[#114B3C]">🌙 Halal</span>
                                  )}
                                  <span>{d.quickScore10.toFixed(1).replace(".", ",")}/10</span>
                                </div>
                              </div>
                            </div>

                            <div className="ml-auto flex items-center gap-1.5 shrink-0">
                              {/* Audit déc. 2026 (captures) : le prix membre long passe à la ligne. */}
                              <span className="max-w-[7.5rem] text-right font-mono text-xs font-black leading-tight text-[#D94E28] tabular-nums">
                                {d.priceDisplay}
                              </span>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onAddToList(d);
                                }}
                                className={`flex h-6 w-6 items-center justify-center rounded-md cursor-pointer ${
                                  added
                                    ? "bg-[#E6F2EE] text-[#114B3C]"
                                    : "bg-[#F4F1EA] text-[#181C1A] hover:bg-[#114B3C] hover:text-white"
                                }`}
                                aria-label={`Ajouter ${d.name} à ma liste`}
                              >
                                {added ? <Check className="h-3 w-3" /> : <Plus className="h-3 w-3" />}
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => setSelectedBanner(spot.merchant)}
                    className="w-full inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#F3FAF7] border border-[#B6DDD0] py-1.5 text-xs font-extrabold text-[#114B3C] hover:bg-[#114B3C] hover:text-white transition cursor-pointer"
                  >
                    Voir les {spot.totalCount} aubaines {spot.merchant}
                    <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>
          </section>
        )}

      {/* TAB: DUEL DES BANNIÈRES */}
      {data && aspect === "duel" && (
        <div className="qc-card p-4 sm:p-5 bg-white space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Trophy className="h-5 w-5 text-[#B87A14]" />
              <div>
                <h2 className="font-extrabold text-base text-[#181C1A]">
                  Duel des bannières cette semaine
                </h2>
                <p className="text-xs text-[#535C57]">
                  Classement selon le nombre de vraies aubaines vérifiées, puis la note moyenne /10.
                  Clique sur une enseigne pour explorer toutes ses offres.
                  {/* Audit 16 déc. 2026 (5.D1) : la portée du Duel est écrite — enseigne
                      sélectionnée quand il y en a une, toutes enseignes sinon. */}
                  {selectedBanner ? (
                    <>
                      {" "}
                      Enseigne sélectionnée : <strong>{selectedBanner}</strong> seulement.
                    </>
                  ) : (
                    <> Toutes enseignes confondues.</>
                  )}
                </p>
              </div>
            </div>
            {searchQuery.trim().length >= 2 && (
              <button
                type="button"
                onClick={() => setSearchQuery("")}
                className="inline-flex items-center gap-1 rounded-full border border-[#E5DFD3] bg-[#FAF8F4] px-2.5 py-1 text-[11px] font-bold text-[#535C57] hover:border-[#D94E28] hover:text-[#D94E28] cursor-pointer"
              >
                Filtré par « {searchQuery.trim()} »
                <X className="h-3 w-3" />
              </button>
            )}
            {selectedBanner && (
              <button
                type="button"
                onClick={() => setSelectedBanner(null)}
                className="inline-flex items-center gap-1 rounded-full border border-[#E5DFD3] bg-[#FAF8F4] px-2.5 py-1 text-[11px] font-bold text-[#535C57] hover:border-[#D94E28] hover:text-[#D94E28] cursor-pointer"
              >
                Enseigne : {selectedBanner}
                <X className="h-3 w-3" />
              </button>
            )}
          </div>

          {duelBoard.length === 0 && (
            <p className="rounded-xl bg-[#FAF8F4] border border-[#EFEAE0] p-4 text-center text-xs font-semibold text-[#535C57]">
              Aucune enseigne n&apos;a d&apos;aubaine avec ces filtres.
            </p>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {duelBoard.map((b: BannerPromoRank, idx) => (
              <button
                key={b.merchant}
                type="button"
                onClick={() => {
                  setSelectedBanner(b.merchant);
                  setAspect("surprises");
                }}
                className="rounded-2xl border border-[#E5DFD3] bg-[#FAF8F4] hover:border-[#114B3C] hover:bg-[#F3FAF7] p-4 text-left transition cursor-pointer flex flex-col gap-3"
              >
                <div className="flex items-center justify-between gap-2">
                  <span
                    className={`inline-flex h-6 min-w-6 items-center justify-center rounded-full px-2 font-mono text-xs font-black ${
                      idx === 0
                        ? "bg-[#B87A14] text-white"
                        : idx === 1
                          ? "bg-[#114B3C] text-white"
                          : idx === 2
                            ? "bg-[#D94E28] text-white"
                            : "bg-[#EFEAE0] text-[#535C57]"
                    }`}
                  >
                    #{idx + 1}
                  </span>
                  <div className="text-right">
                    <div className="font-mono text-xs font-extrabold text-[#114B3C]">
                      {b.greatDealCount} aubaine{b.greatDealCount > 1 ? "s" : ""} vérifiée{b.greatDealCount > 1 ? "s" : ""}
                    </div>
                    <div className="text-[10px] text-[#7F8782]">
                      Moy. des aubaines {b.avgScore10.toFixed(1).replace(".", ",")}/10 ·{" "}
                      {b.totalAnalyzed} offres alimentaires classées
                    </div>
                  </div>
                </div>

                <div className="qc-keep-light h-12 w-full rounded-xl border border-[#EFEAE0] bg-white px-3 py-1.5 flex items-center justify-center">
                  {b.merchantLogo ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      loading="lazy"
                      decoding="async"
                      src={b.merchantLogo}
                      alt={b.merchant}
                      className="max-h-8 max-w-[130px] object-contain"
                    />
                  ) : (
                    <span className="text-sm font-extrabold text-[#181C1A] truncate">
                      {b.merchant}
                    </span>
                  )}
                </div>

                <div className="text-xs text-[#535C57] truncate">
                  Vedette : <strong className="text-[#D94E28] font-mono">{b.topDealPriceDisplay}</strong>{" "}
                  <span className="text-[#181C1A] font-semibold">{cleanProductTitle(b.topDealName)}</span>
                </div>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* FOCUSED CATEGORY / STORE CATALOG VIEW */}
      {data && aspect !== "duel" && (
        <div className="space-y-5">
          {/* Store Focus Banner when a single grocery store (e.g. Super C) is active */}
          {selectedBanner && (
            <div className="qc-card bg-gradient-to-r from-[#F3FAF7] via-white to-[#FAF8F4] p-4 flex flex-wrap items-center justify-between gap-3 border border-[#B6DDD0]">
              <div className="flex items-center gap-3">
                <div className="qc-keep-light h-11 w-20 rounded-xl border border-[#E5DFD3] bg-white p-1.5 flex items-center justify-center shrink-0">
                  {resolveHighResBannerLogo(selectedBanner, null) ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      loading="lazy"
                      decoding="async"
                      src={resolveHighResBannerLogo(selectedBanner, null)!}
                      alt={selectedBanner}
                      className="max-h-full max-w-full object-contain"
                    />
                  ) : (
                    <span className="text-xs font-extrabold text-[#181C1A]">{selectedBanner}</span>
                  )}
                </div>
                <div>
                  <h2 className="font-extrabold text-sm sm:text-base text-[#181C1A]">
                    {selectedBanner} · {activeItems.length} aubaine{activeItems.length > 1 ? "s" : ""} affichée{activeItems.length > 1 ? "s" : ""}
                  </h2>
                  <p className="text-xs text-[#535C57]">
                    Utilise les onglets ci-dessus (Page 1, Viandes, Fruits &amp; légumes, Laitiers…) pour filtrer cette enseigne par rayon.
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {selectedBannerFlyer && onOpenFlyer && (
                  <button
                    type="button"
                    onClick={() => onOpenFlyer(selectedBannerFlyer)}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-[#114B3C] px-3.5 py-2 text-xs font-extrabold text-white hover:bg-[#0C392D] cursor-pointer"
                  >
                    <BookOpen className="h-3.5 w-3.5" />
                    Ouvrir le circulaire {selectedBanner}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setSelectedBanner(null)}
                  className="inline-flex items-center gap-1 rounded-xl border border-[#E5DFD3] bg-white px-3 py-2 text-xs font-bold text-[#535C57] hover:border-[#D94E28] hover:text-[#D94E28] cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" />
                  Toutes les enseignes
                </button>
              </div>
            </div>
          )}

          {/* Podium Top 3 (on default Top surprises view) */}
          {showPodium && (
            <section className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Trophy className="h-4 w-4 text-[#B87A14]" />
                  <h2 className="font-extrabold text-sm sm:text-base text-[#181C1A]">
                    Podium toutes épiceries confondues
                  </h2>
                </div>
                <span className="text-[11px] text-[#7F8782]">
                  Top 3 de la semaine au Québec
                </span>
              </div>
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-3.5">
                {surprises.slice(0, 3).map((item, idx) => (
                  <PodiumDealCard
                    key={`${item.merchant}-${item.id}`}
                    item={item}
                    rank={(idx + 1) as 1 | 2 | 3}
                    weightUnit={weightUnit}
                    inList={isInList(item.id)}
                    watched={isWatched?.(item.name) ?? false}
                    onSelect={() => onSelectItem(item)}
                    onOpenFlyer={
                      onOpenInFlyer ? () => onOpenInFlyer(offerPeekFromFlyerItem(item)) : undefined
                    }
                    onAdd={() => onAddToList(item)}
                    onToggleWatch={
                      onToggleWatch ? () => onToggleWatch(item, defaultFavoriteTarget(item)) : undefined
                    }
                  />
                ))}
              </div>
            </section>
          )}

          {/* Main Grid — `gridCards` peut être vide quand le podium montre les 3 seules cartes. */}
          {gridCards.length > 0 ? (
            <section className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#E6F2EE] text-[#114B3C]">
                    {activeCategoryMeta[aspect].icon}
                  </div>
                  <div>
                    <h3 className="font-extrabold text-sm sm:text-base text-[#181C1A]">
                      {showPodium ? "Autres aubaines remarquables" : activeCategoryMeta[aspect].title}
                    </h3>
                    <p className="text-xs text-[#535C57]">
                      {activeCategoryMeta[aspect].subtitle}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <span className="rounded-full bg-[#EFEAE0] px-2.5 py-0.5 text-[11px] font-bold text-[#535C57]">
                    {aspect === "surprises" && data && !selectedBanner && !showAllGreat && searchQuery.trim().length < 2
                      ? `${gridItems.length} affichée${gridItems.length > 1 ? "s" : ""} ici sur ${timingCounts[timingFilter]} aubaines`
                      : `${gridItems.length} offre${gridItems.length > 1 ? "s" : ""}`}
                  </span>
                  {aspect === "surprises" &&
                    !selectedBanner &&
                    data &&
                    searchQuery.trim().length < 2 &&
                    catalogPool.length > (view?.biggestSurprises?.length ?? 0) && (
                      <button
                        type="button"
                        onClick={() => setShowAllGreat((v) => !v)}
                        aria-pressed={showAllGreat}
                        className="rounded-full border border-[#114B3C]/30 bg-white px-2.5 py-0.5 text-[11px] font-bold text-[#114B3C] hover:bg-[#F3FAF7] cursor-pointer"
                      >
                        {showAllGreat
                          ? "Revenir au condensé"
                          : `Afficher tout le catalogue (${timingCounts[timingFilter]})`}
                      </button>
                    )}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3.5">
                {gridCards.map((item) => (
                  <PromoDealCard
                    key={`${item.merchant}-${item.id}`}
                    item={item}
                    weightUnit={weightUnit}
                    inList={isInList(item.id)}
                    watched={isWatched?.(item.name) ?? false}
                    onSelect={() => onSelectItem(item)}
                    onOpenFlyer={
                      onOpenInFlyer ? () => onOpenInFlyer(offerPeekFromFlyerItem(item)) : undefined
                    }
                    onAdd={() => onAddToList(item)}
                    onToggleWatch={
                      onToggleWatch ? () => onToggleWatch(item, defaultFavoriteTarget(item)) : undefined
                    }
                  />
                ))}
              </div>
              {hiddenGridCount > 0 && (
                <div ref={gridSentinelRef} className="flex justify-center pt-1">
                  <button
                    type="button"
                    onClick={showMoreGridItems}
                    className="rounded-full border border-[#114B3C]/30 bg-white px-4 py-2 text-xs font-bold text-[#114B3C] hover:bg-[#F3FAF7] cursor-pointer"
                  >
                    Afficher plus d&apos;aubaines ({hiddenGridCount} de plus)
                  </button>
                </div>
              )}
            </section>
          ) : activeItems.length === 0 ? (
            <div className="qc-card p-8 text-center space-y-2 bg-white">
              <Award className="h-8 w-8 mx-auto text-[#7F8782]" />
              <p className="font-bold text-[#181C1A]">
                Aucune promotion dans cette catégorie avec ces filtres
              </p>
              <p className="text-xs text-[#535C57]">{emptyHint}</p>
              <button
                type="button"
                onClick={() => {
                  setSelectedBanner(null);
                  setSearchQuery("");
                  setHalalOnly(false);
                  setFavoritesOnly(false);
                  setNoTrapsOnly(false);
                  setTimingFilter("all");
                  setAspect("surprises");
                }}
                className="mt-2 rounded-xl bg-[#114B3C] px-4 py-2 text-xs font-bold text-white cursor-pointer"
              >
                {favoritesOnly
                  ? "Afficher toutes les promotions"
                  : `Afficher toutes les promotions (${unfilteredAllCount})`}
              </button>
            </div>
          ) : null}
        </div>
      )}
    </div>
  );
}
