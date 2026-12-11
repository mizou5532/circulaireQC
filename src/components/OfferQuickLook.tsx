"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { defaultFavoriteTarget } from "@/lib/item-actions";
import { createPortal } from "react-dom";
import {
  BarChart3,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  ExternalLink,
  Info,
  Loader2,
  MapPin,
  Package,
  Plus,
  Star,
  TriangleAlert,
  X,
  ZoomIn,
} from "lucide-react";
import { getClientCache, setClientCache } from "@/lib/client-cache";
import { formatInstantRebateLabel } from "@/lib/offer-pricing";
import { formatCAD } from "@/lib/pricing";
import { hasOfferScoreEvidence, offerScore10 } from "@/lib/offer-score";
import { resolveOfferTiming } from "@/lib/offer-timing";
import {
  compareOfferToReference,
  describeOfferFormat,
  explainOfferMatch,
  formatValidityRange,
  isNavigableOffer,
  offerPeekToFlyerItem,
  resolveFlyerPageIndex,
  stepCarouselIndex,
  type OfferPeek,
  type QuickLookSnapshot,
} from "@/lib/offer-navigation";
import { getFoodEmoji, resolveHighResBannerLogo, resolveStoreProductUrl } from "@/lib/search-taxonomy";
import type {
  FlyerDetailResponse,
  FlyerItem,
  FlyerTrapWarning,
  WeightDisplayUnit,
} from "@/lib/types";

/** Vrai tant qu'un Aperçu d'offre est ouvert (les raccourcis du lecteur et de la fiche s'effacent). */
export function isOfferQuickLookOpen(): boolean {
  return typeof document !== "undefined" && document.body.dataset.qcOverlay === "quicklook";
}

interface ItemDetailLite {
  description: string | null;
  disclaimerText: string | null;
  brand: string | null;
  cutoutImageUrl: string | null;
  unitInfo: OfferPeek["unitInfo"];
  trapWarnings?: FlyerTrapWarning[];
  storeUrl: string | null;
  storeUrlLabel: string | null;
  inStoreOnly: boolean;
  dollarsOff: number | null;
}

interface OfferQuickLookProps {
  state: QuickLookSnapshot | null;
  postalCode: string;
  weightUnit?: WeightDisplayUnit;
  isInList: (flyerItemId: number) => boolean;
  isWatched: (name: string) => boolean;
  /** Circulaire actuellement affiché (le bouton devient « Montrer sur cette page »). */
  currentFlyerId?: number | null;
  onClose: () => void;
  onChangeIndex: (index: number) => void;
  onOpenInFlyer: (offer: OfferPeek) => void;
  onAddToList: (item: FlyerItem) => void;
  onRemoveFromListByFlyerItemId: (flyerItemId: number) => void;
  onToggleWatch: (item: FlyerItem, targetPrice: number | null) => void;
  onOpenFullAnalysis: (item: FlyerItem) => void;
}

function toneClasses(tone: "emerald" | "amber" | "purple" | "red" | "slate"): string {
  switch (tone) {
    case "emerald":
      return "bg-[#E6F2EE] text-[#114B3C] border-[#B6DDD0]";
    case "amber":
      return "bg-[#FDF4E3] text-[#8F5D0B] border-[#ECD5A6]";
    case "purple":
      return "bg-[#F3E8FF] text-[#6B21A8] border-[#D8B4FE]";
    case "red":
      return "bg-[#FEE2E2] text-[#991B1B] border-[#FCA5A5]";
    default:
      return "bg-[#F4F1EA] text-[#535C57] border-[#E5DFD3]";
  }
}

export function OfferQuickLook({
  state,
  postalCode,
  weightUnit = "100g",
  isInList,
  isWatched,
  currentFlyerId = null,
  onClose,
  onChangeIndex,
  onOpenInFlyer,
  onAddToList,
  onRemoveFromListByFlyerItemId,
  onToggleWatch,
  onOpenFullAnalysis,
}: OfferQuickLookProps) {
  const [tick, setTick] = useState(0);
  void tick;
  const [zoomKey, setZoomKey] = useState<string | null>(null);
  const [zoomOrigin, setZoomOrigin] = useState("50% 50%");
  const [failedImg, setFailedImg] = useState<string | null>(null);
  const touchStartRef = useRef<{ x: number; y: number } | null>(null);
  const thumbsRef = useRef<HTMLDivElement | null>(null);

  const offers = useMemo(() => state?.offers ?? [], [state]);
  const total = offers.length;
  const index = total ? Math.max(0, Math.min(total - 1, state?.index ?? 0)) : 0;
  const base = offers[index] ?? null;
  const reference = state?.reference ?? null;
  const zoomed = Boolean(base && zoomKey === base.key);
  const setZoomed = (next: boolean | ((z: boolean) => boolean)) => {
    const value = typeof next === "function" ? next(zoomed) : next;
    setZoomKey(value && base ? base.key : null);
  };

  // --- Enrichissement léger (/api/item) : description, mentions, lien magasin
  const itemKey = base ? `quicklook_item:${base.id}:${postalCode}` : "";
  const itemDetail = itemKey ? getClientCache<ItemDetailLite | null>(itemKey) : undefined;
  useEffect(() => {
    if (!base || !itemKey) return;
    if (getClientCache<ItemDetailLite | null>(itemKey) !== undefined) return;
    let cancelled = false;
    fetch(`/api/item/${base.id}?postalCode=${encodeURIComponent(postalCode)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { item?: ItemDetailLite } | null) => {
        if (cancelled) return;
        setClientCache(itemKey, data?.item ?? null, 30 * 60 * 1000);
        setTick((t) => t + 1);
      })
      .catch(() => {
        if (cancelled) return;
        setClientCache(itemKey, null, 5 * 60 * 1000);
        setTick((t) => t + 1);
      });
    return () => {
      cancelled = true;
    };
  }, [base, itemKey, postalCode]);

  // --- Préchargement du circulaire (page exacte + saut instantané), différé pour le carrousel
  const flyerKey = base ? `flyer_detail:${base.flyerId}:${postalCode}` : "";
  const flyerDetail = flyerKey ? getClientCache<FlyerDetailResponse>(flyerKey) : undefined;
  useEffect(() => {
    if (!base || !flyerKey || !isNavigableOffer(base)) return;
    if (getClientCache<FlyerDetailResponse>(flyerKey)) return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      fetch(`/api/flyers/${base.flyerId}?postalCode=${encodeURIComponent(postalCode)}`)
        .then((r) => (r.ok ? r.json() : null))
        .then((data: FlyerDetailResponse | null) => {
          if (cancelled || !data) return;
          setClientCache(flyerKey, data);
          setTick((t) => t + 1);
        })
        .catch(() => undefined);
    }, 380);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [base, flyerKey, postalCode]);

  const offer: OfferPeek | null = useMemo(() => {
    if (!base) return null;
    const flyerItem = flyerDetail?.items.find((it) => it.id === base.id) ?? null;
    const d = itemDetail ?? null;
    return {
      ...base,
      description: base.description ?? flyerItem?.description ?? d?.description ?? null,
      brand: base.brand ?? flyerItem?.brand ?? d?.brand ?? null,
      cutoutImageUrl: base.cutoutImageUrl ?? flyerItem?.cutoutImageUrl ?? d?.cutoutImageUrl ?? null,
      unitInfo: base.unitInfo ?? flyerItem?.unitInfo ?? d?.unitInfo ?? null,
      postPriceText: base.postPriceText ?? flyerItem?.postPriceText ?? null,
      trapWarnings: base.trapWarnings.length
        ? base.trapWarnings
        : (flyerItem?.trapWarnings ?? d?.trapWarnings ?? []),
      storeUrl: base.storeUrl ?? d?.storeUrl ?? null,
      pageNumber: base.pageNumber ?? flyerItem?.pageNumber ?? null,
      source: base.source ?? flyerItem ?? null,
    };
  }, [base, flyerDetail, itemDetail]);

  const pageInfo = useMemo(() => {
    if (!offer || !flyerDetail?.pages.length) return null;
    const src = offer.source;
    if (!src) return null;
    const idx = resolveFlyerPageIndex(flyerDetail.pages, src);
    return { idx, total: flyerDetail.pages.length };
  }, [offer, flyerDetail]);

  // --- Marqueur d'overlay global + clavier (← → Échap) prioritaire sur le lecteur et la fiche
  const open = Boolean(state && total > 0);
  useEffect(() => {
    if (!open) return;
    document.body.dataset.qcOverlay = "quicklook";
    return () => {
      if (document.body.dataset.qcOverlay === "quicklook") delete document.body.dataset.qcOverlay;
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      } else if (e.key === "ArrowRight" && total > 1) {
        e.preventDefault();
        e.stopPropagation();
        onChangeIndex(stepCarouselIndex(index, 1, total));
      } else if (e.key === "ArrowLeft" && total > 1) {
        e.preventDefault();
        e.stopPropagation();
        onChangeIndex(stepCarouselIndex(index, -1, total));
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [open, index, total, onClose, onChangeIndex]);

  // Garder la vignette active visible dans la bande
  useEffect(() => {
    const el = thumbsRef.current?.querySelector<HTMLElement>(`[data-thumb-index="${index}"]`);
    el?.scrollIntoView({ block: "nearest", inline: "center", behavior: "smooth" });
  }, [index]);

  if (!open || !offer || typeof document === "undefined") return null;

  const fmt = describeOfferFormat(offer, weightUnit);
  const timing = resolveOfferTiming(offer);
  // Audit déc. 2026 (§6.1) : la note de la carte de l'offre (calculée sur l'offre complète).
  const scorable = {
    ...offerPeekToFlyerItem(offer),
    quickScore10: offer.source ? null : (offer.score10 ?? null),
  };
  const score10 = offerScore10(scorable);
  // Audit 11 déc. 2026 (M4) : pas de 5,4/10 par défaut quand rien ne permet de noter l'offre.
  const scoreKnown = hasOfferScoreEvidence(scorable);
  const comparison = compareOfferToReference(offer, reference, weightUnit);
  const match = explainOfferMatch(reference, offer);
  const inList = isInList(offer.id);
  const watched = isWatched(offer.name);
  const logo = resolveHighResBannerLogo(offer.merchant, offer.merchantLogo);
  const validity = formatValidityRange(timing.effectiveValidFrom ?? offer.validFrom, timing.effectiveValidTo ?? offer.validTo);
  const savings =
    offer.originalPrice !== null && offer.price !== null && offer.originalPrice > offer.price
      ? Math.round((offer.originalPrice - offer.price) * 100) / 100
      : null;
  const imgOk = Boolean(offer.cutoutImageUrl) && failedImg !== offer.cutoutImageUrl;
  const storeLink = offer.storeUrl
    ? { url: offer.storeUrl, label: itemDetail?.storeUrlLabel || `Voir sur le site ${offer.merchant}` }
    : resolveStoreProductUrl(offer.merchant, offer.name);
  const navigable = isNavigableOffer(offer);
  const sameFlyer = currentFlyerId !== null && currentFlyerId === offer.flyerId;
  const openLabel = sameFlyer
    ? pageInfo
      ? `Montrer à la page ${pageInfo.idx + 1}`
      : "Montrer dans ce circulaire"
    : pageInfo
      ? `Voir dans le circulaire · p. ${pageInfo.idx + 1}`
      : "Voir dans le circulaire";

  const go = (delta: number) => {
    setZoomed(false);
    onChangeIndex(stepCarouselIndex(index, delta, total));
  };

  const portalTarget = document.fullscreenElement ?? document.body;

  return createPortal(
    <div
      className="fixed inset-0 z-[80] flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-[2px] p-0 sm:p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={`Aperçu de l'offre : ${offer.name} chez ${offer.merchant}`}
      data-testid="offer-quicklook"
    >
      <div
        className="relative flex max-h-[94vh] w-full max-w-4xl flex-col overflow-hidden rounded-t-2xl sm:rounded-2xl bg-[#F7F5F0] shadow-2xl border border-[#E5DFD3]"
        onClick={(e) => e.stopPropagation()}
        onTouchStart={(e) => {
          const t = e.touches[0];
          touchStartRef.current = t ? { x: t.clientX, y: t.clientY } : null;
        }}
        onTouchEnd={(e) => {
          const start = touchStartRef.current;
          touchStartRef.current = null;
          const t = e.changedTouches[0];
          if (!start || !t || total < 2 || zoomed) return;
          const dx = t.clientX - start.x;
          const dy = t.clientY - start.y;
          if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.4) go(dx < 0 ? 1 : -1);
        }}
      >
        {/* Barre du haut : bannière, position dans le carrousel, fermer */}
        <div className="flex items-center justify-between gap-2 border-b border-[#E5DFD3] bg-white px-3.5 sm:px-5 py-2.5">
          <div className="mx-auto sm:hidden absolute left-1/2 top-1.5 -translate-x-1/2 h-1 w-10 rounded-full bg-[#D5CEC0]" />
          <div className="flex items-center gap-2 min-w-0">
            <div className="qc-keep-light flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[#EFEAE0] bg-white p-1">
              {logo ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img loading="lazy" decoding="async" src={logo} alt="" className="max-h-full max-w-full object-contain" />
              ) : (
                <span className="text-sm">🏪</span>
              )}
            </div>
            <div className="min-w-0">
              <div className="text-sm font-extrabold text-[#181C1A] truncate">{offer.merchant}</div>
              <div className="text-[11px] text-[#7F8782] truncate">
                {state?.title ? state.title : "Aperçu de l'offre"}
              </div>
            </div>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            {total > 1 && (
              <>
                <button
                  type="button"
                  onClick={() => go(-1)}
                  className="rounded-lg border border-[#E5DFD3] bg-[#FAF8F4] p-1.5 text-[#535C57] hover:border-[#114B3C] hover:text-[#114B3C] cursor-pointer"
                  aria-label="Offre précédente"
                >
                  <ChevronLeft className="h-4 w-4" />
                </button>
                <span className="font-mono text-xs font-bold text-[#535C57] tabular-nums px-1" aria-live="polite">
                  {index + 1}/{total}
                </span>
                <button
                  type="button"
                  onClick={() => go(1)}
                  className="rounded-lg border border-[#E5DFD3] bg-[#FAF8F4] p-1.5 text-[#535C57] hover:border-[#114B3C] hover:text-[#114B3C] cursor-pointer"
                  aria-label="Offre suivante"
                >
                  <ChevronRight className="h-4 w-4" />
                </button>
              </>
            )}
            <button
              type="button"
              onClick={onClose}
              className="ml-1 rounded-lg p-1.5 text-[#535C57] hover:bg-[#EFEAE0] hover:text-[#181C1A] cursor-pointer"
              aria-label="Fermer l'aperçu"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        <div className="overflow-y-auto">
          <div className="grid md:grid-cols-[1.08fr_1fr]">
            {/* Colonne photo — la photo d'abord, en grand */}
            <div className="bg-white md:border-r border-b md:border-b-0 border-[#EFEAE0]">
              <div
                className={`qc-keep-light relative flex h-64 sm:h-80 md:h-[22rem] items-center justify-center overflow-hidden bg-white ${
                  imgOk ? (zoomed ? "cursor-zoom-out" : "cursor-zoom-in") : ""
                }`}
                onClick={(e) => {
                  if (!imgOk) return;
                  const rect = e.currentTarget.getBoundingClientRect();
                  const ox = ((e.clientX - rect.left) / rect.width) * 100;
                  const oy = ((e.clientY - rect.top) / rect.height) * 100;
                  setZoomOrigin(`${ox.toFixed(1)}% ${oy.toFixed(1)}%`);
                  setZoomed((z) => !z);
                }}
                onMouseMove={(e) => {
                  if (!zoomed) return;
                  const rect = e.currentTarget.getBoundingClientRect();
                  const ox = ((e.clientX - rect.left) / rect.width) * 100;
                  const oy = ((e.clientY - rect.top) / rect.height) * 100;
                  setZoomOrigin(`${ox.toFixed(1)}% ${oy.toFixed(1)}%`);
                }}
              >
                {imgOk ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    loading="lazy"
                    decoding="async"
                    key={offer.cutoutImageUrl ?? offer.key}
                    src={offer.cutoutImageUrl ?? ""}
                    alt={offer.name}
                    onError={() => setFailedImg(offer.cutoutImageUrl)}
                    className="max-h-full max-w-full object-contain p-5 transition-transform duration-200 ease-out select-none"
                    style={{ transform: zoomed ? "scale(2.2)" : "scale(1)", transformOrigin: zoomOrigin }}
                    draggable={false}
                  />
                ) : (
                  <div className="flex flex-col items-center gap-2 text-[#7F8782]">
                    <span className="text-6xl">{getFoodEmoji(offer.name, offer.aisle)}</span>
                    <span className="text-xs">Photo non fournie par le circulaire</span>
                  </div>
                )}

                {offer.discountPercent !== null && offer.discountPercent >= 5 && (
                  <span className="absolute left-3 top-3 rounded-lg bg-[#D94E28] px-2 py-1 font-mono text-xs font-black text-white shadow">
                    -{offer.discountPercent} %
                  </span>
                )}
                <span
                  className={`absolute right-3 top-3 rounded-lg px-2 py-1 font-mono text-xs font-black shadow ${
                    score10 >= 8 ? "bg-[#114B3C] text-white" : "bg-white text-[#114B3C] border border-[#D4E6DF]"
                  }`}
                  title="Note d'aubaine /10"
                >
                  {score10 >= 8 ? "🔥 " : ""}
                  {scoreKnown ? `${score10.toFixed(1).replace(".", ",")}/10` : "Note —"}
                </span>
                {imgOk && !zoomed && (
                  <span className="pointer-events-none absolute bottom-3 right-3 inline-flex items-center gap-1 rounded-full bg-black/55 px-2 py-0.5 text-[10px] font-bold text-white">
                    <ZoomIn className="h-3 w-3" /> Agrandir
                  </span>
                )}
                {total > 1 && (
                  <>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        go(-1);
                      }}
                      className="absolute left-2 top-1/2 -translate-y-1/2 flex h-9 w-9 items-center justify-center rounded-full bg-black/45 text-white hover:bg-black/70 cursor-pointer"
                      aria-label="Offre précédente"
                    >
                      <ChevronLeft className="h-5 w-5" />
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        go(1);
                      }}
                      className="absolute right-2 top-1/2 -translate-y-1/2 flex h-9 w-9 items-center justify-center rounded-full bg-black/45 text-white hover:bg-black/70 cursor-pointer"
                      aria-label="Offre suivante"
                    >
                      <ChevronRight className="h-5 w-5" />
                    </button>
                  </>
                )}
              </div>

              {/* Bande de comparaison : toutes les offres, photo + prix, 1 clic pour passer de l'une à l'autre */}
              {total > 1 && (
                <div
                  ref={thumbsRef}
                  className="flex gap-2 overflow-x-auto border-t border-[#EFEAE0] bg-[#FAF8F4] p-2.5"
                  role="tablist"
                  aria-label="Autres offres comparées"
                >
                  {offers.map((o, i) => {
                    const active = i === index;
                    return (
                      <button
                        key={o.key}
                        type="button"
                        role="tab"
                        aria-selected={active}
                        data-thumb-index={i}
                        onClick={() => {
                          setZoomed(false);
                          onChangeIndex(i);
                        }}
                        className={`qc-keep-light flex w-[86px] shrink-0 flex-col items-center gap-1 rounded-xl border bg-white p-1.5 text-center transition cursor-pointer ${
                          active
                            ? "border-[#114B3C] ring-2 ring-[#114B3C]/30"
                            : "border-[#E5DFD3] hover:border-[#114B3C]/60"
                        }`}
                        title={`${o.merchant} — ${o.priceDisplay}`}
                      >
                        <div className="flex h-12 w-full items-center justify-center">
                          {o.cutoutImageUrl ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img src={o.cutoutImageUrl} alt="" loading="lazy" className="max-h-full max-w-full object-contain" />
                          ) : (
                            <span className="text-xl">{getFoodEmoji(o.name, o.aisle)}</span>
                          )}
                        </div>
                        <span className="w-full truncate text-[10px] font-bold text-[#535C57]">{o.merchant}</span>
                        <span className="font-mono text-[11px] font-black text-[#D94E28] tabular-nums">{o.priceDisplay}</span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Colonne détails */}
            <div className="p-4 sm:p-5 space-y-3.5 text-sm">
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-bold ${toneClasses(timing.tone)}`}>
                    <Clock className="h-3 w-3" />
                    {timing.shortBadge}
                  </span>
                  {fmt.brand && (
                    <span className="rounded-full border border-[#E5DFD3] bg-white px-2 py-0.5 text-[11px] font-extrabold text-[#181C1A]">
                      🏷️ {fmt.brand}
                    </span>
                  )}
                  {offer.dietaryTags.includes("halal") && (
                    <span className="rounded-full bg-[#114B3C] px-2 py-0.5 text-[11px] font-extrabold text-white">🌙 Halal</span>
                  )}
                  {fmt.variants.map((v) => (
                    <span key={v} className="rounded-full border border-[#ECD5A6] bg-[#FDF4E3] px-2 py-0.5 text-[11px] font-bold text-[#8F5D0B]">
                      {v}
                    </span>
                  ))}
                </div>
                <h2 className="text-lg font-extrabold leading-snug text-[#181C1A]">{fmt.cleanName}</h2>
                {fmt.cleanName.trim().toLowerCase() !== offer.name.trim().toLowerCase() && (
                  <p className="text-[11px] text-[#7F8782] leading-snug">Libellé du circulaire : {offer.name}</p>
                )}
              </div>

              {/* Prix */}
              <div className="flex flex-wrap items-end gap-x-3 gap-y-1">
                <span className="font-mono text-3xl font-black leading-none text-[#D94E28] tabular-nums">
                  {offer.priceDisplay}
                </span>
                {offer.originalPrice !== null && offer.price !== null && offer.originalPrice > offer.price && (
                  <span className="font-mono text-sm text-[#7F8782] line-through tabular-nums">
                    rég. {formatCAD(offer.originalPrice)}
                  </span>
                )}
                {savings !== null && (
                  <span className="rounded-lg bg-[#E6F2EE] px-2 py-0.5 text-xs font-extrabold text-[#114B3C]">
                    Économie {formatCAD(savings)}
                  </span>
                )}
              </div>
              {offer.isRebateOnly && (
                <p className="rounded-xl border border-[#ECD5A6] bg-[#FFF8EB] px-3 py-2 text-xs text-[#5E3B04]">
                  🏷️ {formatInstantRebateLabel(offer.instantRebateAmount) ?? "Rabais à la caisse"} sur chaque
                  paquet (article vendu au poids) — le prix total n&apos;est pas publié : vois le circulaire.
                </p>
              )}

              {/* Ce que tu obtiens : quantité / format */}
              <div className="rounded-xl border border-[#E5DFD3] bg-white p-3 space-y-1.5">
                <div className="flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-wide text-[#7F8782]">
                  <Package className="h-3.5 w-3.5 text-[#114B3C]" />
                  Quantité &amp; format
                </div>
                <div className={`text-base font-extrabold ${fmt.isUnknown ? "text-[#8B938E]" : "text-[#181C1A]"}`}>
                  {fmt.headline}
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {fmt.unitPriceBadge && (
                    <span className="rounded-lg border border-[#B6DDD0] bg-[#E6F2EE] px-2 py-0.5 font-mono text-[11px] font-extrabold text-[#114B3C]">
                      {offer.unitInfo?.isEstimated && !fmt.unitPriceBadge.includes("–") ? "~" : ""}
                      {fmt.unitPriceBadge}
                    </span>
                  )}
                  {fmt.perContainerBadge && fmt.perContainerBadge !== fmt.unitPriceBadge && (
                    <span className="rounded-lg border border-[#D4E6DF] bg-[#F3FAF7] px-2 py-0.5 font-mono text-[11px] font-bold text-[#114B3C]">
                      {fmt.perContainerBadge}
                    </span>
                  )}
                  {fmt.totalSizeLabel && fmt.packCount >= 2 && (
                    <span className="rounded-lg border border-[#E5DFD3] bg-[#FAF8F4] px-2 py-0.5 font-mono text-[11px] font-bold text-[#535C57]">
                      Total {fmt.totalSizeLabel}
                    </span>
                  )}
                </div>
              </div>

              {/* Comparaison avec le produit de départ + Pourquoi cette suggestion */}
              {reference && reference.key !== offer.key && (
                <div className="rounded-xl border border-[#D4E6DF] bg-[#F3FAF7] p-3 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[11px] font-extrabold uppercase tracking-wide text-[#114B3C]">
                      vs {reference.merchant} · {reference.priceDisplay}
                    </span>
                    {comparison.label && (
                      <span
                        className={`rounded-lg px-2 py-0.5 text-xs font-extrabold ${
                          comparison.verdict === "cheaper"
                            ? "bg-[#114B3C] text-white"
                            : comparison.verdict === "pricier"
                              ? "bg-[#FCECE7] text-[#B83B19]"
                              : comparison.verdict === "same"
                                ? "bg-white text-[#114B3C] border border-[#B6DDD0]"
                                : "bg-white text-[#535C57] border border-[#E5DFD3]"
                        }`}
                      >
                        {comparison.label}
                      </span>
                    )}
                  </div>
                  {match && (
                    <div className="space-y-1">
                      <div className="flex items-center gap-1.5 text-xs font-extrabold text-[#181C1A]">
                        <Info className="h-3.5 w-3.5 text-[#114B3C]" />
                        Pourquoi cette suggestion ?
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                            match.level === "high"
                              ? "bg-[#114B3C] text-white"
                              : match.level === "medium"
                                ? "bg-[#FDF4E3] text-[#8F5D0B]"
                                : "bg-[#FEE2E2] text-[#991B1B]"
                          }`}
                        >
                          {match.levelLabel}
                        </span>
                      </div>
                      <ul className="space-y-0.5">
                        {match.reasons.map((r) => (
                          <li
                            key={r.label}
                            className={`flex items-start gap-1.5 text-xs ${
                              r.tone === "good" ? "text-[#114B3C]" : r.tone === "warn" ? "text-[#8F5D0B]" : "text-[#535C57]"
                            }`}
                          >
                            <span className="shrink-0">{r.tone === "good" ? "✓" : r.tone === "warn" ? "⚠" : "•"}</span>
                            <span>{r.label}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              )}

              {/* Validité */}
              <div className={`rounded-xl border px-3 py-2 text-xs ${toneClasses(timing.tone)}`}>
                <div className="font-extrabold">{validity ?? "Dates non précisées"}</div>
                <div className="opacity-85 mt-0.5">{timing.detailLabel}</div>
              </div>

              {/* Détails du circulaire (description, mentions, pièges) */}
              {(offer.description || itemDetail?.disclaimerText || offer.saleStory) && (
                <div className="space-y-1 text-xs text-[#535C57] leading-relaxed">
                  {offer.description && <p className="line-clamp-4">{offer.description}</p>}
                  {offer.saleStory && <p className="font-semibold text-[#181C1A]">{offer.saleStory}</p>}
                  {itemDetail?.disclaimerText && (
                    <p className="text-[11px] text-[#7F8782] line-clamp-3">{itemDetail.disclaimerText}</p>
                  )}
                </div>
              )}
              {itemKey && itemDetail === undefined && (
                <div className="flex items-center gap-1.5 text-[11px] text-[#7F8782]">
                  <Loader2 className="h-3 w-3 animate-spin" /> Lecture des détails du circulaire…
                </div>
              )}
              {offer.trapWarnings.length > 0 && (
                <ul className="space-y-1">
                  {offer.trapWarnings.map((t) => (
                    <li
                      key={`${t.type}-${t.badge}`}
                      className="flex items-start gap-1.5 rounded-lg border border-[#ECD5A6] bg-[#FFF8EB] px-2 py-1 text-[11px] text-[#5E3B04]"
                    >
                      <TriangleAlert className="h-3.5 w-3.5 shrink-0 text-[#B87A14] mt-px" />
                      <span>
                        <strong>{t.title}</strong> — {t.detail}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
              {itemDetail?.inStoreOnly && (
                <p className="text-[11px] font-bold text-[#8F5D0B]">🏬 En magasin seulement</p>
              )}
            </div>
          </div>
        </div>

        {/* Barre d'actions collante : le saut vers le circulaire d'abord */}
        <div className="border-t border-[#E5DFD3] bg-white px-3.5 sm:px-5 py-3 space-y-2">
          <div className="flex flex-col sm:flex-row gap-2">
            <button
              type="button"
              disabled={!navigable}
              onClick={() => onOpenInFlyer(offer)}
              className="flex-1 inline-flex items-center justify-center gap-2 rounded-xl bg-[#114B3C] px-4 py-2.5 text-sm font-extrabold text-white hover:bg-[#0C392D] transition cursor-pointer disabled:cursor-not-allowed disabled:opacity-40"
              data-testid="quicklook-open-in-flyer"
            >
              <MapPin className="h-4 w-4" />
              {openLabel}
            </button>
            <button
              type="button"
              onClick={() => {
                if (inList) onRemoveFromListByFlyerItemId(offer.id);
                else onAddToList(offerPeekToFlyerItem(offer));
              }}
              className={`inline-flex items-center justify-center gap-1.5 rounded-xl px-4 py-2.5 text-sm font-extrabold transition cursor-pointer ${
                inList
                  ? "border border-[#B6DDD0] bg-[#E6F2EE] text-[#114B3C]"
                  : "border border-[#114B3C] bg-white text-[#114B3C] hover:bg-[#F3FAF7]"
              }`}
            >
              {inList ? <Check className="h-4 w-4" /> : <Plus className="h-4 w-4" />}
              {inList ? "Dans ma liste" : "+ Ma liste"}
            </button>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() =>
                onToggleWatch(offerPeekToFlyerItem(offer), defaultFavoriteTarget(offerPeekToFlyerItem(offer)))
              }
              className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-bold transition cursor-pointer ${
                watched
                  ? "border-[#ECD5A6] bg-[#FDF4E3] text-[#8F5D0B]"
                  : "border-[#E5DFD3] bg-[#FAF8F4] text-[#535C57] hover:border-[#114B3C] hover:text-[#114B3C]"
              }`}
            >
              <Star className={`h-3.5 w-3.5 ${watched ? "fill-current" : ""}`} />
              {watched ? "Suivi" : "Suivre"}
            </button>
            <button
              type="button"
              onClick={() => onOpenFullAnalysis(offerPeekToFlyerItem(offer))}
              className="inline-flex items-center gap-1 rounded-lg border border-[#E5DFD3] bg-[#FAF8F4] px-2.5 py-1.5 text-xs font-bold text-[#181C1A] hover:border-[#114B3C] cursor-pointer"
            >
              <BarChart3 className="h-3.5 w-3.5 text-[#114B3C]" />
              Historique &amp; comparaison
            </button>
            {storeLink && (
              <a
                href={storeLink.url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 rounded-lg border border-[#E5DFD3] bg-[#FAF8F4] px-2.5 py-1.5 text-xs font-bold text-[#535C57] hover:border-[#114B3C] hover:text-[#114B3C]"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                Site {offer.merchant}
              </a>
            )}
            {total > 1 && (
              <span className="ml-auto hidden sm:inline text-[10px] text-[#8B938E]">← → pour comparer · Échap pour fermer</span>
            )}
          </div>
        </div>
      </div>
    </div>,
    portalTarget
  );
}
