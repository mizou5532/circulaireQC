"use client";

import { getClientCache, setClientCache } from "./client-cache";
import type { WeeklyPromosResponse } from "./promos-engine";

/**
 * Audit déc. 2026 (PERF-4) — rapport des Aubaines : une seule demande en cours à la fois, et
 * préparé en arrière-plan depuis l'accueil pour que l'onglet s'ouvre sans 5 à 10 s de squelettes.
 */

export function promosCacheKey(postalCode: string, favNamesParam = ""): string {
  return `promos:v43:${postalCode}:${favNamesParam}`;
}

const inFlight = new Map<string, Promise<WeeklyPromosResponse>>();

/** Demande le rapport (les demandes identiques en cours sont partagées). */
export function fetchPromosReport(
  postalCode: string,
  favNamesParam = "",
  refresh = false
): Promise<WeeklyPromosResponse> {
  const qs = new URLSearchParams({
    postalCode,
    ...(favNamesParam ? { merchants: favNamesParam } : {}),
    ...(refresh ? { refresh: "1" } : {}),
  });
  const url = `/api/promos?${qs.toString()}`;
  const pending = inFlight.get(url);
  if (pending) return pending;
  const p = fetch(url)
    .then((res) => {
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res.json() as Promise<WeeklyPromosResponse>;
    })
    .finally(() => inFlight.delete(url));
  inFlight.set(url, p);
  return p;
}

/** Garde le rapport sur l'appareil (un résultat incomplet n'est gardé qu'une minute). */
export function storePromosReport(key: string, payload: WeeklyPromosResponse): void {
  setClientCache(key, payload, payload.complete === false ? 60_000 : undefined);
}

type ConnectionLike = { saveData?: boolean; effectiveType?: string } | undefined;

/** Pas de préchargement en « économie de données » ni sur un réseau lent. */
export function shouldPrefetchPromos(connection: ConnectionLike): boolean {
  if (!connection) return true;
  if (connection.saveData) return false;
  return !["slow-2g", "2g", "3g"].includes(connection.effectiveType ?? "");
}

/** Prépare le rapport par défaut (toutes les bannières) s'il n'est pas déjà frais sur l'appareil. */
export async function prefetchPromos(postalCode: string): Promise<boolean> {
  const key = promosCacheKey(postalCode);
  if (getClientCache<WeeklyPromosResponse>(key)) return false;
  try {
    const payload = await fetchPromosReport(postalCode);
    if (payload.complete === false) return false;
    storePromosReport(key, payload);
    return true;
  } catch {
    return false;
  }
}
