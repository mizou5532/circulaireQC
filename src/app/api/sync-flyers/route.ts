import { NextRequest, NextResponse } from "next/server";
import { getDatabaseSummaryStats, recordPriceSnapshots } from "@/lib/db";
import { fetchFlyerDetail, fetchFlyersByPostalCode, sanitizePostalCode } from "@/lib/flipp";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  try {
    const body = (await request.json().catch(() => ({}))) as {
      postalCode?: string;
      limit?: number;
    };
    const postalCode = sanitizePostalCode(body.postalCode);
    const limit = Math.min(Math.max(Number(body.limit ?? 8), 1), 20);

    const { flyers } = await fetchFlyersByPostalCode(postalCode, true);
    const majorFlyers = flyers.filter((f) => f.isMajorQuebecGrocery).slice(0, limit);

    let flyersSynced = 0;
    let itemsRecorded = 0;
    const syncedMerchants: string[] = [];

    // Fetch sequentially in small batches to stay polite with upstream API
    for (let i = 0; i < majorFlyers.length; i += 3) {
      const batch = majorFlyers.slice(i, i + 3);
      const results = await Promise.allSettled(
        batch.map((f) => fetchFlyerDetail(f.id, postalCode))
      );
      for (const res of results) {
        if (res.status === "fulfilled") {
          const inserted = recordPriceSnapshots(res.value.items, postalCode);
          itemsRecorded += inserted;
          flyersSynced += 1;
          syncedMerchants.push(res.value.flyer.merchant);
        }
      }
    }

    const dbStats = getDatabaseSummaryStats();

    return NextResponse.json({
      ok: true,
      postalCode,
      flyersSynced,
      itemsRecorded,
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
