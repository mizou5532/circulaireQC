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

export type FlyerInputMode = "auto" | "mouse" | "trackpad" | "touch";
export type FlyerZoomSensitivity = "slow" | "normal" | "fast";

export const MIN_FLYER_ZOOM_LEVEL = 0.25;
export const MAX_FLYER_ZOOM_LEVEL = 4.0;
export const DEFAULT_FLYER_START_ZOOM = 0.6;

export interface FlyerDeviceNavPrefs {
  inputMode: FlyerInputMode;
  sensitivity: FlyerZoomSensitivity;
  inertia: boolean;
  /** Zoom de départ à l'ouverture d'un circulaire (0.25..2.0, défaut 0.60 = 60 %) */
  defaultZoom: number;
  /** Toujours repartir tout en haut de la page au changement de page */
  scrollTopOnPageChange: boolean;
}

export const FLYER_DEVICE_NAV_STORAGE_KEY = "circulaireqc_flyer_device_nav_v1";

export const DEFAULT_FLYER_DEVICE_NAV_PREFS: FlyerDeviceNavPrefs = {
  inputMode: "auto",
  sensitivity: "normal",
  inertia: true,
  defaultZoom: DEFAULT_FLYER_START_ZOOM,
  scrollTopOnPageChange: true,
};

export function clampDefaultStartZoom(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_FLYER_START_ZOOM;
  return Math.round(Math.max(MIN_FLYER_ZOOM_LEVEL, Math.min(2.0, value)) * 100) / 100;
}

export function loadDeviceFlyerNavPrefs(): FlyerDeviceNavPrefs {
  if (typeof window === "undefined") return { ...DEFAULT_FLYER_DEVICE_NAV_PREFS };
  try {
    const raw = window.localStorage.getItem(FLYER_DEVICE_NAV_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_FLYER_DEVICE_NAV_PREFS };
    const parsed = JSON.parse(raw) as Partial<FlyerDeviceNavPrefs>;
    const inputMode: FlyerInputMode =
      parsed.inputMode === "auto" ||
      parsed.inputMode === "mouse" ||
      parsed.inputMode === "trackpad" ||
      parsed.inputMode === "touch"
        ? parsed.inputMode
        : "auto";
    const sensitivity: FlyerZoomSensitivity =
      parsed.sensitivity === "slow" ||
      parsed.sensitivity === "normal" ||
      parsed.sensitivity === "fast"
        ? parsed.sensitivity
        : "normal";
    const defaultZoom =
      typeof parsed.defaultZoom === "number" && Number.isFinite(parsed.defaultZoom)
        ? clampDefaultStartZoom(parsed.defaultZoom)
        : DEFAULT_FLYER_START_ZOOM;
    const scrollTopOnPageChange =
      typeof parsed.scrollTopOnPageChange === "boolean" ? parsed.scrollTopOnPageChange : true;
    return {
      inputMode,
      sensitivity,
      inertia: typeof parsed.inertia === "boolean" ? parsed.inertia : true,
      defaultZoom,
      scrollTopOnPageChange,
    };
  } catch {
    return { ...DEFAULT_FLYER_DEVICE_NAV_PREFS };
  }
}

export function saveDeviceFlyerNavPrefs(prefs: FlyerDeviceNavPrefs): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(FLYER_DEVICE_NAV_STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // ignore storage quota errors
  }
}

export type WheelDetectedDevice = "pinch" | "mouse_wheel" | "trackpad_scroll";

/**
 * Classifies a browser WheelEvent on the flyer canvas (V3.4 compat):
 * - Trackpad 2-finger pinch (Chrome/Firefox/Edge/Safari) sets `ctrlKey: true`.
 * - Explicit `Ctrl + wheel` / `Cmd + wheel` also sets `ctrlKey` or `metaKey`.
 * - Regular 2-finger trackpad scroll or mouse wheel returns `"pan"`.
 */
export function classifyWheelGesture(e: WheelGestureInput): WheelGestureKind {
  return e.ctrlKey || e.metaKey ? "pinch_zoom" : "pan";
}

/**
 * V4 Multi-Accessory Heuristic: distinguishes physical notched mouse wheel ticks
 * (Mode B: direct smooth zoom) from continuous MacBook/laptop 2-finger trackpad
 * gestures (Mode A: smooth 2-finger pan, pinch-only zoom).
 */
export function detectWheelInputDevice(e: WheelGestureInput): WheelDetectedDevice {
  if (e.ctrlKey || e.metaKey) return "pinch";
  const absY = Math.abs(e.deltaY);
  const absX = Math.abs(e.deltaX);
  // Line-mode ticks (Firefox / Windows mouse wheel)
  if ((e.deltaMode ?? 0) === 1 && absX === 0 && absY > 0) {
    return "mouse_wheel";
  }
  // Classic notched mouse wheel in Chrome/Edge/Safari: exact integer jump >= 80px with zero horizontal delta
  if (absX === 0 && absY >= 80 && Number.isInteger(e.deltaY)) {
    return "mouse_wheel";
  }
  return "trackpad_scroll";
}

/**
 * Resolves whether a wheel event should ZOOM or PAN according to the user's device profile:
 * - `"auto"` (Combo): PC Mouse Wheel -> Zoom (Mode B) | MacBook Trackpad -> Pan + Pinch Zoom (Mode A)
 * - `"mouse"` (Mode B): Direct wheel -> Zoom
 * - `"trackpad"` / `"touch"` (Mode A): 2-finger scroll -> Pan, Pinch/Ctrl+wheel -> Zoom
 */
export function resolveWheelAction(
  e: WheelGestureInput,
  mode: FlyerInputMode = "auto"
): { action: "zoom" | "pan"; detectedDevice: WheelDetectedDevice } {
  const detectedDevice = detectWheelInputDevice(e);
  if (detectedDevice === "pinch") {
    return { action: "zoom", detectedDevice };
  }
  if (mode === "mouse") {
    return { action: "zoom", detectedDevice: "mouse_wheel" };
  }
  if (mode === "trackpad" || mode === "touch") {
    return { action: "pan", detectedDevice: "trackpad_scroll" };
  }
  return {
    action: detectedDevice === "mouse_wheel" ? "zoom" : "pan",
    detectedDevice,
  };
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
 * Computes multiplicative zoom factor for pinch / Ctrl+wheel gestures (V3.4 compat).
 */
export function computeWheelZoomFactor(deltaY: number, deltaMode = 0): number {
  const normalized = normalizeWheelDelta(deltaY, deltaMode);
  const clamped = Math.max(-140, Math.min(140, -normalized));
  const sensitivity = Math.abs(normalized) < 40 ? 0.0075 : 0.0026;
  return Math.exp(clamped * sensitivity);
}

/**
 * V4 Smooth GPU Zoom Factor (Figma / tldraw / Google Maps clamping pattern):
 * Clamps discrete mouse-wheel spikes cleanly while keeping micro trackpad pinch steps ultra-fluid.
 */
export function computeSmoothWheelZoomFactor(params: {
  deltaY: number;
  deltaMode?: number;
  isPinch: boolean;
  sensitivity?: FlyerZoomSensitivity;
}): number {
  const normalized = normalizeWheelDelta(params.deltaY, params.deltaMode ?? 0);
  const sensMult =
    params.sensitivity === "slow" ? 0.7 : params.sensitivity === "fast" ? 1.38 : 1.0;

  if (params.isPinch) {
    // Trackpad pinch sends small frequent deltas (0.5 - 8); Ctrl+mouse wheel sends 100-120
    const clamped = Math.max(-18, Math.min(18, -normalized * (Math.abs(normalized) >= 50 ? 0.14 : 0.9)));
    return Math.exp(clamped * 0.0115 * sensMult);
  }
  // Direct mouse wheel zoom (Mode B): smooth ~16% per standard mouse click
  const clamped = Math.max(-22, Math.min(22, -normalized * 0.14));
  return Math.exp(clamped * 0.011 * sensMult);
}

/**
 * V4 Mobile One-Handed Zoom (Google Maps / Apple Maps pattern):
 * Double-tap, keep finger down on second tap, and drag vertically (down = zoom in, up = zoom out).
 */
export function computeOneHandedDragZoom(params: {
  startZoom: number;
  deltaY: number;
  minZoom: number;
  maxZoom: number;
  sensitivity?: FlyerZoomSensitivity;
}): number {
  const sensMult =
    params.sensitivity === "slow" ? 0.72 : params.sensitivity === "fast" ? 1.35 : 1.0;
  const raw = params.startZoom * Math.exp(params.deltaY * 0.0068 * sensMult);
  return Math.max(params.minZoom, Math.min(params.maxZoom, raw));
}

/**
 * Determines whether a non-pinch wheel event should pan the circular canvas
 * instead of letting the outer page scroll naturally.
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
