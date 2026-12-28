"use client";

import { Camera } from "lucide-react";
import { getFoodEmoji } from "@/lib/search-taxonomy";
import { useReferenceImage, type ReferenceImageInput } from "./favorites/useReferenceImage";

interface ProductReferenceImageProps extends ReferenceImageInput {
  /** Optional click handler (e.g. open Photo Picker modal) */
  onEditClick?: () => void;
  sizeClass?: string;
  showRefBadge?: boolean;
}

/** Photo de référence d'un produit suivi (ordre des photos : voir `useReferenceImage`). */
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
  const { url: activeUrl, isUserLocked: isUserLockedActive, onError } = useReferenceImage({
    query,
    label,
    customImageUrl,
    isLocked,
    autoImageUrl,
    fallbackOfferImageUrl,
    onResolvedImage,
  });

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
        onError={onError}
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
