import { NextRequest, NextResponse } from "next/server";
import { getDatabaseSummaryStatsStore, recordPriceSnapshotsStore } from "@/lib/storage";
import {
  enrichItemsWithDetails,
  fetchFlyerDetail,
  fetchFlyersByPostalCode,
  sanitizePostalCode,
} from "@/lib/flipp";
import { pickItemsForDetailEnrichment, selectFlyersForHistorySync, verifySyncFlyersSecret } from "@/lib/sync-flyers";
import { clientKeyFromRequest, consumeRateLimit } from "@/lib/rate-limit";
import type { FlyerItem } from "@/lib/types";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST(request: NextRequest) {
  try {
    // Audit 16 déc. (5.A3) : tentatives de secret limitées par IP (avant : illimitées).
    if (!consumeRateLimit("sync-flyers", clientKeyFromRequest(request), 10, 15 * 60 * 1000)) {
      return NextResponse.json(
        { error: "Trop de tentatives de synchronisation. Réessaie plus tard." },
        { status: 429, headers: { "Retry-After": "900" } }
      );
    }
    if (!verifySyncFlyersSecret(request.headers.get("authorization"))) {
      return NextResponse.json(
        { error: "Autorisation invalide pour la synchronisation." },
        { status: 401 }
      );
    }

    const body = (await request.json().catch(() => ({}))) as {
      postalCode?: string;
      limit?: number;
      enrichLimit?: number;
    };
    const postalCode = sanitizePostalCode(body.postalCode);
    const limit = Math.min(Math.max(Number(body.limit ?? 20) || 20, 1), 30);
    const enrichLimit = Math.min(Math.max(Number(body.enrichLimit ?? 60) || 0, 0), 150);

    const { flyers } = await fetchFlyersByPostalCode(postalCode, true);
    const majorFlyers = selectFlyersForHistorySync(flyers, limit);

    let flyersSynced = 0;
    const syncedMerchants: string[] = [];
    const collectedItems: FlyerItem[] = [];

    for (let i = 0; i < majorFlyers.length; i += 4) {
      const batch = majorFlyers.slice(i, i + 4);
      const results = await Promise.allSettled(
        batch.map((f) => fetchFlyerDetail(f.id, postalCode))
      );
      for (const res of results) {
        if (res.status === "fulfilled") {
          collectedItems.push(...res.value.items);
          flyersSynced += 1;
          syncedMerchants.push(res.value.flyer.merchant);
        }
      }
    }

    let enrichedCount = 0;
    let itemsToRecord = collectedItems;
    if (enrichLimit > 0 && collectedItems.length > 0) {
      const targets = pickItemsForDetailEnrichment(collectedItems, enrichLimit);
      if (targets.length > 0) {
        const enriched = await enrichItemsWithDetails(targets, postalCode, {
          maxItems: enrichLimit,
          concurrency: 16,
          timeoutMs: 3500,
        });
        const enrichedById = new Map(enriched.items.map((it) => [it.id, it]));
        enrichedCount = enriched.items.length - enriched.failedCount;
        itemsToRecord = collectedItems.map((it) => enrichedById.get(it.id) ?? it);
      }
    }

    const itemsRecorded = await recordPriceSnapshotsStore(itemsToRecord, postalCode, {
      allowUpdate: enrichedCount > 0,
    });
    const dbStats = await getDatabaseSummaryStatsStore();

    return NextResponse.json({
      ok: true,
      postalCode,
      flyersSynced,
      itemsRecorded,
      enrichedCount,
      syncedMerchants,
      dbStats,
    });
  } catch (error) {
    console.error("[API /sync-flyers]", error);
    return NextResponse.json(
      { error: "Erreur lors de la synchronisation des circulaires." },
      { status: 500 }
    );
  }
}
