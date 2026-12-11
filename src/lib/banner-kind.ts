import { isNonFoodMerchant } from "./food-guard";
import { normalizeSearchText } from "./pricing";

/**
 * Audit 11 déc. 2026 (I6) : genre de bannière pour les onglets « Épiceries QC » et « Pharmacies ».
 * Flipp range sous « Groceries » des pharmacies, Canadian Tire, Subway et Couche-Tard, et sous
 * « Pharmacy » des magasins d'aliments santé (Avril, Rachelle-Béry). On décide par le nom.
 */

const PHARMACY_RE = /\b(jean coutu|pharmaprix|shoppers drug mart|brunet|familiprix|uniprix|proxim|acces pharma|pharmacies?|pharmacy|pharma)\b/;

/** Dépanneurs, restaurants et stations-service : pas des épiceries, même si Flipp les y range. */
const NOT_A_GROCERY_RE =
  /\b(couche[\s-]?tard|circle k|depanneurs?|boni[\s-]?soir|voisin|subway|mcdonald'?s?|tim hortons|a ?& ?w|burger king|harvey'?s|st-hubert express|pizza hut|domino'?s|pizza pizza|starbucks|dairy queen|ultramar|petro[\s-]?canada|shell|esso)\b/;

function norm(merchant: string | null | undefined): string {
  return normalizeSearchText(merchant ?? "").replace(/[’]/g, "'");
}

export function isPharmacyBanner(merchant: string | null | undefined): boolean {
  return PHARMACY_RE.test(norm(merchant));
}

/** Vraie épicerie : bannière connue ou rangée « Groceries » par Flipp, moins pharmacies, dépanneurs, restos et non-alimentaire. */
export function isGroceryBanner(merchant: string | null | undefined, flaggedByFlipp: boolean): boolean {
  if (!flaggedByFlipp) return false;
  const m = norm(merchant);
  if (!m) return false;
  if (PHARMACY_RE.test(m) || NOT_A_GROCERY_RE.test(m)) return false;
  return !isNonFoodMerchant(merchant);
}

/**
 * Audit 11 déc. 2026 (M9) : en « Pertinence », l'accueil montrait d'abord une pharmacie à son
 * dernier jour. Après tes favoris : épiceries, puis les autres, puis les pharmacies.
 */
export function bannerRelevanceRank(merchant: string, flaggedByFlipp: boolean): number {
  if (isPharmacyBanner(merchant)) return 2;
  if (isGroceryBanner(merchant, flaggedByFlipp)) return 0;
  return 1;
}
