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

export const dynamic = "force-dynamic";

const CORE_QC_BANNERS = [
  "maxi",
  "super c",
  "iga",
  "metro",
  "provigo",
  "walmart",
  "adonis",
];
/** Minimum active items per core banner before triggering live flyer seeding */
const MIN_ITEMS_PER_CORE_BANNER = 20;

const inflightSeedByPostal = new Map<string, Promise<void>>();
const seededUntilByPostal = new Map<string, number>();
const SEED_TTL_MS = 30 * 60 * 1000;

interface CachedPromosEntry {
  expiresAt: number;
  data: WeeklyPromosResponse;
}

const promosReportCache = new Map<string, CachedPromosEntry>();
const REPORT_CACHE_TTL_MS = 15 * 60 * 1000;

async function ensureCoreBannersSeeded(
  postalCode: string,
  countsByMerchant: Map<string, number>,
  forceRefresh = false
): Promise<boolean> {
  const underSeededCore = CORE_QC_BANNERS.filter((b) => {
    let total = 0;
    for (const [m, count] of countsByMerchant.entries()) {
      if (m.includes(b)) total += count;
    }
    return total < MIN_ITEMS_PER_CORE_BANNER;
  });

  if (underSeededCore.length === 0) {
    seededUntilByPostal.set(postalCode, Date.now() + SEED_TTL_MS);
    return false;
  }

  const seededUntil = seededUntilByPostal.get(postalCode) ?? 0;
  if (!forceRefresh && Date.now() < seededUntil) return false;

  const existing = inflightSeedByPostal.get(postalCode);
  if (existing) {
    await existing;
    return true;
  }

  let seededAny = false;
  const job = (async () => {
    try {
      const { flyers } = await fetchFlyersByPostalCode(postalCode);
      // Rank each banner's flyers so we pick its PRIMARY active weekly grocery circular (not a tiny 3-item promo!)
      const rankedFlyers = [...flyers].sort((a, b) => {
        const sa = classifyFlyerSchedule(a);
        const sb = classifyFlyerSchedule(b);
        return sa.sortRank - sb.sortRank;
      });

      const pickedCore = new Set<string>();
      const targets = rankedFlyers
        .filter((f) => {
          const low = f.merchant.toLowerCase();
          const matchedCore = underSeededCore.find((b) => low.includes(b));
          if (!matchedCore || pickedCore.has(matchedCore)) return false;
          pickedCore.add(matchedCore);
          return true;
        })
        .slice(0, 8);

      if (targets.length > 0) {
        const results = await Promise.allSettled(
          targets.map((f) => fetchFlyerDetail(f.id, postalCode))
        );
        for (const r of results) {
          if (r.status === "fulfilled" && r.value.items.length > 0) {
            await recordPriceSnapshotsStore(r.value.items, postalCode);
            seededAny = true;
          }
        }
      }
      seededUntilByPostal.set(postalCode, Date.now() + SEED_TTL_MS);
    } finally {
      inflightSeedByPostal.delete(postalCode);
    }
  })();

  inflightSeedByPostal.set(postalCode, job);
  await job;
  return seededAny;
}

async function enrichPromosReportUnits(
  report: WeeklyPromosResponse,
  postalCode: string
): Promise<WeeklyPromosResponse> {
  // Collect top visible promo items missing unitInfo (up to 24) and enrich in parallel (cached 30 min)
  const pool: PromoDealItem[] = [];
  const seen = new Set<number>();
  for (const list of [
    report.biggestSurprises,
    report.proteinShocks.slice(0, 8),
    report.pantryDairyHits.slice(0, 8),
    report.produceSurprises.slice(0, 6),
    (report.beveragesSnacksHits ?? []).slice(0, 6),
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

    const cacheKey = `promos:v41:${postalCode}:${halalOnly ? "1" : "0"}:${noTrapsOnly ? "1" : "0"}:${merchants.join(",")}`;
    if (!forceRefresh) {
      const cached = promosReportCache.get(cacheKey);
      if (cached && Date.now() < cached.expiresAt) {
        return NextResponse.json(cached.data, {
          headers: { "Cache-Control": "private, max-age=300" },
        });
      }
    }

    let { activeRows, historyByKey } = await getWeeklyRecordCandidatesStore({
      postalCode,
      merchants: merchants.length > 0 ? merchants : undefined,
      limit: 1800,
    });

    // Guarantee all 7 core Quebec grocery banners are thoroughly seeded (>= 20 items each)
    if (merchants.length === 0) {
      const countsByMerchant = new Map<string, number>();
      for (const r of activeRows) {
        const key = r.merchant_name.toLowerCase();
        countsByMerchant.set(key, (countsByMerchant.get(key) ?? 0) + 1);
      }
      const didSeed = await ensureCoreBannersSeeded(postalCode, countsByMerchant, forceRefresh);
      if (didSeed) {
        const reloaded = await getWeeklyRecordCandidatesStore({
          postalCode,
          limit: 1800,
        });
        activeRows = reloaded.activeRows;
        historyByKey = reloaded.historyByKey;
      }
    }

    const baseReport = buildWeeklyPromosReport({
      postalCode,
      halalOnly,
      noTrapsOnly,
      backend: getStorageBackend(),
      activeRows,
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
