"use client";

import { useEffect } from "react";
import { createPortal } from "react-dom";
import { Calendar, ShieldCheck, Store, X } from "lucide-react";
import { convertWeightBadgeText } from "@/lib/pricing";
import type { WeightDisplayUnit } from "@/lib/types";

export interface PriceMatchProofData {
  name: string;
  merchant: string;
  price: number | null;
  priceDisplay: string;
  cutoutImageUrl: string | null;
  validFrom: string | null;
  validTo: string | null;
  saleStory: string | null;
  unitBadge: string | null;
  /** Article de Ma liste d'où vient la preuve : Vitrine peut alors passer aux autres preuves. */
  listItemId?: string;
}

interface PriceMatchSheetProps {
  proof: PriceMatchProofData | null;
  targetStore: string;
  weightUnit?: WeightDisplayUnit;
  onClose: () => void;
}

function fmt(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleDateString("fr-CA", {
    weekday: "short",
    day: "numeric",
    month: "long",
  });
}

export function PriceMatchSheet({
  proof,
  targetStore,
  weightUnit = "100g",
  onClose,
}: PriceMatchSheetProps) {
  useEffect(() => {
    if (!proof) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [proof, onClose]);

  if (!proof || typeof document === "undefined") return null;

  const portalTarget = document.fullscreenElement ?? document.body;
  const formattedUnitBadge = convertWeightBadgeText(proof.unitBadge, weightUnit);

  return createPortal(
    <div
      className="qc-keep-light fixed inset-0 z-[70] flex flex-col bg-white text-[#181C1A]"
      role="dialog"
      aria-modal="true"
      aria-label="Preuve circulaire Imbattable"
    >
      {/* High-contrast cashier header */}
      <div className="flex items-center justify-between bg-[#114B3C] px-4 py-3.5 text-white">
        <div className="flex items-center gap-2">
          <ShieldCheck className="h-5 w-5 text-[#A7E5CE]" />
          <div>
            <div className="text-xs uppercase tracking-wider text-[#C6EBDD] font-semibold">
              Mode Imbattable (Price Match)
            </div>
            <div className="text-sm font-bold">
              Preuve à présenter à la caisse ({targetStore})
            </div>
          </div>
        </div>
        <button
          onClick={onClose}
          className="rounded-xl bg-white/15 p-2 text-white hover:bg-white/25 cursor-pointer"
          aria-label="Fermer la preuve plein écran"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      {/* Centered bright cashier-readable flyer clipping */}
      <div className="flex-1 overflow-y-auto flex flex-col items-center justify-center p-6 text-center max-w-xl mx-auto w-full gap-5">
        <div className="inline-flex items-center gap-2 rounded-full bg-[#EFEAE0] px-4 py-1.5 text-sm font-extrabold text-[#181C1A]">
          <Store className="h-4 w-4 text-[#114B3C]" />
          Circulaire concurrent : {proof.merchant}
        </div>

        <div className="w-full max-w-sm aspect-square rounded-2xl border-2 border-[#E5DFD3] bg-[#FAF8F4] p-4 flex items-center justify-center shadow-sm">
          {proof.cutoutImageUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              loading="lazy"
              decoding="async"
              src={proof.cutoutImageUrl}
              alt={proof.name}
              className="max-h-full max-w-full object-contain"
            />
          ) : (
            <span className="text-sm text-[#7F8782]">Image du circulaire non disponible</span>
          )}
        </div>

        <div className="space-y-1">
          <div className="text-5xl font-black font-mono text-[#D94E28] tabular-nums tracking-tight">
            {proof.priceDisplay}
          </div>
          {formattedUnitBadge && (
            <div className="text-sm font-mono font-semibold text-[#114B3C]">
              {formattedUnitBadge}
            </div>
          )}
        </div>

        <h2 className="text-xl font-extrabold text-[#181C1A] leading-snug">{proof.name}</h2>

        {proof.saleStory && (
          <p className="text-sm font-medium text-[#535C57] bg-[#F7F5F0] px-3 py-1.5 rounded-lg">
            {proof.saleStory}
          </p>
        )}

        {(proof.validFrom || proof.validTo) && (
          <div className="inline-flex items-center gap-2 rounded-xl bg-[#E6F2EE] border border-[#B6DDD0] px-4 py-2.5 text-sm font-bold text-[#114B3C]">
            <Calendar className="h-4 w-4 shrink-0" />
            <span>
              Valide {proof.validFrom ? `du ${fmt(proof.validFrom)}` : ""}{" "}
              {proof.validTo ? `au ${fmt(proof.validTo)}` : ""}
            </span>
          </div>
        )}
      </div>

      <div className="border-t border-[#E5DFD3] p-4 bg-[#F7F5F0] flex justify-center">
        <button
          onClick={onClose}
          className="w-full max-w-sm rounded-xl bg-[#114B3C] py-3 text-sm font-bold text-white hover:bg-[#0C392D] cursor-pointer"
        >
          Retour à ma liste d&apos;épicerie
        </button>
      </div>
    </div>,
    portalTarget
  );
}
