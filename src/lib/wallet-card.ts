/** Carte de fidélité : du code lu par la caméra, ou écrit à la main, au code à montrer à la caisse. */
import { sanitizeCardNumber } from "./barcode-svg";
import type { LoyaltyWalletCard } from "./types";

export type CardFormat = LoyaltyWalletCard["barcodeFormat"];

export const MIN_CARD_NUMBER = 4;

/** Un numéro trop court n'est pas une carte. */
export function isCardNumber(raw: string): boolean {
  return sanitizeCardNumber(raw).length >= MIN_CARD_NUMBER;
}

/** Un code-barres ne sait écrire que les chiffres, les lettres sans accent et la ponctuation simple ; un code QR prend tout. */
export function fitsFormat(raw: string, format: CardFormat): boolean {
  return format === "QR" || /^[\x20-\x7e]*$/.test(sanitizeCardNumber(raw));
}

/** Les deux lecteurs nomment les formats autrement (« ean_13 », « EAN13 », « EAN-13 »). */
export function cardFromScan(rawValue: string | undefined, format: string | undefined): { number: string; format: CardFormat } | null {
  const number = rawValue?.trim() ?? "";
  if (!isCardNumber(number)) return null;
  const kind = (format ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");
  if (kind === "qrcode") return { number, format: "QR" };
  if (kind === "ean13") return { number, format: "EAN13" };
  // Un code UPC-A est un EAN-13 qui commence par zéro : les barres sont identiques.
  if (kind === "upca" && /^\d{12}$/.test(number)) return { number: `0${number}`, format: "EAN13" };
  return { number, format: "CODE128" };
}
