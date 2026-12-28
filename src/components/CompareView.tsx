"use client";

import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useResettableState } from "@/lib/use-resettable-state";
import {
  MapPin,
  Award,
  BarChart3,
  Check,
  GitBranch,
  Heart,
  LayoutGrid,
  List,
  Loader2,
  Pencil,
  Plus,
  RotateCcw,
  Scale,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Star,
  Store,
  Trash2,
  X,
} from "lucide-react";
import { getClientCache, getStaleClientCache, setClientCache } from "@/lib/client-cache";
import { filterCompareItems, queryForcesHalal, REFINEMENT_LABELS } from "@/lib/compare-view";
import type { SearchTruncation } from "@/lib/flipp";
import { resolveOfferTiming } from "@/lib/offer-timing";
import {
  detectFlyerTraps,
  formatCAD,
  formatSecondaryUnitBadge,
  formatUnitBadge,
} from "@/lib/pricing";
import {
  formatHistoryVerdictBadge,
  formatHistoryVerdictDetail,
} from "@/lib/price-history";
import { analyzeProductAnatomy } from "@/lib/product-anatomy";
import {
  buildRefinementSteps,
  classifyItemAttributes,
  getAisleEmoji,
  getFoodEmoji,
  type RefinementSelections,
  type RefinementStep,
} from "@/lib/search-taxonomy";
import { getMonthlyQcHighlights } from "@/lib/seasonality-qc";
import { readStrictRelevance, writeStrictRelevance } from "@/lib/compare-prefs";
import { merchantCanonicalKey } from "@/lib/product-matcher";
import { addToListLabel, isPriceMatchEligible, isUnpricedItem, defaultFavoriteTarget } from "@/lib/item-actions";
import { buildSelectableBanners, priceVariantsLabel } from "@/lib/dedupe";
import {
  compareSortOptions,
  cheapestOfferSummary,
  unitSortGroupLabel,
  unitSortKey,
  bestPriceSection,
  primaryUnitRank,
  sortCompareItems,
  type CompareSortKey,
} from "@/lib/compare-sort";
import { offerPeekFromFlyerItem, type OfferPeek } from "@/lib/offer-navigation";
import type {
  CustomStoreFilter,
  DietaryTag,
  FavoriteMerchant,
  FlyerItem,
  FlyerSummary,
  LoyaltyProgram,
  OfferTimingFilter,
  WeightDisplayUnit,
} from "@/lib/types";
import { WeightUnitToggle } from "./WeightUnitToggle";

interface CompareViewProps {
  postalCode: string;
  initialQuery?: string;
  onQueryChange?: (query: string) => void;
  priceMatchStore: string;
  defaultTimingFilter?: OfferTimingFilter;
  defaultSort?: CompareSortKey;
  weightUnit?: WeightDisplayUnit;
  onChangeWeightUnit?: (unit: WeightDisplayUnit) => void;
  loyaltyCards?: LoyaltyProgram[];
  flyers?: FlyerSummary[];
  favoriteMerchants?: FavoriteMerchant[];
  customStoreFilters?: CustomStoreFilter[];
  onSaveCustomStoreFilter?: (filter: CustomStoreFilter) => void;
  onDeleteCustomStoreFilter?: (id: string) => void;
  isInList: (flyerItemId: number) => boolean;
  isWatched?: (name: string) => boolean;
  onSelectItem: (item: FlyerItem) => void;
  onAddToList: (item: FlyerItem, options?: { isPriceMatch?: boolean }) => void;
  onToggleWatch?: (item: FlyerItem, targetPrice: number | null) => void;
  /** V4.3 : Aperçu d'offre (carrousel de tous les résultats, grande photo, format) */
  onPeekOffers?: (offers: OfferPeek[], index: number, title: string) => void;
  /** V4.3 : ouvre le circulaire exactement à l'endroit où l'offre est affichée */
  onOpenInFlyer?: (offer: OfferPeek) => void;
  /** Change à chaque appui sur « Recherche » (menu Vitrine) : le curseur va dans le champ. */
  focusSearchNonce?: number;
}

const QUICK_CHIPS: Array<{ query: string; emoji: string }> = [
  { query: "Red Bull", emoji: "🐂" },
  { query: "Poitrine de poulet", emoji: "🍗" },
  { query: "Poulet halal", emoji: "🌙" },
  { query: "Bœuf halal", emoji: "🥩" },
  { query: "Beurre", emoji: "🧈" },
  { query: "Fromage cheddar", emoji: "🧀" },
  { query: "Café", emoji: "☕" },
  { query: "Fraises", emoji: "🍓" },
  { query: "Œufs", emoji: "🥚" },
  { query: "Saumon", emoji: "🐟" },
  { query: "Lait", emoji: "🥛" },
  { query: "Pain", emoji: "🥖" },
  { query: "Papier hygiénique", emoji: "🧻" },
];

const DIETARY_FILTERS: Array<{ id: DietaryTag | "all"; label: string; emoji: string }> = [
  { id: "all", label: "Tous", emoji: "✨" },
  { id: "halal", label: "Halal", emoji: "🌙" },
  { id: "quebec", label: "Aliments du QC", emoji: "🍁" },
  { id: "bio", label: "Bio", emoji: "🌿" },
  { id: "sans_gluten", label: "Sans gluten", emoji: "🌾" },
];

const PRESET_EMOJIS = ["🏪", "🚗", "🌙", "💰", "⭐", "🏠", "🥩", "🛒"];

function tagToneClass(tone: "emerald" | "amber" | "slate" | "blue"): string {
  switch (tone) {
    case "emerald":
      return "bg-[#E6F2EE] text-[#114B3C] border-[#B6DDD0]";
    case "amber":
      return "bg-[#FDF4E3] text-[#8F5D0B] border-[#ECD5A6]";
    case "blue":
      return "bg-[#EBF4FF] text-[#1D4ED8] border-[#BFDBFE]";
    default:
      return "bg-[#F3F1EC] text-[#535C57] border-[#E5DFD3]";
  }
}

/** Réponse de /api/search gardée par l'écran. */
interface CachedSearch {
  items: FlyerItem[];
  /** Faux quand une source ou des détails d'offres n'ont pas répondu (jamais gardé comme définitif). */
  complete: boolean;
  /** Flipp a coupé la liste à 150 articles. */
  truncated: SearchTruncation | null;
}

/** Nouvelles tentatives automatiques quand une recherche revient incomplète. */
const MAX_SEARCH_AUTO_RETRIES = 3;

// Dernier résultat reçu par recherche : reste affiché si le cache expire pendant la visite.
const lastSearchByKey = new Map<string, CachedSearch>();
function rememberSearch(key: string, payload: CachedSearch): void {
  lastSearchByKey.delete(key);
  lastSearchByKey.set(key, payload);
  if (lastSearchByKey.size > 30) {
    const oldest = lastSearchByKey.keys().next().value;
    if (oldest) lastSearchByKey.delete(oldest);
  }
}

export function CompareView({
  postalCode,
  initialQuery = "",
  onQueryChange,
  priceMatchStore,
  defaultTimingFilter = "active",
  defaultSort = "price",
  weightUnit = "100g",
  onChangeWeightUnit,
  loyaltyCards = [],
  flyers = [],
  favoriteMerchants = [],
  customStoreFilters = [],
  onSaveCustomStoreFilter,
  onDeleteCustomStoreFilter,
  isInList,
  isWatched,
  onSelectItem,
  onAddToList,
  onToggleWatch,
  onPeekOffers,
  onOpenInFlyer,
  focusSearchNonce = 0,
}: CompareViewProps) {
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  useEffect(() => {
    if (focusSearchNonce === 0) return;
    searchInputRef.current?.focus();
    searchInputRef.current?.select();
  }, [focusSearchNonce]);
  const [input, setInput] = useState(initialQuery || "Poitrine de poulet");
  const [activeQuery, setActiveQuery] = useState(initialQuery || "Poitrine de poulet");
  const searchKey = `search:v3:${activeQuery.trim().toLowerCase()}:${postalCode}`;
  const [cacheTick, setCacheTick] = useState(0);
  const [searchError, setSearchError] = useState<{ key: string; message: string } | null>(null);
  const [retryNonce, setRetryNonce] = useState(0);
  const [autoRetry, setAutoRetry] = useState<{ key: string; count: number }>({ key: "", count: 0 });
  const handledRetry = useRef(0);
  const [sortBy, setSortBy] = useResettableState<CompareSortKey>(defaultSort);

  // Store filter can be: "Tous" | "__FAVORITES__" | "preset:<id>" | "<exact merchant name>"
  const [storeFilter, setStoreFilter] = useState<string>("Tous");
  const [dietaryFilter, setDietaryFilter] = useState<DietaryTag | "all">("all");
  // V4 : filtre temporel intelligent (masque automatiquement les offres limitées expirées ex. fin de semaine Pharmaprix)
  const [timingFilter, setTimingFilter] = useResettableState<OfferTimingFilter>(defaultTimingFilter);
  const [showExpired, setShowExpired] = useState(false);
  // Audit déc. 2026 (§7.6) : le réglage reste tel que laissé (cet appareil).
  const [strictRelevance, setStrictRelevance] = useState(() => readStrictRelevance());
  const [refinements, setRefinements] = useState<RefinementSelections>({});
  const [layoutMode, setLayoutMode] = useState<"cards" | "rows">("cards");

  // Custom Store Filter Builder drawer state
  const [builderOpen, setBuilderOpen] = useState(false);
  const [editingPresetId, setEditingPresetId] = useState<string | null>(null);
  const [presetName, setPresetName] = useState("");
  const [presetEmoji, setPresetEmoji] = useState("🚗");
  const [presetMerchants, setPresetMerchants] = useState<string[]>([]);

  const searchResult = useMemo(() => {
    void cacheTick;
    return (
      getClientCache<CachedSearch>(searchKey) ??
      lastSearchByKey.get(searchKey) ??
      getStaleClientCache<CachedSearch>(searchKey) ??
      null
    );
  }, [searchKey, cacheTick]);

  const rawItems = useMemo(() => searchResult?.items ?? [], [searchResult]);
  const searchErrorMsg = searchError?.key === searchKey ? searchError.message : null;
  const loading = Boolean(activeQuery.trim()) && !searchResult && !searchErrorMsg;

  useEffect(() => {
    if (!activeQuery.trim()) return;
    const forced = retryNonce !== handledRetry.current;
    handledRetry.current = retryNonce;
    const existing = getClientCache<CachedSearch>(searchKey);
    // Un résultat incomplet n'est jamais gardé comme définitif : on redemande.
    if (existing && existing.complete && !forced) return;
    let cancelled = false;

    fetch(
      `/api/search?q=${encodeURIComponent(activeQuery.trim())}&postalCode=${encodeURIComponent(
        postalCode
      )}`
    )
      .then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.json() as Promise<{
          items?: FlyerItem[];
          complete?: boolean;
          truncated?: SearchTruncation | null;
        }>;
      })
      .then((data) => {
        if (cancelled) return;
        const payload: CachedSearch = {
          items: data.items ?? [],
          complete: data.complete !== false,
          truncated: data.truncated ?? null,
        };
        setClientCache(searchKey, payload, payload.complete ? undefined : 60 * 1000);
        rememberSearch(searchKey, payload);
        setSearchError(null);
        setCacheTick((t) => t + 1);
      })
      .catch(() => {
        // Audit déc. 2026 (§3.1, PERF-6) : un échec n'est JAMAIS gardé comme « 0 résultat ».
        if (!cancelled) {
          setSearchError({
            key: searchKey,
            message: "La recherche n'a pas pu se terminer : les circulaires n'ont pas répondu.",
          });
        }
      });

    return () => {
      cancelled = true;
    };
  }, [activeQuery, postalCode, searchKey, retryNonce]);

  // Résultat incomplet : jusqu'à 3 nouvelles tentatives automatiques, puis un bouton.
  const searchIncomplete = Boolean(searchResult && !searchResult.complete);
  const autoRetriesDone = autoRetry.key === searchKey ? autoRetry.count : 0;
  const autoRetriesLeft = autoRetriesDone < MAX_SEARCH_AUTO_RETRIES;
  useEffect(() => {
    if (!searchIncomplete || !autoRetriesLeft) return;
    const timer = setTimeout(() => {
      setAutoRetry({ key: searchKey, count: autoRetriesDone + 1 });
      setRetryNonce((n) => n + 1);
    }, 6000 * (autoRetriesDone + 1));
    return () => clearTimeout(timer);
  }, [searchIncomplete, autoRetriesLeft, autoRetriesDone, searchKey, searchResult]);

  // Audit 16 déc. 2026 (5.D3) : une recherche vide n'est plus silencieuse — message explicite.
  const [emptySearchNotice, setEmptySearchNotice] = useState(false);

  const handleRunQuery = (q: string) => {
    const trimmed = q.trim();
    if (!trimmed) {
      setEmptySearchNotice(true);
      return;
    }
    setEmptySearchNotice(false);
    setInput(trimmed);
    setActiveQuery(trimmed);
    setRefinements({});
    onQueryChange?.(trimmed);
    // V3.5 (P1-12) : un filtre diététique ne survit plus silencieusement à une nouvelle recherche
    // (sauf si la requête elle-même demande « halal »).
    setDietaryFilter(/\bhalal\b/i.test(trimmed) ? "halal" : "all");
    // Keep "Mes favoris" or custom preset active across searches! Only reset if it was a single store name
    if (
      storeFilter !== "Tous" &&
      storeFilter !== "__FAVORITES__" &&
      !storeFilter.startsWith("preset:")
    ) {
      setStoreFilter("Tous");
    }
  };

  // All selectable Quebec banners for the custom filter creator (flyers + current results + favorites)
  const allSelectableBanners = useMemo(
    () => buildSelectableBanners(flyers, favoriteMerchants, rawItems),
    [flyers, favoriteMerchants, rawItems]
  );

  const favoriteMerchantNamesSet = useMemo(
    () => new Set(favoriteMerchants.map((m) => merchantCanonicalKey(m.merchantName))),
    [favoriteMerchants]
  );

  const activePreset = useMemo(() => {
    if (!storeFilter.startsWith("preset:")) return null;
    const id = storeFilter.slice("preset:".length);
    return customStoreFilters.find((f) => f.id === id) ?? null;
  }, [storeFilter, customStoreFilters]);

  const activePresetSet = useMemo(
    () => new Set((activePreset?.merchants ?? []).map((m) => merchantCanonicalKey(m))),
    [activePreset]
  );

  // Audit déc. 2026 (§3.2, §7.4) : UN seul calcul pour les cartes, les pastilles de validité, le
  // bandeau du régime et le menu des bannières (chaque compteur applique tous les autres filtres).
  const storeMatches = useCallback(
    (merchant: string) => {
      if (storeFilter === "__FAVORITES__") {
        return favoriteMerchantNamesSet.has(merchantCanonicalKey(merchant));
      }
      if (storeFilter.startsWith("preset:")) {
        return !activePreset || activePresetSet.has(merchantCanonicalKey(merchant));
      }
      return storeFilter === "Tous" || merchant === storeFilter;
    },
    [storeFilter, favoriteMerchantNamesSet, activePreset, activePresetSet]
  );

  const compare = useMemo(
    () =>
      filterCompareItems(rawItems, {
        query: activeQuery,
        strictRelevance,
        storeMatches,
        dietary: dietaryFilter,
        refinements,
        timingFilter,
        showExpired,
      }),
    [rawItems, activeQuery, strictRelevance, storeMatches, dietaryFilter, refinements, timingFilter, showExpired]
  );
  const timingCounts = compare.timingCounts;
  const excludedByRelevance = compare.excludedByRelevance;
  const refinedItems = compare.visible;

  // Step 3: Dynamically compute the NEXT contextual refinement questions
  const refinementSteps: RefinementStep[] = useMemo(
    () => buildRefinementSteps(refinedItems, refinements),
    [refinedItems, refinements]
  );

  const activeRefinementEntries = useMemo(
    () =>
      Object.entries(refinements).filter(([, v]) => Boolean(v)) as Array<
        [RefinementStep["key"], string]
      >,
    [refinements]
  );

  // Menu « Par bannière » : seulement les bannières qui ont des cartes (§7.4) ; la bannière choisie
  // y reste même si un autre filtre la vide, pour pouvoir la retirer.
  const stores = useMemo(() => {
    const isSingleStore =
      storeFilter !== "Tous" && storeFilter !== "__FAVORITES__" && !storeFilter.startsWith("preset:");
    if (!isSingleStore || compare.stores.includes(storeFilter)) return compare.stores;
    return [...compare.stores, storeFilter].sort((a, b) => a.localeCompare(b, "fr-CA"));
  }, [compare.stores, storeFilter]);

  // V3.5 (P0-2) : tri sans mélange d'unités ($/lb vs $/100 g vs emballage) + tri par note /10
  const sortedItems = useMemo(() => sortCompareItems(refinedItems, sortBy), [refinedItems, sortBy]);

  // V4.3 : clic sur un résultat = Aperçu d'offre (← → pour comparer tous les magasins), fiche via 📊
  const openItemPeek = (idx: number) => {
    const target = sortedItems[idx];
    if (!target) return;
    if (onPeekOffers) {
      onPeekOffers(
        sortedItems.map(offerPeekFromFlyerItem),
        idx,
        `Comparer « ${activeQuery.trim()} » · ${sortedItems.length} offres`
      );
    } else {
      onSelectItem(target);
    }
  };

  // Audit déc. 2026 (§6.2) : sections du tri « Meilleur prix » (format le plus courant d'abord).
  const primaryRank = useMemo(() => primaryUnitRank(refinedItems), [refinedItems]);
  const bestPriceSections = useMemo(
    () => (sortBy === "price" ? sortedItems.map((it) => bestPriceSection(it, primaryRank, weightUnit)) : []),
    [sortBy, sortedItems, primaryRank, weightUnit]
  );
  const showBestPriceSections = useMemo(
    () => new Set(bestPriceSections.map((sec) => sec.order)).size > 1,
    [bestPriceSections]
  );

  // V3.6 (QA 6) : en tri unitaire, un intertitre sépare chaque dimension (poids, volume,
  // unité, sans format) pour que les offres sans prix unitaire ne semblent pas « les plus chères ».
  const unitGroupHeader = (i: number) => {
    if (sortBy === "price") {
      if (!showBestPriceSections) return null;
      const sec = bestPriceSections[i];
      if (!sec || (i > 0 && bestPriceSections[i - 1]?.order === sec.order)) return null;
      return (
        <div className="col-span-full pt-1 text-[11px] font-extrabold uppercase tracking-wide text-[#7F8782]">
          {sec.label}
        </div>
      );
    }
    if (sortBy !== "unit") return null;
    const rank = unitSortKey(sortedItems[i]?.unitInfo).rank;
    const prevRank = i > 0 ? unitSortKey(sortedItems[i - 1]?.unitInfo).rank : -1;
    if (rank === prevRank) return null;
    return (
      <div className="col-span-full pt-1 text-[11px] font-extrabold uppercase tracking-wide text-[#7F8782]">
        {unitSortGroupLabel(rank, weightUnit)}
      </div>
    );
  };

  // V3.6 (QA 2) : jamais un prix /lb présenté comme un prix total.
  // Audit déc. 2026 (§6.2) : = la 1re carte du tri par défaut, quel que soit le tri choisi.
  const cheapest = useMemo(
    () => cheapestOfferSummary(refinedItems, weightUnit),
    [refinedItems, weightUnit]
  );

  const activeQueryEmoji = getFoodEmoji(activeQuery);

  const openNewPresetBuilder = () => {
    setEditingPresetId(null);
    setPresetName("");
    setPresetEmoji("🚗");
    // Pre-tick favorite merchants if user has any, otherwise empty
    setPresetMerchants(favoriteMerchants.map((m) => m.merchantName));
    setBuilderOpen(true);
  };

  const openEditPresetBuilder = (preset: CustomStoreFilter) => {
    setEditingPresetId(preset.id);
    setPresetName(preset.name);
    setPresetEmoji(preset.emoji || "🏪");
    setPresetMerchants(preset.merchants);
    setBuilderOpen(true);
  };

  const handleSavePreset = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = presetName.trim();
    if (!trimmed || presetMerchants.length === 0 || !onSaveCustomStoreFilter) return;
    const id = editingPresetId ?? `sf-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    onSaveCustomStoreFilter({
      id,
      name: trimmed,
      emoji: presetEmoji,
      merchants: presetMerchants,
      createdAt: new Date().toISOString(),
    });
    setStoreFilter(`preset:${id}`);
    setBuilderOpen(false);
    setEditingPresetId(null);
  };

  const toggleMerchantInPreset = (merchantName: string) => {
    setPresetMerchants((prev) =>
      prev.includes(merchantName)
        ? prev.filter((m) => m !== merchantName)
        : [...prev, merchantName]
    );
  };

  return (
    <div className="space-y-5">
      <div className="qc-card p-4 sm:p-5 bg-white space-y-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight text-[#181C1A] flex items-center gap-2">
            <span>⚖️</span>
            Comparateur intelligent & Prix au 100 g / lb
          </h1>
          <p className="text-xs sm:text-sm text-[#535C57] mt-1">
            Compare toutes les bannières du Québec autour de{" "}
            <span className="font-mono font-bold text-[#114B3C]">{postalCode}</span> et affine
            instantanément par magasins favoris, groupes personnalisés ou coupe exacte.
          </p>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            handleRunQuery(input);
          }}
          className="flex flex-col sm:flex-row gap-2"
        >
          <div className="relative flex-1">
            <Search className="absolute left-3.5 top-3 h-4 w-4 text-[#7F8782]" />
            <input
              ref={searchInputRef}
              type="text"
              aria-label="Produit à comparer"
              value={input}
              onChange={(e) => {
                setInput(e.target.value);
                if (e.target.value.trim()) setEmptySearchNotice(false);
              }}
              placeholder="Rechercher un produit (ex. Poitrine de poulet, Beurre, Saumon…)"
              className="w-full rounded-xl border border-[#D5CEC0] bg-[#FAF8F4] py-2.5 pl-10 pr-4 text-sm focus:border-[#114B3C] focus:bg-white focus:outline-none"
            />
          </div>
          <button
            type="submit"
            className="rounded-xl bg-[#114B3C] px-6 py-2.5 text-sm font-bold text-white hover:bg-[#0C392D] transition cursor-pointer"
          >
            🔍 Rechercher
          </button>
        </form>

        {/* Audit 16 déc. 2026 (5.D3) : retour visuel quand on lance une recherche vide. */}
        {emptySearchNotice && (
          <p role="alert" className="text-xs font-bold text-[#9A3412]">
            Tape un produit à rechercher (ex. poulet, beurre, café) — le champ est vide, les
            résultats affichés sont ceux de la recherche précédente.
          </p>
        )}

        {/* Quick staple chips with food emojis */}
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] font-semibold text-[#7F8782] mr-1">Essentiels :</span>
          {QUICK_CHIPS.map((chip) => (
            <button
              key={chip.query}
              type="button"
              onClick={() => handleRunQuery(chip.query)}
              className={`inline-flex items-center gap-1 rounded-full px-3 py-1 text-xs font-semibold transition cursor-pointer ${
                activeQuery.toLowerCase() === chip.query.toLowerCase()
                  ? "bg-[#114B3C] text-white shadow-xs"
                  : "bg-[#F7F5F0] text-[#535C57] hover:bg-[#EFEAE0] hover:text-[#181C1A]"
              }`}
            >
              <span>{chip.emoji}</span>
              <span>{chip.query}</span>
            </button>
          ))}
        </div>

        {/* V3 #8 — Widget « En saison ce mois-ci au Québec » */}
        {(() => {
          const seasonal = getMonthlyQcHighlights();
          return (
            <div className="rounded-2xl border border-[#D4E6DF] bg-[#F4FAF7] px-3.5 py-2.5 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs font-extrabold text-[#114B3C]">
                  📅 En saison ce mois-ci au Québec ({seasonal.monthName}) — clique pour comparer
                </div>
                <span className="text-[10px] font-semibold text-[#535C57]">
                  Meilleurs prix saisonniers QC
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {seasonal.highlights.map((h) => {
                  const isActive = activeQuery.toLowerCase() === h.query.toLowerCase();
                  return (
                    <button
                      key={`${seasonal.month}-${h.query}`}
                      type="button"
                      onClick={() => handleRunQuery(h.query)}
                      title={`${h.reason} (${h.tag})`}
                      className={`inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1 text-xs font-bold transition cursor-pointer ${
                        isActive
                          ? "border-[#114B3C] bg-[#114B3C] text-white shadow-xs"
                          : "border-[#C8E4D9] bg-white text-[#181C1A] hover:border-[#114B3C] hover:bg-[#E6F2EE]"
                      }`}
                    >
                      <span>{h.emoji}</span>
                      <span>{h.label}</span>
                      <span
                        className={`hidden sm:inline rounded-md px-1.5 py-0.2 text-[10px] font-semibold ${
                          isActive
                            ? "bg-white/20 text-white"
                            : "bg-[#F3FAF7] text-[#114B3C]"
                        }`}
                      >
                        {h.tag}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })()}

        {/* STORE FILTER BAR: All / Mes favoris / Custom Saved Store Filters + "+ Créer un filtre" */}
        <div className="rounded-2xl border border-[#EFEAE0] bg-[#FAF8F4] p-3 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-xs font-extrabold text-[#181C1A]">
              <SlidersHorizontal className="h-3.5 w-3.5 text-[#114B3C]" />
              <span>Magasins inclus dans la comparaison</span>
            </div>
            {onSaveCustomStoreFilter && (
              <button
                type="button"
                onClick={() => (builderOpen ? setBuilderOpen(false) : openNewPresetBuilder())}
                className="inline-flex items-center gap-1 rounded-lg bg-white border border-[#D5CEC0] px-2.5 py-1 text-[11px] font-bold text-[#114B3C] hover:border-[#114B3C] hover:bg-[#F3FAF7] transition cursor-pointer"
              >
                {builderOpen ? <X className="h-3 w-3" /> : <Plus className="h-3 w-3" />}
                {builderOpen ? "Fermer" : "Nouveau filtre magasins"}
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {/* Tous */}
            <button
              type="button"
              onClick={() => setStoreFilter("Tous")}
              className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-bold transition cursor-pointer ${
                storeFilter === "Tous"
                  ? "bg-[#114B3C] text-white shadow-xs"
                  : "bg-white border border-[#E5DFD3] text-[#535C57] hover:border-[#114B3C]"
              }`}
            >
              <span>🏪</span>
              <span>Tous</span>
            </button>

            {/* Mes favoris */}
            <button
              type="button"
              onClick={() => setStoreFilter("__FAVORITES__")}
              disabled={favoriteMerchants.length === 0}
              title={
                favoriteMerchants.length === 0
                  ? "Ajoute d'abord des bannières dans l'onglet Favoris"
                  : `Afficher uniquement tes ${favoriteMerchants.length} bannières favorites (${favoriteMerchants
                      .map((m) => m.merchantName)
                      .join(", ")})`
              }
              className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-bold transition cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                storeFilter === "__FAVORITES__"
                  ? "bg-[#D94E28] text-white shadow-xs"
                  : "bg-white border border-[#E5DFD3] text-[#181C1A] hover:border-[#D94E28] hover:text-[#D94E28]"
              }`}
            >
              <Heart
                className={`h-3.5 w-3.5 ${
                  storeFilter === "__FAVORITES__" ? "fill-current" : "text-[#D94E28]"
                }`}
              />
              <span>Mes favoris</span>
              <span
                className={`rounded-full px-1.5 text-[10px] font-extrabold ${
                  storeFilter === "__FAVORITES__"
                    ? "bg-white/25 text-white"
                    : "bg-[#FCECE7] text-[#D94E28]"
                }`}
              >
                {favoriteMerchants.length}
              </span>
            </button>

            {/* User's Custom Store Filter Presets */}
            {customStoreFilters.map((preset) => {
              const active = storeFilter === `preset:${preset.id}`;
              return (
                <div
                  key={preset.id}
                  className={`inline-flex items-center rounded-xl border transition ${
                    active
                      ? "border-[#114B3C] bg-[#114B3C] text-white shadow-xs"
                      : "border-[#E5DFD3] bg-white text-[#181C1A] hover:border-[#114B3C]"
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => setStoreFilter(`preset:${preset.id}`)}
                    title={preset.merchants.join(", ")}
                    className="inline-flex items-center gap-1.5 pl-3 pr-2 py-1.5 text-xs font-bold cursor-pointer"
                  >
                    <span>{preset.emoji || "🏪"}</span>
                    <span>{preset.name}</span>
                    <span
                      className={`rounded-full px-1.5 text-[10px] font-extrabold ${
                        active ? "bg-white/20 text-white" : "bg-[#EFEAE0] text-[#535C57]"
                      }`}
                    >
                      {preset.merchants.length}
                    </span>
                  </button>
                  {onSaveCustomStoreFilter && (
                    <button
                      aria-label={`Modifier « ${preset.name} »`}
                      type="button"
                      onClick={() => openEditPresetBuilder(preset)}
                      className={`p-1.5 transition cursor-pointer ${
                        active
                          ? "text-white/75 hover:text-white"
                          : "text-[#7F8782] hover:text-[#114B3C]"
                      }`}
                      title={`Modifier « ${preset.name} »`}
                    >
                      <Pencil className="h-3 w-3" />
                    </button>
                  )}
                  {onDeleteCustomStoreFilter && (
                    <button
                      aria-label={`Supprimer « ${preset.name} »`}
                      type="button"
                      onClick={() => {
                        if (active) setStoreFilter("Tous");
                        onDeleteCustomStoreFilter(preset.id);
                      }}
                      className={`pr-2 pl-0.5 py-1.5 transition cursor-pointer ${
                        active
                          ? "text-white/75 hover:text-[#FFD100]"
                          : "text-[#7F8782] hover:text-[#D94E28]"
                      }`}
                      title={`Supprimer « ${preset.name} »`}
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  )}
                </div>
              );
            })}
          </div>

          {/* Active preset / favorites store list reminder */}
          {storeFilter === "__FAVORITES__" && favoriteMerchants.length > 0 && (
            <div className="text-[11px] text-[#535C57]">
              Bannières incluses :{" "}
              <strong className="text-[#181C1A]">
                {favoriteMerchants.map((m) => m.merchantName).join(" · ")}
              </strong>
            </div>
          )}
          {activePreset && (
            <div className="text-[11px] text-[#535C57]">
              Magasins dans « {activePreset.name} » :{" "}
              <strong className="text-[#181C1A]">{activePreset.merchants.join(" · ")}</strong>
            </div>
          )}

          {/* Inline Custom Store Filter Creator / Editor */}
          {builderOpen && (
            <form
              onSubmit={handleSavePreset}
              className="mt-2 rounded-xl border border-[#B6DDD0] bg-white p-3.5 space-y-3 shadow-xs"
            >
              <div className="flex items-center justify-between">
                <div className="text-xs font-extrabold text-[#114B3C]">
                  {editingPresetId
                    ? "✏️ Modifier ton filtre personnalisé"
                    : "✨ Créer un filtre personnalisé de magasins"}
                </div>
                <button
                  type="button"
                  onClick={() => setBuilderOpen(false)}
                  aria-label="Fermer l'éditeur de liste de magasins"
                  className="rounded p-1 text-[#7F8782] hover:bg-[#EFEAE0] cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>

              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  type="text"
                  value={presetName}
                  onChange={(e) => setPresetName(e.target.value)}
                  placeholder="Titre du filtre (ex. Proche de chez moi, Tournée Halal, Prix bas…)"
                  className="flex-1 rounded-xl border border-[#D5CEC0] bg-[#FAF8F4] px-3 py-2 text-xs font-semibold focus:border-[#114B3C] focus:bg-white focus:outline-none"
                  required
                />
                <div className="flex items-center gap-1">
                  {PRESET_EMOJIS.map((em) => (
                    <button
                      key={em}
                      type="button"
                      onClick={() => setPresetEmoji(em)}
                      aria-label={`Emoji ${em}`}
                      aria-pressed={presetEmoji === em}
                      className={`h-8 w-8 rounded-lg border text-sm transition cursor-pointer ${
                        presetEmoji === em
                          ? "border-[#114B3C] bg-[#E6F2EE] scale-105"
                          : "border-[#E5DFD3] bg-[#FAF8F4] hover:bg-white"
                      }`}
                    >
                      {em}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-[11px] text-[#535C57]">
                  <span className="font-bold">
                    Coche uniquement les magasins à inclure ({presetMerchants.length} sélectionné
                    {presetMerchants.length > 1 ? "s" : ""}) :
                  </span>
                  {presetMerchants.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setPresetMerchants([])}
                      className="text-[#D94E28] font-bold hover:underline cursor-pointer"
                    >
                      Tout décocher
                    </button>
                  )}
                </div>

                <div className="flex flex-wrap gap-1.5 max-h-40 overflow-y-auto p-1">
                  {allSelectableBanners.map((b) => {
                    const checked = presetMerchants.includes(b.name);
                    return (
                      <button
                        key={b.name}
                        type="button"
                        onClick={() => toggleMerchantInPreset(b.name)}
                        className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-bold transition cursor-pointer ${
                          checked
                            ? "border-[#114B3C] bg-[#114B3C] text-white"
                            : "border-[#E5DFD3] bg-[#FAF8F4] text-[#181C1A] hover:border-[#114B3C]"
                        }`}
                      >
                        {checked && <Check className="h-3 w-3" />}
                        {b.logo && (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            loading="lazy"
                            decoding="async"
                            src={b.logo}
                            alt=""
                            className="h-4 w-4 rounded-xs object-contain bg-white p-0.5"
                          />
                        )}
                        <span>{b.name}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setBuilderOpen(false)}
                  className="rounded-xl border border-[#E5DFD3] px-3.5 py-1.5 text-xs font-bold text-[#535C57] hover:bg-[#FAF8F4] cursor-pointer"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  disabled={!presetName.trim() || presetMerchants.length === 0}
                  className="rounded-xl bg-[#114B3C] px-4 py-1.5 text-xs font-bold text-white hover:bg-[#0C392D] disabled:opacity-45 cursor-pointer"
                >
                  {editingPresetId ? "Enregistrer les modifications" : "Créer et activer ce filtre"}
                </button>
              </div>
            </form>
          )}
        </div>

        {/* V4 Temporal Filter Bar: En cours | Semaine prochaine | Tous (+ hidden expired counter) */}
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[#EFEAE0] bg-[#FAF8F4] px-3 py-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] font-bold text-[#7F8782] mr-0.5">Validité :</span>
            {(
              [
                {
                  id: "active",
                  label: "🟢 En cours",
                  count: timingCounts.active,
                  activeClass: "bg-[#114B3C] text-white border-[#114B3C]",
                },
                {
                  id: "upcoming",
                  label: "🟣 Sem. prochaine",
                  count: timingCounts.upcoming,
                  activeClass: "bg-[#6D28D9] text-white border-[#6D28D9]",
                },
                {
                  id: "all",
                  label: "📋 Tous",
                  count: timingCounts.all,
                  activeClass: "bg-[#181C1A] text-white border-[#181C1A]",
                },
              ] as Array<{
                id: OfferTimingFilter;
                label: string;
                count: number;
                activeClass: string;
              }>
            ).map((pill) => {
              const active = timingFilter === pill.id;
              return (
                <button
                  key={pill.id}
                  type="button"
                  onClick={() => setTimingFilter(pill.id)}
                  className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-bold transition cursor-pointer ${
                    active
                      ? pill.activeClass
                      : "border-[#E5DFD3] bg-white text-[#535C57] hover:border-[#114B3C]"
                  }`}
                >
                  <span>{pill.label}</span>
                  {rawItems.length > 0 && (
                    <span
                      className={`rounded-full px-1.5 font-mono text-[10px] ${
                        active ? "bg-white/20 text-white" : "bg-[#F4F1EA] text-[#535C57]"
                      }`}
                    >
                      {pill.count}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          {timingCounts.expired > 0 && (
            <button
              type="button"
              onClick={() => setShowExpired((v) => !v)}
              className={`rounded-lg border px-2.5 py-1 text-[11px] font-bold transition cursor-pointer ${
                showExpired
                  ? "border-[#D94E28] bg-[#FCECE7] text-[#B83B19]"
                  : "border-[#E5DFD3] bg-white text-[#7F8782] hover:text-[#181C1A]"
              }`}
              title="Offres terminées (ex. spéciaux fin de semaine dépassés) masquées automatiquement"
            >
              {showExpired
                ? `Masquer ${timingCounts.expired} expirée${timingCounts.expired > 1 ? "s" : ""}`
                : `⛔ ${timingCounts.expired} expirée${timingCounts.expired > 1 ? "s" : ""} masquée${timingCounts.expired > 1 ? "s" : ""}`}
            </button>
          )}
        </div>

        {/* Dietary filter bar + Strict Relevance Toggle */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] font-semibold text-[#7F8782] mr-1">Régime :</span>
            {DIETARY_FILTERS.map((df) => (
              <button
                key={df.id}
                type="button"
                // V3.5 (P1-12) : bascule ON/OFF au reclic (cohérent avec Aubaines)
                onClick={() => setDietaryFilter((curr) => (curr === df.id || df.id === "all" ? "all" : df.id))}
                aria-pressed={dietaryFilter === df.id}
                className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-bold transition cursor-pointer ${
                  dietaryFilter === df.id
                    ? "bg-[#114B3C] text-white"
                    : "bg-[#FAF8F4] border border-[#E5DFD3] text-[#535C57] hover:border-[#114B3C]"
                }`}
              >
                <span>{df.emoji}</span>
                <span>{df.label}</span>
              </button>
            ))}
          </div>

          {rawItems.length > 0 && (
            <button
              type="button"
              onClick={() => {
                const next = !strictRelevance;
                setStrictRelevance(next);
                writeStrictRelevance(next);
              }}
              aria-pressed={strictRelevance}
              className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-[11px] font-bold transition cursor-pointer ${
                strictRelevance
                  ? "bg-[#E6F2EE] text-[#114B3C] border border-[#B6DDD0]"
                  : "bg-[#FAF8F4] text-[#535C57] border border-[#E5DFD3]"
              }`}
              title={`Filtre automatiquement les articles hors-sujet (ex. nourriture pour animaux, bouillons). Réglage gardé sur cet appareil.${
                strictRelevance && excludedByRelevance > 0 ? ` ${excludedByRelevance} article(s) retiré(s).` : ""
              }`}
            >
              <Sparkles className="h-3 w-3" />
              Précision stricte {strictRelevance ? "ON" : "OFF"}
              {excludedByRelevance > 0 && strictRelevance && (
                <span className="rounded-full bg-[#114B3C] px-1.5 text-[10px] text-white">
                  -{excludedByRelevance}
                </span>
              )}
            </button>
          )}
        </div>

        {/* INTERACTIVE REFINEMENT TREE ("Arbre d'affinage intelligent") */}
        {!loading && (refinementSteps.length > 0 || activeRefinementEntries.length > 0) && (
          <div className="rounded-2xl border border-[#D4E6DF] bg-gradient-to-br from-[#F4FAF7] to-[#FAF8F4] p-3.5 sm:p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-extrabold text-[#114B3C]">
                <GitBranch className="h-4 w-4" />
                <span>
                  Affiner « {activeQueryEmoji} {activeQuery} » étape par étape
                </span>
              </div>
              {activeRefinementEntries.length > 0 && (
                <button
                  type="button"
                  onClick={() => setRefinements({})}
                  className="inline-flex items-center gap-1 rounded-lg bg-white border border-[#D4E6DF] px-2.5 py-1 text-[11px] font-bold text-[#114B3C] hover:bg-[#E6F2EE] cursor-pointer"
                >
                  <RotateCcw className="h-3 w-3" />
                  Réinitialiser l&apos;arbre
                </button>
              )}
            </div>

            {activeRefinementEntries.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="rounded-full bg-white border border-[#D4E6DF] px-2.5 py-1 text-[11px] font-bold text-[#535C57]">
                  {activeQueryEmoji} {activeQuery}
                </span>
                {activeRefinementEntries.map(([key, val]) => (
                  <span key={key} className="inline-flex items-center gap-1">
                    <span className="text-[#7F8782] text-xs">→</span>
                    <button
                      aria-label="Cliquer pour retirer ce filtre"
                      type="button"
                      onClick={() =>
                        setRefinements((prev) => {
                          const next = { ...prev };
                          delete next[key];
                          return next;
                        })
                      }
                      className="inline-flex items-center gap-1 rounded-full bg-[#114B3C] px-2.5 py-1 text-[11px] font-bold text-white hover:bg-[#D94E28] transition cursor-pointer"
                      title="Cliquer pour retirer ce filtre"
                    >
                      <span>{REFINEMENT_LABELS[val] ?? val}</span>
                      <X className="h-3 w-3 opacity-80" />
                    </button>
                  </span>
                ))}
              </div>
            )}

            {refinementSteps.slice(0, 2).map((step) => (
              <div key={step.key} className="space-y-1.5">
                <div className="text-[11px] font-bold text-[#535C57]">{step.question}</div>
                <div className="flex flex-wrap gap-1.5">
                  {step.options.map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() =>
                        setRefinements((prev) => ({ ...prev, [step.key]: opt.value }))
                      }
                      className="inline-flex items-center gap-1.5 rounded-xl border border-[#D4E6DF] bg-white px-3 py-1.5 text-xs font-bold text-[#181C1A] hover:border-[#114B3C] hover:bg-[#114B3C] hover:text-white transition shadow-2xs cursor-pointer group"
                    >
                      <span>{opt.emoji}</span>
                      <span>{opt.label}</span>
                      <span className="rounded-full bg-[#EFEAE0] px-1.5 py-0.2 font-mono text-[10px] font-extrabold text-[#535C57] group-hover:bg-white/20 group-hover:text-white">
                        {opt.count}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Sort, Store Filter Dropdown & Visual Layout Toggle */}
        {rawItems.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-[#EFEAE0]">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-xs font-semibold text-[#535C57]">
                {sortedItems.length} offre{sortedItems.length > 1 ? "s" : ""} affichée
                {sortedItems.length > 1 ? "s" : ""}
              </span>
              {cheapest && (
                <span
                  className="inline-flex max-w-full flex-wrap items-center gap-x-1 rounded-2xl bg-[#E6F2EE] px-2.5 py-0.5 text-xs font-bold text-[#114B3C]"
                  title={
                    (cheapest.soldByWeight
                      ? "Prix au poids : le total dépend de la quantité pesée en magasin. "
                      : "Prix de l'emballage affiché en circulaire. ") +
                    `Meilleur prix ${weightUnit === "lb" ? "à la livre" : "au 100 g"}, au 100 ml ou à l'unité : c'est la 1re carte du tri par défaut.`
                  }
                >
                  <span className="inline-flex items-center gap-1 whitespace-nowrap">
                    <Award className="h-3.5 w-3.5" />
                    Meilleur prix :
                  </span>
                  <span className="whitespace-nowrap">{cheapest.label}</span>
                  {cheapest.unitLabel && (
                    <span className="whitespace-nowrap font-semibold">· {cheapest.unitLabel}</span>
                  )}
                  <span className="font-semibold text-[#535C57]">({cheapest.item.merchant})</span>
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <select
                value={storeFilter}
                onChange={(e) => setStoreFilter(e.target.value)}
                className="rounded-xl border border-[#E5DFD3] bg-[#FAF8F4] px-3 py-1.5 text-xs font-semibold"
              >
                <option value="Tous">🏪 Toutes les bannières ({stores.length})</option>
                {favoriteMerchants.length > 0 && (
                  <option value="__FAVORITES__">
                    ❤️ Mes favoris uniquement ({favoriteMerchants.length})
                  </option>
                )}
                {customStoreFilters.length > 0 && (
                  <optgroup label="Mes filtres personnalisés">
                    {customStoreFilters.map((preset) => (
                      <option key={preset.id} value={`preset:${preset.id}`}>
                        {preset.emoji} {preset.name} ({preset.merchants.length})
                      </option>
                    ))}
                  </optgroup>
                )}
                <optgroup label="Par bannière">
                  {stores.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </optgroup>
              </select>

              <select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as CompareSortKey)}
                aria-label="Ordre de tri des résultats"
                className="max-w-full rounded-xl border border-[#E5DFD3] bg-[#FAF8F4] px-3 py-1.5 text-xs font-semibold"
              >
                {compareSortOptions(weightUnit).map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>

              {onChangeWeightUnit && (
                <WeightUnitToggle
                  value={weightUnit}
                  onChange={onChangeWeightUnit}
                  size="sm"
                />
              )}

              <div className="inline-flex rounded-xl border border-[#E5DFD3] bg-[#FAF8F4] p-0.5">
                <button
                  aria-label="Vue grandes images"
                  type="button"
                  onClick={() => setLayoutMode("cards")}
                  className={`rounded-lg p-1.5 transition cursor-pointer ${
                    layoutMode === "cards"
                      ? "bg-[#114B3C] text-white"
                      : "text-[#535C57] hover:text-[#181C1A]"
                  }`}
                  title="Vue grandes images"
                >
                  <LayoutGrid className="h-3.5 w-3.5" />
                </button>
                <button
                  aria-label="Vue liste compacte"
                  type="button"
                  onClick={() => setLayoutMode("rows")}
                  className={`rounded-lg p-1.5 transition cursor-pointer ${
                    layoutMode === "rows"
                      ? "bg-[#114B3C] text-white"
                      : "text-[#535C57] hover:text-[#181C1A]"
                  }`}
                  title="Vue liste compacte"
                >
                  <List className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* V3.5 (P1-12) : bandeau explicite quand un filtre diététique masque des résultats */}
      {!loading && dietaryFilter !== "all" && rawItems.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-[#114B3C]/25 bg-[#F3FAF7] px-3 py-2 text-xs text-[#114B3C]">
          <span className="font-bold">
            Filtre {DIETARY_FILTERS.find((d) => d.id === dietaryFilter)?.emoji}{" "}
            {DIETARY_FILTERS.find((d) => d.id === dietaryFilter)?.label} actif
          </span>
          <span className="text-[#535C57]">
            — {sortedItems.length} résultat{sortedItems.length > 1 ? "s" : ""} affiché
            {sortedItems.length > 1 ? "s" : ""}
            {compare.visibleWithoutDietary !== null
              ? ` sur ${compare.visibleWithoutDietary} sans ce filtre`
              : ""}
          </span>
          <button
            type="button"
            onClick={() => setDietaryFilter("all")}
            className="rounded-lg bg-white px-2 py-0.5 font-bold text-[#D94E28] border border-[#E5DFD3] hover:bg-[#FCECE7] cursor-pointer"
          >
            Effacer
          </button>
        </div>
      )}

      {/* Audit 16 déc. 2026 (4.C2) : la recherche tapée contient « halal » — le serveur a déjà
          filtré. Même avec le régime remis à « Tous », les résultats restent halal : on le dit. */}
      {!loading && dietaryFilter === "all" && queryForcesHalal(activeQuery) && rawItems.length > 0 && (
        <div
          role="status"
          className="flex flex-wrap items-center gap-2 rounded-xl border border-[#114B3C]/25 bg-[#F3FAF7] px-3 py-2 text-xs text-[#114B3C]"
        >
          <span className="font-bold">🌙 Ta recherche contient « halal »</span>
          <span className="text-[#535C57]">
            — seuls les produits badgés 🌙 Halal sont affichés, même avec le régime « Tous ».
            Retire « halal » de ta recherche pour voir toutes les offres.
          </span>
        </div>
      )}

      {/* Audit déc. 2026 (§3.1) : un résultat partiel n'est jamais présenté comme final. */}
      {!loading && searchIncomplete && (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#F2C3B5] bg-[#FCECE7] px-3 py-2 text-xs"
        >
          <span className="font-bold text-[#9A3412]">
            ⏳ Résultats incomplets : une partie des circulaires n&apos;a pas encore répondu. Les
            chiffres peuvent encore changer.
            {autoRetriesLeft ? " Nouvel essai automatique dans quelques secondes…" : ""}
          </span>
          <button
            type="button"
            onClick={() => setRetryNonce((n) => n + 1)}
            className="rounded-lg bg-[#D94E28] px-3 py-1 font-extrabold text-white hover:bg-[#B93F1F] cursor-pointer"
          >
            Réessayer maintenant
          </button>
        </div>
      )}
      {!loading && searchErrorMsg && searchResult && (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#F2C3B5] bg-[#FCECE7] px-3 py-2 text-xs"
        >
          <span className="font-bold text-[#9A3412]">
            {searchErrorMsg} Résultats précédents affichés.
          </span>
          <button
            type="button"
            onClick={() => {
              setSearchError(null);
              setRetryNonce((n) => n + 1);
            }}
            className="rounded-lg bg-[#D94E28] px-3 py-1 font-extrabold text-white hover:bg-[#B93F1F] cursor-pointer"
          >
            Réessayer
          </button>
        </div>
      )}
      {!loading && searchResult?.truncated && (
        <div className="rounded-xl border border-[#E5DFD3] bg-[#FAF8F4] px-3 py-2 text-xs text-[#535C57]">
          {searchResult.truncated.possible ? (
            <>
              {/* Audit 16 déc. 2026 (reste Zone B, 5.B9) : coupure seulement POSSIBLE — on
                  n'affirme pas un total que Flipp n'a pas prouvé. */}
              ℹ️ Pour « {activeQuery.trim()} », il y a possiblement plus de résultats : Flipp a
              renvoyé {searchResult.truncated.shown} offres et sa liste est peut-être coupée.
              Précise ta recherche (coupe, format ou marque) pour être sûr de tout voir.
            </>
          ) : (
            <>
              ℹ️ Pour « {activeQuery.trim()} », Flipp ne renvoie que les{" "}
              {searchResult.truncated.shown} offres les plus pertinentes sur{" "}
              {searchResult.truncated.total} trouvées. Précise ta recherche (coupe, format ou marque)
              pour voir les autres.
            </>
          )}
        </div>
      )}

      {/* Audit déc. 2026 (§6.2) : l'ancien bandeau « Formats mélangés : classés selon leur équivalent
          $/lb » est retiré — le tri par défaut compare maintenant tout au prix unitaire, avec un
          intertitre par format. */}

      {/* Results Display */}
      {loading ? (
        <div className="qc-card p-12 flex flex-col items-center justify-center gap-3 text-[#535C57] bg-white">
          <Loader2 className="h-6 w-6 animate-spin text-[#114B3C]" />
          <p className="text-sm font-medium">
            Comparaison de « {activeQueryEmoji} {activeQuery} » dans les circulaires du Québec…
          </p>
        </div>
      ) : searchErrorMsg && !searchResult ? (
        <div className="qc-card p-12 text-center space-y-3 bg-white">
          <p className="text-sm font-bold text-[#181C1A]">{searchErrorMsg}</p>
          <p className="text-xs text-[#535C57]">
            Ce n&apos;est pas un « 0 résultat » : la recherche sera refaite dès que tu réessaies.
          </p>
          <button
            type="button"
            onClick={() => {
              setSearchError(null);
              setRetryNonce((n) => n + 1);
            }}
            className="rounded-xl bg-[#114B3C] px-4 py-2 text-xs font-bold text-white hover:bg-[#0C392D] cursor-pointer"
          >
            Réessayer
          </button>
        </div>
      ) : sortedItems.length === 0 ? (
        <div className="qc-card p-12 text-center space-y-3 bg-white">
          <p className="text-sm text-[#535C57]">
            Aucun article trouvé pour « <strong>{activeQuery}</strong> » avec ces filtres cette
            semaine.
          </p>
          {(activeRefinementEntries.length > 0 ||
            dietaryFilter !== "all" ||
            storeFilter !== "Tous" ||
            timingFilter !== "all") && (
            <button
              type="button"
              onClick={() => {
                setRefinements({});
                setDietaryFilter("all");
                setStoreFilter("Tous");
                setTimingFilter("all");
              }}
              className="rounded-xl bg-[#114B3C] px-4 py-2 text-xs font-bold text-white hover:bg-[#0C392D] cursor-pointer"
            >
              Afficher toutes les offres
            </button>
          )}
        </div>
      ) : layoutMode === "cards" ? (
        /* LARGE-IMAGE VISUAL CARD GRID — ZERO OVERLAP LAYOUT! */
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {sortedItems.map((it, idx) => {
            const added = isInList(it.id);
            const watched = isWatched?.(it.name) ?? false;
            // Audit déc. 2026 (§6.2) : « #1 Meilleur » = l'offre de l'en-tête « Meilleur prix », quel que
            // soit le tri (avant : la 1re carte, même triée par rabais ou par note).
            const isBest = cheapest !== null && cheapest.item.id === it.id;
            // V3.5 (P1-10) : jamais d'Imbattable sans prix ni chez le magasin Imbattable lui-même
            const canPriceMatch = isPriceMatchEligible(it, priceMatchStore);
            const unpriced = isUnpricedItem(it);
            const hasActiveLoyalty =
              it.loyaltyInfo && loyaltyCards.includes(it.loyaltyInfo.program);
            const cls = classifyItemAttributes(it);
            const traps = it.trapWarnings ?? detectFlyerTraps(it);
            const timing = resolveOfferTiming({
              validFrom: it.validFrom,
              validTo: it.validTo,
              saleStory: it.saleStory,
              description: it.description,
              name: it.name,
            });
            const anatomy = analyzeProductAnatomy(it);
            const showTiming =
              timing.isExpired ||
              timing.isLimitedDays ||
              timing.status === "ending_soon" ||
              timing.isUpcoming;

            return (
              <Fragment key={`${it.flyerId}-${it.id}`}>
              {unitGroupHeader(idx)}
              <article
                key={`${it.flyerId}-${it.id}`}
                onClick={() => openItemPeek(idx)}
                className={`qc-card qc-card-interactive group flex flex-col overflow-hidden cursor-pointer bg-white ${
                  timing.isExpired
                    ? "opacity-75"
                    : isBest
                      ? "ring-2 ring-[#114B3C]"
                      : ""
                }`}
              >
                <div className="relative flex h-52 sm:h-56 w-full items-center justify-center bg-white border-b border-[#EFEAE0] p-4">
                  {it.cutoutImageUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={it.cutoutImageUrl}
                      alt={it.name}
                      loading="lazy"
                      className="max-h-full max-w-full object-contain transition duration-300 group-hover:scale-105"
                    />
                  ) : (
                    <div className="flex flex-col items-center gap-1.5 text-[#7F8782]">
                      <span className="text-4xl">{getFoodEmoji(it.name, it.aisle)}</span>
                      <span className="text-xs">Image indisponible</span>
                    </div>
                  )}

                  <div className="absolute top-2.5 left-2.5 flex flex-wrap items-center gap-1.5 max-w-[72%]">
                    {isBest && !timing.isExpired && (
                      <span className="rounded-full bg-[#114B3C] px-2.5 py-0.5 text-[11px] font-extrabold text-white shadow-sm">
                        🏆 #1 Meilleur
                      </span>
                    )}
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-white/95 border border-[#E5DFD3] px-2.5 py-0.5 text-xs font-extrabold text-[#181C1A] shadow-xs backdrop-blur-xs">
                      {it.merchantLogo && (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          loading="lazy"
                          decoding="async"
                          src={it.merchantLogo}
                          alt=""
                          className="h-4 w-4 rounded-xs object-contain"
                        />
                      )}
                      <span className="truncate">{it.merchant}</span>
                    </span>
                  </div>

                  <div className="absolute top-2.5 right-2.5 flex flex-col items-end gap-1">
                    {it.discountPercent && it.discountPercent >= 10 && (
                      <span className="rounded-lg bg-[#D94E28] px-2 py-0.5 text-xs font-extrabold text-white shadow-xs">
                        -{it.discountPercent}%
                      </span>
                    )}
                    {(it.dietaryTags ?? []).includes("halal") && (
                      <span className="rounded-lg bg-[#114B3C] px-2 py-0.5 text-[10px] font-extrabold text-white shadow-xs">
                        🌙 Halal
                      </span>
                    )}
                    {(it.dietaryTags ?? []).includes("quebec") && (
                      <span className="rounded-lg bg-[#E6F2EE] border border-[#B6DDD0] px-2 py-0.5 text-[10px] font-bold text-[#114B3C]">
                        🍁 Québec
                      </span>
                    )}
                    {it.shrinkflation?.detected && (
                      <span className="rounded-lg bg-[#FDF4E3] border border-[#ECD5A6] px-2 py-0.5 text-[10px] font-bold text-[#8F5D0B]">
                        ⚠️ Format -{it.shrinkflation.shrinkPercent}%
                      </span>
                    )}
                  </div>
                </div>

                <div className="p-4 flex flex-col flex-1 gap-2.5">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#7F8782]">
                      <span>{getAisleEmoji(it.aisle)}</span>
                      <span>{it.aisle}</span>
                    </span>
                    {anatomy.brand && (
                      <span className="rounded-md bg-[#F4F1EA] border border-[#E5DFD3] px-1.5 py-0.5 text-[10px] font-extrabold text-[#181C1A]">
                        {anatomy.brand}
                      </span>
                    )}
                    {anatomy.formatSummary && (
                      <span className="rounded-md bg-[#FAF8F4] border border-[#E5DFD3] px-1.5 py-0.5 font-mono text-[10px] font-bold text-[#535C57]">
                        {anatomy.formatSummary}
                      </span>
                    )}
                    {cls.shortTag && (
                      <span
                        className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[10px] font-bold ${tagToneClass(
                          cls.shortTag.tone
                        )}`}
                      >
                        <span>{cls.shortTag.emoji}</span>
                        <span>{cls.shortTag.label}</span>
                      </span>
                    )}
                    {showTiming && (
                      <span
                        title={timing.detailLabel}
                        className={`inline-flex items-center rounded-md border px-1.5 py-0.5 text-[10px] font-extrabold ${
                          timing.isExpired
                            ? "bg-[#FCECE7] border-[#F2C3B5] text-[#B83B19]"
                            : timing.isUpcoming
                              ? "bg-[#F3EEFF] border-[#D7C4FF] text-[#6D28D9]"
                              : "bg-[#FDF4E3] border-[#ECD5A6] text-[#9A5B04]"
                        }`}
                      >
                        {timing.shortBadge}
                      </span>
                    )}
                  </div>

                  <h3 className="font-extrabold text-sm sm:text-[15px] text-[#181C1A] line-clamp-2 leading-snug">
                    {it.name}
                  </h3>

                  {/* V3 #5 Quebec Flyer Trap Warnings */}
                  {traps.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1">
                      {traps.slice(0, 3).map((trap) => (
                        <span
                          key={trap.type}
                          title={trap.detail}
                          className={`inline-flex items-center rounded-md border px-1.5 py-0.5 text-[10px] font-bold ${
                            trap.severity === "warning"
                              ? "bg-[#FDF4E3] border-[#ECD5A6] text-[#8F5D0B]"
                              : "bg-[#F3F1EC] border-[#D5CEC0] text-[#535C57]"
                          }`}
                        >
                          {trap.badge}
                        </span>
                      ))}
                    </div>
                  )}

                  <div className="mt-auto flex flex-wrap items-end justify-between gap-2 pt-1">
                    <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                      {it.unitInfo?.perContainerBadge && (
                        <span className="inline-flex items-center rounded-md bg-[#FDF4E3] border border-[#ECD5A6] px-2 py-0.5 font-mono text-[11px] font-extrabold text-[#8F5D0B]">
                          {it.unitInfo.perContainerBadge}
                        </span>
                      )}
                      {(() => {
                        const primaryBadge = formatUnitBadge(it.unitInfo, weightUnit);
                        const secondaryBadge = formatSecondaryUnitBadge(it.unitInfo, weightUnit);
                        return primaryBadge ? (
                          <span className="inline-flex items-center gap-1 rounded-md bg-[#E6F2EE] px-2 py-0.5 font-mono text-[11px] font-bold text-[#114B3C]">
                            <Scale className="h-3 w-3 shrink-0" />
                            <span>{primaryBadge}</span>
                            {secondaryBadge && secondaryBadge !== primaryBadge && (
                              <span className="opacity-75">· {secondaryBadge}</span>
                            )}
                          </span>
                        ) : null;
                      })()}
                      {hasActiveLoyalty && it.loyaltyInfo && (
                        <span className="whitespace-nowrap rounded-md bg-[#F3FAF7] border border-[#B6DDD0] px-2 py-0.5 font-mono text-[10px] font-bold text-[#114B3C]">
                          Net : {formatCAD(it.loyaltyInfo.netPrice)}
                        </span>
                      )}
                      {(() => {
                        const histBadge = formatHistoryVerdictBadge(it.historyVerdict, weightUnit);
                        if (!histBadge) return null;
                        const histDetail = formatHistoryVerdictDetail(it.historyVerdict, weightUnit);
                        return (
                          <span
                            data-testid="compare-history-badge"
                            title={histDetail ?? undefined}
                            className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[10px] font-extrabold ${
                              histBadge.tone === "green"
                                ? "border-[#B6DDD0] bg-[#E6F2EE] text-[#114B3C]"
                                : histBadge.tone === "red"
                                  ? "border-[#F2C3B5] bg-[#FCECE7] text-[#B83B19]"
                                  : "border-[#ECD5A6] bg-[#FDF4E3] text-[#8F5D0B]"
                            }`}
                          >
                            {histBadge.label}
                          </span>
                        );
                      })()}
                    </div>

                    <div className="text-right ml-auto shrink-0 max-w-full">
                      {/* Audit déc. 2026 (captures) : un long prix membre passe à la ligne au lieu d'être coupé. */}
                      <div className="font-mono text-xl sm:text-2xl font-black text-[#D94E28] tabular-nums leading-tight">
                        {it.priceDisplay}
                      </div>
                      {it.originalPrice && it.price && it.originalPrice > it.price && (
                        <div className="mt-1 font-mono text-xs text-[#7F8782] line-through tabular-nums">
                          {formatCAD(it.originalPrice)}
                        </div>
                      )}
                      {priceVariantsLabel(it.priceVariants) && (
                        <div className="mt-1 max-w-[180px] text-[10px] font-semibold text-[#B87A14]">
                          {priceVariantsLabel(it.priceVariants)}
                        </div>
                      )}
                    </div>
                  </div>

                  {/* À 320 px, Ajouter + Imbattable + 3 icônes dépassaient de la carte de 8 px : sous 360 px,
                      « Ajouter » prend toute la ligne et les autres boutons passent dessous. */}
                  <div className="flex flex-wrap items-center gap-1.5 pt-2.5 border-t border-[#EFEAE0]">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onAddToList(it);
                      }}
                      title={unpriced ? "Prix à vérifier en magasin : ajouté comme rappel (hors total)" : undefined}
                      className={`flex-1 max-[359px]:basis-full inline-flex items-center justify-center gap-1.5 rounded-xl py-2 text-xs font-extrabold transition cursor-pointer ${
                        added
                          ? "bg-[#E6F2EE] text-[#114B3C]"
                          : "bg-[#114B3C] text-white hover:bg-[#0C392D]"
                      }`}
                    >
                      {added ? <Check className="h-3.5 w-3.5" /> : <Plus className="h-3.5 w-3.5" />}
                      {addToListLabel(it, added)}
                    </button>

                    {unpriced && (
                      <span
                        className="inline-flex items-center gap-1 rounded-xl border border-[#E5DFD3] bg-[#FAF8F4] px-2.5 py-2 text-[11px] font-bold text-[#7F8782] cursor-not-allowed"
                        title="Prix requis pour une preuve Imbattable"
                        aria-disabled="true"
                      >
                        <ShieldCheck className="h-3.5 w-3.5" />
                        Prix à vérifier
                      </span>
                    )}
                    {canPriceMatch && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onAddToList(it, { isPriceMatch: true });
                        }}
                        className="inline-flex items-center gap-1 rounded-xl border border-[#114B3C]/25 bg-[#F3FAF7] px-3 py-2 text-xs font-bold text-[#114B3C] hover:bg-[#114B3C] hover:text-white transition cursor-pointer"
                        title={`Ajouter comme Imbattable chez ${priceMatchStore}`}
                      >
                        <ShieldCheck className="h-3.5 w-3.5" />
                        Imbattable
                      </button>
                    )}

                    {onOpenInFlyer && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onOpenInFlyer(offerPeekFromFlyerItem(it));
                        }}
                        className="inline-flex items-center justify-center rounded-xl border border-[#E5DFD3] bg-[#FAF8F4] p-2 text-[#114B3C] hover:border-[#114B3C] hover:bg-[#F3FAF7] cursor-pointer"
                        title={`Voir dans le circulaire ${it.merchant}`}
                        aria-label={`Voir ${it.name} dans le circulaire ${it.merchant}`}
                      >
                        <MapPin className="h-4 w-4" />
                      </button>
                    )}

                    {onToggleWatch && (
                      <button
                        aria-label={watched ? `Retirer ${it.name} des favoris` : `Suivre ${it.name} dans mes favoris`}
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onToggleWatch(it, defaultFavoriteTarget(it));
                        }}
                        className={`inline-flex items-center justify-center rounded-xl border p-2 transition cursor-pointer ${
                          watched
                            ? "border-[#B87A14] bg-[#FDF4E3] text-[#B87A14]"
                            : "border-[#E5DFD3] bg-[#FAF8F4] text-[#7F8782] hover:border-[#B87A14] hover:text-[#B87A14]"
                        }`}
                        title={watched ? "Suivi dans Mes Favoris" : "Suivre dans Mes Favoris"}
                      >
                        <Star className={`h-4 w-4 ${watched ? "fill-current" : ""}`} />
                      </button>
                    )}

                    <button
                      aria-label="Voir historique & statistiques"
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onSelectItem(it);
                      }}
                      className="inline-flex items-center justify-center rounded-xl border border-[#E5DFD3] bg-[#FAF8F4] p-2 text-[#535C57] hover:bg-[#EFEAE0] hover:text-[#181C1A] cursor-pointer"
                      title="Voir historique & statistiques"
                    >
                      <BarChart3 className="h-4 w-4 text-[#114B3C]" />
                    </button>
                  </div>
                </div>
              </article>
              </Fragment>
            );
          })}
        </div>
      ) : (
        /* COMPACT LIST VIEW */
        <div className="space-y-2.5">
          {sortedItems.map((it, idx) => {
            const added = isInList(it.id);
            const watched = isWatched?.(it.name) ?? false;
            // Audit déc. 2026 (§6.2) : « #1 Meilleur » = l'offre de l'en-tête « Meilleur prix », quel que
            // soit le tri (avant : la 1re carte, même triée par rabais ou par note).
            const isBest = cheapest !== null && cheapest.item.id === it.id;
            // V3.5 (P1-10) : jamais d'Imbattable sans prix ni chez le magasin Imbattable lui-même
            const canPriceMatch = isPriceMatchEligible(it, priceMatchStore);
            const unpriced = isUnpricedItem(it);
            const cls = classifyItemAttributes(it);
            const traps = it.trapWarnings ?? detectFlyerTraps(it);
            const timing = resolveOfferTiming({
              validFrom: it.validFrom,
              validTo: it.validTo,
              saleStory: it.saleStory,
              description: it.description,
              name: it.name,
            });
            const anatomy = analyzeProductAnatomy(it);
            const showTiming =
              timing.isExpired ||
              timing.isLimitedDays ||
              timing.status === "ending_soon" ||
              timing.isUpcoming;

            return (
              <Fragment key={`${it.flyerId}-${it.id}`}>
              {unitGroupHeader(idx)}
              <div
                key={`${it.flyerId}-${it.id}`}
                onClick={() => openItemPeek(idx)}
                className={`qc-card qc-card-interactive p-3.5 flex flex-col sm:flex-row sm:items-center gap-4 cursor-pointer bg-white ${
                  timing.isExpired
                    ? "opacity-75"
                    : isBest
                      ? "ring-1 ring-[#114B3C]/40"
                      : ""
                }`}
              >
                <div className="flex items-center gap-4 flex-1 min-w-0">
                  <div className="relative h-24 w-24 shrink-0 rounded-xl bg-white border border-[#EFEAE0] p-2 flex items-center justify-center">
                    {it.cutoutImageUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={it.cutoutImageUrl}
                        alt={it.name}
                        loading="lazy"
                        className="max-h-full max-w-full object-contain"
                      />
                    ) : (
                      <Store className="h-6 w-6 text-[#7F8782]" />
                    )}
                    {isBest && !timing.isExpired && (
                      <span className="absolute -top-2 -left-2 rounded-full bg-[#114B3C] px-2 py-0.5 text-[10px] font-extrabold text-white">
                        🏆 #1
                      </span>
                    )}
                  </div>

                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5 mb-1">
                      <span className="inline-flex items-center gap-1.5 text-xs font-extrabold text-[#114B3C]">
                        {it.merchantLogo && (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            loading="lazy"
                            decoding="async"
                            src={it.merchantLogo}
                            alt=""
                            className="h-4 w-4 rounded-xs object-contain"
                          />
                        )}
                        {it.merchant}
                      </span>
                      <span className="text-[11px] text-[#7F8782]">
                        {getAisleEmoji(it.aisle)} {it.aisle}
                      </span>
                      {anatomy.brand && (
                        <span className="rounded bg-[#F4F1EA] border border-[#E5DFD3] px-1.5 py-0.5 text-[10px] font-extrabold text-[#181C1A]">
                          {anatomy.brand}
                        </span>
                      )}
                      {anatomy.formatSummary && (
                        <span className="rounded bg-[#FAF8F4] border border-[#E5DFD3] px-1.5 py-0.5 font-mono text-[10px] font-bold text-[#535C57]">
                          {anatomy.formatSummary}
                        </span>
                      )}
                      {showTiming && (
                        <span
                          title={timing.detailLabel}
                          className={`rounded border px-1.5 py-0.5 text-[10px] font-extrabold ${
                            timing.isExpired
                              ? "bg-[#FCECE7] border-[#F2C3B5] text-[#B83B19]"
                              : timing.isUpcoming
                                ? "bg-[#F3EEFF] border-[#D7C4FF] text-[#6D28D9]"
                                : "bg-[#FDF4E3] border-[#ECD5A6] text-[#9A5B04]"
                          }`}
                        >
                          {timing.shortBadge}
                        </span>
                      )}
                      {cls.shortTag && (
                        <span
                          className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] font-bold ${tagToneClass(
                            cls.shortTag.tone
                          )}`}
                        >
                          {cls.shortTag.emoji} {cls.shortTag.label}
                        </span>
                      )}
                      {(it.dietaryTags ?? []).includes("halal") && (
                        <span className="rounded bg-[#114B3C] px-1.5 py-0.5 text-[10px] font-extrabold text-white">
                          🌙 Halal
                        </span>
                      )}
                      {traps.slice(0, 2).map((trap) => (
                        <span
                          key={trap.type}
                          title={trap.detail}
                          className="rounded border border-[#ECD5A6] bg-[#FDF4E3] px-1.5 py-0.5 text-[10px] font-bold text-[#8F5D0B]"
                        >
                          {trap.badge}
                        </span>
                      ))}
                    </div>

                    <h3 className="font-bold text-sm sm:text-base text-[#181C1A] leading-snug">
                      {it.name}
                    </h3>

                    <div className="mt-1 flex flex-wrap items-center gap-1.5">
                      {it.unitInfo?.perContainerBadge && (
                        <span className="inline-flex items-center rounded-md bg-[#FDF4E3] border border-[#ECD5A6] px-2 py-0.5 font-mono text-[11px] font-extrabold text-[#8F5D0B]">
                          {it.unitInfo.perContainerBadge}
                        </span>
                      )}
                      {(() => {
                        const primaryBadge = formatUnitBadge(it.unitInfo, weightUnit);
                        const secondaryBadge = formatSecondaryUnitBadge(it.unitInfo, weightUnit);
                        return primaryBadge ? (
                          <span className="inline-flex items-center gap-1 rounded-md bg-[#E6F2EE] px-2 py-0.5 font-mono text-[11px] font-bold text-[#114B3C]">
                            <Scale className="h-3 w-3" />
                            {primaryBadge}
                            {secondaryBadge && secondaryBadge !== primaryBadge ? ` · ${secondaryBadge}` : ""}
                          </span>
                        ) : null;
                      })()}
                      {(() => {
                        const histBadge = formatHistoryVerdictBadge(it.historyVerdict, weightUnit);
                        if (!histBadge) return null;
                        const histDetail = formatHistoryVerdictDetail(it.historyVerdict, weightUnit);
                        return (
                          <span
                            data-testid="compare-history-badge"
                            title={histDetail ?? undefined}
                            className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[10px] font-extrabold ${
                              histBadge.tone === "green"
                                ? "border-[#B6DDD0] bg-[#E6F2EE] text-[#114B3C]"
                                : histBadge.tone === "red"
                                  ? "border-[#F2C3B5] bg-[#FCECE7] text-[#B83B19]"
                                  : "border-[#ECD5A6] bg-[#FDF4E3] text-[#8F5D0B]"
                            }`}
                          >
                            {histBadge.label}
                          </span>
                        );
                      })()}
                    </div>
                  </div>
                </div>

                <div className="flex sm:flex-col items-center sm:items-end justify-between gap-2 shrink-0">
                  <div className="max-w-[13rem] text-right font-mono text-2xl font-black leading-tight text-[#D94E28] tabular-nums">
                    {it.priceDisplay}
                  </div>
                  {priceVariantsLabel(it.priceVariants) && (
                    <div className="max-w-[180px] text-[10px] font-semibold text-[#B87A14] sm:text-right">
                      {priceVariantsLabel(it.priceVariants)}
                    </div>
                  )}
                  <div className="flex items-center gap-1.5">
                    {onOpenInFlyer && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onOpenInFlyer(offerPeekFromFlyerItem(it));
                        }}
                        className="rounded-lg border border-[#E5DFD3] bg-[#FAF8F4] p-1.5 text-[#114B3C] hover:border-[#114B3C] cursor-pointer"
                        title={`Voir dans le circulaire ${it.merchant}`}
                        aria-label={`Voir ${it.name} dans le circulaire ${it.merchant}`}
                      >
                        <MapPin className="h-3.5 w-3.5" />
                      </button>
                    )}
                    {onToggleWatch && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onToggleWatch(it, defaultFavoriteTarget(it));
                        }}
                        aria-label={watched ? `Retirer ${it.name} des favoris` : `Suivre ${it.name} dans mes favoris`}
                        className={`rounded-lg border p-1.5 transition cursor-pointer ${
                          watched
                            ? "border-[#B87A14] bg-[#FDF4E3] text-[#B87A14]"
                            : "border-[#E5DFD3] bg-[#FAF8F4] text-[#7F8782] hover:border-[#B87A14] hover:text-[#B87A14]"
                        }`}
                        title={watched ? "Suivi dans Mes Favoris" : "Suivre dans Mes Favoris"}
                      >
                        <Star className={`h-3.5 w-3.5 ${watched ? "fill-current" : ""}`} />
                      </button>
                    )}
                    {canPriceMatch && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onAddToList(it, { isPriceMatch: true });
                        }}
                        className="rounded-lg border border-[#114B3C]/25 bg-[#E6F2EE] px-2.5 py-1.5 text-xs font-bold text-[#114B3C] cursor-pointer"
                      >
                        Imbattable
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onAddToList(it);
                      }}
                      title={unpriced ? "Prix à vérifier en magasin : ajouté comme rappel (hors total)" : undefined}
                      className={`rounded-lg px-3 py-1.5 text-xs font-bold cursor-pointer ${
                        added ? "bg-[#E6F2EE] text-[#114B3C]" : "bg-[#114B3C] text-white"
                      }`}
                    >
                      {addToListLabel(it, added, true)}
                    </button>
                  </div>
                </div>
              </div>
              </Fragment>
            );
          })}
        </div>
      )}
    </div>
  );
}
