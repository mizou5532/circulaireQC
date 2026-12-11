"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useResettableState } from "@/lib/use-resettable-state";
import {
  ArrowRight,
  ArrowUpDown,
  BarChart3,
  Calendar,
  Camera,
  Check,
  ChevronDown,
  ChevronUp,
  Clock,
  Flame,
  Heart,
  Layers,
  MapPin,
  Loader2,
  Package,
  Pencil,
  Plus,
  RotateCcw,
  Scale,
  SlidersHorizontal,
  Sparkles,
  Star,
  Store,
  Trash2,
  X,
  Zap,
} from "lucide-react";
import { parseAlertInput, selectAlertMatches } from "@/lib/alert-matching";
import { getClientCache, getStaleClientCache, setClientCache } from "@/lib/client-cache";
import { dedupeFavoriteMerchants } from "@/lib/dedupe";
import {
  applyFavoriteProductFilters,
  extractAvailableOfferFacets,
  getSmartExclusionPresets,
  isPlantBasedExcludedForFavorite,
  resolveFavoriteComparisonPlan,
  sortFavoriteOffers,
  summarizeFavoriteFilters,
  type AvailableOfferFacets,
  type FavoriteComparisonPlan,
} from "@/lib/favorite-filters";
import { formatQuebecFlyerTitle } from "@/lib/flyer-title";
import { isPriceMatchEligible } from "@/lib/item-actions";
import {
  classifyFlyerSchedule,
  resolveOfferTiming,
  type OfferTimingInfo,
} from "@/lib/offer-timing";
import {
  convertWeightBadgeText,
  formatCAD,
  formatUnitBadge,
  isWeightUnitInfo,
  normalizeSearchText,
} from "@/lib/pricing";
import { listedComparableRange, summaryForShownOffers } from "@/lib/listed-offers";
import { analyticsCacheKey, analyticsRequestParams } from "@/lib/analytics-request";
import { offerScore10, offerScoreText } from "@/lib/offer-score";
import { favoriteSignal, signalGaugePct, type RadarSignal } from "@/lib/favorite-signal";
import {
  formatHistoryVerdictBadge,
  formatHistoryVerdictDetail,
  projectHistoryForDisplay,
} from "@/lib/price-history";
import {
  analyzeProductAnatomy,
  suggestFavoriteCategory,
  type ProductAnatomy,
  type ProductFormatBucket,
} from "@/lib/product-anatomy";
import { merchantCanonicalKey } from "@/lib/product-matcher";
import { offerPeekFromFlyerItem, type OfferPeek } from "@/lib/offer-navigation";
import { getBannerTheme, resolveHighResBannerLogo } from "@/lib/search-taxonomy";
import type {
  CustomStoreFilter,
  FavoriteMerchant,
  FavoriteOfferSort,
  FavoriteProduct,
  FavoriteProductCategory,
  FavoriteProductFilters,
  FlyerItem,
  FlyerSummary,
  OfferTimingFilter,
  ProductAnalyticsResponse,
  WeightDisplayUnit,
} from "@/lib/types";
import { FavoritePhotoPickerModal } from "./FavoritePhotoPickerModal";
import { ProductReferenceImage } from "./ProductReferenceImage";
import { StoreListsManager } from "./StoreListsManager";
import { WeightUnitToggle } from "./WeightUnitToggle";

interface FavoritesViewProps {
  postalCode: string;
  priceMatchStore?: string;
  defaultTimingFilter?: OfferTimingFilter;
  defaultOfferSort?: FavoriteOfferSort;
  weightUnit?: WeightDisplayUnit;
  onChangeWeightUnit?: (unit: WeightDisplayUnit) => void;
  flyers: FlyerSummary[];
  favoriteMerchants: FavoriteMerchant[];
  favoriteProducts: FavoriteProduct[];
  isInList?: (flyerItemId: number) => boolean;
  onOpenFlyer: (flyer: FlyerSummary) => void;
  onRemoveFavoriteMerchant: (merchantId: number) => void;
  onToggleFavoriteMerchant?: (flyer: FlyerSummary) => void;
  onAddFavoriteProduct: (
    query: string,
    targetPrice: number | null,
    label?: string,
    extra?: Partial<Pick<FavoriteProduct, "category" | "referenceImageUrl" | "pantryStatus">>
  ) => void;
  onUpdateFavoriteProduct?: (id: string, patch: Partial<FavoriteProduct>) => void;
  onRemoveFavoriteProduct: (id: string) => void;
  onAddStarterStores: () => void;
  onAddStarterProducts: () => void;
  onSelectItem: (item: FlyerItem) => void;
  flyersLoading?: boolean;
  customStoreFilters?: CustomStoreFilter[];
  onSaveCustomStoreFilter?: (filter: CustomStoreFilter) => void;
  onDeleteCustomStoreFilter?: (id: string) => void;
  onAddToList: (item: FlyerItem, options?: { isPriceMatch?: boolean }) => void;
  /** V4.3 : favori à rouvrir directement (retour depuis un circulaire) */
  focusFavoriteId?: string | null;
  /** V4.3 : Aperçu d'offre (grande photo, format, carrousel des magasins) */
  onPeekOffers?: (
    offers: OfferPeek[],
    index: number,
    context: { favoriteId: string; label: string }
  ) => void;
  /** V4.3 : ouvre le circulaire exactement à l'endroit où l'offre est affichée */
  onOpenInFlyer?: (offer: OfferPeek, context: { favoriteId: string; label: string }) => void;
}

const QUICK_STARTERS: Array<{
  query: string;
  label: string;
  target: number;
  emoji: string;
  category: FavoriteProductCategory;
}> = [
  { query: "Red Bull", label: "Red Bull", target: 7.49, emoji: "🐂", category: "Boissons" },
  { query: "Lait", label: "Lait (2 L / 4 L)", target: 4.49, emoji: "🥛", category: "Essentiels" },
  { query: "Beurre", label: "Beurre 454 g", target: 4.99, emoji: "🧈", category: "Essentiels" },
  { query: "Poulet halal", label: "Poulet halal", target: 6.49, emoji: "🍗", category: "Protéines" },
  { query: "Fromage cheddar", label: "Fromage cheddar", target: 4.99, emoji: "🧀", category: "Essentiels" },
  { query: "Café", label: "Café moulu / grains", target: 11.99, emoji: "☕", category: "Boissons" },
  { query: "Œufs", label: "Œufs (12 un.)", target: 3.49, emoji: "🥚", category: "Protéines" },
  { query: "Fraises", label: "Fraises fraîches", target: 2.99, emoji: "🍓", category: "Fruits & légumes" },
];

const PANTRY_CATEGORIES: Array<{ id: FavoriteProductCategory; emoji: string }> = [
  { id: "Boissons", emoji: "🥤" },
  { id: "Protéines", emoji: "🥩" },
  { id: "Essentiels", emoji: "🧈" },
  { id: "Fruits & légumes", emoji: "🥬" },
  { id: "Garde-manger", emoji: "🥫" },
  { id: "Maison", emoji: "🧴" },
  { id: "Autres", emoji: "🏷️" },
];


interface EnrichedWatchOffer {
  item: FlyerItem;
  anatomy: ProductAnatomy;
  timing: OfferTimingInfo;
  score10: number;
}

interface EvaluatedWatchRow {
  fav: FavoriteProduct;
  plan: FavoriteComparisonPlan;
  category: FavoriteProductCategory;
  /** All timing-matched offers before per-product personalization filters (used to discover brands/variants!) */
  allOffers: EnrichedWatchOffer[];
  /** Filtered & sorted offers according to fav.filters and fav.offerSort */
  offers: EnrichedWatchOffer[];
  /** Upcoming next-week offers ready as an automatic bridge when En cours has 0–2 offers */
  upcomingPreviewOffers: EnrichedWatchOffer[];
  facets: AvailableOfferFacets;
  effectiveSort: FavoriteOfferSort;
  filterPills: string[];
  best: EnrichedWatchOffer | null;
  signal: RadarSignal;
  signalBadge: string;
  signalReason: string;
  gaugePct: number;
  hitTarget: boolean;
  urgencyRank: number;
}

function evaluateWatchProduct(
  fav: FavoriteProduct,
  rawOffers: FlyerItem[],
  timingFilter: OfferTimingFilter,
  defaultSort: FavoriteOfferSort,
  now: Date,
  /** Audit déc. 2026 (§9.3) : la recherche de ce favori n'a pas encore répondu. */
  pending = false,
  weightUnit: WeightDisplayUnit = "100g"
): EvaluatedWatchRow {
  const category: FavoriteProductCategory =
    fav.category ?? suggestFavoriteCategory(fav.label || fav.query);
  const plan = resolveFavoriteComparisonPlan(fav);

  const matched = selectAlertMatches(rawOffers, plan.intentQuery, 40, {
    timingFilter,
    now,
    includeExpired: false,
  });

  const allOffers: EnrichedWatchOffer[] = matched.map((item) => ({
    item,
    anatomy: analyzeProductAnatomy(item),
    timing: resolveOfferTiming(item, now),
    score10: offerScore10(item),
  }));

  const effectiveSort: FavoriteOfferSort = fav.offerSort ?? defaultSort;

  // Smart bridge: when viewing "En cours", also inspect "Semaine prochaine" so Wednesday evening / preview deals are never hidden!
  let upcomingPreviewOffers: EnrichedWatchOffer[] = [];
  if (timingFilter === "active") {
    const upRaw = selectAlertMatches(rawOffers, plan.intentQuery, 24, {
      timingFilter: "upcoming",
      now,
      includeExpired: false,
    });
    const activeIds = new Set(allOffers.map((o) => o.item.id));
    const upEnriched: EnrichedWatchOffer[] = upRaw
      .filter((it) => !activeIds.has(it.id))
      .map((item) => ({
        item,
        anatomy: analyzeProductAnatomy(item),
        timing: resolveOfferTiming(item, now),
        score10: offerScore10(item),
      }));
    upcomingPreviewOffers = sortFavoriteOffers(
      applyFavoriteProductFilters(upEnriched, fav),
      effectiveSort
    );
  }

  // Facets include both active and upcoming offers when active is empty so brand/variant chips are always populated
  const facets = extractAvailableOfferFacets(
    allOffers.length > 0 ? allOffers : upcomingPreviewOffers
  );
  const filtered = applyFavoriteProductFilters(allOffers, fav);
  const enriched = sortFavoriteOffers(filtered, effectiveSort);
  const filterPills = summarizeFavoriteFilters(fav);

  const best = enriched[0] ?? null;

  if (!best || best.item.price === null) {
    const filteredOutCount = allOffers.length - enriched.length;
    const bestUp = upcomingPreviewOffers[0] ?? null;
    return {
      fav,
      plan,
      category,
      allOffers,
      offers: enriched,
      upcomingPreviewOffers,
      facets,
      effectiveSort,
      filterPills,
      best: null,
      signal: "none",
      signalBadge: pending
        ? "⏳ Recherche…"
        : filteredOutCount > 0
          ? "🎛️ Filtré (0 exact)"
          : bestUp
            ? `🟣 Sem. proc. (${upcomingPreviewOffers.length})`
            : timingFilter === "upcoming"
              ? "⚪ Pas en avant-première"
              : "⚪ Hors circulaire",
      signalReason: pending
        ? "Recherche dans les circulaires du Québec en cours…"
        : filteredOutCount > 0
          ? `${filteredOutCount} offre${filteredOutCount > 1 ? "s" : ""} masquée${filteredOutCount > 1 ? "s" : ""} par tes filtres personnalisés — élargis en mode Général si besoin.`
          : bestUp
            ? `Pas en spécial aujourd'hui, mais ${upcomingPreviewOffers.length} offre${upcomingPreviewOffers.length > 1 ? "s" : ""} dès la semaine prochaine (${bestUp.item.priceDisplay} chez ${bestUp.item.merchant}) !`
            : timingFilter === "upcoming"
              ? "Pas encore annoncé dans les circulaires de la semaine prochaine."
              : "Aucun spécial actif repéré dans les circulaires cette semaine.",
      gaugePct: 60,
      hitTarget: false,
      urgencyRank: bestUp ? 2 : fav.pantryStatus === "low" ? 3 : 4,
    };
  }

  const bestPrice = best.item.price;
  // Audit déc. 2026 (§9.3) : au-dessus de ta cible, jamais « Fais le plein ! » ni « En aubaine ».
  const {
    signal,
    badge: signalBadge,
    reason: signalReason,
    hitTarget,
  } = favoriteSignal({
    targetPrice: fav.targetPrice,
    bestPrice,
    perContainerPrice: best.anatomy.perContainerPrice,
    score10: best.score10,
    merchant: best.item.merchant,
  });
  // Même jauge que la fiche (§9.1) : position comparable (au $/100g, $/lb ou $/100ml si formats mélangés).
  const comparableRange = listedComparableRange(
    enriched.map((o) => o.item),
    { weightUnit, currentOffer: best.item }
  );
  const gaugePct =
    comparableRange.gaugePct ??
    (signal === "buy" ? 14 : signal === "ok" ? 46 : 78);

  const urgencyRank =
    signal === "buy" ? 0 : fav.pantryStatus === "low" ? 1 : signal === "ok" ? 2 : 3;

  return {
    fav,
    plan,
    category,
    allOffers,
    offers: enriched,
    upcomingPreviewOffers,
    facets,
    effectiveSort,
    filterPills,
    best,
    signal,
    signalBadge,
    signalReason,
    gaugePct,
    hitTarget,
    urgencyRank,
  };
}

function renderMiniSparkline(points: Array<{ price: number }>): React.ReactNode {
  if (points.length < 2) return null;
  const values = points.map((p) => p.price);
  const min = Math.min(...values) * 0.94;
  const max = Math.max(...values) * 1.06;
  const w = 180;
  const h = 42;
  const coords = values.map((v, i) => {
    const x = (i / (values.length - 1)) * (w - 12) + 6;
    const y = h - 6 - ((v - min) / (max - min || 1)) * (h - 14);
    return [x, y] as const;
  });
  const poly = coords.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(" ");
  const last = coords[coords.length - 1];
  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="w-full h-11 overflow-visible" aria-hidden="true">
      <polyline
        fill="none"
        stroke="var(--brand-ink, #114B3C)"
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
        points={poly}
      />
      <circle
        cx={last[0]}
        cy={last[1]}
        r="3.8"
        fill="#16A34A"
        stroke="var(--bg-card, #FFFFFF)"
        strokeWidth="1.6"
      />
    </svg>
  );
}

export function FavoritesView({
  postalCode,
  priceMatchStore = "Maxi",
  defaultTimingFilter = "active",
  defaultOfferSort = "unit",
  weightUnit = "100g",
  onChangeWeightUnit,
  flyers,
  favoriteMerchants,
  favoriteProducts,
  isInList,
  onOpenFlyer,
  onRemoveFavoriteMerchant,
  onToggleFavoriteMerchant,
  onAddFavoriteProduct,
  onUpdateFavoriteProduct,
  onRemoveFavoriteProduct,
  onAddStarterStores,
  onAddStarterProducts,
  onSelectItem,
  onAddToList,
  flyersLoading = false,
  customStoreFilters = [],
  onSaveCustomStoreFilter,
  onDeleteCustomStoreFilter,
  focusFavoriteId = null,
  onPeekOffers,
  onOpenInFlyer,
}: FavoritesViewProps) {
  const [newQuery, setNewQuery] = useState("");
  const [newTarget, setNewTarget] = useState("");
  const [newCategory, setNewCategory] = useState<FavoriteProductCategory | "auto">("auto");
  const [timingFilter, setTimingFilter] = useResettableState<OfferTimingFilter>(defaultTimingFilter);
  const [collectionFilter, setCollectionFilter] = useState<string>("all"); // "all" | "buy" | "low" | FavoriteProductCategory | "stores"
  const [selectedFavId, setSelectedFavId] = useState<string | null>(focusFavoriteId);
  const [formatFilter, setFormatFilter] = useState<ProductFormatBucket | "all">("all");
  const [mobileDetailOpen, setMobileDetailOpen] = useState(
    () => Boolean(focusFavoriteId) && typeof window !== "undefined" && window.innerWidth < 1024
  );
  // PERF-1 : l'onglet reste en mémoire ; un retour vers un favori précis (« ← Retour ») doit
  // quand même le sélectionner.
  const [prevFocusFavoriteId, setPrevFocusFavoriteId] = useState(focusFavoriteId);
  if (focusFavoriteId !== prevFocusFavoriteId) {
    setPrevFocusFavoriteId(focusFavoriteId);
    if (focusFavoriteId) {
      setSelectedFavId(focusFavoriteId);
      setMobileDetailOpen(typeof window !== "undefined" && window.innerWidth < 1024);
    }
  }

  // V4.1 Photo picker & per-product customization panel states
  const [photoPickerFav, setPhotoPickerFav] = useState<FavoriteProduct | null>(null);
  const [customizerOpen, setCustomizerOpen] = useState(false);
  const [customExcludeInput, setCustomExcludeInput] = useState("");
  const [customBrandInput, setCustomBrandInput] = useState("");

  // Inline editing states for the selected product card
  const [editingMeta, setEditingMeta] = useState(false);
  const [editLabelStr, setEditLabelStr] = useState("");
  const [editQueryStr, setEditQueryStr] = useState("");
  const [editTargetStr, setEditTargetStr] = useState("");
  const [editCategory, setEditCategory] = useState<FavoriteProductCategory>("Essentiels");

  const [pickerBanner, setPickerBanner] = useState<{
    merchantName: string;
    merchantLogo: string | null;
    flyers: FlyerSummary[];
  } | null>(null);

  // Fetch broad multi-store search results for every watched product (cached 15 min)
  const favSignature = `favs:v42:${postalCode}:${favoriteProducts
    .map((f) => `${f.id}:${f.query}:${f.label}`)
    .join(",")}`;
  const [cacheTick, setCacheTick] = useState(0);
  const [nowMs] = useState<number>(() => Date.now());

  const cachedRawByFavId = useMemo(() => {
    void cacheTick;
    return favoriteProducts.length
      ? // PERF-3 : dernier résultat connu (gardé sur l'appareil) pendant la mise à jour.
        getClientCache<Record<string, FlyerItem[]>>(favSignature) ??
          getStaleClientCache<Record<string, FlyerItem[]>>(favSignature)
      : {};
  }, [favoriteProducts.length, favSignature, cacheTick]);
  const rawByFavId = useMemo(() => cachedRawByFavId ?? {}, [cachedRawByFavId]);
  const checking = favoriteProducts.length > 0 && cachedRawByFavId === undefined;

  useEffect(() => {
    if (!favoriteProducts.length) return;
    if (getClientCache<Record<string, FlyerItem[]>>(favSignature) !== undefined) return;
    let cancelled = false;

    // Audit déc. 2026 (§3.1, PERF-6) : un échec ou un résultat incomplet n'est jamais gardé
    // 15 minutes comme « aucune offre » ; il est redemandé au prochain passage (1 minute au plus).
    let anyFailure = false;
    Promise.all(
      favoriteProducts.map(async (fav) => {
        const searchKey = `search:broad:v43:${fav.query.trim().toLowerCase()}:${fav.label.trim().toLowerCase()}:${postalCode}`;
        const existing = getClientCache<FlyerItem[]>(searchKey);
        if (existing) {
          return [fav.id, existing] as const;
        }
        try {
          const r = await fetch(
            `/api/search?q=${encodeURIComponent(fav.query)}&label=${encodeURIComponent(
              fav.label
            )}&broad=1&postalCode=${encodeURIComponent(postalCode)}`
          );
          if (!r.ok) throw new Error(`HTTP ${r.status}`);
          const data = (await r.json()) as { items?: FlyerItem[]; complete?: boolean };
          const all = data.items ?? [];
          if (data.complete === false) anyFailure = true;
          else setClientCache(searchKey, all);
          return [fav.id, all] as const;
        } catch {
          anyFailure = true;
          return [fav.id, []] as const;
        }
      })
    ).then((entries) => {
      if (!cancelled) {
        setClientCache(favSignature, Object.fromEntries(entries), anyFailure ? 60 * 1000 : undefined);
        setCacheTick((t) => t + 1);
      }
    });

    return () => {
      cancelled = true;
    };
  }, [favoriteProducts, postalCode, favSignature]);

  // Evaluate all watched products against timing filter + per-product filters + sort
  const evaluatedRows = useMemo(() => {
    const now = new Date();
    return favoriteProducts
      .map((fav) =>
        evaluateWatchProduct(
          fav,
          rawByFavId[fav.id] ?? [],
          timingFilter,
          defaultOfferSort,
          now,
          checking && rawByFavId[fav.id] === undefined,
          weightUnit
        )
      )
      .sort((a, b) => a.urgencyRank - b.urgencyRank);
  }, [favoriteProducts, rawByFavId, timingFilter, defaultOfferSort, checking, weightUnit]);

  const buyCount = useMemo(
    () => evaluatedRows.filter((r) => r.signal === "buy").length,
    [evaluatedRows]
  );
  const targetCount = useMemo(
    () => evaluatedRows.filter((r) => r.hitTarget).length,
    [evaluatedRows]
  );
  const lowPantryCount = useMemo(
    () => evaluatedRows.filter((r) => r.fav.pantryStatus === "low").length,
    [evaluatedRows]
  );

  // Filter rows by active Pantry collection pill
  const filteredRows = useMemo(() => {
    return evaluatedRows.filter((row) => {
      if (collectionFilter === "all" || collectionFilter === "stores") return true;
      if (collectionFilter === "buy") return row.signal === "buy";
      if (collectionFilter === "target") return row.hitTarget;
      if (collectionFilter === "low") return row.fav.pantryStatus === "low";
      return row.category === collectionFilter;
    });
  }, [evaluatedRows, collectionFilter]);

  const activeRow = useMemo(() => {
    if (!filteredRows.length) return evaluatedRows[0] ?? null;
    return filteredRows.find((r) => r.fav.id === selectedFavId) ?? filteredRows[0];
  }, [filteredRows, evaluatedRows, selectedFavId]);

  // Fetch deep 90d historical analytics for the currently selected product card (#1)
  const bestSelectedOffer = activeRow?.best?.item ?? null;
  const analyticsKey = bestSelectedOffer
    ? analyticsCacheKey(bestSelectedOffer.id, postalCode, "90d")
    : "";
  const [analyticsTick, setAnalyticsTick] = useState(0);
  void analyticsTick;
  const selectedAnalytics = analyticsKey
    ? getClientCache<ProductAnalyticsResponse>(analyticsKey) ?? null
    : null;

  useEffect(() => {
    if (!bestSelectedOffer || !analyticsKey) return;
    if (getClientCache<ProductAnalyticsResponse>(analyticsKey) !== undefined) return;
    let cancelled = false;
    // Même demande et même clé que la fiche produit et l'inspecteur (audit déc. 2026, §6.1).
    const params = analyticsRequestParams(bestSelectedOffer, postalCode, "90d");

    fetch(`/api/analytics?${params.toString()}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((data: ProductAnalyticsResponse | null) => {
        if (!cancelled && data) {
          setClientCache(analyticsKey, data, 15 * 60 * 1000);
          setAnalyticsTick((t) => t + 1);
        }
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, [bestSelectedOffer, analyticsKey, postalCode]);

  // Dynamic format buckets for the selected product (e.g. Red Bull -> Pack 4 / Pack 12 / Caisse 24 / Unitaire)
  const availableFormatBuckets = useMemo(() => {
    if (!activeRow) return [];
    const map = new Map<ProductFormatBucket, { bucket: ProductFormatBucket; label: string; count: number }>();
    for (const o of activeRow.offers) {
      const curr = map.get(o.anatomy.formatBucket);
      if (curr) {
        curr.count += 1;
      } else {
        map.set(o.anatomy.formatBucket, {
          bucket: o.anatomy.formatBucket,
          label: o.anatomy.formatBucketLabel,
          count: 1,
        });
      }
    }
    return Array.from(map.values());
  }, [activeRow]);

  const displayedSelectedOffers = useMemo(() => {
    if (!activeRow) return [];
    if (formatFilter === "all") return activeRow.offers;
    const list = activeRow.offers.filter((o) => o.anatomy.formatBucket === formatFilter);
    return list.length > 0 ? list : activeRow.offers;
  }, [activeRow, formatFilter]);

  const handleSelectRow = useCallback((row: EvaluatedWatchRow) => {
    setSelectedFavId(row.fav.id);
    setFormatFilter("all");
    setEditingMeta(false);
    setCustomizerOpen(false);
    setCustomExcludeInput("");
    setCustomBrandInput("");
    if (typeof window !== "undefined" && window.innerWidth < 1024) {
      setMobileDetailOpen(true);
    }
  }, []);

  const handleOpenEditMeta = (row: EvaluatedWatchRow) => {
    setEditLabelStr(row.fav.label);
    setEditQueryStr(row.fav.query);
    setEditTargetStr(row.fav.targetPrice !== null ? String(row.fav.targetPrice) : "");
    setEditCategory(row.category);
    setEditingMeta(true);
  };

  const handleSaveEditMeta = (favId: string) => {
    if (!onUpdateFavoriteProduct) return;
    const parsedTarget = Number.parseFloat(editTargetStr.replace(",", ".").replace(/[^0-9.]/g, ""));
    const cleanLabel = editLabelStr.trim();
    const cleanQuery = editQueryStr.trim();
    onUpdateFavoriteProduct(favId, {
      ...(cleanLabel ? { label: cleanLabel } : {}),
      ...(cleanQuery ? { query: cleanQuery } : {}),
      targetPrice: Number.isFinite(parsedTarget) && parsedTarget > 0 ? Math.round(parsedTarget * 100) / 100 : null,
      category: editCategory,
    });
    setEditingMeta(false);
  };

  const updateFavoriteFilters = useCallback(
    (fav: FavoriteProduct, patch: Partial<FavoriteProductFilters>) => {
      if (!onUpdateFavoriteProduct) return;
      onUpdateFavoriteProduct(fav.id, {
        filters: {
          ...(fav.filters ?? {}),
          ...patch,
        },
      });
    },
    [onUpdateFavoriteProduct]
  );

  const handleAddAllBuyDeals = () => {
    for (const row of evaluatedRows) {
      if (row.signal === "buy" && row.best) {
        if (!isInList || !isInList(row.best.item.id)) {
          onAddToList(row.best.item);
        }
      }
    }
  };

  // Suggested banners for Favorite Stores section
  const suggestedBanners = useMemo(() => {
    const favKeys = new Set(favoriteMerchants.map((m) => merchantCanonicalKey(m.merchantName)));
    const seen = new Set<string>();
    const list: FlyerSummary[] = [];
    for (const f of flyers) {
      if (!f.isMajorQuebecGrocery) continue;
      const key = merchantCanonicalKey(f.merchant);
      if (favKeys.has(key) || seen.has(key)) continue;
      seen.add(key);
      list.push(f);
      if (list.length >= 6) break;
    }
    return list;
  }, [flyers, favoriteMerchants]);

  const handleBannerCardClick = (
    merchantName: string,
    merchantLogo: string | null,
    matchingFlyers: FlyerSummary[]
  ) => {
    if (matchingFlyers.length === 0) return;
    if (matchingFlyers.length === 1) {
      onOpenFlyer(matchingFlyers[0]);
    } else {
      setPickerBanner({ merchantName, merchantLogo, flyers: matchingFlyers });
    }
  };

  // Audit déc. 2026 (§9.1) + normalisation au prix unitaire : Bas / Méd. / Haut et la jauge
  // comparent les offres affichées sur LA MÊME échelle ($/100g, $/lb ou $/100ml si formats mélangés).
  const displayedBestOffer = displayedSelectedOffers[0] ?? activeRow?.best ?? null;
  const selectedRadar = useMemo(
    () =>
      listedComparableRange(
        displayedSelectedOffers.map((o) => o.item),
        { weightUnit, currentOffer: displayedBestOffer?.item ?? null }
      ),
    [displayedSelectedOffers, weightUnit, displayedBestOffer]
  );
  const selectedGaugePct = useMemo(() => {
    if (!activeRow) return 50;
    if (selectedRadar.gaugePct !== null) return selectedRadar.gaugePct;
    if (formatFilter !== "all") return 50;
    return activeRow.gaugePct;
  }, [activeRow, selectedRadar, formatFilter]);

  // Reusable Full Detail Card (#1) for Desktop right pane & Mobile sheet
  const renderDetailCard = (row: EvaluatedWatchRow) => {
    const best = row.best;
    const isLow = row.fav.pantryStatus === "low";
    const daysSincePurchase = row.fav.lastPurchasedAt
      ? Math.max(0, Math.floor((nowMs - Date.parse(row.fav.lastPurchasedAt)) / 86400000))
      : null;

    const currentFilters = row.fav.filters ?? {};
    const scope = currentFilters.scope ?? "general";
    const excludePlant = isPlantBasedExcludedForFavorite(row.fav);
    const excludeTerms = currentFilters.excludeTerms ?? [];
    const selectedBrands = currentFilters.brands ?? [];
    const selectedVariants = currentFilters.includeVariants ?? [];
    const selectedMerchants = currentFilters.allowedMerchants ?? [];
    const exclusionPresets = getSmartExclusionPresets(`${row.fav.label} ${row.fav.query}`);

    const toggleListValue = (list: string[], value: string) => {
      const normVal = normalizeSearchText(value);
      const exists = list.some((x) => normalizeSearchText(x) === normVal);
      return exists ? list.filter((x) => normalizeSearchText(x) !== normVal) : [...list, value];
    };

    const containerShort = row.facets.containerUnitShort || "u.";

    return (
      <div className="qc-card bg-white p-4 sm:p-5 space-y-4">
        {/* Hero Header with Real Studio Product Photo + Photo Picker Button */}
        <div className="flex items-start gap-3.5">
          <div className="flex flex-col items-center gap-1.5 shrink-0">
            <ProductReferenceImage
              query={row.fav.query}
              label={row.fav.label}
              customImageUrl={row.fav.referenceImageUrl}
              isLocked={Boolean(row.fav.referenceImageLocked)}
              autoImageUrl={row.fav.autoImageUrl}
              fallbackOfferImageUrl={best?.item.cutoutImageUrl}
              onResolvedImage={
                onUpdateFavoriteProduct
                  ? (url) => {
                      if (!row.fav.referenceImageLocked && !row.fav.autoImageUrl) {
                        onUpdateFavoriteProduct(row.fav.id, { autoImageUrl: url });
                      }
                    }
                  : undefined
              }
              onEditClick={
                onUpdateFavoriteProduct ? () => setPhotoPickerFav(row.fav) : undefined
              }
              sizeClass="h-20 w-20"
              showRefBadge
            />
            {onUpdateFavoriteProduct && (
              <button
                type="button"
                onClick={() => setPhotoPickerFav(row.fav)}
                className="inline-flex items-center gap-1 rounded-lg border border-[#E5DFD3] bg-[#FAF8F4] px-2 py-0.5 text-[10px] font-bold text-[#114B3C] hover:border-[#114B3C] hover:bg-[#E6F2EE] transition cursor-pointer"
                title="Choisir une photo dans la banque de base, coller (Ctrl+V) ou importer ta propre image"
              >
                <Camera className="h-3 w-3" />
                Photo
              </button>
            )}
          </div>

          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex flex-wrap items-center justify-between gap-1.5">
              <div className="flex flex-wrap items-center gap-1.5">
                <span
                  className={`rounded-full px-2.5 py-0.5 text-[11px] font-extrabold ${
                    row.signal === "buy"
                      ? "bg-[#E6F2EE] text-[#114B3C]"
                      : row.signal === "ok"
                        ? "bg-[#FDF4E3] text-[#8F5D0B]"
                        : row.signal === "wait"
                          ? "bg-[#FCECE7] text-[#D94E28]"
                          : "bg-[#F4F1EA] text-[#535C57]"
                  }`}
                >
                  {row.signalBadge}
                </span>
                <span className="rounded-full border border-[#E5DFD3] bg-[#FAF8F4] px-2 py-0.5 text-[10px] font-bold text-[#535C57]">
                  {row.category}
                </span>
              </div>

              <div className="flex items-center gap-1">
                {onUpdateFavoriteProduct && (
                  <button
                    type="button"
                    onClick={() => (editingMeta ? setEditingMeta(false) : handleOpenEditMeta(row))}
                    className="rounded-lg border border-[#E5DFD3] bg-[#FAF8F4] p-1.5 text-[#535C57] hover:border-[#114B3C] hover:text-[#114B3C] cursor-pointer"
                    title="Modifier le nom, le mot-clé comparé, le prix cible ou la catégorie"
                    aria-label="Modifier ce produit suivi"
                  >
                    <Pencil className="h-3.5 w-3.5" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    onRemoveFavoriteProduct(row.fav.id);
                    setMobileDetailOpen(false);
                  }}
                  className="rounded-lg border border-[#E5DFD3] bg-[#FAF8F4] p-1.5 text-[#7F8782] hover:bg-[#FCECE7] hover:text-[#D94E28] cursor-pointer"
                  aria-label={`Supprimer ${row.fav.label}`}
                  title="Retirer des favoris"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

            <h3 className="text-base sm:text-lg font-extrabold text-[#181C1A] leading-snug">
              {row.fav.label}
            </h3>

            {best ? (
              <div className="flex flex-wrap items-baseline gap-2">
                <span className="font-mono text-xl font-black text-[#D94E28] tabular-nums">
                  {best.item.priceDisplay}
                </span>
                {(() => {
                  const heroBadge =
                    best.anatomy.perContainerBadge ??
                    formatUnitBadge(best.item.unitInfo, weightUnit) ??
                    convertWeightBadgeText(best.anatomy.unitPriceBadge, weightUnit);
                  return heroBadge ? (
                    <span
                      data-testid="favorite-hero-unit-badge"
                      className="rounded-lg bg-[#E6F2EE] border border-[#B6DDD0] px-2 py-0.5 font-mono text-xs font-extrabold text-[#114B3C]"
                    >
                      {heroBadge}
                    </span>
                  ) : null;
                })()}
                <span className="text-xs font-bold text-[#535C57]">
                  chez <strong className="text-[#181C1A]">{best.item.merchant}</strong>
                </span>
              </div>
            ) : (
              <p className="text-xs text-[#7F8782]">{row.signalReason}</p>
            )}
          </div>
        </div>

        {/* Inline Name, Search Keyword, Target Price & Category Editor */}
        {editingMeta && onUpdateFavoriteProduct && (
          <div className="rounded-xl border border-[#B6DDD0] bg-[#F3FAF7] p-3 space-y-2.5 text-xs">
            <div className="font-extrabold text-[#114B3C] flex items-center justify-between">
              <span>Personnaliser le produit &amp; la comparaison</span>
              <button
                type="button"
                onClick={() => setEditingMeta(false)}
                className="text-[#535C57] hover:text-[#181C1A] cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <label className="space-y-1">
                <span className="text-[11px] font-bold text-[#535C57]">Nom affiché</span>
                <input
                  type="text"
                  value={editLabelStr}
                  onChange={(e) => setEditLabelStr(e.target.value)}
                  placeholder="ex. Beurre 454 g"
                  className="w-full rounded-lg border border-[#D5CEC0] bg-white px-2.5 py-1.5 text-xs font-semibold"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[11px] font-bold text-[#535C57]">
                  Mot-clé comparé dans les circulaires
                </span>
                <input
                  type="text"
                  value={editQueryStr}
                  onChange={(e) => setEditQueryStr(e.target.value)}
                  placeholder="ex. beurre, lait, poulet…"
                  className="w-full rounded-lg border border-[#D5CEC0] bg-white px-2.5 py-1.5 text-xs font-mono"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[11px] font-bold text-[#535C57]">Prix cible ($)</span>
                <input
                  type="text"
                  value={editTargetStr}
                  onChange={(e) => setEditTargetStr(e.target.value)}
                  placeholder="ex. 4.99"
                  className="w-full rounded-lg border border-[#D5CEC0] bg-white px-2.5 py-1.5 font-mono text-xs"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[11px] font-bold text-[#535C57]">Collection Garde-manger</span>
                <select
                  value={editCategory}
                  onChange={(e) => setEditCategory(e.target.value as FavoriteProductCategory)}
                  className="w-full rounded-lg border border-[#D5CEC0] bg-white px-2.5 py-1.5 text-xs font-semibold"
                >
                  {PANTRY_CATEGORIES.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.emoji} {c.id}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            {row.plan.broadFamilyQuery && editQueryStr.toLowerCase() !== row.plan.broadFamilyQuery.toLowerCase() && (
              <button
                type="button"
                onClick={() => setEditQueryStr(row.plan.broadFamilyQuery!)}
                className="text-[11px] font-bold text-[#114B3C] underline cursor-pointer"
              >
                💡 Utiliser la recherche large recommandée : « {row.plan.broadFamilyQuery} »
              </button>
            )}
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => {
                  setEditingMeta(false);
                  setPhotoPickerFav(row.fav);
                }}
                className="inline-flex items-center gap-1 rounded-lg border border-[#114B3C]/30 bg-white px-2.5 py-1.5 text-[11px] font-bold text-[#114B3C] hover:bg-[#E6F2EE] cursor-pointer"
              >
                <Camera className="h-3.5 w-3.5" />
                Changer la photo…
              </button>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setEditingMeta(false)}
                  className="rounded-lg border border-[#E5DFD3] bg-white px-3 py-1.5 font-bold text-[#535C57] cursor-pointer"
                >
                  Annuler
                </button>
                <button
                  type="button"
                  onClick={() => handleSaveEditMeta(row.fav.id)}
                  className="rounded-lg bg-[#114B3C] px-3 py-1.5 font-extrabold text-white cursor-pointer"
                >
                  Enregistrer
                </button>
              </div>
            </div>
          </div>
        )}

        {/* V4.1/V4.2 BROAD VS PRECISE PER-PRODUCT PERSONALIZATION PANEL */}
        {onUpdateFavoriteProduct && (
          <div className="rounded-xl border border-[#E5DFD3] bg-[#FAF8F4] p-3 space-y-2.5 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 font-extrabold text-[#181C1A]">
                <SlidersHorizontal className="h-3.5 w-3.5 text-[#114B3C]" />
                <span>Précision du suivi</span>
                <span className="font-mono text-[10px] font-bold text-[#7F8782]">
                  ({row.offers.length}/{row.allOffers.length} offres)
                </span>
              </div>

              <div className="flex items-center gap-1.5">
                <div
                  className="inline-flex rounded-lg border border-[#D5CEC0] bg-white p-0.5 text-[11px] font-bold"
                  role="group"
                  aria-label="Portée du suivi produit"
                >
                  <button
                    type="button"
                    onClick={() => updateFavoriteFilters(row.fav, { scope: "general" })}
                    className={`rounded-md px-2 py-0.5 transition cursor-pointer ${
                      scope === "general"
                        ? "bg-[#114B3C] text-white"
                        : "text-[#535C57] hover:text-[#181C1A]"
                    }`}
                    title="Toutes les marques compatibles de cette catégorie dans toutes les circulaires"
                  >
                    🌐 Général
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      updateFavoriteFilters(row.fav, { scope: "precise" });
                      setCustomizerOpen(true);
                    }}
                    className={`rounded-md px-2 py-0.5 transition cursor-pointer ${
                      scope === "precise"
                        ? "bg-[#D94E28] text-white"
                        : "text-[#535C57] hover:text-[#181C1A]"
                    }`}
                    title="Choisir tes marques, variantes (ex. 2 %, sans lactose, salé, bio) et magasins précis"
                  >
                    🎯 Précis
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => setCustomizerOpen((v) => !v)}
                  className="inline-flex items-center gap-1 rounded-lg border border-[#E5DFD3] bg-white px-2 py-1 text-[11px] font-bold text-[#114B3C] hover:border-[#114B3C] cursor-pointer"
                  aria-expanded={customizerOpen}
                >
                  <span>{customizerOpen ? "Masquer" : "Critères"}</span>
                  {customizerOpen ? (
                    <ChevronUp className="h-3 w-3" />
                  ) : (
                    <ChevronDown className="h-3 w-3" />
                  )}
                </button>
              </div>
            </div>

            {/* Compact active criteria pills when collapsed */}
            {!customizerOpen && (
              <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
                <span className="rounded-full bg-white border border-[#E5DFD3] px-2 py-0.5 font-bold text-[#535C57]">
                  {scope === "general"
                    ? row.plan.familyLabel
                      ? `Comparé partout : ${row.plan.familyLabel}`
                      : "Toutes les marques compatibles"
                    : "Mode précis activé"}
                </span>
                {row.plan.isPureBrandOnly && row.plan.broadFamilyQuery && (
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateFavoriteProduct(row.fav.id, {
                        query: row.plan.broadFamilyQuery!,
                      })
                    }
                    className="rounded-full bg-white border border-[#114B3C]/35 px-2 py-0.5 font-bold text-[#114B3C] hover:bg-[#E6F2EE] cursor-pointer"
                    title="Inclure aussi toutes les marques concurrentes de cette catégorie"
                  >
                    + Toutes marques ({row.plan.familyLabel ?? row.plan.broadFamilyQuery})
                  </button>
                )}
                {row.filterPills.map((p) => (
                  <span
                    key={p}
                    className="rounded-full bg-[#E6F2EE] border border-[#B6DDD0] px-2 py-0.5 font-bold text-[#114B3C]"
                  >
                    {p}
                  </span>
                ))}
              </div>
            )}

            {/* Expanded Interactive Personalization Controls */}
            {customizerOpen && (
              <div className="space-y-3 pt-2 border-t border-[#E5DFD3]">
                {/* Smart Exclusions (Active in BOTH General and Precise modes!) */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-extrabold text-[#181C1A]">
                      🚫 Exclusions intelligentes (actives même en mode Général)
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {exclusionPresets.map((preset) => {
                      const active = preset.isPlantBasedToggle
                        ? excludePlant
                        : preset.terms.every((t) =>
                            excludeTerms.some(
                              (e) => normalizeSearchText(e) === normalizeSearchText(t)
                            )
                          );
                      return (
                        <button
                          key={preset.id}
                          type="button"
                          onClick={() => {
                            if (preset.isPlantBasedToggle) {
                              updateFavoriteFilters(row.fav, { excludePlantBased: !excludePlant });
                            } else {
                              const nextTerms = active
                                ? excludeTerms.filter(
                                    (e) =>
                                      !preset.terms.some(
                                        (t) => normalizeSearchText(t) === normalizeSearchText(e)
                                      )
                                  )
                                : Array.from(new Set([...excludeTerms, ...preset.terms]));
                              updateFavoriteFilters(row.fav, { excludeTerms: nextTerms });
                            }
                          }}
                          className={`rounded-lg border px-2 py-1 text-[11px] font-bold transition cursor-pointer ${
                            active
                              ? "border-[#D94E28] bg-[#FCECE7] text-[#B83B19]"
                              : "border-[#E5DFD3] bg-white text-[#535C57] hover:border-[#D94E28]"
                          }`}
                        >
                          {active ? "🚫 " : "+ Exclure "}
                          {preset.label}
                        </button>
                      );
                    })}

                    {/* Custom excluded terms badges */}
                    {excludeTerms
                      .filter(
                        (t) =>
                          !exclusionPresets.some((p) =>
                            p.terms.some((pt) => normalizeSearchText(pt) === normalizeSearchText(t))
                          )
                      )
                      .map((term) => (
                        <button
                          key={term}
                          type="button"
                          onClick={() =>
                            updateFavoriteFilters(row.fav, {
                              excludeTerms: excludeTerms.filter((x) => x !== term),
                            })
                          }
                          className="inline-flex items-center gap-1 rounded-lg border border-[#D94E28] bg-[#FCECE7] px-2 py-1 text-[11px] font-bold text-[#B83B19] cursor-pointer"
                          title="Cliquer pour retirer cette exclusion"
                        >
                          🚫 {term} <X className="h-2.5 w-2.5" />
                        </button>
                      ))}
                  </div>

                  {/* Add any custom excluded keyword */}
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      const clean = customExcludeInput.trim();
                      if (clean.length < 2) return;
                      updateFavoriteFilters(row.fav, {
                        excludeTerms: Array.from(new Set([...excludeTerms, clean])),
                      });
                      setCustomExcludeInput("");
                    }}
                    className="flex gap-1.5 pt-0.5"
                  >
                    <input
                      type="text"
                      value={customExcludeInput}
                      onChange={(e) => setCustomExcludeInput(e.target.value)}
                      placeholder="Exclure un mot (ex. chocolat, sans sucre, bio…)"
                      className="flex-1 rounded-lg border border-[#D5CEC0] bg-white px-2.5 py-1 text-[11px]"
                    />
                    <button
                      type="submit"
                      className="rounded-lg border border-[#D5CEC0] bg-white px-2.5 py-1 text-[11px] font-bold text-[#181C1A] hover:border-[#D94E28] hover:text-[#D94E28] cursor-pointer"
                    >
                      + Exclure
                    </button>
                  </form>
                </div>

                {/* Detected Brands (Clicking any brand auto-switches to Precise mode!) */}
                <div className="space-y-1.5 border-t border-[#EFEAE0] pt-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-extrabold text-[#181C1A]">
                      🏷️ Marques détectées dans les circulaires
                    </span>
                    {selectedBrands.length > 0 && (
                      <button
                        type="button"
                        onClick={() => updateFavoriteFilters(row.fav, { brands: [] })}
                        className="text-[10px] font-bold text-[#D94E28] underline cursor-pointer"
                      >
                        Toutes les marques
                      </button>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {row.facets.brands.length === 0 && selectedBrands.length === 0 ? (
                      <span className="text-[11px] text-[#7F8782]">
                        Aucune marque spécifique détectée dans les offres actuelles — ajoute-en une manuellement ci-dessous.
                      </span>
                    ) : (
                      Array.from(
                        new Set([...row.facets.brands.map((b) => b.value), ...selectedBrands])
                      ).map((brandName) => {
                        const count =
                          row.facets.brands.find(
                            (b) => normalizeSearchText(b.value) === normalizeSearchText(brandName)
                          )?.count ?? 0;
                        const active =
                          scope === "precise" &&
                          selectedBrands.some(
                            (b) => normalizeSearchText(b) === normalizeSearchText(brandName)
                          );
                        return (
                          <button
                            key={brandName}
                            type="button"
                            onClick={() => {
                              const nextBrands = toggleListValue(selectedBrands, brandName);
                              updateFavoriteFilters(row.fav, {
                                scope: "precise",
                                brands: nextBrands,
                              });
                            }}
                            className={`rounded-lg border px-2 py-1 text-[11px] font-bold transition cursor-pointer ${
                              active
                                ? "border-[#114B3C] bg-[#114B3C] text-white"
                                : "border-[#E5DFD3] bg-white text-[#181C1A] hover:border-[#114B3C]"
                            }`}
                          >
                            {brandName}
                            {count > 0 && (
                              <span className="ml-1 opacity-70 font-mono text-[10px]">
                                ({count})
                              </span>
                            )}
                          </button>
                        );
                      })
                    )}
                  </div>

                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      const clean = customBrandInput.trim();
                      if (clean.length < 2) return;
                      updateFavoriteFilters(row.fav, {
                        scope: "precise",
                        brands: Array.from(new Set([...selectedBrands, clean])),
                      });
                      setCustomBrandInput("");
                    }}
                    className="flex gap-1.5 pt-0.5"
                  >
                    <input
                      type="text"
                      value={customBrandInput}
                      onChange={(e) => setCustomBrandInput(e.target.value)}
                      placeholder="Ajouter une marque précise (ex. Natrel, Québon, Lactantia…)"
                      className="flex-1 rounded-lg border border-[#D5CEC0] bg-white px-2.5 py-1 text-[11px]"
                    />
                    <button
                      type="submit"
                      className="rounded-lg border border-[#D5CEC0] bg-white px-2.5 py-1 text-[11px] font-bold text-[#114B3C] hover:border-[#114B3C] cursor-pointer"
                    >
                      + Marque
                    </button>
                  </form>
                </div>

                {/* Detected Variants / Attributes (2 %, 3.25 %, Sans lactose, Bio, Sans sucre, Halal...) */}
                {row.facets.variants.length > 0 && (
                  <div className="space-y-1.5 border-t border-[#EFEAE0] pt-2.5">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-extrabold text-[#181C1A]">
                        ✨ Variantes &amp; caractéristiques détectées
                      </span>
                      {selectedVariants.length > 0 && (
                        <button
                          type="button"
                          onClick={() => updateFavoriteFilters(row.fav, { includeVariants: [] })}
                          className="text-[10px] font-bold text-[#D94E28] underline cursor-pointer"
                        >
                          Toutes
                        </button>
                      )}
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {row.facets.variants.map((v) => {
                        const active =
                          scope === "precise" && selectedVariants.includes(v.id);
                        return (
                          <button
                            key={v.id}
                            type="button"
                            onClick={() => {
                              const nextVariants = selectedVariants.includes(v.id)
                                ? selectedVariants.filter((x) => x !== v.id)
                                : [...selectedVariants, v.id];
                              updateFavoriteFilters(row.fav, {
                                scope: "precise",
                                includeVariants: nextVariants,
                              });
                            }}
                            className={`rounded-lg border px-2 py-1 text-[11px] font-bold transition cursor-pointer ${
                              active
                                ? "border-[#114B3C] bg-[#114B3C] text-white"
                                : "border-[#E5DFD3] bg-white text-[#181C1A] hover:border-[#114B3C]"
                            }`}
                          >
                            {v.label}{" "}
                            <span className="opacity-70 font-mono text-[10px]">({v.count})</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Detected Stores Whitelist */}
                {row.facets.merchants.length > 1 && (
                  <div className="space-y-1.5 border-t border-[#EFEAE0] pt-2.5">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-extrabold text-[#181C1A]">
                        🏪 Limiter à certains magasins (optionnel)
                      </span>
                      {selectedMerchants.length > 0 && (
                        <button
                          type="button"
                          onClick={() => updateFavoriteFilters(row.fav, { allowedMerchants: [] })}
                          className="text-[10px] font-bold text-[#D94E28] underline cursor-pointer"
                        >
                          Tous
                        </button>
                      )}
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {row.facets.merchants.map((m) => {
                        const active =
                          scope === "precise" &&
                          selectedMerchants.some(
                            (sm) => sm.toLowerCase() === m.value.toLowerCase()
                          );
                        return (
                          <button
                            key={m.value}
                            type="button"
                            onClick={() => {
                              const nextMerchants = toggleListValue(selectedMerchants, m.value);
                              updateFavoriteFilters(row.fav, {
                                scope: "precise",
                                allowedMerchants: nextMerchants,
                              });
                            }}
                            className={`rounded-lg border px-2 py-1 text-[11px] font-bold transition cursor-pointer ${
                              active
                                ? "border-[#114B3C] bg-[#114B3C] text-white"
                                : "border-[#E5DFD3] bg-white text-[#535C57] hover:border-[#114B3C]"
                            }`}
                          >
                            {m.value}{" "}
                            <span className="opacity-70 font-mono text-[10px]">({m.count})</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                <div className="flex justify-end pt-1 border-t border-[#EFEAE0]">
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateFavoriteProduct(row.fav.id, {
                        filters: { scope: "general" },
                      })
                    }
                    className="inline-flex items-center gap-1 rounded-lg border border-[#E5DFD3] bg-white px-2.5 py-1 text-[11px] font-bold text-[#535C57] hover:border-[#114B3C] hover:text-[#114B3C] cursor-pointer"
                  >
                    <RotateCcw className="h-3 w-3" />
                    Réinitialiser en mode Général
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Google Flights / Hopper Style Price Gauge + 90d Sparkline */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="rounded-xl border border-[#EFEAE0] bg-[#FAF8F4] p-3 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-1.5 text-xs">
              <span className="font-extrabold text-[#181C1A] inline-flex items-center gap-1.5">
                Position parmi les offres de la semaine
                {selectedRadar.mode === "unit" && selectedRadar.unitSuffix && (
                  <span className="rounded-md bg-[#E6F2EE] border border-[#B6DDD0] px-1.5 py-0.2 font-mono text-[10px] font-extrabold text-[#114B3C]">
                    ${selectedRadar.unitSuffix}
                  </span>
                )}
              </span>
              {row.fav.targetPrice !== null && (
                <span className="font-mono text-[11px] font-bold text-[#114B3C]">
                  🎯 Cible ≤ {formatCAD(row.fav.targetPrice)}
                </span>
              )}
            </div>

            {selectedRadar.count > 0 && (
              <div
                className="relative h-2.5 rounded-full"
                style={{
                  background:
                    "linear-gradient(90deg, #16A34A 0%, #16A34A 32%, #EAB308 58%, #DC2626 100%)",
                }}
              >
                <div
                  data-testid="radar-gauge-dot"
                  data-gauge-pct={selectedGaugePct}
                  className="qc-keep-light absolute top-1/2 -translate-y-1/2 -translate-x-1/2 h-4 w-4 rounded-full bg-white border-2 border-[#181C1A] shadow"
                  style={{ left: `${selectedGaugePct}%` }}
                />
              </div>
            )}

            <div className="flex flex-wrap justify-between gap-x-2 text-[10px] font-mono text-[#7F8782]" data-testid="radar-stats">
              <span>
                Bas{" "}
                {selectedRadar.minValue !== null
                  ? `${formatCAD(selectedRadar.minValue)}${selectedRadar.unitSuffix}`
                  : "—"}
              </span>
              <span>
                Méd.{" "}
                {selectedRadar.medianValue !== null
                  ? `${formatCAD(selectedRadar.medianValue)}${selectedRadar.unitSuffix}`
                  : "—"}
              </span>
              <span>
                Haut{" "}
                {selectedRadar.maxValue !== null
                  ? `${formatCAD(selectedRadar.maxValue)}${selectedRadar.unitSuffix}`
                  : "—"}
              </span>
            </div>
            <p className="text-[10px] text-[#7F8782]" data-testid="radar-caption">
              {selectedRadar.count > 0
                ? selectedRadar.mode === "unit" && selectedRadar.basisLabel
                  ? selectedRadar.count < selectedRadar.totalPriced
                    ? `Comparé ${selectedRadar.basisLabel} sur ${selectedRadar.count} des ${selectedRadar.totalPriced} offres listées (${selectedRadar.totalPriced - selectedRadar.count} sans format).`
                    : `Comparé ${selectedRadar.basisLabel} sur les ${selectedRadar.count} offre${selectedRadar.count > 1 ? "s" : ""} listée${selectedRadar.count > 1 ? "s" : ""} ci-dessous.`
                  : `Sur les ${selectedRadar.count} offre${selectedRadar.count > 1 ? "s" : ""} listée${selectedRadar.count > 1 ? "s" : ""} ci-dessous.`
                : "Aucune offre avec un prix listée."}
            </p>

            <p className="text-[11px] font-semibold text-[#535C57] leading-snug">
              {selectedAnalytics && (displayedBestOffer?.item ?? bestSelectedOffer)
                ? (() => {
                    const refItem = displayedBestOffer?.item ?? bestSelectedOffer!;
                    return summaryForShownOffers(
                      selectedAnalytics.verdictSummary,
                      selectedAnalytics.verdictOffer,
                      {
                        merchant: refItem.merchant,
                        price: refItem.isRebateOnly ? null : refItem.price,
                        unitInfo: refItem.unitInfo,
                      },
                      displayedSelectedOffers.map((o) => ({
                        ...o.item,
                        formatDiffers: Boolean(
                          o.item.unitInfo &&
                            refItem.unitInfo &&
                            (o.item.unitInfo.rawUnit !== refItem.unitInfo.rawUnit ||
                              o.item.unitInfo.quantity !== refItem.unitInfo.quantity)
                        ),
                      })),
                      weightUnit
                    );
                  })()
                : row.signalReason}
            </p>
          </div>

          {(() => {
            const projectedTrend = selectedAnalytics
              ? projectHistoryForDisplay(selectedAnalytics.history, {
                  weightUnit,
                  targetUnitInfo: best?.item.unitInfo ?? null,
                  currentPrice: best?.item.price ?? null,
                  regularPrice: selectedAnalytics.regularPrice,
                })
              : null;
            const trendVerdict = selectedAnalytics?.historyVerdict ?? best?.item.historyVerdict ?? null;
            const trendBadge = formatHistoryVerdictBadge(trendVerdict, weightUnit);
            const trendDetail = formatHistoryVerdictDetail(trendVerdict, weightUnit);
            const sparkPoints = projectedTrend?.points ?? selectedAnalytics?.history ?? [];

            return (
              <div className="rounded-xl border border-[#EFEAE0] bg-[#FAF8F4] p-3 flex flex-col justify-between gap-1.5">
                <div className="flex flex-wrap items-center justify-between gap-1 text-xs">
                  <span className="font-extrabold text-[#181C1A]">Tendance 90 jours</span>
                  <div className="flex items-center gap-1">
                    {projectedTrend?.mode === "unit" && (
                      <span
                        data-testid="favorite-trend-unit"
                        className="rounded-full bg-white border border-[#D4E6DF] px-1.5 py-0.5 font-mono text-[10px] font-extrabold text-[#114B3C]"
                      >
                        ${projectedTrend.unitSuffix}
                      </span>
                    )}
                    {selectedAnalytics?.estimatedPromoCycleWeeks ? (
                      <span className="rounded-full bg-[#E6F2EE] px-2 py-0.5 text-[10px] font-bold text-[#114B3C]">
                        Cycle ~{selectedAnalytics.estimatedPromoCycleWeeks} sem.
                      </span>
                    ) : (
                      <span className="text-[10px] text-[#7F8782]">Relevés QC</span>
                    )}
                  </div>
                </div>

                {sparkPoints.length >= 2 ? (
                  renderMiniSparkline(sparkPoints)
                ) : (
                  <div className="flex-1 flex items-center justify-center text-[11px] text-[#7F8782] py-2 text-center">
                    {best
                      ? "Historique en cours de collecte — clique Analyse complète pour StatCan QC."
                      : "En attente d'une prochaine offre en circulaire."}
                  </div>
                )}

                {trendBadge && (
                  <div
                    data-testid="favorite-history-verdict"
                    title={trendDetail ?? undefined}
                    className={`rounded-lg border px-2 py-1 text-[10px] leading-snug ${
                      trendBadge.tone === "green"
                        ? "border-[#B6DDD0] bg-[#E6F2EE] text-[#114B3C]"
                        : trendBadge.tone === "red"
                          ? "border-[#F2C3B5] bg-[#FCECE7] text-[#B83B19]"
                          : "border-[#ECD5A6] bg-[#FDF4E3] text-[#8F5D0B]"
                    }`}
                  >
                    <div className="font-extrabold">{trendBadge.label}</div>
                    {trendDetail && <div className="line-clamp-2 opacity-90">{trendDetail}</div>}
                  </div>
                )}

                {best && (
                  <button
                    type="button"
                    onClick={() => onSelectItem(best.item)}
                    className="inline-flex items-center justify-center gap-1 rounded-lg border border-[#D4E6DF] bg-white px-2.5 py-1 text-[11px] font-extrabold text-[#114B3C] hover:bg-[#114B3C] hover:text-white transition cursor-pointer"
                  >
                    <BarChart3 className="h-3.5 w-3.5" />
                    Analyse complète &amp; StatCan QC
                  </button>
                )}
              </div>
            );
          })()}
        </div>

        {/* Smart Pantry Strip (#3 Integration) */}
        {onUpdateFavoriteProduct && (
          <div
            className={`rounded-xl border px-3 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs ${
              isLow
                ? "border-[#ECD5A6] bg-[#FDF4E3]"
                : "border-[#D4E6DF] bg-[#F3FAF7]"
            }`}
          >
            <div className="flex items-center gap-2 min-w-0">
              <Package className={`h-4 w-4 shrink-0 ${isLow ? "text-[#B87A14]" : "text-[#114B3C]"}`} />
              <div className="min-w-0">
                <span className="font-extrabold text-[#181C1A]">
                  Garde-manger : {isLow ? "Bientôt vide" : "En stock"}
                </span>
                <span className="text-[#535C57] ml-1.5 text-[11px]">
                  {daysSincePurchase !== null
                    ? `· Dernier achat il y a ${daysSincePurchase} j`
                    : "· Suis tes réserves à la maison"}
                </span>
              </div>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() =>
                  onUpdateFavoriteProduct(row.fav.id, {
                    pantryStatus: isLow ? "ok" : "low",
                  })
                }
                className="rounded-lg border border-[#E5DFD3] bg-white px-2.5 py-1 text-[11px] font-bold text-[#181C1A] hover:border-[#114B3C] cursor-pointer"
              >
                {isLow ? "Marquer en stock ✓" : "Marquer bientôt vide"}
              </button>
              <button
                type="button"
                onClick={() =>
                  onUpdateFavoriteProduct(row.fav.id, {
                    pantryStatus: "ok",
                    lastPurchasedAt: new Date().toISOString(),
                  })
                }
                className="rounded-lg bg-[#114B3C] px-2.5 py-1 text-[11px] font-bold text-white hover:bg-[#0C392D] cursor-pointer"
                title="Enregistrer que tu viens d'acheter ce produit aujourd'hui"
              >
                Acheté ✓
              </button>
            </div>
          </div>
        )}

        {/* Dynamic Format Filter Pills (e.g. Red Bull: Pack 4 vs Pack 12 vs Caisse 24 vs Unitaire!) */}
        {availableFormatBuckets.length > 1 && (
          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            <span className="text-[11px] font-bold text-[#7F8782]">Format :</span>
            <button
              type="button"
              onClick={() => setFormatFilter("all")}
              className={`rounded-lg border px-2.5 py-1 text-[11px] font-bold transition cursor-pointer ${
                formatFilter === "all"
                  ? "border-[#114B3C] bg-[#114B3C] text-white"
                  : "border-[#E5DFD3] bg-[#FAF8F4] text-[#535C57] hover:border-[#114B3C]"
              }`}
            >
              Tous ({row.offers.length})
            </button>
            {availableFormatBuckets.map((fb) => (
              <button
                key={fb.bucket}
                type="button"
                onClick={() => setFormatFilter(fb.bucket)}
                className={`rounded-lg border px-2.5 py-1 text-[11px] font-bold transition cursor-pointer ${
                  formatFilter === fb.bucket
                    ? "border-[#114B3C] bg-[#114B3C] text-white"
                    : "border-[#E5DFD3] bg-[#FAF8F4] text-[#535C57] hover:border-[#114B3C]"
                }`}
              >
                {fb.label} ({fb.count})
              </button>
            ))}
          </div>
        )}

        {/* Multi-Store Offers List with V4.1 5-Way Sort Bar */}
        {(() => {
          const hasWeightOffers = row.offers.some((o) => isWeightUnitInfo(o.item.unitInfo));
          const hasVolumeOffers = row.offers.some(
            (o) => typeof o.item.unitInfo?.per100ml === "number" && o.item.unitInfo.per100ml > 0
          );
          const unitSortLabel =
            hasWeightOffers && !hasVolumeOffers
              ? weightUnit === "lb"
                ? "$/lb"
                : "$/100g"
              : hasVolumeOffers && !hasWeightOffers
                ? "$/100ml"
                : weightUnit === "lb"
                  ? "$/lb · ml"
                  : "$/100 ml-g";
          return (
        <div className="space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-extrabold text-[#181C1A] flex items-center gap-1.5">
                <Store className="h-3.5 w-3.5 text-[#114B3C]" />
                Prix partout ({displayedSelectedOffers.length} offre
                {displayedSelectedOffers.length > 1 ? "s" : ""})
              </span>
              {hasWeightOffers && onChangeWeightUnit && (
                <WeightUnitToggle
                  value={weightUnit}
                  onChange={onChangeWeightUnit}
                  size="xs"
                />
              )}
            </div>

            {/* V4.1 Sort Pills (Unit / Per Can / Price / Score / Discount) */}
            {onUpdateFavoriteProduct && row.offers.length > 1 && (
              <div
                className="flex flex-wrap items-center gap-1"
                role="group"
                aria-label="Trier les offres de ce produit"
              >
                <ArrowUpDown className="h-3 w-3 text-[#7F8782] mr-0.5 hidden sm:inline" />
                {(
                  [
                    { id: "unit", label: unitSortLabel },
                    { id: "per_container", label: `$/${containerShort}` },
                    { id: "price", label: "Prix bas" },
                    { id: "score", label: "Note /10" },
                    { id: "discount", label: "Rabais %" },
                  ] as Array<{ id: FavoriteOfferSort; label: string }>
                ).map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() =>
                      onUpdateFavoriteProduct(row.fav.id, { offerSort: s.id })
                    }
                    className={`rounded-lg border px-2 py-0.5 text-[10px] font-bold transition cursor-pointer ${
                      row.effectiveSort === s.id
                        ? "border-[#114B3C] bg-[#114B3C] text-white"
                        : "border-[#E5DFD3] bg-[#FAF8F4] text-[#535C57] hover:border-[#114B3C]"
                    }`}
                  >
                    {s.label}
                  </button>
                ))}
              </div>
            )}
          </div>

          {displayedSelectedOffers.length === 0 ? (
            <div className="rounded-xl border border-dashed border-[#D5CEC0] bg-[#FAF8F4] p-5 text-center space-y-1.5">
              <p className="text-xs font-bold text-[#535C57]">
                {checking
                  ? "Scan des circulaires du Québec en cours…"
                  : row.allOffers.length > 0
                    ? `Tes critères précis masquent les ${row.allOffers.length} offre(s) trouvée(s) cette semaine.`
                    : timingFilter === "upcoming"
                      ? "Aucune offre en avant-première pour la semaine prochaine."
                      : "Aucun circulaire n'annonce ce produit en spécial présentement."}
              </p>
              <div className="flex flex-wrap justify-center gap-3">
                {row.allOffers.length > 0 && onUpdateFavoriteProduct && (
                  <button
                    type="button"
                    onClick={() =>
                      updateFavoriteFilters(row.fav, { scope: "general" })
                    }
                    className="text-xs font-extrabold text-[#114B3C] underline cursor-pointer"
                  >
                    Revenir en mode Général ({row.allOffers.length} offres)
                  </button>
                )}
                {timingFilter === "active" && (
                  <button
                    type="button"
                    onClick={() => setTimingFilter("all")}
                    className="text-xs font-extrabold text-[#114B3C] underline cursor-pointer"
                  >
                    Vérifier aussi la semaine prochaine →
                  </button>
                )}
              </div>
            </div>
          ) : (
            <div className="space-y-2">
              {displayedSelectedOffers.map((offer, idx) => {
                const added = isInList?.(offer.item.id) ?? false;
                const pmOk = isPriceMatchEligible(offer.item, priceMatchStore);
                const favContext = { favoriteId: row.fav.id, label: row.fav.label };
                const offerUnitBadge =
                  formatUnitBadge(offer.item.unitInfo, weightUnit) ??
                  convertWeightBadgeText(offer.anatomy.unitPriceBadge, weightUnit);
                const offerHistBadge = formatHistoryVerdictBadge(
                  offer.item.historyVerdict,
                  weightUnit
                );
                const offerHistDetail = formatHistoryVerdictDetail(
                  offer.item.historyVerdict,
                  weightUnit
                );
                const openOffer = () => {
                  if (onPeekOffers) {
                    onPeekOffers(
                      displayedSelectedOffers.map((o) => offerPeekFromFlyerItem(o.item)),
                      idx,
                      favContext
                    );
                  } else {
                    onSelectItem(offer.item);
                  }
                };

                return (
                  <div
                    key={`${offer.item.flyerId}-${offer.item.id}`}
                    onClick={openOffer}
                    data-testid="favorite-offer-row"
                    title={`Voir l'offre ${offer.item.merchant} en détail`}
                    className={`rounded-xl border p-2.5 flex flex-wrap items-center justify-between gap-2.5 transition cursor-pointer ${
                      idx === 0
                        ? "border-[#B6DDD0] bg-[#F3FAF7] shadow-2xs"
                        : "border-[#E5DFD3] bg-white hover:border-[#114B3C]/50"
                    }`}
                  >
                    <div className="qc-keep-light relative h-16 w-16 sm:h-[72px] sm:w-[72px] shrink-0 rounded-xl border border-[#EFEAE0] bg-white p-1 flex items-center justify-center">
                      {offer.item.cutoutImageUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={offer.item.cutoutImageUrl}
                          alt=""
                          loading="lazy"
                          className="max-h-full max-w-full object-contain"
                        />
                      ) : (
                        <Package className="h-6 w-6 text-[#B9B2A5]" />
                      )}
                    </div>
                    <div className="min-w-[9rem] flex-1 space-y-0.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-extrabold text-sm text-[#181C1A]">
                          {offer.item.merchant}
                        </span>
                        {idx === 0 && (
                          <span className="rounded-full bg-[#114B3C] px-2 py-0.2 text-[10px] font-extrabold text-white">
                            Meilleur prix
                          </span>
                        )}
                        <span
                          className={`rounded-full px-2 py-0.2 text-[10px] font-bold ${
                            offer.timing.isUpcoming
                              ? "bg-[#F3E8FF] text-[#6B21A8]"
                              : offer.timing.isLimitedDays || offer.timing.status === "ending_soon"
                                ? "bg-[#FDF4E3] text-[#8F5D0B]"
                                : "bg-[#E6F2EE] text-[#114B3C]"
                          }`}
                        >
                          {offer.timing.shortBadge}
                        </span>
                      </div>

                      <div className="text-xs font-semibold text-[#181C1A] line-clamp-1">
                        {offer.anatomy.cleanName}
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                        {offer.anatomy.brand && (
                          <span className="font-bold text-[#535C57]">{offer.anatomy.brand}</span>
                        )}
                        {offer.anatomy.formatSummary && (
                          <span className="font-mono text-[#535C57]">
                            · {offer.anatomy.formatSummary}
                          </span>
                        )}
                        {offer.anatomy.perContainerBadge && (
                          <span className="rounded bg-[#E6F2EE] px-1.5 py-0.2 font-mono text-[10px] font-extrabold text-[#114B3C]">
                            {offer.anatomy.perContainerBadge}
                          </span>
                        )}
                        {offerUnitBadge &&
                          offerUnitBadge !== offer.anatomy.perContainerBadge && (
                            <span
                              data-testid="favorite-offer-unit-badge"
                              className="rounded bg-[#FAF8F4] border border-[#E5DFD3] px-1.5 py-0.2 font-mono text-[10px] font-bold text-[#535C57]"
                            >
                              {offerUnitBadge}
                            </span>
                          )}
                        {offerHistBadge && (
                          <span
                            data-testid="favorite-offer-history-badge"
                            title={offerHistDetail ?? undefined}
                            className={`rounded border px-1.5 py-0.2 text-[10px] font-bold ${
                              offerHistBadge.tone === "green"
                                ? "border-[#B6DDD0] bg-[#E6F2EE] text-[#114B3C]"
                                : offerHistBadge.tone === "red"
                                  ? "border-[#F2C3B5] bg-[#FCECE7] text-[#B83B19]"
                                  : "border-[#ECD5A6] bg-[#FDF4E3] text-[#8F5D0B]"
                            }`}
                          >
                            {offerHistBadge.label}
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="ml-auto flex items-center gap-2 shrink-0">
                      <div className="text-right max-w-[11rem]">
                        <div
                          className="font-mono text-base font-black leading-tight text-[#D94E28] tabular-nums"
                          data-offer-price={offer.item.isRebateOnly ? "" : (offer.item.price ?? "")}
                        >
                          {offer.item.priceDisplay}
                        </div>
                        <div className="font-mono text-[10px] font-bold text-[#535C57]">
                          {offerScoreText(offer.item) === "—" ? "Note —" : `${offerScoreText(offer.item)}/10`}
                        </div>
                      </div>

                      {onOpenInFlyer && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onOpenInFlyer(offerPeekFromFlyerItem(offer.item), favContext);
                          }}
                          className="inline-flex items-center gap-1 rounded-xl border border-[#114B3C]/30 bg-white px-2 py-1.5 text-xs font-extrabold text-[#114B3C] hover:bg-[#F3FAF7] cursor-pointer"
                          title={`Voir dans le circulaire ${offer.item.merchant}`}
                          aria-label={`Voir ${offer.item.name} dans le circulaire ${offer.item.merchant}`}
                          data-testid="favorite-open-in-flyer"
                        >
                          <MapPin className="h-3.5 w-3.5" />
                          <span className="hidden sm:inline">Circulaire</span>
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onAddToList(offer.item);
                        }}
                        className={`inline-flex items-center gap-1 rounded-xl px-2.5 py-1.5 text-xs font-extrabold transition cursor-pointer ${
                          added
                            ? "bg-[#E6F2EE] text-[#114B3C] border border-[#B6DDD0]"
                            : "bg-[#114B3C] text-white hover:bg-[#0C392D]"
                        }`}
                        aria-label={`Ajouter ${offer.item.name} à ma liste`}
                      >
                        {added ? <Check className="h-3.5 w-3.5" /> : <Plus className="h-3.5 w-3.5" />}
                        {added ? "Ajouté" : "Liste"}
                      </button>

                      {pmOk && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onAddToList(offer.item, { isPriceMatch: true });
                          }}
                          className="rounded-xl border border-[#ECD5A6] bg-[#FDF4E3] p-1.5 text-[#8F5D0B] hover:bg-[#F9E7C2] cursor-pointer"
                          title={`Ajouter en preuve Imbattable chez ${priceMatchStore}`}
                          aria-label={`Ajouter en preuve Imbattable chez ${priceMatchStore}`}
                        >
                          <Scale className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Smart Temporal Bridge: surface next-week offers automatically when "En cours" is empty or scarce! */}
          {timingFilter === "active" &&
            row.upcomingPreviewOffers.length > 0 &&
            displayedSelectedOffers.length <= 2 && (
              <div className="rounded-xl border border-[#D7C4FF] bg-[#FAF7FF] p-3 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="font-extrabold text-[#6D28D9]">
                    🟣 Déjà annoncé pour la semaine prochaine ({row.upcomingPreviewOffers.length} offre
                    {row.upcomingPreviewOffers.length > 1 ? "s" : ""})
                  </span>
                  <button
                    type="button"
                    onClick={() => setTimingFilter("all")}
                    className="text-[11px] font-extrabold text-[#6D28D9] underline cursor-pointer"
                  >
                    Afficher En cours + Sem. prochaine →
                  </button>
                </div>
                <div className="space-y-1.5">
                  {row.upcomingPreviewOffers.slice(0, 4).map((offer) => {
                    const added = isInList?.(offer.item.id) ?? false;
                    return (
                      <div
                        key={`up-${offer.item.flyerId}-${offer.item.id}`}
                        onClick={() => {
                          if (onPeekOffers) {
                            const list = row.upcomingPreviewOffers.slice(0, 4);
                            onPeekOffers(
                              list.map((o) => offerPeekFromFlyerItem(o.item)),
                              Math.max(0, list.indexOf(offer)),
                              { favoriteId: row.fav.id, label: row.fav.label }
                            );
                          } else {
                            onSelectItem(offer.item);
                          }
                        }}
                        className="rounded-lg border border-[#E6DAFF] bg-white px-2 py-2 flex flex-wrap items-center justify-between gap-2 cursor-pointer hover:border-[#6D28D9]"
                      >
                        {offer.item.cutoutImageUrl && (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={offer.item.cutoutImageUrl}
                            alt=""
                            loading="lazy"
                            className="qc-keep-light h-11 w-11 shrink-0 rounded-lg border border-[#EFEAE0] bg-white object-contain p-0.5"
                          />
                        )}
                        <div className="min-w-[8rem] flex-1">
                          <div className="flex items-center gap-1.5 text-xs">
                            <span className="font-extrabold text-[#181C1A]">
                              {offer.item.merchant}
                            </span>
                            <span className="rounded-full bg-[#F3E8FF] px-1.5 py-0.2 text-[9px] font-bold text-[#6B21A8]">
                              {offer.timing.shortBadge}
                            </span>
                          </div>
                          <div className="text-[11px] text-[#535C57] truncate">
                            {offer.anatomy.cleanName}
                            {(() => {
                              const upBadge =
                                formatUnitBadge(offer.item.unitInfo, weightUnit) ??
                                convertWeightBadgeText(offer.anatomy.unitPriceBadge, weightUnit);
                              return upBadge ? ` · ${upBadge}` : "";
                            })()}
                          </div>
                        </div>
                        <div className="ml-auto flex items-center gap-2 shrink-0">
                          <span className="max-w-[9rem] text-right font-mono text-sm font-black leading-tight text-[#6D28D9] tabular-nums">
                            {offer.item.priceDisplay}
                          </span>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onAddToList(offer.item);
                            }}
                            className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-extrabold cursor-pointer ${
                              added
                                ? "bg-[#E6F2EE] text-[#114B3C]"
                                : "bg-[#6D28D9] text-white hover:bg-[#5B21B6]"
                            }`}
                          >
                            {added ? <Check className="h-3 w-3" /> : <Plus className="h-3 w-3" />}
                            {added ? "Ajouté" : "Liste"}
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
        </div>
          );
        })()}
      </div>
    );
  };

  return (
    <div className="space-y-4">
      {/* ==================== RADAR SUMMARY HERO + TIMING SWITCH ==================== */}
      <section className="qc-card bg-white p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-lg sm:text-xl font-extrabold text-[#181C1A] flex items-center gap-2">
                <Star className="h-5 w-5 text-[#B87A14] fill-current" />
                Mes Produits Favoris &amp; Radar Prix
              </h2>
              {buyCount > 0 && (
                <span className="rounded-full bg-[#E6F2EE] border border-[#B6DDD0] px-2.5 py-0.5 text-xs font-extrabold text-[#114B3C]">
                  🟢 {buyCount} à acheter
                </span>
              )}
              {lowPantryCount > 0 && (
                <span className="rounded-full bg-[#FDF4E3] border border-[#ECD5A6] px-2.5 py-0.5 text-xs font-bold text-[#8F5D0B]">
                  🧺 {lowPantryCount} bientôt vide{lowPantryCount > 1 ? "s" : ""}
                </span>
              )}
              {checking && (
                <span className="inline-flex items-center gap-1 rounded-full bg-[#F3FAF7] px-2.5 py-0.5 text-xs font-bold text-[#114B3C]">
                  <Loader2 className="h-3 w-3 animate-spin" />
                  Scan…
                </span>
              )}
            </div>
            <p className="text-xs sm:text-sm text-[#535C57]">
              Surveille tes produits habituels (ex. Red Bull, beurre, poulet, café) : repère en 2
              secondes si ça vaut la peine d&apos;acheter aujourd&apos;hui ou la semaine prochaine.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Global Temporal Filter: En cours | Semaine prochaine | Tous */}
            <div
              className="inline-flex max-w-full overflow-x-auto rounded-xl border border-[#E5DFD3] bg-[#FAF8F4] p-0.5 text-xs font-bold"
              role="group"
              aria-label="Période des offres"
            >
              {(
                [
                  { id: "active", label: "🟢 En cours" },
                  { id: "upcoming", label: "🟣 Sem. prochaine" },
                  { id: "all", label: "📋 Tous" },
                ] as Array<{ id: OfferTimingFilter; label: string }>
              ).map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setTimingFilter(t.id)}
                  className={`rounded-lg px-2 py-1.5 transition cursor-pointer whitespace-nowrap sm:px-2.5 ${
                    timingFilter === t.id
                      ? t.id === "upcoming"
                        ? "bg-[#7C3AED] text-white shadow-xs"
                        : "bg-[#114B3C] text-white shadow-xs"
                      : "text-[#535C57] hover:text-[#181C1A]"
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>

            {onChangeWeightUnit && (
              <WeightUnitToggle
                value={weightUnit}
                onChange={onChangeWeightUnit}
                size="sm"
              />
            )}

            {buyCount > 0 && (
              <button
                type="button"
                onClick={handleAddAllBuyDeals}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#114B3C] px-3.5 py-2 text-xs font-extrabold text-white hover:bg-[#0C392D] transition cursor-pointer shadow-xs"
              >
                <Zap className="h-3.5 w-3.5 text-[#FFD100]" />
                Ajouter les {buyCount} aubaine{buyCount > 1 ? "s" : ""} à Ma Liste
              </button>
            )}
          </div>
        </div>

        {/* Add New Watched Product Form */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!newQuery.trim()) return;
            const parsed = parseAlertInput(newQuery, newTarget);
            const resolvedCat =
              newCategory === "auto" ? suggestFavoriteCategory(parsed.label) : newCategory;
            onAddFavoriteProduct(parsed.query, parsed.targetPrice, parsed.label, {
              category: resolvedCat,
              pantryStatus: "ok",
            });
            setNewQuery("");
            setNewTarget("");
            setNewCategory("auto");
            setCollectionFilter("all");
          }}
          className="flex flex-col sm:flex-row gap-2"
        >
          <input
            type="text"
            value={newQuery}
            onChange={(e) => setNewQuery(e.target.value)}
            placeholder="+ Suivre un produit (ex. Red Bull, Beurre Lactantia, Café Lavazza…)"
            className="flex-1 rounded-xl border border-[#D5CEC0] bg-[#FAF8F4] px-3.5 py-2 text-sm focus:border-[#114B3C] focus:bg-white focus:outline-none"
          />
          <div className="flex flex-wrap sm:flex-nowrap gap-2">
            <div className="relative flex-1 min-w-[115px] sm:w-36">
              <input
                type="text"
                value={newTarget}
                onChange={(e) => setNewTarget(e.target.value)}
                placeholder="Cible (6.99)"
                className="w-full rounded-xl border border-[#D5CEC0] bg-[#FAF8F4] px-3 py-2 pr-6 font-mono text-sm focus:border-[#114B3C] focus:bg-white focus:outline-none"
              />
              <span className="absolute right-2.5 top-2 text-sm text-[#7F8782]">$</span>
            </div>
            <select
              value={newCategory}
              onChange={(e) =>
                setNewCategory(e.target.value as FavoriteProductCategory | "auto")
              }
              aria-label="Catégorie garde-manger"
              className="rounded-xl border border-[#D5CEC0] bg-[#FAF8F4] px-2.5 py-2 text-xs font-semibold text-[#181C1A] focus:border-[#114B3C] focus:bg-white focus:outline-none"
            >
              <option value="auto">Auto</option>
              {PANTRY_CATEGORIES.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.emoji} {c.id}
                </option>
              ))}
            </select>
            <button
              type="submit"
              className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#D94E28] px-4 py-2 text-xs sm:text-sm font-extrabold text-white hover:bg-[#B83B19] transition cursor-pointer shrink-0"
            >
              <Plus className="h-4 w-4" />
              Suivre
            </button>
          </div>
        </form>

        {/* Smart Pantry Collections + Favorite Banners Tab */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
          {[
            { id: "all", label: `Tous (${favoriteProducts.length})` },
            // Audit déc. 2026 (§9.3) : pas de faux « (0) » pendant la recherche ; « Cible atteinte »
            // compte à part les favoris dont le prix est sous ta cible.
            { id: "buy", label: `🟢 En aubaine (${checking ? "…" : buyCount})` },
            ...(targetCount > 0 || favoriteProducts.some((f) => f.targetPrice !== null)
              ? [{ id: "target", label: `🎯 Cible atteinte (${checking ? "…" : targetCount})` }]
              : []),
            { id: "low", label: `🧺 Bientôt vide (${lowPantryCount})` },
            ...PANTRY_CATEGORIES.filter((c) =>
              evaluatedRows.some((r) => r.category === c.id)
            ).map((c) => ({ id: c.id, label: `${c.emoji} ${c.id}` })),
            { id: "stores", label: `🏪 Bannières favorites (${favoriteMerchants.length})` },
          ].map((pill) => (
            <button
              key={pill.id}
              type="button"
              onClick={() => setCollectionFilter(pill.id)}
              className={`whitespace-nowrap rounded-xl border px-3 py-1.5 text-xs font-bold transition cursor-pointer ${
                collectionFilter === pill.id
                  ? "border-[#114B3C] bg-[#114B3C] text-white shadow-xs"
                  : "border-[#E5DFD3] bg-[#FAF8F4] text-[#535C57] hover:border-[#114B3C] hover:text-[#181C1A]"
              }`}
            >
              {pill.label}
            </button>
          ))}
        </div>
      </section>

      {/* ==================== SECONDARY TAB: FAVORITE BANNERS & STORE LISTS ==================== */}
      {collectionFilter === "stores" ? (
        <div className="space-y-5">
          <section className="qc-card overflow-hidden bg-white">
            <div className="border-b border-[#EFEAE0] bg-gradient-to-r from-[#FFF6F2] via-white to-[#F3FAF7] px-5 py-4 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-lg font-extrabold text-[#181C1A] flex items-center gap-2">
                  <Heart className="h-5 w-5 text-[#D94E28] fill-current" />
                  Mes bannières favorites
                  <span className="rounded-full bg-[#FCECE7] px-2.5 py-0.5 text-xs font-extrabold text-[#D94E28]">
                    {favoriteMerchants.length}
                  </span>
                </h3>
                <p className="text-xs text-[#535C57] mt-0.5">
                  Clique sur une bannière pour ouvrir directement son circulaire régulier ou sa
                  semaine prochaine.
                </p>
              </div>
              {favoriteMerchants.length < 4 && (
                <button
                  type="button"
                  onClick={onAddStarterStores}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#114B3C] px-3.5 py-2 text-xs font-bold text-white hover:bg-[#0C392D] transition cursor-pointer"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  + Grandes épiceries QC
                </button>
              )}
            </div>

            <div className="p-5 space-y-4">
              {favoriteMerchants.length === 0 ? (
                <div className="rounded-2xl bg-[#FAF8F4] border-2 border-dashed border-[#D4E6DF] p-7 text-center space-y-3">
                  <div className="text-3xl">🏪✨</div>
                  <p className="text-xs sm:text-sm text-[#535C57] max-w-md mx-auto">
                    Épingle tes épiceries habituelles pour qu&apos;elles remontent toujours en
                    premier dans l&apos;onglet Circulaires.
                  </p>
                  <button
                    type="button"
                    onClick={onAddStarterStores}
                    className="inline-flex items-center gap-2 rounded-xl bg-[#114B3C] px-4 py-2 text-xs font-bold text-white hover:bg-[#0C392D] cursor-pointer"
                  >
                    <Sparkles className="h-4 w-4" />
                    Épingler les grandes épiceries QC
                  </button>
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                  {dedupeFavoriteMerchants(favoriteMerchants).map((fav) => {
                    const favKey = merchantCanonicalKey(fav.merchantName);
                    const matchingFlyers = flyers
                      .filter(
                        (f) =>
                          f.merchantId === fav.merchantId ||
                          merchantCanonicalKey(f.merchant) === favKey
                      )
                      .sort(
                        (a, b) =>
                          classifyFlyerSchedule(a).sortRank - classifyFlyerSchedule(b).sortRank
                      );
                    const primaryFlyer = matchingFlyers[0];
                    const sched = primaryFlyer ? classifyFlyerSchedule(primaryFlyer) : null;
                    const theme = getBannerTheme(fav.merchantName);

                    return (
                      <div
                        key={fav.merchantId}
                        role="button"
                        tabIndex={0}
                        onClick={() =>
                          handleBannerCardClick(fav.merchantName, fav.merchantLogo, matchingFlyers)
                        }
                        onKeyDown={(e) => {
                          if (e.key === "Enter" || e.key === " ") {
                            e.preventDefault();
                            handleBannerCardClick(
                              fav.merchantName,
                              fav.merchantLogo,
                              matchingFlyers
                            );
                          }
                        }}
                        className={`group relative overflow-hidden rounded-2xl border border-[#E5DFD3] bg-white shadow-xs transition ${
                          primaryFlyer
                            ? "cursor-pointer hover:-translate-y-0.5 hover:shadow-md hover:border-[#114B3C]/40"
                            : "opacity-75"
                        }`}
                      >
                        <div
                          className="relative h-28 px-5 flex items-center justify-center overflow-hidden"
                          style={{
                            background: `linear-gradient(135deg, ${theme.bgFrom} 0%, ${theme.bgTo} 100%)`,
                          }}
                        >
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onRemoveFavoriteMerchant(fav.merchantId);
                            }}
                            className="absolute top-2 right-2 rounded-full bg-black/25 p-1.5 text-white/85 hover:bg-[#D94E28] transition cursor-pointer"
                            aria-label={`Retirer ${fav.merchantName}`}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>

                          {matchingFlyers.length > 1 && (
                            <span className="absolute top-2 left-2 inline-flex items-center gap-1 rounded-full bg-white/95 px-2 py-0.5 text-[10px] font-extrabold text-[#181C1A]">
                              <Layers className="h-3 w-3 text-[#114B3C]" />
                              {matchingFlyers.length} circulaires
                            </span>
                          )}

                          <div className="qc-keep-light h-16 w-36 rounded-xl bg-white/98 shadow-md p-2 flex items-center justify-center">
                            {(() => {
                              const hdLogo = resolveHighResBannerLogo(
                                fav.merchantName,
                                fav.merchantLogo
                              );
                              return hdLogo ? (
                                // eslint-disable-next-line @next/next/no-img-element
                                <img
                                  loading="lazy"
                                  decoding="async"
                                  src={hdLogo}
                                  alt={fav.merchantName}
                                  className="max-h-full max-w-full object-contain"
                                />
                              ) : (
                                <Store className="h-7 w-7 text-[#114B3C]" />
                              );
                            })()}
                          </div>
                        </div>

                        <div className="p-3.5 flex items-center justify-between gap-2">
                          <div className="min-w-0">
                            <div className="font-extrabold text-sm text-[#181C1A] truncate">
                              {fav.merchantName}
                            </div>
                            <div className="text-[11px] text-[#535C57] mt-0.5 truncate">
                              {sched
                                ? `${sched.timingBadge} · ${sched.dateRangeFr}`
                                : flyersLoading
                                  ? "Chargement des circulaires…"
                                  : "En attente du prochain circulaire"}
                            </div>
                          </div>
                          {primaryFlyer && (
                            <span className="inline-flex items-center gap-1 rounded-xl bg-[#F3FAF7] border border-[#D4E6DF] px-2.5 py-1.5 text-xs font-extrabold text-[#114B3C] shrink-0">
                              {matchingFlyers.length > 1 ? "Choisir" : "Ouvrir"}
                              <ArrowRight className="h-3.5 w-3.5" />
                            </span>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {onToggleFavoriteMerchant && suggestedBanners.length > 0 && (
                <div className="pt-3 border-t border-[#EFEAE0] flex flex-wrap items-center gap-2">
                  <span className="text-xs font-bold text-[#535C57]">Ajouter autour de {postalCode} :</span>
                  {suggestedBanners.map((f) => (
                    <button
                      key={f.merchantId}
                      type="button"
                      onClick={() => onToggleFavoriteMerchant(f)}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-[#E5DFD3] bg-[#FAF8F4] px-2.5 py-1 text-xs font-bold text-[#181C1A] hover:border-[#114B3C] cursor-pointer"
                    >
                      <span>{f.merchant}</span>
                      <Plus className="h-3.5 w-3.5 text-[#114B3C]" />
                    </button>
                  ))}
                </div>
              )}
            </div>
          </section>

          {onSaveCustomStoreFilter && onDeleteCustomStoreFilter && (
            <StoreListsManager
              lists={customStoreFilters}
              flyers={flyers}
              favoriteMerchants={favoriteMerchants}
              onSave={onSaveCustomStoreFilter}
              onDelete={onDeleteCustomStoreFilter}
            />
          )}
        </div>
      ) : favoriteProducts.length === 0 ? (
        /* ==================== EMPTY STATE WITH 1-CLICK QUICK STARTERS (INCL. RED BULL!) ==================== */
        <section className="qc-card bg-white p-6 sm:p-8 text-center space-y-5">
          <div className="text-4xl">🐂 🧈 🍗 🧀 ☕ 🍓</div>
          <div className="space-y-1 max-w-lg mx-auto">
            <h3 className="text-base sm:text-lg font-extrabold text-[#181C1A]">
              Construis ton Radar personnel de prix
            </h3>
            <p className="text-xs sm:text-sm text-[#535C57]">
              Ajoute tes produits préférés ci-dessus ou clique sur un favori populaire : tu verras
              immédiatement leurs prix partout au Québec, ramenés à la canette ou au 100 g.
            </p>
          </div>

          <div className="flex flex-wrap justify-center gap-2">
            {QUICK_STARTERS.map((q) => (
              <button
                key={q.query}
                type="button"
                onClick={() =>
                  onAddFavoriteProduct(q.query, q.target, q.label, {
                    category: q.category,
                    pantryStatus: "ok",
                  })
                }
                className="inline-flex items-center gap-1.5 rounded-xl border border-[#E5DFD3] bg-[#FAF8F4] px-3 py-2 text-xs font-bold text-[#181C1A] hover:border-[#114B3C] hover:bg-[#F3FAF7] hover:text-[#114B3C] transition cursor-pointer"
              >
                <span>{q.emoji}</span>
                <span>{q.label}</span>
                <span className="font-mono text-[10px] text-[#114B3C]">
                  ≤ {formatCAD(q.target)}
                </span>
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={onAddStarterProducts}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#114B3C] px-5 py-2.5 text-xs sm:text-sm font-extrabold text-white hover:bg-[#0C392D] transition cursor-pointer shadow-xs"
          >
            <Flame className="h-4 w-4 text-[#FFD100]" />
            Démarrer avec le pack essentiels QC (+ Red Bull, Beurre, Poulet, Café…)
          </button>
        </section>
      ) : (
        /* ==================== MASTER-DETAIL SPLIT: LEFT = FAST TABLE (#2) · RIGHT = FULL CARD (#1) ==================== */
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
          {/* LEFT: FAST WATCHLIST TABLE (#2) */}
          <div className="lg:col-span-6 qc-card bg-white overflow-hidden">
            <div className="px-4 py-2.5 border-b border-[#EFEAE0] bg-[#FAF8F4] flex items-center justify-between text-[11px] font-bold text-[#7F8782]">
              <span>
                {filteredRows.length} produit{filteredRows.length > 1 ? "s" : ""} (clique pour la
                fiche complète)
              </span>
              <span>Meilleur prix · Jauge</span>
            </div>

            {filteredRows.length === 0 ? (
              <div className="p-6 text-center space-y-2 text-xs text-[#7F8782]">
                <p>Aucun produit dans cette catégorie / filtre.</p>
                <button
                  type="button"
                  onClick={() => setCollectionFilter("all")}
                  className="font-extrabold text-[#114B3C] underline cursor-pointer"
                >
                  Afficher tous mes produits suivis
                </button>
              </div>
            ) : (
              <div className="divide-y divide-[#EFEAE0]">
                {filteredRows.map((row) => {
                  const isSelected = activeRow?.fav.id === row.fav.id;
                  const best = row.best;
                  const added = best ? (isInList?.(best.item.id) ?? false) : false;

                  return (
                    <div
                      key={row.fav.id}
                      role="button"
                      tabIndex={0}
                      onClick={() => handleSelectRow(row)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          handleSelectRow(row);
                        }
                      }}
                      className={`p-3 flex flex-wrap items-center justify-between gap-3 transition cursor-pointer border-l-4 ${
                        isSelected
                          ? "bg-[#F3FAF7] border-l-[#114B3C]"
                          : "bg-white border-l-transparent hover:bg-[#FAF8F4]"
                      }`}
                    >
                      <div className="flex min-w-[8.5rem] flex-1 items-center gap-3">
                        <ProductReferenceImage
                          query={row.fav.query}
                          label={row.fav.label}
                          customImageUrl={row.fav.referenceImageUrl}
                          isLocked={Boolean(row.fav.referenceImageLocked)}
                          autoImageUrl={row.fav.autoImageUrl}
                          fallbackOfferImageUrl={best?.item.cutoutImageUrl}
                          onResolvedImage={
                            onUpdateFavoriteProduct
                              ? (url) => {
                                  if (!row.fav.referenceImageLocked && !row.fav.autoImageUrl) {
                                    onUpdateFavoriteProduct(row.fav.id, { autoImageUrl: url });
                                  }
                                }
                              : undefined
                          }
                          onEditClick={
                            onUpdateFavoriteProduct ? () => setPhotoPickerFav(row.fav) : undefined
                          }
                          sizeClass="h-12 w-12"
                        />

                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5">
                            <span className="font-extrabold text-xs sm:text-sm text-[#181C1A] truncate">
                              {row.fav.label}
                            </span>
                            {row.fav.pantryStatus === "low" && (
                              <span className="shrink-0 rounded bg-[#FDF4E3] px-1.5 py-0.2 text-[9px] font-extrabold text-[#8F5D0B]">
                                🧺 Vide
                              </span>
                            )}
                          </div>

                          <div className="flex flex-wrap items-center gap-1.5 mt-0.5 text-[11px]">
                            <span
                              className={`font-extrabold ${
                                row.signal === "buy"
                                  ? "text-[#114B3C]"
                                  : row.signal === "ok"
                                    ? "text-[#B87A14]"
                                    : row.signal === "wait"
                                      ? "text-[#D94E28]"
                                      : "text-[#7F8782]"
                              }`}
                            >
                              {row.signalBadge}
                            </span>
                            {best && (
                              <span className="text-[#535C57] truncate">
                                · {best.item.merchant}
                                {row.offers.length > 1 ? ` (+${row.offers.length - 1})` : ""}
                              </span>
                            )}
                          </div>
                        </div>
                      </div>

                      {/* Price + Unit + Mini Gauge + Quick +List */}
                      <div className="ml-auto flex items-center gap-2.5 shrink-0">
                        <div className="text-right max-w-[8.5rem] sm:max-w-[15rem]">
                          {/* Audit déc. 2026 (captures) : un long prix membre « 4,44 $ (membre) / 4,99 $ »
                              passe à la ligne au lieu d'écraser le nom du produit sur téléphone. */}
                          <div
                            className={`font-mono text-sm font-black tabular-nums leading-tight ${
                              row.signal === "buy" ? "text-[#114B3C]" : "text-[#D94E28]"
                            }`}
                          >
                            {best ? best.item.priceDisplay : "—"}
                          </div>
                          <div className="font-mono text-[10px] font-semibold text-[#7F8782]">
                            {best?.anatomy.perContainerBadge ??
                              (best ? formatUnitBadge(best.item.unitInfo, weightUnit) : null) ??
                              convertWeightBadgeText(best?.anatomy.unitPriceBadge, weightUnit) ??
                              (row.fav.targetPrice ? `≤ ${formatCAD(row.fav.targetPrice)}` : "Suivi")}
                          </div>
                        </div>

                        <div className="hidden sm:block w-12" aria-hidden="true">
                          <div
                            className="relative h-1.5 rounded-full"
                            style={{
                              background:
                                "linear-gradient(90deg, #16A34A 0%, #16A34A 32%, #EAB308 58%, #DC2626 100%)",
                            }}
                          >
                            <div
                              className="qc-keep-light absolute top-1/2 -translate-y-1/2 -translate-x-1/2 h-2.5 w-2.5 rounded-full bg-white border border-[#181C1A]"
                              style={{ left: `${signalGaugePct(row.signal, row.gaugePct)}%` }}
                            />
                          </div>
                        </div>

                        {best ? (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onAddToList(best.item);
                            }}
                            aria-label={`Ajouter ${row.fav.label} à Ma Liste`}
                            className={`flex h-8 w-8 items-center justify-center rounded-xl transition cursor-pointer shrink-0 ${
                              added
                                ? "bg-[#E6F2EE] text-[#114B3C] border border-[#B6DDD0]"
                                : "bg-[#114B3C] text-white hover:bg-[#0C392D]"
                            }`}
                            title="Ajouter le meilleur prix à Ma Liste"
                          >
                            {added ? <Check className="h-4 w-4" /> : <Plus className="h-4 w-4" />}
                          </button>
                        ) : (
                          <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#F4F1EA] text-[#7F8782]">
                            <Clock className="h-3.5 w-3.5" />
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* RIGHT: FULL DETAIL CARD (#1) ON DESKTOP */}
          <div className="hidden lg:block lg:col-span-6 sticky top-20">
            {activeRow && renderDetailCard(activeRow)}
          </div>
        </div>
      )}

      {/* MOBILE FULL DETAIL BOTTOM SHEET WHEN TAPPING A FAVORITE PRODUCT */}
      {mobileDetailOpen && activeRow && (
        <div
          className="lg:hidden fixed inset-0 z-50 flex flex-col justify-end bg-black/55 backdrop-blur-[1px]"
          onClick={() => setMobileDetailOpen(false)}
        >
          <div
            className="w-full max-h-[88vh] rounded-t-2xl bg-[#F7F5F0] border-t border-[#E5DFD3] shadow-2xl flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-4 py-2.5 border-b border-[#E5DFD3] bg-white">
              <span className="text-xs font-extrabold text-[#181C1A] truncate">
                Fiche détaillée · {activeRow.fav.label}
              </span>
              <button
                type="button"
                onClick={() => setMobileDetailOpen(false)}
                className="rounded-lg bg-[#EFEAE0] px-2.5 py-1 text-xs font-bold text-[#181C1A]"
              >
                Fermer ✕
              </button>
            </div>
            <div className="p-3 overflow-y-auto">{renderDetailCard(activeRow)}</div>
          </div>
        </div>
      )}

      {/* Multi-Flyer Picker Modal when clicking a Favorite Banner that has 2+ circulars */}
      {pickerBanner && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-[2px] p-0 sm:p-4"
          onClick={() => setPickerBanner(null)}
        >
          <div
            className="w-full max-w-lg rounded-t-2xl sm:rounded-2xl bg-white border border-[#E5DFD3] shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-3 border-b border-[#EFEAE0] px-5 py-4">
              <div className="flex items-center gap-3">
                {pickerBanner.merchantLogo && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    loading="lazy"
                    decoding="async"
                    src={pickerBanner.merchantLogo}
                    alt={pickerBanner.merchantName}
                    className="h-9 w-16 object-contain"
                  />
                )}
                <div>
                  <h3 className="font-extrabold text-base text-[#181C1A]">
                    {pickerBanner.merchantName}
                  </h3>
                  <p className="text-xs text-[#535C57]">
                    {pickerBanner.flyers.length} circulaires disponibles — choisis celui à ouvrir :
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setPickerBanner(null)}
                aria-label="Fermer le choix de circulaire"
                className="rounded-lg p-1.5 text-[#535C57] hover:bg-[#EFEAE0] cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="p-4 space-y-2.5 max-h-[65vh] overflow-y-auto">
              {pickerBanner.flyers.map((f) => {
                const sched = classifyFlyerSchedule(f);
                return (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => {
                      setPickerBanner(null);
                      onOpenFlyer(f);
                    }}
                    className="w-full rounded-xl border border-[#E5DFD3] bg-[#FAF8F4] p-3.5 text-left hover:border-[#114B3C] hover:bg-[#F3FAF7] transition flex items-center justify-between gap-3 cursor-pointer"
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-extrabold ${
                            sched.kind === "regular_weekly"
                              ? "bg-[#114B3C] text-white"
                              : sched.isUpcoming
                                ? "bg-[#F3E8FF] text-[#6B21A8]"
                                : "bg-[#FDF4E3] text-[#8F5D0B]"
                          }`}
                        >
                          {sched.kindLabel}
                        </span>
                        <span className="text-[11px] font-bold text-[#535C57]">
                          {sched.timingBadge}
                        </span>
                      </div>
                      <div className="font-extrabold text-sm text-[#181C1A] truncate">
                        {formatQuebecFlyerTitle(f.name)}
                      </div>
                      <div className="text-xs text-[#535C57] flex items-center gap-1.5">
                        <Calendar className="h-3 w-3 text-[#7F8782]" />
                        {sched.dateRangeFr}
                      </div>
                    </div>
                    <ArrowRight className="h-4 w-4 text-[#114B3C] shrink-0" />
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}
      {/* V4.2 Real Product Photo Picker Modal (Built-in Bank + Suggestions + Ctrl+V Permanent Embed + Upload) */}
      {photoPickerFav && onUpdateFavoriteProduct && (
        <FavoritePhotoPickerModal
          key={photoPickerFav.id}
          open={Boolean(photoPickerFav)}
          productLabel={photoPickerFav.label}
          initialQuery={photoPickerFav.query || photoPickerFav.label}
          currentImageUrl={photoPickerFav.referenceImageUrl}
          isLocked={Boolean(photoPickerFav.referenceImageLocked)}
          offerImageCandidates={
            (evaluatedRows.find((r) => r.fav.id === photoPickerFav.id)?.allOffers ?? [])
              .filter((o) => Boolean(o.item.cutoutImageUrl))
              .slice(0, 6)
              .map((o) => ({
                url: o.item.cutoutImageUrl!,
                label: `${o.item.merchant} · ${o.anatomy.cleanName}`,
              }))
          }
          onSelectImage={(imgUrl) => {
            onUpdateFavoriteProduct(photoPickerFav.id, {
              referenceImageUrl: imgUrl,
              referenceImageLocked: Boolean(imgUrl),
              ...(imgUrl === null ? { autoImageUrl: null } : {}),
              photoUpdatedAt: new Date().toISOString(),
            });
          }}
          onClose={() => setPhotoPickerFav(null)}
        />
      )}
    </div>
  );
}
