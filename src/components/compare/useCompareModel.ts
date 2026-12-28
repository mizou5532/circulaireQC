"use client";

/**
 * Données, filtres et calculs de l'onglet Comparer, communs à la vue classique (`CompareView`) et à
 * la vue Vitrine (`VitrineCompare`). Aucun affichage ici.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { getClientCache, getStaleClientCache, setClientCache } from "@/lib/client-cache";
import { readStrictRelevance, writeStrictRelevance } from "@/lib/compare-prefs";
import {
  bestPriceSection,
  cheapestOfferSummary,
  primaryUnitRank,
  sortCompareItems,
  unitSortGroupLabel,
  unitSortKey,
  type CompareSortKey,
} from "@/lib/compare-sort";
import { filterCompareItems } from "@/lib/compare-view";
import { buildSelectableBanners } from "@/lib/dedupe";
import type { SearchTruncation } from "@/lib/flipp";
import { offerPeekFromFlyerItem, type OfferPeek } from "@/lib/offer-navigation";
import { merchantCanonicalKey } from "@/lib/product-matcher";
import { buildRefinementSteps, type RefinementSelections, type RefinementStep } from "@/lib/search-taxonomy";
import type {
  CustomStoreFilter,
  DietaryTag,
  FavoriteMerchant,
  FlyerItem,
  FlyerSummary,
  OfferTimingFilter,
  WeightDisplayUnit,
} from "@/lib/types";
import { useResettableState } from "@/lib/use-resettable-state";

export interface CompareModelOptions {
  postalCode: string;
  initialQuery?: string;
  onQueryChange?: (query: string) => void;
  defaultTimingFilter?: OfferTimingFilter;
  defaultSort?: CompareSortKey;
  weightUnit?: WeightDisplayUnit;
  flyers?: FlyerSummary[];
  favoriteMerchants?: FavoriteMerchant[];
  customStoreFilters?: CustomStoreFilter[];
  onSaveCustomStoreFilter?: (filter: CustomStoreFilter) => void;
  onSelectItem: (item: FlyerItem) => void;
  /** V4.3 : Aperçu d'offre (carrousel de tous les résultats, grande photo, format) */
  onPeekOffers?: (offers: OfferPeek[], index: number, title: string) => void;
  /** Change à chaque appui sur « Recherche » (menu Vitrine) : le curseur va dans le champ. */
  focusSearchNonce?: number;
}

export const QUICK_CHIPS: Array<{ query: string; emoji: string }> = [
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

export const DIETARY_FILTERS: Array<{ id: DietaryTag | "all"; label: string; emoji: string }> = [
  { id: "all", label: "Tous", emoji: "✨" },
  { id: "halal", label: "Halal", emoji: "🌙" },
  { id: "quebec", label: "Aliments du QC", emoji: "🍁" },
  { id: "bio", label: "Bio", emoji: "🌿" },
  { id: "sans_gluten", label: "Sans gluten", emoji: "🌾" },
];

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

export function useCompareModel({
  postalCode,
  initialQuery = "",
  onQueryChange,
  defaultTimingFilter = "active",
  defaultSort = "price",
  weightUnit = "100g",
  flyers = [],
  favoriteMerchants = [],
  customStoreFilters = [],
  onSaveCustomStoreFilter,
  onSelectItem,
  onPeekOffers,
  focusSearchNonce = 0,
}: CompareModelOptions) {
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
  const sectionLabelAt = (i: number): string | null => {
    if (sortBy === "price") {
      if (!showBestPriceSections) return null;
      const sec = bestPriceSections[i];
      if (!sec || (i > 0 && bestPriceSections[i - 1]?.order === sec.order)) return null;
      return sec.label;
    }
    if (sortBy !== "unit") return null;
    const rank = unitSortKey(sortedItems[i]?.unitInfo).rank;
    const prevRank = i > 0 ? unitSortKey(sortedItems[i - 1]?.unitInfo).rank : -1;
    return rank === prevRank ? null : unitSortGroupLabel(rank, weightUnit);
  };

  // V3.6 (QA 2) : jamais un prix /lb présenté comme un prix total.
  // Audit déc. 2026 (§6.2) : = la 1re carte du tri par défaut, quel que soit le tri choisi.
  const cheapest = useMemo(
    () => cheapestOfferSummary(refinedItems, weightUnit),
    [refinedItems, weightUnit]
  );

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

  const handleSavePreset = (e: FormEvent) => {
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

  const retrySearch = () => {
    setSearchError(null);
    setRetryNonce((n) => n + 1);
  };

  const toggleStrictRelevance = () => {
    const next = !strictRelevance;
    setStrictRelevance(next);
    writeStrictRelevance(next);
  };

  const removeRefinement = (key: RefinementStep["key"]) =>
    setRefinements((prev) => {
      const next = { ...prev };
      delete next[key];
      return next;
    });

  /** Vrai quand un choix à l'écran peut cacher des offres (sert au bouton « Afficher toutes les offres »). */
  const hasNarrowingFilters =
    activeRefinementEntries.length > 0 ||
    dietaryFilter !== "all" ||
    storeFilter !== "Tous" ||
    timingFilter !== "all";

  const clearFilters = () => {
    setRefinements({});
    setDietaryFilter("all");
    setStoreFilter("Tous");
    setTimingFilter("all");
  };

  return {
    searchInputRef,
    input,
    setInput,
    activeQuery,
    handleRunQuery,
    emptySearchNotice,
    setEmptySearchNotice,
    searchResult,
    rawItems,
    searchErrorMsg,
    loading,
    searchIncomplete,
    autoRetriesLeft,
    retrySearch,
    sortBy,
    setSortBy,
    storeFilter,
    setStoreFilter,
    stores,
    activePreset,
    dietaryFilter,
    setDietaryFilter,
    visibleWithoutDietary: compare.visibleWithoutDietary,
    timingFilter,
    setTimingFilter,
    timingCounts,
    showExpired,
    setShowExpired,
    strictRelevance,
    toggleStrictRelevance,
    excludedByRelevance,
    refinementSteps,
    setRefinements,
    removeRefinement,
    activeRefinementEntries,
    hasNarrowingFilters,
    clearFilters,
    sortedItems,
    sectionLabelAt,
    cheapest,
    openItemPeek,
    builderOpen,
    setBuilderOpen,
    editingPresetId,
    presetName,
    setPresetName,
    presetEmoji,
    setPresetEmoji,
    presetMerchants,
    setPresetMerchants,
    allSelectableBanners,
    openNewPresetBuilder,
    openEditPresetBuilder,
    handleSavePreset,
    toggleMerchantInPreset,
  };
}
