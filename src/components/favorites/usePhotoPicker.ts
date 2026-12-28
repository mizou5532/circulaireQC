"use client";

/**
 * Choix de la photo d'un favori, sans apparence : recherche, collage, glisser-déposer, fichier et
 * adresse. Partagé par la fenêtre des anciens styles et celle de Vitrine.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type DragEvent } from "react";
import type { ProductPhotoCandidate } from "@/app/api/product-image/route";
import { extractImgSrcFromHtml, isEmbeddedImage } from "@/lib/pasted-image";
import { normalizeSearchText } from "@/lib/pricing";
import { BUILTIN_STAPLE_PHOTOS, findBuiltInStaplePhoto } from "@/lib/staple-images";

export interface PhotoPickerProps {
  productLabel: string;
  initialQuery: string;
  currentImageUrl?: string | null;
  isLocked?: boolean;
  /** Photos des offres du moment, pour en garder une. */
  offerImageCandidates?: Array<{ url: string; label: string }>;
  onSelectImage: (imageUrl: string | null) => void;
  onClose: () => void;
}

/** Ce qui vient de se passer ; chaque style a ses propres mots. */
export type PhotoNotice = "reading" | "ready" | "ready-link" | "unreadable" | "none-found" | "search-failed";

/** Une image choisie devient une petite copie gardée dans le profil : son site d'origine peut disparaître. */
async function compressImageBlobToDataUrl(blob: Blob): Promise<string> {
  const objectUrl = URL.createObjectURL(blob);
  try {
    const img = await loadImage(objectUrl);
    const maxSide = 340;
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

    const webp = canvas.toDataURL("image/webp", 0.82);
    if (webp.startsWith("data:image/webp") && webp.length < 110_000) return webp;
    return canvas.toDataURL("image/jpeg", 0.82);
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error("Image illisible"));
    el.src = src;
  });
}

/** Copie l'image par notre relais protégé ; si le site refuse, on garde son adresse telle quelle. */
async function embedExternalImage(rawUrl: string): Promise<string> {
  const trimmed = rawUrl.trim();
  if (isEmbeddedImage(trimmed)) {
    if (trimmed.length <= 90_000 || trimmed.startsWith("data:image/svg")) return trimmed;
    try {
      return await compressImageBlobToDataUrl(await (await fetch(trimmed)).blob());
    } catch {
      return trimmed;
    }
  }
  if (/^https:\/\//i.test(trimmed)) {
    try {
      const res = await fetch(`/api/image-proxy?url=${encodeURIComponent(trimmed)}`);
      if (res.ok) {
        const blob = await res.blob();
        if (blob.size > 0) return await compressImageBlobToDataUrl(blob);
      }
    } catch {
      // Le relais ne répond pas : l'adresse directe sert de secours.
    }
  }
  return trimmed;
}

async function searchPhotos(query: string): Promise<ProductPhotoCandidate[]> {
  const res = await fetch(`/api/product-image?q=${encodeURIComponent(query)}&limit=12`);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return ((await res.json()) as { candidates?: ProductPhotoCandidate[] }).candidates ?? [];
}

export function usePhotoPicker({ productLabel, initialQuery, currentImageUrl, onSelectImage, onClose }: PhotoPickerProps) {
  const firstQuery = (productLabel || initialQuery).trim();
  const [searchQuery, setSearchQuery] = useState(productLabel || initialQuery);
  const [candidates, setCandidates] = useState<ProductPhotoCandidate[]>([]);
  const [loading, setLoading] = useState(firstQuery.length >= 2);
  const [savingUrl, setSavingUrl] = useState<string | null>(null);
  const [showAllBuiltIn, setShowAllBuiltIn] = useState(false);
  const [urlInput, setUrlInput] = useState(currentImageUrl?.startsWith("http") ? currentImageUrl : "");
  const [preview, setPreview] = useState<string | null>(null);
  const [notice, setNotice] = useState<PhotoNotice | null>(null);
  const [dragOver, setDragOver] = useState(false);
  /** Fenêtre fermée pendant une copie : la photo ne change pas dans le dos de la personne. */
  const openRef = useRef(true);
  /** Seule la dernière recherche a le droit d'afficher ses photos. */
  const searchRef = useRef(0);

  useEffect(() => {
    openRef.current = true;
    return () => {
      openRef.current = false;
    };
  }, []);

  const builtInChoices = useMemo(() => {
    const norm = normalizeSearchText(`${productLabel} ${initialQuery}`);
    const best = findBuiltInStaplePhoto(`${productLabel} ${initialQuery}`);
    const rest = BUILTIN_STAPLE_PHOTOS.filter((p) => p.id !== best?.id);
    const ranked = [...(best ? [best] : []), ...rest.sort((a, b) => Number(b.keywords.test(norm)) - Number(a.keywords.test(norm)))];
    return showAllBuiltIn ? ranked : ranked.slice(0, 8);
  }, [productLabel, initialQuery, showAllBuiltIn]);

  const choose = useCallback(
    (url: string | null) => {
      onSelectImage(url);
      onClose();
    },
    [onSelectImage, onClose]
  );

  /** Photo déjà affichée dans la fenêtre : on la copie, puis on la garde. */
  const commitChosenUrl = useCallback(
    async (rawUrl: string) => {
      setSavingUrl(rawUrl);
      setNotice(null);
      const kept = await embedExternalImage(rawUrl);
      if (openRef.current) choose(kept);
    },
    [choose]
  );

  /** Image venue d'ailleurs : on la montre d'abord, la personne décide ensuite. */
  const previewUrl = useCallback(async (rawSrc: string) => {
    setNotice("reading");
    const src = rawSrc.trim().replace(/^http:\/\//i, "https://");
    const embedded = await embedExternalImage(src);
    const readable = await loadImage(embedded).then(
      () => true,
      () => false
    );
    if (!openRef.current) return;
    if (!readable) {
      setNotice("unreadable");
      return;
    }
    if (src.startsWith("http")) setUrlInput(src);
    setPreview(embedded);
    setNotice(isEmbeddedImage(embedded) ? "ready" : "ready-link");
  }, []);

  const previewFile = useCallback(async (file: Blob) => {
    setNotice("reading");
    try {
      const dataUrl = await compressImageBlobToDataUrl(file);
      setPreview(dataUrl);
      setNotice("ready");
    } catch {
      setNotice("unreadable");
    }
  }, []);

  const cancelPreview = useCallback(() => {
    setPreview(null);
    setNotice(null);
  }, []);

  const runPhotoSearch = useCallback(async (q: string) => {
    const trimmed = q.trim();
    if (trimmed.length < 2) return;
    const turn = ++searchRef.current;
    setLoading(true);
    setNotice(null);
    const found = await searchPhotos(trimmed).catch(() => null);
    if (turn !== searchRef.current) return;
    setCandidates(found ?? []);
    setNotice(found === null ? "search-failed" : found.length === 0 ? "none-found" : null);
    setLoading(false);
  }, []);

  useEffect(() => {
    if (firstQuery.length < 2) return;
    const turn = ++searchRef.current;
    void searchPhotos(firstQuery)
      .catch(() => [])
      .then((found) => {
        if (turn !== searchRef.current) return;
        setCandidates(found);
        setLoading(false);
      });
  }, [firstQuery]);

  // Coller marche partout dans la fenêtre : une image copiée, un bout de page Web ou une adresse.
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const image = Array.from(e.clipboardData?.items ?? [])
        .find((item) => item.type.startsWith("image/"))
        ?.getAsFile();
      if (image) {
        e.preventDefault();
        void previewFile(image);
        return;
      }
      const htmlImg = extractImgSrcFromHtml(e.clipboardData?.getData("text/html") ?? "");
      if (htmlImg) {
        e.preventDefault();
        void previewUrl(htmlImg);
        return;
      }
      const field = document.activeElement;
      if (field instanceof HTMLInputElement && field.dataset.photoSearch === "true") return;
      const text = e.clipboardData?.getData("text")?.trim() ?? "";
      if (isEmbeddedImage(text) || /^https?:\/\//i.test(text)) {
        e.preventDefault();
        void previewUrl(text);
      }
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, [previewFile, previewUrl]);

  const dropZone = {
    onDragOver: (e: DragEvent) => {
      e.preventDefault();
      setDragOver(true);
    },
    onDragLeave: () => setDragOver(false),
    onDrop: (e: DragEvent) => {
      e.preventDefault();
      setDragOver(false);
      const file = e.dataTransfer.files?.[0];
      if (file?.type.startsWith("image/")) {
        void previewFile(file);
        return;
      }
      const htmlImg = extractImgSrcFromHtml(e.dataTransfer.getData("text/html"));
      if (htmlImg) void previewUrl(htmlImg);
    },
  };

  return {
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
  };
}
