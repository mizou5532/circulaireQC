"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { defaultFavoriteTarget } from "@/lib/item-actions";
import {
  ArrowLeft,
  BarChart3,
  Check,
  ChevronLeft,
  ChevronRight,
  Columns2,
  CornerUpLeft,
  Eye,
  Heart,
  LayoutGrid,
  Loader2,
  MapPin,
  Maximize2,
  Minimize2,
  Mouse,
  PanelLeftClose,
  PanelLeftOpen,
  PanelRightClose,
  PanelRightOpen,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  ShoppingBasket,
  Smartphone,
  Sparkles,
  Star,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { getClientCache, setClientCache } from "@/lib/client-cache";
import { comparablePriceForSort, unitSortKey } from "@/lib/compare-sort";
import { collapsePriceVariants, dedupeFlyerItems, priceVariantsLabel } from "@/lib/dedupe";
import {
  computeFlyerFitBox,
  loadDeviceFlyerNavPrefs,
  saveDeviceFlyerNavPrefs,
  type FlyerDeviceNavPrefs,
  type FlyerInputMode,
  type WheelDetectedDevice,
} from "@/lib/flyer-gestures";
import { formatQuebecFlyerTitle } from "@/lib/flyer-title";
import { classifyFlyerSchedule, resolveOfferTiming } from "@/lib/offer-timing";
import { formatUnitBadge, normalizeSearchText, searchTextMatches } from "@/lib/pricing";
import { offerScore10 } from "@/lib/offer-score";
import { analyzeProductAnatomy, classifyFlyerPageSection } from "@/lib/product-anatomy";
import { emptyFlyerPages, formatPageList, groupItemsByPage } from "@/lib/flyer-pages";
import { getAisleEmoji, getBannerTheme, getFoodEmoji } from "@/lib/search-taxonomy";
import type {
  ComparableOffer,
  FlyerDetailResponse,
  FlyerItem,
  FlyerSummary,
  GroceryAisle,
  WeightDisplayUnit,
} from "@/lib/types";
import { FlyerInspectorPanel } from "./FlyerInspectorPanel";
import { isOfferQuickLookOpen } from "./OfferQuickLook";
import {
  offerPeekFromFlyerItem,
  resolveFlyerPageIndex,
  type OfferPeek,
} from "@/lib/offer-navigation";
import {
  FlyerPageCanvas,
  type FlyerPageCanvasHandle,
  type VisualFilterMode,
} from "./FlyerPageCanvas";

interface FlyerViewerProps {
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

type FullscreenBackdrop = "matched" | "black" | "white";

const INPUT_MODE_CYCLE: FlyerInputMode[] = ["auto", "mouse", "trackpad", "touch"];

export function FlyerViewer({
  flyer,
  postalCode,
  priceMatchStore = "Maxi",
  weightUnit = "100g",
  isFavoriteMerchant,
  isInList,
  isWatched,
  defaultViewMode = "visual",
  defaultQuickCircle = false,
  defaultShowHotspots = true,
  defaultFullscreenBackdrop = "matched",
  autoOpenInspector = true,
  defaultRailCollapsed = false,
  defaultRightDockOpen = true,
  showExpiredOnFlyer = true,
  shoppingListNode,
  shoppingListCount = 0,
  deviceNavPrefs: externalDeviceNavPrefs,
  onChangeDeviceNavPrefs,
  onToggleFavoriteMerchant,
  onClose,
  onSelectItem,
  onAddToList,
  onAddComparableToList,
  onToggleWatch,
  onRemoveFromListByFlyerItemId,
  onOpenSplitView,
  onOpenShoppingList,
  initialFocus = null,
  returnLabel = null,
  onReturn,
  onDismissReturn,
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

  const fetchKey = `flyer_detail:${flyer.id}:${postalCode}`;
  const [cacheTick, setCacheTick] = useState(0);
  const [errorState, setErrorState] = useState<{ key: string; msg: string | null }>({
    key: "",
    msg: null,
  });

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
  }, [flyer.id, postalCode, fetchKey]);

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

      if (e.key === "/" && viewMode === "visual") {
        e.preventDefault();
        setMobileSearchOpen(true);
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

  return (
    <div
      ref={containerRef}
      className={`relative flex flex-col overflow-hidden ${
        isFullscreen
          ? "fixed inset-0 z-50 h-screen w-screen bg-[#111514]"
          : "h-[calc(100vh-5.5rem)] min-h-[600px] rounded-2xl border border-[#E5DFD3] bg-[#F7F5F0] shadow-xs"
      }`}
    >
      {/* ==================== MAIN STUDIO WORKSPACE (B LEFT RAIL + CANVAS + D RIGHT DOCK) ==================== */}
      <div className="flex flex-1 min-h-0 overflow-hidden">
        {/* 1. LEFT STUDIO EDITORIAL RAIL (Desktop lg+) */}
        {!isFullscreen && (
          <aside
            className={`hidden lg:flex flex-col shrink-0 border-r border-[#E5DFD3] bg-white transition-all duration-150 ${
              railCollapsed ? "w-15" : "w-52"
            }`}
          >
            {/* Banner Identity + Back + Collapse */}
            <div className="p-2.5 border-b border-[#EFEAE0] space-y-2">
              <div className="flex items-center justify-between gap-1.5">
                <button
                  type="button"
                  onClick={onClose}
                  className="inline-flex items-center gap-1 rounded-xl border border-[#E5DFD3] bg-[#FAF8F4] px-2 py-1.5 text-xs font-bold text-[#181C1A] hover:bg-[#EFEAE0] cursor-pointer"
                  title={returnLabel ? `Retour : ${returnLabel}` : "Retour aux bannières"}
                  aria-label={returnLabel ? `Retour : ${returnLabel}` : "Retour aux bannières"}
                >
                  <ArrowLeft className="h-3.5 w-3.5 shrink-0" />
                  {!railCollapsed && <span>{returnLabel ? "Retour" : "Bannières"}</span>}
                </button>
                <button
                  type="button"
                  onClick={() => setRailCollapsed((v) => !v)}
                  className="rounded-lg border border-[#E5DFD3] bg-[#FAF8F4] p-1.5 text-[#535C57] hover:text-[#181C1A] hover:bg-[#EFEAE0] cursor-pointer"
                  title={railCollapsed ? "Déplier la barre des sections" : "Réduire en rail d'icônes"}
                  aria-label={railCollapsed ? "Déplier la barre des sections" : "Réduire la barre des sections"}
                >
                  {railCollapsed ? (
                    <PanelLeftOpen className="h-3.5 w-3.5" />
                  ) : (
                    <PanelLeftClose className="h-3.5 w-3.5" />
                  )}
                </button>
              </div>

              {!railCollapsed && (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      {flyer.merchantLogo && (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          loading="lazy"
                          decoding="async"
                          src={flyer.merchantLogo}
                          alt={flyer.merchant}
                          className="h-7 w-7 rounded-lg object-contain border border-[#EFEAE0] bg-white p-0.5 shrink-0"
                        />
                      )}
                      <div className="min-w-0">
                        <h2 className="font-extrabold text-sm text-[#181C1A] truncate leading-tight">
                          {flyer.merchant}
                        </h2>
                        <div className="text-[10px] text-[#535C57] truncate">
                          {detail ? `${uniqueItemCount} articles` : formatQuebecFlyerTitle(flyer.name)}
                        </div>
                        {detail && emptyPages.length > 0 && (
                          <div
                            className="text-[10px] leading-snug text-[#8F5D0B]"
                            title={`Flipp n'a repéré aucune offre sur ${emptyPages.length > 1 ? "les pages" : "la page"} ${formatPageList(emptyPages)}. Si elles montrent des produits, regarde-les en image : ils ne sont ni dans la liste ni dans le total.`}
                          >
                            Aucune offre repérée p. {formatPageList(emptyPages)}
                          </div>
                        )}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => onToggleFavoriteMerchant(flyer)}
                      aria-pressed={isFavoriteMerchant}
                      aria-label={isFavoriteMerchant ? "Retirer des magasins favoris" : "Ajouter aux magasins favoris"}
                      className={`rounded-full p-1 transition cursor-pointer shrink-0 ${
                        isFavoriteMerchant
                          ? "text-[#D94E28] bg-[#FCECE7]"
                          : "text-[#7F8782] hover:bg-[#EFEAE0]"
                      }`}
                    >
                      <Heart className={`h-3.5 w-3.5 ${isFavoriteMerchant ? "fill-current" : ""}`} />
                    </button>
                  </div>

                  {/* V4 Temporal & Schedule Clarity Pill */}
                  <div
                    className={`rounded-xl border px-2 py-1.5 text-[10px] font-bold leading-snug ${
                      scheduleInfo.isUpcoming
                        ? "border-[#D8B4FE] bg-[#F3E8FF] text-[#6B21A8]"
                        : scheduleInfo.temporalStatus === "ending_soon"
                          ? "border-[#ECD5A6] bg-[#FDF4E3] text-[#8F5D0B]"
                          : "border-[#B6DDD0] bg-[#F3FAF7] text-[#114B3C]"
                    }`}
                  >
                    <div className="font-extrabold truncate">{scheduleInfo.kindLabel}</div>
                    <div className="opacity-90 truncate mt-0.5">
                      {scheduleInfo.timingBadge} · {scheduleInfo.dateRangeFr}
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* Auto-named Page Sections List */}
            {viewMode === "visual" && pages.length > 0 && (
              <div className="flex-1 overflow-y-auto p-2 space-y-1">
                {!railCollapsed && (
                  <div className="px-1.5 pb-1 text-[10px] font-bold uppercase tracking-wider text-[#7F8782]">
                    Sections ({pages.length} pages)
                  </div>
                )}
                {pageSections.map((sec, idx) => {
                  const active = idx === currentPageIdx;
                  const hasMatch = matchedPages.includes(sec.page.page);
                  return (
                    <button
                      key={sec.page.id}
                      type="button"
                      onClick={() => goToPage(idx)}
                      aria-current={active ? "page" : undefined}
                      title={
                        sec.itemCount
                          ? `Page ${sec.page.page} — ${sec.label} (${sec.itemCount} article${sec.itemCount > 1 ? "s" : ""})`
                          : `Page ${sec.page.page} — aucune offre repérée par Flipp sur cette page : regarde l'image. Elle ne compte pas dans le total.`
                      }
                      className={`w-full flex items-center ${
                        railCollapsed ? "justify-center px-1" : "justify-between px-2.5"
                      } gap-1.5 rounded-xl py-2 text-xs font-bold transition cursor-pointer border ${
                        active
                          ? "bg-[#114B3C] text-white border-[#114B3C] shadow-xs"
                          : hasMatch
                            ? "bg-[#FDF4E3] text-[#8F5D0B] border-[#ECD5A6]"
                            : "bg-[#FAF8F4] text-[#181C1A] border-[#EFEAE0] hover:border-[#114B3C]/40 hover:bg-[#F3FAF7]"
                      }`}
                    >
                      <span className="flex items-center gap-1.5 min-w-0">
                        <span className="shrink-0">{sec.emoji}</span>
                        {railCollapsed ? (
                          <span className="font-mono text-[10px]">{sec.page.page}</span>
                        ) : (
                          <span className="truncate">
                            P.{sec.page.page} · {sec.label}
                          </span>
                        )}
                      </span>
                      {!railCollapsed && hasMatch && (
                        <span className="h-2 w-2 rounded-full bg-[#F59E0B] shrink-0" />
                      )}
                    </button>
                  );
                })}
              </div>
            )}

            {/* Highlights & Tools (Bottom of Left Rail) */}
            <div className="p-2 border-t border-[#EFEAE0] space-y-1.5 bg-[#FAF8F4]/70">
              {!railCollapsed && (
                <div className="px-1 text-[10px] font-bold uppercase tracking-wider text-[#7F8782]">
                  Surligner &amp; outils
                </div>
              )}

              <button
                type="button"
                onClick={() => setVisualFilter((v) => (v === "deals8" ? "all" : "deals8"))}
                title="Surligner les meilleures promotions notées 8/10 et plus"
                className={`w-full flex items-center ${
                  railCollapsed ? "justify-center" : "justify-between"
                } gap-1.5 rounded-xl border px-2.5 py-1.5 text-xs font-bold transition cursor-pointer ${
                  visualFilter === "deals8"
                    ? "border-[#B87A14] bg-[#B87A14] text-white shadow-xs"
                    : "border-[#E5DFD3] bg-white text-[#181C1A] hover:border-[#B87A14]"
                }`}
              >
                <span className="truncate">🔥 {!railCollapsed && "Top Promos 8+"}</span>
                {!railCollapsed && (
                  <span className="font-mono text-[10px] opacity-85">{deal8Count}</span>
                )}
              </button>

              <button
                type="button"
                onClick={() => setVisualFilter((v) => (v === "halal" ? "all" : "halal"))}
                title="Surligner les produits Halal (selon le texte ou la marque; un logo seulement dans l’image n’est pas lu)"
                className={`w-full flex items-center ${
                  railCollapsed ? "justify-center" : "justify-between"
                } gap-1.5 rounded-xl border px-2.5 py-1.5 text-xs font-bold transition cursor-pointer ${
                  visualFilter === "halal"
                    ? "border-[#114B3C] bg-[#114B3C] text-white shadow-xs"
                    : "border-[#E5DFD3] bg-white text-[#181C1A] hover:border-[#114B3C]"
                }`}
              >
                <span className="truncate">🌙 {!railCollapsed && "Halal"}</span>
                {!railCollapsed && (
                  <span className="font-mono text-[10px] opacity-85">{halalCount}</span>
                )}
              </button>

              {viewMode === "visual" && (
                <button
                  type="button"
                  onClick={() => setQuickCircleMode((v) => !v)}
                  title="1 clic sur un produit l'encercle et l'ajoute ou le retire directement de ta liste"
                  className={`w-full flex items-center ${
                    railCollapsed ? "justify-center" : "justify-between"
                  } gap-1.5 rounded-xl border px-2.5 py-1.5 text-xs font-extrabold transition cursor-pointer ${
                    quickCircleMode
                      ? "border-[#114B3C] bg-[#114B3C] text-white shadow-xs"
                      : "border-[#E5DFD3] bg-white text-[#181C1A] hover:border-[#114B3C]"
                  }`}
                >
                  <span className="inline-flex items-center gap-1.5 truncate">
                    <Pencil className="h-3.5 w-3.5 shrink-0" />
                    {!railCollapsed && <span>Encercler</span>}
                  </span>
                  {!railCollapsed && (
                    <span className="rounded-full bg-black/10 px-1.5 text-[9px]">
                      {quickCircleMode ? "ON" : "OFF"}
                    </span>
                  )}
                </button>
              )}

              <div className={`grid ${railCollapsed ? "grid-cols-1" : "grid-cols-2"} gap-1 pt-0.5`}>
                <button
                  type="button"
                  onClick={() => setViewMode((v) => (v === "visual" ? "grid" : "visual"))}
                  disabled={viewMode === "grid" && !hasVisualSupport && !loading}
                  title={viewMode === "visual" ? "Passer en vue Grille & Prix" : "Revenir au circulaire visuel"}
                  className="inline-flex items-center justify-center gap-1 rounded-xl border border-[#E5DFD3] bg-white px-2 py-1.5 text-[11px] font-bold text-[#181C1A] hover:border-[#114B3C] cursor-pointer disabled:opacity-40"
                >
                  {viewMode === "visual" ? (
                    <>
                      <LayoutGrid className="h-3.5 w-3.5 text-[#114B3C]" />
                      {!railCollapsed && <span>Grille</span>}
                    </>
                  ) : (
                    <>
                      <Eye className="h-3.5 w-3.5 text-[#114B3C]" />
                      {!railCollapsed && <span>Visuel</span>}
                    </>
                  )}
                </button>

                {onOpenSplitView ? (
                  <button
                    type="button"
                    onClick={() => onOpenSplitView(flyer)}
                    title="Comparer 2 circulaires côte à côte"
                    className="inline-flex items-center justify-center gap-1 rounded-xl border border-[#E5DFD3] bg-white px-2 py-1.5 text-[11px] font-bold text-[#114B3C] hover:bg-[#F3FAF7] cursor-pointer"
                  >
                    <Columns2 className="h-3.5 w-3.5" />
                    {!railCollapsed && <span>Split 2</span>}
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => setShowHotspots((v) => !v)}
                    title="Afficher ou masquer les zones cliquables"
                    className={`inline-flex items-center justify-center gap-1 rounded-xl border px-2 py-1.5 text-[11px] font-bold cursor-pointer ${
                      showHotspots
                        ? "border-[#B6DDD0] bg-[#E6F2EE] text-[#114B3C]"
                        : "border-[#E5DFD3] bg-white text-[#535C57]"
                    }`}
                  >
                    <Sparkles className="h-3.5 w-3.5" />
                    {!railCollapsed && <span>Zones</span>}
                  </button>
                )}
              </div>
            </div>
          </aside>
        )}

        {/* 2. CENTER STUDIO STAGE (Slim Top Bar + Full-Bleed Canvas OR Grid View) */}
        <div className="flex-1 flex flex-col min-w-0 overflow-hidden relative">
          {/* SLIM SINGLE TOP STUDIO BAR (Desktop + Mobile, Normal + Fullscreen!) */}
          <div className="z-30 flex items-center justify-between gap-2 border-b border-white/10 bg-[#141918]/92 px-2.5 sm:px-3.5 py-2 text-white backdrop-blur-md shrink-0">
            {/* Mobile Back + Merchant (hidden on lg when left rail is visible) */}
            <div className={`flex items-center gap-2 min-w-0 ${isFullscreen ? "" : "lg:hidden"}`}>
              <button
                type="button"
                onClick={isFullscreen ? toggleFullscreen : onClose}
                className="inline-flex items-center gap-1 rounded-xl bg-white/10 hover:bg-white/20 px-2 py-1.5 text-xs font-bold text-white cursor-pointer shrink-0"
                aria-label={
                  isFullscreen
                    ? "Quitter le plein écran"
                    : returnLabel
                      ? `Retour : ${returnLabel}`
                      : "Retour aux bannières"
                }
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">{isFullscreen ? "Quitter" : "Retour"}</span>
              </button>
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <span className="font-extrabold text-xs sm:text-sm truncate">{flyer.merchant}</span>
                  <span
                    className={`hidden sm:inline-block rounded-full px-1.5 py-0.2 text-[9px] font-extrabold ${
                      scheduleInfo.isUpcoming
                        ? "bg-[#A855F7]/30 text-[#E9D5FF]"
                        : "bg-[#10B981]/25 text-[#A7F3D0]"
                    }`}
                  >
                    {scheduleInfo.timingBadge}
                  </span>
                </div>
              </div>
            </div>

            {/* In-Flyer Search Input (Desktop always visible; Mobile expands cleanly) */}
            {viewMode === "visual" && detail && (
              <div
                className={`${
                  mobileSearchOpen ? "flex" : "hidden sm:flex"
                } items-center gap-1.5 flex-1 max-w-md min-w-0`}
              >
                <div className="relative flex-1 min-w-0">
                  <Search className="absolute left-2.5 top-2 h-3.5 w-3.5 text-white/55" />
                  <input
                    ref={inFlyerSearchInputRef}
                    type="text"
                    value={inFlyerSearch}
                    onChange={(e) => handleInFlyerSearchChange(e.target.value)}
                    placeholder={`Chercher dans ${flyer.merchant}… (/)`}
                    className="w-full rounded-xl border border-white/15 bg-white/10 py-1.5 pl-8 pr-7 text-xs font-medium text-white placeholder:text-white/50 focus:border-[#34B88B] focus:bg-white/15 focus:outline-none"
                  />
                  {inFlyerSearch && (
                    <button
                      type="button"
                      onClick={() => setInFlyerSearch("")}
                      className="absolute right-2 top-1.5 text-white/60 hover:text-white cursor-pointer"
                      aria-label="Effacer la recherche"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>

                {inFlyerSearch.trim().length >= 2 && (
                  <div className="flex items-center gap-1 rounded-xl bg-[#B87A14]/90 px-2 py-1 text-[11px] font-extrabold text-white shrink-0">
                    <span>
                      {inFlyerMatches.length === 0
                        ? "0"
                        : `${safeMatchIdx + 1}/${inFlyerMatches.length}`}
                    </span>
                    {inFlyerMatches.length > 0 && (
                      <>
                        <button
                          type="button"
                          onClick={() => jumpToMatch(safeMatchIdx - 1)}
                          aria-label="Résultat précédent"
                          className="rounded bg-black/25 px-1 hover:bg-black/45 cursor-pointer"
                        >
                          ◀
                        </button>
                        <button
                          type="button"
                          onClick={() => jumpToMatch(safeMatchIdx + 1)}
                          aria-label="Résultat suivant"
                          className="rounded bg-black/25 px-1 hover:bg-black/45 cursor-pointer"
                        >
                          ▶
                        </button>
                      </>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* Right Studio Controls: Multi-Accessory Mode, Zoom Pill, Backdrop, Fullscreen, Right Dock */}
            <div className="flex items-center gap-1.5 shrink-0 ml-auto">
              {/* Mobile Search Trigger */}
              {viewMode === "visual" && detail && (
                <button
                  type="button"
                  onClick={() => {
                    setMobileSearchOpen((v) => !v);
                    setTimeout(() => inFlyerSearchInputRef.current?.focus(), 20);
                  }}
                  className={`sm:hidden rounded-xl p-1.5 cursor-pointer ${
                    mobileSearchOpen || inFlyerSearch
                      ? "bg-[#B87A14] text-white"
                      : "bg-white/10 text-white/85"
                  }`}
                  aria-label="Chercher dans ce circulaire"
                >
                  <Search className="h-4 w-4" />
                </button>
              )}

              {/* V4 Multi-Accessory Combo Pill (Mouse B / Trackpad A / Touch A) */}
              {viewMode === "visual" && (
                <button
                  type="button"
                  onClick={cycleInputMode}
                  className="hidden md:inline-flex items-center gap-1.5 rounded-xl border border-[#34B88B]/40 bg-[#114B3C]/70 hover:bg-[#114B3C] px-2.5 py-1.5 text-[11px] font-bold text-white transition cursor-pointer whitespace-nowrap"
                  title="Mode de navigation pour CET appareil (Auto : Souris = molette zoome, MacBook Trackpad = pincer zoome / 2 doigts déplace, Téléphone = pincer + double-tap glisser). Clique pour changer."
                >
                  {activeNavPrefs.inputMode === "touch" ? (
                    <Smartphone className="h-3.5 w-3.5 text-[#A7E5CE]" />
                  ) : (
                    <Mouse className="h-3.5 w-3.5 text-[#A7E5CE]" />
                  )}
                  <span>{inputModeBadgeLabel}</span>
                </button>
              )}

              {/* Compact Zoom Pill */}
              {viewMode === "visual" && (
                <div className="hidden sm:flex items-center gap-0.5 rounded-xl border border-white/15 bg-white/10 px-1 py-0.5">
                  <button
                    type="button"
                    onClick={() => canvasRef.current?.zoomBy(-0.15)}
                    disabled={zoom <= 0.26}
                    className="rounded-lg p-1 text-white/80 hover:bg-white/15 hover:text-white cursor-pointer disabled:opacity-30"
                    aria-label="Dézoomer"
                    title="Dézoomer (jusqu'à 25 %)"
                  >
                    <ZoomOut className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={resetCamera}
                    className="min-w-[2.9rem] rounded-lg px-1 py-0.5 text-center font-mono text-[11px] font-bold tabular-nums text-white hover:bg-white/15 cursor-pointer"
                    aria-live="polite"
                    title={`Zoom actuel · Cliquer pour revenir au zoom de départ (${Math.round(defaultStartZoom * 100)} %)`}
                  >
                    {Math.round(zoom * 100)} %
                  </button>
                  <button
                    type="button"
                    onClick={() => canvasRef.current?.zoomBy(0.2)}
                    disabled={zoom >= 3.98}
                    className="rounded-lg p-1 text-white/80 hover:bg-white/15 hover:text-white cursor-pointer disabled:opacity-30"
                    aria-label="Zoomer"
                    title="Zoomer (jusqu'à 400 %)"
                  >
                    <ZoomIn className="h-3.5 w-3.5" />
                  </button>
                  {(Math.abs(zoom - defaultStartZoom) > 0.03 || Math.abs(panOffset.x) > 4) && (
                    <button
                      type="button"
                      onClick={resetCamera}
                      className="rounded-lg px-1.5 py-0.5 font-mono text-[10px] font-extrabold text-[#A7E5CE] hover:bg-white/15 cursor-pointer"
                      aria-label={`Revenir au zoom de départ ${Math.round(defaultStartZoom * 100)} %`}
                      title={`Revenir au zoom de départ (${Math.round(defaultStartZoom * 100)} %) en haut de la page (touche 0)`}
                    >
                      <RotateCcw className="h-3 w-3 inline mr-0.5" />
                      {Math.round(defaultStartZoom * 100)}%
                    </button>
                  )}
                </div>
              )}

              {/* Backdrop Swatches */}
              {viewMode === "visual" && (
                <div
                  className="hidden xl:flex items-center gap-1 rounded-xl border border-white/15 bg-white/10 px-1.5 py-1.5"
                  title="Fond studio du circulaire"
                >
                  {(
                    [
                      {
                        id: "matched",
                        title: `Fond assorti à ${flyer.merchant}`,
                        style: {
                          background: `linear-gradient(135deg, ${bannerTheme.bgFrom}, ${bannerTheme.bgTo})`,
                        },
                      },
                      { id: "black", title: "Fond studio sombre", style: { background: "#090B0B" } },
                      { id: "white", title: "Fond papier clair", style: { background: "#F2F0EB" } },
                    ] as Array<{ id: FullscreenBackdrop; title: string; style: React.CSSProperties }>
                  ).map((b) => (
                    <button
                      key={b.id}
                      type="button"
                      onClick={() => setBackdrop(b.id)}
                      style={b.style}
                      aria-label={b.title}
                      title={b.title}
                      className={`h-3.5 w-3.5 rounded-full border transition cursor-pointer ${
                        backdrop === b.id
                          ? "ring-2 ring-white scale-110 border-white"
                          : "border-white/40 opacity-70 hover:opacity-100"
                      }`}
                    />
                  ))}
                </div>
              )}

              {/* Mobile View Switch (Grid / Visual) */}
              <button
                type="button"
                onClick={() => setViewMode((v) => (v === "visual" ? "grid" : "visual"))}
                className="lg:hidden rounded-xl bg-white/10 hover:bg-white/20 p-1.5 text-white cursor-pointer"
                aria-label={viewMode === "visual" ? "Passer en vue Grille & Prix" : "Revenir au circulaire"}
                title={viewMode === "visual" ? "Vue Grille & Prix" : "Vue Circulaire"}
              >
                {viewMode === "visual" ? (
                  <LayoutGrid className="h-4 w-4" />
                ) : (
                  <Eye className="h-4 w-4" />
                )}
              </button>

              {/* Fullscreen Toggle */}
              <button
                type="button"
                onClick={toggleFullscreen}
                className="inline-flex items-center gap-1 rounded-xl bg-white/15 hover:bg-[#114B3C] px-2.5 py-1.5 text-xs font-bold text-white transition cursor-pointer"
                title={isFullscreen ? "Quitter le plein écran (F)" : "Mode plein écran (F)"}
                aria-label={isFullscreen ? "Quitter le plein écran" : "Mode plein écran"}
              >
                {isFullscreen ? (
                  <>
                    <Minimize2 className="h-3.5 w-3.5" />
                    <span className="hidden sm:inline">Quitter</span>
                  </>
                ) : (
                  <>
                    <Maximize2 className="h-3.5 w-3.5" />
                    <span className="hidden sm:inline">Plein écran</span>
                  </>
                )}
              </button>

              {/* Desktop Right Dock Toggle (works in Normal AND Fullscreen!) */}
              {hasRightDockContent && (
                <button
                  type="button"
                  onClick={() => setRightDockOpen((v) => !v)}
                  className={`hidden lg:inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-xs font-bold transition cursor-pointer ${
                    rightDockOpen
                      ? "border-[#34B88B]/50 bg-[#114B3C] text-white"
                      : "border-white/15 bg-white/10 text-white/85 hover:bg-white/20"
                  }`}
                  title="Afficher / masquer le panneau Ma Liste & Inspecteur"
                >
                  {rightDockOpen ? (
                    <PanelRightClose className="h-3.5 w-3.5" />
                  ) : (
                    <PanelRightOpen className="h-3.5 w-3.5" />
                  )}
                  <span className="font-mono text-[11px]">{shoppingListCount}</span>
                </button>
              )}
            </div>
          </div>

          {/* V4.3 : barre de contexte — « ↩ Retour » vers l'écran d'origine + article trouvé */}
          {((returnLabel && onReturn) || spotlightItem) && (
            <div
              className={`flex flex-wrap items-center gap-2 px-2.5 py-1.5 border-b text-xs ${
                isFullscreen
                  ? "bg-[#0C392D] border-white/10 text-white"
                  : "bg-[#E6F2EE] border-[#B6DDD0] text-[#114B3C]"
              }`}
              data-testid="flyer-context-bar"
            >
              {returnLabel && onReturn && (
                <div className="flex items-center gap-1 min-w-0">
                  <button
                    type="button"
                    onClick={onReturn}
                    className="inline-flex items-center gap-1.5 rounded-full bg-[#114B3C] px-3 py-1 font-extrabold text-white shadow-sm hover:bg-[#0C392D] cursor-pointer max-w-[70vw] sm:max-w-md"
                    title={`Revenir exactement à : ${returnLabel}`}
                    data-testid="flyer-return-button"
                  >
                    <CornerUpLeft className="h-3.5 w-3.5 shrink-0" />
                    <span className="truncate">Retour · {returnLabel}</span>
                  </button>
                  {onDismissReturn && (
                    <button
                      type="button"
                      onClick={onDismissReturn}
                      className="rounded-full p-1 opacity-70 hover:opacity-100 cursor-pointer"
                      aria-label="Masquer le bouton Retour"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              )}
              {spotlightItem && (
                <div className="flex items-center gap-1.5 min-w-0 ml-auto">
                  <MapPin className="h-3.5 w-3.5 shrink-0 text-[#D94E28]" />
                  <span className="truncate max-w-[46vw] sm:max-w-xs font-bold">
                    {spotlightItem.name}
                  </span>
                  <span className="font-mono font-black text-[#D94E28] shrink-0">
                    {spotlightItem.priceDisplay}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setInspectedItem(spotlightItem);
                      setRightDockTab("inspector");
                      setRightDockOpen(true);
                      if (typeof window !== "undefined" && window.innerWidth < 1024) {
                        setMobileSheetTab("inspector");
                      }
                    }}
                    className={`shrink-0 rounded-full border px-2 py-0.5 font-bold cursor-pointer ${
                      isFullscreen
                        ? "border-white/25 hover:bg-white/10"
                        : "border-[#114B3C]/30 bg-white hover:bg-[#F3FAF7]"
                    }`}
                  >
                    Détails
                  </button>
                </div>
              )}
            </div>
          )}

          {/* MAIN CONTENT BODY: CANVAS OR GRID */}
          {loading ? (
            <div className="flex flex-1 flex-col items-center justify-center py-24 gap-3 text-[#535C57] bg-[#F7F5F0]">
              <Loader2 className="h-7 w-7 animate-spin text-[#114B3C]" />
              <p className="text-sm font-medium">Chargement du circulaire HD {flyer.merchant}…</p>
            </div>
          ) : error ? (
            <div className="flex flex-1 flex-col items-center justify-center py-20 px-4 text-center bg-[#F7F5F0]">
              <p className="text-sm font-semibold text-[#D94E28]">{error}</p>
              <button
                type="button"
                onClick={onClose}
                className="mt-4 rounded-xl bg-[#114B3C] px-4 py-2 text-xs font-bold text-white cursor-pointer"
              >
                Retour aux bannières
              </button>
            </div>
          ) : viewMode === "visual" && detail && activePage && hasVisualSupport ? (
            <div ref={canvasWrapRef} className="relative flex flex-1 flex-col min-h-0 overflow-hidden">
              {/* Side Page Arrows */}
              {pages.length > 1 && (
                <>
                  <button
                    type="button"
                    onClick={() => goToPage(currentPageIdx - 1)}
                    disabled={currentPageIdx === 0}
                    className="absolute left-3 top-1/2 -translate-y-1/2 z-20 flex h-10 w-10 items-center justify-center rounded-full bg-black/55 text-white border border-white/15 hover:bg-black/80 backdrop-blur-md transition cursor-pointer disabled:opacity-20"
                    aria-label="Page précédente"
                  >
                    <ChevronLeft className="h-5 w-5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => goToPage(currentPageIdx + 1)}
                    disabled={currentPageIdx >= pages.length - 1}
                    className="absolute right-3 top-1/2 -translate-y-1/2 z-20 flex h-10 w-10 items-center justify-center rounded-full bg-black/55 text-white border border-white/15 hover:bg-black/80 backdrop-blur-md transition cursor-pointer disabled:opacity-20"
                    aria-label="Page suivante"
                  >
                    <ChevronRight className="h-5 w-5" />
                  </button>
                </>
              )}

              {/* GPU 120FPS CANVAS */}
              <FlyerPageCanvas
                key={`${detail.flyer.id}-${activePage.id}-${isFullscreen ? "fs" : "norm"}`}
                ref={canvasRef}
                detail={detail}
                activePage={activePage}
                baseFitW={fitBox?.w ?? (isFullscreen ? 1120 : 840)}
                baseFitH={fitBox?.h ?? (isFullscreen ? 840 : 680)}
                initialZoom={zoom}
                defaultZoom={defaultStartZoom}
                scrollTopOnPageChange={activeNavPrefs.scrollTopOnPageChange}
                prefetchPage={pages[currentPageIdx + 1] ?? null}
                backgroundStyle={canvasBackgroundStyle}
                isFullscreen={isFullscreen}
                showHotspots={showHotspots}
                showExpiredHotspots={showExpiredOnFlyer}
                quickCircleMode={quickCircleMode}
                visualFilter={visualFilter}
                itemScores={itemScores}
                matchedItemIds={matchedItemIds}
                focusedMatchItemId={focusedMatchItem?.id ?? spotlightItemId}
                focusBadgeLabel={!focusedMatchItem && spotlightItemId !== null ? "📍 C'est ici" : null}
                autoCenterItemId={pendingCenterItemId}
                onAutoCenterDone={clearPendingCenter}
                selectedItemId={inspectedItem?.id ?? null}
                inputMode={activeNavPrefs.inputMode}
                zoomSensitivity={activeNavPrefs.sensitivity}
                inertiaEnabled={activeNavPrefs.inertia}
                onDetectedDeviceChange={setDetectedDevice}
                isInList={isInList}
                onSelectItem={handleInspectFromCanvas}
                onAddToList={onAddToList}
                onRemoveFromListByFlyerItemId={onRemoveFromListByFlyerItemId}
                onZoomChange={handleCameraChange}
                minHeightClass="min-h-0 h-full"
              />

              {/* Subtle Floating Bottom Status / Page Jump Pill (Desktop & Fullscreen) */}
              <div className="pointer-events-none hidden lg:flex absolute bottom-3 inset-x-0 z-20 flex-col items-center gap-2">
                {pagePopoverOpen && pages.length > 1 && (
                  <div className="pointer-events-auto max-w-[90%] rounded-2xl bg-[#141918]/92 border border-white/15 p-2 backdrop-blur-md shadow-2xl flex flex-wrap justify-center gap-1">
                    {pageSections.map((sec, idx) => (
                      <button
                        key={sec.page.id}
                        type="button"
                        onClick={() => goToPage(idx)}
                        className={`rounded-lg px-2.5 py-1 text-xs font-bold transition cursor-pointer ${
                          idx === currentPageIdx
                            ? "bg-[#114B3C] text-white"
                            : "bg-white/10 text-white/85 hover:bg-white/25"
                        }`}
                      >
                        {sec.emoji} P.{sec.page.page}
                      </button>
                    ))}
                  </div>
                )}

                <div className="pointer-events-auto inline-flex items-center gap-2.5 rounded-full bg-[#141918]/85 border border-white/15 px-3.5 py-1.5 text-[11px] text-white backdrop-blur-md shadow-lg">
                  <button
                    type="button"
                    onClick={() => setPagePopoverOpen((v) => !v)}
                    className="font-extrabold hover:text-[#FFD100] transition cursor-pointer"
                  >
                    Page {activePage.page} / {pages.length} ▾
                  </button>
                  <span className="h-3 w-px bg-white/20" />
                  <span className="text-white/75">
                    {quickCircleMode
                      ? "✏️ Encerclage actif : 1 clic ajoute/retire de Ma Liste"
                      : "Clique un produit → Inspecteur à droite · Souris : molette zoome · Trackpad : pincer / 2 doigts"}
                  </span>
                </div>
              </div>

              {/* MOBILE THUMB-ZONE BOTTOM BAR (< lg) */}
              <div className="lg:hidden z-20 flex items-center justify-between gap-1.5 border-t border-white/10 bg-[#141918]/95 px-2.5 py-2 text-white shrink-0">
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => goToPage(currentPageIdx - 1)}
                    disabled={currentPageIdx === 0}
                    className="rounded-xl bg-white/10 px-2 py-1.5 text-xs font-bold disabled:opacity-30"
                    aria-label="Page précédente"
                  >
                    ◀
                  </button>
                  <button
                    type="button"
                    onClick={() => setPagePopoverOpen((v) => !v)}
                    className="rounded-xl bg-white/10 px-2.5 py-1.5 font-mono text-xs font-extrabold whitespace-nowrap"
                  >
                    {currentPageIdx + 1}/{pages.length}
                  </button>
                  <button
                    type="button"
                    onClick={() => goToPage(currentPageIdx + 1)}
                    disabled={currentPageIdx >= pages.length - 1}
                    className="rounded-xl bg-white/10 px-2 py-1.5 text-xs font-bold disabled:opacity-30"
                    aria-label="Page suivante"
                  >
                    ▶
                  </button>
                </div>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setVisualFilter((v) => (v === "deals8" ? "all" : "deals8"))}
                    className={`rounded-xl px-2.5 py-1.5 text-xs font-bold ${
                      visualFilter === "deals8" ? "bg-[#B87A14] text-white" : "bg-white/10 text-white/90"
                    }`}
                  >
                    🔥 8+
                  </button>
                  <button
                    type="button"
                    onClick={() => setQuickCircleMode((v) => !v)}
                    className={`rounded-xl px-2.5 py-1.5 text-xs font-bold ${
                      quickCircleMode ? "bg-[#114B3C] text-white" : "bg-white/10 text-white/90"
                    }`}
                    aria-label="Encerclage rapide"
                  >
                    ✏️
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (hasRightDockContent) {
                        setMobileSheetTab("list");
                      } else {
                        onOpenShoppingList?.();
                      }
                    }}
                    className="inline-flex items-center gap-1 rounded-xl bg-[#114B3C] px-2.5 py-1.5 text-xs font-extrabold text-white"
                  >
                    <ShoppingBasket className="h-3.5 w-3.5" />
                    <span className="font-mono">{shoppingListCount}</span>
                  </button>
                </div>
              </div>

              {/* Mobile Page Popover */}
              {pagePopoverOpen && pages.length > 1 && (
                <div className="lg:hidden absolute bottom-14 inset-x-3 z-30 rounded-2xl bg-[#141918]/95 border border-white/15 p-2.5 shadow-2xl flex flex-wrap gap-1.5 max-h-48 overflow-y-auto">
                  {pageSections.map((sec, idx) => (
                    <button
                      key={sec.page.id}
                      type="button"
                      onClick={() => goToPage(idx)}
                      className={`rounded-xl px-2.5 py-1.5 text-xs font-bold ${
                        idx === currentPageIdx
                          ? "bg-[#114B3C] text-white"
                          : "bg-white/10 text-white/85"
                      }`}
                    >
                      {sec.emoji} P.{sec.page.page} · {sec.label}
                    </button>
                  ))}
                </div>
              )}
            </div>
          ) : (
            /* GRID & PRICES MODE (with Anatomy Pills + Expired Limited-Day Filter!) */
            <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4 bg-[#F7F5F0]">
              <div className="flex flex-wrap items-center gap-2.5">
                <div className="relative flex-1 min-w-[200px]">
                  <Search className="absolute left-3 top-2.5 h-4 w-4 text-[#7F8782]" />
                  <input
                    type="text"
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                    placeholder={`Chercher dans ${flyer.merchant}…`}
                    title="Ex. Red Bull, poulet, beurre"
                    className="w-full rounded-xl border border-[#E5DFD3] bg-white py-2 pl-9 pr-3 text-sm focus:border-[#114B3C] focus:outline-none"
                  />
                </div>

                <div className="inline-flex rounded-xl bg-white p-0.5 border border-[#E5DFD3]">
                  {(
                    [
                      { id: "all", label: "Tous" },
                      { id: "deals8", label: `🔥 8/10+ (${deal8Count})` },
                      { id: "halal", label: `🌙 Halal (${halalCount})` },
                    ] as Array<{ id: VisualFilterMode; label: string }>
                  ).map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => setVisualFilter(f.id)}
                      className={`rounded-lg px-2.5 py-1.5 text-xs font-bold transition cursor-pointer ${
                        visualFilter === f.id
                          ? f.id === "deals8"
                            ? "bg-[#B87A14] text-white"
                            : "bg-[#114B3C] text-white"
                          : "text-[#535C57] hover:text-[#181C1A]"
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>

                <select
                  value={aisleFilter}
                  onChange={(e) => setAisleFilter(e.target.value as GroceryAisle | "Tous")}
                  className="rounded-xl border border-[#E5DFD3] bg-white px-3 py-2 text-xs font-semibold text-[#181C1A]"
                >
                  <option value="Tous">Tous les rayons</option>
                  {availableAisles.map((a) => (
                    <option key={a} value={a}>
                      {getAisleEmoji(a)} {a}
                    </option>
                  ))}
                </select>

                <select
                  value={sortBy}
                  onChange={(e) =>
                    setSortBy(
                      e.target.value as "page" | "score" | "price_asc" | "discount" | "unit"
                    )
                  }
                  className="rounded-xl border border-[#E5DFD3] bg-white px-3 py-2 text-xs font-semibold text-[#181C1A]"
                >
                  <option value="page">Ordre du circulaire</option>
                  <option value="score">⭐ Meilleure note d&apos;aubaine (/10)</option>
                  <option value="price_asc">Prix croissant</option>
                  <option value="unit">
                    {weightUnit === "lb" ? "Meilleur prix / lb" : "Meilleur prix / 100g"}
                  </option>
                  <option value="discount">Plus gros rabais %</option>
                </select>

                {expiredGridCount > 0 && (
                  <button
                    type="button"
                    onClick={() => setShowExpiredGrid((v) => !v)}
                    className={`rounded-xl border px-3 py-2 text-xs font-bold cursor-pointer ${
                      showExpiredGrid
                        ? "border-[#FCA5A5] bg-[#FEE2E2] text-[#991B1B]"
                        : "border-[#E5DFD3] bg-white text-[#535C57]"
                    }`}
                  >
                    {showExpiredGrid
                      ? `Masquer les ${expiredGridCount} offres expirées`
                      : `Voir ${expiredGridCount} offre${expiredGridCount > 1 ? "s" : ""} expirée${expiredGridCount > 1 ? "s" : ""}`}
                  </button>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                {filteredGridItems.map((it) => {
                  const added = isInList(it.id);
                  const watched = isWatched?.(it.name) ?? false;
                  const score10 = itemScores.get(it.id) ?? 5.5;
                  const isHighScore = score10 >= 8.0;
                  const timing = resolveOfferTiming(it);
                  const anatomy = analyzeProductAnatomy(it);

                  return (
                    <div
                      key={it.id}
                      onClick={() => handleInspectFromCanvas(it)}
                      className={`qc-card qc-card-interactive flex flex-col overflow-hidden cursor-pointer bg-white ${
                        timing.isExpired ? "opacity-65" : ""
                      }`}
                    >
                      <div className="qc-keep-light relative flex h-40 items-center justify-center bg-white border-b border-[#EFEAE0] p-4">
                        {it.cutoutImageUrl ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={it.cutoutImageUrl}
                            alt={it.name}
                            loading="lazy"
                            className="max-h-full max-w-full object-contain transition duration-200 hover:scale-105"
                          />
                        ) : (
                          <span className="text-3xl">{getFoodEmoji(it.name, it.aisle)}</span>
                        )}

                        <span
                          className={`absolute top-2 left-2 rounded-lg px-2 py-0.5 font-mono text-[11px] font-extrabold shadow-xs ${
                            isHighScore
                              ? "bg-[#114B3C] text-white"
                              : score10 >= 6.8
                                ? "bg-[#E6F2EE] text-[#114B3C]"
                                : "bg-[#F7F5F0] text-[#535C57] border border-[#E5DFD3]"
                          }`}
                        >
                          {isHighScore ? "🔥 " : ""}
                          {score10.toFixed(1).replace(".", ",")}/10
                        </span>

                        {onToggleWatch && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onToggleWatch(it, defaultFavoriteTarget(it));
                            }}
                            aria-label={watched ? "Déjà suivi" : "Suivre dans Mes Favoris"}
                            className={`absolute top-2 right-2 rounded-lg p-1.5 border transition cursor-pointer ${
                              watched
                                ? "bg-[#FDF4E3] border-[#ECD5A6] text-[#B87A14]"
                                : "bg-white/90 border-[#E5DFD3] text-[#7F8782] hover:text-[#114B3C]"
                            }`}
                          >
                            <Star className={`h-3.5 w-3.5 ${watched ? "fill-current" : ""}`} />
                          </button>
                        )}
                      </div>

                      <div className="p-3.5 flex flex-col flex-1 gap-1.5">
                        <div className="flex flex-wrap items-center justify-between gap-1 text-[10px] font-bold">
                          <span className="text-[#7F8782]">
                            {getAisleEmoji(it.aisle)} {anatomy.brand ?? it.aisle}
                          </span>
                          {(timing.isLimitedDays || timing.isUpcoming || timing.isExpired) && (
                            <span
                              className={`rounded-full px-1.5 py-0.5 ${
                                timing.isExpired
                                  ? "bg-[#FEE2E2] text-[#991B1B]"
                                  : timing.isUpcoming
                                    ? "bg-[#F3E8FF] text-[#6B21A8]"
                                    : "bg-[#FDF4E3] text-[#8F5D0B]"
                              }`}
                            >
                              {timing.shortBadge}
                            </span>
                          )}
                        </div>

                        <h3 className="text-sm font-bold text-[#181C1A] line-clamp-2 leading-snug">
                          {anatomy.cleanName}
                        </h3>

                        {anatomy.formatSummary && (
                          <div className="text-[11px] font-mono font-semibold text-[#535C57]">
                            📦 {anatomy.formatSummary}
                          </div>
                        )}

                        {priceVariantsLabel(it.priceVariants) && (
                          <p className="text-[11px] font-semibold text-[#B87A14]">
                            {priceVariantsLabel(it.priceVariants)}
                          </p>
                        )}

                        <div className="mt-auto pt-1.5 flex flex-wrap items-end justify-between gap-2">
                          <div className="flex flex-wrap gap-1 min-w-0">
                            {anatomy.perContainerBadge && (
                              <span className="inline-block rounded-md bg-[#E6F2EE] px-1.5 py-0.5 font-mono text-[10px] font-extrabold text-[#114B3C]">
                                {anatomy.perContainerBadge}
                              </span>
                            )}
                            {(() => {
                              const badge = formatUnitBadge(it.unitInfo, weightUnit);
                              return badge && badge !== anatomy.perContainerBadge ? (
                                <span className="inline-block rounded-md bg-[#F3FAF7] px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[#114B3C]">
                                  {badge}
                                </span>
                              ) : null;
                            })()}
                          </div>
                          {/* Audit 11 déc. 2026 (C1) : un long prix « 14,88 $ (membre) / 18,88 $ » passe
                              à la ligne au lieu d'être coupé sous le bouton Liste. */}
                          <div className="flex flex-wrap items-center justify-end gap-x-2 gap-y-1 ml-auto min-w-0 max-w-full">
                            <span
                              className={`font-mono font-black text-[#D94E28] tabular-nums text-right leading-tight break-words min-w-0 ${
                                it.priceDisplay.length > 12 ? "text-base" : "text-lg whitespace-nowrap"
                              }`}
                            >
                              {it.priceDisplay}
                            </span>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                if (added) {
                                  onRemoveFromListByFlyerItemId(it.id);
                                } else {
                                  onAddToList(it);
                                }
                              }}
                              className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-bold transition cursor-pointer ${
                                added
                                  ? "bg-[#E6F2EE] text-[#114B3C]"
                                  : "bg-[#114B3C] text-white hover:bg-[#0C392D]"
                              }`}
                            >
                              {added ? <Check className="h-3.5 w-3.5" /> : <Plus className="h-3.5 w-3.5" />}
                              {added ? "Ajouté" : "Liste"}
                            </button>
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* 3. RIGHT DOCKED PANEL (Combo D: Dual-Tab Ma Liste + Inspecteur Produit — Desktop lg+) */}
        {hasRightDockContent && rightDockOpen && (
          <aside className="hidden lg:flex flex-col w-[340px] shrink-0 border-l border-[#E5DFD3] bg-white overflow-hidden">
            {/* Dual Tab Switcher */}
            <div className="p-2 border-b border-[#EFEAE0] bg-[#FAF8F4] shrink-0">
              <div className="grid grid-cols-2 gap-1 rounded-xl border border-[#E5DFD3] bg-[#F1EDE4] p-0.5 text-xs font-extrabold">
                <button
                  type="button"
                  onClick={() => setRightDockTab("list")}
                  className={`inline-flex items-center justify-center gap-1.5 rounded-lg py-1.5 transition cursor-pointer ${
                    rightDockTab === "list"
                      ? "bg-[#114B3C] text-white shadow-xs"
                      : "text-[#535C57] hover:text-[#181C1A]"
                  }`}
                >
                  <ShoppingBasket className="h-3.5 w-3.5" />
                  <span>Ma Liste ({shoppingListCount})</span>
                </button>
                <button
                  type="button"
                  onClick={() => setRightDockTab("inspector")}
                  className={`inline-flex items-center justify-center gap-1.5 rounded-lg py-1.5 transition cursor-pointer ${
                    rightDockTab === "inspector"
                      ? "bg-[#114B3C] text-white shadow-xs"
                      : "text-[#535C57] hover:text-[#181C1A]"
                  }`}
                >
                  <BarChart3 className="h-3.5 w-3.5" />
                  <span>Inspecteur</span>
                  {inspectedItem && rightDockTab !== "inspector" && (
                    <span className="h-2 w-2 rounded-full bg-[#D94E28]" />
                  )}
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto">
              {rightDockTab === "list" && shoppingListNode ? (
                <div className="p-2">{shoppingListNode}</div>
              ) : (
                <FlyerInspectorPanel
                  item={inspectedItem}
                  postalCode={postalCode}
                  priceMatchStore={priceMatchStore}
                  weightUnit={weightUnit}
                  isInList={isInList}
                  isWatched={isWatched ?? (() => false)}
                  onAddToList={onAddToList}
                  onRemoveFromListByFlyerItemId={onRemoveFromListByFlyerItemId}
                  onAddComparableToList={onAddComparableToList}
                  onToggleWatch={onToggleWatch ?? (() => {})}
                  onPeekOffers={onPeekOffers ? peekFromInspector : undefined}
                  onOpenFullModal={onSelectItem}
                  onClearSelection={() => {
                    setInspectedItem(null);
                    setRightDockTab("list");
                  }}
                />
              )}
            </div>
          </aside>
        )}
      </div>

      {/* MOBILE BOTTOM SHEET FOR INSPECTOR & MA LISTE (< lg) */}
      {mobileSheetTab && (
        <div
          className="lg:hidden fixed inset-0 z-50 flex flex-col justify-end bg-black/55 backdrop-blur-[1px]"
          onClick={() => setMobileSheetTab(null)}
        >
          <div
            className="w-full max-h-[82vh] rounded-t-2xl bg-white border-t border-[#E5DFD3] shadow-2xl flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2 px-3 py-2 border-b border-[#EFEAE0] bg-[#FAF8F4]">
              <div className="inline-flex rounded-xl border border-[#E5DFD3] bg-[#F1EDE4] p-0.5 text-xs font-extrabold">
                <button
                  type="button"
                  onClick={() => setMobileSheetTab("inspector")}
                  className={`rounded-lg px-3 py-1 transition ${
                    mobileSheetTab === "inspector" ? "bg-[#114B3C] text-white" : "text-[#535C57]"
                  }`}
                >
                  📊 Inspecteur
                </button>
                {shoppingListNode && (
                  <button
                    type="button"
                    onClick={() => setMobileSheetTab("list")}
                    className={`rounded-lg px-3 py-1 transition ${
                      mobileSheetTab === "list" ? "bg-[#114B3C] text-white" : "text-[#535C57]"
                    }`}
                  >
                    🛒 Ma Liste ({shoppingListCount})
                  </button>
                )}
              </div>
              <button
                type="button"
                onClick={() => setMobileSheetTab(null)}
                aria-label="Fermer le tiroir"
                className="rounded-lg p-1.5 text-[#535C57] hover:bg-[#EFEAE0]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto">
              {mobileSheetTab === "list" && shoppingListNode ? (
                <div className="p-2">{shoppingListNode}</div>
              ) : (
                <FlyerInspectorPanel
                  item={inspectedItem}
                  postalCode={postalCode}
                  priceMatchStore={priceMatchStore}
                  weightUnit={weightUnit}
                  isInList={isInList}
                  isWatched={isWatched ?? (() => false)}
                  onAddToList={onAddToList}
                  onRemoveFromListByFlyerItemId={onRemoveFromListByFlyerItemId}
                  onAddComparableToList={onAddComparableToList}
                  onToggleWatch={onToggleWatch ?? (() => {})}
                  onPeekOffers={onPeekOffers ? peekFromInspector : undefined}
                  onOpenFullModal={(it) => {
                    setMobileSheetTab(null);
                    onSelectItem(it);
                  }}
                />
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
