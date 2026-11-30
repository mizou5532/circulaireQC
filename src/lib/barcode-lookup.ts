import type { FlyerItem } from "./types";

/**
 * V3.5 (P0-1) — Normalisation défensive de la réponse `/api/barcode/[code]`.
 * Garantit TOUJOURS un tableau `offers` (même sur `{ error }`, `null`, HTML d'erreur
 * ou JSON inattendu) afin que `BarcodeScannerModal` ne plante jamais l'application.
 */
export interface BarcodeLookupResult {
  found: boolean;
  code: string;
  error?: string;
  searchQueryUsed?: string;
  product?: {
    name: string;
    brand: string;
    quantity: string;
    imageUrl: string | null;
    isHalalLabeled: boolean;
  };
  offers: FlyerItem[];
}

export function normalizeBarcodeLookupResult(data: unknown, code: string): BarcodeLookupResult {
  const raw = (data && typeof data === "object" ? data : {}) as Record<string, unknown>;
  const offers = Array.isArray(raw.offers)
    ? (raw.offers as unknown[]).filter(
        (o): o is FlyerItem =>
          !!o && typeof o === "object" && typeof (o as FlyerItem).name === "string"
      )
    : [];

  const p = raw.product as Record<string, unknown> | undefined;
  const product =
    p && typeof p === "object" && typeof p.name === "string"
      ? {
          name: String(p.name),
          brand: typeof p.brand === "string" ? p.brand : "",
          quantity: typeof p.quantity === "string" ? p.quantity : "",
          imageUrl: typeof p.imageUrl === "string" ? p.imageUrl : null,
          isHalalLabeled: p.isHalalLabeled === true,
        }
      : undefined;

  const error =
    typeof raw.error === "string" && raw.error.trim()
      ? raw.error
      : !product && offers.length === 0
        ? "Produit introuvable pour ce code-barres."
        : undefined;

  return {
    found: raw.found === true && !!product,
    code: typeof raw.code === "string" && raw.code ? raw.code : code,
    error,
    searchQueryUsed: typeof raw.searchQueryUsed === "string" ? raw.searchQueryUsed : undefined,
    product,
    offers,
  };
}
