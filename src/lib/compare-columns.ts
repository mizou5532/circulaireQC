/**
 * Comparer (Vitrine) : une colonne par magasin et les barres du classement. Calculs seulement, à
 * partir des offres déjà filtrées et triées par `useCompareModel`.
 */
import { hasAmbiguousUnitPrice, unitSortKey } from "./compare-sort";
import { compareOfferToReference, offerPeekFromFlyerItem } from "./offer-navigation";
import { merchantCanonicalKey } from "./product-matcher";
import type { FlyerItem, WeightDisplayUnit } from "./types";

export interface MerchantOffers {
  merchant: string;
  offers: FlyerItem[];
}

export function offerKeyOf(item: Pick<FlyerItem, "flyerId" | "id">): string {
  return `${item.flyerId}-${item.id}`;
}

/** Les offres par magasin, dans l'ordre reçu : le premier magasin est celui de la première offre. */
export function groupOffersByMerchant(items: FlyerItem[]): MerchantOffers[] {
  const groups = new Map<string, MerchantOffers>();
  for (const item of items) {
    const key = merchantCanonicalKey(item.merchant);
    const group = groups.get(key);
    if (group) group.offers.push(item);
    else groups.set(key, { merchant: item.merchant, offers: [item] });
  }
  return [...groups.values()];
}

/**
 * L'offre de chaque colonne. `chosen[i]` est le choix fait dans la colonne i (clé de l'offre) ; les
 * autres colonnes prennent la première offre des magasins qui ne sont pas déjà montrés.
 */
export function pickColumnOffers(
  groups: MerchantOffers[],
  count: number,
  chosen: ReadonlyArray<string | null | undefined>
): FlyerItem[] {
  const byKey = new Map(groups.flatMap((g) => g.offers.map((o) => [offerKeyOf(o), { offer: o, group: g }] as const)));
  const slots = Array.from({ length: Math.min(count, groups.length) }, (_, i) => byKey.get(chosen[i] ?? "") ?? null);
  const taken = new Set(slots.map((s) => s?.group));
  const free = groups.filter((g) => !taken.has(g));
  return slots.map((s) => s?.offer ?? free.shift()?.offers[0]).filter((o) => o !== undefined);
}

/** Écart avec la meilleure offre, en quelques mots. Deux formats différents ne se comparent pas. */
export function describeGap(item: FlyerItem, best: FlyerItem | null, weightUnit: WeightDisplayUnit): string {
  if (!best) return "—";
  if (offerKeyOf(item) === offerKeyOf(best)) return "Aucun";
  const c = compareOfferToReference(offerPeekFromFlyerItem(item), offerPeekFromFlyerItem(best), weightUnit);
  if (c.basis === "none" || c.deltaPct === null) return "Pas comparable";
  if (c.deltaPct === 0) return "Aucun";
  if (Math.abs(c.deltaPct) <= 2) return "Presque rien";
  return `${c.deltaPct > 0 ? "+" : "−"}${Math.abs(c.deltaPct)}\u00a0%`;
}

/**
 * Longueur des barres (0 à 1) : le prix au 100 g, au 100 ml ou à l'unité, à côté du plus cher de la même
 * unité. Une offre sans prix comparable n'a pas de barre.
 */
export function barShares(items: FlyerItem[]): Map<string, number> {
  const rows = items
    .map((item) => ({ item, ...unitSortKey(item.unitInfo) }))
    .filter((r) => r.rank < 3 && r.item.price !== null && !hasAmbiguousUnitPrice(r.item));
  const max = new Map<number, number>();
  for (const r of rows) max.set(r.rank, Math.max(max.get(r.rank) ?? 0, r.value));
  return new Map(rows.map((r) => [offerKeyOf(r.item), r.value / (max.get(r.rank) || 1)]));
}
