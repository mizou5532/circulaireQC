import { NextRequest, NextResponse } from "next/server";
import { getDatabaseSummaryStatsStore } from "@/lib/storage";
import { fetchFlyersByPostalCode } from "@/lib/flipp";
import { cacheHeadersFor, NO_STORE } from "@/lib/http-cache";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  try {
    const postalCode = request.nextUrl.searchParams.get("postalCode");
    const refresh = request.nextUrl.searchParams.get("refresh") === "1";

    const data = await fetchFlyersByPostalCode(postalCode, refresh);
    const dbStats = await getDatabaseSummaryStatsStore();

    // Audit déc. 2026 (§3.1) : liste complète = partagée par le CDN ; « Actualiser » ou une liste
    // incomplète (Costco muet) = jamais mise en cache.
    return NextResponse.json(
      {
        ...data,
        dbStats,
      },
      { headers: refresh ? { "Cache-Control": NO_STORE } : cacheHeadersFor(data.complete) }
    );
  } catch (error) {
    console.error("[API /flyers]", error);
    return NextResponse.json(
      { error: "Impossible de charger les circulaires pour ce code postal." },
      { status: 502, headers: { "Cache-Control": NO_STORE } }
    );
  }
}
