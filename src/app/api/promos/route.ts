import { NextRequest, NextResponse } from "next/server";
import {
  enrichFlyerItemsWithDetails,
  fetchFlyerDetail,
  fetchFlyersByPostalCode,
  sanitizePostalCode,
} from "@/lib/flipp";
import { classifyFlyerSchedule } from "@/lib/offer-timing";
import { formatPackSizeLabel } from "@/lib/pricing";
import {
  buildWeeklyPromosReport,
  type PromoDealItem,
  type WeeklyPromosResponse,
} from "@/lib/promos-engine";
import {
  getStorageBackend,
  getWeeklyRecordCandidatesStore,
  recordPriceSnapshotsStore,
} from "@/lib/storage";
import type { FlyerItem, FlyerSummary } from "@/lib/types";

export const dynamic = "force-dynamic";

const CORE_QC_BANNERS = [
  "maxi",
  "super c",
  "iga",
  "metro",
  "provigo",
  "walmart",
  "adonis",
  "costco",
  "tigre",
];

interface CachedPromosEntry {
  expiresAt: number;
  data: WeeklyPromosResponse;
}

const promosReportCache = new Map<string, CachedPromosEntry>();
const REPORT_CACHE_TTL_MS = 15 * 60 * 1000;

/**
 * Loads live circular items directly for all major Quebec grocery banners (active AND upcoming weeks,
 * up to 2 circulars per period per banner so secondary booklets like Super C Christmas never block
 * the main 280-item weekly circular!). Cached 15 min inside `fetchFlyerDetail`.
 */
async function collectLiveCoreGroceryItems(
  postalCode: string,
  allowedMerchants?: string[]
): Promise<FlyerItem[]> {
  try {
    const { flyers } = await fetchFlyersByPostalCode(postalCode);
    const allowedSet =
      allowedMerchants && allowedMerchants.length > 0
        ? new Set(allowedMerchants.map((m) => m.toLowerCase().trim()))
        : null;

    const rankedFlyers = [...flyers].sort(
      (a, b) => classifyFlyerSchedule(a).sortRank - classifyFlyerSchedule(b).sortRank
    );

    // Pick up to 2 active + 2 upcoming flyers per core banner (covers multi-flyer chains like Super C / Metro / IGA!)
    const slotCounts = new Map<string, number>();
    const targetFlyers: FlyerSummary[] = [];

    for (const f of rankedFlyers) {
      const low = f.merchant.toLowerCase().trim();
      if (allowedSet) {
        const matchAllowed = Array.from(allowedSet).some(
          (am) => low.includes(am) || am.includes(low)
        );
        if (!matchAllowed) continue;
      } else {
        const matchedCore = CORE_QC_BANNERS.find((b) => low.includes(b));
        if (!matchedCore && !f.isMajorQuebecGrocery) continue;
      }

      const sched = classifyFlyerSchedule(f);
      const slotKey = `${low}::${sched.isUpcoming ? "up" : "act"}`;
      const count = slotCounts.get(slotKey) ?? 0;
      const isTopCore = CORE_QC_BANNERS.some((b) => low.includes(b));
      const maxPerSlot = isTopCore ? 2 : 1;
      if (count >= maxPerSlot) continue;

      slotCounts.set(slotKey, count + 1);
      targetFlyers.push(f);
      if (targetFlyers.length >= 24) break;
    }

    if (targetFlyers.length === 0) return [];

    const settled = await Promise.allSettled(
      targetFlyers.map((f) => fetchFlyerDetail(f.id, postalCode))
    );

    const allLiveItems: FlyerItem[] = [];
    for (const r of settled) {
      if (r.status === "fulfilled" && r.value.items.length > 0) {
        allLiveItems.push(...r.value.items);
      }
    }

    // Background snapshot recording (non-blocking for user response speed)
    if (allLiveItems.length > 0) {
      void recordPriceSnapshotsStore(allLiveItems.slice(0, 900), postalCode).catch(() => {});
    }

    return allLiveItems;
  } catch {
    return [];
  }
}

async function enrichPromosReportUnits(
  report: WeeklyPromosResponse,
  postalCode: string
): Promise<WeeklyPromosResponse> {
  const pool: PromoDealItem[] = [];
  const seen = new Set<number>();
  for (const list of [
    report.biggestSurprises,
    (report.frontPageSpotlights ?? []).flatMap((s) => s.items.slice(0, 3)),
    report.proteinShocks.slice(0, 8),
    report.pantryDairyHits.slice(0, 8),
  ]) {
    for (const it of list) {
      if (seen.has(it.id)) continue;
      seen.add(it.id);
      if (!it.unitInfo) pool.push(it);
      if (pool.length >= 24) break;
    }
    if (pool.length >= 24) break;
  }

  if (pool.length === 0) return report;

  const enriched = await enrichFlyerItemsWithDetails(pool, postalCode, 24);
  const byId = new Map(enriched.map((it) => [it.id, it]));

  const applyEnrichment = (items: PromoDealItem[]): PromoDealItem[] =>
    items.map((item) => {
      const e = byId.get(item.id);
      if (!e || !e.unitInfo) return item;
      return {
        ...item,
        brand: e.brand ?? item.brand,
        description: e.description ?? item.description,
        unitInfo: e.unitInfo,
        formatLabel: formatPackSizeLabel(e.unitInfo),
      };
    });

  return {
    ...report,
    biggestSurprises: applyEnrichment(report.biggestSurprises),
    frontPageSpotlights: report.frontPageSpotlights?.map((s) => ({
      ...s,
      items: applyEnrichment(s.items),
    })),
    proteinShocks: applyEnrichment(report.proteinShocks),
    produceSurprises: applyEnrichment(report.produceSurprises),
    pantryDairyHits: applyEnrichment(report.pantryDairyHits),
    beveragesSnacksHits: report.beveragesSnacksHits
      ? applyEnrichment(report.beveragesSnacksHits)
      : undefined,
    loyaltyAndFlash: applyEnrichment(report.loyaltyAndFlash),
    allGreatDeals: report.allGreatDeals ? applyEnrichment(report.allGreatDeals) : undefined,
  };
}

export async function GET(request: NextRequest) {
  try {
    const sp = request.nextUrl.searchParams;
    const postalCode = sanitizePostalCode(sp.get("postalCode"));
    const halalOnly = sp.get("halal") === "1";
    const noTrapsOnly = sp.get("noTraps") === "1";
    const forceRefresh = sp.get("refresh") === "1";
    const merchantsParam = sp.get("merchants") ?? "";
    const merchants = merchantsParam
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean)
      .sort();

    const cacheKey = `promos:v42:${postalCode}:${halalOnly ? "1" : "0"}:${noTrapsOnly ? "1" : "0"}:${merchants.join(",")}`;
    if (!forceRefresh) {
      const cached = promosReportCache.get(cacheKey);
      if (cached && Date.now() < cached.expiresAt) {
        return NextResponse.json(cached.data, {
          headers: { "Cache-Control": "private, max-age=300" },
        });
      }
    }

    // Fetch BOTH live circulars of major grocery chains (with exact Page 1 items!) AND DB historical snapshots in parallel!
    const [liveItems, { activeRows, historyByKey }] = await Promise.all([
      collectLiveCoreGroceryItems(postalCode, merchants.length > 0 ? merchants : undefined),
      getWeeklyRecordCandidatesStore({
        postalCode,
        merchants: merchants.length > 0 ? merchants : undefined,
        limit: 1800,
      }),
    ]);

    const baseReport = buildWeeklyPromosReport({
      postalCode,
      halalOnly,
      noTrapsOnly,
      backend: getStorageBackend(),
      activeRows,
      liveItems,
      historyByKey,
    });

    const report = await enrichPromosReportUnits(baseReport, postalCode);
    promosReportCache.set(cacheKey, {
      expiresAt: Date.now() + REPORT_CACHE_TTL_MS,
      data: report,
    });

    return NextResponse.json(report, {
      headers: { "Cache-Control": "private, max-age=300" },
    });
  } catch (error) {
    console.error("[API /promos GET]", error);
    return NextResponse.json(
      { error: "Impossible de charger les grandes promotions de la semaine." },
      { status: 500 }
    );
  }
}
