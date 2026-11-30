import { NextRequest, NextResponse } from "next/server";
import { computeProductSimilarity, isWithinPriceFence } from "@/lib/analytics";
import {
  fetchFlyerDetail,
  fetchFlyersByPostalCode,
  sanitizePostalCode,
  searchFlyerItems,
} from "@/lib/flipp";
import {
  containsPorkOrAlcohol,
  detectDietaryTags,
  detectFlyerTraps,
  detectLoyaltyReward,
  detectShrinkflation,
  estimateQuickDealScore10,
  formatCAD,
  parseNormalizedUnit,
} from "@/lib/pricing";
import { resolveHighResBannerLogo } from "@/lib/search-taxonomy";
import {
  countSnapshotsForPostalCodeStore,
  getStorageBackend,
  getWeeklyRecordCandidatesStore,
  recordPriceSnapshotsStore,
} from "@/lib/storage";
import type {
  FlyerItem,
  GroceryAisle,
  WeeklyRecordItem,
  WeeklyRecordsResponse,
} from "@/lib/types";

export const dynamic = "force-dynamic";

const inflightSeed = new Map<string, Promise<void>>();

function extractSaleStoryPercent(saleStory?: string | null): number | null {
  if (!saleStory) return null;
  if (/moiti[eé]\s*prix|50\s*%/i.test(saleStory)) return 50;
  const m = saleStory.match(/(\d{2})\s*%/);
  if (!m) return null;
  const val = Number.parseInt(m[1], 10);
  return val >= 15 && val <= 75 ? val : null;
}

async function ensureSeeded(postalCode: string): Promise<void> {
  if ((await countSnapshotsForPostalCodeStore(postalCode)) >= 80) return;

  const existing = inflightSeed.get(postalCode);
  if (existing) {
    await existing;
    return;
  }

  const job = (async () => {
    try {
      const { flyers } = await fetchFlyersByPostalCode(postalCode);
      const seen = new Set<string>();
      const targets = flyers
        .filter((f) => {
          if (!f.isMajorQuebecGrocery) return false;
          const k = f.merchant.toLowerCase();
          if (seen.has(k)) return false;
          seen.add(k);
          return true;
        })
        .slice(0, 6);

      const results = await Promise.allSettled(
        targets.map((f) => fetchFlyerDetail(f.id, postalCode))
      );
      for (const r of results) {
        if (r.status === "fulfilled") {
          await recordPriceSnapshotsStore(r.value.items, postalCode);
        }
      }
    } finally {
      inflightSeed.delete(postalCode);
    }
  })();

  inflightSeed.set(postalCode, job);
  await job;
}

export async function GET(request: NextRequest) {
  try {
    const sp = request.nextUrl.searchParams;
    const postalCode = sanitizePostalCode(sp.get("postalCode"));
    const halalOnly = sp.get("halal") === "1";
    const merchantsParam = (sp.get("merchants") ?? "").trim();
    const merchants = merchantsParam
      ? merchantsParam
          .split(",")
          .map((m) => m.trim())
          .filter(Boolean)
      : undefined;

    await ensureSeeded(postalCode);

    const { activeRows, historyByKey } = await getWeeklyRecordCandidatesStore({
      postalCode,
      merchants,
      limit: 650,
    });

    // Build normalized FlyerItem pool from DB active snapshots
    const itemPool = new Map<number, FlyerItem>();
    for (const r of activeRows) {
      if (!Number.isFinite(r.price) || r.price <= 0) continue;

      const combinedText = `${r.product_name} ${r.sale_story ?? ""}`;
      if (halalOnly && containsPorkOrAlcohol(combinedText)) continue;

      const dietaryTags = detectDietaryTags(r.product_name, r.merchant_name, null, r.sale_story);
      if (halalOnly && !dietaryTags.includes("halal")) continue;

      const validOriginal =
        r.original_price &&
        r.original_price > r.price &&
        r.original_price <= r.price * 2.6
          ? r.original_price
          : null;

      const discountPercent = validOriginal
        ? Math.round(((validOriginal - r.price) / validOriginal) * 100)
        : extractSaleStoryPercent(r.sale_story);

      const parsedUnit = parseNormalizedUnit(r.price, r.product_name, r.sale_story);
      const unitInfo =
        parsedUnit ??
        (r.unit_badge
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
          : null);

      const baseItem: FlyerItem = {
        id: r.flyer_item_id,
        flyerId: r.flyer_id,
        merchant: r.merchant_name,
        merchantId: r.merchant_id ?? undefined,
        merchantLogo: resolveHighResBannerLogo(r.merchant_name, null),
        name: r.product_name,
        brand: r.brand,
        description: null,
        saleStory: r.sale_story,
        price: r.price,
        originalPrice: validOriginal,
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
        dietaryTags,
        loyaltyInfo: detectLoyaltyReward(r.price, r.merchant_name, r.product_name, r.sale_story),
        shrinkflation: detectShrinkflation(r.product_name, unitInfo),
        trapWarnings: detectFlyerTraps({
          name: r.product_name,
          price: r.price,
          saleStory: r.sale_story,
          validFrom: r.valid_from,
          validTo: r.valid_to,
        }),
      };

      if (!itemPool.has(baseItem.id)) {
        itemPool.set(baseItem.id, baseItem);
      }
    }

    // In Halal mode, enrich with live Halal search items (strictly excluding pork/alcohol)
    if (halalOnly) {
      const [halalLive, zabihaLive] = await Promise.all([
        searchFlyerItems("halal", postalCode).catch(() => []),
        searchFlyerItems("zabiha", postalCode).catch(() => []),
      ]);
      const merchantAllowedSet = merchants?.length
        ? new Set(merchants.map((m) => m.toLowerCase()))
        : null;

      for (const live of [...halalLive, ...zabihaLive]) {
        if (live.price === null || live.price <= 0) continue;
        if (containsPorkOrAlcohol(`${live.name} ${live.description ?? ""} ${live.saleStory ?? ""}`)) {
          continue;
        }
        if (merchantAllowedSet && !merchantAllowedSet.has(live.merchant.toLowerCase())) {
          continue;
        }
        if (!itemPool.has(live.id)) {
          itemPool.set(live.id, {
            ...live,
            dietaryTags: Array.from(new Set([...(live.dietaryTags ?? []), "halal"])),
          });
        }
      }
    }

    const historicalLows: WeeklyRecordItem[] = [];
    const rareDiscounts: WeeklyRecordItem[] = [];

    const seenHistKeys = new Set<string>();
    const seenRareKeys = new Set<string>();

    for (const item of itemPool.values()) {
      if (item.price === null || item.price <= 0) continue;
      const quickScore10 = estimateQuickDealScore10(item);

      // Check verified multi-week history using ONS anti-outlier fence + strict product similarity
      const rawHistory = historyByKey.get(item.normalizedKey) ?? [];
      const verifiedHist = rawHistory.filter((h) => {
        if (!isWithinPriceFence(h.price, item.price!)) return false;
        const sim = computeProductSimilarity(item.name, h.product_name);
        return sim.exactBrandMatch ? sim.score >= 0.5 : sim.score >= 0.58;
      });

      const weekMinMap = new Map<string, number>();
      for (const h of verifiedHist) {
        const prev = weekMinMap.get(h.observed_week);
        if (prev === undefined || h.price < prev) {
          weekMinMap.set(h.observed_week, h.price);
        }
      }

      const weeklyPrices = Array.from(weekMinMap.values()).sort((a, b) => a - b);
      const weeksCount = weeklyPrices.length;
      const histMin = weeksCount > 0 ? weeklyPrices[0] : null;
      const histMax = weeksCount > 0 ? weeklyPrices[weeklyPrices.length - 1] : null;
      const histMedian =
        weeksCount > 0 ? weeklyPrices[Math.floor(weeklyPrices.length / 2)] : null;

      // Category 1: Verified Historical Low (2+ distinct weeks, current <= min, real drop vs history)
      if (
        weeksCount >= 2 &&
        histMin !== null &&
        histMax !== null &&
        item.price <= histMin + 0.01 &&
        item.price < histMax - 0.05 &&
        !seenHistKeys.has(item.normalizedKey)
      ) {
        seenHistKeys.add(item.normalizedKey);
        const dropPct =
          histMedian && histMedian > item.price
            ? Math.round(((histMedian - item.price) / histMedian) * 100)
            : null;
        historicalLows.push({
          ...item,
          recordKind: "historical_low",
          recordLabel:
            dropPct && dropPct >= 5
              ? `🏆 Plus bas (${weeksCount} sem. · -${dropPct} %)`
              : `🏆 Plus bas sur ${weeksCount} sem.`,
          historicalMin: histMin,
          historicalMedian: histMedian,
          historicalWeeksCount: weeksCount,
          quickScore10,
        });
      }

      // Category 2: Rare & Shock Discounts (verified >= 35% off regular OR Quebec staple shock >= 8.2/10)
      const hasRarePercent =
        item.discountPercent !== null &&
        item.discountPercent >= 35 &&
        item.discountPercent <= 75;
      const hasShockScore = quickScore10 >= 8.2;

      if ((hasRarePercent || hasShockScore) && !seenRareKeys.has(item.normalizedKey)) {
        seenRareKeys.add(item.normalizedKey);
        rareDiscounts.push({
          ...item,
          recordKind: "rare_discount",
          recordLabel: hasRarePercent
            ? `💎 Rabais rare -${item.discountPercent} %`
            : `💎 Prix choc ${quickScore10.toFixed(1).replace(".", ",")}/10`,
          historicalMin: histMin,
          historicalMedian: histMedian,
          historicalWeeksCount: weeksCount,
          quickScore10,
        });
      }
    }

    // Sort cleanly: highest score / biggest drop first
    historicalLows.sort((a, b) => {
      if (b.quickScore10 !== a.quickScore10) return b.quickScore10 - a.quickScore10;
      return b.historicalWeeksCount - a.historicalWeeksCount;
    });

    rareDiscounts.sort((a, b) => {
      const da = a.discountPercent ?? 0;
      const db = b.discountPercent ?? 0;
      if (b.quickScore10 !== a.quickScore10) return b.quickScore10 - a.quickScore10;
      return db - da;
    });

    const payload: WeeklyRecordsResponse = {
      postalCode,
      halalOnly,
      historicalLows: historicalLows.slice(0, 16),
      rareDiscounts: rareDiscounts.slice(0, 20),
      totalAnalyzed: itemPool.size,
      backend: getStorageBackend(),
    };

    return NextResponse.json(payload);
  } catch (error) {
    console.error("[API /records]", error);
    return NextResponse.json(
      { error: "Impossible de charger les records et raretés de la semaine." },
      { status: 500 }
    );
  }
}
