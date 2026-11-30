import { NextRequest, NextResponse } from "next/server";
import {
  countSnapshotsForPostalCodeStore,
  getDatabaseSummaryStatsStore,
  getTopWeeklyDealsStore,
  recordPriceSnapshotsStore,
} from "@/lib/storage";
import {
  fetchFlyerDetail,
  fetchFlyersByPostalCode,
  sanitizePostalCode,
  searchFlyerItems,
} from "@/lib/flipp";
import {
  detectDietaryTags,
  detectLoyaltyReward,
  detectShrinkflation,
  formatCAD,
} from "@/lib/pricing";
import type { FlyerItem, GroceryAisle } from "@/lib/types";
import { classifyAisle, estimateQuickDealScore10 } from "@/lib/pricing";
import { passesFoodGuard } from "@/lib/query-relevance";

/**
 * V3.5 (B22) — « Vedettes de la semaine » : UNIQUEMENT des aliments vendus par des épiceries
 * (plus jamais de chaîne zinguée Princess Auto à 0,99 $), triés par note d'aubaine /10.
 */
function keepFoodDealsOnly(items: FlyerItem[], limit: number): FlyerItem[] {
  return items
    .map((it) => ({ ...it, aisle: classifyAisle(it.name, it.description) }))
    .filter((it) => it.aisle !== "Pharmacie & maison" && passesFoodGuard(it, ""))
    .map((it) => ({ it, score: it.price === null ? 0 : estimateQuickDealScore10(it) }))
    .sort((a, b) => b.score - a.score || (a.it.price ?? 999) - (b.it.price ?? 999) || a.it.id - b.it.id)
    .slice(0, limit)
    .map((x) => x.it);
}

export const dynamic = "force-dynamic";

const inflightSeedByPostal = new Map<string, Promise<void>>();

async function ensurePostalCodeSeeded(postalCode: string): Promise<void> {
  if ((await countSnapshotsForPostalCodeStore(postalCode)) >= 120) return;

  const existing = inflightSeedByPostal.get(postalCode);
  if (existing) {
    await existing;
    return;
  }

  const job = (async () => {
    try {
      const { flyers } = await fetchFlyersByPostalCode(postalCode);
      const seenMerchants = new Set<string>();
      const targets = flyers
        .filter((f) => {
          if (!f.isMajorQuebecGrocery) return false;
          const mKey = f.merchant.toLowerCase();
          if (seenMerchants.has(mKey)) return false;
          seenMerchants.add(mKey);
          return true;
        })
        .slice(0, 7);

      const results = await Promise.allSettled(
        targets.map((f) => fetchFlyerDetail(f.id, postalCode))
      );
      for (const r of results) {
        if (r.status === "fulfilled") {
          await recordPriceSnapshotsStore(r.value.items, postalCode);
        }
      }
    } finally {
      inflightSeedByPostal.delete(postalCode);
    }
  })();

  inflightSeedByPostal.set(postalCode, job);
  await job;
}

export async function GET(request: NextRequest) {
  try {
    const sp = request.nextUrl.searchParams;
    const postalCode = sanitizePostalCode(sp.get("postalCode"));
    const aisle = sp.get("aisle") || "Tous";
    const halalOnly = sp.get("halal") === "1";
    const limit = Math.min(Math.max(Number(sp.get("limit") ?? 24), 1), 60);

    // Dedicated live Halal specials mode (combines explicit halal search + Adonis/Aurès/Zabiha/Mina)
    if (halalOnly) {
      const [halalItems, zabihaItems] = await Promise.all([
        searchFlyerItems("halal", postalCode).catch(() => []),
        searchFlyerItems("zabiha", postalCode).catch(() => []),
      ]);
      const merged = new Map<number, FlyerItem>();
      for (const it of [...halalItems, ...zabihaItems]) {
        if (aisle !== "Tous" && it.aisle !== aisle) continue;
        if (!merged.has(it.id)) {
          merged.set(it.id, {
            ...it,
            dietaryTags: Array.from(new Set([...(it.dietaryTags ?? []), "halal"])),
          });
        }
      }
      const deals = keepFoodDealsOnly(Array.from(merged.values()), limit);
      const dbStats = await getDatabaseSummaryStatsStore();
      return NextResponse.json({ postalCode, aisle, halalOnly: true, deals, dbStats });
    }

    await ensurePostalCodeSeeded(postalCode);

    // Sur-échantillonnage ×3 puis filtre alimentaire (les lignes non alimentaires sont écartées)
    const rows = await getTopWeeklyDealsStore({ postalCode, aisle, limit: Math.min(180, limit * 3) });
    const rawDeals: FlyerItem[] = rows.map((r) => {
      const discountPercent =
        r.original_price && r.original_price > r.price
          ? Math.round(((r.original_price - r.price) / r.original_price) * 100)
          : null;

      const unitInfo = r.unit_badge
        ? {
            quantity: 100,
            rawUnit: r.unit_badge.includes("ml") ? "ml" : "g",
            per100g: r.per_100g,
            perLb: r.per_lb,
            per100ml: r.per_100ml,
            perUnit: null,
            displayBadge: r.unit_badge,
            secondaryBadge:
              r.per_lb && !r.unit_badge.includes("/lb") ? `${formatCAD(r.per_lb)}/lb` : null,
          }
        : null;

      return {
        id: r.flyer_item_id,
        flyerId: r.flyer_id,
        merchant: r.merchant_name,
        merchantId: r.merchant_id ?? undefined,
        merchantLogo: null,
        name: r.product_name,
        brand: r.brand,
        description: null,
        saleStory: r.sale_story,
        price: r.price,
        originalPrice: r.original_price,
        priceDisplay: formatCAD(r.price),
        prePriceText: null,
        postPriceText: null,
        cutoutImageUrl: r.cutout_image_url,
        validFrom: r.valid_from,
        validTo: r.valid_to,
        left: 0,
        right: 0,
        top: 0,
        bottom: 0,
        aisle: (r.aisle as GroceryAisle) || "Autres",
        normalizedKey: r.normalized_key,
        unitInfo,
        discountPercent,
        dietaryTags: detectDietaryTags(r.product_name, r.merchant_name, null, r.sale_story),
        loyaltyInfo: detectLoyaltyReward(r.price, r.merchant_name, r.product_name, r.sale_story),
        shrinkflation: detectShrinkflation(r.product_name, unitInfo),
      };
    });

    const deals = keepFoodDealsOnly(rawDeals, limit);
    const dbStats = await getDatabaseSummaryStatsStore();
    return NextResponse.json({ postalCode, aisle, halalOnly: false, deals, dbStats });
  } catch (error) {
    console.error("[API /deals]", error);
    return NextResponse.json(
      { error: "Impossible de charger les meilleures aubaines de la semaine." },
      { status: 500 }
    );
  }
}
