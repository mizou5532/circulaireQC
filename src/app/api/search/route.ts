import { NextRequest, NextResponse } from "next/server";
import { recordPriceSnapshotsStore } from "@/lib/storage";
import { enrichFlyerItemsWithDetails, sanitizePostalCode, searchFlyerItems } from "@/lib/flipp";
import { passesFoodGuard } from "@/lib/query-relevance";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  try {
    const q = (request.nextUrl.searchParams.get("q") ?? "").trim();
    const postalCode = sanitizePostalCode(request.nextUrl.searchParams.get("postalCode"));

    if (!q) {
      return NextResponse.json({ query: "", postalCode, items: [] });
    }

    // V3.6.1 (retest 14) : garde non alimentaire appliquée AUSSI côté serveur (Revlon « beurre pour
    // les lèvres », guitare « crème au beurre », plumeur de poulets, Subway…). Avant, seul le
    // Comparateur du navigateur filtrait : un client en cache, les Favoris et l'historique de prix
    // recevaient encore ces articles. Une recherche non alimentaire (« savon ») reste permise.
    const rawItems = (await searchFlyerItems(q, postalCode)).filter((it) => passesFoodGuard(it, q));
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
