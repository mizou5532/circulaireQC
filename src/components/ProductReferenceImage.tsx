"use client";

import { useEffect, useState } from "react";
import { Camera } from "lucide-react";
import { getClientCache, setClientCache } from "@/lib/client-cache";
import { normalizeSearchText } from "@/lib/pricing";
import { getFoodEmoji } from "@/lib/search-taxonomy";

interface ProductReferenceImageProps {
  query: string;
  label: string;
  /** User-chosen or persisted reference photo URL (highest priority unless it's a legacy flyer cutout) */
  customImageUrl?: string | null;
  /** Best Flipp cutout URL fallback if Open Food Facts has no photo */
  fallbackOfferImageUrl?: string | null;
  /** Called once when an Open Food Facts photo is discovered */
  onResolvedImage?: (url: string) => void;
  /** Optional click handler (e.g. open Photo Picker modal) */
  onEditClick?: () => void;
  sizeClass?: string;
  showRefBadge?: boolean;
}

/**
 * Detects legacy Wishabi/Flipp circular cutout URLs so real studio product photos
 * (Open Food Facts) take priority over messy circular clippings!
 */
export function isFlyerCutoutUrl(url?: string | null): boolean {
  if (!url) return false;
  return /wishabi\.net|flipp\.com/i.test(url);
}

/**
 * Displays a crisp studio/front-facing reference image for any watched product:
 * 1. User-chosen custom photo (uploaded data URL, pasted URL, or chosen studio packshot)
 * 2. Open Food Facts Canada/World real product photo (cached 24h via /api/product-image)
 * 3. Best Flipp HD cutout image (fallback only if no real product photo exists)
 * 4. Clean tinted vector/emoji studio badge (never an empty white square)
 */
export function ProductReferenceImage({
  query,
  label,
  customImageUrl,
  fallbackOfferImageUrl,
  onResolvedImage,
  onEditClick,
  sizeClass = "h-12 w-12",
  showRefBadge = false,
}: ProductReferenceImageProps) {
  // Treat legacy Wishabi circular cutouts as fallback rather than overriding real studio photos
  const explicitStudioCustom =
    customImageUrl && !isFlyerCutoutUrl(customImageUrl) ? customImageUrl : null;
  const legacyCutoutFallback =
    customImageUrl && isFlyerCutoutUrl(customImageUrl) ? customImageUrl : null;

  const cacheKey = `ref_img:v41:${normalizeSearchText(query || label)}`;
  const [resolvedOffUrl, setResolvedOffUrl] = useState<string | null>(() => {
    const cached = getClientCache<string | null>(cacheKey);
    return cached ?? null;
  });
  const [failedUrls, setFailedUrls] = useState<Record<string, boolean>>({});

  useEffect(() => {
    if (explicitStudioCustom) return;
    const cached = getClientCache<string | null>(cacheKey);
    if (cached !== undefined) {
      Promise.resolve().then(() => setResolvedOffUrl(cached));
      return;
    }
    let cancelled = false;

    fetch(`/api/product-image?q=${encodeURIComponent(query || label)}&limit=6`)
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
  }, [cacheKey, explicitStudioCustom, query, label, onResolvedImage]);

  const candidates = [
    explicitStudioCustom,
    resolvedOffUrl,
    fallbackOfferImageUrl,
    legacyCutoutFallback,
  ].filter((u): u is string => Boolean(u && !failedUrls[u]));
  const activeUrl = candidates[0] ?? null;
  const isOfficialRef = Boolean(
    activeUrl && (activeUrl === explicitStudioCustom || activeUrl === resolvedOffUrl)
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
      {showRefBadge && isOfficialRef && (
        <span
          className="absolute bottom-0.5 right-0.5 rounded bg-white/95 border border-[#E5DFD3] px-1 py-0.2 text-[9px] font-extrabold text-[#114B3C] shadow-2xs"
          title="Photo réelle du produit"
        >
          Produit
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
