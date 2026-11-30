import { NextRequest, NextResponse } from "next/server";
import { recordPriceSnapshotsStore } from "@/lib/storage";
import { enrichFlyerItemsWithDetails, sanitizePostalCode, searchFlyerItems } from "@/lib/flipp";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  try {
    const q = (request.nextUrl.searchParams.get("q") ?? "").trim();
    const postalCode = sanitizePostalCode(request.nextUrl.searchParams.get("postalCode"));

    if (!q) {
      return NextResponse.json({ query: "", postalCode, items: [] });
    }

    const rawItems = await searchFlyerItems(q, postalCode);
    const items = await enrichFlyerItemsWithDetails(rawItems, postalCode, 16);
    if (items.length > 0) {
      await recordPriceSnapshotsStore(items, postalCode);
    }

    return NextResponse.json({
      query: q,
      postalCode,
      items,
    });
  } catch (error) {
    console.error("[API /search]", error);
    return NextResponse.json(
      { error: "Erreur lors de la recherche multi-magasins." },
      { status: 502 }
    );
  }
}
