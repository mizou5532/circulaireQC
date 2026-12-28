"use client";

/**
 * Données des deux rangées de l'accueil : vedettes de la semaine (/api/deals) et records
 * (/api/records). Même cache et mêmes clés pour tous les styles.
 */
import { useEffect, useState } from "react";
import { getClientCache, getStaleClientCache, setClientCache } from "@/lib/client-cache";
import type { FlyerItem, GroceryAisle, WeeklyRecordsResponse } from "@/lib/types";

export interface DealsDbStats {
  totalSnapshots: number;
  distinctMerchants: number;
  distinctWeeks: number;
  lastObservedAt: string | null;
  backend?: "supabase" | "sqlite";
}

export function useTopDeals({
  postalCode,
  aisle,
  halalOnly,
  enabled = true,
  onStatsUpdated,
}: {
  postalCode: string;
  aisle: GroceryAisle | "Tous";
  halalOnly: boolean;
  /** Faux tant que la rangée est loin de l'écran : rien n'est demandé au réseau. */
  enabled?: boolean;
  onStatsUpdated?: (stats: DealsDbStats) => void;
}): { deals: FlyerItem[]; loading: boolean } {
  const [cacheTick, setCacheTick] = useState(0);
  const requestKey = `deals:${postalCode}:${aisle}:${halalOnly ? "1" : "0"}`;

  void cacheTick;
  // PERF-3 : dernière réponse connue affichée pendant la mise à jour.
  const cached =
    getClientCache<FlyerItem[]>(requestKey) ?? getStaleClientCache<FlyerItem[]>(requestKey);

  useEffect(() => {
    if (!enabled || getClientCache<FlyerItem[]>(requestKey) !== undefined) return;
    let cancelled = false;
    fetch(
      `/api/deals?postalCode=${encodeURIComponent(postalCode)}&aisle=${encodeURIComponent(
        aisle
      )}${halalOnly ? "&halal=1" : ""}&limit=24`
    )
      .then((r) => r.json())
      .then((data: { deals?: FlyerItem[]; dbStats?: DealsDbStats }) => {
        if (cancelled) return;
        setClientCache(requestKey, data.deals ?? []);
        setCacheTick((t) => t + 1);
        if (data.dbStats && onStatsUpdated) onStatsUpdated(data.dbStats);
      })
      .catch(() => {
        if (cancelled) return;
        setClientCache(requestKey, [], 60 * 1000);
        setCacheTick((t) => t + 1);
      });

    return () => {
      cancelled = true;
    };
  }, [enabled, postalCode, aisle, halalOnly, requestKey, onStatsUpdated]);

  return { deals: cached ?? [], loading: cached === undefined };
}

export function useWeeklyRecords({
  postalCode,
  halalOnly,
  merchantsParam,
  enabled = true,
}: {
  postalCode: string;
  halalOnly: boolean;
  /** Noms de bannières séparés par des virgules ; vide = toutes. */
  merchantsParam: string;
  enabled?: boolean;
}): { records: WeeklyRecordsResponse | undefined; loading: boolean } {
  const [cacheTick, setCacheTick] = useState(0);
  const requestKey = `records:v1:${postalCode}:${halalOnly ? "1" : "0"}:${merchantsParam}`;

  void cacheTick;
  const cached =
    getClientCache<WeeklyRecordsResponse>(requestKey) ??
    getStaleClientCache<WeeklyRecordsResponse>(requestKey);

  useEffect(() => {
    if (!enabled || getClientCache<WeeklyRecordsResponse>(requestKey) !== undefined) return;
    let cancelled = false;
    const params = new URLSearchParams({ postalCode });
    if (halalOnly) params.set("halal", "1");
    if (merchantsParam) params.set("merchants", merchantsParam);

    fetch(`/api/records?${params.toString()}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((data: WeeklyRecordsResponse | null) => {
        if (cancelled || !data) return;
        setClientCache(requestKey, data, 10 * 60 * 1000);
        setCacheTick((t) => t + 1);
      })
      .catch(() => {
        if (cancelled) return;
        setClientCache(
          requestKey,
          { postalCode, halalOnly, historicalLows: [], rareDiscounts: [], totalAnalyzed: 0, backend: "sqlite" },
          60 * 1000
        );
        setCacheTick((t) => t + 1);
      });

    return () => {
      cancelled = true;
    };
  }, [enabled, postalCode, halalOnly, merchantsParam, requestKey]);

  return { records: cached, loading: cached === undefined };
}
