"use client";

import { decodeLinearBarcodeFromImageData } from "./barcode-1d-decoder";
import {
  canonicalBarcodeEquivalenceKey,
  cleanBarcodeDigits,
  normalizeBarcodeForLookup,
  type LiveScanCandidate,
} from "./barcode-utils";

/**
 * Multi-engine client-side barcode scanner for CirculaireQC.
 *
 * Works reliably on ALL browsers — including iOS Safari / iPhone PWA (where
 * window.BarcodeDetector does NOT exist), Android Chrome, Firefox, and Desktop:
 *   1. ZXing-C++ WebAssembly (self-hosted at /wasm/zxing_reader.wasm)
 *   2. Pure TypeScript 1D EAN-13/UPC-A/EAN-8 decoder (0 ms cold start + WASM-free fallback)
 *   3. Native window.BarcodeDetector (hardware assist when supported)
 */

type ZxingReaderModule = typeof import("zxing-wasm/reader");
type ZxingBinarizer = "LocalAverage" | "GlobalHistogram" | "FixedThreshold";

interface NativeBarcodeDetectorInstance {
  detect: (source: ImageBitmapSource) => Promise<Array<{ rawValue?: string; format?: string }>>;
}

interface NativeBarcodeDetectorCtor {
  new (options?: { formats?: string[] }): NativeBarcodeDetectorInstance;
  getSupportedFormats?: () => Promise<string[]>;
}

export interface ScannerEngineStatus {
  zxingReady: boolean;
  nativeReady: boolean;
  js1dReady: boolean;
  engineLabel: string;
}

export interface CameraCapabilitiesInfo {
  supportsTorch: boolean;
  zoomRange: { min: number; max: number; step: number } | null;
  width: number;
  height: number;
}

export interface VideoDeviceOption {
  deviceId: string;
  label: string;
  isRearLikely: boolean;
}

export interface StaticImageDecodeResult {
  code: string;
  format: string;
  engine: LiveScanCandidate["engine"];
  elapsedMs: number;
}

const ZXING_FORMATS = ["EAN13", "EAN8", "UPCA", "UPCE", "Code128", "ITF"] as const;
const WANTED_NATIVE_FORMATS = ["ean_13", "ean_8", "upc_a", "upc_e", "code_128", "itf"];

let zxingModulePromise: Promise<ZxingReaderModule | null> | null = null;
let zxingLoaded = false;
let nativeDetectorPromise: Promise<NativeBarcodeDetectorInstance | null> | null = null;
let nativeLoaded = false;

function resolveWasmUrl(): string {
  if (typeof window !== "undefined" && window.location?.origin) {
    return `${window.location.origin}/wasm/zxing_reader.wasm`;
  }
  return "/wasm/zxing_reader.wasm";
}

/**
 * Loads and prepares the self-hosted ZXing-C++ WebAssembly reader module once.
 * Never throws: returns null on failure so pure-TS 1D & native engines keep working.
 */
export async function ensureZxingReader(): Promise<ZxingReaderModule | null> {
  if (typeof window === "undefined") return null;
  if (zxingModulePromise) return zxingModulePromise;

  zxingModulePromise = (async () => {
    try {
      const mod = await import("zxing-wasm/reader");
      const wasmUrl = resolveWasmUrl();
      await mod.prepareZXingModule({
        overrides: {
          locateFile: (file: string) => (file.endsWith(".wasm") ? wasmUrl : file),
        },
        fireImmediately: true,
      });
      zxingLoaded = true;
      return mod;
    } catch {
      // Reset promise so a future retry (e.g. once network returns) can succeed
      zxingModulePromise = null;
      zxingLoaded = false;
      return null;
    }
  })();

  return zxingModulePromise;
}

/**
 * Safely instantiates native window.BarcodeDetector when supported by the browser.
 * Always filters formats through getSupportedFormats() so unsupported formats never throw.
 */
export async function ensureNativeDetector(): Promise<NativeBarcodeDetectorInstance | null> {
  if (typeof window === "undefined") return null;
  if (nativeDetectorPromise) return nativeDetectorPromise;

  nativeDetectorPromise = (async () => {
    try {
      const ctor = (window as unknown as { BarcodeDetector?: NativeBarcodeDetectorCtor })
        .BarcodeDetector;
      if (typeof ctor !== "function") return null;

      let formats = WANTED_NATIVE_FORMATS;
      if (typeof ctor.getSupportedFormats === "function") {
        const supported: string[] = await ctor.getSupportedFormats().catch(() => [] as string[]);
        const filtered = WANTED_NATIVE_FORMATS.filter((f) => supported.includes(f));
        if (filtered.length === 0) return null;
        formats = filtered;
      }

      const instance = new ctor({ formats });
      nativeLoaded = true;
      return instance;
    } catch {
      nativeLoaded = false;
      return null;
    }
  })();

  return nativeDetectorPromise;
}

/** Pre-warms all available barcode decoders in parallel. */
export async function warmUpScannerEngines(): Promise<ScannerEngineStatus> {
  await Promise.all([ensureZxingReader(), ensureNativeDetector()]);
  return getScannerEngineStatus();
}

export function getScannerEngineStatus(): ScannerEngineStatus {
  const parts: string[] = [];
  if (zxingLoaded) parts.push("ZXing HD");
  if (nativeLoaded) parts.push("Natif");
  if (parts.length === 0) parts.push("Lecteur 1D");
  return {
    zxingReady: zxingLoaded,
    nativeReady: nativeLoaded,
    js1dReady: true,
    engineLabel: parts.join(" + "),
  };
}

/**
 * Applies a fast, allocation-free linear contrast stretch in-place on RGBA ImageData
 * to help decode washed-out or glare-affected freezer barcodes.
 */
function enhanceContrastInPlace(imageData: ImageData): ImageData {
  const data = imageData.data;
  let minL = 255;
  let maxL = 0;
  // Subsample for speed
  for (let i = 0; i < data.length; i += 16) {
    const lum = (data[i] * 77 + data[i + 1] * 150 + data[i + 2] * 29) >> 8;
    if (lum < minL) minL = lum;
    if (lum > maxL) maxL = lum;
  }
  const span = maxL - minL;
  if (span < 12 || span > 220) return imageData;

  const scale = 255 / span;
  for (let i = 0; i < data.length; i += 4) {
    const lum = (data[i] * 77 + data[i + 1] * 150 + data[i + 2] * 29) >> 8;
    const stretched = Math.max(0, Math.min(255, Math.round((lum - minL) * scale)));
    data[i] = stretched;
    data[i + 1] = stretched;
    data[i + 2] = stretched;
  }
  return imageData;
}

/** Inverts RGB channels in-place so ZXing-C++ also reads white-on-black 1D barcodes on dark cans. */
function invertImageDataInPlace(imageData: ImageData): ImageData {
  const data = imageData.data;
  for (let i = 0; i < data.length; i += 4) {
    data[i] = 255 - data[i];
    data[i + 1] = 255 - data[i + 1];
    data[i + 2] = 255 - data[i + 2];
  }
  return imageData;
}

/**
 * Picks the best valid retail barcode from ZXing results.
 */
function pickBestZxingCandidate(
  results: Array<{ text?: string; format?: string; isValid?: boolean }>
): LiveScanCandidate | null {
  for (const r of results) {
    if (r.isValid === false) continue;
    const digits = cleanBarcodeDigits(r.text ?? "");
    if (digits.length < 6 || digits.length > 14) continue;
    const norm = normalizeBarcodeForLookup(digits, r.format);
    if (norm.checkDigitValid || (norm.symbology === "CODE-128" && digits.length >= 8)) {
      return {
        rawValue: norm.upca ?? digits,
        format: norm.upca ? "UPC-A" : (r.format ?? norm.symbology),
        engine: "zxing-wasm",
      };
    }
  }
  return null;
}

/**
 * Extracts a frame (either centered high-detail ROI or full frame) from a playing
 * `<video>` element using a reusable canvas, then runs our 3-engine decode pipeline.
 */
export async function decodeVideoFrame(
  video: HTMLVideoElement,
  canvas: HTMLCanvasElement,
  frameIndex: number
): Promise<LiveScanCandidate | null> {
  if (!video || video.readyState < 2 || video.videoWidth <= 0 || video.videoHeight <= 0) {
    return null;
  }

  const vw = video.videoWidth;
  const vh = video.videoHeight;

  // Alternate between:
  // - Even frames: centered viewfinder crop at native 1:1 pixel density (best for thin UPC bars)
  // - Odd frames: full frame (catches off-center or vertically rotated barcodes)
  const useRoiCrop = frameIndex % 2 === 0;
  let sx = 0;
  let sy = 0;
  let sw = vw;
  let sh = vh;

  if (useRoiCrop && vw >= 480 && vh >= 320) {
    sw = Math.round(vw * 0.86);
    sh = Math.round(vh * 0.62);
    sx = Math.round((vw - sw) / 2);
    sy = Math.round((vh - sh) / 2);
  }

  // Keep pixels crisp (up to 1280px wide) without wasting CPU on 4K frames
  const maxDim = 1280;
  const scale = Math.min(1, maxDim / Math.max(sw, sh));
  const dw = Math.max(160, Math.round(sw * scale));
  const dh = Math.max(120, Math.round(sh * scale));

  if (canvas.width !== dw) canvas.width = dw;
  if (canvas.height !== dh) canvas.height = dh;

  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return null;

  try {
    ctx.drawImage(video, sx, sy, sw, sh, 0, 0, dw, dh);
  } catch {
    return null;
  }

  let imageData: ImageData;
  try {
    imageData = ctx.getImageData(0, 0, dw, dh);
  } catch {
    return null;
  }

  // Every 4th frame: stretch contrast to punch through grocery freezer glare / dim lighting
  if (frameIndex % 4 === 3) {
    enhanceContrastInPlace(imageData);
  }

  // 1) Fast pure-TS 1D scanline decode (~1–4 ms, zero WASM dependency)
  const jsHit = decodeLinearBarcodeFromImageData(imageData, {
    scanVertical: !useRoiCrop || frameIndex % 4 === 2,
    scanlineCount: 15,
  });
  const jsCandidate: LiveScanCandidate | null = jsHit
    ? {
        rawValue: jsHit.code,
        format: jsHit.format,
        engine: "js-1d",
      }
    : null;

  // 2) ZXing-C++ WASM decode (handles skew, glare, UPC-E, inverted, curved cans, Code128)
  let zxingCandidate: LiveScanCandidate | null = null;
  const zxing = zxingLoaded ? await ensureZxingReader() : null;
  if (zxing) {
    const binarizers: ZxingBinarizer[] = ["LocalAverage", "FixedThreshold", "GlobalHistogram"];
    const binarizer = binarizers[frameIndex % binarizers.length];
    try {
      const res = await zxing.readBarcodes(imageData, {
        formats: [...ZXING_FORMATS],
        tryHarder: true,
        tryRotate: true,
        tryInvert: true,
        tryDownscale: true,
        binarizer,
        maxNumberOfSymbols: 2,
      });
      zxingCandidate = pickBestZxingCandidate(res);
    } catch {
      // ignore frame error
    }
  }

  // Dual-engine agreement on the SAME frame -> instant confirmation!
  if (jsCandidate && zxingCandidate) {
    const k1 = canonicalBarcodeEquivalenceKey(jsCandidate.rawValue, jsCandidate.format);
    const k2 = canonicalBarcodeEquivalenceKey(zxingCandidate.rawValue, zxingCandidate.format);
    if (k1 === k2) {
      return { ...zxingCandidate, instantConfirm: true };
    }
  }

  if (zxingCandidate) return zxingCandidate;

  // 3) Native BarcodeDetector assist when available (e.g. Android Chrome)
  const native = nativeLoaded ? await ensureNativeDetector() : null;
  if (native) {
    try {
      const codes = await native.detect(video);
      for (const c of codes) {
        const digits = cleanBarcodeDigits(c.rawValue ?? "");
        if (digits.length < 6 || digits.length > 14) continue;
        const norm = normalizeBarcodeForLookup(digits, c.format);
        if (norm.checkDigitValid) {
          const nativeCand: LiveScanCandidate = {
            rawValue: digits,
            format: c.format ?? norm.symbology,
            engine: "native",
          };
          if (
            jsCandidate &&
            canonicalBarcodeEquivalenceKey(jsCandidate.rawValue, jsCandidate.format) ===
              canonicalBarcodeEquivalenceKey(nativeCand.rawValue, nativeCand.format)
          ) {
            return { ...nativeCand, instantConfirm: true };
          }
          return nativeCand;
        }
      }
    } catch {
      // ignore native frame error
    }
  }

  return jsCandidate;
}

/**
 * Loads a File/Blob into an HTMLImageElement (works across all Safari/iOS/Chrome versions
 * and automatically respects EXIF orientation in modern browsers).
 */
function loadBlobAsImage(file: Blob): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("Impossible de lire cette image."));
    };
    img.src = url;
  });
}

/**
 * Thorough multi-pass barcode decoder for a static photo (native camera capture or uploaded image).
 * Ideal fallback on iPhone when live camera focus struggles in dim aisles or close-up macro range.
 */
export async function decodeBarcodeFromImageFile(
  file: Blob
): Promise<StaticImageDecodeResult | null> {
  const t0 = performance.now();
  const [zxing, native] = await Promise.all([ensureZxingReader(), ensureNativeDetector()]);

  // Pass 1: Direct ZXing-C++ decode on the untouched original Blob with all 3 binarizers
  if (zxing) {
    for (const binarizer of ["LocalAverage", "FixedThreshold", "GlobalHistogram"] as const) {
      try {
        const res = await zxing.readBarcodes(file, {
          formats: [...ZXING_FORMATS],
          tryHarder: true,
          tryRotate: true,
          tryInvert: true,
          tryDownscale: true,
          binarizer,
          minLineCount: 1,
        });
        const hit = pickBestZxingCandidate(res);
        if (hit) {
          return {
            code: hit.rawValue,
            format: hit.format ?? "UNKNOWN",
            engine: "zxing-wasm",
            elapsedMs: Math.round(performance.now() - t0),
          };
        }
      } catch {
        // continue to canvas passes
      }
    }
  }

  // Pass 2: Render onto canvas (handles HEIC/JPEG EXIF orientation, giant 12MP iPhone photos, crops & contrast)
  let img: HTMLImageElement;
  try {
    img = await loadBlobAsImage(file);
  } catch {
    return null;
  }

  const nw = img.naturalWidth || img.width;
  const nh = img.naturalHeight || img.height;
  if (nw <= 0 || nh <= 0) return null;

  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return null;

  // Test full frame + centered crop (helps when barcode is small in center of a 12MP photo)
  const crops: Array<{ sx: number; sy: number; sw: number; sh: number; maxDim: number }> = [
    { sx: 0, sy: 0, sw: nw, sh: nh, maxDim: 1800 },
    {
      sx: Math.round(nw * 0.12),
      sy: Math.round(nh * 0.18),
      sw: Math.round(nw * 0.76),
      sh: Math.round(nh * 0.64),
      maxDim: 1600,
    },
    {
      sx: Math.round(nw * 0.2),
      sy: Math.round(nh * 0.28),
      sw: Math.round(nw * 0.6),
      sh: Math.round(nh * 0.44),
      maxDim: 1400,
    },
  ];

  for (const crop of crops) {
    if (crop.sw < 80 || crop.sh < 40) continue;
    const scale = Math.min(2, crop.maxDim / Math.max(crop.sw, crop.sh));
    const dw = Math.max(160, Math.round(crop.sw * scale));
    const dh = Math.max(80, Math.round(crop.sh * scale));
    canvas.width = dw;
    canvas.height = dh;
    ctx.drawImage(img, crop.sx, crop.sy, crop.sw, crop.sh, 0, 0, dw, dh);

    const imageData = ctx.getImageData(0, 0, dw, dh);

    // Pure-TS 1D decoder
    const jsHit = decodeLinearBarcodeFromImageData(imageData, {
      scanVertical: true,
      scanlineCount: 23,
    });
    if (jsHit) {
      return {
        code: jsHit.code,
        format: jsHit.format,
        engine: "js-1d",
        elapsedMs: Math.round(performance.now() - t0),
      };
    }

    // Native detector on rendered canvas
    if (native) {
      try {
        const codes = await native.detect(canvas);
        for (const c of codes) {
          const digits = cleanBarcodeDigits(c.rawValue ?? "");
          const norm = normalizeBarcodeForLookup(digits, c.format);
          if (digits.length >= 6 && norm.checkDigitValid) {
            return {
              code: digits,
              format: c.format ?? norm.symbology,
              engine: "native",
              elapsedMs: Math.round(performance.now() - t0),
            };
          }
        }
      } catch {
        // continue
      }
    }

    // Contrast-enhanced pass with ZXing + JS 1D
    const stretched = enhanceContrastInPlace(imageData);
    const jsStretched = decodeLinearBarcodeFromImageData(stretched, {
      scanVertical: true,
      scanlineCount: 21,
    });
    if (jsStretched) {
      return {
        code: jsStretched.code,
        format: jsStretched.format,
        engine: "js-1d",
        elapsedMs: Math.round(performance.now() - t0),
      };
    }

    if (zxing) {
      for (const binarizer of ["LocalAverage", "FixedThreshold"] as const) {
        try {
          const res = await zxing.readBarcodes(stretched, {
            formats: [...ZXING_FORMATS],
            tryHarder: true,
            tryRotate: true,
            tryInvert: true,
            tryDownscale: true,
            binarizer,
            minLineCount: 1,
          });
          const hit = pickBestZxingCandidate(res);
          if (hit) {
            return {
              code: hit.rawValue,
              format: hit.format ?? "UNKNOWN",
              engine: "zxing-wasm",
              elapsedMs: Math.round(performance.now() - t0),
            };
          }
        } catch {
          // continue
        }
      }

      // Inverted luminance pass for white-on-black 1D barcodes on dark cans/boxes
      try {
        const inverted = invertImageDataInPlace(stretched);
        const res = await zxing.readBarcodes(inverted, {
          formats: [...ZXING_FORMATS],
          tryHarder: true,
          tryRotate: true,
          tryDownscale: true,
          binarizer: "LocalAverage",
          minLineCount: 1,
        });
        const hit = pickBestZxingCandidate(res);
        if (hit) {
          return {
            code: hit.rawValue,
            format: hit.format ?? "UNKNOWN",
            engine: "zxing-wasm",
            elapsedMs: Math.round(performance.now() - t0),
          };
        }
      } catch {
        // continue
      }
    }
  }

  return null;
}

/**
 * Requests a high-resolution rear camera stream using a progressive constraint ladder
 * that works cleanly on iOS Safari, Android Chrome, and Desktop browsers.
 */
export async function openRearCameraStream(deviceId?: string): Promise<MediaStream> {
  if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
    throw new Error("UNSUPPORTED");
  }

  const attempts: MediaStreamConstraints[] = deviceId
    ? [
        {
          video: {
            deviceId: { exact: deviceId },
            width: { ideal: 1920 },
            height: { ideal: 1080 },
          },
          audio: false,
        },
        { video: { deviceId: { exact: deviceId } }, audio: false },
      ]
    : [
        {
          video: {
            facingMode: { ideal: "environment" },
            width: { ideal: 1920, min: 640 },
            height: { ideal: 1080, min: 480 },
          },
          audio: false,
        },
        {
          video: {
            facingMode: { ideal: "environment" },
            width: { ideal: 1280 },
            height: { ideal: 720 },
          },
          audio: false,
        },
        {
          video: { facingMode: "environment" },
          audio: false,
        },
        {
          video: true,
          audio: false,
        },
      ];

  let lastErr: unknown = null;
  for (const constraints of attempts) {
    try {
      const stream = await navigator.mediaDevices.getUserMedia(constraints);
      // Enable continuous autofocus whenever the camera track supports it
      const track = stream.getVideoTracks()[0];
      if (track) {
        const caps = (track.getCapabilities?.() ?? {}) as Record<string, unknown>;
        const focusModes = Array.isArray(caps.focusMode) ? caps.focusMode : [];
        if (focusModes.includes("continuous")) {
          await track
            .applyConstraints({
              advanced: [{ focusMode: "continuous" } as MediaTrackConstraintSet],
            })
            .catch(() => {});
        }
      }
      return stream;
    } catch (err) {
      lastErr = err;
      const name = err instanceof Error ? err.name : "";
      // Don't retry if user explicitly denied permission or origin is insecure
      if (name === "NotAllowedError" || name === "PermissionDeniedError" || name === "SecurityError") {
        throw err;
      }
    }
  }

  throw lastErr ?? new Error("CAMERA_UNAVAILABLE");
}

/** Reads hardware capabilities (torch, optical/digital zoom, active resolution) safely. */
export function inspectTrackCapabilities(stream: MediaStream | null): CameraCapabilitiesInfo {
  const fallback: CameraCapabilitiesInfo = {
    supportsTorch: false,
    zoomRange: null,
    width: 0,
    height: 0,
  };
  const track = stream?.getVideoTracks()?.[0];
  if (!track) return fallback;

  const settings = track.getSettings?.() ?? {};
  const caps = (track.getCapabilities?.() ?? {}) as Record<string, unknown>;
  const supportsTorch = caps.torch === true;

  let zoomRange: CameraCapabilitiesInfo["zoomRange"] = null;
  if (caps.zoom && typeof caps.zoom === "object") {
    const z = caps.zoom as { min?: number; max?: number; step?: number };
    if (typeof z.min === "number" && typeof z.max === "number" && z.max > z.min) {
      zoomRange = {
        min: z.min,
        max: z.max,
        step: typeof z.step === "number" && z.step > 0 ? z.step : 0.1,
      };
    }
  }

  return {
    supportsTorch,
    zoomRange,
    width: typeof settings.width === "number" ? settings.width : 0,
    height: typeof settings.height === "number" ? settings.height : 0,
  };
}

/** Safely toggles torch / flashlight on a live video track. */
export async function setCameraTorch(stream: MediaStream | null, on: boolean): Promise<boolean> {
  const track = stream?.getVideoTracks()?.[0];
  if (!track) return false;
  try {
    await track.applyConstraints({
      advanced: [{ torch: on } as MediaTrackConstraintSet],
    });
    return true;
  } catch {
    return false;
  }
}

/** Safely adjusts hardware camera zoom on a live video track. */
export async function setCameraZoom(stream: MediaStream | null, zoom: number): Promise<boolean> {
  const track = stream?.getVideoTracks()?.[0];
  if (!track) return false;
  try {
    await track.applyConstraints({
      advanced: [{ zoom } as MediaTrackConstraintSet],
    });
    return true;
  } catch {
    return false;
  }
}

/** Lists available video cameras (best called after getUserMedia permission is granted). */
export async function listVideoCameras(): Promise<VideoDeviceOption[]> {
  if (typeof navigator === "undefined" || !navigator.mediaDevices?.enumerateDevices) {
    return [];
  }
  try {
    const devices = await navigator.mediaDevices.enumerateDevices();
    const videos = devices.filter((d) => d.kind === "videoinput" && d.deviceId);
    return videos.map((d, idx) => {
      const label = d.label?.trim() || `Caméra ${idx + 1}`;
      const isRearLikely = /\b(back|rear|environment|arri[eè]re|triple|dual|wide|macro)\b/i.test(
        label
      );
      return { deviceId: d.deviceId, label, isRearLikely };
    });
  } catch {
    return [];
  }
}

/** Maps browser camera errors into clear, actionable French guidance. */
export function describeCameraError(err: unknown): string {
  const name = err instanceof Error ? err.name : "";
  const msg = err instanceof Error ? err.message : "";
  if (msg === "UNSUPPORTED") {
    return "La caméra en direct n'est pas disponible sur ce navigateur. Utilise « Prendre une photo » ou tape le code UPC ci-dessous.";
  }
  if (name === "NotAllowedError" || name === "PermissionDeniedError") {
    return "Autorisation caméra refusée. Sur iPhone : Réglages → Safari → Caméra → Autoriser, ou utilise « Prendre une photo » ci-dessous.";
  }
  if (name === "NotFoundError" || name === "DevicesNotFoundError") {
    return "Aucune caméra détectée sur cet appareil. Tu peux importer une photo ou taper le code-barres ci-dessous.";
  }
  if (name === "NotReadableError" || name === "TrackStartError") {
    return "La caméra est utilisée par une autre application. Ferme-la puis réessaie, ou prends une photo.";
  }
  if (name === "SecurityError") {
    return "La caméra nécessite une connexion sécurisée (HTTPS). Utilise « Prendre une photo » ou saisis le code manuellement.";
  }
  return "Impossible de démarrer la caméra en direct. Utilise « Prendre une photo » ou saisis le code UPC ci-dessous.";
}

/** Plays a crisp, unobtrusive confirmation tone + short vibration on successful scan. */
export function playScanSuccessFeedback(): void {
  try {
    if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") {
      navigator.vibrate(60);
    }
  } catch {
    // ignore
  }
  try {
    if (typeof window === "undefined") return;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(1046.5, ctx.currentTime); // C6
    osc.frequency.setValueAtTime(1318.5, ctx.currentTime + 0.065); // E6
    gain.gain.setValueAtTime(0.08, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.16);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.17);
    setTimeout(() => void ctx.close().catch(() => {}), 250);
  } catch {
    // ignore autoplay restriction
  }
}
