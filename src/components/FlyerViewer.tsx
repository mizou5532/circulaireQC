"use client";

import { formatQuebecFlyerTitle } from "@/lib/flyer-title";
import { collapsePriceVariants, dedupeFlyerItems, priceVariantsLabel } from "@/lib/dedupe";
import { comparablePriceForSort, unitSortKey } from "@/lib/compare-sort";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  Check,
  ChevronLeft,
  ChevronRight,
  Columns2,
  Eye,
  Heart,
  LayoutGrid,
  Loader2,
  Maximize2,
  Minimize2,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  ShoppingBasket,
  Sparkles,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { getClientCache, setClientCache } from "@/lib/client-cache";
import { estimateQuickDealScore10, normalizeSearchText } from "@/lib/pricing";
import { getAisleEmoji, getBannerTheme, getFoodEmoji } from "@/lib/search-taxonomy";
import type { FlyerDetailResponse, FlyerItem, FlyerSummary, GroceryAisle } from "@/lib/types";
import { computeFlyerFitBox } from "@/lib/flyer-gestures";
import {
  FlyerPageCanvas,
  type FlyerPageCanvasHandle,
  type VisualFilterMode,
} from "./FlyerPageCanvas";

interface FlyerViewerProps {
  flyer: FlyerSummary;
  postalCode: string;
  isFavoriteMerchant: boolean;
  isInList: (flyerItemId: number) => boolean;
  defaultViewMode?: "visual" | "grid";
  defaultQuickCircle?: boolean;
  defaultShowHotspots?: boolean;
  defaultFullscreenBackdrop?: "matched" | "black" | "white";
  onToggleFavoriteMerchant: (flyer: FlyerSummary) => void;
  onClose: () => void;
  onSelectItem: (item: FlyerItem) => void;
  onAddToList: (item: FlyerItem) => void;
  onRemoveFromListByFlyerItemId: (flyerItemId: number) => void;
  onOpenSplitView?: (flyer: FlyerSummary) => void;
  onOpenShoppingList?: () => void;
}

type FullscreenBackdrop = "matched" | "black" | "white";

export function FlyerViewer({
  flyer,
  postalCode,
  isFavoriteMerchant,
  isInList,
  defaultViewMode = "visual",
  defaultQuickCircle = false,
  defaultShowHotspots = true,
  defaultFullscreenBackdrop = "matched",
  onToggleFavoriteMerchant,
  onClose,
  onSelectItem,
  onAddToList,
  onRemoveFromListByFlyerItemId,
  onOpenSplitView,
  onOpenShoppingList,
}: FlyerViewerProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<FlyerPageCanvasHandle | null>(null);
  const inFlyerSearchInputRef = useRef<HTMLInputElement | null>(null);

  const [backdrop, setBackdrop] = useState<FullscreenBackdrop>(defaultFullscreenBackdrop);
  const [pagePopoverOpen, setPagePopoverOpen] = useState(false);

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
    if (defaultViewMode === "grid") return "grid";
    return cachedDetail &&
      (!cachedDetail.flyer.path ||
        !cachedDetail.pages.length ||
        !cachedDetail.flyer.resolutions.length)
      ? "grid"
      : "visual";
  });
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [currentPageIdx, setCurrentPageIdx] = useState(0);
  const [zoom, setZoom] = useState(1);
  const [panOffset, setPanOffset] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [showHotspots, setShowHotspots] = useState(defaultShowHotspots);

  // V3 #1: Quick Circle Mode
  const [quickCircleMode, setQuickCircleMode] = useState(defaultQuickCircle);

  // V3 #2: Visual Deal 8/10+ & Halal Filter
  const [visualFilter, setVisualFilter] = useState<VisualFilterMode>("all");

  // V3 #3: Instant In-Flyer Visual Search with Page Jump
  const [inFlyerSearch, setInFlyerSearch] = useState("");
  const [fullscreenSearchOpen, setFullscreenSearchOpen] = useState(false);
  const [activeMatchIdx, setActiveMatchIdx] = useState(0);

  // Grid filters
  const [searchTerm, setSearchTerm] = useState("");
  const [aisleFilter, setAisleFilter] = useState<GroceryAisle | "Tous">("Tous");
  const [sortBy, setSortBy] = useState<"page" | "score" | "price_asc" | "discount" | "unit">("page");

  const bannerTheme = useMemo(() => getBannerTheme(flyer.merchant), [flyer.merchant]);

  const handleCameraChange = useCallback((nextZoom: number, nextPan: { x: number; y: number }) => {
    setZoom(nextZoom);
    setPanOffset(nextPan);
  }, []);

  const resetCamera = useCallback(() => {
    canvasRef.current?.resetCamera();
    setZoom(1);
    setPanOffset({ x: 0, y: 0 });
  }, []);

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
          setClientCache(fetchKey, data);
          setCacheTick((t) => t + 1);
          if (!data.flyer.path || !data.pages.length || !data.flyer.resolutions.length) {
            setViewMode("grid");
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
  }, [flyer.id, postalCode, fetchKey]);

  // V3.5 (P1-13) : taille réelle disponible mesurée en direct (ResizeObserver) au lieu de 840×680 figés
  const [fitBox, setFitBox] = useState<{ w: number; h: number } | null>(null);
  useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const measure = () => {
      const fs = Boolean(document.fullscreenElement);
      setFitBox(
        computeFlyerFitBox({
          containerW: el.getBoundingClientRect().width,
          viewportW: window.innerWidth,
          viewportH: window.innerHeight,
          isFullscreen: fs,
        })
      );
    };
    const ro = new ResizeObserver(() => measure());
    ro.observe(el);
    window.addEventListener("resize", measure);
    return () => {
      ro.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, []);

  const pageStripRef = useRef<HTMLDivElement | null>(null);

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
      setZoom(1);
      setPanOffset({ x: 0, y: 0 });
      canvasRef.current?.resetCamera();
    };
    document.addEventListener("fullscreenchange", onFsChange);
    return () => document.removeEventListener("fullscreenchange", onFsChange);
  }, []);

  const pages = useMemo(() => detail?.pages ?? [], [detail]);
  const activePage = pages[currentPageIdx] ?? null;

  const hasVisualSupport = Boolean(
    detail && activePage && detail.flyer.path && detail.flyer.resolutions.length
  );

  // Instant 0 ms deal scores for all items in the flyer (#2)
  const itemScores = useMemo(() => {
    const map = new Map<number, number>();
    if (!detail) return map;
    for (const it of detail.items) {
      map.set(it.id, estimateQuickDealScore10(it));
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

  // Count how many items from THIS flyer are currently circled/in the active list (#1)
  const circledCountOnFlyer = useMemo(() => {
    if (!detail) return 0;
    let count = 0;
    for (const it of detail.items) {
      if (isInList(it.id)) count += 1;
    }
    return count;
  }, [detail, isInList]);

  const activePageItemsCount = useMemo(() => {
    if (!detail || !activePage) return 0;
    return detail.items.filter((it) => {
      const cx = (it.left + it.right) / 2;
      return cx >= activePage.left && cx <= activePage.right;
    }).length;
  }, [detail, activePage]);

  // V3 #3: Instant accent-insensitive in-flyer search results
  const inFlyerMatches = useMemo(() => {
    if (!detail) return [];
    const q = normalizeSearchText(inFlyerSearch);
    if (q.length < 2) return [];
    const tokens = q.split(" ").filter(Boolean);
    return detail.items
      .filter((it) => {
        const hay = normalizeSearchText(
          `${it.name} ${it.brand ?? ""} ${it.description ?? ""} ${it.saleStory ?? ""} ${it.aisle}`
        );
        return tokens.every((t) => hay.includes(t));
      })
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
      // V3.5 (P1-13) : le zoom est CONSERVÉ (la nouvelle page s'ouvre alignée en haut)
      setPanOffset({ x: 0, y: 0 });
      const strip = pageStripRef.current;
      const pill = strip?.querySelector<HTMLElement>(`[data-page-idx="${clamped}"]`);
      pill?.scrollIntoView({ block: "nearest", inline: "center", behavior: "smooth" });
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
      const tokens = q.split(" ").filter(Boolean);
      const first = detail.items
        .filter((it) => {
          const hay = normalizeSearchText(
            `${it.name} ${it.brand ?? ""} ${it.description ?? ""} ${it.saleStory ?? ""} ${it.aisle}`
          );
          return tokens.every((t) => hay.includes(t));
        })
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

  // Keyboard shortcuts (Arrows, F fullscreen, +/-/0 zoom, "/" in-flyer search, Escape closes search first!)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const inInput =
        e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement;

      if (e.key === "Escape") {
        if (fullscreenSearchOpen || inFlyerSearch.trim()) {
          e.preventDefault();
          e.stopPropagation();
          setInFlyerSearch("");
          setFullscreenSearchOpen(false);
          if (inInput && e.target instanceof HTMLElement) {
            e.target.blur();
          }
          return;
        }
      }

      if (inInput) return;

      if (e.key === "/" && viewMode === "visual") {
        e.preventDefault();
        if (isFullscreen) {
          setFullscreenSearchOpen(true);
        }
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
    isFullscreen,
    fullscreenSearchOpen,
    inFlyerSearch,
  ]);

  const availableAisles = useMemo(() => {
    if (!detail) return [];
    const set = new Set<GroceryAisle>(detail.items.map((i) => i.aisle));
    return Array.from(set).sort((a, b) => a.localeCompare(b, "fr-CA"));
  }, [detail]);

  // V3.6 (QA 1) : le nombre annoncé = articles uniques réellement listés dans la grille
  // (doublons stricts retirés, variantes de prix regroupées), jamais le brut Flipp.
  const uniqueItemCount = useMemo(
    () => (detail ? collapsePriceVariants(dedupeFlyerItems(detail.items)).length : 0),
    [detail]
  );

  const filteredGridItems = useMemo(() => {
    if (!detail) return [];
    const q = normalizeSearchText(searchTerm);
    const list = detail.items.filter((it) => {
      if (aisleFilter !== "Tous" && it.aisle !== aisleFilter) return false;
      if (visualFilter === "deals8" && (itemScores.get(it.id) ?? 0) < 8.0) return false;
      if (visualFilter === "halal" && !(it.dietaryTags ?? []).includes("halal")) return false;
      if (q) {
        const hay = normalizeSearchText(
          `${it.name} ${it.brand ?? ""} ${it.description ?? ""} ${it.saleStory ?? ""}`
        );
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    // V3.5 (P1-7) : doublons stricts (même nom + même prix + même format) masqués dans la grille ;
    // les zones cliquables du circulaire visuel restent toutes présentes.
    // V3.6 (QA 3) : variantes de prix d'un même article regroupées (« aussi 7,99 $ »).
    return collapsePriceVariants(dedupeFlyerItems(list)).sort((a, b) => {
      if (sortBy === "score") {
        return (itemScores.get(b.id) ?? 0) - (itemScores.get(a.id) ?? 0);
      }
      if (sortBy === "price_asc") {
        const pa = comparablePriceForSort(a);
        const pb = comparablePriceForSort(b);
        if (pa === null && pb === null) return 0;
        if (pa === null) return 1;
        if (pb === null) return -1;
        return pa - pb;
      }
      if (sortBy === "discount") {
        return (b.discountPercent ?? 0) - (a.discountPercent ?? 0);
      }
      if (sortBy === "unit") {
        // V3.5 (P0-2) : jamais de $/100g, $/100ml et $/unité mélangés sur la même échelle
        const ua = unitSortKey(a.unitInfo);
        const ub = unitSortKey(b.unitInfo);
        if (ua.rank !== ub.rank) return ua.rank - ub.rank;
        if (ua.value !== ub.value) return ua.value - ub.value;
        return (a.pageNumber ?? 1) - (b.pageNumber ?? 1);
      }
      return (a.pageNumber ?? 1) - (b.pageNumber ?? 1);
    });
  }, [detail, searchTerm, aisleFilter, sortBy, visualFilter, itemScores]);

  const canvasBackgroundStyle = useMemo(() => {
    if (backdrop === "black") return { background: "#070708" };
    if (backdrop === "white") return { background: "#F5F5F3" };
    return { background: bannerTheme.fullscreenBg };
  }, [backdrop, bannerTheme.fullscreenBg]);

  const isLightBackdrop = backdrop === "white";

  return (
    <div
      ref={containerRef}
      style={isFullscreen && viewMode === "visual" ? canvasBackgroundStyle : undefined}
      className={`relative flex flex-col ${
        isFullscreen
          ? "fixed inset-0 z-50 h-screen w-screen overflow-hidden"
          : "min-h-[80vh] rounded-2xl border border-[#E5DFD3] bg-[#F7F5F0] overflow-hidden"
      }`}
    >
      {/* NORMAL MODE TOP TOOLBAR (Hidden in immersive Fullscreen Visual mode!) */}
      {!(isFullscreen && viewMode === "visual") && (
        <div className="sticky top-0 z-20 flex flex-col border-b border-[#E5DFD3] bg-white shadow-xs">
          {/* Primary Row */}
          <div className="flex flex-wrap items-center justify-between gap-2 px-3 sm:px-5 py-2.5">
            <div className="flex items-center gap-2.5 min-w-0">
              <button
                onClick={onClose}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[#E5DFD3] bg-[#F7F5F0] px-2.5 py-1.5 text-xs font-bold text-[#181C1A] hover:bg-[#EFEAE0] cursor-pointer"
              >
                <ArrowLeft className="h-4 w-4" />
                <span className="hidden sm:inline">Bannières</span>
              </button>

              {flyer.merchantLogo && (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={flyer.merchantLogo}
                  alt={flyer.merchant}
                  className="h-8 w-8 rounded-lg object-contain border border-[#EFEAE0] bg-white p-0.5 shrink-0"
                />
              )}

              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <h2 className="font-extrabold text-sm sm:text-base text-[#181C1A] truncate">
                    {flyer.merchant}
                  </h2>
                  <button
                    onClick={() => onToggleFavoriteMerchant(flyer)}
                    aria-pressed={isFavoriteMerchant}
                    aria-label={isFavoriteMerchant ? "Retirer des magasins favoris" : "Ajouter aux magasins favoris"}
                    className={`rounded-full p-1 transition cursor-pointer ${
                      isFavoriteMerchant
                        ? "text-[#D94E28] bg-[#FCECE7]"
                        : "text-[#7F8782] hover:bg-[#EFEAE0]"
                    }`}
                    title={
                      isFavoriteMerchant
                        ? "Retirer des magasins favoris"
                        : "Ajouter aux magasins favoris"
                    }
                  >
                    <Heart className={`h-4 w-4 ${isFavoriteMerchant ? "fill-current" : ""}`} />
                  </button>
                </div>
                <div className="text-[11px] text-[#535C57] truncate">
                  {formatQuebecFlyerTitle(flyer.name)} · {detail ? `${uniqueItemCount} articles` : "Chargement…"}
                </div>
              </div>
            </div>

            {/* Mode toggle + Quick Circle + Split + Zoom + Fullscreen */}
            <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
              <div className="inline-flex rounded-xl bg-[#F7F5F0] p-0.5 border border-[#E5DFD3]">
                <button
                  onClick={() => setViewMode("visual")}
                  disabled={!hasVisualSupport && !loading}
                  className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-bold transition cursor-pointer disabled:opacity-40 ${
                    viewMode === "visual"
                      ? "bg-[#114B3C] text-white"
                      : "text-[#535C57] hover:text-[#181C1A]"
                  }`}
                >
                  <Eye className="h-3.5 w-3.5" />
                  Circulaire
                </button>
                <button
                  onClick={() => setViewMode("grid")}
                  className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-bold transition cursor-pointer ${
                    viewMode === "grid"
                      ? "bg-[#114B3C] text-white"
                      : "text-[#535C57] hover:text-[#181C1A]"
                  }`}
                >
                  <LayoutGrid className="h-3.5 w-3.5" />
                  Grille & Prix
                </button>
              </div>

              {viewMode === "visual" && (
                <button
                  type="button"
                  onClick={() => setQuickCircleMode((v) => !v)}
                  className={`inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-xs font-extrabold transition cursor-pointer ${
                    quickCircleMode
                      ? "border-[#114B3C] bg-[#114B3C] text-white shadow-xs"
                      : "border-[#E5DFD3] bg-[#FAF8F4] text-[#181C1A] hover:border-[#114B3C]"
                  }`}
                  title="1 clic sur un produit l'encercle et l'ajoute ou le retire de ta liste sans ouvrir la fiche"
                >
                  <Pencil className="h-3.5 w-3.5" />
                  <span>Encerclage rapide</span>
                  {quickCircleMode && (
                    <span className="rounded-full bg-white/20 px-1.5 text-[10px]">ON</span>
                  )}
                </button>
              )}

              {onOpenSplitView && (
                <button
                  type="button"
                  onClick={() => onOpenSplitView(flyer)}
                  className="hidden lg:inline-flex items-center gap-1.5 rounded-xl border border-[#114B3C]/30 bg-[#F3FAF7] px-2.5 py-1.5 text-xs font-bold text-[#114B3C] hover:bg-[#114B3C] hover:text-white transition cursor-pointer"
                  title="Comparer 2 circulaires côte à côte sur grand écran"
                >
                  <Columns2 className="h-3.5 w-3.5" />
                  Comparer 2 circulaires
                </button>
              )}

              {viewMode === "visual" && (
                <div className="flex items-center gap-1 rounded-xl border border-[#E5DFD3] bg-[#F7F5F0] px-1.5 py-0.5">
                  <button
                    onClick={() => canvasRef.current?.zoomBy(-0.25)}
                    className="rounded-lg p-1 text-[#535C57] hover:bg-white hover:text-[#181C1A] cursor-pointer"
                    title="Dézoomer (-)"
                    aria-label="Dézoomer"
                  >
                    <ZoomOut className="h-4 w-4" />
                  </button>
                  <span
                    className="min-w-[2.75rem] text-center font-mono text-xs font-bold text-[#181C1A]"
                    aria-live="polite"
                    title="Niveau de zoom actuel"
                  >
                    {Math.round(zoom * 100)} %
                  </span>
                  <button
                    onClick={() => canvasRef.current?.zoomBy(0.25)}
                    className="rounded-lg p-1 text-[#535C57] hover:bg-white hover:text-[#181C1A] cursor-pointer"
                    title="Zoomer (+)"
                    aria-label="Zoomer"
                  >
                    <ZoomIn className="h-4 w-4" />
                  </button>
                  {/* V3.5 (A5) : bouton dédié distinct de l'indicateur de pourcentage */}
                  {Math.abs(zoom - 1) > 0.01 && (
                    <button
                      onClick={resetCamera}
                      className="rounded-lg px-1.5 py-0.5 font-mono text-[11px] font-bold text-[#114B3C] hover:bg-white cursor-pointer whitespace-nowrap"
                      title="Revenir à 100 % (touche 0)"
                      aria-label="Revenir au zoom 100 %"
                    >
                      ↺ 100 %
                    </button>
                  )}
                </div>
              )}

              {viewMode === "visual" && (
                <button
                  onClick={() => setShowHotspots((v) => !v)}
                  className={`hidden sm:inline-flex items-center gap-1 rounded-xl border px-2.5 py-1.5 text-xs font-semibold cursor-pointer ${
                    showHotspots
                      ? "border-[#114B3C]/30 bg-[#E6F2EE] text-[#114B3C]"
                      : "border-[#E5DFD3] bg-white text-[#535C57]"
                  }`}
                  title="Afficher ou masquer les zones cliquables sur les produits"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  Zones prix
                </button>
              )}

              <button
                onClick={toggleFullscreen}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#181C1A] px-3 py-1.5 text-xs font-bold text-white hover:bg-[#114B3C] transition cursor-pointer"
                title="Mode plein écran (touche F)"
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
            </div>
          </div>

          {/* V3 #2 & #3 Sub-Toolbar: Visual Filter Pills (Tous / Aubaines 8/10+ / Halal) + Instant In-Flyer Search */}
          {detail && viewMode === "visual" && (
            <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center justify-between gap-2 border-t border-[#EFEAE0] bg-[#FAF8F4] px-3 sm:px-5 py-2">
              <div className="flex flex-wrap items-center gap-1.5">
                {(
                  [
                    { id: "all", label: "Tous" },
                    { id: "deals8", label: `🔥 Aubaines 8/10+ (${deal8Count})` },
                    { id: "halal", label: `🌙 Halal (${halalCount})` },
                  ] as Array<{ id: VisualFilterMode; label: string }>
                ).map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setVisualFilter(f.id)}
                    className={`rounded-full px-3 py-1 text-xs font-bold transition cursor-pointer ${
                      visualFilter === f.id
                        ? f.id === "deals8"
                          ? "bg-[#B87A14] text-white shadow-xs"
                          : "bg-[#114B3C] text-white shadow-xs"
                        : "bg-white border border-[#E5DFD3] text-[#535C57] hover:border-[#114B3C] hover:text-[#181C1A]"
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>

              {/* #3 Instant In-Flyer Search Bar */}
              {/* V3.5 (A1) : recherche sur sa propre ligne pleine largeur sur mobile */}
              <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto sm:flex-initial justify-end">
                <div className="relative w-full sm:w-64 min-w-0">
                  <Search className="absolute left-2.5 top-2 h-3.5 w-3.5 text-[#7F8782]" />
                  <input
                    ref={inFlyerSearchInputRef}
                    type="text"
                    value={inFlyerSearch}
                    onChange={(e) => handleInFlyerSearchChange(e.target.value)}
                    placeholder="Chercher dans ce circulaire… (/)"
                    className="w-full rounded-xl border border-[#D5CEC0] bg-white py-1.5 pl-8 pr-7 text-xs font-medium text-[#181C1A] placeholder:text-[#7F8782] focus:border-[#114B3C] focus:outline-none"
                  />
                  {inFlyerSearch && (
                    <button
                      type="button"
                      onClick={() => setInFlyerSearch("")}
                      className="absolute right-2 top-1.5 text-[#7F8782] hover:text-[#181C1A] cursor-pointer"
                      aria-label="Effacer la recherche"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>

                {inFlyerSearch.trim().length >= 2 && (
                  <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-[#ECD5A6] bg-[#FDF4E3] px-2.5 py-1 text-[11px] font-bold text-[#8F5D0B]">
                    {inFlyerMatches.length === 0 ? (
                      <span>Aucun résultat</span>
                    ) : (
                      <>
                        <span>
                          {inFlyerMatches.length} résultat{inFlyerMatches.length > 1 ? "s" : ""} ·{" "}
                          {safeMatchIdx + 1}/{inFlyerMatches.length}
                        </span>
                        <div className="flex items-center gap-0.5">
                          {matchedPages.slice(0, 5).map((pg) => (
                            <button
                              key={pg}
                              type="button"
                              onClick={() => {
                                const idx = inFlyerMatches.findIndex(
                                  (m) => (m.pageNumber ?? 1) === pg
                                );
                                if (idx >= 0) jumpToMatch(idx);
                              }}
                              className={`rounded px-1.5 py-0.5 text-[10px] font-extrabold cursor-pointer ${
                                activePage?.page === pg
                                  ? "bg-[#B87A14] text-white"
                                  : "bg-white text-[#8F5D0B] hover:bg-[#B87A14]/15"
                              }`}
                            >
                              P.{pg}
                            </button>
                          ))}
                        </div>
                        <button
                          aria-label="Résultat précédent"
                          type="button"
                          onClick={() => jumpToMatch(safeMatchIdx - 1)}
                          className="rounded bg-white px-1.5 py-0.5 text-[#181C1A] hover:bg-[#EFEAE0] cursor-pointer"
                          title="Résultat précédent"
                        >
                          ◀
                        </button>
                        <button
                          aria-label="Résultat suivant"
                          type="button"
                          onClick={() => jumpToMatch(safeMatchIdx + 1)}
                          className="rounded bg-white px-1.5 py-0.5 text-[#181C1A] hover:bg-[#EFEAE0] cursor-pointer"
                          title="Résultat suivant"
                        >
                          ▶
                        </button>
                      </>
                    )}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Main Content */}
      {loading ? (
        <div className="flex flex-1 flex-col items-center justify-center py-24 gap-3 text-[#535C57]">
          <Loader2 className="h-7 w-7 animate-spin text-[#114B3C]" />
          <p className="text-sm font-medium">Chargement du circulaire HD {flyer.merchant}…</p>
        </div>
      ) : error ? (
        <div className="flex flex-1 flex-col items-center justify-center py-20 px-4 text-center">
          <p className="text-sm font-semibold text-[#D94E28]">{error}</p>
          <button
            onClick={onClose}
            className="mt-4 rounded-xl bg-[#114B3C] px-4 py-2 text-xs font-bold text-white cursor-pointer"
          >
            Retour aux bannières
          </button>
        </div>
      ) : viewMode === "visual" && detail && activePage && hasVisualSupport ? (
        <div className="relative flex flex-1 flex-col overflow-hidden">
          {/* NORMAL MODE PAGE BAR (Hidden in immersive Fullscreen!) */}
          {!isFullscreen && pages.length > 1 && (
            <div className="flex items-center justify-between gap-2 border-b border-[#E5DFD3] bg-white px-3 sm:px-5 py-2">
              <button
                onClick={() => goToPage(currentPageIdx - 1)}
                disabled={currentPageIdx === 0}
                className="inline-flex items-center gap-1 rounded-lg border border-[#E5DFD3] bg-[#FAF8F4] px-2.5 py-1.5 text-xs font-bold text-[#181C1A] disabled:opacity-40 hover:bg-[#EFEAE0] cursor-pointer shrink-0"
              >
                <ChevronLeft className="h-4 w-4" />
                <span className="hidden sm:inline">Précédente</span>
              </button>

              {/* V3.5 (A4) : « Page X / Y » + dégradé indiquant le défilement horizontal */}
              <span className="shrink-0 font-mono text-[11px] font-bold text-[#535C57] sm:hidden">
                {currentPageIdx + 1} / {pages.length}
              </span>
              <div className="relative min-w-0 flex-1">
              <div
                ref={pageStripRef}
                className="flex items-center gap-1 overflow-x-auto py-0.5 min-w-0 pr-6 scroll-smooth"
                aria-label={`Page ${currentPageIdx + 1} sur ${pages.length}`}
              >
                {pages.map((p, idx) => {
                  const hasMatchOnPage = matchedPages.includes(p.page);
                  return (
                    <button
                      key={p.id}
                      data-page-idx={idx}
                      aria-current={idx === currentPageIdx ? "page" : undefined}
                      onClick={() => goToPage(idx)}
                      className={`shrink-0 rounded-lg px-2.5 py-1 text-xs font-bold transition cursor-pointer ${
                        idx === currentPageIdx
                          ? "bg-[#114B3C] text-white shadow-xs"
                          : hasMatchOnPage
                            ? "bg-[#FDF4E3] border border-[#B87A14] text-[#8F5D0B]"
                            : "bg-white border border-[#E5DFD3] text-[#535C57] hover:bg-[#EFEAE0]"
                      }`}
                    >
                      P.{p.page}
                      {hasMatchOnPage ? " •" : ""}
                    </button>
                  );
                })}
              </div>
              {pages.length > 6 && (
                <div className="pointer-events-none absolute inset-y-0 right-0 w-8 bg-gradient-to-l from-white to-transparent" />
              )}
              </div>

              <button
                onClick={() => goToPage(currentPageIdx + 1)}
                disabled={currentPageIdx >= pages.length - 1}
                className="inline-flex items-center gap-1 rounded-lg border border-[#E5DFD3] bg-[#FAF8F4] px-2.5 py-1.5 text-xs font-bold text-[#181C1A] disabled:opacity-40 hover:bg-[#EFEAE0] cursor-pointer shrink-0"
              >
                <span className="hidden sm:inline">Suivante</span>
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>
          )}

          {/* FULLSCREEN FLOATING ULTRA-DISCREET TOP GLASS PILL (with #1 Quick Circle, #2 Filters, #3 Search) */}
          {isFullscreen && (
            <div className="pointer-events-none absolute top-3 inset-x-3 z-30 flex flex-wrap items-center justify-between gap-2">
              <div
                className={`pointer-events-auto inline-flex items-center gap-2 rounded-full px-3 py-1.5 backdrop-blur-md transition opacity-85 hover:opacity-100 shadow-lg ${
                  isLightBackdrop
                    ? "bg-black/80 text-white border border-black/10"
                    : "bg-black/60 text-white border border-white/15"
                }`}
              >
                {flyer.merchantLogo && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={flyer.merchantLogo}
                    alt={flyer.merchant}
                    className="h-5 w-5 rounded bg-white p-0.5 object-contain"
                  />
                )}
                <span className="text-xs font-extrabold">{flyer.merchant}</span>
                <span className="rounded bg-white/15 px-1.5 py-0.5 font-mono text-[9px] font-bold text-[#A7E5CE]">
                  HD
                </span>
                <button
                  aria-label="Favori"
                  type="button"
                  onClick={() => onToggleFavoriteMerchant(flyer)}
                  className={`rounded-full p-0.5 transition cursor-pointer ${
                    isFavoriteMerchant ? "text-[#FF6B4A]" : "text-white/60 hover:text-white"
                  }`}
                  title="Favori"
                >
                  <Heart className={`h-3.5 w-3.5 ${isFavoriteMerchant ? "fill-current" : ""}`} />
                </button>

                <span className="h-3.5 w-px bg-white/20" />

                {/* #1 Fullscreen Quick Circle Toggle */}
                <button
                  type="button"
                  onClick={() => setQuickCircleMode((v) => !v)}
                  className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-extrabold transition cursor-pointer ${
                    quickCircleMode
                      ? "bg-[#114B3C] text-white ring-1 ring-[#A7E5CE]"
                      : "bg-white/10 text-white/80 hover:bg-white/20 hover:text-white"
                  }`}
                  title="Encerclage rapide (1 clic = ajouté à la liste)"
                >
                  <Pencil className="h-3 w-3" />
                  Encercler {quickCircleMode ? "ON" : ""}
                </button>

                {/* #2 Fullscreen Visual Filters */}
                <div className="hidden md:inline-flex items-center gap-0.5 rounded-full bg-white/10 p-0.5">
                  {(
                    [
                      { id: "all", label: "Tous" },
                      { id: "deals8", label: "🔥 8/10+" },
                      { id: "halal", label: "🌙 Halal" },
                    ] as Array<{ id: VisualFilterMode; label: string }>
                  ).map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => setVisualFilter(f.id)}
                      className={`rounded-full px-2 py-0.5 text-[10px] font-bold transition cursor-pointer ${
                        visualFilter === f.id
                          ? f.id === "deals8"
                            ? "bg-[#B87A14] text-white"
                            : "bg-[#114B3C] text-white"
                          : "text-white/75 hover:text-white"
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>
              </div>

              <div
                className={`pointer-events-auto flex items-center gap-1 rounded-full px-2 py-1 backdrop-blur-md transition opacity-85 hover:opacity-100 shadow-lg ${
                  isLightBackdrop
                    ? "bg-black/80 text-white border border-black/10"
                    : "bg-black/60 text-white border border-white/15"
                }`}
              >
                {/* #3 Fullscreen Search Toggle */}
                <button
                  aria-label="Chercher dans ce circulaire (touche /)"
                  type="button"
                  onClick={() => {
                    setFullscreenSearchOpen((v) => !v);
                    setTimeout(() => inFlyerSearchInputRef.current?.focus(), 30);
                  }}
                  className={`rounded-full p-1.5 transition cursor-pointer ${
                    fullscreenSearchOpen || inFlyerSearch
                      ? "bg-[#B87A14] text-white"
                      : "text-white/80 hover:bg-white/15 hover:text-white"
                  }`}
                  title="Chercher dans ce circulaire (touche /)"
                >
                  <Search className="h-3.5 w-3.5" />
                </button>

                <button
                  aria-label="Dézoomer (pincer ou touche -)"
                  type="button"
                  onClick={() => canvasRef.current?.zoomBy(-0.25)}
                  className="rounded-full p-1.5 text-white/80 hover:bg-white/15 hover:text-white cursor-pointer"
                  title="Dézoomer (pincer ou touche -)"
                >
                  <ZoomOut className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={resetCamera}
                  className="px-1.5 font-mono text-[11px] font-bold text-white/90 hover:text-white cursor-pointer whitespace-nowrap"
                  title={
                    Math.abs(zoom - 1) > 0.01
                      ? `Zoom actuel ${Math.round(zoom * 100)} % — toucher pour revenir à 100 % (touche 0)`
                      : "Zoom actuel 100 %"
                  }
                  aria-label={
                    Math.abs(zoom - 1) > 0.01
                      ? `Zoom actuel ${Math.round(zoom * 100)} %. Revenir à 100 %`
                      : "Zoom actuel 100 %"
                  }
                >
                  {Math.abs(zoom - 1) > 0.01 ? "↺ " : ""}
                  {Math.round(zoom * 100)} %
                </button>
                <button
                  aria-label="Zoomer (pincer ou touche +)"
                  type="button"
                  onClick={() => canvasRef.current?.zoomBy(0.25)}
                  className="rounded-full p-1.5 text-white/80 hover:bg-white/15 hover:text-white cursor-pointer"
                  title="Zoomer (pincer ou touche +)"
                >
                  <ZoomIn className="h-3.5 w-3.5" />
                </button>
                {(zoom !== 1 || panOffset.x !== 0 || panOffset.y !== 0) && (
                  <button
                    aria-label="Recentrer"
                    type="button"
                    onClick={resetCamera}
                    className="rounded-full p-1.5 text-white/80 hover:bg-white/15 hover:text-white cursor-pointer"
                    title="Recentrer"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                  </button>
                )}

                <span className="mx-1 h-4 w-px bg-white/20" />

                {/* 3-dot Backdrop Switcher: Assorti / Noir / Blanc */}
                <div className="flex items-center gap-1 px-1" title="Couleur de fond plein écran">
                  <button
                    type="button"
                    onClick={() => setBackdrop("matched")}
                    className={`h-4 w-4 rounded-full border transition cursor-pointer ${
                      backdrop === "matched"
                        ? "ring-2 ring-white scale-110 border-white"
                        : "border-white/40 opacity-70 hover:opacity-100"
                    }`}
                    style={{
                      background: `linear-gradient(135deg, ${bannerTheme.bgFrom}, ${bannerTheme.bgTo})`,
                    }}
                    title={`Fond assorti à ${flyer.merchant}`}
                  />
                  <button
                    type="button"
                    onClick={() => setBackdrop("black")}
                    className={`h-4 w-4 rounded-full bg-[#09090B] border transition cursor-pointer ${
                      backdrop === "black"
                        ? "ring-2 ring-white scale-110 border-white"
                        : "border-white/40 opacity-70 hover:opacity-100"
                    }`}
                    title="Fond noir pur"
                  />
                  <button
                    type="button"
                    onClick={() => setBackdrop("white")}
                    className={`h-4 w-4 rounded-full bg-[#F5F5F3] border transition cursor-pointer ${
                      backdrop === "white"
                        ? "ring-2 ring-[#FFD100] scale-110 border-white"
                        : "border-white/40 opacity-70 hover:opacity-100"
                    }`}
                    title="Fond blanc pur"
                  />
                </div>

                <span className="mx-1 h-4 w-px bg-white/20" />

                <button
                  type="button"
                  onClick={() => setShowHotspots((v) => !v)}
                  className={`rounded-full px-2 py-1 text-[11px] font-bold transition cursor-pointer ${
                    showHotspots ? "bg-[#114B3C] text-white" : "text-white/70 hover:text-white"
                  }`}
                  title="Zones produits cliquables"
                >
                  Zones
                </button>

                <button
                  aria-label="Vue Grille & Prix"
                  type="button"
                  onClick={() => setViewMode("grid")}
                  className="rounded-full p-1.5 text-white/80 hover:bg-white/15 hover:text-white cursor-pointer"
                  title="Vue Grille & Prix"
                >
                  <LayoutGrid className="h-3.5 w-3.5" />
                </button>

                <button
                  type="button"
                  onClick={toggleFullscreen}
                  className="inline-flex items-center gap-1 rounded-full bg-white/15 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-[#D94E28] transition cursor-pointer"
                  title="Quitter le plein écran (Échap / F)"
                >
                  <Minimize2 className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">Quitter</span>
                </button>
              </div>
            </div>
          )}

          {/* FULLSCREEN FLOATING IN-FLYER SEARCH BAR (#3) */}
          {isFullscreen && fullscreenSearchOpen && (
            <div className="pointer-events-none absolute top-14 inset-x-0 z-30 flex justify-center px-3">
              <div className="pointer-events-auto flex flex-wrap items-center gap-2 rounded-2xl bg-black/85 border border-white/20 px-3 py-2 text-white backdrop-blur-md shadow-2xl max-w-[92vw]">
                <Search className="h-4 w-4 text-[#FFD100] shrink-0" />
                <input
                  ref={inFlyerSearchInputRef}
                  type="text"
                  value={inFlyerSearch}
                  onChange={(e) => handleInFlyerSearchChange(e.target.value)}
                  placeholder="Chercher dans ce circulaire (ex. saumon, beurre)…"
                  className="w-52 sm:w-64 bg-transparent text-xs font-semibold text-white placeholder:text-white/50 focus:outline-none"
                />
                {inFlyerSearch.trim().length >= 2 && (
                  <div className="flex items-center gap-1.5 text-[11px] font-bold">
                    <span className="text-[#FFD100]">
                      {inFlyerMatches.length === 0
                        ? "0 résultat"
                        : `${safeMatchIdx + 1}/${inFlyerMatches.length} (P.${matchedPages.join(", ")})`}
                    </span>
                    {inFlyerMatches.length > 0 && (
                      <>
                        <button
                          type="button"
                          onClick={() => jumpToMatch(safeMatchIdx - 1)}
                          aria-label="Résultat précédent"
                          className="rounded bg-white/15 px-1.5 py-0.5 hover:bg-white/30 cursor-pointer"
                        >
                          ◀
                        </button>
                        <button
                          type="button"
                          onClick={() => jumpToMatch(safeMatchIdx + 1)}
                          aria-label="Résultat suivant"
                          className="rounded bg-white/15 px-1.5 py-0.5 hover:bg-white/30 cursor-pointer"
                        >
                          ▶
                        </button>
                      </>
                    )}
                  </div>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setInFlyerSearch("");
                    setFullscreenSearchOpen(false);
                  }}
                  className="rounded-full p-1 text-white/70 hover:bg-white/15 hover:text-white cursor-pointer"
                  aria-label="Fermer la recherche"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          )}

          {/* FULLSCREEN FLOATING SIDE PAGE ARROWS */}
          {isFullscreen && pages.length > 1 && (
            <>
              <button
                type="button"
                onClick={() => goToPage(currentPageIdx - 1)}
                disabled={currentPageIdx === 0}
                className={`absolute left-3 top-1/2 -translate-y-1/2 z-30 flex h-11 w-11 items-center justify-center rounded-full backdrop-blur-md transition cursor-pointer disabled:opacity-20 ${
                  isLightBackdrop
                    ? "bg-black/70 text-white hover:bg-black"
                    : "bg-black/45 text-white/85 border border-white/15 hover:bg-black/80 hover:text-white"
                }`}
                aria-label="Page précédente"
              >
                <ChevronLeft className="h-6 w-6" />
              </button>
              <button
                type="button"
                onClick={() => goToPage(currentPageIdx + 1)}
                disabled={currentPageIdx >= pages.length - 1}
                className={`absolute right-3 top-1/2 -translate-y-1/2 z-30 flex h-11 w-11 items-center justify-center rounded-full backdrop-blur-md transition cursor-pointer disabled:opacity-20 ${
                  isLightBackdrop
                    ? "bg-black/70 text-white hover:bg-black"
                    : "bg-black/45 text-white/85 border border-white/15 hover:bg-black/80 hover:text-white"
                }`}
                aria-label="Page suivante"
              >
                <ChevronRight className="h-6 w-6" />
              </button>
            </>
          )}

          {/* REUSABLE ULTRA-HD NATIVE TMS CANVAS (#4 refactor + #1/#2/#3) */}
          <FlyerPageCanvas
            key={`${detail.flyer.id}-${activePage.id}-${isFullscreen ? "fs" : "norm"}`}
            ref={canvasRef}
            detail={detail}
            activePage={activePage}
            baseFitW={fitBox?.w ?? (isFullscreen ? 1120 : 840)}
            baseFitH={fitBox?.h ?? (isFullscreen ? 840 : 680)}
            initialZoom={zoom}
            prefetchPage={pages[currentPageIdx + 1] ?? null}
            backgroundStyle={canvasBackgroundStyle}
            isFullscreen={isFullscreen}
            showHotspots={showHotspots}
            quickCircleMode={quickCircleMode}
            visualFilter={visualFilter}
            itemScores={itemScores}
            matchedItemIds={matchedItemIds}
            focusedMatchItemId={focusedMatchItem?.id ?? null}
            isInList={isInList}
            onSelectItem={onSelectItem}
            onAddToList={onAddToList}
            onRemoveFromListByFlyerItemId={onRemoveFromListByFlyerItemId}
            onZoomChange={handleCameraChange}
          />

          {/* V3.6 (QA 5 — A5) : page agrandie → bords en dégradé + indice de déplacement, pour que
              la partie coupée à droite (prix, titres) ne passe plus inaperçue sur téléphone. */}
          {zoom > 1.01 && (
            <>
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-y-0 left-0 z-20 w-6 bg-gradient-to-r from-black/25 to-transparent"
              />
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-y-0 right-0 z-20 w-6 bg-gradient-to-l from-black/25 to-transparent"
              />
              <div className="pointer-events-none absolute left-1/2 top-2 z-30 -translate-x-1/2">
                <span className="inline-flex items-center gap-1 whitespace-nowrap rounded-full bg-black/65 px-2.5 py-1 text-[11px] font-bold text-white shadow">
                  ↔ Page agrandie à {Math.round(zoom * 100)} % : glisse pour voir les côtés
                </span>
              </div>
            </>
          )}

          {/* #1 FLOATING CIRCLED COUNTER PILL (visible whenever quickCircleMode is ON or items circled on this flyer) */}
          {(quickCircleMode || circledCountOnFlyer > 0) && (
            <div
              className={`pointer-events-none absolute ${
                isFullscreen ? "bottom-14" : "bottom-12"
              } right-4 z-30 flex justify-end`}
            >
              <button
                type="button"
                onClick={() => {
                  if (isFullscreen && document.fullscreenElement) {
                    document.exitFullscreen().catch(() => {});
                  }
                  onOpenShoppingList?.();
                }}
                className="pointer-events-auto inline-flex items-center gap-2 rounded-full bg-[#114B3C] px-3.5 py-2 text-xs font-extrabold text-white shadow-xl border border-white/20 hover:bg-[#0C392D] transition cursor-pointer"
              >
                <ShoppingBasket className="h-4 w-4 text-[#A7E5CE]" />
                <span>
                  {circledCountOnFlyer} article{circledCountOnFlyer > 1 ? "s" : ""} encerclé
                  {circledCountOnFlyer > 1 ? "s" : ""} sur ce circulaire
                </span>
              </button>
            </div>
          )}

          {/* FULLSCREEN FLOATING BOTTOM COMPACT PAGE PILL */}
          {isFullscreen && (
            <div className="pointer-events-none absolute bottom-3 inset-x-0 z-30 flex flex-col items-center gap-2">
              {pagePopoverOpen && pages.length > 1 && (
                <div className="pointer-events-auto max-w-[90vw] rounded-2xl bg-black/80 border border-white/15 p-2 backdrop-blur-md shadow-2xl flex flex-wrap justify-center gap-1">
                  {pages.map((p, idx) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => goToPage(idx)}
                      className={`rounded-lg px-2.5 py-1 text-xs font-bold transition cursor-pointer ${
                        idx === currentPageIdx
                          ? "bg-[#114B3C] text-white"
                          : "bg-white/10 text-white/80 hover:bg-white/25 hover:text-white"
                      }`}
                    >
                      P.{p.page}
                    </button>
                  ))}
                </div>
              )}

              <div
                className={`pointer-events-auto inline-flex items-center gap-3 rounded-full px-3.5 py-1.5 text-[11px] backdrop-blur-md transition opacity-80 hover:opacity-100 shadow-lg ${
                  isLightBackdrop
                    ? "bg-black/80 text-white"
                    : "bg-black/55 text-white border border-white/15"
                }`}
              >
                <button
                  type="button"
                  onClick={() => setPagePopoverOpen((v) => !v)}
                  className="font-extrabold hover:text-[#FFD100] transition cursor-pointer"
                >
                  Page {activePage?.page ?? 1} / {pages.length} ▾
                </button>
                <span className="h-3 w-px bg-white/25" />
                <span className="text-white/75 hidden sm:inline">
                  {quickCircleMode
                    ? "Mode Encerclage : 1 clic = ajoute/retire · Pincer = Zoom · 2 doigts = Déplacer · F quitter"
                    : "Pincer (ou Ctrl+molette) = Zoom HD · 2 doigts / Glisser = Déplacer · / = Chercher"}
                </span>
              </div>
            </div>
          )}

          {/* NORMAL MODE COMPACT BOTTOM STATUS STRIP */}
          {!isFullscreen && (
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#E5DFD3] bg-white px-4 py-2 text-xs text-[#535C57]">
              <span>
                <strong>
                  Page {activePage?.page ?? 1} / {pages.length}
                </strong>{" "}
                · {activePageItemsCount} produits cliquables —{" "}
                {quickCircleMode ? (
                  <strong className="text-[#114B3C]">
                    Encerclage rapide actif : 1 clic ajoute/retire de ta liste (bouton « Fiche » au
                    survol)
                  </strong>
                ) : (
                  <>
                    survole un aliment pour le détourer et clique pour voir ses{" "}
                    <strong>stats & prix concurrents</strong>.
                  </>
                )}
              </span>
              <span className="hidden sm:inline font-mono text-[11px] text-[#7F8782]">
                Pincer zoom HD · 2 doigts déplacer · / chercher · F plein écran
              </span>
            </div>
          )}
        </div>
      ) : (
        /* Grid & Prices Mode — Large Product Images + Deal Score /10 Sort (#2) */
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4 bg-[#F7F5F0]">
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="absolute left-3 top-2.5 h-4 w-4 text-[#7F8782]" />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder={`Chercher dans ${flyer.merchant} (ex. poulet, fromage, café)…`}
                className="w-full rounded-xl border border-[#E5DFD3] bg-white py-2 pl-9 pr-3 text-sm focus:border-[#114B3C] focus:outline-none"
              />
            </div>

            {/* #2 Quick filter pills in Grid view too */}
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
              <option value="unit">Meilleur prix / 100g</option>
              <option value="discount">Plus gros rabais %</option>
            </select>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
            {filteredGridItems.map((it) => {
              const added = isInList(it.id);
              const score10 = itemScores.get(it.id) ?? 5.5;
              const isHighScore = score10 >= 8.0;
              return (
                <div
                  key={it.id}
                  onClick={() => onSelectItem(it)}
                  className="qc-card qc-card-interactive flex flex-col overflow-hidden cursor-pointer bg-white"
                >
                  <div className="relative flex h-44 items-center justify-center bg-white border-b border-[#EFEAE0] p-4">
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

                    {/* #2 Deal score /10 pill */}
                    <span
                      className={`absolute top-2.5 left-2.5 rounded-lg px-2 py-0.5 font-mono text-[11px] font-extrabold shadow-xs ${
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

                    {it.discountPercent && it.discountPercent >= 10 && (
                      <span className="absolute top-2.5 right-2.5 rounded-lg bg-[#D94E28] px-2 py-0.5 text-xs font-extrabold text-white shadow-xs">
                        -{it.discountPercent}%
                      </span>
                    )}
                  </div>

                  <div className="p-3.5 flex flex-col flex-1 gap-2">
                    <div className="flex items-center justify-between gap-1 text-[11px] font-medium text-[#7F8782]">
                      <span>
                        {getAisleEmoji(it.aisle)} {it.aisle}
                      </span>
                      {(it.dietaryTags ?? []).includes("halal") && (
                        <span className="rounded bg-[#E6F2EE] px-1.5 py-0.5 text-[10px] font-bold text-[#114B3C]">
                          🌙 Halal
                        </span>
                      )}
                    </div>
                    <h3 className="text-sm font-bold text-[#181C1A] line-clamp-2 leading-snug">
                      {it.name}
                    </h3>
                    {priceVariantsLabel(it.priceVariants) && (
                      <p className="text-[11px] font-semibold text-[#B87A14]">
                        {priceVariantsLabel(it.priceVariants)}
                      </p>
                    )}
                    <div className="mt-auto pt-1 flex flex-wrap items-end justify-between gap-2">
                      <div className="min-w-0">
                        {it.unitInfo?.displayBadge && (
                          <div className="inline-block rounded-md bg-[#E6F2EE] px-2 py-0.5 font-mono text-[11px] font-semibold text-[#114B3C]">
                            {it.unitInfo.displayBadge}
                          </div>
                        )}
                      </div>
                      <div className="flex items-center gap-2 ml-auto shrink-0">
                        <span className="font-mono text-lg sm:text-xl font-black text-[#D94E28] tabular-nums whitespace-nowrap">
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
  );
}
