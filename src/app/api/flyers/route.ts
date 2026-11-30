import { NextRequest, NextResponse } from "next/server";
import { getDatabaseSummaryStatsStore } from "@/lib/storage";
import { fetchFlyersByPostalCode } from "@/lib/flipp";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  try {
    const postalCode = request.nextUrl.searchParams.get("postalCode");
    const refresh = request.nextUrl.searchParams.get("refresh") === "1";

    const data = await fetchFlyersByPostalCode(postalCode, refresh);
    const dbStats = await getDatabaseSummaryStatsStore();

    return NextResponse.json({
      ...data,
      dbStats,
    });
  } catch (error) {
    console.error("[API /flyers]", error);
    return NextResponse.json(
      { error: "Impossible de charger les circulaires pour ce code postal." },
      { status: 502 }
    );
  }
}
