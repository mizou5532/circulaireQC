"use client";

/** L'image du code à montrer à la caisse : code-barres dessiné sur place, ou code QR. */
import { useEffect, useMemo, useState } from "react";
import QRCode from "qrcode";
import { generateBarcodeSvg } from "@/lib/barcode-svg";
import type { LoyaltyWalletCard } from "@/lib/types";

export type CardCode = { kind: "barcode"; src: string; formatUsed: string } | { kind: "qr"; src: string | null };

/** `null` : aucune carte, ou un numéro qui ne va pas avec ce format. */
export function useCardCode(card: Pick<LoyaltyWalletCard, "cardNumber" | "barcodeFormat"> | null): CardCode | null {
  const number = card?.cardNumber.trim() ?? "";
  const format = card?.barcodeFormat;
  const [qr, setQr] = useState<{ number: string; url: string } | null>(null);

  useEffect(() => {
    if (format !== "QR" || !number) return;
    let over = false;
    QRCode.toDataURL(number, { width: 320, margin: 2, color: { dark: "#000000", light: "#FFFFFF" } }).then(
      (url) => {
        if (!over) setQr({ number, url });
      },
      () => undefined
    );
    return () => {
      over = true;
    };
  }, [number, format]);

  return useMemo(() => {
    if (!format || !number) return null;
    if (format === "QR") return { kind: "qr", src: qr?.number === number ? qr.url : null };
    try {
      const made = generateBarcodeSvg(number, format, 110);
      return { kind: "barcode", src: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(made.svg)}`, formatUsed: made.formatUsed };
    } catch {
      return null;
    }
  }, [number, format, qr]);
}
