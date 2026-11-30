"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  Check,
  ChevronLeft,
  ChevronRight,
  Eye,
  Heart,
  LayoutGrid,
  Loader2,
  Maximize2,
  Minimize2,
  Plus,
  RotateCcw,
  Search,
  Sparkles,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { getClientCache, setClientCache } from "@/lib/client-cache";
import { formatCAD } from "@/lib/pricing";
import { getAisleEmoji, getBannerTheme, getFoodEmoji } from "@/lib/search-taxonomy";
import type { FlyerDetailResponse, FlyerItem, FlyerSummary, GroceryAisle } from "@/lib/types";

interface FlyerViewerProps {
  flyer: FlyerSummary;
  postalCode: string;
  isFavoriteMerchant: boolean;
  isInList: (flyerItemId: number) => boolean;
  onToggleFavoriteMerchant: (flyer: FlyerSummary) => void;
  onClose: () => void;
  onSelectItem: (item: FlyerItem) => void;
  onAddToList: (item: FlyerItem) => void;
}

type FullscreenBackdrop = "matched" | "black" | "white";

const TILE_SIZE = 256;
const MIN_ZOOM = 0.55;
const MAX_ZOOM = 3.2;

export function FlyerViewer({
  flyer,
  postalCode,
  isFavoriteMerchant,
  isInList,
  onToggleFavoriteMerchant,
  onClose,
  onSelectItem,
  onAddToList,
}: FlyerViewerProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const viewportRef = useRef<HTMLDivElement | null>(null);

  const [pan, setPan] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const panRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const zoomRef = useRef<number>(1);

  const dragRef = useRef<{
    active: boolean;
    moved: boolean;
    startClientX: number;
    startClientY: number;
    startPanX: number;
    startPanY: number;
  }>({
    active: false,
    moved: false,
    startClientX: 0,
    startClientY: 0,
    startPanX: 0,
    startPanY: 0,
  });

  const [isPanning, setIsPanning] = useState(false);
  const [backdrop, setBackdrop] = useState<FullscreenBackdrop>("matched");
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

  const [viewMode, setViewMode] = useState<"visual" | "grid">(() =>
    cachedDetail &&
    (!cachedDetail.flyer.path ||
      !cachedDetail.pages.length ||
      !cachedDetail.flyer.resolutions.length)
      ? "grid"
      : "visual"
  );
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [currentPageIdx, setCurrentPageIdx] = useState(0);
  const [zoom, setZoom] = useState(1);
  const [showHotspots, setShowHotspots] = useState(true);
  const [hoveredItemId, setHoveredItemId] = useState<number | null>(null);

  // Grid filters
  const [searchTerm, setSearchTerm] = useState("");
  const [aisleFilter, setAisleFilter] = useState<GroceryAisle | "Tous">("Tous");
  const [sortBy, setSortBy] = useState<"page" | "price_asc" | "discount" | "unit">("page");

  const bannerTheme = useMemo(() => getBannerTheme(flyer.merchant), [flyer.merchant]);

  const resetCamera = useCallback(() => {
    setZoom(1);
    zoomRef.current = 1;
    setPan({ x: 0, y: 0 });
    panRef.current = { x: 0, y: 0 };
  }, []);

  const updateZoomAnchored = useCallback((nextZoomRaw: number, clientX?: number, clientY?: number) => {
    const prevZoom = zoomRef.current;
    const nextZoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, Math.round(nextZoomRaw * 100) / 100));
    if (nextZoom === prevZoom) return;

    const vp = viewportRef.current;
    if (vp && clientX !== undefined && clientY !== undefined) {
      const rect = vp.getBoundingClientRect();
      const cx = clientX - (rect.left + rect.width / 2);
      const cy = clientY - (rect.top + rect.height / 2);
      const ratio = nextZoom / prevZoom;
      const nextPan = {
        x: cx - (cx - panRef.current.x) * ratio,
        y: cy - (cy - panRef.current.y) * ratio,
      };
      panRef.current = nextPan;
      setPan(nextPan);
    }

    zoomRef.current = nextZoom;
    setZoom(nextZoom);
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
      setPan({ x: 0, y: 0 });
      panRef.current = { x: 0, y: 0 };
      setZoom(1);
      zoomRef.current = 1;
    };
    document.addEventListener("fullscreenchange", onFsChange);
    return () => document.removeEventListener("fullscreenchange", onFsChange);
  }, []);

  const pages = useMemo(() => detail?.pages ?? [], [detail]);
  const activePage = pages[currentPageIdx] ?? null;

  const goToPage = useCallback(
    (idx: number) => {
      const clamped = Math.max(0, Math.min(Math.max(0, pages.length - 1), idx));
      setCurrentPageIdx(clamped);
      setPagePopoverOpen(false);
      setHoveredItemId(null);
      setPan({ x: 0, y: 0 });
      panRef.current = { x: 0, y: 0 };
    },
    [pages.length]
  );

  // Direct non-passive mouse-wheel zoom anchored around cursor (no Ctrl needed!)
  useEffect(() => {
    const vp = viewportRef.current;
    if (!vp || viewMode !== "visual") return;

    const handleWheel = (e: WheelEvent) => {
      e.preventDefault();
      const delta = -e.deltaY;
      const factor = Math.exp(Math.max(-120, Math.min(120, delta)) * 0.0022);
      updateZoomAnchored(zoomRef.current * factor, e.clientX, e.clientY);
    };

    vp.addEventListener("wheel", handleWheel, { passive: false });
    return () => vp.removeEventListener("wheel", handleWheel);
  }, [viewMode, isFullscreen, updateZoomAnchored, detail]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.key === "ArrowRight" && pages.length > 1) {
        goToPage(currentPageIdx + 1);
      } else if (e.key === "ArrowLeft" && pages.length > 1) {
        goToPage(currentPageIdx - 1);
      } else if (e.key === "f" || e.key === "F") {
        toggleFullscreen();
      } else if (e.key === "+" || e.key === "=") {
        updateZoomAnchored(zoomRef.current + 0.25);
      } else if (e.key === "-") {
        updateZoomAnchored(zoomRef.current - 0.25);
      } else if (e.key === "0") {
        resetCamera();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [pages.length, currentPageIdx, goToPage, toggleFullscreen, updateZoomAnchored, resetCamera]);

  /**
   * ULTRA-HD ZERO-BLUR WISHABI TMS ENGINE:
   * - ALWAYS uses maximum native resolution (res = 1.0, 2560px–4096px) from zoom >= 0.95!
   * - Renders tiles & hotspots directly at real pixel dimensions (displayW × displayH) with ZERO nested CSS scale(),
   *   preventing browser GPU compositor bitmap upscaling blur when zooming to 200%-300%!
   */
  const visualCanvas = useMemo(() => {
    if (!detail || !activePage || !detail.flyer.path || !detail.flyer.resolutions.length) {
      return null;
    }
    const resolutions = detail.flyer.resolutions;
    // Maximum native resolution (1.0 = full 2560px–4096px master print) by default for razor-sharp zoom!
    const zoomIdx =
      zoom < 0.78 && resolutions.length >= 2
        ? resolutions.length - 2
        : resolutions.length - 1;
    const res = resolutions[zoomIdx] || 1.0;

    const scaledH = detail.flyer.height / res;
    const maxRow = Math.ceil(scaledH / TILE_SIZE) - 1;
    const maxCol = Math.ceil(detail.flyer.width / res / TILE_SIZE) - 1;

    const pageLeftPx = activePage.left / res;
    const pageRightPx = activePage.right / res;
    const pageTopPx = -activePage.top / res;
    const pageBottomPx = -activePage.bottom / res;

    const pageW = Math.max(100, pageRightPx - pageLeftPx);
    const pageH = Math.max(100, pageBottomPx - pageTopPx);

    const startCol = Math.max(0, Math.floor(pageLeftPx / TILE_SIZE));
    const endCol = Math.min(maxCol, Math.floor((pageRightPx - 0.5) / TILE_SIZE));
    const startRow = Math.max(0, Math.floor((scaledH - pageBottomPx) / TILE_SIZE));
    const endRow = Math.min(maxRow, Math.floor((scaledH - pageTopPx - 0.5) / TILE_SIZE));

    const pathClean = detail.flyer.path.replace(/^\/+/, "").replace(/\/?$/, "/");
    const tiles: Array<{ key: string; url: string; x: number; y: number }> = [];
    for (let c = startCol; c <= endCol; c++) {
      for (let r = startRow; r <= endRow; r++) {
        tiles.push({
          key: `${zoomIdx}_${c}_${r}`,
          url: `https://f.wishabi.net/${pathClean}${zoomIdx}_${c}_${r}.jpg`,
          x: c * TILE_SIZE - pageLeftPx,
          y: scaledH - (r + 1) * TILE_SIZE - pageTopPx,
        });
      }
    }

    const pageItems = detail.items.filter((it) => {
      const cx = (it.left + it.right) / 2;
      return cx >= activePage.left && cx <= activePage.right;
    });

    // Base fit dimensions; multiply directly by zoom so every <img> decodes directly at crisp screen resolution!
    const baseFitH = isFullscreen ? 840 : 680;
    const baseFitW = isFullscreen ? 1120 : 840;
    const fitScale = Math.min(baseFitW / pageW, baseFitH / pageH);
    const totalScale = fitScale * zoom;

    return {
      res,
      pageLeftPx,
      pageTopPx,
      pageW,
      pageH,
      totalScale,
      displayW: Math.round(pageW * totalScale),
      displayH: Math.round(pageH * totalScale),
      tiles,
      pageItems,
    };
  }, [detail, activePage, zoom, isFullscreen]);

  const availableAisles = useMemo(() => {
    if (!detail) return [];
    const set = new Set<GroceryAisle>(detail.items.map((i) => i.aisle));
    return Array.from(set).sort((a, b) => a.localeCompare(b, "fr-CA"));
  }, [detail]);

  const filteredGridItems = useMemo(() => {
    if (!detail) return [];
    const q = searchTerm.trim().toLowerCase();
    const list = detail.items.filter((it) => {
      if (aisleFilter !== "Tous" && it.aisle !== aisleFilter) return false;
      if (q) {
        const hay = `${it.name} ${it.brand ?? ""} ${it.description ?? ""} ${
          it.saleStory ?? ""
        }`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    return [...list].sort((a, b) => {
      if (sortBy === "price_asc") {
        if (a.price === null && b.price === null) return 0;
        if (a.price === null) return 1;
        if (b.price === null) return -1;
        return a.price - b.price;
      }
      if (sortBy === "discount") {
        return (b.discountPercent ?? 0) - (a.discountPercent ?? 0);
      }
      if (sortBy === "unit") {
        const ua = a.unitInfo?.per100g ?? a.unitInfo?.per100ml ?? a.unitInfo?.perUnit ?? 9999;
        const ub = b.unitInfo?.per100g ?? b.unitInfo?.per100ml ?? b.unitInfo?.perUnit ?? 9999;
        return ua - ub;
      }
      return (a.pageNumber ?? 1) - (b.pageNumber ?? 1);
    });
  }, [detail, searchTerm, aisleFilter, sortBy]);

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
        <div className="sticky top-0 z-20 flex flex-wrap items-center justify-between gap-2 border-b border-[#E5DFD3] bg-white px-3 sm:px-5 py-2.5 shadow-xs">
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
                {flyer.name} · {detail ? `${detail.items.length} articles` : "Chargement…"}
              </div>
            </div>
          </div>

          {/* Mode toggle + Zoom + Fullscreen */}
          <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
            <div className="inline-flex rounded-xl bg-[#F7F5F0] p-0.5 border border-[#E5DFD3]">
              <button
                onClick={() => setViewMode("visual")}
                disabled={!visualCanvas && !loading}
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
              <div className="flex items-center gap-1 rounded-xl border border-[#E5DFD3] bg-[#F7F5F0] px-1.5 py-0.5">
                <button
                  onClick={() => updateZoomAnchored(zoomRef.current - 0.25)}
                  className="rounded-lg p-1 text-[#535C57] hover:bg-white hover:text-[#181C1A] cursor-pointer"
                  title="Dézoomer (-)"
                >
                  <ZoomOut className="h-4 w-4" />
                </button>
                <button
                  onClick={resetCamera}
                  className="min-w-[2.75rem] text-center font-mono text-xs font-bold text-[#181C1A] hover:text-[#114B3C] cursor-pointer"
                  title="Réinitialiser le zoom (0)"
                >
                  {Math.round(zoom * 100)}%
                </button>
                <button
                  onClick={() => updateZoomAnchored(zoomRef.current + 0.25)}
                  className="rounded-lg p-1 text-[#535C57] hover:bg-white hover:text-[#181C1A] cursor-pointer"
                  title="Zoomer (+)"
                >
                  <ZoomIn className="h-4 w-4" />
                </button>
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
      ) : viewMode === "visual" && visualCanvas ? (
        <div className="relative flex flex-1 flex-col overflow-hidden">
          {/* NORMAL MODE PAGE BAR (Hidden in immersive Fullscreen!) */}
          {!isFullscreen && pages.length > 1 && (
            <div className="flex items-center justify-between gap-2 border-b border-[#E5DFD3] bg-[#FAF8F4] px-3 sm:px-5 py-2">
              <button
                onClick={() => goToPage(currentPageIdx - 1)}
                disabled={currentPageIdx === 0}
                className="inline-flex items-center gap-1 rounded-lg border border-[#E5DFD3] bg-white px-2.5 py-1.5 text-xs font-bold text-[#181C1A] disabled:opacity-40 hover:bg-[#EFEAE0] cursor-pointer shrink-0"
              >
                <ChevronLeft className="h-4 w-4" />
                <span className="hidden sm:inline">Précédente</span>
              </button>

              <div className="flex items-center gap-1 overflow-x-auto py-0.5 min-w-0">
                {pages.map((p, idx) => (
                  <button
                    key={p.id}
                    onClick={() => goToPage(idx)}
                    className={`shrink-0 rounded-lg px-2.5 py-1 text-xs font-bold transition cursor-pointer ${
                      idx === currentPageIdx
                        ? "bg-[#114B3C] text-white shadow-xs"
                        : "bg-white border border-[#E5DFD3] text-[#535C57] hover:bg-[#EFEAE0]"
                    }`}
                  >
                    P.{p.page}
                  </button>
                ))}
              </div>

              <button
                onClick={() => goToPage(currentPageIdx + 1)}
                disabled={currentPageIdx >= pages.length - 1}
                className="inline-flex items-center gap-1 rounded-lg border border-[#E5DFD3] bg-white px-2.5 py-1.5 text-xs font-bold text-[#181C1A] disabled:opacity-40 hover:bg-[#EFEAE0] cursor-pointer shrink-0"
              >
                <span className="hidden sm:inline">Suivante</span>
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>
          )}

          {/* FULLSCREEN FLOATING ULTRA-DISCREET TOP GLASS PILL */}
          {isFullscreen && (
            <div className="pointer-events-none absolute top-3 inset-x-3 z-30 flex items-center justify-between gap-2">
              <div
                className={`pointer-events-auto inline-flex items-center gap-2 rounded-full px-3 py-1.5 backdrop-blur-md transition opacity-75 hover:opacity-100 shadow-lg ${
                  isLightBackdrop
                    ? "bg-black/80 text-white border border-black/10"
                    : "bg-black/55 text-white border border-white/15"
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
                  type="button"
                  onClick={() => onToggleFavoriteMerchant(flyer)}
                  className={`rounded-full p-0.5 transition cursor-pointer ${
                    isFavoriteMerchant ? "text-[#FF6B4A]" : "text-white/60 hover:text-white"
                  }`}
                  title="Favori"
                >
                  <Heart className={`h-3.5 w-3.5 ${isFavoriteMerchant ? "fill-current" : ""}`} />
                </button>
              </div>

              <div
                className={`pointer-events-auto flex items-center gap-1 rounded-full px-2 py-1 backdrop-blur-md transition opacity-75 hover:opacity-100 shadow-lg ${
                  isLightBackdrop
                    ? "bg-black/80 text-white border border-black/10"
                    : "bg-black/55 text-white border border-white/15"
                }`}
              >
                <button
                  type="button"
                  onClick={() => updateZoomAnchored(zoomRef.current - 0.25)}
                  className="rounded-full p-1.5 text-white/80 hover:bg-white/15 hover:text-white cursor-pointer"
                  title="Dézoomer (molette bas)"
                >
                  <ZoomOut className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={resetCamera}
                  className="px-1.5 font-mono text-[11px] font-bold text-white/90 hover:text-white cursor-pointer"
                  title="Réinitialiser zoom & position (0)"
                >
                  {Math.round(zoom * 100)}%
                </button>
                <button
                  type="button"
                  onClick={() => updateZoomAnchored(zoomRef.current + 0.25)}
                  className="rounded-full p-1.5 text-white/80 hover:bg-white/15 hover:text-white cursor-pointer"
                  title="Zoomer (molette haut)"
                >
                  <ZoomIn className="h-3.5 w-3.5" />
                </button>
                {(zoom !== 1 || pan.x !== 0 || pan.y !== 0) && (
                  <button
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

          {/* ULTRA-HD INTERACTIVE CAMERA CANVAS (True Native Pixels — ZERO CSS Scale Blur!) */}
          <div
            ref={viewportRef}
            style={canvasBackgroundStyle}
            onMouseDown={(e) => {
              if (e.button !== 0) return;
              dragRef.current = {
                active: true,
                moved: false,
                startClientX: e.clientX,
                startClientY: e.clientY,
                startPanX: panRef.current.x,
                startPanY: panRef.current.y,
              };
            }}
            onMouseMove={(e) => {
              const d = dragRef.current;
              if (!d.active) return;
              const dx = e.clientX - d.startClientX;
              const dy = e.clientY - d.startClientY;
              if (Math.abs(dx) > 5 || Math.abs(dy) > 5) {
                if (!d.moved) {
                  d.moved = true;
                  setIsPanning(true);
                }
                const nextPan = { x: d.startPanX + dx, y: d.startPanY + dy };
                panRef.current = nextPan;
                setPan(nextPan);
              }
            }}
            onMouseUp={() => {
              dragRef.current.active = false;
              setIsPanning(false);
            }}
            onMouseLeave={() => {
              dragRef.current.active = false;
              setIsPanning(false);
            }}
            onDoubleClick={(e) => {
              if (zoomRef.current > 1.2) {
                resetCamera();
              } else {
                updateZoomAnchored(1.85, e.clientX, e.clientY);
              }
            }}
            className={`relative flex-1 overflow-hidden flex items-center justify-center select-none ${
              isFullscreen ? "h-full w-full" : "min-h-[68vh] p-4"
            } ${isPanning ? "cursor-grabbing" : "cursor-grab"}`}
          >
            {/* Pan-Only Transform Layer (NO scale() here -> native crisp Retina tile rendering!) */}
            <div
              style={{
                transform: `translate3d(${pan.x}px, ${pan.y}px, 0)`,
                width: `${visualCanvas.displayW}px`,
                height: `${visualCanvas.displayH}px`,
              }}
              className="relative bg-white shadow-[0_24px_70px_rgba(0,0,0,0.55)] rounded-md overflow-hidden shrink-0"
            >
              {/* Rendered ULTRA-HD Native Wishabi TMS Tiles directly at true display pixels */}
              {visualCanvas.tiles.map((tile) => (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  key={tile.key}
                  src={tile.url}
                  alt=""
                  loading="eager"
                  decoding="async"
                  draggable={false}
                  style={{
                    position: "absolute",
                    left: `${tile.x * visualCanvas.totalScale}px`,
                    top: `${tile.y * visualCanvas.totalScale}px`,
                    width: `${(TILE_SIZE + 0.9) * visualCanvas.totalScale}px`,
                    height: `${(TILE_SIZE + 0.9) * visualCanvas.totalScale}px`,
                    maxWidth: "none",
                    userSelect: "none",
                    display: "block",
                  }}
                />
              ))}

              {/* Subtle dim veil over non-hovered areas ONLY when hovering a product for crisp focus! */}
              {showHotspots && hoveredItemId !== null && !isPanning && (
                <div className="pointer-events-none absolute inset-0 bg-black/[0.08] transition-opacity duration-200" />
              )}

              {/* Premium Tactile Interactive Product Hotspots (Crisp Real Screen Pixels!) */}
              {showHotspots &&
                visualCanvas.pageItems.map((it) => {
                  const s = visualCanvas.totalScale;
                  const leftPx = (it.left / visualCanvas.res - visualCanvas.pageLeftPx) * s;
                  const topPx = (-it.top / visualCanvas.res - visualCanvas.pageTopPx) * s;
                  const wPx = ((it.right - it.left) / visualCanvas.res) * s;
                  const hPx = ((it.top - it.bottom) / visualCanvas.res) * s;
                  if (wPx < 18 || hPx < 18) return null;

                  const hovered = hoveredItemId === it.id && !isPanning;
                  const added = isInList(it.id);
                  const nearBottom = topPx + hPx > visualCanvas.displayH - 56;

                  return (
                    <div
                      key={it.id}
                      role="button"
                      tabIndex={0}
                      onMouseEnter={() => setHoveredItemId(it.id)}
                      onMouseLeave={() => setHoveredItemId((cur) => (cur === it.id ? null : cur))}
                      onClick={(e) => {
                        e.stopPropagation();
                        if (dragRef.current.moved) {
                          dragRef.current.moved = false;
                          return;
                        }
                        onSelectItem(it);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          onSelectItem(it);
                        }
                      }}
                      style={{
                        position: "absolute",
                        left: `${leftPx}px`,
                        top: `${topPx}px`,
                        width: `${wPx}px`,
                        height: `${hPx}px`,
                        zIndex: hovered ? 25 : added ? 12 : 5,
                      }}
                      className={`group cursor-pointer rounded-xl transition-all duration-200 ease-out ${
                        hovered
                          ? "scale-[1.022] bg-white/[0.06] ring-[3px] ring-white shadow-[0_0_0_5px_rgba(17,75,60,0.85),0_14px_34px_rgba(0,0,0,0.42)]"
                          : added
                            ? "ring-2 ring-[#114B3C] bg-[#114B3C]/10 shadow-sm"
                            : "hover:ring-2 hover:ring-white/90"
                      }`}
                    >
                      {/* Corner crisp tick badge when already in list */}
                      {added && !hovered && (
                        <span className="absolute top-1.5 right-1.5 inline-flex items-center gap-0.5 rounded-full bg-[#114B3C] px-2 py-0.5 text-[10px] font-extrabold text-white shadow-md">
                          <Check className="h-3 w-3" />
                          Liste
                        </span>
                      )}

                      {/* Sleek Floating Product Preview & Quick-Add Pill on Hover */}
                      {hovered && (
                        <div
                          className={`absolute left-1/2 -translate-x-1/2 flex items-center gap-2 rounded-full bg-[#111513]/92 backdrop-blur-md border border-white/20 pl-2.5 pr-1.5 py-1 text-white shadow-2xl whitespace-nowrap max-w-[280px] transition-all duration-150 ${
                            nearBottom ? "-top-10" : "-bottom-10"
                          }`}
                        >
                          <span className="text-xs shrink-0">{getFoodEmoji(it.name, it.aisle)}</span>
                          <span className="text-[11px] font-bold truncate max-w-[135px]">
                            {it.name}
                          </span>
                          {it.price !== null && (
                            <span className="font-mono text-xs font-black text-[#FFD100] shrink-0">
                              {formatCAD(it.price)}
                            </span>
                          )}
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onAddToList(it);
                            }}
                            className={`inline-flex items-center gap-0.5 rounded-full px-2 py-0.5 text-[10px] font-extrabold transition cursor-pointer shrink-0 ${
                              added
                                ? "bg-[#114B3C] text-white"
                                : "bg-[#D94E28] text-white hover:bg-[#114B3C]"
                            }`}
                          >
                            {added ? <Check className="h-3 w-3" /> : <Plus className="h-3 w-3" />}
                            {added ? "Ajouté" : "Liste"}
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
            </div>
          </div>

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
                className={`pointer-events-auto inline-flex items-center gap-3 rounded-full px-3.5 py-1.5 text-[11px] backdrop-blur-md transition opacity-75 hover:opacity-100 shadow-lg ${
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
                  Molette = Zoom HD · Glisser = Déplacer · Clic produit = Fiche & Prix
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
                · {visualCanvas.pageItems.length} produits cliquables — survole un aliment pour le
                détourer et clique pour voir ses <strong>stats & prix concurrents</strong>.
              </span>
              <span className="hidden sm:inline font-mono text-[11px] text-[#7F8782]">
                Molette zoom HD · Glisser déplacer · Double-clic zoom · F plein écran
              </span>
            </div>
          )}
        </div>
      ) : (
        /* Grid & Prices Mode — Large Product Images + Zero-Overlap Stacked Layout! */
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
                setSortBy(e.target.value as "page" | "price_asc" | "discount" | "unit")
              }
              className="rounded-xl border border-[#E5DFD3] bg-white px-3 py-2 text-xs font-semibold text-[#181C1A]"
            >
              <option value="page">Ordre du circulaire</option>
              <option value="price_asc">Prix croissant</option>
              <option value="unit">Meilleur prix / 100g</option>
              <option value="discount">Plus gros rabais %</option>
            </select>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
            {filteredGridItems.map((it) => {
              const added = isInList(it.id);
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
                    {it.discountPercent && it.discountPercent >= 10 && (
                      <span className="absolute top-2.5 right-2.5 rounded-lg bg-[#D94E28] px-2 py-0.5 text-xs font-extrabold text-white shadow-xs">
                        -{it.discountPercent}%
                      </span>
                    )}
                  </div>

                  <div className="p-3.5 flex flex-col flex-1 gap-2">
                    <div className="text-[11px] font-medium text-[#7F8782]">
                      {getAisleEmoji(it.aisle)} {it.aisle}
                    </div>
                    <h3 className="text-sm font-bold text-[#181C1A] line-clamp-2 leading-snug">
                      {it.name}
                    </h3>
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
                            onAddToList(it);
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
