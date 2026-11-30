"use client";

import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from "react";
import { BarChart3, Check, Plus } from "lucide-react";
import {
  clampPanOffset,
  classifyWheelGesture,
  computePinchGeometry,
  computePinchTransform,
  computePageTileUrls,
  computeWheelZoomFactor,
  normalizeWheelDelta,
  shouldCaptureWheelPan,
  rescalePanToFrame,
  topAlignedPan,
} from "@/lib/flyer-gestures";
import { formatCAD } from "@/lib/pricing";
import { getFoodEmoji } from "@/lib/search-taxonomy";
import type { FlyerDetailResponse, FlyerItem, FlyerPage } from "@/lib/types";

export type VisualFilterMode = "all" | "deals8" | "halal";

export interface FlyerPageCanvasHandle {
  zoomBy: (delta: number) => void;
  setZoom: (nextZoom: number) => void;
  resetCamera: () => void;
  centerOnItem: (item: FlyerItem) => void;
}

interface FlyerPageCanvasProps {
  detail: FlyerDetailResponse;
  activePage: FlyerPage;
  baseFitW: number;
  baseFitH: number;
  backgroundStyle: React.CSSProperties;
  isFullscreen?: boolean;
  showHotspots: boolean;
  quickCircleMode: boolean;
  visualFilter: VisualFilterMode;
  itemScores: Map<number, number>;
  matchedItemIds?: Set<number>;
  focusedMatchItemId?: number | null;
  isInList: (flyerItemId: number) => boolean;
  onSelectItem: (item: FlyerItem) => void;
  onAddToList: (item: FlyerItem) => void;
  onRemoveFromListByFlyerItemId?: (flyerItemId: number) => void;
  onZoomChange?: (zoom: number, pan: { x: number; y: number }) => void;
  onPageItemsCount?: (count: number) => void;
  minHeightClass?: string;
  /** V3.5 (P1-13) : zoom conservé d'une page à l'autre (la nouvelle page s'ouvre en haut). */
  initialZoom?: number;
  /** V3.5 (P1-13) : page suivante dont les tuiles sont préchargées en silence (P+1). */
  prefetchPage?: FlyerPage | null;
}

const TILE_SIZE = 256;
export const MIN_FLYER_ZOOM = 0.55;
export const MAX_FLYER_ZOOM = 3.2;

interface SafariGestureEvent extends UIEvent {
  scale: number;
  rotation: number;
  clientX?: number;
  clientY?: number;
}

export const FlyerPageCanvas = forwardRef<FlyerPageCanvasHandle, FlyerPageCanvasProps>(
  function FlyerPageCanvas(
    {
      detail,
      activePage,
      baseFitW,
      baseFitH,
      backgroundStyle,
      isFullscreen = false,
      showHotspots,
      quickCircleMode,
      visualFilter,
      itemScores,
      matchedItemIds,
      focusedMatchItemId,
      isInList,
      onSelectItem,
      onAddToList,
      onRemoveFromListByFlyerItemId,
      onZoomChange,
      minHeightClass = "min-h-[68vh]",
      initialZoom = 1,
      prefetchPage = null,
    },
    ref
  ) {
    const viewportRef = useRef<HTMLDivElement | null>(null);
    const startZoom = Math.max(MIN_FLYER_ZOOM, Math.min(MAX_FLYER_ZOOM, initialZoom || 1));
    const [zoom, setZoomState] = useState(startZoom);
    const [pan, setPanState] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
    const zoomRef = useRef<number>(startZoom);
    const panRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
    const canvasDimsRef = useRef<{ displayW: number; displayH: number }>({
      displayW: baseFitW,
      displayH: baseFitH,
    });
    const [isPanning, setIsPanning] = useState(false);
    const [hoveredItemId, setHoveredItemId] = useState<number | null>(null);
    const [recentlyCircledId, setRecentlyCircledId] = useState<number | null>(null);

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

    const safariGestureRef = useRef<{
      active: boolean;
      startZoom: number;
      startPan: { x: number; y: number };
      clientX: number;
      clientY: number;
    }>({
      active: false,
      startZoom: 1,
      startPan: { x: 0, y: 0 },
      clientX: 0,
      clientY: 0,
    });

    const touchStateRef = useRef<{
      mode: "none" | "pan" | "pinch";
      startZoom: number;
      startPan: { x: number; y: number };
      startDistance: number;
      startMid: { x: number; y: number };
      startTouch: { x: number; y: number };
    }>({
      mode: "none",
      startZoom: 1,
      startPan: { x: 0, y: 0 },
      startDistance: 0,
      startMid: { x: 0, y: 0 },
      startTouch: { x: 0, y: 0 },
    });

    const emitCamera = useCallback(
      (nextZ: number, nextP: { x: number; y: number }) => {
        onZoomChange?.(nextZ, nextP);
      },
      [onZoomChange]
    );

    const clampPan = useCallback(
      (candidate: { x: number; y: number }, targetZoom = zoomRef.current) => {
        const vp = viewportRef.current;
        const rect = vp?.getBoundingClientRect();
        const vpW = rect?.width || baseFitW;
        const vpH = rect?.height || baseFitH;
        const dispW = canvasDimsRef.current.displayW * targetZoom;
        const dispH = canvasDimsRef.current.displayH * targetZoom;
        return clampPanOffset(candidate, dispW, dispH, vpW, vpH);
      },
      [baseFitW, baseFitH]
    );

    const resetCamera = useCallback(() => {
      zoomRef.current = 1;
      panRef.current = { x: 0, y: 0 };
      setZoomState(1);
      setPanState({ x: 0, y: 0 });
      emitCamera(1, { x: 0, y: 0 });
    }, [emitCamera]);

    const updateZoomAnchored = useCallback(
      (nextZoomRaw: number, clientX?: number, clientY?: number) => {
        const prevZoom = zoomRef.current;
        const nextZoom = Math.max(
          MIN_FLYER_ZOOM,
          Math.min(MAX_FLYER_ZOOM, Math.round(nextZoomRaw * 100) / 100)
        );
        if (nextZoom === prevZoom) return;

        let nextPan = panRef.current;
        const ratio = nextZoom / Math.max(0.01, prevZoom);
        const vp = viewportRef.current;

        if (nextZoom <= 1.0 && nextZoom < prevZoom) {
          // Smoothly re-center when pinching back out to 100% or smaller
          nextPan = { x: 0, y: 0 };
        } else if (vp && clientX !== undefined && clientY !== undefined) {
          const rect = vp.getBoundingClientRect();
          const cx = clientX - (rect.left + rect.width / 2);
          const cy = clientY - (rect.top + rect.height / 2);
          nextPan = clampPan(
            {
              x: cx - (cx - panRef.current.x) * ratio,
              y: cy - (cy - panRef.current.y) * ratio,
            },
            nextZoom
          );
        } else {
          nextPan = clampPan(
            {
              x: panRef.current.x * ratio,
              y: panRef.current.y * ratio,
            },
            nextZoom
          );
        }

        panRef.current = nextPan;
        zoomRef.current = nextZoom;
        setPanState(nextPan);
        setZoomState(nextZoom);
        emitCamera(nextZoom, nextPan);
      },
      [clampPan, emitCamera]
    );

    /**
     * ULTRA-HD ZERO-BLUR WISHABI TMS ENGINE:
     * - ALWAYS uses maximum native resolution (res = 1.0, 2560px–4096px) from zoom >= 0.78!
     * - Renders tiles & hotspots directly at real pixel dimensions (displayW × displayH) with ZERO nested CSS scale(),
     *   preventing browser GPU compositor bitmap upscaling blur when zooming to 200%-300%!
     */
    const visualCanvas = useMemo(() => {
      if (!detail.flyer.path || !detail.flyer.resolutions.length) {
        return null;
      }
      const resolutions = detail.flyer.resolutions;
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

      const fitScale = Math.min(baseFitW / pageW, baseFitH / pageH);
      const totalScale = fitScale * zoom;

      return {
        res,
        pageLeftPx,
        pageTopPx,
        pageW,
        pageH,
        fitScale,
        totalScale,
        baseDisplayW: Math.round(pageW * fitScale),
        baseDisplayH: Math.round(pageH * fitScale),
        displayW: Math.round(pageW * totalScale),
        displayH: Math.round(pageH * totalScale),
        tiles,
        pageItems,
      };
    }, [detail, activePage, zoom, baseFitW, baseFitH]);

    useEffect(() => {
      if (!visualCanvas) return;
      canvasDimsRef.current = {
        displayW: visualCanvas.baseDisplayW,
        displayH: visualCanvas.baseDisplayH,
      };
    }, [visualCanvas]);

    // V3.5 (P1-13) : zoom conservé au changement de page → on aligne la nouvelle page EN HAUT
    // (dans un rAF : jamais de setState synchrone dans l'effet, règle React 19).
    const initialZoomRef = useRef(startZoom);
    useEffect(() => {
      if (initialZoomRef.current <= 1.02) return;
      const raf = requestAnimationFrame(() => {
        // V3.6.1 : alignement EXACT du haut de page (l'ancienne valeur « y énorme » bornée par
        // clampPan décalait la page de 42 % vers le bas → page vide à l'écran).
        const vpH = viewportRef.current?.getBoundingClientRect().height || baseFitH;
        const topAligned = topAlignedPan(canvasDimsRef.current.displayH * zoomRef.current, vpH);
        panRef.current = topAligned;
        setPanState(topAligned);
        emitCamera(zoomRef.current, topAligned);
      });
      return () => cancelAnimationFrame(raf);
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    // V3.6.2 (retest 2) : quand le CADRE change de taille (ouverture du panneau « Mes listes » par la
    // pastille « 1 article encerclé », rotation, fenêtre redimensionnée), le déplacement restait figé
    // en pixels → page sortie du cadre (« page vide » jusqu'au rechargement). On le remet à l'échelle
    // puis on le recadre, dans un rAF (jamais de setState synchrone dans l'effet).
    const prevFitRef = useRef({ w: baseFitW, h: baseFitH });
    useEffect(() => {
      const prev = prevFitRef.current;
      prevFitRef.current = { w: baseFitW, h: baseFitH };
      if (prev.w === baseFitW && prev.h === baseFitH) return;
      const raf = requestAnimationFrame(() => {
        const ratio = Math.min(baseFitW / Math.max(1, prev.w), baseFitH / Math.max(1, prev.h));
        const scaled = { x: panRef.current.x * ratio, y: panRef.current.y * ratio };
        const next = rescalePanToFrame(scaled, clampPan);
        panRef.current = next;
        setPanState(next);
        emitCamera(zoomRef.current, next);
      });
      return () => cancelAnimationFrame(raf);
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [baseFitW, baseFitH]);

    // V3.5 (P1-13) : préchargement silencieux des tuiles de la page suivante (après ~1,2 s)
    useEffect(() => {
      if (!prefetchPage) return;
      const urls = computePageTileUrls(detail.flyer, prefetchPage, TILE_SIZE);
      if (!urls.length) return;
      const imgs: HTMLImageElement[] = [];
      const timer = window.setTimeout(() => {
        for (const url of urls) {
          const img = new Image();
          img.decoding = "async";
          img.src = url;
          imgs.push(img);
        }
      }, 1200);
      return () => {
        window.clearTimeout(timer);
        for (const img of imgs) img.src = "";
      };
    }, [detail.flyer, prefetchPage]);

    const centerOnItem = useCallback(
      (item: FlyerItem) => {
        if (!visualCanvas || zoomRef.current <= 1.02) return;
        const s = visualCanvas.totalScale;
        const itemCenterX =
          (((item.left + item.right) / 2) / visualCanvas.res - visualCanvas.pageLeftPx) * s;
        const itemCenterY =
          (-((item.top + item.bottom) / 2) / visualCanvas.res - visualCanvas.pageTopPx) * s;
        const nextPan = clampPan({
          x: Math.round(visualCanvas.displayW / 2 - itemCenterX),
          y: Math.round(visualCanvas.displayH / 2 - itemCenterY),
        });
        panRef.current = nextPan;
        setPanState(nextPan);
        emitCamera(zoomRef.current, nextPan);
      },
      [visualCanvas, clampPan, emitCamera]
    );

    useImperativeHandle(
      ref,
      () => ({
        zoomBy: (delta: number) => updateZoomAnchored(zoomRef.current + delta),
        setZoom: (nextZoom: number) => updateZoomAnchored(nextZoom),
        resetCamera,
        centerOnItem,
      }),
      [updateZoomAnchored, resetCamera, centerOnItem]
    );

    /**
     * NATIVE MACBOOK TRACKPAD, SAFARI GESTURE & TOUCHSCREEN NAVIGATION ENGINE:
     * - Zoom ONLY happens on pinch (MacBook 2-finger pinch -> wheel ctrlKey:true or Safari GestureEvent,
     *   touchscreen 2-finger pinch, or explicit Ctrl/Cmd + wheel).
     * - Regular 2-finger MacBook trackpad swipe smoothly PANS the flyer (zero accidental zoom!).
     * - At 100% zoom centered outside fullscreen, pure vertical scroll scrolls the outer page naturally.
     */
    useEffect(() => {
      const vp = viewportRef.current;
      if (!vp) return;

      const handleWheel = (e: WheelEvent) => {
        if (safariGestureRef.current.active) {
          e.preventDefault();
          return;
        }

        const kind = classifyWheelGesture(e);
        if (kind === "pinch_zoom") {
          e.preventDefault();
          const factor = computeWheelZoomFactor(e.deltaY, e.deltaMode);
          updateZoomAnchored(zoomRef.current * factor, e.clientX, e.clientY);
          return;
        }

        // Non-pinch wheel / 2-finger MacBook trackpad scroll -> NEVER zoom!
        const capturePan = shouldCaptureWheelPan({
          isFullscreen,
          zoom: zoomRef.current,
          pan: panRef.current,
          deltaX: e.deltaX,
          deltaY: e.deltaY,
        });

        if (!capturePan) {
          return;
        }

        e.preventDefault();
        const dx = normalizeWheelDelta(e.deltaX, e.deltaMode);
        const dy = normalizeWheelDelta(e.deltaY, e.deltaMode);
        const nextPan = clampPan({
          x: panRef.current.x - dx,
          y: panRef.current.y - dy,
        });
        panRef.current = nextPan;
        setPanState(nextPan);
        setHoveredItemId(null);
        emitCamera(zoomRef.current, nextPan);
      };

      // macOS Safari native trackpad pinch (gesturestart / gesturechange / gestureend)
      const handleGestureStart = (rawEvent: Event) => {
        const e = rawEvent as SafariGestureEvent;
        e.preventDefault();
        const rect = vp.getBoundingClientRect();
        safariGestureRef.current = {
          active: true,
          startZoom: zoomRef.current,
          startPan: { ...panRef.current },
          clientX: e.clientX ?? rect.left + rect.width / 2,
          clientY: e.clientY ?? rect.top + rect.height / 2,
        };
      };

      const handleGestureChange = (rawEvent: Event) => {
        const e = rawEvent as SafariGestureEvent;
        e.preventDefault();
        const g = safariGestureRef.current;
        if (!g.active) return;
        const rect = vp.getBoundingClientRect();
        const cx = (e.clientX ?? g.clientX) - (rect.left + rect.width / 2);
        const cy = (e.clientY ?? g.clientY) - (rect.top + rect.height / 2);
        const nextZoom = Math.max(
          MIN_FLYER_ZOOM,
          Math.min(MAX_FLYER_ZOOM, Math.round(g.startZoom * e.scale * 100) / 100)
        );
        const ratio = nextZoom / Math.max(0.01, g.startZoom);
        const nextPan =
          nextZoom <= 1.0 && nextZoom < g.startZoom
            ? { x: 0, y: 0 }
            : clampPan(
                {
                  x: cx - (cx - g.startPan.x) * ratio,
                  y: cy - (cy - g.startPan.y) * ratio,
                },
                nextZoom
              );
        zoomRef.current = nextZoom;
        panRef.current = nextPan;
        setZoomState(nextZoom);
        setPanState(nextPan);
        emitCamera(nextZoom, nextPan);
      };

      const handleGestureEnd = (rawEvent: Event) => {
        rawEvent.preventDefault();
        safariGestureRef.current.active = false;
      };

      // Touchscreen 2-finger pinch-to-zoom + 1-finger pan
      const handleTouchStart = (e: TouchEvent) => {
        if (e.touches.length === 2) {
          e.preventDefault();
          const t0 = e.touches[0];
          const t1 = e.touches[1];
          const geom = computePinchGeometry(
            { x: t0.clientX, y: t0.clientY },
            { x: t1.clientX, y: t1.clientY }
          );
          touchStateRef.current = {
            mode: "pinch",
            startZoom: zoomRef.current,
            startPan: { ...panRef.current },
            startDistance: geom.distance,
            startMid: { x: geom.midX, y: geom.midY },
            startTouch: { x: geom.midX, y: geom.midY },
          };
          dragRef.current.moved = true;
          setIsPanning(true);
        } else if (e.touches.length === 1) {
          const t = e.touches[0];
          touchStateRef.current = {
            mode: "pan",
            startZoom: zoomRef.current,
            startPan: { ...panRef.current },
            startDistance: 0,
            startMid: { x: t.clientX, y: t.clientY },
            startTouch: { x: t.clientX, y: t.clientY },
          };
          dragRef.current.moved = false;
        }
      };

      const handleTouchMove = (e: TouchEvent) => {
        const ts = touchStateRef.current;
        if (e.touches.length === 2 && ts.mode === "pinch") {
          e.preventDefault();
          const t0 = e.touches[0];
          const t1 = e.touches[1];
          const geom = computePinchGeometry(
            { x: t0.clientX, y: t0.clientY },
            { x: t1.clientX, y: t1.clientY }
          );
          const rect = vp.getBoundingClientRect();
          const result = computePinchTransform({
            startZoom: ts.startZoom,
            startPan: ts.startPan,
            startMid: ts.startMid,
            currentMid: { x: geom.midX, y: geom.midY },
            startDistance: ts.startDistance,
            currentDistance: geom.distance,
            viewportCenter: {
              x: rect.left + rect.width / 2,
              y: rect.top + rect.height / 2,
            },
            minZoom: MIN_FLYER_ZOOM,
            maxZoom: MAX_FLYER_ZOOM,
          });
          const clamped =
            result.zoom <= 1.0 && result.zoom < ts.startZoom
              ? { x: 0, y: 0 }
              : clampPan(result.pan, result.zoom);
          zoomRef.current = result.zoom;
          panRef.current = clamped;
          setZoomState(result.zoom);
          setPanState(clamped);
          emitCamera(result.zoom, clamped);
        } else if (e.touches.length === 1 && ts.mode === "pan") {
          const canTouchPan =
            isFullscreen ||
            zoomRef.current > 1.02 ||
            Math.abs(panRef.current.x) > 1 ||
            Math.abs(panRef.current.y) > 1;
          if (!canTouchPan) return;

          const t = e.touches[0];
          const dx = t.clientX - ts.startTouch.x;
          const dy = t.clientY - ts.startTouch.y;
          if (Math.abs(dx) > 6 || Math.abs(dy) > 6) {
            e.preventDefault();
            dragRef.current.moved = true;
            setIsPanning(true);
            const nextPan = clampPan({
              x: ts.startPan.x + dx,
              y: ts.startPan.y + dy,
            });
            panRef.current = nextPan;
            setPanState(nextPan);
            emitCamera(zoomRef.current, nextPan);
          }
        }
      };

      const handleTouchEnd = (e: TouchEvent) => {
        if (e.touches.length === 1) {
          // Seamless handoff from 2-finger pinch to 1-finger pan without jump
          const t = e.touches[0];
          touchStateRef.current = {
            mode: "pan",
            startZoom: zoomRef.current,
            startPan: { ...panRef.current },
            startDistance: 0,
            startMid: { x: t.clientX, y: t.clientY },
            startTouch: { x: t.clientX, y: t.clientY },
          };
        } else if (e.touches.length === 0) {
          touchStateRef.current.mode = "none";
          setIsPanning(false);
        }
      };

      vp.addEventListener("wheel", handleWheel, { passive: false });
      vp.addEventListener("gesturestart", handleGestureStart, { passive: false });
      vp.addEventListener("gesturechange", handleGestureChange, { passive: false });
      vp.addEventListener("gestureend", handleGestureEnd, { passive: false });
      vp.addEventListener("touchstart", handleTouchStart, { passive: false });
      vp.addEventListener("touchmove", handleTouchMove, { passive: false });
      vp.addEventListener("touchend", handleTouchEnd);
      vp.addEventListener("touchcancel", handleTouchEnd);

      return () => {
        vp.removeEventListener("wheel", handleWheel);
        vp.removeEventListener("gesturestart", handleGestureStart);
        vp.removeEventListener("gesturechange", handleGestureChange);
        vp.removeEventListener("gestureend", handleGestureEnd);
        vp.removeEventListener("touchstart", handleTouchStart);
        vp.removeEventListener("touchmove", handleTouchMove);
        vp.removeEventListener("touchend", handleTouchEnd);
        vp.removeEventListener("touchcancel", handleTouchEnd);
      };
    }, [isFullscreen, updateZoomAnchored, clampPan, emitCamera]);

    const handleToggleListForItem = useCallback(
      (it: FlyerItem) => {
        const already = isInList(it.id);
        if (already && onRemoveFromListByFlyerItemId) {
          onRemoveFromListByFlyerItemId(it.id);
        } else {
          onAddToList(it);
        }
        if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") {
          try {
            navigator.vibrate(15);
          } catch {
            // ignore unsupported haptics
          }
        }
        setRecentlyCircledId(it.id);
        setTimeout(() => {
          setRecentlyCircledId((curr) => (curr === it.id ? null : curr));
        }, 550);
      },
      [isInList, onAddToList, onRemoveFromListByFlyerItemId]
    );

    if (!visualCanvas) return null;

    // Rang de taille des zones : 0 = la plus grande ; les plus petites sont empilées au-dessus.
    const hotspotAreaRank = new Map<number, number>(
      [...visualCanvas.pageItems]
        .sort(
          (a, b) =>
            Math.abs((b.right - b.left) * (b.top - b.bottom)) - Math.abs((a.right - a.left) * (a.top - a.bottom)) ||
            a.id - b.id
        )
        .map((it, idx) => [it.id, idx])
    );

    const hasVisualFilter = visualFilter !== "all";
    const hasSearchMatches = Boolean(matchedItemIds && matchedItemIds.size > 0);

    return (
      <div
        ref={viewportRef}
        style={{
          ...backgroundStyle,
          touchAction: isFullscreen || zoom > 1.02 ? "none" : "pan-y",
        }}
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
            const nextPan = clampPan({ x: d.startPanX + dx, y: d.startPanY + dy });
            panRef.current = nextPan;
            setPanState(nextPan);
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
        className={`relative flex-1 overflow-hidden overscroll-none flex items-center justify-center select-none ${
          isFullscreen ? "h-full w-full" : `${minHeightClass} p-3 sm:p-4`
        } ${isPanning ? "cursor-grabbing" : quickCircleMode ? "cursor-crosshair" : "cursor-grab"}`}
      >
        {/* Pan-Only Transform Layer (NO scale() here -> native crisp Retina tile rendering!) */}
        <div
          style={{
            transform: `translate3d(${pan.x}px, ${pan.y}px, 0)`,
            width: `${visualCanvas.displayW}px`,
            height: `${visualCanvas.displayH}px`,
          }}
          className="relative bg-[#E9E4DA] shadow-[0_24px_70px_rgba(0,0,0,0.55)] rounded-md overflow-hidden shrink-0"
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

          {/* Subtle dim veil when hovering or filtering for crisp visual contrast */}
          {showHotspots &&
            ((hoveredItemId !== null && !isPanning) || hasVisualFilter || hasSearchMatches) && (
              <div
                className={`pointer-events-none absolute inset-0 transition-opacity duration-200 ${
                  hasVisualFilter || hasSearchMatches ? "bg-black/[0.16]" : "bg-black/[0.08]"
                }`}
              />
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
              const justCircled = recentlyCircledId === it.id;
              const nearBottom = topPx + hPx > visualCanvas.displayH - 56;

              const score10 = itemScores.get(it.id) ?? 5.5;
              const isHalal = (it.dietaryTags ?? []).includes("halal");
              const matchesDealFilter = visualFilter === "deals8" && score10 >= 8.0;
              const matchesHalalFilter = visualFilter === "halal" && isHalal;
              const matchesActiveVisualFilter = matchesDealFilter || matchesHalalFilter;

              const isSearchMatch = Boolean(matchedItemIds?.has(it.id));
              const isFocusedMatch = focusedMatchItemId === it.id;

              const handlePrimaryClick = (e: React.MouseEvent | React.KeyboardEvent) => {
                e.stopPropagation();
                if (dragRef.current.moved) {
                  dragRef.current.moved = false;
                  return;
                }
                if (quickCircleMode) {
                  handleToggleListForItem(it);
                } else {
                  onSelectItem(it);
                }
              };

              // V3.5 (P1-13) : repère discret au repos (fin pointillé doux) → on voit que c'est cliquable
              let ringClasses =
                "outline outline-1 outline-dashed outline-[#114B3C]/35 hover:outline-none hover:ring-2 hover:ring-white/90";
              if (hovered) {
                ringClasses = quickCircleMode
                  ? "scale-[1.02] bg-[#114B3C]/12 ring-[3px] ring-[#114B3C] shadow-[0_0_0_5px_rgba(255,255,255,0.9),0_14px_34px_rgba(0,0,0,0.42)]"
                  : "scale-[1.022] bg-white/[0.06] ring-[3px] ring-white shadow-[0_0_0_5px_rgba(17,75,60,0.85),0_14px_34px_rgba(0,0,0,0.42)]";
              } else if (isFocusedMatch) {
                ringClasses =
                  "ring-[4px] ring-[#F59E0B] bg-[#FEF3C7]/25 shadow-[0_0_28px_rgba(245,158,11,0.85)] animate-pulse";
              } else if (isSearchMatch) {
                ringClasses =
                  "ring-[3px] ring-[#F59E0B] bg-[#FEF3C7]/20 shadow-[0_0_18px_rgba(245,158,11,0.6)]";
              } else if (added) {
                ringClasses = justCircled
                  ? "ring-[4px] ring-[#114B3C] bg-[#114B3C]/20 shadow-[0_0_22px_rgba(17,75,60,0.65)] scale-[1.03]"
                  : "ring-[3px] ring-[#114B3C] bg-[#114B3C]/12 shadow-md";
              } else if (matchesDealFilter) {
                ringClasses =
                  "ring-[3px] ring-[#F59E0B] bg-[#FFFBEB]/18 shadow-[0_0_20px_rgba(245,158,11,0.55)]";
              } else if (matchesHalalFilter) {
                ringClasses =
                  "ring-[3px] ring-[#10B981] bg-[#ECFDF5]/18 shadow-[0_0_20px_rgba(16,185,129,0.55)]";
              } else if (hasVisualFilter || hasSearchMatches) {
                ringClasses = "opacity-40 hover:opacity-100 hover:ring-2 hover:ring-white/80";
              }

              return (
                <div
                  key={it.id}
                  role="button"
                  tabIndex={0}
                  onMouseEnter={() => setHoveredItemId(it.id)}
                  onMouseLeave={() => setHoveredItemId((cur) => (cur === it.id ? null : cur))}
                  onClick={handlePrimaryClick}
                  onDoubleClick={(e) => {
                    if (quickCircleMode) e.stopPropagation();
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      handlePrimaryClick(e);
                    }
                  }}
                  style={{
                    position: "absolute",
                    left: `${leftPx}px`,
                    top: `${topPx}px`,
                    width: `${wPx}px`,
                    height: `${hPx}px`,
                    // V3.6.2 (retest 2) : une zone plus PETITE passe toujours au-dessus d'une plus grande
                    // qui la recouvre (Flipp superpose parfois une grande zone « Voir circulaire » sans
                    // prix : le clic encerclait/ajoutait ce « rappel » au lieu du produit visé). L'état
                    // (survol, recherche, filtre, dans la liste) ne départage qu'à taille égale.
                    zIndex: hovered
                      ? 1000
                      : 10 +
                        (hotspotAreaRank.get(it.id) ?? 0) * 4 +
                        (isFocusedMatch ? 3 : isSearchMatch ? 2 : matchesActiveVisualFilter || added ? 1 : 0),
                  }}
                  className={`group rounded-xl transition-all duration-200 ease-out ${
                    quickCircleMode ? "cursor-crosshair" : "cursor-pointer"
                  } ${ringClasses}`}
                >
                  {/* Top-left badge for Deal 8/10+, Halal filter, or Search Match */}
                  {!hovered && (isFocusedMatch || matchesDealFilter || matchesHalalFilter) && (
                    <span
                      className={`absolute top-1.5 left-1.5 inline-flex items-center gap-0.5 rounded-full px-2 py-0.5 text-[10px] font-extrabold shadow-md ${
                        isFocusedMatch
                          ? "bg-[#F59E0B] text-[#181C1A]"
                          : matchesDealFilter
                            ? "bg-[#B87A14] text-white"
                            : "bg-[#114B3C] text-white"
                      }`}
                    >
                      {isFocusedMatch
                        ? "🔍 Résultat"
                        : matchesDealFilter
                          ? `🔥 ${score10.toFixed(1).replace(".", ",")}/10`
                          : "🌙 Halal"}
                    </span>
                  )}

                  {/* Corner crisp tick badge when already in list */}
                  {added && !hovered && (
                    <span className="absolute top-1.5 right-1.5 inline-flex items-center gap-0.5 rounded-full bg-[#114B3C] px-2 py-0.5 text-[10px] font-extrabold text-white shadow-md">
                      <Check className="h-3 w-3" />
                      {quickCircleMode ? "Dans ma liste" : "Liste"}
                    </span>
                  )}

                  {/* Sleek Floating Product Preview & Quick-Add / Fiche Pill on Hover */}
                  {hovered && (
                    // V3.6.2 : la pastille déborde de 40 px hors de la zone → elle ne capte plus les clics
                    // (sauf sur ses boutons), sinon cliquer le produit voisin agissait sur celui-ci.
                    <div
                      className={`pointer-events-none absolute left-1/2 -translate-x-1/2 flex items-center gap-1.5 rounded-full bg-[#111513]/94 backdrop-blur-md border border-white/20 pl-2.5 pr-1.5 py-1 text-white shadow-2xl whitespace-nowrap max-w-[330px] transition-all duration-150 ${
                        nearBottom ? "-top-10" : "-bottom-10"
                      }`}
                    >
                      <span className="text-xs shrink-0">{getFoodEmoji(it.name, it.aisle)}</span>
                      <span className="text-[11px] font-bold truncate max-w-[130px]">
                        {it.name}
                      </span>
                      {it.price !== null && (
                        <span className="font-mono text-xs font-black text-[#FFD100] shrink-0">
                          {formatCAD(it.price)}
                        </span>
                      )}
                      {score10 >= 8.0 && (
                        <span className="rounded-full bg-[#B87A14]/90 px-1.5 py-0.5 font-mono text-[9px] font-extrabold text-white shrink-0">
                          {score10.toFixed(1).replace(".", ",")}/10
                        </span>
                      )}

                      {quickCircleMode ? (
                        <>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleToggleListForItem(it);
                            }}
                            aria-label={added ? `Retirer ${it.name} de la liste` : `Encercler ${it.name}`}
                            className={`pointer-events-auto inline-flex items-center gap-0.5 rounded-full px-2 py-0.5 text-[10px] font-extrabold shrink-0 cursor-pointer ${
                              added
                                ? "bg-[#114B3C] text-white"
                                : "bg-[#D94E28] text-white"
                            }`}
                          >
                            {added ? <Check className="h-3 w-3" /> : <Plus className="h-3 w-3" />}
                            {added ? "Retirer" : "Encercler"}
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onSelectItem(it);
                            }}
                            className="pointer-events-auto inline-flex items-center gap-0.5 rounded-full bg-white/15 hover:bg-white/30 px-2 py-0.5 text-[10px] font-bold text-white transition cursor-pointer shrink-0"
                            title="Ouvrir la fiche complète et l'historique de prix"
                          >
                            <BarChart3 className="h-3 w-3" />
                            Fiche
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleToggleListForItem(it);
                          }}
                          className={`pointer-events-auto inline-flex items-center gap-0.5 rounded-full px-2 py-0.5 text-[10px] font-extrabold transition cursor-pointer shrink-0 ${
                            added
                              ? "bg-[#114B3C] text-white"
                              : "bg-[#D94E28] text-white hover:bg-[#114B3C]"
                          }`}
                        >
                          {added ? <Check className="h-3 w-3" /> : <Plus className="h-3 w-3" />}
                          {added ? "Ajouté" : "Liste"}
                        </button>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
        </div>
      </div>
    );
  }
);
