"use client";

/**
 * Données et calculs de l'Aperçu d'offre (offre complétée, format, note, comparaison, clavier), communs
 * à l'aperçu classique (`OfferQuickLook`) et à l'aperçu Vitrine (`VitrineQuickLook`).
 */
import { useEffect, useMemo, useState } from "react";
import { getClientCache, setClientCache } from "@/lib/client-cache";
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
import { resolveStoreProductUrl } from "@/lib/search-taxonomy";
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

export interface OfferQuickLookProps {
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

export function useQuickLook({
  state,
  postalCode,
  weightUnit = "100g",
  isInList,
  isWatched,
  currentFlyerId = null,
  onClose,
  onChangeIndex,
}: Pick<
  OfferQuickLookProps,
  "state" | "postalCode" | "weightUnit" | "isInList" | "isWatched" | "currentFlyerId" | "onClose" | "onChangeIndex"
>) {
  const [tick, setTick] = useState(0);
  void tick;

  const offers = useMemo(() => state?.offers ?? [], [state]);
  const total = offers.length;
  const index = total ? Math.max(0, Math.min(total - 1, state?.index ?? 0)) : 0;
  const base = offers[index] ?? null;
  const reference = state?.reference ?? null;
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

  if (!open || !offer) return null;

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
  const validity = formatValidityRange(timing.effectiveValidFrom ?? offer.validFrom, timing.effectiveValidTo ?? offer.validTo);
  const savings =
    offer.originalPrice !== null && offer.price !== null && offer.originalPrice > offer.price
      ? Math.round((offer.originalPrice - offer.price) * 100) / 100
      : null;
  const storeLink = offer.storeUrl
    ? { url: offer.storeUrl, label: itemDetail?.storeUrlLabel || `Voir sur le site ${offer.merchant}` }
    : resolveStoreProductUrl(offer.merchant, offer.name);
  const navigable = isNavigableOffer(offer);
  const sameFlyer = currentFlyerId !== null && currentFlyerId === offer.flyerId;

  return {
    offers,
    total,
    index,
    offer,
    reference,
    itemDetail,
    /** La description et les mentions du magasin sont encore en route. */
    itemLoading: Boolean(itemKey) && itemDetail === undefined,
    pageInfo,
    fmt,
    timing,
    score10,
    scoreKnown,
    comparison,
    match,
    inList,
    watched,
    validity,
    savings,
    storeLink,
    navigable,
    sameFlyer,
  };
}
