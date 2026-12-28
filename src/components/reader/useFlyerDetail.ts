"use client";

import { useCallback, useEffect, useState } from "react";
import { getClientCache, setClientCache } from "@/lib/client-cache";
import type { FlyerDetailResponse, FlyerSummary } from "@/lib/types";

/** Pages et offres d'une circulaire, avec la même réserve que le lecteur (`flyer_detail:…`). */
export function useFlyerDetail(flyer: FlyerSummary | null, postalCode: string) {
  const key = flyer ? `flyer_detail:${flyer.id}:${postalCode}` : "";
  const [, refresh] = useState(0);
  const [failedKey, setFailedKey] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const detail = key ? (getClientCache<FlyerDetailResponse>(key) ?? null) : null;

  useEffect(() => {
    if (!flyer || !key || getClientCache<FlyerDetailResponse>(key)) return;
    let cancelled = false;
    fetch(`/api/flyers/${flyer.id}?postalCode=${encodeURIComponent(postalCode)}`)
      .then((r) => {
        if (!r.ok) throw new Error("Erreur réseau");
        return r.json();
      })
      .then((data: FlyerDetailResponse) => {
        if (cancelled) return;
        // Un détail incomplet n'est gardé que 60 s, comme sur le serveur.
        setClientCache(key, data, data.complete === false ? 60 * 1000 : undefined);
        refresh((n) => n + 1);
      })
      .catch(() => {
        if (!cancelled) setFailedKey(key);
      });
    return () => {
      cancelled = true;
    };
  }, [flyer, key, postalCode, attempt]);

  const retry = useCallback(() => {
    setFailedKey(null);
    setAttempt((n) => n + 1);
  }, []);
  return { detail, failed: !detail && Boolean(key) && failedKey === key, retry };
}
