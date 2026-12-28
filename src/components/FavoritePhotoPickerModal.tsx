"use client";

import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import {
  Camera,
  Check,
  ClipboardPaste,
  Image as ImageIcon,
  Link2,
  Loader2,
  Lock,
  Palette,
  RotateCcw,
  Search,
  Sparkles,
  Upload,
  X,
} from "lucide-react";
import { BUILTIN_STAPLE_PHOTOS } from "@/lib/staple-images";
import { usePhotoPicker, type PhotoNotice, type PhotoPickerProps } from "./favorites/usePhotoPicker";

const NOTICES: Record<PhotoNotice, string> = {
  reading: "Récupération et sauvegarde de l'image…",
  ready: "Aperçu prêt et gardé dans ton profil. Clique sur « Verrouiller cette photo ».",
  "ready-link": "Aperçu prêt, mais ce site refuse la copie : la photo y reste et pourrait disparaître un jour.",
  unreadable: "Impossible de lire cette image. Essaie un PNG, JPG ou WebP.",
  "none-found":
    "Aucune photo trouvée sur Open Food Facts pour ce terme — utilise la banque d'images ci-dessous ou colle une image d'Internet avec Ctrl+V !",
  "search-failed":
    "Suggestions en ligne momentanément indisponibles — la banque d'images de base et le collage Ctrl+V fonctionnent immédiatement !",
};

export function FavoritePhotoPickerModal(props: PhotoPickerProps) {
  const { productLabel, currentImageUrl, isLocked = false, offerImageCandidates = [], onClose } = props;
  const {
    searchQuery,
    setSearchQuery,
    runPhotoSearch,
    candidates,
    loading,
    savingUrl,
    builtInChoices,
    showAllBuiltIn,
    setShowAllBuiltIn,
    urlInput,
    setUrlInput,
    preview,
    previewUrl,
    previewFile,
    cancelPreview,
    notice,
    dragOver,
    dropZone,
    choose,
    commitChosenUrl,
  } = usePhotoPicker(props);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  if (typeof document === "undefined") return null;

  const portalTarget = document.fullscreenElement ?? document.body;

  return createPortal(
    <div
      className="fixed inset-0 z-[75] flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-[2px] p-0 sm:p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={`Choisir une photo pour ${productLabel}`}
    >
      <div
        className="w-full max-w-2xl max-h-[90vh] flex flex-col overflow-hidden rounded-t-2xl sm:rounded-2xl bg-[#F7F5F0] border border-[#E5DFD3] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-3 border-b border-[#E5DFD3] bg-white px-4 sm:px-5 py-3.5 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#E6F2EE] text-[#114B3C]">
              <Camera className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h3 className="font-extrabold text-sm sm:text-base text-[#181C1A] truncate">
                  Photo · {productLabel}
                </h3>
                {isLocked && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-[#E6F2EE] px-2 py-0.5 text-[10px] font-extrabold text-[#114B3C] shrink-0">
                    <Lock className="h-2.5 w-2.5" />
                    Verrouillée par toi
                  </span>
                )}
              </div>
              <p className="text-[11px] text-[#535C57] truncate">
                Toute photo choisie ici est enregistrée de façon permanente et synchronisée sur tous tes appareils
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="rounded-xl p-1.5 text-[#535C57] hover:bg-[#EFEAE0] cursor-pointer"
            aria-label="Fermer le sélecteur de photo"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
          {/* 1. PASTE FROM INTERNET (CTRL+V / ⌘V) OR UPLOAD — TOP OF MODAL WHEN PREVIEW READY */}
          <div className="qc-card bg-white p-3.5 sm:p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-extrabold text-[#181C1A]">
                <ClipboardPaste className="h-3.5 w-3.5 text-[#114B3C]" />
                Coller une image d&apos;Internet (Ctrl+V / ⌘V) ou Importer
              </div>
              <span className="rounded-full bg-[#E6F2EE] px-2 py-0.5 text-[10px] font-bold text-[#114B3C]">
                Sauvegarde permanente ✓
              </span>
            </div>

            <div
              {...dropZone}
              className={`rounded-xl border-2 border-dashed p-3.5 text-center transition ${
                dragOver
                  ? "border-[#114B3C] bg-[#F3FAF7]"
                  : preview
                    ? "border-[#114B3C] bg-[#F3FAF7]"
                    : "border-[#D5CEC0] bg-[#FAF8F4]"
              }`}
            >
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void previewFile(f);
                  if (fileInputRef.current) fileInputRef.current.value = "";
                }}
              />

              {preview ? (
                <div className="flex flex-col sm:flex-row items-center justify-center gap-4">
                  <div className="qc-keep-light h-24 w-24 rounded-xl border border-[#E5DFD3] bg-white p-1.5 flex items-center justify-center shrink-0">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      loading="lazy"
                      decoding="async"
                      src={preview}
                      alt="Aperçu importé"
                      className="max-h-full max-w-full object-contain"
                    />
                  </div>
                  <div className="space-y-2 text-left">
                    <div className="text-xs font-extrabold text-[#181C1A]">
                      Aperçu prêt à verrouiller sur ton favori
                    </div>
                    <p className="text-[11px] text-[#535C57]">
                      L&apos;image est intégrée directement dans ton profil : elle ne disparaîtra jamais au rafraîchissement.
                    </p>
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        disabled={Boolean(savingUrl)}
                        onClick={() => void commitChosenUrl(preview)}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-[#114B3C] px-3.5 py-2 text-xs font-extrabold text-white hover:bg-[#0C392D] cursor-pointer disabled:opacity-50"
                      >
                        <Check className="h-3.5 w-3.5" />
                        Verrouiller cette photo
                      </button>
                      <button
                        type="button"
                        onClick={cancelPreview}
                        className="rounded-xl border border-[#E5DFD3] bg-white px-3 py-2 text-xs font-bold text-[#535C57] cursor-pointer"
                      >
                        Annuler
                      </button>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="space-y-2">
                  <div className="mx-auto flex h-9 w-9 items-center justify-center rounded-xl bg-white border border-[#E5DFD3] text-[#114B3C]">
                    <Upload className="h-4 w-4" />
                  </div>
                  <p className="text-xs font-bold text-[#181C1A]">
                    Copie n&apos;importe quelle photo sur Google / Internet puis fais{" "}
                    <kbd className="rounded bg-white border border-[#D5CEC0] px-1.5 py-0.5 font-mono text-[10px]">
                      Ctrl+V
                    </kbd>{" "}
                    /{" "}
                    <kbd className="rounded bg-white border border-[#D5CEC0] px-1.5 py-0.5 font-mono text-[10px]">
                      ⌘V
                    </kbd>{" "}
                    ici, ou :
                  </p>
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-[#114B3C] bg-white px-3.5 py-1.5 text-xs font-extrabold text-[#114B3C] hover:bg-[#114B3C] hover:text-white transition cursor-pointer"
                  >
                    <ImageIcon className="h-3.5 w-3.5" />
                    Choisir un fichier (PC / Téléphone)
                  </button>
                </div>
              )}
            </div>

            {/* Direct Image URL or data:image */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const clean = urlInput.trim();
                if (!clean) return;
                void previewUrl(clean);
              }}
              className="flex gap-2"
            >
              <div className="relative flex-1">
                <Link2 className="absolute left-3 top-2.5 h-3.5 w-3.5 text-[#7F8782]" />
                <input
                  type="text"
                  autoComplete="off"
                  value={urlInput}
                  onChange={(e) => setUrlInput(e.target.value)}
                  placeholder="Ou colle une adresse d'image (https://… ou data:image/…)"
                  className="w-full rounded-xl border border-[#D5CEC0] bg-[#FAF8F4] py-2 pl-8.5 pr-3 text-xs text-[#181C1A] focus:border-[#114B3C] focus:bg-white focus:outline-none"
                />
              </div>
              <button
                type="submit"
                disabled={!urlInput.trim() || Boolean(savingUrl)}
                className="rounded-xl border border-[#114B3C] bg-[#F3FAF7] px-3 py-2 text-xs font-extrabold text-[#114B3C] hover:bg-[#114B3C] hover:text-white transition cursor-pointer disabled:opacity-45 shrink-0"
              >
                {savingUrl ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : "Voir l'aperçu"}
              </button>
            </form>

            {notice && (
              <p className="text-[11px] font-semibold text-[#114B3C] bg-[#F3FAF7] border border-[#B6DDD0] rounded-lg px-3 py-1.5">
                {NOTICES[notice]}
              </p>
            )}
          </div>

          {/* 2. BUILT-IN BASE IMAGE BANK (100% STABLE, OFFLINE-SAFE) */}
          <div className="qc-card bg-white p-3.5 sm:p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-extrabold text-[#181C1A]">
                <Palette className="h-3.5 w-3.5 text-[#114B3C]" />
                Banque d&apos;images de base (intégrées &amp; inaltérables)
              </div>
              <button
                type="button"
                onClick={() => setShowAllBuiltIn((v) => !v)}
                className="text-[11px] font-bold text-[#114B3C] hover:underline cursor-pointer"
              >
                {showAllBuiltIn
                  ? "Réduire"
                  : `Voir toute la banque (${BUILTIN_STAPLE_PHOTOS.length})`}
              </button>
            </div>

            <div className="grid grid-cols-4 sm:grid-cols-4 gap-2">
              {builtInChoices.map((item) => {
                const isSelected = currentImageUrl === item.dataUrl;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      choose(item.dataUrl);
                    }}
                    className={`group relative flex flex-col items-center rounded-xl border p-2 text-center transition cursor-pointer ${
                      isSelected
                        ? "border-[#114B3C] bg-[#F3FAF7] ring-2 ring-[#114B3C]/25"
                        : "border-[#E5DFD3] bg-white hover:border-[#114B3C]"
                    }`}
                  >
                    <div className="qc-keep-light flex h-16 w-full items-center justify-center rounded-lg bg-white overflow-hidden">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        loading="lazy"
                        decoding="async"
                        src={item.dataUrl}
                        alt={item.label}
                        className="max-h-full max-w-full object-contain transition group-hover:scale-105"
                      />
                    </div>
                    <span className="mt-1 text-[10px] font-bold text-[#181C1A] line-clamp-1 w-full">
                      {item.label}
                    </span>
                    {isSelected && (
                      <span className="absolute top-1.5 right-1.5 flex h-4.5 w-4.5 items-center justify-center rounded-full bg-[#114B3C] text-white shadow">
                        <Check className="h-2.5 w-2.5" />
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          {/* 3. REAL PRODUCT PHOTOS GALLERY (OPEN FOOD FACTS + CURRENT OFFERS) */}
          <div className="qc-card bg-white p-3.5 sm:p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-extrabold text-[#181C1A]">
                <Sparkles className="h-3.5 w-3.5 text-[#114B3C]" />
                Photos de produits réels (catalogue &amp; offres)
              </div>
              {candidates.length > 0 && (
                <span className="text-[10px] font-bold text-[#7F8782]">
                  {candidates.length} choix
                </span>
              )}
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                void runPhotoSearch(searchQuery);
              }}
              className="flex gap-2"
            >
              <div className="relative flex-1">
                <Search className="absolute left-3 top-2.5 h-3.5 w-3.5 text-[#7F8782]" />
                <input
                  type="text"
                  data-photo-search="true"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Chercher un produit réel (ex. Lactantia PurFiltre, Pepsi, Beurre…)"
                  className="w-full rounded-xl border border-[#D5CEC0] bg-[#FAF8F4] py-2 pl-8.5 pr-3 text-xs font-medium text-[#181C1A] focus:border-[#114B3C] focus:bg-white focus:outline-none"
                />
              </div>
              <button
                type="submit"
                disabled={loading}
                className="rounded-xl bg-[#114B3C] px-3.5 py-2 text-xs font-extrabold text-white hover:bg-[#0C392D] transition cursor-pointer shrink-0 disabled:opacity-50"
              >
                {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : "Chercher"}
              </button>
            </form>

            {loading ? (
              <div className="grid grid-cols-3 sm:grid-cols-4 gap-2.5 py-2">
                {Array.from({ length: 8 }).map((_, i) => (
                  <div
                    key={i}
                    className="h-24 rounded-xl border border-[#EFEAE0] bg-[#FAF8F4] animate-pulse"
                  />
                ))}
              </div>
            ) : (
              <div className="grid grid-cols-3 sm:grid-cols-4 gap-2.5">
                {candidates.map((cand) => {
                  const isSelected = currentImageUrl === cand.imageUrl;
                  const isBusy = savingUrl === cand.imageUrl;
                  return (
                    <button
                      key={cand.imageUrl}
                      type="button"
                      disabled={Boolean(savingUrl)}
                      onClick={() => void commitChosenUrl(cand.imageUrl)}
                      className={`group relative flex flex-col items-center rounded-xl border p-2 text-center transition cursor-pointer disabled:opacity-60 ${
                        isSelected
                          ? "border-[#114B3C] bg-[#F3FAF7] ring-2 ring-[#114B3C]/25"
                          : "border-[#E5DFD3] bg-white hover:border-[#114B3C]"
                      }`}
                    >
                      <div className="qc-keep-light flex h-20 w-full items-center justify-center rounded-lg bg-white p-1 overflow-hidden">
                        {isBusy ? (
                          <Loader2 className="h-5 w-5 animate-spin text-[#114B3C]" />
                        ) : (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={cand.imageUrl}
                            alt={cand.label}
                            loading="lazy"
                            className="max-h-full max-w-full object-contain transition group-hover:scale-105"
                          />
                        )}
                      </div>
                      <span className="mt-1.5 text-[10px] font-bold text-[#181C1A] line-clamp-1 w-full">
                        {cand.brand ? `${cand.brand} · ${cand.label}` : cand.label}
                      </span>
                      {isSelected && (
                        <span className="absolute top-1.5 right-1.5 flex h-5 w-5 items-center justify-center rounded-full bg-[#114B3C] text-white shadow">
                          <Check className="h-3 w-3" />
                        </span>
                      )}
                    </button>
                  );
                })}

                {offerImageCandidates.slice(0, 4).map((off) => (
                  <button
                    key={off.url}
                    type="button"
                    disabled={Boolean(savingUrl)}
                    onClick={() => void commitChosenUrl(off.url)}
                    className="group relative flex flex-col items-center rounded-xl border border-[#E5DFD3] bg-white hover:border-[#114B3C] p-2 text-center transition cursor-pointer disabled:opacity-60"
                  >
                    <div className="qc-keep-light flex h-20 w-full items-center justify-center rounded-lg bg-white p-1 overflow-hidden">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={off.url}
                        alt={off.label}
                        loading="lazy"
                        className="max-h-full max-w-full object-contain transition group-hover:scale-105"
                      />
                    </div>
                    <span className="mt-1.5 text-[10px] font-bold text-[#535C57] line-clamp-1 w-full">
                      Circulaire · {off.label}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#E5DFD3] bg-white px-4 sm:px-5 py-3 shrink-0">
          <button
            type="button"
            onClick={() => choose(null)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#E5DFD3] bg-[#FAF8F4] px-3 py-1.5 text-xs font-bold text-[#535C57] hover:border-[#114B3C] hover:text-[#114B3C] cursor-pointer"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Revenir à la photo automatique
          </button>

          <button
            type="button"
            onClick={onClose}
            className="rounded-xl bg-[#181C1A] px-4 py-1.5 text-xs font-extrabold text-white hover:bg-[#114B3C] cursor-pointer"
          >
            Fermer
          </button>
        </div>
      </div>
    </div>,
    portalTarget
  );
}
