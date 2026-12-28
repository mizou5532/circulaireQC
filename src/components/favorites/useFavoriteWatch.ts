"use client";

/** Offres de tous les produits suivis : demandées une fois, gardées sur l'appareil, évaluées à chaque réglage. */
import { useCallback, useEffect, useMemo, useState } from "react";
import { analyticsCacheKey, analyticsRequestParams } from "@/lib/analytics-request";
import { getClientCache, getStaleClientCache, setClientCache } from "@/lib/client-cache";
import { evaluateWatchProduct } from "@/lib/favorite-watch";
import type {
  FavoriteOfferSort,
  FavoriteProduct,
  FlyerItem,
  OfferTimingFilter,
  ProductAnalyticsResponse,
  WeightDisplayUnit,
} from "@/lib/types";

type OffersByFavorite = Record<string, FlyerItem[]>;

const searchKeyOf = (fav: Pick<FavoriteProduct, "query" | "label">, postalCode: string) =>
  `search:broad:v43:${fav.query.trim().toLowerCase()}:${fav.label.trim().toLowerCase()}:${postalCode}`;

export function useFavoriteWatch({
  postalCode,
  favoriteProducts,
  timingFilter,
  defaultOfferSort,
  weightUnit,
}: {
  postalCode: string;
  favoriteProducts: FavoriteProduct[];
  timingFilter: OfferTimingFilter;
  defaultOfferSort: FavoriteOfferSort;
  weightUnit: WeightDisplayUnit;
}) {
  // Fetch broad multi-store search results for every watched product (cached 15 min)
  const favSignature = `favs:v42:${postalCode}:${favoriteProducts
    .map((f) => `${f.id}:${f.query}:${f.label}`)
    .join(",")}`;
  const [cacheTick, setCacheTick] = useState(0);

  const { rawByFavId, checking, updating } = useMemo(() => {
    void cacheTick;
    if (!favoriteProducts.length) return { rawByFavId: {} as OffersByFavorite, checking: false, updating: false };
    const fresh = getClientCache<OffersByFavorite>(favSignature);
    // PERF-3 : dernier résultat connu (gardé sur l'appareil) pendant la mise à jour.
    const whole = fresh ?? getStaleClientCache<OffersByFavorite>(favSignature);
    if (whole) return { rawByFavId: whole, checking: false, updating: fresh === undefined };
    // Un produit vient d'être ajouté ou renommé : les autres gardent leurs offres pendant la recherche.
    const known: OffersByFavorite = {};
    for (const fav of favoriteProducts) {
      const key = searchKeyOf(fav, postalCode);
      const offers = getClientCache<FlyerItem[]>(key) ?? getStaleClientCache<FlyerItem[]>(key);
      if (offers) known[fav.id] = offers;
    }
    return { rawByFavId: known, checking: true, updating: true };
  }, [favoriteProducts, favSignature, postalCode, cacheTick]);

  useEffect(() => {
    if (!favoriteProducts.length) return;
    if (getClientCache<OffersByFavorite>(favSignature) !== undefined) return;
    let cancelled = false;

    // Audit déc. 2026 (§3.1, PERF-6) : un échec ou un résultat incomplet n'est jamais gardé
    // 15 minutes comme « aucune offre » ; il est redemandé au prochain passage (1 minute au plus).
    let anyFailure = false;
    Promise.all(
      favoriteProducts.map(async (fav) => {
        const searchKey = searchKeyOf(fav, postalCode);
        const existing = getClientCache<FlyerItem[]>(searchKey);
        if (existing) return [fav.id, existing] as const;
        try {
          const r = await fetch(
            `/api/search?q=${encodeURIComponent(fav.query)}&label=${encodeURIComponent(
              fav.label
            )}&broad=1&postalCode=${encodeURIComponent(postalCode)}`
          );
          if (!r.ok) throw new Error(`HTTP ${r.status}`);
          const data = (await r.json()) as { items?: FlyerItem[]; complete?: boolean };
          const all = data.items ?? [];
          if (data.complete === false) anyFailure = true;
          else setClientCache(searchKey, all);
          return [fav.id, all] as const;
        } catch {
          anyFailure = true;
          // Sans réponse, le produit reste absent du résultat : « pas de réponse » n'est pas « aucune offre ».
          return [fav.id, getStaleClientCache<FlyerItem[]>(searchKey)] as const;
        }
      })
    ).then((entries) => {
      if (cancelled) return;
      const found = Object.fromEntries(entries.filter((e): e is readonly [string, FlyerItem[]] => e[1] !== undefined));
      setClientCache(favSignature, found, anyFailure ? 60 * 1000 : undefined);
      setCacheTick((t) => t + 1);
    });

    return () => {
      cancelled = true;
    };
    // `cacheTick` : « Réessayer » relance la recherche ; sinon le résultat gardé arrête l'effet aussitôt.
  }, [favoriteProducts, postalCode, favSignature, cacheTick]);

  // Evaluate all watched products against timing filter + per-product filters + sort
  const rows = useMemo(() => {
    const now = new Date();
    return favoriteProducts
      .map((fav) =>
        evaluateWatchProduct(
          fav,
          rawByFavId[fav.id] ?? [],
          timingFilter,
          defaultOfferSort,
          now,
          updating && rawByFavId[fav.id] === undefined,
          weightUnit
        )
      )
      .sort((a, b) => a.urgencyRank - b.urgencyRank);
  }, [favoriteProducts, rawByFavId, timingFilter, defaultOfferSort, updating, weightUnit]);

  /** Produits dont la recherche n'a pas répondu (réseau coupé, service en panne). */
  const failedIds = useMemo(
    () => new Set(updating ? [] : favoriteProducts.filter((f) => rawByFavId[f.id] === undefined).map((f) => f.id)),
    [favoriteProducts, rawByFavId, updating]
  );
  const retry = useCallback(() => {
    setClientCache(favSignature, rawByFavId, -1);
    setCacheTick((t) => t + 1);
  }, [favSignature, rawByFavId]);

  return {
    rows,
    checking,
    buyCount: useMemo(() => rows.filter((r) => r.signal === "buy").length, [rows]),
    targetCount: useMemo(() => rows.filter((r) => r.hitTarget).length, [rows]),
    lowCount: useMemo(() => rows.filter((r) => r.fav.pantryStatus === "low").length, [rows]),
    failedIds,
    retry,
  };
}

/** Historique de 90 jours d'une offre : même demande et même clé que la fiche produit (audit déc. 2026, §6.1). */
export function useOfferAnalytics(offer: FlyerItem | null, postalCode: string, enabled = true): ProductAnalyticsResponse | null {
  const analyticsKey = offer ? analyticsCacheKey(offer.id, postalCode, "90d") : "";
  const [analyticsTick, setAnalyticsTick] = useState(0);
  void analyticsTick;

  useEffect(() => {
    if (!enabled || !offer || !analyticsKey) return;
    if (getClientCache<ProductAnalyticsResponse>(analyticsKey) !== undefined) return;
    let cancelled = false;
    const params = analyticsRequestParams(offer, postalCode, "90d");

    fetch(`/api/analytics?${params.toString()}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((data: ProductAnalyticsResponse | null) => {
        if (!cancelled && data) {
          setClientCache(analyticsKey, data, 15 * 60 * 1000);
          setAnalyticsTick((t) => t + 1);
        }
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, [offer, analyticsKey, postalCode, enabled]);

  return analyticsKey ? (getClientCache<ProductAnalyticsResponse>(analyticsKey) ?? null) : null;
}
