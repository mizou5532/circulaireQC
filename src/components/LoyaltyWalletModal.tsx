"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import QRCode from "qrcode";
import {
  ArrowLeft,
  Camera,
  CameraOff,
  CreditCard,
  Plus,
  QrCode,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import { formatCardNumberDisplay, generateBarcodeSvg } from "@/lib/barcode-svg";
import type { LoyaltyWalletCard, LoyaltyWalletProgramId } from "@/lib/types";

interface LoyaltyWalletModalProps {
  open: boolean;
  cards: LoyaltyWalletCard[];
  onClose: () => void;
  onAddCard: (card: LoyaltyWalletCard) => void;
  onDeleteCard: (cardId: string) => void;
  /** V3.5 (P1-17) : n'affirmer « synchronisé » que si un autre appareil est réellement lié. */
  syncLinked?: boolean;
}

interface ProgramPreset {
  id: LoyaltyWalletProgramId;
  label: string;
  banners: string;
  color: string;
  defaultFormat: "CODE128" | "EAN13" | "QR";
  emoji: string;
}

const QC_PROGRAM_PRESETS: readonly ProgramPreset[] = [
  {
    id: "pc_optimum",
    label: "PC Optimum",
    banners: "Maxi · Provigo · Pharmaprix",
    color: "#181C1A",
    defaultFormat: "CODE128",
    emoji: "🛒",
  },
  {
    id: "scene_plus",
    label: "Scène+",
    banners: "IGA · Rachelle Béry · Tradition",
    color: "#0F5132",
    defaultFormat: "CODE128",
    emoji: "🧺",
  },
  {
    id: "moi",
    label: "Programme Moi",
    banners: "Metro · Super C · Jean Coutu · Adonis",
    color: "#B91C1C",
    defaultFormat: "CODE128",
    emoji: "🔥",
  },
  {
    id: "costco",
    label: "Costco",
    banners: "Entrepôt Costco Québec",
    color: "#005DAA",
    defaultFormat: "CODE128",
    emoji: "📦",
  },
  {
    id: "jean_coutu",
    label: "Jean Coutu",
    banners: "Pharmacie Jean Coutu",
    color: "#00698F",
    defaultFormat: "CODE128",
    emoji: "💊",
  },
  {
    id: "adonis",
    label: "Adonis",
    banners: "Marché Adonis",
    color: "#0F6A4A",
    defaultFormat: "CODE128",
    emoji: "🌙",
  },
  {
    id: "air_miles",
    label: "AIR MILES",
    banners: "Partenaires Québec",
    color: "#1D5D9B",
    defaultFormat: "CODE128",
    emoji: "✈️",
  },
  {
    id: "custom",
    label: "Autre carte",
    banners: "Carte magasin personnalisée",
    color: "#6B4E71",
    defaultFormat: "CODE128",
    emoji: "💳",
  },
];

function getPresetById(id: LoyaltyWalletProgramId): ProgramPreset {
  return QC_PROGRAM_PRESETS.find((p) => p.id === id) ?? QC_PROGRAM_PRESETS[QC_PROGRAM_PRESETS.length - 1];
}

export function LoyaltyWalletModal({
  open,
  cards,
  onClose,
  onAddCard,
  onDeleteCard,
  syncLinked = false,
}: LoyaltyWalletModalProps) {
  const [selectedCardId, setSelectedCardId] = useState<string | null>(null);
  const [showAddForm, setShowAddForm] = useState(false);

  // Add card form state
  const [programId, setProgramId] = useState<LoyaltyWalletProgramId>("pc_optimum");
  const [label, setLabel] = useState("PC Optimum");
  const [cardNumber, setCardNumber] = useState("");
  const [barcodeFormat, setBarcodeFormat] = useState<"CODE128" | "EAN13" | "QR">("CODE128");
  const [color, setColor] = useState("#181C1A");

  // Camera scan state for physical card addition
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);

  // QR data URL cache for cards displayed in QR format
  const [qrState, setQrState] = useState<{ key: string; url: string }>({ key: "", url: "" });

  const stopCamera = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setCameraActive(false);
  }, []);

  const handleClose = useCallback(() => {
    stopCamera();
    setSelectedCardId(null);
    setShowAddForm(false);
    onClose();
  }, [stopCamera, onClose]);

  const activeCard = useMemo(
    () => (selectedCardId ? cards.find((c) => c.id === selectedCardId) ?? null : null),
    [cards, selectedCardId]
  );

  // Generate QR data URL asynchronously when an active card uses QR format
  useEffect(() => {
    if (!open || !activeCard || activeCard.barcodeFormat !== "QR") return;
    const key = `${activeCard.id}:${activeCard.cardNumber}`;
    let cancelled = false;

    QRCode.toDataURL(activeCard.cardNumber.trim(), {
      width: 320,
      margin: 2,
      color: { dark: "#000000", light: "#FFFFFF" },
    })
      .then((url) => {
        if (!cancelled) setQrState({ key, url });
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, [open, activeCard]);

  // Escape key handling
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (selectedCardId) setSelectedCardId(null);
        else handleClose();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, selectedCardId, handleClose]);

  const startCameraScan = useCallback(async () => {
    setCameraError(null);
    if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      setCameraError("Caméra non accessible sur cet appareil. Entre le numéro de carte ci-dessous.");
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "environment" },
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }
      setCameraActive(true);
    } catch {
      setCameraError("Permission caméra refusée ou indisponible. Saisis le numéro manuellement.");
    }
  }, []);

  // Poll BarcodeDetector while scanning physical loyalty card
  useEffect(() => {
    if (!cameraActive || !open) return;
    const win = window as unknown as {
      BarcodeDetector?: new (opts: { formats: string[] }) => {
        detect: (el: HTMLVideoElement) => Promise<Array<{ rawValue?: string; format?: string }>>;
      };
    };
    if (!win.BarcodeDetector) return;

    const detector = new win.BarcodeDetector({
      formats: ["code_128", "ean_13", "ean_8", "upc_a", "code_39", "qr_code"],
    });
    let active = true;

    const tick = async () => {
      if (!active || !videoRef.current) return;
      try {
        const hits = await detector.detect(videoRef.current);
        const found = hits.find((h) => h.rawValue && h.rawValue.trim().length >= 4);
        if (found?.rawValue) {
          setCardNumber(found.rawValue.trim());
          if (found.format === "qr_code") setBarcodeFormat("QR");
          else if (found.format === "ean_13") setBarcodeFormat("EAN13");
          else setBarcodeFormat("CODE128");
          stopCamera();
          return;
        }
      } catch {
        // ignore single frame error
      }
      if (active) setTimeout(tick, 320);
    };

    const timer = setTimeout(tick, 350);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [cameraActive, open, stopCamera]);

  useEffect(() => {
    return () => {
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
      }
    };
  }, []);

  const barcodeSvgDataUrl = useMemo(() => {
    if (!activeCard || activeCard.barcodeFormat === "QR") return null;
    try {
      const res = generateBarcodeSvg(activeCard.cardNumber, activeCard.barcodeFormat, 110);
      return {
        dataUrl: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(res.svg)}`,
        formatUsed: res.formatUsed,
        encodedValue: res.encodedValue,
      };
    } catch {
      return null;
    }
  }, [activeCard]);

  if (!open || typeof document === "undefined") return null;
  const portalTarget = document.fullscreenElement ?? document.body;

  const selectPreset = (preset: ProgramPreset) => {
    setProgramId(preset.id);
    setLabel(preset.label);
    setColor(preset.color);
    setBarcodeFormat(preset.defaultFormat);
  };

  const handleSubmitCard = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanNum = cardNumber.replace(/\s+/g, "").trim();
    const cleanLabel = label.trim() || getPresetById(programId).label;
    if (cleanNum.length < 4) return;

    const newCard: LoyaltyWalletCard = {
      id: `lc-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      programId,
      label: cleanLabel,
      cardNumber: cleanNum,
      barcodeFormat,
      color,
      createdAt: new Date().toISOString(),
    };
    onAddCard(newCard);
    stopCamera();
    setCardNumber("");
    setShowAddForm(false);
    setSelectedCardId(newCard.id);
  };

  // FULLSCREEN BRIGHT CASHIER SCANNER VIEW when a card is tapped
  if (activeCard) {
    const preset = getPresetById(activeCard.programId);
    const activeQrKey = `${activeCard.id}:${activeCard.cardNumber}`;
    const qrDataUrl = qrState.key === activeQrKey ? qrState.url : null;

    return createPortal(
      <div
        className="qc-keep-light fixed inset-0 z-[75] flex flex-col bg-white text-[#181C1A]"
        role="dialog"
        aria-modal="true"
        aria-label={`Carte ${activeCard.label} à scanner`}
      >
        {/* Top Colored Brand Header */}
        <div
          className="flex items-center justify-between px-4 py-3.5 text-white shadow-sm"
          style={{ backgroundColor: activeCard.color }}
        >
          <button
            type="button"
            onClick={() => setSelectedCardId(null)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-white/15 px-3 py-1.5 text-xs font-bold text-white hover:bg-white/25 cursor-pointer"
          >
            <ArrowLeft className="h-4 w-4" />
            Mes cartes
          </button>

          <div className="text-center min-w-0 px-2">
            <div className="text-sm sm:text-base font-extrabold truncate">
              {preset.emoji} {activeCard.label}
            </div>
            <div className="text-[10px] text-white/80">
              Prête à scanner à la caisse (luminosité max conseillée)
            </div>
          </div>

          <button
            type="button"
            onClick={handleClose}
            className="rounded-xl bg-white/15 p-2 text-white hover:bg-white/25 cursor-pointer"
            aria-label="Fermer le portefeuille"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Pure White High-Contrast Barcode Stage (Optimized for 360px+ mobile screens!) */}
        <div className="flex-1 flex flex-col items-center justify-center bg-white px-4 py-6 gap-5">
          <div className="w-full max-w-md rounded-2xl border-2 border-[#E5DFD3] bg-white p-5 sm:p-7 shadow-sm flex flex-col items-center gap-4">
            <div className="text-xs font-extrabold uppercase tracking-widest text-[#7F8782]">
              {activeCard.barcodeFormat === "QR"
                ? "Code QR Fidélité"
                : `Code-barres ${barcodeSvgDataUrl?.formatUsed ?? activeCard.barcodeFormat}`}
            </div>

            {activeCard.barcodeFormat === "QR" ? (
              qrDataUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  loading="lazy"
                  decoding="async"
                  src={qrDataUrl}
                  alt={`Code QR ${activeCard.label}`}
                  className="h-56 w-56 object-contain bg-white"
                />
              ) : (
                <div className="flex h-56 w-56 items-center justify-center rounded-xl bg-[#FAF8F4] text-xs text-[#7F8782]">
                  Génération du code QR…
                </div>
              )
            ) : barcodeSvgDataUrl ? (
              <div className="w-full bg-white py-2">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  loading="lazy"
                  decoding="async"
                  src={barcodeSvgDataUrl.dataUrl}
                  alt={`Code-barres ${activeCard.label}`}
                  className="w-full h-28 sm:h-36 object-fill bg-white"
                />
              </div>
            ) : (
              <div className="text-xs font-semibold text-[#D94E28]">
                Numéro incompatible avec ce format — essaie Code 128 ou QR.
              </div>
            )}

            {/* Human-readable spaced card number directly under the barcode */}
            <div className="font-mono text-lg sm:text-2xl font-black tracking-wider text-[#181C1A] text-center break-all select-all">
              {formatCardNumberDisplay(activeCard.cardNumber)}
            </div>
          </div>

          {/* Quick Card Switcher Pills at Checkout */}
          {cards.length > 1 && (
            <div className="flex flex-wrap items-center justify-center gap-1.5 max-w-md">
              {cards.map((c) => {
                const isCurrent = c.id === activeCard.id;
                return (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => setSelectedCardId(c.id)}
                    style={
                      isCurrent
                        ? { backgroundColor: c.color, borderColor: c.color }
                        : undefined
                    }
                    className={`rounded-full border px-3 py-1.5 text-xs font-bold transition cursor-pointer ${
                      isCurrent
                        ? "text-white shadow-xs"
                        : "border-[#E5DFD3] bg-[#FAF8F4] text-[#181C1A] hover:bg-[#EFEAE0]"
                    }`}
                  >
                    {getPresetById(c.programId).emoji} {c.label}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <div className="border-t border-[#E5DFD3] bg-[#F7F5F0] p-4 flex justify-center">
          <button
            type="button"
            onClick={handleClose}
            className="w-full max-w-sm rounded-xl bg-[#114B3C] py-3 text-sm font-extrabold text-white hover:bg-[#0C392D] cursor-pointer"
          >
            Terminé — retour à ma liste
          </button>
        </div>
      </div>,
      portalTarget
    );
  }

  return createPortal(
    <div
      className="fixed inset-0 z-[70] flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-[2px] p-0 sm:p-4"
      onClick={handleClose}
      role="dialog"
      aria-modal="true"
      aria-label="Portefeuille de cartes de fidélité QC"
    >
      <div
        className="w-full max-w-xl max-h-[92vh] overflow-y-auto rounded-t-2xl sm:rounded-2xl bg-[#F7F5F0] border border-[#E5DFD3] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Modal Header */}
        <div className="flex items-center justify-between bg-[#114B3C] px-5 py-4 text-white">
          <div className="flex items-center gap-2.5">
            <CreditCard className="h-5 w-5 text-[#A7E5CE]" />
            <div>
              <h2 className="font-extrabold text-sm sm:text-base">
                Portefeuille de cartes de fidélité QC
              </h2>
              <p className="text-[11px] text-[#C6EBDD]">
                Toujours à portée de pouce à la caisse · {syncLinked ? "Synchronisé sur tes appareils liés ✓" : "Enregistré dans ton profil (lie ton téléphone dans Réglages → Synchro)"}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleClose}
            className="rounded-lg bg-white/15 p-1.5 text-white hover:bg-white/25 cursor-pointer"
            aria-label="Fermer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="p-4 sm:p-5 space-y-4">
          {/* Saved Wallet Cards Stack */}
          {cards.length > 0 && !showAddForm && (
            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-extrabold uppercase tracking-wider text-[#535C57]">
                  Tes cartes ({cards.length}) — touche pour scanner à la caisse
                </span>
                <button
                  type="button"
                  onClick={() => setShowAddForm(true)}
                  className="inline-flex items-center gap-1 rounded-xl bg-[#114B3C] px-3 py-1.5 text-xs font-bold text-white hover:bg-[#0C392D] cursor-pointer"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Ajouter
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {cards.map((card) => {
                  const preset = getPresetById(card.programId);
                  return (
                    <div
                      key={card.id}
                      onClick={() => setSelectedCardId(card.id)}
                      style={{ backgroundColor: card.color }}
                      className="group relative rounded-2xl p-4 text-white shadow-md hover:shadow-lg hover:scale-[1.01] transition cursor-pointer flex flex-col justify-between min-h-[124px]"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="text-sm font-extrabold flex items-center gap-1.5 truncate">
                            <span>{preset.emoji}</span>
                            <span className="truncate">{card.label}</span>
                          </div>
                          <div className="text-[10px] text-white/75 truncate mt-0.5">
                            {preset.banners}
                          </div>
                        </div>
                        <button
                          aria-label="Supprimer cette carte"
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onDeleteCard(card.id);
                          }}
                          className="rounded-lg bg-black/20 p-1.5 text-white/75 hover:bg-black/40 hover:text-white cursor-pointer"
                          title="Supprimer cette carte"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>

                      <div className="pt-4 flex items-end justify-between gap-2">
                        <div className="font-mono text-xs font-bold tracking-wider text-white/95 truncate">
                          {formatCardNumberDisplay(card.cardNumber)}
                        </div>
                        <span className="inline-flex items-center gap-1 rounded-full bg-white/20 px-2 py-0.5 text-[10px] font-extrabold shrink-0">
                          <QrCode className="h-3 w-3" />
                          Afficher
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Empty state */}
          {cards.length === 0 && !showAddForm && (
            <div className="qc-card bg-white p-6 text-center space-y-3">
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-[#E6F2EE] text-[#114B3C]">
                <CreditCard className="h-6 w-6" />
              </div>
              <div>
                <h3 className="text-sm sm:text-base font-extrabold text-[#181C1A]">
                  Toutes tes cartes QC dans un seul portefeuille
                </h3>
                <p className="text-xs text-[#535C57] mt-1 max-w-sm mx-auto">
                  Ajoute tes cartes PC Optimum, Scène+, Moi, Costco, Jean Coutu ou Adonis pour les
                  afficher en plein écran ultra-lumineux à la caisse sans changer d&apos;appli.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowAddForm(true)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#114B3C] px-4 py-2.5 text-xs font-extrabold text-white hover:bg-[#0C392D] cursor-pointer"
              >
                <Plus className="h-4 w-4" />
                Ajouter ma première carte
              </button>
            </div>
          )}

          {/* Add New Loyalty Card Form (Manual OR Camera Barcode Scan) */}
          {showAddForm && (
            <form
              onSubmit={handleSubmitCard}
              className="qc-card bg-white p-4 sm:p-5 space-y-4"
            >
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-extrabold text-[#181C1A] flex items-center gap-1.5">
                  <Sparkles className="h-4 w-4 text-[#114B3C]" />
                  Nouvelle carte de fidélité
                </h3>
                {cards.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      stopCamera();
                      setShowAddForm(false);
                    }}
                    className="text-xs font-bold text-[#535C57] hover:text-[#181C1A] cursor-pointer"
                  >
                    Annuler
                  </button>
                )}
              </div>

              {/* Program Presets */}
              <div className="space-y-1.5">
                <div className="text-[11px] font-bold text-[#535C57]">
                  1. Choisis ton programme QC :
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                  {QC_PROGRAM_PRESETS.map((p) => {
                    const active = programId === p.id;
                    return (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => selectPreset(p)}
                        style={
                          active
                            ? { backgroundColor: p.color, borderColor: p.color }
                            : undefined
                        }
                        className={`rounded-xl border px-2.5 py-2 text-left text-xs font-bold transition cursor-pointer ${
                          active
                            ? "text-white shadow-xs"
                            : "border-[#E5DFD3] bg-[#FAF8F4] text-[#181C1A] hover:border-[#114B3C]"
                        }`}
                      >
                        <div className="truncate">
                          {p.emoji} {p.label}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Camera Scanner for physical card */}
              <div className="rounded-xl border border-[#E5DFD3] bg-[#FAF8F4] p-3 space-y-2">
                <video
                  ref={videoRef}
                  playsInline
                  muted
                  className={`w-full h-40 rounded-lg object-cover bg-black ${
                    cameraActive ? "block" : "hidden"
                  }`}
                />
                {cameraActive ? (
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-semibold text-[#114B3C]">
                      Pointe le code-barres de ta carte physique…
                    </span>
                    <button
                      type="button"
                      onClick={stopCamera}
                      className="inline-flex items-center gap-1 rounded-lg bg-[#181C1A] px-2.5 py-1 text-xs font-bold text-white cursor-pointer"
                    >
                      <CameraOff className="h-3.5 w-3.5" />
                      Arrêter
                    </button>
                  </div>
                ) : (
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-[#535C57]">
                      2. Scanne ta carte physique ou tape son numéro :
                    </span>
                    <button
                      type="button"
                      onClick={() => void startCameraScan()}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[#114B3C] px-3 py-1.5 text-xs font-bold text-white hover:bg-[#0C392D] cursor-pointer"
                    >
                      <Camera className="h-3.5 w-3.5" />
                      Scanner par caméra
                    </button>
                  </div>
                )}
                {cameraError && <p className="text-[11px] text-[#D94E28]">{cameraError}</p>}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-[#535C57] mb-1">
                    Nom affiché
                  </label>
                  <input
                    type="text"
                    autoComplete="off"
                    data-lpignore="true"
                    data-1p-ignore="true"
                    data-form-type="other"
                    value={label}
                    onChange={(e) => setLabel(e.target.value)}
                    placeholder="ex. Ma carte points épicerie"
                    className="w-full rounded-xl border border-[#D5CEC0] bg-[#FAF8F4] px-3 py-2 text-xs sm:text-sm font-semibold focus:border-[#114B3C] focus:bg-white focus:outline-none"
                    required
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-[#535C57] mb-1">
                    Format du code-barres
                  </label>
                  <select
                    value={barcodeFormat}
                    onChange={(e) =>
                      setBarcodeFormat(e.target.value as "CODE128" | "EAN13" | "QR")
                    }
                    className="w-full rounded-xl border border-[#D5CEC0] bg-[#FAF8F4] px-3 py-2 text-xs sm:text-sm font-semibold focus:border-[#114B3C] focus:bg-white focus:outline-none"
                  >
                    <option value="CODE128">Code 128 (Standard fidélité)</option>
                    <option value="EAN13">EAN-13 (13 chiffres)</option>
                    <option value="QR">Code QR</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-bold text-[#535C57] mb-1">
                  Code-barres fidélité (affichage visuel uniquement — jamais de NIP ni carte bancaire)
                </label>
                <input
                  type="text"
                  inputMode="numeric"
                  autoComplete="off"
                  data-lpignore="true"
                  data-1p-ignore="true"
                  data-form-type="other"
                  value={cardNumber}
                  onChange={(e) => setCardNumber(e.target.value)}
                  placeholder="ex. 4006381333931 (chiffres sous le code-barres)"
                  className="w-full rounded-xl border border-[#D5CEC0] bg-[#FAF8F4] px-3 py-2.5 font-mono text-sm font-bold tracking-wider focus:border-[#114B3C] focus:bg-white focus:outline-none"
                  required
                />
                <p className="mt-1 text-[10px] text-[#7F8782]">
                  Outil local d&apos;affichage de code-barres à la caisse · Non affilié aux programmes de fidélité · Aucun mot de passe ni donnée de paiement.
                </p>
              </div>

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="submit"
                  disabled={cardNumber.replace(/\s+/g, "").length < 4}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#114B3C] px-5 py-2.5 text-xs sm:text-sm font-extrabold text-white hover:bg-[#0C392D] disabled:opacity-45 cursor-pointer"
                >
                  <Plus className="h-4 w-4" />
                  Enregistrer et générer le code-barres
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>,
    portalTarget
  );
}
