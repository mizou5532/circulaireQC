"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { getClientCache, setClientCache } from "@/lib/client-cache";
import { comparablePriceForSort, unitSortKey } from "@/lib/compare-sort";
import { collapsePriceVariants, dedupeFlyerItems } from "@/lib/dedupe";
import {
  computeFlyerFitBox,
  loadDeviceFlyerNavPrefs,
  saveDeviceFlyerNavPrefs,
  type FlyerDeviceNavPrefs,
  type FlyerInputMode,
  type WheelDetectedDevice,
} from "@/lib/flyer-gestures";
import { classifyFlyerSchedule, resolveOfferTiming } from "@/lib/offer-timing";
import { normalizeSearchText, searchTextMatches } from "@/lib/pricing";
import { offerScore10 } from "@/lib/offer-score";
import { classifyFlyerPageSection } from "@/lib/product-anatomy";
import { emptyFlyerPages, groupItemsByPage } from "@/lib/flyer-pages";
import { getBannerTheme } from "@/lib/search-taxonomy";
import type {
  ComparableOffer,
  FlyerDetailResponse,
  FlyerItem,
  FlyerSummary,
  GroceryAisle,
  WeightDisplayUnit,
} from "@/lib/types";
import { isOfferQuickLookOpen } from "../product/useQuickLook";
import {
  offerPeekFromFlyerItem,
  resolveFlyerPageIndex,
  type OfferPeek,
} from "@/lib/offer-navigation";
import { type FlyerPageCanvasHandle, type VisualFilterMode } from "../FlyerPageCanvas";

export interface FlyerViewerProps {
  flyer: FlyerSummary;
  postalCode: string;
  priceMatchStore?: string;
  weightUnit?: WeightDisplayUnit;
  isFavoriteMerchant: boolean;
  isInList: (flyerItemId: number) => boolean;
  isWatched?: (name: string) => boolean;
  defaultViewMode?: "visual" | "grid";
  defaultQuickCircle?: boolean;
  defaultShowHotspots?: boolean;
  defaultFullscreenBackdrop?: "matched" | "black" | "white";
  /** V4.1 : préférences d'ouverture du studio circulaire */
  autoOpenInspector?: boolean;
  defaultRailCollapsed?: boolean;
  defaultRightDockOpen?: boolean;
  showExpiredOnFlyer?: boolean;
  /** V4 (Combo D) : panneau Ma Liste intégré dans le dock droit (2 onglets Ma Liste / Inspecteur) */
  shoppingListNode?: ReactNode;
  shoppingListCount?: number;
  deviceNavPrefs?: FlyerDeviceNavPrefs;
  onChangeDeviceNavPrefs?: (prefs: FlyerDeviceNavPrefs) => void;
  onToggleFavoriteMerchant: (flyer: FlyerSummary) => void;
  onClose: () => void;
  onSelectItem: (item: FlyerItem) => void;
  onAddToList: (item: FlyerItem, options?: { isPriceMatch?: boolean }) => void;
  onAddComparableToList?: (offer: ComparableOffer, options?: { isPriceMatch?: boolean }) => void;
  onToggleWatch?: (item: FlyerItem, targetPrice: number | null) => void;
  onRemoveFromListByFlyerItemId: (flyerItemId: number) => void;
  onOpenSplitView?: (flyer: FlyerSummary) => void;
  onOpenShoppingList?: () => void;
  /** V4.3 : saut précis vers un article (bonne page, centrage zoomé, surbrillance pulsante). */
  initialFocus?: FlyerFocusRequest | null;
  /** V4.3 : barre « ↩ Retour » vers l'écran d'origine (Favoris, fiche, autre circulaire…). */
  returnLabel?: string | null;
  onReturn?: () => void;
  onDismissReturn?: () => void;
  /** V4.3 : ouvre l'Aperçu d'offre (carrousel des concurrents) depuis l'Inspecteur. */
  onPeekOffers?: (
    offers: OfferPeek[],
    index: number,
    reference: OfferPeek | null,
    origin: { pageIdx: number; inspectItemId: number | null }
  ) => void;
  /** V4.3 : position courante (page + article inspecté) pour pouvoir y revenir exactement. */
  onViewStateChange?: (state: { flyerId: number; pageIdx: number; inspectItemId: number | null }) => void;
}

export interface FlyerFocusRequest {
  itemId: number | null;
  pageIdx: number | null;
  /** Ouvre l'Inspecteur sur l'article ciblé */
  inspect: boolean;
  /** Surbrillance pulsante + centrage zoomé sur l'article */
  spotlight: boolean;
}

export type FullscreenBackdrop = "matched" | "black" | "white";

const INPUT_MODE_CYCLE: FlyerInputMode[] = ["auto", "mouse", "trackpad", "touch"];

export function useFlyerReader({
  flyer,
  postalCode,
  defaultViewMode = "visual",
  defaultQuickCircle = false,
  defaultShowHotspots = true,
  defaultFullscreenBackdrop = "matched",
  autoOpenInspector = true,
  defaultRailCollapsed = false,
  defaultRightDockOpen = true,
  shoppingListNode,
  deviceNavPrefs: externalDeviceNavPrefs,
  onChangeDeviceNavPrefs,
  onSelectItem,
  initialFocus = null,
  onPeekOffers,
  onViewStateChange,
}: FlyerViewerProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasWrapRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<FlyerPageCanvasHandle | null>(null);
  const inFlyerSearchInputRef = useRef<HTMLInputElement | null>(null);

  const [backdrop, setBackdrop] = useState<FullscreenBackdrop>(defaultFullscreenBackdrop);
  const [pagePopoverOpen, setPagePopoverOpen] = useState(false);

  // V4.3 : résolution du saut précis (article → page) quand le circulaire est déjà en cache
  const [resolvedFocus] = useState<{ item: FlyerItem | null; pageIdx: number | null } | null>(() => {
    if (!initialFocus) return null;
    const cached =
      getClientCache<FlyerDetailResponse>(`flyer_detail:${flyer.id}:${postalCode}`) ?? null;
    const it =
      initialFocus.itemId && cached
        ? (cached.items.find((i) => i.id === initialFocus.itemId) ?? null)
        : null;
    return {
      item: it,
      // Une page explicite (retour exact) prime sur la page de l'article (saut vers l'article)
      pageIdx:
        initialFocus.pageIdx ?? (it && cached ? resolveFlyerPageIndex(cached.pages, it) : null),
    };
  });
  const focusInspectItem = initialFocus?.inspect ? (resolvedFocus?.item ?? null) : null;

  // V4 Combo B + D UI states
  const [railCollapsed, setRailCollapsed] = useState(defaultRailCollapsed);
  const [rightDockOpen, setRightDockOpen] = useState(
    focusInspectItem ? true : defaultRightDockOpen
  );
  const [rightDockTab, setRightDockTab] = useState<"list" | "inspector">(
    focusInspectItem ? "inspector" : "list"
  );
  const [inspectedItem, setInspectedItem] = useState<FlyerItem | null>(focusInspectItem);
  const [spotlightItemId, setSpotlightItemId] = useState<number | null>(
    initialFocus?.spotlight ? (initialFocus.itemId ?? null) : null
  );
  const [pendingCenterItemId, setPendingCenterItemId] = useState<number | null>(
    initialFocus?.spotlight ? (initialFocus.itemId ?? null) : null
  );
  const [mobileSheetTab, setMobileSheetTab] = useState<"list" | "inspector" | null>(null);
  const [mobileSearchOpen, setMobileSearchOpen] = useState(false);
  const [showExpiredGrid, setShowExpiredGrid] = useState(false);

  // Per-device zoom/input preferences (localStorage, never overwritten by cloud sync!)
  const [localNavPrefs, setLocalNavPrefs] = useState<FlyerDeviceNavPrefs>(() =>
    externalDeviceNavPrefs ?? loadDeviceFlyerNavPrefs()
  );
  const activeNavPrefs = externalDeviceNavPrefs ?? localNavPrefs;
  const defaultStartZoom = activeNavPrefs.defaultZoom ?? 0.6;
  const [detectedDevice, setDetectedDevice] = useState<WheelDetectedDevice | "touch" | null>(null);

  const updateNavPrefs = useCallback(
    (next: FlyerDeviceNavPrefs) => {
      setLocalNavPrefs(next);
      saveDeviceFlyerNavPrefs(next);
      onChangeDeviceNavPrefs?.(next);
    },
    [onChangeDeviceNavPrefs]
  );

  const cycleInputMode = useCallback(() => {
    const idx = INPUT_MODE_CYCLE.indexOf(activeNavPrefs.inputMode);
    const nextMode = INPUT_MODE_CYCLE[(idx + 1) % INPUT_MODE_CYCLE.length];
    updateNavPrefs({ ...activeNavPrefs, inputMode: nextMode });
  }, [activeNavPrefs, updateNavPrefs]);

  const setInputMode = useCallback(
    (inputMode: FlyerInputMode) => updateNavPrefs({ ...activeNavPrefs, inputMode }),
    [activeNavPrefs, updateNavPrefs]
  );

  const fetchKey = `flyer_detail:${flyer.id}:${postalCode}`;
  const [cacheTick, setCacheTick] = useState(0);
  const [errorState, setErrorState] = useState<{ key: string; msg: string | null }>({
    key: "",
    msg: null,
  });

  const [attempt, setAttempt] = useState(0);
  /** Nouvel essai après une panne de réseau. */
  const retry = useCallback(() => {
    setErrorState({ key: "", msg: null });
    setAttempt((n) => n + 1);
  }, []);

  void cacheTick;
  const cachedDetail = getClientCache<FlyerDetailResponse>(fetchKey) ?? null;
  const detail = cachedDetail;
  const error = errorState.key === fetchKey ? errorState.msg : null;
  const loading = !detail && !error;

  const [viewMode, setViewMode] = useState<"visual" | "grid">(() => {
    if (defaultViewMode === "grid" && !initialFocus?.spotlight) return "grid";
    return cachedDetail &&
      (!cachedDetail.flyer.path ||
        !cachedDetail.pages.length ||
        !cachedDetail.flyer.resolutions.length)
      ? "grid"
      : "visual";
  });
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [currentPageIdx, setCurrentPageIdx] = useState(() => resolvedFocus?.pageIdx ?? 0);
  const [zoom, setZoom] = useState(() => defaultStartZoom);
  const [panOffset, setPanOffset] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [showHotspots, setShowHotspots] = useState(defaultShowHotspots);

  // V3 #1: Quick Circle Mode
  const [quickCircleMode, setQuickCircleMode] = useState(defaultQuickCircle);
  // V3 #2: Visual Deal 8/10+ & Halal Filter
  const [visualFilter, setVisualFilter] = useState<VisualFilterMode>("all");
  // V3 #3: Instant In-Flyer Visual Search with Page Jump
  const [inFlyerSearch, setInFlyerSearch] = useState("");
  const [activeMatchIdx, setActiveMatchIdx] = useState(0);

  // Grid filters
  const [searchTerm, setSearchTerm] = useState("");
  const [aisleFilter, setAisleFilter] = useState<GroceryAisle | "Tous">("Tous");
  const [sortBy, setSortBy] = useState<"page" | "score" | "price_asc" | "discount" | "unit">("page");

  const bannerTheme = useMemo(() => getBannerTheme(flyer.merchant), [flyer.merchant]);
  const scheduleInfo = useMemo(() => classifyFlyerSchedule(flyer), [flyer]);

  const handleCameraChange = useCallback((nextZoom: number, nextPan: { x: number; y: number }) => {
    setZoom(nextZoom);
    setPanOffset(nextPan);
  }, []);

  const resetCamera = useCallback(() => {
    canvasRef.current?.resetCamera();
    setZoom(defaultStartZoom);
  }, [defaultStartZoom]);

  useEffect(() => {
    if (getClientCache<FlyerDetailResponse>(fetchKey)) return;
    let cancelled = false;

    fetch(`/api/flyers/${flyer.id}?postalCode=${encodeURIComponent(postalCode)}`)
      .then((r) => {
        if (!r.ok) throw new Error("Erreur réseau");
        return r.json();
      })
      .then((data: FlyerDetailResponse) => {
        if (!cancelled) {
          // Audit 16 déc. 2026 (4.B2) : un détail incomplet n'est gardé que 60 s côté client,
          // comme le serveur — jamais 15 min comme un résultat complet.
          setClientCache(fetchKey, data, data.complete === false ? 60 * 1000 : undefined);
          setCacheTick((t) => t + 1);
          if (!data.flyer.path || !data.pages.length || !data.flyer.resolutions.length) {
            setViewMode("grid");
          }
          // V4.3 : saut précis quand le circulaire n'était pas encore en cache
          if (initialFocus) {
            const target = initialFocus.itemId
              ? (data.items.find((i) => i.id === initialFocus.itemId) ?? null)
              : null;
            if (target) {
              setCurrentPageIdx(
                initialFocus.pageIdx !== null
                  ? Math.max(0, Math.min(data.pages.length - 1, initialFocus.pageIdx))
                  : resolveFlyerPageIndex(data.pages, target)
              );
              if (initialFocus.inspect) {
                setInspectedItem(target);
                setRightDockTab("inspector");
                setRightDockOpen(true);
              }
            } else if (initialFocus.pageIdx !== null) {
              setCurrentPageIdx(
                Math.max(0, Math.min(data.pages.length - 1, initialFocus.pageIdx))
              );
            }
          }
        }
      })
      .catch(() => {
        if (!cancelled) {
          setErrorState({
            key: fetchKey,
            msg: "Impossible de charger ce circulaire pour le moment.",
          });
        }
      });

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [flyer.id, postalCode, fetchKey, attempt]);

  // V4.3 : la surbrillance pulsante du saut s'efface d'elle-même après quelques secondes
  useEffect(() => {
    if (spotlightItemId === null) return;
    const timer = window.setTimeout(() => setSpotlightItemId(null), 9000);
    return () => window.clearTimeout(timer);
  }, [spotlightItemId]);

  // V4.3 : position courante transmise à l'application (pour « ↩ Retour » exact)
  useEffect(() => {
    onViewStateChange?.({
      flyerId: flyer.id,
      pageIdx: currentPageIdx,
      inspectItemId: inspectedItem?.id ?? null,
    });
  }, [onViewStateChange, flyer.id, currentPageIdx, inspectedItem]);

  // Measure actual canvas container via ResizeObserver (adapts immediately when rail or dock opens/closes!)
  const [fitBox, setFitBox] = useState<{ w: number; h: number } | null>(null);
  useEffect(() => {
    const el = canvasWrapRef.current ?? containerRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const measure = () => {
      const fs = Boolean(document.fullscreenElement);
      const rect = el.getBoundingClientRect();
      setFitBox(
        computeFlyerFitBox({
          containerW: rect.width,
          viewportW: window.innerWidth,
          viewportH: fs ? window.innerHeight : Math.max(rect.height, window.innerHeight - 120),
          isFullscreen: fs,
        })
      );
    };
    const ro = new ResizeObserver(() => measure());
    ro.observe(el);
    window.addEventListener("resize", measure);
    measure();
    return () => {
      ro.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, [railCollapsed, rightDockOpen, isFullscreen, viewMode]);

  const toggleFullscreen = useCallback(async () => {
    const el = containerRef.current;
    if (!el) return;
    try {
      if (!document.fullscreenElement) {
        if (el.requestFullscreen) {
          await el.requestFullscreen();
          setIsFullscreen(true);
        } else {
          setIsFullscreen((v) => !v);
        }
      } else {
        await document.exitFullscreen();
        setIsFullscreen(false);
      }
    } catch {
      setIsFullscreen((v) => !v);
    }
  }, []);

  useEffect(() => {
    const onFsChange = () => {
      const fs = Boolean(document.fullscreenElement);
      setIsFullscreen(fs);
      setPagePopoverOpen(false);
      setZoom(defaultStartZoom);
      setPanOffset({ x: 0, y: 0 });
      canvasRef.current?.resetCamera();
    };
    document.addEventListener("fullscreenchange", onFsChange);
    return () => document.removeEventListener("fullscreenchange", onFsChange);
  }, [defaultStartZoom]);

  const pages = useMemo(() => detail?.pages ?? [], [detail]);
  const activePage = pages[currentPageIdx] ?? null;

  const hasVisualSupport = Boolean(
    detail && activePage && detail.flyer.path && detail.flyer.resolutions.length
  );

  // Articles uniques du circulaire (doublons FR/EN et variantes de prix regroupés) : la MÊME liste
  // sert au total annoncé et aux pages (audit déc. 2026, §3.2 / §8.4 : somme des pages = total).
  const uniqueItems = useMemo(
    () => (detail ? collapsePriceVariants(dedupeFlyerItems(detail.items)) : []),
    [detail]
  );

  // Auto-labeled sections for Left Studio Rail (P.1 · Vedettes, P.2 · Viandes, etc.)
  const { pageSections, emptyPages } = useMemo(() => {
    if (!detail || !pages.length) return { pageSections: [], emptyPages: [] as number[] };
    // Chaque article est compté dans UNE seule page (celle calculée à l'extraction).
    const byPage = groupItemsByPage(pages, uniqueItems);
    const sections = pages.map((p) => {
      const pageItems = byPage.get(p.page) ?? [];
      const base = classifyFlyerPageSection(p.page, pageItems);
      // §8.1 : une page sans offre repérée le dit, au lieu d'avoir l'air complète.
      return pageItems.length
        ? { page: p, ...base }
        : { page: p, ...base, label: "Sans offre repérée", emoji: "🖼️" };
    });
    return { pageSections: sections, emptyPages: emptyFlyerPages(byPage) };
  }, [detail, pages, uniqueItems]);

  // Instant 0 ms deal scores for all items in the flyer
  const itemScores = useMemo(() => {
    const map = new Map<number, number>();
    if (!detail) return map;
    for (const it of detail.items) {
      map.set(it.id, offerScore10(it));
    }
    return map;
  }, [detail]);

  const deal8Count = useMemo(() => {
    if (!detail) return 0;
    let count = 0;
    for (const it of detail.items) {
      if ((itemScores.get(it.id) ?? 0) >= 8.0) count += 1;
    }
    return count;
  }, [detail, itemScores]);

  const halalCount = useMemo(() => {
    if (!detail) return 0;
    return detail.items.filter((it) => (it.dietaryTags ?? []).includes("halal")).length;
  }, [detail]);

  // Instant accent-insensitive in-flyer search results
  const inFlyerMatches = useMemo(() => {
    if (!detail) return [];
    const q = normalizeSearchText(inFlyerSearch);
    if (q.length < 2) return [];
    return detail.items
      .filter((it) =>
        searchTextMatches(
          `${it.name} ${it.brand ?? ""} ${it.description ?? ""} ${it.saleStory ?? ""} ${it.aisle}`,
          q
        )
      )
      .sort((a, b) => (a.pageNumber ?? 1) - (b.pageNumber ?? 1));
  }, [detail, inFlyerSearch]);

  const safeMatchIdx =
    inFlyerMatches.length > 0 ? Math.min(activeMatchIdx, inFlyerMatches.length - 1) : 0;
  const focusedMatchItem = inFlyerMatches[safeMatchIdx] ?? null;

  const matchedItemIds = useMemo(
    () => new Set(inFlyerMatches.map((m) => m.id)),
    [inFlyerMatches]
  );

  const matchedPages = useMemo(() => {
    const pageSet = new Set<number>();
    for (const m of inFlyerMatches) {
      pageSet.add(m.pageNumber ?? 1);
    }
    return Array.from(pageSet).sort((a, b) => a - b);
  }, [inFlyerMatches]);

  const goToPage = useCallback(
    (idx: number) => {
      const clamped = Math.max(0, Math.min(Math.max(0, pages.length - 1), idx));
      setCurrentPageIdx(clamped);
      setPagePopoverOpen(false);
      setPanOffset({ x: 0, y: 0 });
      setPendingCenterItemId(null);
    },
    [pages.length]
  );

  const jumpToMatch = useCallback(
    (index: number, list: FlyerItem[] = inFlyerMatches) => {
      if (!list.length) return;
      const wrapped = ((index % list.length) + list.length) % list.length;
      setActiveMatchIdx(wrapped);
      const target = list[wrapped];
      const pageIdx = pages.findIndex((p) => {
        const cx = (target.left + target.right) / 2;
        return cx >= p.left && cx <= p.right;
      });
      const targetPageIdx =
        pageIdx >= 0
          ? pageIdx
          : Math.max(0, Math.min(pages.length - 1, (target.pageNumber ?? 1) - 1));
      if (targetPageIdx !== currentPageIdx) {
        setCurrentPageIdx(targetPageIdx);
        setPagePopoverOpen(false);
      } else {
        canvasRef.current?.centerOnItem(target);
      }
    },
    [inFlyerMatches, pages, currentPageIdx]
  );

  const handleInFlyerSearchChange = useCallback(
    (value: string) => {
      setInFlyerSearch(value);
      setActiveMatchIdx(0);
      if (!detail) return;
      const q = normalizeSearchText(value);
      if (q.length < 2) return;
      const first = detail.items
        .filter((it) =>
          searchTextMatches(
            `${it.name} ${it.brand ?? ""} ${it.description ?? ""} ${it.saleStory ?? ""} ${it.aisle}`,
            q
          )
        )
        .sort((a, b) => (a.pageNumber ?? 1) - (b.pageNumber ?? 1))[0];

      if (first) {
        const pageIdx = pages.findIndex((p) => {
          const cx = (first.left + first.right) / 2;
          return cx >= p.left && cx <= p.right;
        });
        if (pageIdx >= 0 && pageIdx !== currentPageIdx) {
          setCurrentPageIdx(pageIdx);
        } else if (pageIdx === currentPageIdx) {
          canvasRef.current?.centerOnItem(first);
        }
      }
    },
    [detail, pages, currentPageIdx]
  );

  // Combo D: Clicking a product opens the Lateral Inspector right next to the flyer (or full modal if disabled in settings)
  const handleInspectFromCanvas = useCallback(
    (it: FlyerItem) => {
      if (!autoOpenInspector) {
        onSelectItem(it);
        return;
      }
      setInspectedItem(it);
      setRightDockTab("inspector");
      setRightDockOpen(true);
      if (typeof window !== "undefined" && window.innerWidth < 1024) {
        setMobileSheetTab("inspector");
      }
    },
    [autoOpenInspector, onSelectItem]
  );

  const clearPendingCenter = useCallback(() => setPendingCenterItemId(null), []);

  const spotlightItem = useMemo(
    () =>
      spotlightItemId !== null && detail
        ? (detail.items.find((i) => i.id === spotlightItemId) ?? null)
        : null,
    [spotlightItemId, detail]
  );

  const peekFromInspector = useCallback(
    (offers: OfferPeek[], index: number) => {
      if (!onPeekOffers || !inspectedItem) return;
      onPeekOffers(offers, index, offerPeekFromFlyerItem(inspectedItem), {
        pageIdx: currentPageIdx,
        inspectItemId: inspectedItem.id,
      });
    },
    [onPeekOffers, inspectedItem, currentPageIdx]
  );

  // Keyboard shortcuts
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // V4.3 : l'Aperçu d'offre ouvert garde la main sur ← → Échap
      if (isOfferQuickLookOpen()) return;
      const inInput =
        e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement;

      if (e.key === "Escape") {
        if (inFlyerSearch.trim()) {
          e.preventDefault();
          e.stopPropagation();
          setInFlyerSearch("");
          if (inInput && e.target instanceof HTMLElement) e.target.blur();
          return;
        }
        if (mobileSheetTab) {
          setMobileSheetTab(null);
          return;
        }
      }

      if (inInput) return;

      // Le champ « chercher » de Vitrine reste là en grille ; l'ancien lecteur n'en a un que sur les pages.
      if (e.key === "/" && (viewMode === "visual" || inFlyerSearchInputRef.current)) {
        e.preventDefault();
        setMobileSearchOpen(true);
        inFlyerSearchInputRef.current?.focus();
        setTimeout(() => inFlyerSearchInputRef.current?.focus(), 20);
        return;
      }

      if (e.key === "ArrowRight" && pages.length > 1) {
        goToPage(currentPageIdx + 1);
      } else if (e.key === "ArrowLeft" && pages.length > 1) {
        goToPage(currentPageIdx - 1);
      } else if (e.key === "f" || e.key === "F") {
        toggleFullscreen();
      } else if (e.key === "+" || e.key === "=") {
        canvasRef.current?.zoomBy(0.25);
      } else if (e.key === "-") {
        canvasRef.current?.zoomBy(-0.25);
      } else if (e.key === "0") {
        resetCamera();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [
    pages.length,
    currentPageIdx,
    goToPage,
    toggleFullscreen,
    resetCamera,
    viewMode,
    inFlyerSearch,
    mobileSheetTab,
  ]);

  const availableAisles = useMemo(() => {
    if (!detail) return [];
    const set = new Set<GroceryAisle>(detail.items.map((i) => i.aisle));
    return Array.from(set).sort((a, b) => a.localeCompare(b, "fr-CA"));
  }, [detail]);

  const uniqueItemCount = uniqueItems.length;

  // V4 Grid items: automatically hide expired limited-day specials unless toggled on
  const { filteredGridItems, expiredGridCount } = useMemo(() => {
    if (!detail) return { filteredGridItems: [], expiredGridCount: 0 };
    const q = normalizeSearchText(searchTerm);
    const now = new Date();
    const collapsed = uniqueItems;
    let expiredCount = 0;

    const list = collapsed.filter((it) => {
      const timing = resolveOfferTiming(it, now);
      if (timing.isExpired) {
        expiredCount += 1;
        if (!showExpiredGrid) return false;
      }
      if (aisleFilter !== "Tous" && it.aisle !== aisleFilter) return false;
      if (visualFilter === "deals8" && (itemScores.get(it.id) ?? 0) < 8.0) return false;
      if (visualFilter === "halal" && !(it.dietaryTags ?? []).includes("halal")) return false;
      if (q && !searchTextMatches(`${it.name} ${it.brand ?? ""} ${it.description ?? ""} ${it.saleStory ?? ""}`, q)) {
        return false;
      }
      return true;
    });

    list.sort((a, b) => {
      if (sortBy === "score") return (itemScores.get(b.id) ?? 0) - (itemScores.get(a.id) ?? 0);
      if (sortBy === "price_asc") {
        const pa = comparablePriceForSort(a);
        const pb = comparablePriceForSort(b);
        if (pa === null && pb === null) return 0;
        if (pa === null) return 1;
        if (pb === null) return -1;
        return pa - pb;
      }
      if (sortBy === "discount") return (b.discountPercent ?? 0) - (a.discountPercent ?? 0);
      if (sortBy === "unit") {
        const ua = unitSortKey(a.unitInfo);
        const ub = unitSortKey(b.unitInfo);
        if (ua.rank !== ub.rank) return ua.rank - ub.rank;
        if (ua.value !== ub.value) return ua.value - ub.value;
        return (a.pageNumber ?? 1) - (b.pageNumber ?? 1);
      }
      return (a.pageNumber ?? 1) - (b.pageNumber ?? 1);
    });

    return { filteredGridItems: list, expiredGridCount: expiredCount };
  }, [detail, uniqueItems, searchTerm, aisleFilter, sortBy, visualFilter, itemScores, showExpiredGrid]);

  const canvasBackgroundStyle = useMemo(() => {
    if (backdrop === "black") {
      return {
        backgroundColor: "#090B0B",
        backgroundImage: "radial-gradient(rgba(255,255,255,0.06) 1px, transparent 1px)",
        backgroundSize: "18px 18px",
      };
    }
    if (backdrop === "white") {
      return {
        backgroundColor: "#F2F0EB",
        backgroundImage: "radial-gradient(rgba(24,28,26,0.08) 1px, transparent 1px)",
        backgroundSize: "18px 18px",
      };
    }
    return {
      background: bannerTheme.fullscreenBg,
    };
  }, [backdrop, bannerTheme.fullscreenBg]);

  const inputModeBadgeLabel = useMemo(() => {
    if (activeNavPrefs.inputMode === "mouse") return "Souris (B)";
    if (activeNavPrefs.inputMode === "trackpad") return "Trackpad (A)";
    if (activeNavPrefs.inputMode === "touch") return "Tactile (A)";
    if (detectedDevice === "mouse_wheel") return "Auto · Souris B";
    if (detectedDevice === "pinch" || detectedDevice === "trackpad_scroll") return "Auto · Trackpad A";
    if (detectedDevice === "touch") return "Auto · Tactile A";
    return "Auto (B/A)";
  }, [activeNavPrefs.inputMode, detectedDevice]);

  const hasRightDockContent = Boolean(shoppingListNode) || Boolean(inspectedItem);

  return {
    containerRef,
    canvasWrapRef,
    canvasRef,
    inFlyerSearchInputRef,
    backdrop,
    setBackdrop,
    pagePopoverOpen,
    setPagePopoverOpen,
    railCollapsed,
    setRailCollapsed,
    rightDockOpen,
    setRightDockOpen,
    rightDockTab,
    setRightDockTab,
    inspectedItem,
    setInspectedItem,
    spotlightItemId,
    pendingCenterItemId,
    mobileSheetTab,
    setMobileSheetTab,
    mobileSearchOpen,
    setMobileSearchOpen,
    showExpiredGrid,
    setShowExpiredGrid,
    activeNavPrefs,
    defaultStartZoom,
    setDetectedDevice,
    cycleInputMode,
    setInputMode,
    detail,
    error,
    loading,
    retry,
    viewMode,
    setViewMode,
    isFullscreen,
    currentPageIdx,
    zoom,
    panOffset,
    showHotspots,
    setShowHotspots,
    quickCircleMode,
    setQuickCircleMode,
    visualFilter,
    setVisualFilter,
    inFlyerSearch,
    setInFlyerSearch,
    searchTerm,
    setSearchTerm,
    aisleFilter,
    setAisleFilter,
    sortBy,
    setSortBy,
    bannerTheme,
    scheduleInfo,
    handleCameraChange,
    resetCamera,
    fitBox,
    toggleFullscreen,
    pages,
    activePage,
    hasVisualSupport,
    pageSections,
    emptyPages,
    itemScores,
    deal8Count,
    halalCount,
    inFlyerMatches,
    safeMatchIdx,
    focusedMatchItem,
    matchedItemIds,
    matchedPages,
    goToPage,
    setCurrentPageIdx,
    jumpToMatch,
    handleInFlyerSearchChange,
    handleInspectFromCanvas,
    clearPendingCenter,
    spotlightItem,
    peekFromInspector,
    availableAisles,
    uniqueItemCount,
    filteredGridItems,
    expiredGridCount,
    canvasBackgroundStyle,
    inputModeBadgeLabel,
    hasRightDockContent,
  };
}
