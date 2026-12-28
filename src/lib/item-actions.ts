import { merchantCanonicalKey } from "./product-matcher";
import { cleanProductTitle } from "./product-anatomy";
import type { FlyerItem } from "./types";

/**
 * V3.5 (P1-10 / P1-15) — Règles uniques pour les boutons d'action d'un article.
 * - Sans prix (« Voir circulaire ») ou rabais par paquet sans prix fixe : jamais de preuve Imbattable,
 *   l'ajout devient un « + Rappel » (prix à vérifier en magasin) qui ne fausse aucun total.
 * - Article déjà chez le magasin Imbattable : jamais de preuve « Circulaire concurrent : Maxi » chez Maxi.
 */
type ActionItem = Pick<FlyerItem, "price" | "merchant"> & Partial<Pick<FlyerItem, "isRebateOnly">>;

export function isUnpricedItem(item: Pick<FlyerItem, "price"> & Partial<Pick<FlyerItem, "isRebateOnly">>): boolean {
  return item.price === null || !Number.isFinite(item.price) || item.price <= 0 || Boolean(item.isRebateOnly);
}

export function isSameStoreAsPriceMatch(merchant: string, priceMatchStore: string): boolean {
  if (!merchant || !priceMatchStore) return false;
  return merchantCanonicalKey(merchant) === merchantCanonicalKey(priceMatchStore);
}

export function isPriceMatchEligible(item: ActionItem, priceMatchStore: string): boolean {
  return !isUnpricedItem(item) && !isSameStoreAsPriceMatch(item.merchant, priceMatchStore);
}

/** Infobulle expliquant pourquoi le bouton Imbattable est indisponible (ou `null` s'il l'est). */
export function priceMatchUnavailableReason(item: ActionItem, priceMatchStore: string): string | null {
  if (isUnpricedItem(item)) return "Prix requis pour une preuve Imbattable";
  if (isSameStoreAsPriceMatch(item.merchant, priceMatchStore)) {
    return `Déjà en spécial chez ${priceMatchStore} — aucune preuve Imbattable requise`;
  }
  return null;
}

export function addToListLabel(item: ActionItem, added: boolean, compact = false): string {
  if (added) return compact ? "Ajouté ✓" : "Dans ma liste";
  if (isUnpricedItem(item)) return "+ Rappel";
  return compact ? "+ Liste" : "Ajouter";
}

/**
 * Audit déc. 2026 (§9.2) — UNE règle pour la cible d'un nouveau favori, peu importe l'écran :
 * le prix de l'offre au moment de l'ajout (avant : −5 % depuis la grille d'un circulaire,
 * l'inspecteur et l'aperçu ; prix exact depuis le Comparer et les Aubaines). Sans prix (rabais
 * seul, « Voir circulaire ») : pas de cible. La fiche produit permet de taper sa propre cible.
 */
export function defaultFavoriteTarget(item: Pick<FlyerItem, "price"> & Partial<Pick<FlyerItem, "isRebateOnly">>): number | null {
  return isUnpricedItem(item) ? null : item.price;
}

/**
 * LE favori qui suit un produit, s'il existe. Une seule règle pour l'étoile allumée et pour le bouton
 * qui la bascule : avant, une étoile pouvait être allumée par la recherche du favori sans que le bouton
 * le retrouve, et un 2e favori s'ajoutait.
 */
export function findFavoriteProduct<T extends { label: string; query: string }>(
  favorites: readonly T[],
  name: string
): T | undefined {
  const low = name.trim().toLowerCase();
  if (!low) return undefined;
  const cleanLow = cleanProductTitle(name).trim().toLowerCase();
  return favorites.find((p) => {
    const label = p.label.trim().toLowerCase();
    return label === low || p.query.trim().toLowerCase() === low || (Boolean(cleanLow) && label === cleanLow);
  });
}
