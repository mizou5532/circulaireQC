"use client";

import { useEffect, useMemo, useState } from "react";
import { getClientCache, setClientCache } from "@/lib/client-cache";
import { normalizeSearchText } from "@/lib/pricing";
import { findBuiltInStaplePhoto } from "@/lib/staple-images";

export interface ReferenceImageInput {
  query: string;
  label: string;
  /** User-chosen or persisted reference photo URL */
  customImageUrl?: string | null;
  /** True when the user explicitly chose/pasted/locked their own photo */
  isLocked?: boolean;
  /** Persisted auto-resolved studio photo (prevents F5 refresh flickering!) */
  autoImageUrl?: string | null;
  /** Best Flipp cutout URL fallback if neither studio nor built-in photo applies */
  fallbackOfferImageUrl?: string | null;
  /** Page Vitrine : après ta photo, celle de l'offre en cours (le vrai produit), sans chercher ailleurs. */
  preferOffer?: boolean;
  /** Called once when an Open Food Facts photo is discovered so the parent can persist `autoImageUrl` */
  onResolvedImage?: (url: string) => void;
}

/**
 * Detects legacy Wishabi/Flipp circular cutout URLs ONLY for unlocked legacy fields.
 * If `isLocked === true`, the user's explicit choice ALWAYS wins unconditionally!
 */
export function isFlyerCutoutUrl(url?: string | null): boolean {
  if (!url) return false;
  return /wishabi\.net|flipp\.com/i.test(url);
}

/**
 * Deterministic, flicker-free product image cascade:
 * 1. User-locked photo (`isLocked && customImageUrl`, or self-contained `data:image/`, or non-cutout `customImageUrl`) -> NEVER replaced!
 * 2. Persisted `autoImageUrl` cached on the FavoriteProduct -> 0 ms on refresh & identical across synced PCs!
 * 3. Live Open Food Facts studio photo (cached 24h + persisted into `autoImageUrl` once resolved)
 * 4. Built-in studio vector packshot (`BUILTIN_STAPLE_PHOTOS` — Lait, Beurre, Pepsi, Red Bull, Poulet, Lave-glace...)
 * 5. Flyer cutout / clean emoji fallback
 */
export function useReferenceImage({
  query,
  label,
  customImageUrl,
  isLocked = false,
  autoImageUrl,
  fallbackOfferImageUrl,
  preferOffer = false,
  onResolvedImage,
}: ReferenceImageInput) {
  const lockedUserPhoto = useMemo(() => {
    if (!customImageUrl) return null;
    if (isLocked || customImageUrl.startsWith("data:image/")) return customImageUrl;
    if (!isFlyerCutoutUrl(customImageUrl)) return customImageUrl;
    return null;
  }, [customImageUrl, isLocked]);

  const legacyCutoutFallback =
    !lockedUserPhoto && customImageUrl && isFlyerCutoutUrl(customImageUrl)
      ? customImageUrl
      : null;

  const builtInPhoto = useMemo(
    () => findBuiltInStaplePhoto(`${label} ${query}`)?.dataUrl ?? null,
    [label, query]
  );

  const cacheKey = `ref_img:v42:${normalizeSearchText(`${label} ${query}`)}`;
  const [resolvedOffUrl, setResolvedOffUrl] = useState<string | null>(() => {
    if (autoImageUrl) return autoImageUrl;
    const cached = getClientCache<string | null>(cacheKey);
    return cached ?? null;
  });
  const [failedUrls, setFailedUrls] = useState<Record<string, boolean>>({});

  const offerFirst = preferOffer && fallbackOfferImageUrl && !failedUrls[fallbackOfferImageUrl] ? fallbackOfferImageUrl : null;

  useEffect(() => {
    // Never fetch auto suggestions if the user locked their own photo or we already have a persisted autoImageUrl!
    if (lockedUserPhoto || offerFirst) return;
    if (autoImageUrl && !failedUrls[autoImageUrl]) return;

    const cached = getClientCache<string | null>(cacheKey);
    if (cached !== undefined) {
      Promise.resolve().then(() => setResolvedOffUrl(cached));
      return;
    }

    let cancelled = false;
    fetch(`/api/product-image?q=${encodeURIComponent(label || query)}&limit=6`)
      .then((r) => r.json())
      .then((data: { imageUrl?: string | null }) => {
        const url = data.imageUrl ?? null;
        setClientCache(cacheKey, url, 24 * 60 * 60 * 1000);
        if (!cancelled) {
          setResolvedOffUrl(url);
          if (url) onResolvedImage?.(url);
        }
      })
      .catch(() => {
        setClientCache(cacheKey, null, 10 * 60 * 1000);
      });

    return () => {
      cancelled = true;
    };
  }, [cacheKey, lockedUserPhoto, offerFirst, autoImageUrl, failedUrls, query, label, onResolvedImage]);

  // If a remote http(s) URL fails due to external hotlink protection, try our SSRF-safe /api/image-proxy before giving up!
  const withProxyFallback = (url: string | null | undefined): string[] => {
    if (!url) return [];
    if (url.startsWith("https://") && !url.includes("/api/image-proxy")) {
      return [url, `/api/image-proxy?url=${encodeURIComponent(url)}`];
    }
    return [url];
  };

  const candidates = [
    ...withProxyFallback(lockedUserPhoto),
    offerFirst,
    ...withProxyFallback(autoImageUrl),
    ...withProxyFallback(resolvedOffUrl),
    builtInPhoto,
    fallbackOfferImageUrl,
    legacyCutoutFallback,
  ].filter((u): u is string => Boolean(u && !failedUrls[u]));

  const activeUrl = candidates[0] ?? null;
  const isUserLockedActive = Boolean(
    lockedUserPhoto &&
      activeUrl &&
      (activeUrl === lockedUserPhoto ||
        activeUrl === `/api/image-proxy?url=${encodeURIComponent(lockedUserPhoto)}`)
  );

  return {
    /** Adresse à afficher, ou `null` : aucune photo utilisable, l'illustration prend la place. */
    url: activeUrl,
    isUserLocked: isUserLockedActive,
    /** La photo ne se charge pas : la suivante de la liste la remplace. */
    onError: () => {
      if (activeUrl) setFailedUrls((prev) => ({ ...prev, [activeUrl]: true }));
    },
  };
}
