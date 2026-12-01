"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  Camera,
  Check,
  ClipboardPaste,
  Image as ImageIcon,
  Link2,
  Loader2,
  RotateCcw,
  Search,
  Sparkles,
  Upload,
  X,
} from "lucide-react";
import type { ProductPhotoCandidate } from "@/app/api/product-image/route";

interface FavoritePhotoPickerModalProps {
  open: boolean;
  productLabel: string;
  initialQuery: string;
  currentImageUrl?: string | null;
  onSelectImage: (imageUrl: string | null) => void;
  onClose: () => void;
}

/**
 * Compresses any uploaded or pasted image blob via an offscreen canvas (max 360×360)
 * into a lightweight WebP/JPEG data URL (~18–35 KB) so localStorage & Supabase sync stay instant.
 */
async function compressImageBlobToDataUrl(blob: Blob): Promise<string> {
  const objectUrl = URL.createObjectURL(blob);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("Image illisible"));
      el.src = objectUrl;
    });

    const maxSide = 360;
    const scale = Math.min(1, maxSide / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
    const w = Math.max(32, Math.round((img.naturalWidth || maxSide) * scale));
    const h = Math.max(32, Math.round((img.naturalHeight || maxSide) * scale));

    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas indisponible");
    ctx.fillStyle = "#FFFFFF";
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(img, 0, 0, w, h);

    // Prefer compact WebP, gracefully fall back to JPEG
    const webp = canvas.toDataURL("image/webp", 0.82);
    if (webp.startsWith("data:image/webp") && webp.length < 110_000) {
      return webp;
    }
    return canvas.toDataURL("image/jpeg", 0.82);
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export function FavoritePhotoPickerModal({
  open,
  productLabel,
  initialQuery,
  currentImageUrl,
  onSelectImage,
  onClose,
}: FavoritePhotoPickerModalProps) {
  const [searchQuery, setSearchQuery] = useState(initialQuery || productLabel);
  const [candidates, setCandidates] = useState<ProductPhotoCandidate[]>([]);
  const [loading, setLoading] = useState(false);
  const [urlInput, setUrlInput] = useState(
    currentImageUrl && currentImageUrl.startsWith("http") ? currentImageUrl : ""
  );
  const [pastedPreview, setPastedPreview] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const runPhotoSearch = useCallback(async (q: string) => {
    const trimmed = q.trim();
    if (trimmed.length < 2) return;
    setLoading(true);
    setFeedback(null);
    try {
      const res = await fetch(
        `/api/product-image?q=${encodeURIComponent(trimmed)}&limit=12`
      );
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = (await res.json()) as { candidates?: ProductPhotoCandidate[] };
      setCandidates(data.candidates ?? []);
      if ((data.candidates ?? []).length === 0) {
        setFeedback("Aucune photo suggérée pour cette recherche — essaie un mot plus simple ou importe ta propre image !");
      }
    } catch {
      setCandidates([]);
      setFeedback("Recherche de suggestions momentanément indisponible — tu peux coller ou importer une image ci-dessous.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    const base = (initialQuery || productLabel).trim();
    if (base.length < 2) return;
    let cancelled = false;
    fetch(`/api/product-image?q=${encodeURIComponent(base)}&limit=12`)
      .then((res) => (res.ok ? res.json() : { candidates: [] }))
      .then((data: { candidates?: ProductPhotoCandidate[] }) => {
        if (!cancelled) {
          setCandidates(data.candidates ?? []);
        }
      })
      .catch(() => {
        if (!cancelled) setCandidates([]);
      });
    return () => {
      cancelled = true;
    };
  }, [open, initialQuery, productLabel]);

  const handleImageFile = useCallback(async (file: File | Blob) => {
    setFeedback(null);
    try {
      const dataUrl = await compressImageBlobToDataUrl(file);
      setPastedPreview(dataUrl);
      setFeedback("Image prête ! Clique sur « Utiliser cette image » pour l'appliquer.");
    } catch {
      setFeedback("Impossible de lire ce fichier image. Essaie un PNG, JPG ou WebP.");
    }
  }, []);

  // Global Ctrl+V / ⌘V clipboard paste support while modal is open!
  useEffect(() => {
    if (!open) return;

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };

    const onPaste = (e: ClipboardEvent) => {
      const items = e.clipboardData?.items;
      if (!items) return;

      for (const item of Array.from(items)) {
        if (item.type.startsWith("image/")) {
          const blob = item.getAsFile();
          if (blob) {
            e.preventDefault();
            void handleImageFile(blob);
            return;
          }
        }
      }

      // If user pasted an image URL directly while not focused in the search box
      const activeEl = document.activeElement;
      const inInput =
        activeEl instanceof HTMLInputElement || activeEl instanceof HTMLTextAreaElement;
      if (!inInput) {
        const text = e.clipboardData?.getData("text")?.trim() ?? "";
        if (/^https?:\/\/.+\.(?:png|jpe?g|webp|gif|avif)/i.test(text) || /^https?:\/\//i.test(text)) {
          setUrlInput(text);
          setPastedPreview(text);
          setFeedback("Lien d'image collé ! Vérifie l'aperçu et clique sur « Utiliser cette image ».");
        }
      }
    };

    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("paste", onPaste);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("paste", onPaste);
    };
  }, [open, onClose, handleImageFile]);

  if (!open || typeof document === "undefined") return null;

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
              <h3 className="font-extrabold text-sm sm:text-base text-[#181C1A] truncate">
                Photo du produit · {productLabel}
              </h3>
              <p className="text-[11px] text-[#535C57] truncate">
                Choisis une vraie photo produit, colle avec Ctrl+V / ⌘V ou importe une image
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
          {/* 1. SUGGESTED PRODUCT PHOTOS GALLERY */}
          <div className="qc-card bg-white p-3.5 sm:p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-extrabold text-[#181C1A]">
                <Sparkles className="h-3.5 w-3.5 text-[#114B3C]" />
                Photos suggérées (produits réels)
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
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Chercher une photo (ex. Red Bull 250 ml, Lait Natrel 2 %, Beurre Lactantia…)"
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
            ) : candidates.length > 0 ? (
              <div className="grid grid-cols-3 sm:grid-cols-4 gap-2.5">
                {candidates.map((cand) => {
                  const isSelected = currentImageUrl === cand.imageUrl;
                  return (
                    <button
                      key={cand.imageUrl}
                      type="button"
                      onClick={() => {
                        onSelectImage(cand.imageUrl);
                        onClose();
                      }}
                      className={`group relative flex flex-col items-center rounded-xl border p-2 text-center transition cursor-pointer ${
                        isSelected
                          ? "border-[#114B3C] bg-[#F3FAF7] ring-2 ring-[#114B3C]/25"
                          : "border-[#E5DFD3] bg-white hover:border-[#114B3C]"
                      }`}
                    >
                      <div className="qc-keep-light flex h-20 w-full items-center justify-center rounded-lg bg-white p-1 overflow-hidden">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={cand.imageUrl}
                          alt={cand.label}
                          loading="lazy"
                          className="max-h-full max-w-full object-contain transition group-hover:scale-105"
                        />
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
              </div>
            ) : null}
          </div>

          {/* 2. PASTE (CTRL+V / ⌘V) OR UPLOAD / DRAG-AND-DROP */}
          <div className="qc-card bg-white p-3.5 sm:p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-extrabold text-[#181C1A]">
                <ClipboardPaste className="h-3.5 w-3.5 text-[#114B3C]" />
                Coller (Ctrl+V / ⌘V) ou Importer ta propre photo
              </div>
              <span className="rounded-full bg-[#E6F2EE] px-2 py-0.5 text-[10px] font-bold text-[#114B3C]">
                Compression auto
              </span>
            </div>

            <div
              onDragOver={(e) => {
                e.preventDefault();
                setDragOver(true);
              }}
              onDragLeave={() => setDragOver(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragOver(false);
                const file = e.dataTransfer.files?.[0];
                if (file && file.type.startsWith("image/")) {
                  void handleImageFile(file);
                }
              }}
              className={`rounded-xl border-2 border-dashed p-4 text-center transition ${
                dragOver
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
                  if (f) void handleImageFile(f);
                  if (fileInputRef.current) fileInputRef.current.value = "";
                }}
              />

              {pastedPreview ? (
                <div className="flex flex-col sm:flex-row items-center justify-center gap-4">
                  <div className="qc-keep-light h-24 w-24 rounded-xl border border-[#E5DFD3] bg-white p-1.5 flex items-center justify-center shrink-0">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={pastedPreview}
                      alt="Aperçu importé"
                      className="max-h-full max-w-full object-contain"
                    />
                  </div>
                  <div className="space-y-2 text-left">
                    <div className="text-xs font-extrabold text-[#181C1A]">
                      Aperçu prêt à enregistrer
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          onSelectImage(pastedPreview);
                          onClose();
                        }}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-[#114B3C] px-3.5 py-2 text-xs font-extrabold text-white hover:bg-[#0C392D] cursor-pointer"
                      >
                        <Check className="h-3.5 w-3.5" />
                        Utiliser cette image
                      </button>
                      <button
                        type="button"
                        onClick={() => setPastedPreview(null)}
                        className="rounded-xl border border-[#E5DFD3] bg-white px-3 py-2 text-xs font-bold text-[#535C57] cursor-pointer"
                      >
                        Annuler
                      </button>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="space-y-2">
                  <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-xl bg-white border border-[#E5DFD3] text-[#114B3C]">
                    <Upload className="h-5 w-5" />
                  </div>
                  <p className="text-xs font-bold text-[#181C1A]">
                    Fais <kbd className="rounded bg-white border border-[#D5CEC0] px-1.5 py-0.5 font-mono text-[10px]">Ctrl+V</kbd> /{" "}
                    <kbd className="rounded bg-white border border-[#D5CEC0] px-1.5 py-0.5 font-mono text-[10px]">⌘V</kbd>{" "}
                    pour coller une image copiée, glisse un fichier ici, ou :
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

            {/* Direct Image URL */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const clean = urlInput.trim();
                if (!clean) return;
                onSelectImage(clean);
                onClose();
              }}
              className="flex gap-2"
            >
              <div className="relative flex-1">
                <Link2 className="absolute left-3 top-2.5 h-3.5 w-3.5 text-[#7F8782]" />
                <input
                  type="url"
                  value={urlInput}
                  onChange={(e) => setUrlInput(e.target.value)}
                  placeholder="Ou colle une adresse d'image (https://…)"
                  className="w-full rounded-xl border border-[#D5CEC0] bg-[#FAF8F4] py-2 pl-8.5 pr-3 text-xs text-[#181C1A] focus:border-[#114B3C] focus:bg-white focus:outline-none"
                />
              </div>
              <button
                type="submit"
                disabled={!urlInput.trim()}
                className="rounded-xl border border-[#114B3C] bg-[#F3FAF7] px-3 py-2 text-xs font-extrabold text-[#114B3C] hover:bg-[#114B3C] hover:text-white transition cursor-pointer disabled:opacity-45 shrink-0"
              >
                Appliquer URL
              </button>
            </form>

            {feedback && (
              <p className="text-[11px] font-semibold text-[#114B3C] bg-[#F3FAF7] border border-[#B6DDD0] rounded-lg px-3 py-1.5">
                {feedback}
              </p>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#E5DFD3] bg-white px-4 sm:px-5 py-3 shrink-0">
          <button
            type="button"
            onClick={() => {
              onSelectImage(null);
              onClose();
            }}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#E5DFD3] bg-[#FAF8F4] px-3 py-1.5 text-xs font-bold text-[#535C57] hover:border-[#114B3C] hover:text-[#114B3C] cursor-pointer"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Photo automatique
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
    document.body
  );
}
