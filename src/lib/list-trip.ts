/**
 * Ma liste et l'épicerie en magasin : regrouper les articles, choisir l'arrêt, l'ordre du parcours,
 * les preuves Imbattable et le bilan à la caisse. Fonctions pures, partagées par tous les styles.
 */
import { computeItemNetPricing, computeListMetrics, isExpiredListItem, sortAisleGroups, normalizeAisleOrder } from "./shopping-helpers";
import type { BudgetEntry, GroceryAisle, ShoppingListItem } from "./types";

/** Nom de magasin des articles écrits à la main : ils s'achètent n'importe où. */
export const MANUAL_MERCHANT = "Ajout manuel";
export const isManualItem = (item: Pick<ShoppingListItem, "merchant">) => item.merchant === MANUAL_MERCHANT;

/** `stop` = là où on l'achète vraiment (un prix égalé s'achète au magasin Imbattable). */
export type ListGroupBy = "store" | "aisle" | "pricematch" | "stop";

export interface ListGroup {
  group: string;
  items: ShoppingListItem[];
}

/** Magasin où l'article sera acheté ; `null` pour un article écrit à la main. */
export function buyingStore(item: ShoppingListItem, priceMatchStore: string): string | null {
  if (isManualItem(item)) return null;
  return item.isPriceMatch ? priceMatchStore : item.merchant;
}

/** Les groupes de la liste, articles déjà pris à la fin de chaque groupe. */
export function groupListItems(
  items: ShoppingListItem[],
  by: ListGroupBy,
  { aisleOrder, priceMatchStore }: { aisleOrder?: GroceryAisle[] | null; priceMatchStore: string }
): ListGroup[] {
  const map = new Map<string, ShoppingListItem[]>();
  for (const it of items) {
    if (by === "pricematch" && !it.isPriceMatch) continue;
    const key =
      by === "aisle"
        ? it.aisle
        : by === "pricematch"
          ? `Circulaire ${it.merchant}`
          : by === "stop"
            ? (buyingStore(it, priceMatchStore) ?? MANUAL_MERCHANT)
            : it.merchant;
    map.set(key, [...(map.get(key) ?? []), it]);
  }
  const groups = [...map].map(([group, list]) => ({
    group,
    items: [...list].sort((a, b) => Number(a.checked) - Number(b.checked)),
  }));
  if (by === "aisle") return sortAisleGroups(groups, aisleOrder);
  return groups.sort((a, b) => a.group.localeCompare(b.group, "fr-CA"));
}

/** Combien coûte chaque arrêt, sans les offres expirées. */
export function storeBreakdown(items: ShoppingListItem[], priceMatchStore: string) {
  const byStore = new Map<string, { count: number; subtotal: number }>();
  for (const it of items) {
    // Audit déc. 2026 (§9.4) : un article expiré ne compte dans aucun sous-total.
    if (isExpiredListItem(it)) continue;
    const key = it.isPriceMatch ? `${priceMatchStore} (Imbattable)` : it.merchant;
    const curr = byStore.get(key) ?? { count: 0, subtotal: 0 };
    byStore.set(key, { count: curr.count + 1, subtotal: curr.subtotal + computeItemNetPricing(it).lineNet });
  }
  return [...byStore].map(([store, info]) => ({ store, ...info })).sort((a, b) => b.count - a.count);
}

/** Les arrêts de la liste, celui qui a le plus d'articles d'abord. Les articles sans magasin suivent partout. */
export function tripStops(items: ShoppingListItem[], priceMatchStore: string): Array<{ store: string; left: number; total: number }> {
  const stops = new Map<string, { left: number; total: number }>();
  for (const it of items) {
    const store = buyingStore(it, priceMatchStore);
    if (!store) continue;
    const s = stops.get(store) ?? { left: 0, total: 0 };
    stops.set(store, { left: s.left + (it.checked ? 0 : 1), total: s.total + 1 });
  }
  return [...stops]
    .map(([store, n]) => ({ store, ...n }))
    .sort((a, b) => b.total - a.total || a.store.localeCompare(b.store, "fr-CA"));
}

/** Articles de cet arrêt (tous quand `store` est vide), articles écrits à la main compris. */
export function itemsAtStop(items: ShoppingListItem[], store: string | null, priceMatchStore: string): ShoppingListItem[] {
  if (!store) return items;
  return items.filter((it) => {
    const at = buyingStore(it, priceMatchStore);
    return at === null || at === store;
  });
}

/** Ce qui reste à prendre, dans l'ordre des rayons ; « Plus tard » envoie l'article à la fin. */
export function tripQueue(items: ShoppingListItem[], aisleOrder: GroceryAisle[] | undefined, later: readonly string[]): ShoppingListItem[] {
  const rank = new Map(normalizeAisleOrder(aisleOrder).map((a, i) => [a, i]));
  const put = (it: ShoppingListItem) => {
    const at = later.lastIndexOf(it.id);
    return at >= 0 ? 1000 + at : (rank.get(it.aisle) ?? 999);
  };
  return items
    .filter((it) => !it.checked)
    .map((it, i) => ({ it, i }))
    .sort((a, b) => put(a.it) - put(b.it) || a.i - b.i)
    .map(({ it }) => it);
}

/** Articles à montrer à la caisse : marqués Imbattable, avec un prix encore valide. */
export function proofItems(items: ShoppingListItem[]): ShoppingListItem[] {
  return items.filter((it) => it.isPriceMatch && it.price !== null && !isExpiredListItem(it));
}

/** « 84,20 », « 84.2 $ » ou « 1 084,20 » en nombre ; `null` si ce n'est pas un montant. */
export function parseMoney(raw: string): number | null {
  const clean = raw.replace(/[\s\u00a0\u202f$]/g, "").replace(",", ".");
  if (!/^\d+(\.\d*)?$/.test(clean)) return null;
  const value = Math.round(Number.parseFloat(clean) * 100) / 100;
  return Number.isFinite(value) ? value : null;
}

/**
 * Bilan de l'épicerie : seulement les articles pris (toute la liste si rien n'est coché). `paid` est
 * le montant du reçu quand la personne l'écrit ; sinon, le total estimé de la liste.
 */
export function summarizeTrip(items: ShoppingListItem[]) {
  const taken = items.some((i) => i.checked) ? items.filter((i) => i.checked) : items;
  const m = computeListMetrics(taken);
  return { taken, estimate: m.netTotal, savings: m.totalSavings, priceMatchCount: m.priceMatchCount };
}

export function tripBudgetEntry(items: ShoppingListItem[], label: string, paid: number | null, now: Date): BudgetEntry {
  const { taken, estimate, savings, priceMatchCount } = summarizeTrip(items);
  return {
    id: `b-${now.getTime()}`,
    date: now.toISOString(),
    label,
    totalSpent: paid ?? estimate,
    totalSavings: savings,
    priceMatchCount,
    itemCount: taken.length,
  };
}

/** Ce qui reste dans la liste après l'épicerie. */
export function afterTrip(items: ShoppingListItem[]): ShoppingListItem[] {
  const gone = new Set(summarizeTrip(items).taken.map((i) => i.id));
  return items.filter((i) => !gone.has(i.id));
}
