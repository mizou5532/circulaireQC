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
  computeOneHandedDragZoom,
  computePageTileUrls,
  computePinchGeometry,
  computePinchTransform,
  computeSmoothWheelZoomFactor,
  DEFAULT_FLYER_START_ZOOM,
  MAX_FLYER_ZOOM_LEVEL,
  MIN_FLYER_ZOOM_LEVEL,
  normalizeWheelDelta,
  resolveWheelAction,
  shouldCaptureWheelPan,
  topAlignedPan,
  type FlyerInputMode,
  type FlyerZoomSensitivity,
  type WheelDetectedDevice,
} from "@/lib/flyer-gestures";
import { compactTimingBadge, resolveOfferTiming } from "@/lib/offer-timing";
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
  /** V4.1 : afficher les offres expirées (estompées) ou les masquer sur le circulaire */
  showExpiredHotspots?: boolean;
  quickCircleMode: boolean;
  visualFilter: VisualFilterMode;
  itemScores: Map<number, number>;
  matchedItemIds?: Set<number>;
  focusedMatchItemId?: number | null;
  /** V4.3 : libellé de la pastille de l'article ciblé (saut depuis une autre offre). */
  focusBadgeLabel?: string | null;
  /** V4.3 : centrer (et zoomer) automatiquement sur cet article dès qu'il est sur la page affichée. */
  autoCenterItemId?: number | null;
  onAutoCenterDone?: () => void;
  /** V4 (Combo D) : article actuellement inspecté dans le panneau latéral droit */
  selectedItemId?: number | null;
  /** V4 : mode multi-accessoires (Auto = Souris B + Trackpad A + Tactile A) */
  inputMode?: FlyerInputMode;
  zoomSensitivity?: FlyerZoomSensitivity;
  inertiaEnabled?: boolean;
  /** V4.1 : zoom de départ configurable (défaut 0.60 = 60 %) & retour en haut au changement de page */
  defaultZoom?: number;
  scrollTopOnPageChange?: boolean;
  onDetectedDeviceChange?: (device: WheelDetectedDevice | "touch") => void;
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
export const MIN_FLYER_ZOOM = MIN_FLYER_ZOOM_LEVEL;
export const MAX_FLYER_ZOOM = MAX_FLYER_ZOOM_LEVEL;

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
      showExpiredHotspots = true,
      quickCircleMode,
      visualFilter,
      itemScores,
      matchedItemIds,
      focusedMatchItemId,
      focusBadgeLabel,
      autoCenterItemId = null,
      onAutoCenterDone,
      selectedItemId = null,
      inputMode = "auto",
      zoomSensitivity = "normal",
      inertiaEnabled = true,
      defaultZoom = DEFAULT_FLYER_START_ZOOM,
      scrollTopOnPageChange = true,
      onDetectedDeviceChange,
      isInList,
      onSelectItem,
      onAddToList,
      onRemoveFromListByFlyerItemId,
      onZoomChange,
      minHeightClass = "min-h-[68vh]",
      initialZoom = DEFAULT_FLYER_START_ZOOM,
      prefetchPage = null,
    },
    ref
  ) {
    const viewportRef = useRef<HTMLDivElement | null>(null);
    const stageRef = useRef<HTMLDivElement | null>(null);

    const startZoom = Math.max(
      MIN_FLYER_ZOOM,
      Math.min(MAX_FLYER_ZOOM, initialZoom || defaultZoom || DEFAULT_FLYER_START_ZOOM)
    );
    const [committedZoom, setCommittedZoom] = useState(startZoom);
    const [committedPan, setCommittedPan] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
    const [isPanning, setIsPanning] = useState(false);
    const [hoveredItemId, setHoveredItemId] = useState<number | null>(null);
    const [recentlyCircledId, setRecentlyCircledId] = useState<number | null>(null);

    // Live GPU physics camera (updated at 60/120fps via rAF with ZERO React re-renders during gestures!)
    const camRef = useRef({
      zoom: startZoom,
      panX: 0,
      panY: 0,
      targetZoom: startZoom,
      targetPanX: 0,
      targetPanY: 0,
      committedZoom: startZoom,
      vx: 0,
      vy: 0,
      dragging: false,
      rafId: null as number | null,
      settleTimer: null as number | null,
      lastEmitTs: 0,
    });

    const userInteractedRef = useRef(false);
    const prefsRef = useRef({
      inputMode,
      zoomSensitivity,
      inertiaEnabled,
      defaultZoom,
      scrollTopOnPageChange,
    });
    const canvasDimsRef = useRef<{ displayW: number; displayH: number }>({
      displayW: baseFitW,
      displayH: baseFitH,
    });

    useEffect(() => {
      prefsRef.current = {
        inputMode,
        zoomSensitivity,
        inertiaEnabled,
        defaultZoom,
        scrollTopOnPageChange,
      };
    }, [inputMode, zoomSensitivity, inertiaEnabled, defaultZoom, scrollTopOnPageChange]);

    const dragRef = useRef({
      active: false,
      moved: false,
      startClientX: 0,
      startClientY: 0,
      lastClientX: 0,
      lastClientY: 0,
      startPanX: 0,
      startPanY: 0,
    });

    const safariGestureRef = useRef({
      active: false,
      startZoom: 1,
      startPan: { x: 0, y: 0 },
      clientX: 0,
      clientY: 0,
    });

    const touchStateRef = useRef<{
      mode: "none" | "pan" | "pinch" | "one_hand_zoom";
      startZoom: number;
      startPan: { x: number; y: number };
      startDistance: number;
      startMid: { x: number; y: number };
      startTouch: { x: number; y: number };
      lastTouch: { x: number; y: number };
      lastTapTs: number;
      lastTapX: number;
      lastTapY: number;
      anchorX: number;
      anchorY: number;
      oneHandMoved: boolean;
    }>({
      mode: "none",
      startZoom: 1,
      startPan: { x: 0, y: 0 },
      startDistance: 0,
      startMid: { x: 0, y: 0 },
      startTouch: { x: 0, y: 0 },
      lastTouch: { x: 0, y: 0 },
      lastTapTs: 0,
      lastTapX: 0,
      lastTapY: 0,
      anchorX: 0,
      anchorY: 0,
      oneHandMoved: false,
    });

    const clampPan = useCallback(
      (candidate: { x: number; y: number }, targetZoom = camRef.current.targetZoom) => {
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

    const applyGpuTransform = useCallback(() => {
      const stage = stageRef.current;
      if (!stage) return;
      const c = camRef.current;
      const ratio = c.zoom / Math.max(0.01, c.committedZoom);
      if (Math.abs(ratio - 1) < 0.0005) {
        stage.style.transform = `translate3d(${c.panX}px, ${c.panY}px, 0)`;
      } else {
        stage.style.transform = `translate3d(${c.panX}px, ${c.panY}px, 0) scale(${ratio})`;
      }
    }, []);

    const scheduleSettleCommit = useCallback(() => {
      const c = camRef.current;
      if (c.settleTimer !== null) {
        window.clearTimeout(c.settleTimer);
      }
      c.settleTimer = window.setTimeout(() => {
        c.settleTimer = null;
        if (c.dragging || c.rafId !== null) return;
        const finalZoom = Math.max(
          MIN_FLYER_ZOOM,
          Math.min(MAX_FLYER_ZOOM, Math.round(c.zoom * 1000) / 1000)
        );
        const finalPan = { x: Math.round(c.panX), y: Math.round(c.panY) };
        c.zoom = finalZoom;
        c.targetZoom = finalZoom;
        c.committedZoom = finalZoom;
        c.panX = finalPan.x;
        c.panY = finalPan.y;
        c.targetPanX = finalPan.x;
        c.targetPanY = finalPan.y;
        setCommittedZoom(finalZoom);
        setCommittedPan(finalPan);
        onZoomChange?.(finalZoom, finalPan);
      }, 140);
    }, [onZoomChange]);

    const startPhysicsLoop = useCallback(() => {
      const c = camRef.current;
      if (c.rafId !== null) return;

      const tick = (ts: number) => {
        let active = false;

        // Flick momentum inertia when released
        if (!c.dragging && prefsRef.current.inertiaEnabled) {
          if (Math.abs(c.vx) > 0.25 || Math.abs(c.vy) > 0.25) {
            const next = clampPan(
              { x: c.targetPanX + c.vx, y: c.targetPanY + c.vy },
              c.targetZoom
            );
            c.targetPanX = next.x;
            c.targetPanY = next.y;
            c.vx *= 0.91;
            c.vy *= 0.91;
            active = true;
          } else {
            c.vx = 0;
            c.vy = 0;
          }
        }

        const dz = c.targetZoom - c.zoom;
        const dx = c.targetPanX - c.panX;
        const dy = c.targetPanY - c.panY;

        if (Math.abs(dz) > 0.0006 || Math.abs(dx) > 0.25 || Math.abs(dy) > 0.25) {
          c.zoom += dz * 0.28;
          c.panX += dx * 0.3;
          c.panY += dy * 0.3;
          active = true;
        } else {
          c.zoom = c.targetZoom;
          c.panX = c.targetPanX;
          c.panY = c.targetPanY;
        }

        applyGpuTransform();

        // Throttled HUD percentage callback (~15 fps max during motion, zero jank)
        if (ts - c.lastEmitTs > 65) {
          c.lastEmitTs = ts;
          onZoomChange?.(c.zoom, { x: Math.round(c.panX), y: Math.round(c.panY) });
        }

        if (active || c.dragging) {
          c.rafId = requestAnimationFrame(tick);
        } else {
          c.rafId = null;
          onZoomChange?.(c.zoom, { x: Math.round(c.panX), y: Math.round(c.panY) });
          scheduleSettleCommit();
        }
      };

      c.rafId = requestAnimationFrame(tick);
    }, [applyGpuTransform, clampPan, onZoomChange, scheduleSettleCommit]);

    const computeTopPan = useCallback(
      (targetZoom: number) => {
        const vp = viewportRef.current;
        const rect = vp?.getBoundingClientRect();
        const vpH = rect?.height || baseFitH;
        const dispH = canvasDimsRef.current.displayH * targetZoom;
        if (dispH <= vpH) return { x: 0, y: 0 };
        const raw = topAlignedPan(dispH, vpH);
        // +12px breathing room so the top border of the circular sits crisply below the top bar
        return { x: 0, y: raw.y + 12 };
      },
      [baseFitH]
    );

    const doesPageFitViewport = useCallback(
      (targetZoom: number) => {
        const vp = viewportRef.current;
        const rect = vp?.getBoundingClientRect();
        const vpW = rect?.width || baseFitW;
        const vpH = rect?.height || baseFitH;
        const dispW = canvasDimsRef.current.displayW * targetZoom;
        const dispH = canvasDimsRef.current.displayH * targetZoom;
        return dispW <= vpW + 2 && dispH <= vpH + 2;
      },
      [baseFitW, baseFitH]
    );

    const resetCamera = useCallback(() => {
      const c = camRef.current;
      const targetZ = Math.max(
        MIN_FLYER_ZOOM,
        Math.min(MAX_FLYER_ZOOM, prefsRef.current.defaultZoom || DEFAULT_FLYER_START_ZOOM)
      );
      const topPan = prefsRef.current.scrollTopOnPageChange
        ? computeTopPan(targetZ)
        : { x: 0, y: 0 };
      userInteractedRef.current = false;
      c.vx = 0;
      c.vy = 0;
      c.targetZoom = targetZ;
      c.targetPanX = topPan.x;
      c.targetPanY = topPan.y;
      startPhysicsLoop();
    }, [computeTopPan, startPhysicsLoop]);

    const zoomAnchoredTo = useCallback(
      (nextZoomRaw: number, clientX?: number, clientY?: number, immediate = false) => {
        const c = camRef.current;
        const prevZoom = c.targetZoom;
        const nextZoom = Math.max(MIN_FLYER_ZOOM, Math.min(MAX_FLYER_ZOOM, nextZoomRaw));
        if (Math.abs(nextZoom - prevZoom) < 0.0005) return;

        userInteractedRef.current = true;
        const ratio = nextZoom / Math.max(0.01, prevZoom);
        const vp = viewportRef.current;
        let nextPan = { x: c.targetPanX, y: c.targetPanY };

        if (doesPageFitViewport(nextZoom) && nextZoom < prevZoom) {
          nextPan = { x: 0, y: 0 };
        } else if (vp && clientX !== undefined && clientY !== undefined) {
          const rect = vp.getBoundingClientRect();
          const cx = clientX - (rect.left + rect.width / 2);
          const cy = clientY - (rect.top + rect.height / 2);
          nextPan = clampPan(
            {
              x: cx - (cx - c.targetPanX) * ratio,
              y: cy - (cy - c.targetPanY) * ratio,
            },
            nextZoom
          );
        } else {
          nextPan = clampPan(
            {
              x: c.targetPanX * ratio,
              y: c.targetPanY * ratio,
            },
            nextZoom
          );
        }

        c.targetZoom = nextZoom;
        c.targetPanX = nextPan.x;
        c.targetPanY = nextPan.y;
        c.vx = 0;
        c.vy = 0;

        if (immediate) {
          c.zoom = nextZoom;
          c.panX = nextPan.x;
          c.panY = nextPan.y;
          applyGpuTransform();
          onZoomChange?.(nextZoom, { x: Math.round(nextPan.x), y: Math.round(nextPan.y) });
          scheduleSettleCommit();
        } else {
          startPhysicsLoop();
        }
      },
      [
        applyGpuTransform,
        clampPan,
        doesPageFitViewport,
        onZoomChange,
        scheduleSettleCommit,
        startPhysicsLoop,
      ]
    );

    /**
     * ULTRA-HD ZERO-BLUR WISHABI TMS ENGINE:
     * - ALWAYS loads maximum native resolution (res = 1.0, 2560px-4096px) from zoom >= 0.78!
     * - GPU transforms smoothly during gestures, then commits native displayW x displayH on settle!
     */
    const visualCanvas = useMemo(() => {
      if (!detail.flyer.path || !detail.flyer.resolutions.length) {
        return null;
      }
      const resolutions = detail.flyer.resolutions;
      const zoomIdx =
        committedZoom < 0.78 && resolutions.length >= 2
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
      const totalScale = fitScale * committedZoom;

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
    }, [detail, activePage, committedZoom, baseFitW, baseFitH]);

    // Precompute limited-day / expired timing for each hotspot on the active page
    const itemTimingMap = useMemo(() => {
      const map = new Map<number, ReturnType<typeof resolveOfferTiming>>();
      if (!visualCanvas) return map;
      const now = new Date();
      for (const it of visualCanvas.pageItems) {
        map.set(it.id, resolveOfferTiming(it, now));
      }
      return map;
    }, [visualCanvas]);

    useEffect(() => {
      if (!visualCanvas) return;
      canvasDimsRef.current = {
        displayW: visualCanvas.baseDisplayW,
        displayH: visualCanvas.baseDisplayH,
      };
      camRef.current.committedZoom = committedZoom;
      applyGpuTransform();
    }, [visualCanvas, committedZoom, applyGpuTransform]);

    // Cleanup rAF & settle timers on unmount
    useEffect(() => {
      const c = camRef.current;
      return () => {
        if (c.rafId !== null) cancelAnimationFrame(c.rafId);
        if (c.settleTimer !== null) window.clearTimeout(c.settleTimer);
      };
    }, []);

    // V4.1 : Toujours aligner EXACTEMENT en HAUT de la page à l'ouverture et à chaque changement de page
    // (quel que soit le niveau de zoom : 40 %, 60 %, 100 %, 150 % — et y compris après ResizeObserver).
    const baseDisplayH = visualCanvas?.baseDisplayH ?? baseFitH;
    useEffect(() => {
      if (!scrollTopOnPageChange) return;
      if (userInteractedRef.current) return;
      const raf = requestAnimationFrame(() => {
        if (userInteractedRef.current) return;
        const topPan = computeTopPan(camRef.current.zoom);
        camRef.current.panX = topPan.x;
        camRef.current.panY = topPan.y;
        camRef.current.targetPanX = topPan.x;
        camRef.current.targetPanY = topPan.y;
        setCommittedPan(topPan);
        applyGpuTransform();
        onZoomChange?.(camRef.current.zoom, topPan);
      });
      return () => cancelAnimationFrame(raf);
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [activePage.id, baseDisplayH, baseFitH, scrollTopOnPageChange]);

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
        if (!visualCanvas) return;
        userInteractedRef.current = true;
        const targetZ = Math.max(camRef.current.targetZoom, 1.35);
        const s = visualCanvas.fitScale * targetZ;
        const itemCenterX =
          (((item.left + item.right) / 2) / visualCanvas.res - visualCanvas.pageLeftPx) * s;
        const itemCenterY =
          (-((item.top + item.bottom) / 2) / visualCanvas.res - visualCanvas.pageTopPx) * s;
        const dispW = visualCanvas.baseDisplayW * targetZ;
        const dispH = visualCanvas.baseDisplayH * targetZ;
        const nextPan = clampPan(
          {
            x: Math.round(dispW / 2 - itemCenterX),
            y: Math.round(dispH / 2 - itemCenterY),
          },
          targetZ
        );
        camRef.current.targetZoom = targetZ;
        camRef.current.targetPanX = nextPan.x;
        camRef.current.targetPanY = nextPan.y;
        camRef.current.vx = 0;
        camRef.current.vy = 0;
        startPhysicsLoop();
      },
      [visualCanvas, clampPan, startPhysicsLoop]
    );

    // V4.3 : saut précis depuis l'Aperçu d'offre / Favoris / Fiche — on recentre tant que la mise en page
    // se stabilise (ResizeObserver), puis on rend la main à l'utilisateur.
    useEffect(() => {
      if (!visualCanvas || autoCenterItemId === null) return;
      const target = visualCanvas.pageItems.find((it) => it.id === autoCenterItemId);
      if (!target) return;
      const centerTimer = window.setTimeout(() => centerOnItem(target), 140);
      const doneTimer = window.setTimeout(() => onAutoCenterDone?.(), 1400);
      return () => {
        window.clearTimeout(centerTimer);
        window.clearTimeout(doneTimer);
      };
    }, [visualCanvas, autoCenterItemId, centerOnItem, onAutoCenterDone]);

    useImperativeHandle(
      ref,
      () => ({
        zoomBy: (delta: number) => zoomAnchoredTo(camRef.current.targetZoom + delta),
        setZoom: (nextZoom: number) => zoomAnchoredTo(nextZoom),
        resetCamera,
        centerOnItem,
      }),
      [zoomAnchoredTo, resetCamera, centerOnItem]
    );

    /**
     * V4 MULTI-ACCESSORY GPU NAVIGATION ENGINE:
     * - Mouse (Mode B or Auto): direct smooth wheel zoom anchored under cursor + drag with inertia.
     * - MacBook Trackpad (Mode A or Auto): 2-finger pinch -> continuous GPU zoom, 2-finger swipe -> smooth X/Y pan.
     * - Phone Touchscreen (Mode A): 2-finger pinch anchored under fingers + 1-finger pan with flick inertia
     *   + Google/Apple Maps 1-HANDED ZOOM (double-tap, hold & drag up/down).
     */
    useEffect(() => {
      const vp = viewportRef.current;
      if (!vp) return;

      const handleWheel = (e: WheelEvent) => {
        if (safariGestureRef.current.active) {
          e.preventDefault();
          return;
        }

        const { action, detectedDevice } = resolveWheelAction(e, prefsRef.current.inputMode);
        onDetectedDeviceChange?.(detectedDevice);

        if (action === "zoom") {
          e.preventDefault();
          const factor = computeSmoothWheelZoomFactor({
            deltaY: e.deltaY,
            deltaMode: e.deltaMode,
            isPinch: detectedDevice === "pinch",
            sensitivity: prefsRef.current.zoomSensitivity,
          });
          // Trackpad pinch feels best with instant 1:1 tracking; notched mouse wheel uses silky spring interpolation
          const immediate = detectedDevice === "pinch" && Math.abs(e.deltaY) < 40;
          zoomAnchoredTo(camRef.current.targetZoom * factor, e.clientX, e.clientY, immediate);
          return;
        }

        // Non-zoom wheel / 2-finger MacBook trackpad scroll -> smooth pan!
        const c = camRef.current;
        const pageOverflows = !doesPageFitViewport(c.targetZoom);
        const capturePan =
          pageOverflows ||
          shouldCaptureWheelPan({
            isFullscreen,
            zoom: c.targetZoom,
            pan: { x: c.targetPanX, y: c.targetPanY },
            deltaX: e.deltaX,
            deltaY: e.deltaY,
          });

        if (!capturePan) {
          return;
        }

        e.preventDefault();
        userInteractedRef.current = true;
        const dx = normalizeWheelDelta(e.deltaX, e.deltaMode);
        const dy = normalizeWheelDelta(e.deltaY, e.deltaMode);
        const nextPan = clampPan(
          { x: c.targetPanX - dx, y: c.targetPanY - dy },
          c.targetZoom
        );
        c.targetPanX = nextPan.x;
        c.targetPanY = nextPan.y;
        c.panX = nextPan.x;
        c.panY = nextPan.y;
        c.vx = 0;
        c.vy = 0;
        applyGpuTransform();
        setHoveredItemId(null);
        scheduleSettleCommit();
      };

      // macOS Safari native trackpad pinch (gesturestart / gesturechange / gestureend)
      const handleGestureStart = (rawEvent: Event) => {
        const e = rawEvent as SafariGestureEvent;
        e.preventDefault();
        userInteractedRef.current = true;
        onDetectedDeviceChange?.("pinch");
        const rect = vp.getBoundingClientRect();
        safariGestureRef.current = {
          active: true,
          startZoom: camRef.current.zoom,
          startPan: { x: camRef.current.panX, y: camRef.current.panY },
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
          Math.min(MAX_FLYER_ZOOM, g.startZoom * e.scale)
        );
        const ratio = nextZoom / Math.max(0.01, g.startZoom);
        const nextPan =
          doesPageFitViewport(nextZoom) && nextZoom < g.startZoom
            ? { x: 0, y: 0 }
            : clampPan(
                {
                  x: cx - (cx - g.startPan.x) * ratio,
                  y: cy - (cy - g.startPan.y) * ratio,
                },
                nextZoom
              );
        const c = camRef.current;
        c.zoom = nextZoom;
        c.targetZoom = nextZoom;
        c.panX = nextPan.x;
        c.panY = nextPan.y;
        c.targetPanX = nextPan.x;
        c.targetPanY = nextPan.y;
        applyGpuTransform();
        onZoomChange?.(nextZoom, { x: Math.round(nextPan.x), y: Math.round(nextPan.y) });
      };

      const handleGestureEnd = (rawEvent: Event) => {
        rawEvent.preventDefault();
        safariGestureRef.current.active = false;
        scheduleSettleCommit();
      };

      // Touchscreen: 2-finger pinch + 1-finger pan with inertia + 1-HANDED double-tap & drag zoom!
      const handleTouchStart = (e: TouchEvent) => {
        onDetectedDeviceChange?.("touch");
        const c = camRef.current;
        c.vx = 0;
        c.vy = 0;

        if (e.touches.length === 2) {
          e.preventDefault();
          userInteractedRef.current = true;
          const t0 = e.touches[0];
          const t1 = e.touches[1];
          const geom = computePinchGeometry(
            { x: t0.clientX, y: t0.clientY },
            { x: t1.clientX, y: t1.clientY }
          );
          touchStateRef.current = {
            ...touchStateRef.current,
            mode: "pinch",
            startZoom: c.zoom,
            startPan: { x: c.panX, y: c.panY },
            startDistance: geom.distance,
            startMid: { x: geom.midX, y: geom.midY },
            startTouch: { x: geom.midX, y: geom.midY },
            lastTouch: { x: geom.midX, y: geom.midY },
          };
          c.dragging = true;
          dragRef.current.moved = true;
          setIsPanning(true);
        } else if (e.touches.length === 1) {
          const t = e.touches[0];
          const now = Date.now();
          const ts = touchStateRef.current;
          const isDoubleTap =
            now - ts.lastTapTs < 320 &&
            Math.hypot(t.clientX - ts.lastTapX, t.clientY - ts.lastTapY) < 42;

          if (isDoubleTap && !quickCircleMode) {
            e.preventDefault();
            userInteractedRef.current = true;
            touchStateRef.current = {
              ...ts,
              mode: "one_hand_zoom",
              startZoom: c.zoom,
              startPan: { x: c.panX, y: c.panY },
              startTouch: { x: t.clientX, y: t.clientY },
              lastTouch: { x: t.clientX, y: t.clientY },
              anchorX: t.clientX,
              anchorY: t.clientY,
              oneHandMoved: false,
              lastTapTs: 0,
            };
            c.dragging = true;
            dragRef.current.moved = true;
          } else {
            touchStateRef.current = {
              ...ts,
              mode: "pan",
              startZoom: c.zoom,
              startPan: { x: c.panX, y: c.panY },
              startDistance: 0,
              startMid: { x: t.clientX, y: t.clientY },
              startTouch: { x: t.clientX, y: t.clientY },
              lastTouch: { x: t.clientX, y: t.clientY },
              lastTapTs: now,
              lastTapX: t.clientX,
              lastTapY: t.clientY,
              oneHandMoved: false,
            };
            dragRef.current.moved = false;
          }
        }
      };

      const handleTouchMove = (e: TouchEvent) => {
        const ts = touchStateRef.current;
        const c = camRef.current;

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
            doesPageFitViewport(result.zoom) && result.zoom < ts.startZoom
              ? { x: 0, y: 0 }
              : clampPan(result.pan, result.zoom);
          c.zoom = result.zoom;
          c.targetZoom = result.zoom;
          c.panX = clamped.x;
          c.panY = clamped.y;
          c.targetPanX = clamped.x;
          c.targetPanY = clamped.y;
          applyGpuTransform();
          onZoomChange?.(result.zoom, { x: Math.round(clamped.x), y: Math.round(clamped.y) });
        } else if (e.touches.length === 1 && ts.mode === "one_hand_zoom") {
          e.preventDefault();
          const t = e.touches[0];
          const dy = t.clientY - ts.startTouch.y;
          if (Math.abs(dy) > 8) {
            ts.oneHandMoved = true;
            setIsPanning(true);
            const nextZoom = computeOneHandedDragZoom({
              startZoom: ts.startZoom,
              deltaY: dy,
              minZoom: MIN_FLYER_ZOOM,
              maxZoom: MAX_FLYER_ZOOM,
              sensitivity: prefsRef.current.zoomSensitivity,
            });
            const rect = vp.getBoundingClientRect();
            const cx = ts.anchorX - (rect.left + rect.width / 2);
            const cy = ts.anchorY - (rect.top + rect.height / 2);
            const ratio = nextZoom / Math.max(0.01, ts.startZoom);
            const nextPan =
              doesPageFitViewport(nextZoom) && nextZoom < ts.startZoom
                ? { x: 0, y: 0 }
                : clampPan(
                    {
                      x: cx - (cx - ts.startPan.x) * ratio,
                      y: cy - (cy - ts.startPan.y) * ratio,
                    },
                    nextZoom
                  );
            c.zoom = nextZoom;
            c.targetZoom = nextZoom;
            c.panX = nextPan.x;
            c.panY = nextPan.y;
            c.targetPanX = nextPan.x;
            c.targetPanY = nextPan.y;
            applyGpuTransform();
            onZoomChange?.(nextZoom, { x: Math.round(nextPan.x), y: Math.round(nextPan.y) });
          }
        } else if (e.touches.length === 1 && ts.mode === "pan") {
          const canTouchPan =
            isFullscreen ||
            !doesPageFitViewport(c.zoom) ||
            c.zoom > 1.02 ||
            Math.abs(c.panX) > 1 ||
            Math.abs(c.panY) > 1;
          if (!canTouchPan) return;

          const t = e.touches[0];
          const dx = t.clientX - ts.startTouch.x;
          const dy = t.clientY - ts.startTouch.y;
          if (Math.abs(dx) > 6 || Math.abs(dy) > 6) {
            e.preventDefault();
            userInteractedRef.current = true;
            const stepX = t.clientX - ts.lastTouch.x;
            const stepY = t.clientY - ts.lastTouch.y;
            ts.lastTouch = { x: t.clientX, y: t.clientY };
            c.vx = stepX * 0.9;
            c.vy = stepY * 0.9;
            c.dragging = true;
            dragRef.current.moved = true;
            setIsPanning(true);
            const nextPan = clampPan({
              x: ts.startPan.x + dx,
              y: ts.startPan.y + dy,
            });
            c.panX = nextPan.x;
            c.panY = nextPan.y;
            c.targetPanX = nextPan.x;
            c.targetPanY = nextPan.y;
            applyGpuTransform();
          }
        }
      };

      const handleTouchEnd = (e: TouchEvent) => {
        const ts = touchStateRef.current;
        const c = camRef.current;

        if (e.touches.length === 1) {
          // Seamless handoff from 2-finger pinch to 1-finger pan without jump
          const t = e.touches[0];
          touchStateRef.current = {
            ...ts,
            mode: "pan",
            startZoom: c.zoom,
            startPan: { x: c.panX, y: c.panY },
            startDistance: 0,
            startMid: { x: t.clientX, y: t.clientY },
            startTouch: { x: t.clientX, y: t.clientY },
            lastTouch: { x: t.clientX, y: t.clientY },
          };
        } else if (e.touches.length === 0) {
          c.dragging = false;
          setIsPanning(false);
          if (ts.mode === "one_hand_zoom" && !ts.oneHandMoved) {
            // Quick double-tap without drag -> toggle default zoom <-> 150%
            if (c.targetZoom > 1.25) {
              resetCamera();
            } else {
              zoomAnchoredTo(1.5, ts.anchorX, ts.anchorY, false);
            }
          } else if (Math.abs(c.vx) > 1.2 || Math.abs(c.vy) > 1.2) {
            startPhysicsLoop();
          } else {
            scheduleSettleCommit();
          }
          touchStateRef.current.mode = "none";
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
    }, [
      isFullscreen,
      quickCircleMode,
      zoomAnchoredTo,
      clampPan,
      doesPageFitViewport,
      applyGpuTransform,
      onZoomChange,
      onDetectedDeviceChange,
      resetCamera,
      scheduleSettleCommit,
      startPhysicsLoop,
    ]);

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

    const hasVisualFilter = visualFilter !== "all";
    const hasSearchMatches = Boolean(matchedItemIds && matchedItemIds.size > 0);

    return (
      <div
        ref={viewportRef}
        style={{
          ...backgroundStyle,
          touchAction: "none",
        }}
        onMouseDown={(e) => {
          if (e.button !== 0) return;
          const c = camRef.current;
          c.vx = 0;
          c.vy = 0;
          dragRef.current = {
            active: true,
            moved: false,
            startClientX: e.clientX,
            startClientY: e.clientY,
            lastClientX: e.clientX,
            lastClientY: e.clientY,
            startPanX: c.panX,
            startPanY: c.panY,
          };
        }}
        onMouseMove={(e) => {
          const d = dragRef.current;
          if (!d.active) return;
          const dx = e.clientX - d.startClientX;
          const dy = e.clientY - d.startClientY;
          if (Math.abs(dx) > 5 || Math.abs(dy) > 5) {
            userInteractedRef.current = true;
            const c = camRef.current;
            if (!d.moved) {
              d.moved = true;
              c.dragging = true;
              setIsPanning(true);
            }
            const stepX = e.clientX - d.lastClientX;
            const stepY = e.clientY - d.lastClientY;
            d.lastClientX = e.clientX;
            d.lastClientY = e.clientY;
            c.vx = stepX * 0.85;
            c.vy = stepY * 0.85;

            const nextPan = clampPan({ x: d.startPanX + dx, y: d.startPanY + dy });
            c.panX = nextPan.x;
            c.panY = nextPan.y;
            c.targetPanX = nextPan.x;
            c.targetPanY = nextPan.y;
            applyGpuTransform();
          }
        }}
        onMouseUp={() => {
          const d = dragRef.current;
          if (!d.active) return;
          d.active = false;
          const c = camRef.current;
          c.dragging = false;
          setIsPanning(false);
          if (d.moved) {
            if (Math.abs(c.vx) > 1.2 || Math.abs(c.vy) > 1.2) {
              startPhysicsLoop();
            } else {
              scheduleSettleCommit();
            }
          }
        }}
        onMouseLeave={() => {
          const d = dragRef.current;
          if (!d.active) return;
          d.active = false;
          const c = camRef.current;
          c.dragging = false;
          setIsPanning(false);
          if (d.moved) {
            if (Math.abs(c.vx) > 1.2 || Math.abs(c.vy) > 1.2) {
              startPhysicsLoop();
            } else {
              scheduleSettleCommit();
            }
          }
        }}
        onDoubleClick={(e) => {
          if (camRef.current.targetZoom > 1.25) {
            resetCamera();
          } else {
            zoomAnchoredTo(1.5, e.clientX, e.clientY, false);
          }
        }}
        className={`relative flex-1 overflow-hidden overscroll-none flex items-center justify-center select-none ${
          isFullscreen ? "h-full w-full" : `${minHeightClass} p-3 sm:p-4`
        } ${isPanning ? "cursor-grabbing" : quickCircleMode ? "cursor-crosshair" : "cursor-grab"}`}
      >
        {/* Single GPU Transform Layer (commits to native pixels once gesture settles!) */}
        <div
          ref={stageRef}
          data-flyer-stage="true"
          style={{
            transform: `translate3d(${committedPan.x}px, ${committedPan.y}px, 0)`,
            width: `${visualCanvas.displayW}px`,
            height: `${visualCanvas.displayH}px`,
          }}
          className="relative bg-[#E9E4DA] shadow-[0_24px_70px_rgba(0,0,0,0.55)] rounded-md overflow-hidden shrink-0 origin-center"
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

          {/* Premium Tactile Interactive Product Hotspots */}
          {showHotspots &&
            visualCanvas.pageItems.map((it) => {
              const s = visualCanvas.totalScale;
              const leftPx = (it.left / visualCanvas.res - visualCanvas.pageLeftPx) * s;
              const topPx = (-it.top / visualCanvas.res - visualCanvas.pageTopPx) * s;
              const wPx = ((it.right - it.left) / visualCanvas.res) * s;
              const hPx = ((it.top - it.bottom) / visualCanvas.res) * s;
              if (wPx < 14 || hPx < 14) return null;

              const hovered = hoveredItemId === it.id && !isPanning;
              const added = isInList(it.id);
              const isInspected = selectedItemId === it.id;
              const justCircled = recentlyCircledId === it.id;
              const nearBottom = topPx + hPx > visualCanvas.displayH - 56;
              const timing = itemTimingMap.get(it.id);
              const isExpiredOffer = Boolean(timing?.isExpired);
              if (isExpiredOffer && !showExpiredHotspots) return null;
              const isLimitedDays = Boolean(timing?.isLimitedDays);

              const score10 = itemScores.get(it.id) ?? 5.5;
              const isHalal = (it.dietaryTags ?? []).includes("halal");
              const matchesDealFilter = visualFilter === "deals8" && score10 >= 8.0 && !isExpiredOffer;
              const matchesHalalFilter = visualFilter === "halal" && isHalal && !isExpiredOffer;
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

              let ringClasses =
                "outline outline-1 outline-dashed outline-[#114B3C]/35 hover:outline-none hover:ring-2 hover:ring-white/90";
              if (isExpiredOffer) {
                ringClasses =
                  "bg-black/45 backdrop-grayscale-[85%] ring-1 ring-white/40 hover:bg-black/35";
              } else if (hovered) {
                ringClasses = quickCircleMode
                  ? "scale-[1.02] bg-[#114B3C]/12 ring-[3px] ring-[#114B3C] shadow-[0_0_0_5px_rgba(255,255,255,0.9),0_14px_34px_rgba(0,0,0,0.42)]"
                  : "scale-[1.022] bg-white/[0.06] ring-[3px] ring-white shadow-[0_0_0_5px_rgba(17,75,60,0.85),0_14px_34px_rgba(0,0,0,0.42)]";
              } else if (isInspected) {
                ringClasses =
                  "ring-[3.5px] ring-[#114B3C] bg-[#114B3C]/10 shadow-[0_0_0_4px_rgba(255,255,255,0.92),0_10px_28px_rgba(17,75,60,0.48)]";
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
                    zIndex: hovered
                      ? 30
                      : isInspected
                        ? 26
                        : isFocusedMatch
                          ? 24
                          : isSearchMatch
                            ? 20
                            : matchesActiveVisualFilter
                              ? 16
                              : added
                                ? 14
                                : 5,
                  }}
                  className={`group rounded-xl transition-all duration-150 ease-out ${
                    quickCircleMode ? "cursor-crosshair" : "cursor-pointer"
                  } ${ringClasses}`}
                >
                  {/* V4 Expired limited-day offer badge right on the flyer */}
                  {isExpiredOffer && (
                    <span className="absolute top-0 left-1.5 -translate-y-1/2 inline-flex items-center gap-0.5 whitespace-nowrap rounded-full bg-black/85 px-2 py-0.5 text-[10px] font-extrabold text-[#FCA5A5] shadow-md">
                      {timing?.shortBadge ?? "⛔ Terminé"}
                    </span>
                  )}

                  {/* Top-left badge for Deal 8/10+, Halal filter, Search Match, or Limited Days */}
                  {!isExpiredOffer &&
                    !hovered &&
                    (isFocusedMatch || matchesDealFilter || matchesHalalFilter || isLimitedDays) && (
                      // Audit 11 déc. 2026 (C2) : le badge se pose sur le bord du produit (moitié dehors)
                      // au lieu de cacher le coin de la photo.
                      <span
                        className={`absolute top-0 left-1.5 -translate-y-1/2 inline-flex items-center gap-0.5 whitespace-nowrap rounded-full px-2 py-0.5 text-[10px] font-extrabold shadow-md ${
                          isFocusedMatch
                            ? "bg-[#F59E0B] text-[#181C1A]"
                            : matchesDealFilter
                              ? "bg-[#B87A14] text-white"
                              : matchesHalalFilter
                                ? "bg-[#114B3C] text-white"
                                : "bg-[#181C1A]/90 text-[#FFD100]"
                        }`}
                      >
                        {isFocusedMatch
                          ? focusBadgeLabel ?? "🔍 Résultat"
                          : matchesDealFilter
                            ? `🔥 ${score10.toFixed(1).replace(".", ",")}/10`
                            : matchesHalalFilter
                              ? "🌙 Halal"
                              : compactTimingBadge(timing?.shortBadge) ?? "⚡ Offre courte"}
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
                    <div
                      className={`absolute left-1/2 -translate-x-1/2 flex items-center gap-1.5 rounded-full bg-[#111513]/94 backdrop-blur-md border border-white/20 pl-2.5 pr-1.5 py-1 text-white shadow-2xl whitespace-nowrap max-w-[350px] transition-all duration-150 ${
                        nearBottom ? "-top-10" : "-bottom-10"
                      }`}
                    >
                      <span className="text-xs shrink-0">{getFoodEmoji(it.name, it.aisle)}</span>
                      <span className="text-[11px] font-bold truncate max-w-[130px]">
                        {it.name}
                      </span>
                      {it.price !== null && (
                        <span className="font-mono text-xs font-black text-[#FFD100] shrink-0">
                          {it.priceDisplay || formatCAD(it.price)}
                        </span>
                      )}
                      {isExpiredOffer ? (
                        <span className="rounded-full bg-[#D94E28] px-1.5 py-0.5 text-[9px] font-extrabold text-white shrink-0">
                          Terminé
                        </span>
                      ) : (
                        score10 >= 8.0 && (
                          <span className="rounded-full bg-[#B87A14]/90 px-1.5 py-0.5 font-mono text-[9px] font-extrabold text-white shrink-0">
                            {score10.toFixed(1).replace(".", ",")}/10
                          </span>
                        )
                      )}

                      {quickCircleMode ? (
                        <>
                          <span
                            className={`inline-flex items-center gap-0.5 rounded-full px-2 py-0.5 text-[10px] font-extrabold shrink-0 ${
                              added
                                ? "bg-[#114B3C] text-white"
                                : "bg-[#D94E28] text-white"
                            }`}
                          >
                            {added ? <Check className="h-3 w-3" /> : <Plus className="h-3 w-3" />}
                            {added ? "Retirer" : "Encercler"}
                          </span>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onSelectItem(it);
                            }}
                            className="inline-flex items-center gap-0.5 rounded-full bg-white/15 hover:bg-white/30 px-2 py-0.5 text-[10px] font-bold text-white transition cursor-pointer shrink-0"
                            title="Inspecter cet article et comparer les prix"
                          >
                            <BarChart3 className="h-3 w-3" />
                            Inspecter
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleToggleListForItem(it);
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
