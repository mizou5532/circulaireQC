"use client";

import { useEffect, useState } from "react";
import { getClientCache, setClientCache } from "@/lib/client-cache";
import { normalizeSearchText } from "@/lib/pricing";
import { getFoodEmoji } from "@/lib/search-taxonomy";

interface ProductReferenceImageProps {
  query: string;
  label: string;
  /** User-chosen or persisted reference photo URL (highest priority) */
  customImageUrl?: string | null;
  /** Best Flipp cutout URL fallback if Open Food Facts has no photo */
  fallbackOfferImageUrl?: string | null;
  /** Called once when an Open Food Facts photo is discovered so the parent can optionally remember it */
  onResolvedImage?: (url: string) => void;
  sizeClass?: string;
  showRefBadge?: boolean;
}

/**
 * Displays a crisp studio/front-facing reference image for any watched product:
 * 1. User custom/saved reference URL
 * 2. Open Food Facts Canada front packshot (cached 24h via /api/product-image)
 * 3. Best Flipp HD cutout image
 * 4. Clean tinted vector/emoji studio badge (never an empty white square)
 */
export function ProductReferenceImage({
  query,
  label,
  customImageUrl,
  fallbackOfferImageUrl,
  onResolvedImage,
  sizeClass = "h-12 w-12",
  showRefBadge = false,
}: ProductReferenceImageProps) {
  const cacheKey = `ref_img:v4:${normalizeSearchText(query || label)}`;
  const [resolvedOffUrl, setResolvedOffUrl] = useState<string | null>(() => {
    const cached = getClientCache<string | null>(cacheKey);
    return cached ?? null;
  });
  const [failedUrls, setFailedUrls] = useState<Record<string, boolean>>({});

  useEffect(() => {
    if (customImageUrl) return;
    const cached = getClientCache<string | null>(cacheKey);
    if (cached !== undefined) return;
    let cancelled = false;

    fetch(`/api/product-image?q=${encodeURIComponent(query || label)}`)
      .then((r) => r.json())
      .then((data: { imageUrl?: string | null }) => {
        const url = data.imageUrl ?? null;
        setClientCache(cacheKey, url, 24 * 60 * 60 * 1000);
        if (!cancelled && url) {
          setResolvedOffUrl(url);
          onResolvedImage?.(url);
        }
      })
      .catch(() => {
        setClientCache(cacheKey, null, 10 * 60 * 1000);
      });

    return () => {
      cancelled = true;
    };
  }, [cacheKey, customImageUrl, query, label, onResolvedImage]);

  const candidates = [customImageUrl, resolvedOffUrl, fallbackOfferImageUrl].filter(
    (u): u is string => Boolean(u && !failedUrls[u])
  );
  const activeUrl = candidates[0] ?? null;
  const isOfficialRef = Boolean(
    activeUrl && (activeUrl === customImageUrl || activeUrl === resolvedOffUrl)
  );

  if (!activeUrl) {
    return (
      <div
        className={`qc-keep-light relative ${sizeClass} rounded-xl border border-[#E5DFD3] bg-gradient-to-br from-[#FAF8F4] to-[#E6F2EE]/60 flex items-center justify-center shrink-0 select-none`}
        aria-hidden="true"
      >
        <span className="text-xl sm:text-2xl">{getFoodEmoji(label || query)}</span>
      </div>
    );
  }

  return (
    <div
      className={`qc-keep-light relative ${sizeClass} rounded-xl border border-[#E5DFD3] bg-white p-1 flex items-center justify-center shrink-0 overflow-hidden`}
    >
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
          title="Image de référence produit"
        >
          Réf.
        </span>
      )}
    </div>
  );
}
