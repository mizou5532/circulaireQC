"use client";

/**
 * Données, filtres et calculs de l'onglet Aubaines, communs à la vue classique (`PromosView`) et à
 * la vue Vitrine (`VitrineDeals`). Aucun affichage ici.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { selectAlertMatches } from "@/lib/alert-matching";
import type { DefaultPromosSortId } from "@/lib/appearance";
import { getClientCache, getStaleClientCache } from "@/lib/client-cache";
import { readPromosSort, writePromosSort } from "@/lib/compare-prefs";
import { resolveFavoriteComparisonPlan } from "@/lib/favorite-filters";
import { classifyFlyerSchedule } from "@/lib/offer-timing";
import { searchTextMatches } from "@/lib/pricing";
import { merchantCanonicalKey } from "@/lib/product-matcher";
import { useProgressiveList } from "@/lib/progressive-list";
import type { BannerPromoRank, PromoDealItem, WeeklyPromosResponse } from "@/lib/promos-engine";
import { fetchPromosReport, promosCacheKey, storePromosReport } from "@/lib/promos-prefetch";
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
import { resolveHighResBannerLogo } from "@/lib/search-taxonomy";
import type { FavoriteMerchant, FavoriteProduct, FlyerSummary, OfferTimingFilter } from "@/lib/types";
import { useResettableState } from "@/lib/use-resettable-state";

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

export const ASPECT_TABS: Array<{ id: AspectTab; label: string; emoji: string }> = [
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

export interface PromosModelOptions {
  postalCode: string;
  defaultHalal: boolean;
  defaultTimingFilter: OfferTimingFilter;
  defaultSort: DefaultPromosSortId;
  initialAspect: PromosAspectTab;
  aspectResetKey: number;
  favoriteMerchants: FavoriteMerchant[];
  favoriteProducts: FavoriteProduct[];
  flyers: FlyerSummary[];
}

export function usePromosModel({
  postalCode,
  defaultHalal,
  defaultTimingFilter,
  defaultSort,
  initialAspect,
  aspectResetKey,
  favoriteMerchants,
  favoriteProducts,
  flyers,
}: PromosModelOptions) {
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

  const refresh = () => setRefreshNonce((n) => n + 1);
  const retry = () => setRetryNonce((n) => n + 1);
  const resetFilters = () => {
    setSelectedBanner(null);
    setSearchQuery("");
    setHalalOnly(false);
    setFavoritesOnly(false);
    setNoTrapsOnly(false);
    setTimingFilter("all");
    setAspect("surprises");
  };

  return {
    aspect,
    setAspect,
    halalOnly,
    setHalalOnly,
    favoritesOnly,
    setFavoritesOnly,
    noTrapsOnly,
    setNoTrapsOnly,
    timingFilter,
    setTimingFilter,
    sortBy,
    setSortBy,
    searchQuery,
    setSearchQuery,
    selectedBanner,
    setSelectedBanner,
    showHowItWorks,
    setShowHowItWorks,
    data,
    view,
    loading,
    errorMsg,
    refresh,
    retry,
    isIncomplete,
    autoRetriesLeft,
    catalogPool,
    weekCatalogCount,
    headline,
    timingCounts,
    aspectScopeLabel,
    bannerPillsWithCounts,
    bannerPillsTotal,
    duelBoard,
    unfilteredAllCount,
    favoriteHits,
    liveBannerSpotlights,
    surprises,
    activeItems,
    showPodium,
    showAllGreat,
    setShowAllGreat,
    gridItems,
    gridCards,
    hiddenGridCount,
    showMoreGridItems,
    gridSentinelRef,
    selectedBannerFlyer,
    emptyHint,
    resetFilters,
    visibleGridItems,
  };
}
