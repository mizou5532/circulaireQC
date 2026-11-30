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
  Search,
  Sparkles,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { getClientCache, setClientCache } from "@/lib/client-cache";
import { formatCAD } from "@/lib/pricing";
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

const TILE_SIZE = 256;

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
  const panStateRef = useRef<{
    active: boolean;
    moved: boolean;
    startX: number;
    startY: number;
    scrollLeft: number;
    scrollTop: number;
  }>({ active: false, moved: false, startX: 0, startY: 0, scrollLeft: 0, scrollTop: 0 });
  const [isPanning, setIsPanning] = useState(false);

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
    const onFsChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener("fullscreenchange", onFsChange);
    return () => document.removeEventListener("fullscreenchange", onFsChange);
  }, []);

  const pages = useMemo(() => detail?.pages ?? [], [detail]);
  const activePage = pages[currentPageIdx] ?? null;

  // Scroll viewport back to top when switching pages
  useEffect(() => {
    if (viewportRef.current) {
      viewportRef.current.scrollTo({ top: 0, left: 0, behavior: "instant" as ScrollBehavior });
    }
  }, [currentPageIdx]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.key === "ArrowRight" && pages.length > 1) {
        setCurrentPageIdx((p) => Math.min(pages.length - 1, p + 1));
      } else if (e.key === "ArrowLeft" && pages.length > 1) {
        setCurrentPageIdx((p) => Math.max(0, p - 1));
      } else if (e.key === "f" || e.key === "F") {
        toggleFullscreen();
      } else if (e.key === "+" || e.key === "=") {
        setZoom((z) => Math.min(2.2, Math.round((z + 0.25) * 100) / 100));
      } else if (e.key === "-") {
        setZoom((z) => Math.max(0.6, Math.round((z - 0.25) * 100) / 100));
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [pages.length, toggleFullscreen]);

  /**
   * Exact Wishabi TMS (bottom-up) tile geometry verified pixel-for-pixel against Maxi/IGA/Walmart flyers:
   * - Flyer world coords: x in [0, width], y in [-height, 0] (0 is top, -height is bottom)
   * - Tile (col = c, row = r) originates at the BOTTOM-LEFT of the flyer (y = -height),
   *   so in top-down scaled pixels (0 = top, scaledH = height / res = bottom):
   *     tileX = c * 256 - pageLeftPx
   *     tileY = (scaledH - (r + 1) * 256) - pageTopPx
   */
  const visualCanvas = useMemo(() => {
    if (!detail || !activePage || !detail.flyer.path || !detail.flyer.resolutions.length) {
      return null;
    }
    const resolutions = detail.flyer.resolutions;
    // Choose a razor-sharp resolution level (higher zoomIdx = lower divisor = higher resolution)
    let zoomIdx = Math.max(0, resolutions.length - 2); // crisp HD by default (~1.55x)
    if (zoom <= 0.85) zoomIdx = Math.max(0, resolutions.length - 3);
    if (zoom >= 1.5) zoomIdx = resolutions.length - 1; // native 1.0 full-res
    const res = resolutions[zoomIdx] || 1.55;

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

    // Bottom-up row range covering [pageTopPx, pageBottomPx]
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

    // Clean display width fitted comfortably to desktop or fullscreen
    const baseDisplayW = isFullscreen ? 940 : 780;
    const scaleFactor = (baseDisplayW / pageW) * zoom;

    return {
      res,
      pageLeftPx,
      pageTopPx,
      pageW,
      pageH,
      scaleFactor,
      displayW: Math.round(pageW * scaleFactor),
      displayH: Math.round(pageH * scaleFactor),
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

  return (
    <div
      ref={containerRef}
      className={`flex flex-col bg-[#F7F5F0] ${
        isFullscreen
          ? "fixed inset-0 z-50 h-screen w-screen"
          : "min-h-[78vh] rounded-2xl border border-[#E5DFD3] overflow-hidden"
      }`}
    >
      {/* Viewer Top Toolbar */}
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
                  isFavoriteMerchant ? "Retirer des magasins favoris" : "Ajouter aux magasins favoris"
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
                onClick={() => setZoom((z) => Math.max(0.6, Math.round((z - 0.25) * 100) / 100))}
                className="rounded-lg p-1 text-[#535C57] hover:bg-white hover:text-[#181C1A] cursor-pointer"
                title="Dézoomer (-)"
              >
                <ZoomOut className="h-4 w-4" />
              </button>
              <span className="min-w-[2.75rem] text-center font-mono text-xs font-bold text-[#181C1A]">
                {Math.round(zoom * 100)}%
              </span>
              <button
                onClick={() => setZoom((z) => Math.min(2.2, Math.round((z + 0.25) * 100) / 100))}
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

      {/* Main Content */}
      {loading ? (
        <div className="flex flex-1 flex-col items-center justify-center py-24 gap-3 text-[#535C57]">
          <Loader2 className="h-7 w-7 animate-spin text-[#114B3C]" />
          <p className="text-sm font-medium">Chargement du circulaire {flyer.merchant}…</p>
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
        <div className="flex flex-1 flex-col overflow-hidden">
          {/* Page navigation strip */}
          {pages.length > 1 && (
            <div className="flex items-center justify-between gap-2 border-b border-[#E5DFD3] bg-[#FAF8F4] px-3 sm:px-5 py-2">
              <button
                onClick={() => setCurrentPageIdx((p) => Math.max(0, p - 1))}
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
                    onClick={() => setCurrentPageIdx(idx)}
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
                onClick={() => setCurrentPageIdx((p) => Math.min(pages.length - 1, p + 1))}
                disabled={currentPageIdx >= pages.length - 1}
                className="inline-flex items-center gap-1 rounded-lg border border-[#E5DFD3] bg-white px-2.5 py-1.5 text-xs font-bold text-[#181C1A] disabled:opacity-40 hover:bg-[#EFEAE0] cursor-pointer shrink-0"
              >
                <span className="hidden sm:inline">Suivante</span>
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>
          )}

          {/* Interactive TMS-aligned tiled flyer canvas */}
          <div
            ref={viewportRef}
            onWheel={(e) => {
              if (e.ctrlKey || e.metaKey) {
                e.preventDefault();
                setZoom((z) =>
                  Math.max(
                    0.6,
                    Math.min(2.2, Math.round((z + (e.deltaY < 0 ? 0.15 : -0.15)) * 100) / 100)
                  )
                );
              }
            }}
            onMouseDown={(e) => {
              const vp = viewportRef.current;
              if (!vp || e.button !== 0) return;
              panStateRef.current = {
                active: true,
                moved: false,
                startX: e.clientX,
                startY: e.clientY,
                scrollLeft: vp.scrollLeft,
                scrollTop: vp.scrollTop,
              };
            }}
            onMouseMove={(e) => {
              const vp = viewportRef.current;
              const p = panStateRef.current;
              if (!vp || !p.active) return;
              const dx = e.clientX - p.startX;
              const dy = e.clientY - p.startY;
              if (Math.abs(dx) > 5 || Math.abs(dy) > 5) {
                if (!p.moved) {
                  p.moved = true;
                  setIsPanning(true);
                }
                vp.scrollLeft = p.scrollLeft - dx;
                vp.scrollTop = p.scrollTop - dy;
              }
            }}
            onMouseUp={() => {
              panStateRef.current.active = false;
              setIsPanning(false);
            }}
            onMouseLeave={() => {
              panStateRef.current.active = false;
              setIsPanning(false);
            }}
            className={`flex-1 overflow-auto bg-[#202421] p-3 sm:p-6 flex justify-center items-start ${
              isPanning ? "cursor-grabbing select-none" : "cursor-grab"
            }`}
          >
            <div
              className="relative bg-white shadow-2xl rounded-lg overflow-hidden shrink-0"
              style={{
                width: `${visualCanvas.displayW}px`,
                height: `${visualCanvas.displayH}px`,
              }}
            >
              {/* Rendered high-res Wishabi TMS tiles */}
              <div
                style={{
                  position: "absolute",
                  inset: 0,
                  transformOrigin: "top left",
                  transform: `scale(${visualCanvas.scaleFactor})`,
                  width: `${visualCanvas.pageW}px`,
                  height: `${visualCanvas.pageH}px`,
                  overflow: "hidden",
                }}
              >
                {visualCanvas.tiles.map((tile) => (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    key={tile.key}
                    src={tile.url}
                    alt=""
                    loading="eager"
                    draggable={false}
                    style={{
                      position: "absolute",
                      left: `${tile.x}px`,
                      top: `${tile.y}px`,
                      width: `${TILE_SIZE + 0.6}px`,
                      height: `${TILE_SIZE + 0.6}px`,
                      maxWidth: "none",
                      userSelect: "none",
                      display: "block",
                    }}
                  />
                ))}

                {/* Interactive product hotspots aligned pixel-for-pixel */}
                {showHotspots &&
                  visualCanvas.pageItems.map((it) => {
                    const leftPx = it.left / visualCanvas.res - visualCanvas.pageLeftPx;
                    const topPx = -it.top / visualCanvas.res - visualCanvas.pageTopPx;
                    const wPx = (it.right - it.left) / visualCanvas.res;
                    const hPx = (it.top - it.bottom) / visualCanvas.res;
                    if (wPx < 14 || hPx < 14) return null;

                    const hovered = hoveredItemId === it.id;
                    const added = isInList(it.id);

                    return (
                      <div
                        key={it.id}
                        role="button"
                        tabIndex={0}
                        onMouseEnter={() => setHoveredItemId(it.id)}
                        onMouseLeave={() => setHoveredItemId(null)}
                        onClick={() => {
                          if (panStateRef.current.moved) {
                            panStateRef.current.moved = false;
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
                        }}
                        className={`cursor-pointer transition-all duration-150 rounded-xs ${
                          added
                            ? "ring-2 ring-[#114B3C] bg-[#114B3C]/12"
                            : hovered
                              ? "ring-2 ring-[#D94E28] bg-[#D94E28]/10 shadow-sm"
                              : "hover:ring-2 hover:ring-[#D94E28]"
                        }`}
                        title={`${it.name} — ${it.priceDisplay} (cliquer pour stats & comparateur)`}
                      >
                        {(hovered || added) && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onAddToList(it);
                            }}
                            style={{
                              transform: `scale(${1 / visualCanvas.scaleFactor})`,
                              transformOrigin: "top right",
                            }}
                            className={`absolute top-1.5 right-1.5 inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-extrabold shadow-lg cursor-pointer whitespace-nowrap ${
                              added
                                ? "bg-[#114B3C] text-white"
                                : "bg-[#D94E28] text-white hover:bg-[#114B3C]"
                            }`}
                          >
                            {added ? <Check className="h-3 w-3" /> : <Plus className="h-3 w-3" />}
                            {it.price ? formatCAD(it.price) : "Liste"}
                          </button>
                        )}
                      </div>
                    );
                  })}
              </div>
            </div>
          </div>

          {/* Helpful hint bar at bottom of visual canvas */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#E5DFD3] bg-white px-4 py-2 text-xs text-[#535C57]">
            <span>
              <strong>Page {activePage?.page ?? 1} / {pages.length}</strong> ·{" "}
              {visualCanvas.pageItems.length} produits cliquables — clique sur un produit pour voir
              son <strong>historique de prix</strong> et les <strong>autres magasins</strong>.
            </span>
            <span className="hidden sm:inline font-mono text-[11px] text-[#7F8782]">
              Glisser pour déplacer · ← → pages · Ctrl+Molette zoom · F plein écran
            </span>
          </div>
        </div>
      ) : (
        /* Grid & Prices Mode — Large Product Images! */
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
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
                  {a}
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
                      <span className="text-xs text-[#7F8782]">Aperçu indisponible</span>
                    )}
                    {it.discountPercent && it.discountPercent >= 10 && (
                      <span className="absolute top-2.5 right-2.5 rounded-lg bg-[#D94E28] px-2 py-0.5 text-xs font-extrabold text-white shadow-xs">
                        -{it.discountPercent}%
                      </span>
                    )}
                  </div>

                  <div className="p-3.5 flex flex-col flex-1 gap-2">
                    <div className="text-[11px] font-medium text-[#7F8782]">{it.aisle}</div>
                    <div className="flex items-end justify-between gap-3 flex-1">
                      <div className="min-w-0 flex-1">
                        <h3 className="text-sm font-bold text-[#181C1A] line-clamp-2 leading-snug">
                          {it.name}
                        </h3>
                        {it.unitInfo?.displayBadge && (
                          <div className="mt-1 font-mono text-[11px] font-semibold text-[#114B3C]">
                            {it.unitInfo.displayBadge}
                          </div>
                        )}
                      </div>
                      <div className="text-right shrink-0">
                        <div className="font-mono text-xl font-black text-[#D94E28] tabular-nums">
                          {it.priceDisplay}
                        </div>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onAddToList(it);
                          }}
                          className={`mt-1.5 inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-bold transition cursor-pointer ${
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
