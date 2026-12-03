"use client";

import { useEffect, useMemo, useState } from "react";
import { Camera } from "lucide-react";
import { getClientCache, setClientCache } from "@/lib/client-cache";
import { normalizeSearchText } from "@/lib/pricing";
import { getFoodEmoji } from "@/lib/search-taxonomy";
import { findBuiltInStaplePhoto } from "@/lib/staple-images";

interface ProductReferenceImageProps {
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
  /** Called once when an Open Food Facts photo is discovered so the parent can persist `autoImageUrl` */
  onResolvedImage?: (url: string) => void;
  /** Optional click handler (e.g. open Photo Picker modal) */
  onEditClick?: () => void;
  sizeClass?: string;
  showRefBadge?: boolean;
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
export function ProductReferenceImage({
  query,
  label,
  customImageUrl,
  isLocked = false,
  autoImageUrl,
  fallbackOfferImageUrl,
  onResolvedImage,
  onEditClick,
  sizeClass = "h-12 w-12",
  showRefBadge = false,
}: ProductReferenceImageProps) {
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

  useEffect(() => {
    // Never fetch auto suggestions if the user locked their own photo or we already have a persisted autoImageUrl!
    if (lockedUserPhoto) return;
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
  }, [cacheKey, lockedUserPhoto, autoImageUrl, failedUrls, query, label, onResolvedImage]);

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

  const editOverlay = onEditClick ? (
    <span
      className="absolute inset-0 flex items-center justify-center bg-black/45 opacity-0 group-hover:opacity-100 focus-visible:opacity-100 transition text-white"
      aria-hidden="true"
    >
      <Camera className="h-4 w-4" />
    </span>
  ) : null;

  const content = !activeUrl ? (
    <>
      <span className="text-xl sm:text-2xl">{getFoodEmoji(label || query)}</span>
      {editOverlay}
    </>
  ) : (
    <>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={activeUrl}
        alt={label}
        loading="lazy"
        onError={() =>
          setFailedUrls((prev) => ({
            ...prev,
            [activeUrl]: true,
          }))
        }
        className="max-h-full max-w-full object-contain"
      />
      {showRefBadge && (
        <span
          className={`absolute bottom-0.5 right-0.5 rounded border px-1 py-0.2 text-[9px] font-extrabold shadow-2xs ${
            isUserLockedActive
              ? "bg-[#114B3C] border-[#114B3C] text-white"
              : "bg-white/95 border-[#E5DFD3] text-[#114B3C]"
          }`}
          title={
            isUserLockedActive
              ? "Photo verrouillée par toi (ne changera jamais automatiquement)"
              : "Photo de référence du produit"
          }
        >
          {isUserLockedActive ? "Ma photo ✓" : "Auto"}
        </span>
      )}
      {editOverlay}
    </>
  );

  const baseClass = !activeUrl
    ? `qc-keep-light group relative ${sizeClass} rounded-xl border border-[#E5DFD3] bg-gradient-to-br from-[#FAF8F4] to-[#E6F2EE]/60 flex items-center justify-center shrink-0 select-none overflow-hidden`
    : `qc-keep-light group relative ${sizeClass} rounded-xl border border-[#E5DFD3] bg-white p-1 flex items-center justify-center shrink-0 overflow-hidden`;

  if (onEditClick) {
    return (
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          onEditClick();
        }}
        className={`${baseClass} cursor-pointer hover:border-[#114B3C] transition`}
        title={`Changer la photo de ${label}`}
        aria-label={`Changer la photo de ${label}`}
      >
        {content}
      </button>
    );
  }

  return <div className={baseClass}>{content}</div>;
}
