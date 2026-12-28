"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  AlertTriangle,
  Camera,
  CameraOff,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Copy,
  Flashlight,
  History,
  ImagePlus,
  Loader2,
  MapPin,
  Package,
  Plus,
  RefreshCw,
  ScanBarcode,
  Search,
  ShieldCheck,
  Sparkles,
  Star,
  Store,
  SwitchCamera,
  X,
  ZoomIn,
} from "lucide-react";
import type { AnnotatedBarcodeOffer } from "@/lib/barcode-matcher";
import { cleanBarcodeDigits, normalizeBarcodeForLookup } from "@/lib/barcode-utils";
import { isPriceMatchEligible, defaultFavoriteTarget } from "@/lib/item-actions";
import { offerPeekFromFlyerItem, type OfferPeek } from "@/lib/offer-navigation";
import { formatCAD, formatUnitBadge } from "@/lib/pricing";
import type { FlyerItem, ShoppingListItem, WeightDisplayUnit } from "@/lib/types";
import { isOfferQuickLookOpen } from "./OfferQuickLook";
import type { PriceMatchProofData } from "./PriceMatchSheet";
import { SAMPLE_BARCODES, useBarcodeScanner, type UnpricedScannedProductInput } from "./scanner/useBarcodeScanner";

interface BarcodeScannerModalProps {
  open: boolean;
  postalCode: string;
  priceMatchStore: string;
  weightUnit?: WeightDisplayUnit;
  shoppingListItems?: ShoppingListItem[];
  isWatched?: (name: string) => boolean;
  onClose: () => void;
  onAddToList: (item: FlyerItem, options?: { isPriceMatch?: boolean }) => void;
  onAddUnpricedProduct?: (product: UnpricedScannedProductInput) => void;
  onToggleListItemChecked?: (itemId: string) => void;
  onToggleWatch?: (item: FlyerItem, targetPrice: number | null) => void;
  onOpenPriceMatch: (proof: PriceMatchProofData) => void;
  onOpenInFlyer?: (offer: OfferPeek) => void;
  onOpenInCompare?: (query: string) => void;
}

const NUTRISCORE_STYLES: Record<string, string> = {
  A: "bg-[#038141] text-white",
  B: "bg-[#85BB2F] text-white",
  C: "bg-[#FECB02] text-[#181C1A]",
  D: "bg-[#EE8100] text-white",
  E: "bg-[#E63E11] text-white",
};

export function BarcodeScannerModal({
  open,
  postalCode,
  priceMatchStore,
  weightUnit = "100g",
  shoppingListItems = [],
  isWatched,
  onClose,
  onAddToList,
  onAddUnpricedProduct,
  onToggleListItemChecked,
  onToggleWatch,
  onOpenPriceMatch,
  onOpenInFlyer,
  onOpenInCompare,
}: BarcodeScannerModalProps) {
  const {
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
  } = useBarcodeScanner({ open, postalCode, shoppingListItems });
  const photoCameraInputRef = useRef<HTMLInputElement | null>(null);
  const photoGalleryInputRef = useRef<HTMLInputElement | null>(null);
  const [failedImageUrl, setFailedImageUrl] = useState<string | null>(null);
  /** Code du produit qu'on vient d'ajouter : le bouton le confirme un instant. */
  const [addedCode, setAddedCode] = useState<string | null>(null);
  const addedUnpricedFeedback = addedCode !== null && addedCode === result?.code;

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !isOfferQuickLookOpen()) {
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [open, onClose]);

  const handleAddScannedProductWithoutPrice = useCallback(() => {
    if (!result?.product || !syntheticProductItem) return;
    if (onAddUnpricedProduct) {
      onAddUnpricedProduct({
        name: syntheticProductItem.name,
        brand: result.product.brand,
        aisle: syntheticProductItem.aisle,
        imageUrl: result.product.imageUrl,
        barcode: result.formattedCode,
      });
    } else {
      onAddToList(syntheticProductItem);
    }
    setAddedCode(result.code);
    setTimeout(() => setAddedCode(null), 2400);
  }, [result, syntheticProductItem, onAddUnpricedProduct, onAddToList]);

  if (!open || typeof document === "undefined") return null;

  const portalTarget = document.fullscreenElement ?? document.body;
  const verdict = result?.promoVerdict;
  const watchedProduct = syntheticProductItem ? (isWatched?.(syntheticProductItem.name) ?? false) : false;

  const renderOfferCard = (annotated: AnnotatedBarcodeOffer, tone: "exact" | "variant" | "equivalent") => {
    const offer = annotated.offer;
    const watched = isWatched?.(offer.name) ?? false;
    const isUpcoming = annotated.timingStatus === "upcoming";
    const borderClass =
      tone === "exact"
        ? isUpcoming
          ? "border-[#D8B4FE] bg-[#FAF5FF]"
          : "border-[#B6DDD0] bg-[#E6F2EE]"
        : tone === "variant"
          ? "border-[#ECD5A6] bg-[#FDF4E3]"
          : "border-[#EFEAE0] bg-[#FAF8F4]";

    return (
      <div
        key={`${offer.flyerId}-${offer.id}-${tone}`}
        className={`rounded-xl border p-3 space-y-2 ${borderClass}`}
      >
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="inline-flex items-center gap-1 text-xs font-extrabold text-[#114B3C]">
                <Store className="h-3 w-3 shrink-0" />
                {offer.merchant}
              </span>
              <span
                className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold ${
                  isUpcoming
                    ? "bg-[#EFE3FF] text-[#6B21A8]"
                    : "bg-[#E6F2EE] text-[#114B3C]"
                }`}
              >
                {annotated.timingLabel}
              </span>
              {(() => {
                const badge = formatUnitBadge(offer.unitInfo, weightUnit);
                return badge ? (
                  <span className="rounded bg-white/90 border border-[#E5DFD3] px-1.5 py-0.5 font-mono text-[10px] font-bold text-[#535C57]">
                    {badge}
                  </span>
                ) : null;
              })()}
            </div>
            <div className="mt-0.5 text-xs font-bold text-[#181C1A] leading-snug">
              {offer.name}
            </div>
            {offer.description &&
              offer.description.toLowerCase() !== offer.name.toLowerCase() && (
                <div className="text-[11px] text-[#535C57] line-clamp-2 mt-0.5">
                  {offer.description}
                </div>
              )}
          </div>
          <div className="text-right shrink-0">
            <div className="font-mono text-sm font-extrabold text-[#D94E28]">
              {offer.priceDisplay || (offer.price !== null ? formatCAD(offer.price) : "Voir circulaire")}
            </div>
            {offer.originalPrice !== null &&
              offer.price !== null &&
              offer.originalPrice > offer.price && (
                <div className="font-mono text-[10px] text-[#7F8782] line-through">
                  {formatCAD(offer.originalPrice)}
                </div>
              )}
          </div>
        </div>

        {annotated.caution && (
          <div
            className={`flex items-start gap-1.5 rounded-lg px-2 py-1.5 text-[11px] font-semibold ${
              tone === "variant"
                ? "bg-[#FDF4E3] text-[#8F5D0B] border border-[#ECD5A6]"
                : "bg-white/80 text-[#535C57] border border-[#E5DFD3]"
            }`}
          >
            <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
            <span>{annotated.caution}</span>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-end gap-1.5 pt-0.5">
          {onOpenInFlyer && offer.flyerId > 0 && offer.id > 0 && (
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenInFlyer(offerPeekFromFlyerItem(offer));
              }}
              aria-label={`Voir ${offer.name} dans le circulaire ${offer.merchant}`}
              className="inline-flex items-center gap-1 rounded-lg border border-[#D5CEC0] bg-white px-2 py-1 text-[11px] font-bold text-[#114B3C] hover:bg-[#E6F2EE] cursor-pointer"
            >
              <MapPin className="h-3 w-3" />
              Circulaire
            </button>
          )}
          {onToggleWatch && (
            <button
              type="button"
              onClick={() => onToggleWatch(offer, defaultFavoriteTarget(offer))}
              aria-label={
                watched
                  ? `Retirer ${offer.name} des favoris`
                  : `Suivre ${offer.name} dans mes favoris`
              }
              className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-bold transition cursor-pointer ${
                watched
                  ? "border-[#B87A14] bg-[#FDF4E3] text-[#B87A14]"
                  : "border-[#E5DFD3] bg-white text-[#535C57] hover:border-[#B87A14] hover:text-[#B87A14]"
              }`}
              title={watched ? "Déjà dans tes favoris" : "Suivre dans Mes Favoris"}
            >
              <Star className={`h-3 w-3 ${watched ? "fill-current" : ""}`} />
              {watched ? "Suivi" : "Suivre"}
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
                  unitBadge: formatUnitBadge(offer.unitInfo, weightUnit),
                })
              }
              className="inline-flex items-center gap-1 rounded-lg bg-[#114B3C] px-2.5 py-1 text-[11px] font-bold text-white hover:bg-[#0C392D] cursor-pointer"
              title={`Ouvrir preuve Imbattable chez ${priceMatchStore}`}
            >
              <ShieldCheck className="h-3 w-3" />
              Imbattable
            </button>
          )}
          <button
            type="button"
            onClick={() =>
              onAddToList(offer, {
                isPriceMatch: isPriceMatchEligible(offer, priceMatchStore),
              })
            }
            aria-label={`Ajouter ${offer.name} à ma liste`}
            className="inline-flex items-center gap-1 rounded-lg bg-[#181C1A] px-2.5 py-1 text-[11px] font-bold text-white hover:bg-[#114B3C] cursor-pointer"
          >
            <Plus className="h-3 w-3" />
            Liste
          </button>
        </div>
      </div>
    );
  };

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-[2px] p-0 sm:p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Scanner code-barres"
    >
      <div
        className="w-full max-w-lg max-h-[93vh] overflow-y-auto rounded-t-2xl sm:rounded-2xl bg-[#F7F5F0] border border-[#E5DFD3] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="sticky top-0 z-10 flex items-center justify-between bg-[#114B3C] px-4 sm:px-5 py-3.5 text-white">
          <div className="flex items-center gap-2.5 min-w-0">
            <ScanBarcode className="h-5 w-5 text-[#A7E5CE] shrink-0" />
            <div className="min-w-0">
              <h2 className="font-extrabold text-sm sm:text-base leading-tight">
                Scanner code-barres
              </h2>
              <p className="text-[11px] text-[#C6EBDD] leading-snug">
                Vérifie les promos en rayon ou identifie un produit sans prix
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fermer le scanner"
            className="rounded-lg bg-white/15 p-1.5 text-white hover:bg-white/25 cursor-pointer shrink-0"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Hidden native camera & gallery file inputs */}
        <input
          ref={photoCameraInputRef}
          type="file"
          accept="image/*"
          capture="environment"
          aria-label="Prendre une photo du code-barres"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = "";
            void handlePhotoSelected(file);
          }}
        />
        <input
          ref={photoGalleryInputRef}
          type="file"
          accept="image/*"
          aria-label="Importer une image de code-barres"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = "";
            void handlePhotoSelected(file);
          }}
        />

        <div className="p-4 sm:p-5 space-y-4">
          {/* Camera viewport — <video> stays mounted without display:none so iOS Safari never freezes */}
          <div
            className={`qc-card overflow-hidden bg-[#181C1A] relative ${
              cameraActive ? "min-h-[256px]" : result && !loading ? "min-h-0" : "min-h-[152px]"
            }`}
          >
            <video
              ref={videoRef}
              playsInline
              autoPlay
              muted
              className={`w-full object-cover transition-opacity duration-200 ${
                cameraActive
                  ? "h-64 sm:h-72 opacity-100 relative"
                  : "h-1 opacity-0 pointer-events-none absolute inset-0"
              }`}
            />

            {cameraActive ? (
              <>
                {/* Top live status pill */}
                <div className="pointer-events-none absolute top-2.5 left-2.5 right-2.5 flex items-center justify-between gap-2">
                  <div className="inline-flex items-center gap-1.5 rounded-full bg-black/65 backdrop-blur-sm px-2.5 py-1 text-[11px] font-bold text-white">
                    <span
                      className={`h-2 w-2 rounded-full ${
                        justLockedCode ? "bg-[#34D399]" : "bg-[#A7E5CE] animate-pulse"
                      }`}
                    />
                    <span>
                      {justLockedCode
                        ? `Code lu : ${justLockedCode}`
                        : "Scan actif · Vise le code-barres"}
                    </span>
                  </div>
                  <span className="rounded-full bg-black/55 px-2 py-0.5 text-[10px] font-mono font-semibold text-[#C6EBDD]">
                    {engineLabel}
                  </span>
                </div>

                {/* Viewfinder targeting box + laser animation */}
                <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center px-6 pb-5">
                  <div
                    className={`relative h-24 sm:h-28 w-full max-w-[265px] rounded-xl border-2 transition-colors duration-150 shadow-[0_0_0_9999px_rgba(0,0,0,0.38)] flex items-center justify-center overflow-hidden ${
                      justLockedCode
                        ? "border-[#34D399] bg-[#34D399]/15"
                        : "border-[#A7E5CE]"
                    }`}
                  >
                    {!justLockedCode && (
                      <div className="qc-scan-laser h-0.5 w-[90%] rounded-full bg-[#34D399] shadow-[0_0_10px_#34D399]" />
                    )}
                  </div>
                  {showScanTip && !justLockedCode && (
                    <div className="mt-2 rounded-lg bg-black/75 px-2.5 py-1 text-[10px] font-semibold text-white text-center max-w-xs">
                      Astuce : recule un peu (15–20 cm), incline pour éviter les reflets, ou appuie sur « Photo »
                    </div>
                  )}
                </div>

                {/* Bottom camera controls (Torch, Zoom, Switch Lens, Photo fallback, Stop) */}
                <div className="absolute bottom-2 left-2 right-2 flex flex-wrap items-center justify-between gap-1">
                  <div className="flex flex-wrap items-center gap-1">
                    {capabilities.supportsTorch && (
                      <button
                        type="button"
                        onClick={() => void handleToggleTorch()}
                        aria-label={torchOn ? "Éteindre la lampe torche" : "Allumer la lampe torche"}
                        className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-bold cursor-pointer ${
                          torchOn
                            ? "bg-[#F59E0B] text-[#181C1A]"
                            : "bg-black/75 text-white hover:bg-black/90"
                        }`}
                      >
                        <Flashlight className="h-3 w-3" />
                        Lampe
                      </button>
                    )}
                    {capabilities.zoomRange && (
                      <button
                        type="button"
                        onClick={() => void handleCycleZoom()}
                        aria-label="Changer le zoom caméra"
                        className="inline-flex items-center gap-1 rounded-lg bg-black/75 px-2 py-1 text-[11px] font-bold text-white hover:bg-black/90 cursor-pointer"
                      >
                        <ZoomIn className="h-3 w-3" />
                        {currentZoom.toFixed(1).replace(".0", "")}×
                      </button>
                    )}
                    {videoDevices.length > 1 && (
                      <button
                        type="button"
                        onClick={handleSwitchCamera}
                        aria-label="Changer de caméra"
                        className="inline-flex items-center gap-1 rounded-lg bg-black/75 px-2 py-1 text-[11px] font-bold text-white hover:bg-black/90 cursor-pointer"
                      >
                        <SwitchCamera className="h-3 w-3" />
                        Lentille
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => photoCameraInputRef.current?.click()}
                      aria-label="Prendre une photo haute précision du code-barres"
                      className="inline-flex items-center gap-1 rounded-lg bg-[#114B3C]/95 px-2 py-1 text-[11px] font-bold text-white hover:bg-[#114B3C] cursor-pointer"
                    >
                      <Camera className="h-3 w-3" />
                      Photo
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={stopCamera}
                    aria-label="Arrêter la caméra"
                    className="inline-flex items-center gap-1 rounded-lg bg-black/80 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-black cursor-pointer"
                  >
                    <CameraOff className="h-3 w-3" />
                    Arrêter
                  </button>
                </div>
              </>
            ) : (
              <div
                className={`flex flex-col items-center justify-center text-center bg-[#FAF8F4] ${
                  result && !loading && !cameraError && !photoMessage && !photoDecoding
                    ? "py-2.5 px-3 gap-2"
                    : "py-6 px-4 gap-3"
                }`}
              >
                <div className="flex flex-wrap items-center justify-center gap-2">
                  <button
                    type="button"
                    disabled={cameraStarting || photoDecoding}
                    onClick={() => void startCamera()}
                    className={`inline-flex items-center gap-1.5 rounded-xl bg-[#114B3C] font-extrabold text-white hover:bg-[#0C392D] disabled:opacity-60 cursor-pointer shadow-sm ${
                      result && !loading
                        ? "px-3.5 py-2 text-xs"
                        : "px-4 py-2.5 text-sm"
                    }`}
                  >
                    {cameraStarting ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Camera className="h-4 w-4" />
                    )}
                    {cameraStarting ? "Ouverture caméra…" : "Activer la caméra"}
                  </button>
                  <button
                    type="button"
                    disabled={photoDecoding}
                    onClick={() => photoCameraInputRef.current?.click()}
                    className={`inline-flex items-center gap-1.5 rounded-xl border border-[#114B3C]/30 bg-white font-bold text-[#114B3C] hover:bg-[#E6F2EE] disabled:opacity-60 cursor-pointer ${
                      result && !loading ? "px-3 py-2 text-xs" : "px-3.5 py-2.5 text-xs sm:text-sm"
                    }`}
                  >
                    <ScanBarcode className="h-4 w-4" />
                    Prendre une photo
                  </button>
                  <button
                    type="button"
                    disabled={photoDecoding}
                    onClick={() => photoGalleryInputRef.current?.click()}
                    className={`inline-flex items-center gap-1.5 rounded-xl border border-[#D5CEC0] bg-white font-bold text-[#535C57] hover:bg-[#EFEAE0] disabled:opacity-60 cursor-pointer ${
                      result && !loading ? "px-2.5 py-2 text-xs" : "px-3 py-2.5 text-xs"
                    }`}
                  >
                    <ImagePlus className="h-4 w-4" />
                    Image
                  </button>
                </div>

                {(!result || loading) && (
                  <p className="text-[11px] text-[#7F8782] max-w-sm">
                    Compatible iPhone, Android et ordinateur ({engineLabel}). En cas de reflet ou flou en magasin, utilise{" "}
                    <strong className="text-[#535C57]">Prendre une photo</strong>.
                  </p>
                )}

                {photoDecoding && (
                  <div className="inline-flex items-center gap-2 rounded-lg bg-[#E6F2EE] px-3 py-1.5 text-xs font-bold text-[#114B3C]">
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    Lecture du code-barres sur la photo…
                  </div>
                )}

                {cameraError && (
                  <p className="text-xs font-semibold text-[#D94E28] max-w-sm bg-[#FDF2EE] border border-[#F5CFC3] rounded-lg px-3 py-2">
                    {cameraError}
                  </p>
                )}

                {photoMessage && (
                  <p className="text-xs font-semibold text-[#8F5D0B] max-w-sm bg-[#FDF4E3] border border-[#ECD5A6] rounded-lg px-3 py-2">
                    {photoMessage}
                  </p>
                )}
              </div>
            )}
          </div>

          {/* Manual UPC / EAN input */}
          <div className="space-y-1.5">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void lookupBarcode(manualCode);
              }}
              className="flex gap-2"
            >
              <div className="relative flex-1 min-w-0">
                <Search className="absolute left-3 top-2.5 h-4 w-4 text-[#7F8782]" />
                <input
                  type="text"
                  inputMode="numeric"
                  value={manualCode}
                  onChange={(e) => setManualCode(e.target.value)}
                  placeholder="Ou tape un code UPC / EAN (ex. 065137961228)…"
                  aria-label="Code-barres UPC ou EAN"
                  className="w-full rounded-xl border border-[#D5CEC0] bg-white py-2 pl-9 pr-3 font-mono text-xs sm:text-sm focus:border-[#114B3C] focus:outline-none"
                />
              </div>
              <button
                type="submit"
                disabled={loading || cleanBarcodeDigits(manualCode).length < 6}
                className="rounded-xl bg-[#181C1A] px-4 py-2 text-xs font-bold text-white hover:bg-[#114B3C] disabled:opacity-50 cursor-pointer shrink-0"
              >
                Vérifier
              </button>
            </form>
            {manualValidation && (
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 px-1 text-[11px]">
                <span className="font-mono text-[#535C57] whitespace-nowrap">
                  {manualValidation.formattedDisplay}
                </span>
                <span className="text-[#7F8782] whitespace-nowrap">
                  · {manualValidation.symbology}
                </span>
                {manualValidation.checkDigitValid ? (
                  <span className="font-semibold text-[#114B3C] whitespace-nowrap">✓ Clé valide</span>
                ) : (
                  <span className="font-semibold text-[#B87A14]">
                    Vérifie les chiffres (clé inhabituelle)
                  </span>
                )}
              </div>
            )}
          </div>

          {/* Sample test barcodes */}
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] font-semibold text-[#7F8782]">Tester :</span>
            {SAMPLE_BARCODES.map((s) => (
              <button
                key={s.code}
                type="button"
                onClick={() => void lookupBarcode(s.code, { hint: s.hint })}
                className="rounded-full bg-[#EFEAE0] px-2.5 py-1 text-[11px] font-semibold text-[#535C57] hover:bg-[#E5DFD3] cursor-pointer"
              >
                {s.label}
              </button>
            ))}
          </div>

          {/* Recent scans history (helpful when comparing 2 boxes in the aisle) */}
          {recentScans.length > 0 && !loading && (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#7F8782]">
                <History className="h-3 w-3" />
                Récents :
              </span>
              {recentScans.slice(0, 4).map((entry) => (
                <button
                  key={entry.code}
                  type="button"
                  onClick={() => void lookupBarcode(entry.code)}
                  className="inline-flex items-center gap-1 rounded-full border border-[#E5DFD3] bg-white px-2.5 py-0.5 text-[11px] font-semibold text-[#181C1A] hover:border-[#114B3C] cursor-pointer max-w-[180px]"
                >
                  <span
                    className={`h-1.5 w-1.5 rounded-full shrink-0 ${
                      entry.onSale ? "bg-[#114B3C]" : "bg-[#B8B2A6]"
                    }`}
                  />
                  <span className="truncate">
                    {entry.brand ? `${entry.brand} · ${entry.label}` : entry.label}
                  </span>
                </button>
              ))}
            </div>
          )}

          {/* Lookup Loading */}
          {loading && (
            <div className="qc-card p-6 flex flex-col items-center justify-center gap-2 text-center bg-white">
              <Loader2 className="h-5 w-5 animate-spin text-[#114B3C]" />
              <div className="text-xs font-bold text-[#181C1A]">
                Identification du produit et vérification des circulaires QC…
              </div>
              <div className="font-mono text-[11px] text-[#7F8782]">
                {normalizeBarcodeForLookup(manualCode).formattedDisplay} · {postalCode}
              </div>
            </div>
          )}

          {/* Lookup Result */}
          {result && !loading && (
            <div className="space-y-3">
              {/* 1. Prominent In-Store Promo Verdict Banner */}
              {verdict && (
                <div
                  data-testid="barcode-promo-verdict"
                  className={`rounded-2xl border p-3.5 flex items-start gap-2.5 ${
                    verdict.status === "on_sale_now"
                      ? "border-[#B6DDD0] bg-[#E6F2EE] text-[#114B3C]"
                      : verdict.status === "upcoming_sale"
                        ? "border-[#D8B4FE] bg-[#FAF5FF] text-[#581C87]"
                        : verdict.status === "variant_only"
                          ? "border-[#ECD5A6] bg-[#FDF4E3] text-[#8F5D0B]"
                          : verdict.status === "equivalent_only"
                            ? "border-[#E5DFD3] bg-[#FAF8F4] text-[#181C1A]"
                            : "border-[#D5CEC0] bg-white text-[#181C1A]"
                  }`}
                >
                  {verdict.status === "on_sale_now" ? (
                    <CheckCircle2 className="h-5 w-5 shrink-0 mt-0.5 text-[#114B3C]" />
                  ) : verdict.status === "upcoming_sale" ? (
                    <Clock className="h-5 w-5 shrink-0 mt-0.5 text-[#7E22CE]" />
                  ) : verdict.status === "variant_only" ? (
                    <AlertTriangle className="h-5 w-5 shrink-0 mt-0.5 text-[#B87A14]" />
                  ) : (
                    <Package className="h-5 w-5 shrink-0 mt-0.5 text-[#535C57]" />
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="font-extrabold text-sm leading-snug">{verdict.headline}</div>
                    <p className="text-xs opacity-90 mt-0.5 leading-relaxed">{verdict.subtext}</p>
                  </div>
                </div>
              )}

              {/* 2. Active Shopping List Cross-Check Banner */}
              {listCrossCheck.status !== "none" && listCrossCheck.matchedItem && (
                <div
                  className={`rounded-xl border px-3 py-2.5 flex items-center justify-between gap-2 text-xs ${
                    listCrossCheck.status === "different_variant_in_list"
                      ? "border-[#ECD5A6] bg-[#FDF4E3] text-[#8F5D0B]"
                      : listCrossCheck.status === "exact_in_list"
                        ? "border-[#B8DFCE] bg-[#E6F2EE] text-[#114B3C]"
                        : "border-[#D5CEC0] bg-[#FAF8F4] text-[#535C57]"
                  }`}
                >
                  <span className="font-bold leading-snug">{listCrossCheck.message}</span>
                  {onToggleListItemChecked && listCrossCheck.status === "exact_in_list" && (
                    <button
                      type="button"
                      onClick={() => onToggleListItemChecked(listCrossCheck.matchedItem!.id)}
                      className="inline-flex items-center gap-1 rounded-lg bg-[#114B3C] px-2.5 py-1 text-[11px] font-bold text-white hover:bg-[#0C392D] shrink-0 cursor-pointer"
                    >
                      <Check className="h-3 w-3" />
                      {listCrossCheck.matchedItem.checked ? "Décocher" : "Cocher"}
                    </button>
                  )}
                </div>
              )}

              {/* 3. Identified Product Card (ALWAYS shown even without any flyer promo / price!) */}
              <div className="qc-card p-4 bg-white space-y-3">
                {result.product ? (
                  <div className="space-y-3">
                    <div className="flex items-start gap-3">
                      {result.product.imageUrl && failedImageUrl !== result.product.imageUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          loading="lazy"
                          decoding="async"
                          src={result.product.imageUrl}
                          alt={result.product.name}
                          onError={() => setFailedImageUrl(result.product?.imageUrl ?? null)}
                          className="qc-keep-light h-16 w-16 rounded-xl object-contain p-1 border border-[#EFEAE0] shrink-0"
                        />
                      ) : (
                        <div className="h-16 w-16 rounded-xl bg-[#FAF8F4] border border-[#EFEAE0] flex items-center justify-center shrink-0">
                          <Package className="h-7 w-7 text-[#9CA39F]" />
                        </div>
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="font-extrabold text-sm sm:text-base text-[#181C1A] leading-tight">
                            {result.product.name}
                          </span>
                          {result.product.isHalalLabeled && (
                            <span className="rounded bg-[#E6F2EE] px-1.5 py-0.5 text-[10px] font-extrabold text-[#114B3C]">
                              Certifié Halal
                            </span>
                          )}
                          {result.product.nutriscoreGrade &&
                            NUTRISCORE_STYLES[result.product.nutriscoreGrade] && (
                              <span
                                className={`rounded px-1.5 py-0.5 text-[10px] font-extrabold ${
                                  NUTRISCORE_STYLES[result.product.nutriscoreGrade]
                                }`}
                                title={`Nutri-Score ${result.product.nutriscoreGrade}`}
                              >
                                Nutri-Score {result.product.nutriscoreGrade}
                              </span>
                            )}
                        </div>

                        {result.product.englishName && (
                          <div className="text-[11px] text-[#7F8782] mt-0.5">
                            {result.product.englishName}
                          </div>
                        )}

                        <div className="text-xs text-[#535C57] mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                          {result.product.brand && (
                            <span className="font-bold text-[#181C1A]">{result.product.brand}</span>
                          )}
                          {result.product.quantity && (
                            <span className="rounded bg-[#FAF8F4] border border-[#EFEAE0] px-1.5 py-0.5 font-semibold text-[11px]">
                              {result.product.quantity}
                            </span>
                          )}
                          <button
                            type="button"
                            onClick={() => handleCopyBarcode(result.code)}
                            aria-label="Copier le numéro du code-barres"
                            className="inline-flex items-center gap-1 font-mono text-[11px] text-[#7F8782] hover:text-[#114B3C] cursor-pointer"
                          >
                            {result.formattedCode}
                            {copiedCode ? (
                              <Check className="h-3 w-3 text-[#114B3C]" />
                            ) : (
                              <Copy className="h-3 w-3" />
                            )}
                          </button>
                        </div>

                        {result.product.categories && result.product.categories.length > 0 && (
                          <div className="flex flex-wrap gap-1 mt-1.5">
                            {result.product.categories.slice(0, 3).map((cat) => (
                              <span
                                key={cat}
                                className="rounded-full bg-[#FAF8F4] border border-[#EFEAE0] px-2 py-0.5 text-[10px] text-[#535C57]"
                              >
                                {cat}
                              </span>
                            ))}
                          </div>
                        )}

                        {result.product.source && (
                          <div className="text-[10px] text-[#7F8782] mt-1">
                            Source : {result.product.source} · {result.symbology}
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Direct actions on the scanned product itself (works even WITHOUT any promo/price!) */}
                    <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-[#EFEAE0]">
                      <button
                        type="button"
                        onClick={handleAddScannedProductWithoutPrice}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-[#D5CEC0] bg-[#FAF8F4] px-3 py-1.5 text-xs font-bold text-[#181C1A] hover:bg-[#EFEAE0] cursor-pointer"
                      >
                        {addedUnpricedFeedback ? (
                          <>
                            <Check className="h-3.5 w-3.5 text-[#114B3C]" />
                            Ajouté à ma liste !
                          </>
                        ) : (
                          <>
                            <Plus className="h-3.5 w-3.5 text-[#114B3C]" />
                            Ma liste (sans prix)
                          </>
                        )}
                      </button>

                      {onToggleWatch && syntheticProductItem && (
                        <button
                          type="button"
                          onClick={() => onToggleWatch(syntheticProductItem, null)}
                          className={`inline-flex items-center gap-1 rounded-xl border px-3 py-1.5 text-xs font-bold cursor-pointer ${
                            watchedProduct
                              ? "border-[#B87A14] bg-[#FDF4E3] text-[#B87A14]"
                              : "border-[#E5DFD3] bg-white text-[#535C57] hover:border-[#B87A14] hover:text-[#B87A14]"
                          }`}
                        >
                          <Star className={`h-3.5 w-3.5 ${watchedProduct ? "fill-current" : ""}`} />
                          {watchedProduct ? "Suivi" : "Suivre"}
                        </button>
                      )}

                      {onOpenInCompare && (
                        <button
                          type="button"
                          onClick={() => {
                            const q = [result.product?.brand, result.product?.name]
                              .filter(Boolean)
                              .join(" ")
                              .trim();
                            onClose();
                            onOpenInCompare(q || result.code);
                          }}
                          className="inline-flex items-center gap-1 rounded-xl border border-[#E5DFD3] bg-white px-3 py-1.5 text-xs font-bold text-[#114B3C] hover:bg-[#E6F2EE] cursor-pointer"
                        >
                          <Search className="h-3.5 w-3.5" />
                          Comparer
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => void startCamera(activeDeviceId)}
                        className="inline-flex items-center gap-1 rounded-xl bg-[#114B3C] px-3 py-1.5 text-xs font-bold text-white hover:bg-[#0C392D] cursor-pointer ml-auto"
                      >
                        <RefreshCw className="h-3.5 w-3.5" />
                        Scanner un autre
                      </button>
                    </div>
                  </div>
                ) : (
                  /* Unknown barcode recovery — confirms scan worked + lets user associate a name! */
                  <div className="space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="inline-flex items-center gap-1.5 text-xs font-extrabold text-[#114B3C]">
                          <CheckCircle2 className="h-4 w-4" />
                          Code-barres lu : <span className="font-mono">{result.formattedCode}</span>
                        </div>
                        <p className="text-xs text-[#535C57] mt-1">
                          {result.error ||
                            "Ce code-barres n'est pas encore dans les bases ouvertes (fréquent pour les marques maison QC)."}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleCopyBarcode(result.code)}
                        aria-label="Copier le code-barres"
                        className="rounded-lg border border-[#E5DFD3] p-1.5 text-[#535C57] hover:text-[#114B3C] cursor-pointer shrink-0"
                      >
                        {copiedCode ? (
                          <Check className="h-3.5 w-3.5 text-[#114B3C]" />
                        ) : (
                          <Copy className="h-3.5 w-3.5" />
                        )}
                      </button>
                    </div>

                    <form onSubmit={handleSaveCustomName} className="space-y-2">
                      <label className="block text-[11px] font-bold text-[#181C1A]">
                        Associer le nom du produit (mémorisé pour tes prochains scans) :
                      </label>
                      <div className="flex gap-2">
                        <input
                          type="text"
                          value={customProductName}
                          onChange={(e) => setCustomProductName(e.target.value)}
                          placeholder="Ex. Beurre Sans Nom 454 g, Pâtes Selection…"
                          className="flex-1 min-w-0 rounded-xl border border-[#D5CEC0] bg-[#FAF8F4] px-3 py-2 text-xs focus:border-[#114B3C] focus:bg-white focus:outline-none"
                        />
                        <button
                          type="submit"
                          disabled={!customProductName.trim()}
                          className="inline-flex items-center gap-1 rounded-xl bg-[#114B3C] px-3.5 py-2 text-xs font-bold text-white hover:bg-[#0C392D] disabled:opacity-50 cursor-pointer shrink-0"
                        >
                          <Sparkles className="h-3.5 w-3.5" />
                          Vérifier
                        </button>
                      </div>
                    </form>

                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => void startCamera(activeDeviceId)}
                        className="inline-flex items-center gap-1 rounded-xl border border-[#D5CEC0] bg-[#FAF8F4] px-3 py-1.5 text-xs font-bold text-[#181C1A] hover:bg-[#EFEAE0] cursor-pointer"
                      >
                        <RefreshCw className="h-3.5 w-3.5" />
                        Scanner un autre produit
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* 4. Exact matching promos */}
              {exactOffers.length > 0 && (
                <div className="qc-card p-3.5 bg-white space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="text-xs font-extrabold text-[#114B3C] flex items-center gap-1.5">
                      <CheckCircle2 className="h-4 w-4" />
                      Promos correspondant à ce produit (
                      {exactOffers.length > 6
                        ? `6 affichées sur ${exactOffers.length}`
                        : exactOffers.length}
                      )
                    </div>
                  </div>
                  <div className="space-y-2">
                    {exactOffers.slice(0, 6).map((a) => renderOfferCard(a, "exact"))}
                  </div>
                </div>
              )}

              {/* 5. Same-brand variant / format warnings (prevents grabbing the wrong box!) */}
              {variantOffers.length > 0 && (
                <div className="qc-card p-3.5 bg-white space-y-2.5 border-[#ECD5A6]">
                  <div className="text-xs font-extrabold text-[#8F5D0B] flex items-center gap-1.5">
                    <AlertTriangle className="h-4 w-4 shrink-0" />
                    Autres variétés ou formats de la même marque — à ne pas confondre (
                    {variantOffers.length > 5
                      ? `5 affichées sur ${variantOffers.length}`
                      : variantOffers.length}
                    )
                  </div>
                  <div className="space-y-2">
                    {variantOffers.slice(0, 5).map((a) => renderOfferCard(a, "variant"))}
                  </div>
                </div>
              )}

              {/* 6. Cross-brand equivalent promos (collapsible when exact promos already found) */}
              {equivalentOffers.length > 0 && (
                <div className="qc-card p-3.5 bg-white space-y-2.5">
                  <button
                    type="button"
                    onClick={() => setShowEquivalents((v) => !v)}
                    className="w-full flex items-center justify-between gap-2 text-left text-xs font-extrabold text-[#535C57] hover:text-[#114B3C] cursor-pointer"
                  >
                    <span>
                      Produits équivalents en promo — autres marques (
                      {equivalentOffers.length > 5
                        ? `5 affichées sur ${equivalentOffers.length}`
                        : equivalentOffers.length}
                      )
                    </span>
                    {showEquivalents ? (
                      <ChevronUp className="h-4 w-4 shrink-0" />
                    ) : (
                      <ChevronDown className="h-4 w-4 shrink-0" />
                    )}
                  </button>
                  {showEquivalents && (
                    <div className="space-y-2 pt-1">
                      {equivalentOffers.slice(0, 5).map((a) => renderOfferCard(a, "equivalent"))}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>,
    portalTarget
  );
}
