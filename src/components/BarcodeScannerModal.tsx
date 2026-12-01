"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  Camera,
  CameraOff,
  Loader2,
  Plus,
  ScanBarcode,
  Search,
  ShieldCheck,
  Star,
  Store,
  X,
} from "lucide-react";
import { formatCAD } from "@/lib/pricing";
import type { FlyerItem } from "@/lib/types";
import { isPriceMatchEligible } from "@/lib/item-actions";
import { normalizeBarcodeLookupResult, type BarcodeLookupResult } from "@/lib/barcode-lookup";
import type { PriceMatchProofData } from "./PriceMatchSheet";

interface BarcodeScannerModalProps {
  open: boolean;
  postalCode: string;
  priceMatchStore: string;
  isWatched?: (name: string) => boolean;
  onClose: () => void;
  onAddToList: (item: FlyerItem, options?: { isPriceMatch?: boolean }) => void;
  onToggleWatch?: (item: FlyerItem, targetPrice: number | null) => void;
  onOpenPriceMatch: (proof: PriceMatchProofData) => void;
}

const SAMPLE_BARCODES = [
  { label: "Beurre d'arachide Kraft", code: "0068100084245", hint: "beurre d'arachide Kraft" },
  { label: "Nutella 725g", code: "0062020001204", hint: "Nutella" },
  { label: "Coca-Cola", code: "0067000104835", hint: "Coca-Cola" },
];

export function BarcodeScannerModal({
  open,
  postalCode,
  priceMatchStore,
  isWatched,
  onClose,
  onAddToList,
  onToggleWatch,
  onOpenPriceMatch,
}: BarcodeScannerModalProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [manualCode, setManualCode] = useState("");
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<BarcodeLookupResult | null>(null);

  const stopCamera = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setCameraActive(false);
  }, []);

  const lookupBarcode = useCallback(
    async (code: string, hint?: string) => {
      const clean = code.replace(/[^0-9]/g, "");
      if (clean.length < 8) return;
      stopCamera();
      setManualCode(clean);
      setLoading(true);
      setResult(null);
      try {
        const params = new URLSearchParams({ postalCode });
        if (hint) params.set("hint", hint);
        const res = await fetch(`/api/barcode/${encodeURIComponent(clean)}?${params.toString()}`);
        const data: unknown = await res.json().catch(() => null);
        // V3.5 (P0-1) : normalisation défensive — `offers` est TOUJOURS un tableau.
        setResult(normalizeBarcodeLookupResult(data, clean));
      } catch {
        setResult({
          found: false,
          code: clean,
          error: "Erreur réseau lors de la vérification du code-barres.",
          offers: [],
        });
      } finally {
        setLoading(false);
      }
    },
    [postalCode, stopCamera]
  );

  const startCamera = useCallback(async () => {
    setCameraError(null);
    if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      setCameraError("Caméra non accessible sur ce navigateur. Saisis le code UPC manuellement.");
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "environment" },
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }
      setCameraActive(true);
    } catch {
      setCameraError(
        "Autorisation caméra refusée ou indisponible. Tu peux taper le code-barres ci-dessous."
      );
    }
  }, []);

  // Poll native BarcodeDetector when camera is running
  useEffect(() => {
    if (!cameraActive || !open) return;
    const win = window as unknown as {
      BarcodeDetector?: new (opts: { formats: string[] }) => {
        detect: (el: HTMLVideoElement) => Promise<Array<{ rawValue?: string }>>;
      };
    };
    if (!win.BarcodeDetector) return;

    const detector = new win.BarcodeDetector({
      formats: ["ean_13", "ean_8", "upc_a", "upc_e"],
    });
    let active = true;

    const tick = async () => {
      if (!active || !videoRef.current) return;
      try {
        const codes = await detector.detect(videoRef.current);
        const hit = codes.find((c) => c.rawValue && c.rawValue.length >= 8);
        if (hit?.rawValue) {
          void lookupBarcode(hit.rawValue);
          return;
        }
      } catch {
        // ignore frame decode error
      }
      if (active) setTimeout(tick, 350);
    };

    const timer = setTimeout(tick, 400);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [cameraActive, open, lookupBarcode]);

  useEffect(() => {
    return () => {
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
      }
    };
  }, [open]);

  if (!open || typeof document === "undefined") return null;

  const portalTarget = document.fullscreenElement ?? document.body;
  const offers = Array.isArray(result?.offers) ? result.offers : [];

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-[2px] p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg max-h-[92vh] overflow-y-auto rounded-t-2xl sm:rounded-2xl bg-[#F7F5F0] border border-[#E5DFD3] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between bg-[#114B3C] px-5 py-4 text-white">
          <div className="flex items-center gap-2">
            <ScanBarcode className="h-5 w-5 text-[#A7E5CE]" />
            <div>
              <h2 className="font-extrabold text-sm sm:text-base">
                Scanner code-barres — Mode En magasin
              </h2>
              <p className="text-[11px] text-[#C6EBDD]">
                Vérifie si un article en rayon est moins cher en circulaire ailleurs
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fermer le scanner"
            className="rounded-lg bg-white/15 p-1.5 text-white hover:bg-white/25 cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="p-4 sm:p-5 space-y-4">
          {/* Camera viewport */}
          <div className="qc-card overflow-hidden bg-[#181C1A] relative">
            <video
              ref={videoRef}
              playsInline
              muted
              className={`w-full h-52 object-cover ${cameraActive ? "block" : "hidden"}`}
            />
            {cameraActive ? (
              <>
                <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                  <div className="h-24 w-60 rounded-xl border-2 border-[#A7E5CE] shadow-[0_0_0_9999px_rgba(0,0,0,0.35)]" />
                </div>
                <button
                  type="button"
                  onClick={stopCamera}
                  className="absolute bottom-3 right-3 inline-flex items-center gap-1 rounded-lg bg-black/70 px-3 py-1.5 text-xs font-bold text-white cursor-pointer"
                >
                  <CameraOff className="h-3.5 w-3.5" />
                  Arrêter
                </button>
              </>
            ) : (
              <div className="flex flex-col items-center justify-center py-8 px-4 text-center gap-3 bg-[#FAF8F4]">
                <button
                  type="button"
                  onClick={() => void startCamera()}
                  className="inline-flex items-center gap-2 rounded-xl bg-[#114B3C] px-5 py-2.5 text-sm font-extrabold text-white hover:bg-[#0C392D] cursor-pointer"
                >
                  <Camera className="h-4 w-4" />
                  Activer la caméra (téléphone)
                </button>
                {cameraError && (
                  <p className="text-xs text-[#D94E28] max-w-sm">{cameraError}</p>
                )}
              </div>
            )}
          </div>

          {/* Manual UPC input */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void lookupBarcode(manualCode);
            }}
            className="flex gap-2"
          >
            <div className="relative flex-1">
              <Search className="absolute left-3 top-2.5 h-4 w-4 text-[#7F8782]" />
              <input
                type="text"
                inputMode="numeric"
                value={manualCode}
                onChange={(e) => setManualCode(e.target.value)}
                placeholder="Ou tape un code UPC / EAN (ex. 0068100084245)…"
                className="w-full rounded-xl border border-[#D5CEC0] bg-white py-2 pl-9 pr-3 font-mono text-xs sm:text-sm focus:border-[#114B3C] focus:outline-none"
              />
            </div>
            <button
              type="submit"
              disabled={loading}
              className="rounded-xl bg-[#181C1A] px-4 py-2 text-xs font-bold text-white hover:bg-[#114B3C] cursor-pointer"
            >
              Vérifier
            </button>
          </form>

          {/* Sample test barcodes */}
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] font-semibold text-[#7F8782]">Tester :</span>
            {SAMPLE_BARCODES.map((s) => (
              <button
                key={s.code}
                type="button"
                onClick={() => void lookupBarcode(s.code, s.hint)}
                className="rounded-full bg-[#EFEAE0] px-2.5 py-1 text-[11px] font-semibold text-[#535C57] hover:bg-[#E5DFD3] cursor-pointer"
              >
                {s.label}
              </button>
            ))}
          </div>

          {/* Lookup Result */}
          {loading && (
            <div className="qc-card p-6 flex items-center justify-center gap-2 text-xs font-semibold text-[#535C57]">
              <Loader2 className="h-4 w-4 animate-spin text-[#114B3C]" />
              Identification du produit et scan des circulaires QC…
            </div>
          )}

          {result && !loading && (
            <div className="qc-card p-4 bg-white space-y-3">
              {result.product ? (
                <div className="flex items-center gap-3 pb-3 border-b border-[#EFEAE0]">
                  {result.product.imageUrl && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={result.product.imageUrl}
                      alt={result.product.name}
                      className="h-14 w-14 rounded-lg object-contain bg-[#FAF8F4] p-1 border border-[#EFEAE0]"
                    />
                  )}
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="font-extrabold text-sm text-[#181C1A]">
                        {result.product.name}
                      </span>
                      {result.product.isHalalLabeled && (
                        <span className="rounded bg-[#E6F2EE] px-1.5 py-0.5 text-[10px] font-extrabold text-[#114B3C]">
                          Certifié Halal
                        </span>
                      )}
                    </div>
                    <div className="text-xs text-[#535C57]">
                      {[result.product.brand, result.product.quantity].filter(Boolean).join(" · ")}{" "}
                      · <span className="font-mono">{result.code}</span>
                    </div>
                  </div>
                </div>
              ) : (
                <p className="text-xs font-semibold text-[#D94E28]">{result.error}</p>
              )}

              {offers.length > 0 ? (
                <div className="space-y-2">
                  <div className="text-xs font-extrabold text-[#114B3C]">
                    Trouvé dans {offers.length} circulaire
                    {offers.length > 1 ? "s" : ""} cette semaine :
                  </div>
                  {offers.slice(0, 5).map((offer) => {
                    const watched = isWatched?.(offer.name) ?? false;
                    return (
                    <div
                      key={`${offer.flyerId}-${offer.id}`}
                      className="flex items-center justify-between gap-2 rounded-xl border border-[#EFEAE0] bg-[#FAF8F4] p-2.5"
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-extrabold text-[#114B3C] flex items-center gap-1">
                          <Store className="h-3 w-3" />
                          {offer.merchant}
                        </div>
                        <div className="text-xs font-semibold text-[#181C1A] truncate">
                          {offer.name}
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <span className="font-mono text-sm font-extrabold text-[#D94E28]">
                          {offer.price !== null ? formatCAD(offer.price) : offer.priceDisplay}
                        </span>
                        {onToggleWatch && (
                          <button
                            type="button"
                            onClick={() => onToggleWatch(offer, offer.price)}
                            aria-label={watched ? `Retirer ${offer.name} des favoris` : `Suivre ${offer.name} dans mes favoris`}
                            className={`rounded-lg border p-1.5 transition cursor-pointer ${
                              watched
                                ? "border-[#B87A14] bg-[#FDF4E3] text-[#B87A14]"
                                : "border-[#E5DFD3] bg-white text-[#7F8782] hover:border-[#B87A14] hover:text-[#B87A14]"
                            }`}
                            title={watched ? "Déjà dans tes favoris" : "Suivre dans Mes Favoris"}
                          >
                            <Star className={`h-3.5 w-3.5 ${watched ? "fill-current" : ""}`} />
                          </button>
                        )}
                        {isPriceMatchEligible(offer, priceMatchStore) && (
                        <button
                          aria-label={`Ouvrir preuve Imbattable chez ${priceMatchStore}`}
                          type="button"
                          onClick={() =>
                            onOpenPriceMatch({
                              name: offer.name,
                              merchant: offer.merchant,
                              price: offer.price,
                              priceDisplay: offer.priceDisplay,
                              cutoutImageUrl: offer.cutoutImageUrl,
                              validFrom: offer.validFrom,
                              validTo: offer.validTo,
                              saleStory: offer.saleStory,
                              unitBadge: offer.unitInfo?.displayBadge ?? null,
                            })
                          }
                          className="rounded-lg bg-[#114B3C] px-2.5 py-1.5 text-[11px] font-bold text-white hover:bg-[#0C392D] cursor-pointer"
                          title={`Ouvrir preuve Imbattable chez ${priceMatchStore}`}
                        >
                          <ShieldCheck className="h-3.5 w-3.5" />
                        </button>
                        )}
                        <button
                          type="button"
                          onClick={() =>
                            onAddToList(offer, { isPriceMatch: isPriceMatchEligible(offer, priceMatchStore) })
                          }
                          aria-label={`Ajouter ${offer.name} à ma liste`}
                          className="rounded-lg border border-[#E5DFD3] bg-white p-1.5 text-[#181C1A] hover:bg-[#EFEAE0] cursor-pointer"
                          title="Ajouter à ma liste"
                        >
                          <Plus className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  );})}
                </div>
              ) : result.product ? (
                <p className="text-xs text-[#535C57]">
                  Ce produit précis n&apos;apparaît pas en circulaire cette semaine autour de{" "}
                  <span className="font-mono font-bold">{postalCode}</span>.
                </p>
              ) : null}
            </div>
          )}
        </div>
      </div>
    </div>,
    portalTarget
  );
}
