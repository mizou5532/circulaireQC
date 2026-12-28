"use client";

/** Calculs de Ma liste, partagés par la vue classique et Vitrine : liste active, groupes, totaux, parcours. */
import { useMemo, useState } from "react";
import { groupListItems, storeBreakdown, type ListGroupBy } from "@/lib/list-trip";
import { computeListMetrics, isExpiredListItem, normalizeAisleOrder } from "@/lib/shopping-helpers";
import type { GroceryAisle, ShoppingListCollection } from "@/lib/types";

/** Valeur du menu « Parcours » pour l'ordre commun à tous les magasins. */
export const DEFAULT_ROUTE = "__DEFAULT__";
const ROUTE_STORES = ["Maxi", "Super C", "IGA", "Metro", "Walmart", "Costco", "Adonis"];

export interface ListModelInput {
  lists: ShoppingListCollection[];
  activeListId: string;
  priceMatchStore: string;
  customAisleOrder?: GroceryAisle[];
  aisleOrderByStore?: Record<string, GroceryAisle[]>;
  onUpdateAisleOrder?: (order: GroceryAisle[], storeKey?: string | null) => void;
}

export function useListModel(
  { lists, activeListId, priceMatchStore, customAisleOrder, aisleOrderByStore, onUpdateAisleOrder }: ListModelInput,
  initialGroupBy: ListGroupBy | (() => ListGroupBy)
) {
  const [groupBy, setGroupBy] = useState<ListGroupBy>(initialGroupBy);
  const [routeStore, setRouteStore] = useState<string>(DEFAULT_ROUTE);

  const visibleLists = useMemo(() => lists.filter((l) => !l.hidden), [lists]);
  const hiddenLists = useMemo(() => lists.filter((l) => l.hidden), [lists]);
  const activeList = useMemo(
    () =>
      lists.find((l) => l.id === activeListId) ??
      visibleLists[0] ??
      lists[0] ?? { id: "default", name: "Ma liste", color: "#114B3C", hidden: false, items: [], createdAt: "" },
    [lists, activeListId, visibleLists]
  );
  const items = activeList.items;
  const otherLists = useMemo(() => lists.filter((l) => l.id !== activeList.id && !l.hidden), [lists, activeList.id]);

  // Ordre des rayons : celui du magasin choisi s'il existe, sinon l'ordre commun.
  const aisleOrder = useMemo(() => {
    const own = routeStore !== DEFAULT_ROUTE ? aisleOrderByStore?.[routeStore] : undefined;
    return normalizeAisleOrder(own ?? customAisleOrder);
  }, [routeStore, aisleOrderByStore, customAisleOrder]);
  const routeChoices = useMemo(
    () => [...new Set([...ROUTE_STORES, ...items.map((i) => i.merchant).filter((m) => m && m !== "Ajout manuel")])],
    [items]
  );
  const commitAisleOrder = (next: GroceryAisle[]) => onUpdateAisleOrder?.(next, routeStore === DEFAULT_ROUTE ? null : routeStore);

  const stats = useMemo(
    () => ({
      ...computeListMetrics(items),
      storeBreakdown: storeBreakdown(items, priceMatchStore),
      // §9.4 : l'optimiseur ignore les articles expirés (ils ne seront pas achetés à ce prix).
      distinctOriginalStores: new Set(items.filter((i) => !isExpiredListItem(i)).map((i) => i.merchant)).size,
    }),
    [items, priceMatchStore]
  );
  const grouped = useMemo(
    () => groupListItems(items, groupBy, { aisleOrder, priceMatchStore }),
    [items, groupBy, aisleOrder, priceMatchStore]
  );

  return {
    activeList,
    items,
    visibleLists,
    hiddenLists,
    otherLists,
    stats,
    grouped,
    groupBy,
    setGroupBy,
    progressPct: items.length ? Math.round((stats.checkedCount / items.length) * 100) : 0,
    route: { store: routeStore, setStore: setRouteStore, choices: routeChoices, order: aisleOrder, commit: commitAisleOrder },
  };
}

export type ListModel = ReturnType<typeof useListModel>;
