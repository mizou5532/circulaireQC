export interface Point2D {
  x: number;
  y: number;
}

export interface WheelGestureInput {
  ctrlKey: boolean;
  metaKey: boolean;
  deltaX: number;
  deltaY: number;
  deltaMode?: number;
}

export type WheelGestureKind = "pinch_zoom" | "pan";

/**
 * Classifies a browser WheelEvent on the flyer canvas:
 * - Trackpad 2-finger pinch (Chrome/Firefox/Edge/Safari) sets `ctrlKey: true`.
 * - Explicit `Ctrl + wheel` / `Cmd + wheel` also sets `ctrlKey` or `metaKey`.
 * - Regular 2-finger trackpad scroll or mouse wheel MUST pan (or scroll page), NEVER zoom!
 */
export function classifyWheelGesture(e: WheelGestureInput): WheelGestureKind {
  return e.ctrlKey || e.metaKey ? "pinch_zoom" : "pan";
}

/**
 * Normalizes WheelEvent deltas into CSS pixels regardless of deltaMode
 * (0 = pixel, 1 = line, 2 = page).
 */
export function normalizeWheelDelta(delta: number, deltaMode = 0): number {
  if (!Number.isFinite(delta)) return 0;
  if (deltaMode === 1) return delta * 28;
  if (deltaMode === 2) return delta * 400;
  return delta;
}

/**
 * Computes multiplicative zoom factor for pinch / Ctrl+wheel gestures.
 * Distinguishes fine-grained trackpad pinch events (|deltaY| < 40) from
 * notched mouse Ctrl+wheel ticks so both feel smooth and natural.
 */
export function computeWheelZoomFactor(deltaY: number, deltaMode = 0): number {
  const normalized = normalizeWheelDelta(deltaY, deltaMode);
  const clamped = Math.max(-140, Math.min(140, -normalized));
  const sensitivity = Math.abs(normalized) < 40 ? 0.0075 : 0.0026;
  return Math.exp(clamped * sensitivity);
}

/**
 * Determines whether a non-pinch wheel event should pan the circular canvas
 * instead of letting the outer page scroll naturally.
 * - Always captures in fullscreen, when zoomed in (> 102%), when already panned,
 *   or whenever there is horizontal trackpad movement.
 * - At 100% zoom centered in non-fullscreen mode, pure vertical scroll passes through
 *   so users can scroll the webpage smoothly without ever zooming or getting trapped.
 */
export function shouldCaptureWheelPan(params: {
  isFullscreen: boolean;
  zoom: number;
  pan: Point2D;
  deltaX: number;
  deltaY: number;
}): boolean {
  if (params.isFullscreen) return true;
  if (params.zoom > 1.02) return true;
  if (Math.abs(params.pan.x) > 1 || Math.abs(params.pan.y) > 1) return true;
  if (Math.abs(params.deltaX) > 1.5) return true;
  return false;
}

/**
 * Clamps pan offset so every corner of the circular stays easily inspectable
 * while preventing the page from ever getting lost off-screen.
 */
export function clampPanOffset(
  pan: Point2D,
  displayW: number,
  displayH: number,
  viewportW: number,
  viewportH: number
): Point2D {
  const safeDisplayW = Math.max(100, displayW);
  const safeDisplayH = Math.max(100, displayH);
  const safeViewportW = Math.max(100, viewportW);
  const safeViewportH = Math.max(100, viewportH);

  const overflowX = Math.max(0, (safeDisplayW - safeViewportW) / 2);
  const overflowY = Math.max(0, (safeDisplayH - safeViewportH) / 2);

  const maxPanX = Math.max(Math.round(safeDisplayW * 0.42), Math.round(overflowX + 96));
  const maxPanY = Math.max(Math.round(safeDisplayH * 0.42), Math.round(overflowY + 96));

  return {
    x: Math.round(Math.max(-maxPanX, Math.min(maxPanX, pan.x))),
    y: Math.round(Math.max(-maxPanY, Math.min(maxPanY, pan.y))),
  };
}

/**
 * V3.6.1 (retest 13) — Pan qui aligne le HAUT de la page en haut du cadre (zoom conservé au
 * changement de page). Ne JAMAIS passer par `clampPanOffset({ y: énorme })` : sa marge de
 * confort (42 % de la page) décalait la nouvelle page vers le bas → pages 2 et 3 « vides » à 125 %.
 */
export function topAlignedPan(displayH: number, viewportH: number): Point2D {
  const overflowY = Math.max(0, (Math.max(0, displayH) - Math.max(0, viewportH)) / 2);
  return { x: 0, y: Math.round(overflowY) };
}

/** V3.6.2 : déplacement remis à l'échelle d'un nouveau cadre puis recadré (jamais hors de vue). */
export function rescalePanToFrame(scaled: Point2D, clamp: (p: Point2D) => Point2D): Point2D {
  const c = clamp(scaled);
  return { x: Math.round(c.x), y: Math.round(c.y) };
}

export interface PinchGeometry {
  distance: number;
  midX: number;
  midY: number;
}

/**
 * Computes distance and midpoint between two touch points.
 */
export function computePinchGeometry(p1: Point2D, p2: Point2D): PinchGeometry {
  return {
    distance: Math.hypot(p2.x - p1.x, p2.y - p1.y),
    midX: (p1.x + p2.x) / 2,
    midY: (p1.y + p2.y) / 2,
  };
}

/**
 * Computes simultaneous 2-finger pinch zoom + midpoint pan anchored on the fingers.
 * Guarantees the exact circular pixel initially between the two fingers stays pinned
 * between them as they spread/pinch and move together.
 */
export function computePinchTransform(params: {
  startZoom: number;
  startPan: Point2D;
  startMid: Point2D;
  currentMid: Point2D;
  startDistance: number;
  currentDistance: number;
  viewportCenter: Point2D;
  minZoom: number;
  maxZoom: number;
}): { zoom: number; pan: Point2D } {
  const safeStartDist = Math.max(8, params.startDistance);
  const scale = params.currentDistance / safeStartDist;
  const rawZoom = params.startZoom * scale;
  const nextZoom = Math.max(
    params.minZoom,
    Math.min(params.maxZoom, Math.round(rawZoom * 100) / 100)
  );
  const ratio = nextZoom / Math.max(0.01, params.startZoom);

  const sMidX = params.startMid.x - params.viewportCenter.x;
  const sMidY = params.startMid.y - params.viewportCenter.y;
  const cMidX = params.currentMid.x - params.viewportCenter.x;
  const cMidY = params.currentMid.y - params.viewportCenter.y;

  return {
    zoom: nextZoom,
    pan: {
      x: cMidX - (sMidX - params.startPan.x) * ratio,
      y: cMidY - (sMidY - params.startPan.y) * ratio,
    },
  };
}

/**
 * V3.5 (P1-13) — Boîte d'ajustement du lecteur mesurée en direct (ResizeObserver) au lieu de
 * 840×680 / 1120×840 codés en dur : la page remplit confortablement l'écran bureau (fini les
 * immenses marges noires), sans jamais dépasser la hauteur visible.
 */
export function computeFlyerFitBox(params: {
  containerW: number;
  viewportW: number;
  viewportH: number;
  isFullscreen: boolean;
}): { w: number; h: number } {
  const { containerW, viewportW, viewportH, isFullscreen } = params;
  if (!(containerW > 0) || !(viewportH > 0)) {
    return isFullscreen ? { w: 1120, h: 840 } : { w: 840, h: 680 };
  }
  if (isFullscreen) {
    return {
      w: Math.max(320, Math.round(Math.min(viewportW || containerW, containerW) - 48)),
      h: Math.max(320, Math.round(viewportH - 72)),
    };
  }
  const isPhone = (viewportW || containerW) < 640;
  const w = Math.max(280, Math.round(containerW - (isPhone ? 24 : 40)));
  // Hors plein écran, la page défile naturellement à 100 % : une page étroite et haute (Maxi p.1)
  // peut donc dépasser la hauteur visible (jusqu'à 1,6 × la largeur) au lieu de rester minuscule.
  const visibleH = Math.round(viewportH - (isPhone ? 190 : 230));
  const h = Math.max(isPhone ? 420 : 520, Math.min(2600, Math.max(visibleH, Math.round(w * (isPhone ? 2.2 : 1.6)))));
  return { w, h };
}

/**
 * V3.5 (P1-13) — URLs des tuiles Wishabi TMS (même calcul que `FlyerPageCanvas`) pour précharger
 * silencieusement la page suivante (P+1) et supprimer le flash blanc au changement de page.
 */
export function computePageTileUrls(
  flyer: { path: string | null; width: number; height: number; resolutions: number[] },
  page: { left: number; right: number; top: number; bottom: number },
  tileSize = 256
): string[] {
  if (!flyer.path || !flyer.resolutions.length) return [];
  const res = flyer.resolutions[flyer.resolutions.length - 1] || 1.0;
  const zoomIdx = flyer.resolutions.length - 1;
  const scaledH = flyer.height / res;
  const maxRow = Math.ceil(scaledH / tileSize) - 1;
  const maxCol = Math.ceil(flyer.width / res / tileSize) - 1;
  const pageLeftPx = page.left / res;
  const pageRightPx = page.right / res;
  const pageTopPx = -page.top / res;
  const pageBottomPx = -page.bottom / res;
  const startCol = Math.max(0, Math.floor(pageLeftPx / tileSize));
  const endCol = Math.min(maxCol, Math.floor((pageRightPx - 0.5) / tileSize));
  const startRow = Math.max(0, Math.floor((scaledH - pageBottomPx) / tileSize));
  const endRow = Math.min(maxRow, Math.floor((scaledH - pageTopPx - 0.5) / tileSize));
  const pathClean = flyer.path.replace(/^\/+/, "").replace(/\/?$/, "/");
  const urls: string[] = [];
  for (let c = startCol; c <= endCol; c++) {
    for (let r = startRow; r <= endRow; r++) {
      urls.push(`https://f.wishabi.net/${pathClean}${zoomIdx}_${c}_${r}.jpg`);
    }
  }
  return urls;
}
