"use client";

/**
 * Lecture d'un code-barres (caméra, photo ou chiffres) et recherche du produit dans les circulaires.
 * Une seule logique pour les deux écrans : la fenêtre des anciens styles et la page du style Vitrine.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { matchScannedProductToShoppingList, type ScannedProductProfile } from "@/lib/barcode-matcher";
import { normalizeBarcodeLookupResult, type BarcodeLookupResult } from "@/lib/barcode-lookup";
import {
  decodeBarcodeFromImageFile,
  decodeVideoFrame,
  describeCameraError,
  getScannerEngineStatus,
  inspectTrackCapabilities,
  listVideoCameras,
  openRearCameraStream,
  playScanSuccessFeedback,
  setCameraTorch,
  setCameraZoom,
  warmUpScannerEngines,
  type CameraCapabilitiesInfo,
  type VideoDeviceOption,
} from "@/lib/barcode-scanner-engine";
import { BarcodeConsensusTracker, cleanBarcodeDigits, normalizeBarcodeForLookup } from "@/lib/barcode-utils";
import { classifyAisle, normalizeProductKey } from "@/lib/pricing";
import type { FlyerItem, GroceryAisle, ShoppingListItem } from "@/lib/types";

export interface UnpricedScannedProductInput {
  name: string;
  brand: string;
  aisle: GroceryAisle;
  imageUrl: string | null;
  barcode: string;
}

export interface RecentScanEntry {
  code: string;
  formattedCode: string;
  label: string;
  brand: string;
  onSale: boolean;
}

const RECENT_SCANS_STORAGE_KEY = "circulaireqc_recent_scans_v1";
const CUSTOM_BARCODES_STORAGE_KEY = "circulaireqc_custom_barcodes_v1";

// 100 % vrais codes UPC/EAN canadiens (chiffre de contrôle GS1 valide + présents dans Open Food Facts Canada)
export const SAMPLE_BARCODES = [
  { label: "Filets Flamingo", code: "065137961228", hint: "Flamingo filets poulet" },
  { label: "Beurre d'arachide Kraft", code: "0068100084245", hint: "beurre d'arachide Kraft" },
  { label: "Nutella 725\u00a0g", code: "0062020000842", hint: "Nutella" },
  { label: "Coca-Cola", code: "0067000013560", hint: "Coca-Cola" },
];

function readRecentScans(): RecentScanEntry[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(RECENT_SCANS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (x): x is RecentScanEntry =>
          !!x &&
          typeof x === "object" &&
          typeof (x as RecentScanEntry).code === "string" &&
          typeof (x as RecentScanEntry).label === "string"
      )
      .slice(0, 6);
  } catch {
    return [];
  }
}

function saveRecentScan(entry: RecentScanEntry): RecentScanEntry[] {
  const prev = readRecentScans().filter((e) => e.code !== entry.code);
  const next = [entry, ...prev].slice(0, 6);
  try {
    window.localStorage.setItem(RECENT_SCANS_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // ignore storage quota errors
  }
  return next;
}

function readCustomBarcodeMap(): Record<string, string> {
  if (typeof window === "undefined") return {};
  try {
    const raw = window.localStorage.getItem(CUSTOM_BARCODES_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === "object" ? (parsed as Record<string, string>) : {};
  } catch {
    return {};
  }
}

function saveCustomBarcodeName(canonicalCode: string, name: string): void {
  try {
    const map = readCustomBarcodeMap();
    map[canonicalCode] = name;
    window.localStorage.setItem(CUSTOM_BARCODES_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // ignore
  }
}

function buildSyntheticFlyerItemFromProduct(
  product: ScannedProductProfile,
  code: string
): FlyerItem {
  const displayName = [product.brand, product.name, product.quantity]
    .filter((s) => Boolean(s && s.trim()))
    .reduce<string[]>((acc, part) => {
      const clean = part.trim();
      if (!acc.some((existing) => existing.toLowerCase().includes(clean.toLowerCase()))) {
        acc.push(clean);
      }
      return acc;
    }, [])
    .join(" ");

  const aisle = classifyAisle(displayName, product.categories?.join(" "));
  return {
    id: -Math.abs(Number.parseInt(code.slice(-8), 10) || 1),
    flyerId: 0,
    merchant: product.brand || "Produit scanné",
    merchantLogo: null,
    name: displayName || `Produit ${code}`,
    brand: product.brand || null,
    description: product.quantity || null,
    saleStory: null,
    price: null,
    originalPrice: null,
    priceDisplay: "Prix à vérifier",
    prePriceText: null,
    postPriceText: null,
    cutoutImageUrl: product.imageUrl,
    validFrom: null,
    validTo: null,
    left: 0,
    right: 0,
    top: 0,
    bottom: 0,
    aisle,
    normalizedKey: normalizeProductKey(displayName || code),
    unitInfo: null,
    discountPercent: null,
  };
}

export function useBarcodeScanner({
  open,
  postalCode,
  shoppingListItems,
}: {
  open: boolean;
  postalCode: string;
  shoppingListItems: ShoppingListItem[];
}) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const scanCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const consensusRef = useRef<BarcodeConsensusTracker | null>(null);
  const scanSessionRef = useRef(0);
  const lookupAbortRef = useRef<AbortController | null>(null);

  const [cameraActive, setCameraActive] = useState(false);
  const [cameraStarting, setCameraStarting] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [capabilities, setCapabilities] = useState<CameraCapabilitiesInfo>({
    supportsTorch: false,
    zoomRange: null,
    width: 0,
    height: 0,
  });
  const [torchOn, setTorchOn] = useState(false);
  const [currentZoom, setCurrentZoom] = useState(1);
  const [videoDevices, setVideoDevices] = useState<VideoDeviceOption[]>([]);
  const [activeDeviceId, setActiveDeviceId] = useState<string | undefined>(undefined);
  const [engineLabel, setEngineLabel] = useState<string>("Lecteur 1D");
  const [showScanTip, setShowScanTip] = useState(false);
  const [justLockedCode, setJustLockedCode] = useState<string | null>(null);

  const [photoDecoding, setPhotoDecoding] = useState(false);
  const [photoMessage, setPhotoMessage] = useState<string | null>(null);

  const [manualCode, setManualCode] = useState("");
  const [customProductName, setCustomProductName] = useState("");
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<BarcodeLookupResult | null>(null);
  /** Vrai quand la recherche elle-même a échoué (panne, réseau) : le produit n'est pas « inconnu » pour autant. */
  const [lookupFailed, setLookupFailed] = useState(false);
  const [showEquivalents, setShowEquivalents] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);
  const [recentScans, setRecentScans] = useState<RecentScanEntry[]>(() => readRecentScans());

  const stopCamera = useCallback(() => {
    scanSessionRef.current += 1;
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    consensusRef.current?.reset();
    setCameraActive(false);
    setCameraStarting(false);
    setTorchOn(false);
    setCurrentZoom(1);
    setShowScanTip(false);
  }, []);

  const lookupBarcode = useCallback(
    async (
      code: string,
      opts?: { hint?: string; customName?: string; detectedEngine?: string }
    ) => {
      const clean = cleanBarcodeDigits(code);
      if (clean.length < 6) return;

      stopCamera();
      lookupAbortRef.current?.abort();
      const controller = new AbortController();
      lookupAbortRef.current = controller;

      const norm = normalizeBarcodeForLookup(clean);
      const savedMap = readCustomBarcodeMap();
      const rememberedCustom =
        opts?.customName ?? savedMap[norm.ean13 ?? norm.canonicalCode] ?? savedMap[norm.canonicalCode];

      setManualCode(clean);
      setCustomProductName(rememberedCustom ?? "");
      setPhotoMessage(null);
      setLoading(true);
      setResult(null);

      try {
        const params = new URLSearchParams({ postalCode });
        if (opts?.hint) params.set("hint", opts.hint);
        if (rememberedCustom) params.set("customName", rememberedCustom);

        const res = await fetch(`/api/barcode/${encodeURIComponent(clean)}?${params.toString()}`, {
          signal: controller.signal,
        });
        const data: unknown = await res.json().catch(() => null);
        if (controller.signal.aborted) return;

        // Normalisation défensive (V3.5 P0-1 + V4.4)
        const normalized = normalizeBarcodeLookupResult(data, clean);
        setResult(normalized);
        setLookupFailed(res.status === 429 || res.status >= 500);

        // Expand equivalents automatically when they are the ONLY promos available
        const onlyEquiv = normalized.promoVerdict?.status === "equivalent_only";
        setShowEquivalents(onlyEquiv);

        // Save in recent aisle scans history
        const label =
          normalized.product?.name || opts?.hint || rememberedCustom || normalized.formattedCode;
        const brand = normalized.product?.brand || "";
        const onSale = normalized.promoVerdict?.status === "on_sale_now";
        setRecentScans(
          saveRecentScan({
            code: normalized.code,
            formattedCode: normalized.formattedCode,
            label,
            brand,
            onSale,
          })
        );
      } catch (err) {
        if ((err as Error)?.name === "AbortError") return;
        setLookupFailed(true);
        setResult(
          normalizeBarcodeLookupResult(
            {
              found: false,
              code: clean,
              error: "La recherche n'a pas répondu. Vérifie ta connexion, puis réessaie.",
              offers: [],
            },
            clean
          )
        );
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      }
    },
    [postalCode, stopCamera]
  );

  const startCamera = useCallback(
    async (requestedDeviceId?: string) => {
      setCameraError(null);
      setPhotoMessage(null);
      setJustLockedCode(null);
      setCameraStarting(true);

      // Stop any existing stream first
      const run = ++scanSessionRef.current;
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
      }

      try {
        // Warm up ZXing-C++ WASM + native detector concurrently with getUserMedia
        void warmUpScannerEngines().then((st) => setEngineLabel(st.engineLabel));

        const stream = await openRearCameraStream(requestedDeviceId);
        // Permission accordée après la fermeture ou l'arrêt : on n'allume pas la caméra pour rien.
        if (run !== scanSessionRef.current) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;

        const video = videoRef.current;
        if (video) {
          video.setAttribute("playsinline", "true");
          video.setAttribute("webkit-playsinline", "true");
          video.muted = true;
          video.srcObject = stream;

          // Wait briefly for metadata so videoWidth/videoHeight are ready on iOS Safari
          await new Promise<void>((resolve) => {
            if (video.readyState >= 1 && video.videoWidth > 0) {
              resolve();
              return;
            }
            const onReady = () => {
              video.removeEventListener("loadedmetadata", onReady);
              resolve();
            };
            video.addEventListener("loadedmetadata", onReady, { once: true });
            setTimeout(resolve, 1200);
          });

          await video.play().catch(() => {});
        }
        if (run !== scanSessionRef.current) return;

        const track = stream.getVideoTracks()[0];
        const activeId = track?.getSettings?.()?.deviceId;
        setActiveDeviceId(activeId);
        setCapabilities(inspectTrackCapabilities(stream));
        setTorchOn(false);
        setCurrentZoom(1);
        setCameraActive(true);
        setCameraStarting(false);

        // Enumerate devices AFTER permission is granted (labels are unlocked on iOS/Android)
        void listVideoCameras().then((cams) => setVideoDevices(cams));
      } catch (err) {
        if (run !== scanSessionRef.current) return;
        setCameraStarting(false);
        setCameraActive(false);
        setCameraError(describeCameraError(err));
      }
    },
    []
  );

  // Pre-warm ZXing WASM when modal opens so camera scanning starts at full HD accuracy right away
  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    void warmUpScannerEngines().then((status) => {
      if (!cancelled) setEngineLabel(status.engineLabel);
    });
    return () => {
      cancelled = true;
    };
  }, [open]);

  // Live multi-engine decoding loop (works on iOS Safari, Android Chrome, Firefox, Desktop!)
  useEffect(() => {
    if (!cameraActive || !open) return;

    const sessionId = ++scanSessionRef.current;
    if (!scanCanvasRef.current) {
      scanCanvasRef.current = document.createElement("canvas");
    }
    if (!consensusRef.current) {
      consensusRef.current = new BarcodeConsensusTracker({ requiredReads: 2, windowMs: 1600 });
    } else {
      consensusRef.current.reset();
    }

    let frameIdx = 0;
    let timerId: ReturnType<typeof setTimeout> | null = null;
    const tipTimerId = setTimeout(() => {
      if (scanSessionRef.current === sessionId) {
        setShowScanTip(true);
      }
    }, 4500);

    const tick = async () => {
      if (scanSessionRef.current !== sessionId) return;
      const video = videoRef.current;
      const canvas = scanCanvasRef.current;

      if (video && canvas && video.readyState >= 2 && video.videoWidth > 0) {
        try {
          const candidate = await decodeVideoFrame(video, canvas, frameIdx);
          frameIdx += 1;

          if (scanSessionRef.current !== sessionId) return;

          // Refresh engine label once ZXing WASM finishes warming up mid-session
          if (frameIdx === 3 || frameIdx === 12) {
            setEngineLabel(getScannerEngineStatus().engineLabel);
          }

          if (candidate && consensusRef.current) {
            const confirmed = consensusRef.current.observe(candidate);
            if (confirmed) {
              setJustLockedCode(confirmed.normalized.formattedDisplay);
              playScanSuccessFeedback();
              // Brief visual confirmation before switching to product lookup
              timerId = setTimeout(() => {
                void lookupBarcode(confirmed.code, { detectedEngine: confirmed.engine });
              }, 160);
              return;
            }
          }
        } catch {
          // ignore transient frame decoding errors
        }
      }

      if (scanSessionRef.current === sessionId) {
        timerId = setTimeout(() => void tick(), 110);
      }
    };

    timerId = setTimeout(() => void tick(), 140);

    return () => {
      if (scanSessionRef.current === sessionId) {
        scanSessionRef.current += 1;
      }
      if (timerId) clearTimeout(timerId);
      clearTimeout(tipTimerId);
    };
  }, [cameraActive, open, lookupBarcode]);

  // La caméra s'arrête quand l'écran se ferme ou passe à l'arrière-plan (pile de l'iPhone).
  // Rien d'autre ne doit relancer cet effet : son nettoyage coupe la caméra en cours.
  useEffect(() => {
    if (!open) return;
    const handleVisibility = () => {
      if (document.visibilityState === "hidden" && streamRef.current) stopCamera();
    };
    document.addEventListener("visibilitychange", handleVisibility);
    return () => {
      document.removeEventListener("visibilitychange", handleVisibility);
      // À la prochaine ouverture : ni caméra « active » sans image, ni recherche qui tourne sans fin.
      stopCamera();
      lookupAbortRef.current?.abort();
      setLoading(false);
    };
  }, [open, stopCamera]);

  const handleToggleTorch = useCallback(async () => {
    const next = !torchOn;
    const ok = await setCameraTorch(streamRef.current, next);
    if (ok) setTorchOn(next);
  }, [torchOn]);

  const handleCycleZoom = useCallback(async () => {
    if (!capabilities.zoomRange) return;
    const { min, max } = capabilities.zoomRange;
    const presets = [1, 1.5, 2, 2.5].filter((z) => z >= min && z <= max);
    if (presets.length === 0) return;
    const next = presets.find((z) => z > currentZoom + 0.15) ?? presets[0];
    const ok = await setCameraZoom(streamRef.current, next);
    if (ok) setCurrentZoom(next);
  }, [capabilities.zoomRange, currentZoom]);

  const handleSwitchCamera = useCallback(() => {
    if (videoDevices.length < 2) return;
    const idx = videoDevices.findIndex((d) => d.deviceId === activeDeviceId);
    const nextDevice = videoDevices[(idx + 1) % videoDevices.length];
    if (nextDevice) {
      void startCamera(nextDevice.deviceId);
    }
  }, [videoDevices, activeDeviceId, startCamera]);

  const handlePhotoSelected = useCallback(
    async (file: File | null | undefined) => {
      if (!file) return;
      stopCamera();
      setPhotoDecoding(true);
      setPhotoMessage(null);
      setCameraError(null);
      try {
        const decoded = await decodeBarcodeFromImageFile(file);
        if (decoded) {
          playScanSuccessFeedback();
          setPhotoDecoding(false);
          await lookupBarcode(decoded.code, { detectedEngine: decoded.engine });
        } else {
          setPhotoDecoding(false);
          setPhotoMessage(
            "Aucun code-barres net détecté sur cette photo. Rapproche-toi bien du code-barres en évitant les reflets, ou tape les chiffres dessous."
          );
        }
      } catch {
        setPhotoDecoding(false);
        setPhotoMessage("Impossible d'analyser cette image. Réessaie ou saisis les chiffres du code-barres.");
      }
    },
    [lookupBarcode, stopCamera]
  );

  const handleSaveCustomName = useCallback(
    (e: React.FormEvent) => {
      e.preventDefault();
      if (!result) return;
      const trimmed = customProductName.trim();
      if (!trimmed) return;
      const norm = normalizeBarcodeForLookup(result.code);
      saveCustomBarcodeName(norm.ean13 ?? norm.canonicalCode, trimmed);
      void lookupBarcode(result.code, { customName: trimmed });
    },
    [result, customProductName, lookupBarcode]
  );

  const handleCopyBarcode = useCallback((codeText: string) => {
    if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(codeText).then(() => {
        setCopiedCode(true);
        setTimeout(() => setCopiedCode(false), 1800);
      });
    }
  }, []);

  // Manual code validation hint
  const manualValidation = useMemo(() => {
    const digits = cleanBarcodeDigits(manualCode);
    if (digits.length < 6) return null;
    return normalizeBarcodeForLookup(digits);
  }, [manualCode]);

  // Split annotated offers into exact / variant / equivalent
  const { exactOffers, variantOffers, equivalentOffers } = useMemo(() => {
    const all = result?.annotatedOffers ?? [];
    return {
      exactOffers: all.filter((a) => a.matchLevel === "exact"),
      variantOffers: all.filter((a) => a.matchLevel === "variant"),
      equivalentOffers: all.filter((a) => a.matchLevel === "equivalent"),
    };
  }, [result]);

  // Cross-check against active shopping list
  const listCrossCheck = useMemo(
    () =>
      matchScannedProductToShoppingList(
        result?.product,
        result?.annotatedOffers ?? [],
        shoppingListItems
      ),
    [result, shoppingListItems]
  );

  // Synthetic unpriced item for adding/watching a scanned product even when NOT in flyers!
  const syntheticProductItem = useMemo(() => {
    if (!result?.product) return null;
    return buildSyntheticFlyerItemFromProduct(result.product, result.code);
  }, [result]);

  return {
    videoRef,
    cameraActive,
    cameraStarting,
    cameraError,
    capabilities,
    torchOn,
    currentZoom,
    videoDevices,
    activeDeviceId,
    engineLabel,
    showScanTip,
    justLockedCode,
    photoDecoding,
    photoMessage,
    manualCode,
    setManualCode,
    manualValidation,
    customProductName,
    setCustomProductName,
    loading,
    result,
    lookupFailed,
    showEquivalents,
    setShowEquivalents,
    copiedCode,
    recentScans,
    exactOffers,
    variantOffers,
    equivalentOffers,
    listCrossCheck,
    syntheticProductItem,
    startCamera,
    stopCamera,
    lookupBarcode,
    handleToggleTorch,
    handleCycleZoom,
    handleSwitchCamera,
    handlePhotoSelected,
    handleSaveCustomName,
    handleCopyBarcode,
  };
}
