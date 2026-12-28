"use client";

/**
 * Les aubaines de la semaine déjà connues de l'appareil (le même rapport que l'onglet Aubaines),
 * demandées une seule fois si elles manquent. Sert à la recherche, qui filtre ici sans réseau.
 */
import { useEffect, useMemo, useState } from "react";
import { getClientCache, getStaleClientCache } from "@/lib/client-cache";
import type { PromoDealItem, WeeklyPromosResponse } from "@/lib/promos-engine";
import { fetchPromosReport, promosCacheKey, storePromosReport } from "@/lib/promos-prefetch";
import { matchesPromoTiming } from "@/lib/promos-view";

export function useWeeklyDeals(postalCode: string): { deals: PromoDealItem[]; loading: boolean; failed: boolean; retry: () => void } {
  const cacheKey = promosCacheKey(postalCode);
  const [received, setReceived] = useState<{ key: string; report: WeeklyPromosResponse } | null>(null);
  const [failedKey, setFailedKey] = useState<string | null>(null);

  const fresh = getClientCache<WeeklyPromosResponse>(cacheKey);
  const report = fresh ?? (received?.key === cacheKey ? received.report : null) ?? getStaleClientCache<WeeklyPromosResponse>(cacheKey) ?? null;
  const failed = failedKey === cacheKey;

  useEffect(() => {
    if (failed || getClientCache<WeeklyPromosResponse>(cacheKey)) return;
    let cancelled = false;
    fetchPromosReport(postalCode)
      .then((payload) => {
        storePromosReport(cacheKey, payload);
        if (!cancelled) setReceived({ key: cacheKey, report: payload });
      })
      .catch(() => {
        if (!cancelled) setFailedKey(cacheKey);
      });
    return () => {
      cancelled = true;
    };
  }, [cacheKey, postalCode, failed]);

  const deals = useMemo(() => {
    const all = report?.allGreatDeals?.length ? report.allGreatDeals : (report?.biggestSurprises ?? []);
    return all.filter((d) => matchesPromoTiming(d, "all"));
  }, [report]);

  return { deals, loading: !report && !failed, failed: !report && failed, retry: () => setFailedKey(null) };
}
