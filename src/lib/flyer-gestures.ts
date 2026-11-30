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
