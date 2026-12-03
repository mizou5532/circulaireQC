import { NextRequest, NextResponse } from "next/server";
import { resolveFavoriteComparisonPlan } from "@/lib/favorite-filters";
import { enrichFlyerItemsWithDetails, sanitizePostalCode, searchFlyerItems } from "@/lib/flipp";
import { passesFoodGuard } from "@/lib/query-relevance";
import { recordPriceSnapshotsStore } from "@/lib/storage";
import type { FlyerItem } from "@/lib/types";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  try {
    const q = (request.nextUrl.searchParams.get("q") ?? "").trim();
    const label = (request.nextUrl.searchParams.get("label") ?? "").trim();
    const broad = request.nextUrl.searchParams.get("broad") === "1";
    const postalCode = sanitizePostalCode(request.nextUrl.searchParams.get("postalCode"));

    if (!q && !label) {
      return NextResponse.json({ query: "", postalCode, items: [] });
    }

    if (broad) {
      const plan = resolveFavoriteComparisonPlan({
        query: q || label,
        label: label || q,
      });

      const batches = await Promise.all(
        plan.searchQueries.map((sq) => searchFlyerItems(sq, postalCode).catch(() => [] as FlyerItem[]))
      );

      const seenIds = new Set<number>();
      const mergedRaw: FlyerItem[] = [];
      for (const batch of batches) {
        for (const it of batch) {
          if (seenIds.has(it.id)) continue;
          if (!passesFoodGuard(it, plan.intentQuery)) continue;
          seenIds.add(it.id);
          mergedRaw.push(it);
        }
      }

      const items = await enrichFlyerItemsWithDetails(mergedRaw, postalCode, 24);
      if (items.length > 0) {
        await recordPriceSnapshotsStore(items, postalCode);
      }

      return NextResponse.json({
        query: q,
        intentQuery: plan.intentQuery,
        queriesUsed: plan.searchQueries,
        familyLabel: plan.familyLabel,
        postalCode,
        items,
      });
    }

    // Standard single-query search (Comparateur)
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
