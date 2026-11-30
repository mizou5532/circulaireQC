import { normalizeSearchText } from "./pricing";
import { merchantCanonicalKey } from "./product-matcher";
import type { FavoriteMerchant, FlyerItem, FlyerSummary } from "./types";

/**
 * V3.5 (P1-7) — Déduplication centralisée.
 * - Articles : « Pain La Récolte » 3× identique dans un circulaire, Revlon / Gay Lea / St. Ives
 *   2× (Shoppers Drug Mart + Pharmaprix) → 1 seule ligne par (bannière canonique, nom, prix, format).
 *   Deux prix DIFFÉRENTS pour un même nom (ex. offre membre vs standard) restent visibles.
 * - Circulaires : mêmes bannière + titre + dates → 1 seule entrée (SplitFlyerView).
 * - Favoris : Costco enregistré 2× (id Flipp vs 990000001) → 1 seule bannière canonique.
 */
export function flyerItemDedupKey(
  item: Pick<FlyerItem, "merchant" | "name" | "price" | "unitInfo" | "priceDisplay">
): string {
  return [
    merchantCanonicalKey(item.merchant),
    normalizeSearchText(item.name).replace(/[^a-z0-9 ]/g, "").replace(/\s+/g, " ").trim(),
    item.price === null ? normalizeSearchText(item.priceDisplay ?? "") : item.price.toFixed(2),
    item.unitInfo?.displayBadge ?? "",
  ].join("|");
}

export function dedupeFlyerItems<T extends Pick<FlyerItem, "merchant" | "name" | "price" | "unitInfo" | "priceDisplay">>(
  items: T[]
): T[] {
  const seen = new Set<string>();
  const out: T[] = [];
  for (const it of items) {
    const key = flyerItemDedupKey(it);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(it);
  }
  return out;
}

export function dedupeFlyerSummaries(flyers: FlyerSummary[]): FlyerSummary[] {
  const seen = new Set<string>();
  const out: FlyerSummary[] = [];
  for (const f of flyers) {
    const key = [
      merchantCanonicalKey(f.merchant),
      normalizeSearchText(f.name ?? ""),
      (f.validFrom ?? "").slice(0, 10),
      (f.validTo ?? "").slice(0, 10),
    ].join("|");
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(f);
  }
  return out;
}

/** Garde la PREMIÈRE entrée par bannière canonique (ordre d'ajout de l'utilisateur conservé). */
export function dedupeFavoriteMerchants(list: FavoriteMerchant[]): FavoriteMerchant[] {
  const seen = new Set<string>();
  const out: FavoriteMerchant[] = [];
  for (const m of list) {
    const key = merchantCanonicalKey(m.merchantName || String(m.merchantId));
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(m);
  }
  return out;
}
