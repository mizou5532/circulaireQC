import { NextRequest, NextResponse } from "next/server";
import { buildProductAnalytics } from "@/lib/analytics";
import { sanitizePostalCode } from "@/lib/flipp";
import type { TimeRangeKey } from "@/lib/types";

export const dynamic = "force-dynamic";

const VALID_RANGES = new Set<TimeRangeKey>(["30d", "90d", "180d", "365d"]);

export async function GET(request: NextRequest) {
  try {
    const sp = request.nextUrl.searchParams;
    const name = (sp.get("name") ?? "").trim();
    if (!name) {
      return NextResponse.json({ error: "Paramètre 'name' requis." }, { status: 400 });
    }

    const itemIdRaw = sp.get("itemId");
    const parsedItemId = itemIdRaw ? Number.parseInt(itemIdRaw, 10) : null;
    const priceRaw = sp.get("price");
    const origRaw = sp.get("originalPrice");
    const price = priceRaw ? Number.parseFloat(priceRaw) : null;
    const originalPrice = origRaw ? Number.parseFloat(origRaw) : null;
    const merchant = (sp.get("merchant") ?? "Épicerie QC").trim();
    const brand = sp.get("brand");
    const description = sp.get("description");
    const postPriceText = sp.get("postPriceText");
    const saleStory = sp.get("saleStory");
    const isRebateOnly = sp.get("isRebateOnly") === "1" || sp.get("isRebateOnly") === "true";
    const postalCode = sanitizePostalCode(sp.get("postalCode"));
    // Audit déc. 2026 (§6.1) : la note que la carte affiche ; la fiche reprend ce chiffre tel quel.
    const score10Raw = sp.get("score10");
    const score10 = score10Raw ? Number.parseFloat(score10Raw) : null;
    const rangeParam = (sp.get("range") ?? "90d") as TimeRangeKey;
    const range: TimeRangeKey = VALID_RANGES.has(rangeParam) ? rangeParam : "90d";

    const analytics = await buildProductAnalytics({
      itemId: parsedItemId !== null && Number.isFinite(parsedItemId) ? parsedItemId : null,
      name,
      brand,
      price: price !== null && Number.isFinite(price) ? price : null,
      originalPrice: originalPrice !== null && Number.isFinite(originalPrice) ? originalPrice : null,
      merchant,
      description,
      postPriceText,
      saleStory,
      isRebateOnly,
      postalCode,
      range,
      score10: score10 !== null && Number.isFinite(score10) && score10 >= 1 && score10 <= 10 ? score10 : null,
    });

    return NextResponse.json(analytics);
  } catch (error) {
    console.error("[API /analytics]", error);
    return NextResponse.json(
      { error: "Impossible de calculer les statistiques de ce produit." },
      { status: 500 }
    );
  }
}
