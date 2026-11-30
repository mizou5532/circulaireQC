import { NextRequest, NextResponse } from "next/server";
import {
  enrichFlyerItemsWithDetails,
  fetchFlyerDetail,
  fetchFlyersByPostalCode,
  sanitizePostalCode,
} from "@/lib/flipp";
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

const CORE_QC_BANNERS = ["maxi", "super c", "iga", "metro", "provigo", "walmart", "adonis"];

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
  presentMerchantNames: Set<string>
): Promise<boolean> {
  const missingCore = CORE_QC_BANNERS.filter(
    (b) => !Array.from(presentMerchantNames).some((m) => m.includes(b))
  );
  if (missingCore.length === 0) {
    seededUntilByPostal.set(postalCode, Date.now() + SEED_TTL_MS);
    return false;
  }

  const seededUntil = seededUntilByPostal.get(postalCode) ?? 0;
  if (Date.now() < seededUntil) return false;

  const existing = inflightSeedByPostal.get(postalCode);
  if (existing) {
    await existing;
    return true;
  }

  let seededAny = false;
  const job = (async () => {
    try {
      const { flyers } = await fetchFlyersByPostalCode(postalCode);
      const seenMerchants = new Set<string>();
      const targets = flyers
        .filter((f) => {
          const low = f.merchant.toLowerCase();
          const isMissingCore = missingCore.some((b) => low.includes(b));
          if (!isMissingCore) return false;
          if (seenMerchants.has(low)) return false;
          seenMerchants.add(low);
          return true;
        })
        .slice(0, 7);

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
  // Collect top visible promo items missing unitInfo (up to 16) and enrich in parallel (~140 ms, cached 30 min)
  const pool: PromoDealItem[] = [];
  const seen = new Set<number>();
  for (const list of [
    report.biggestSurprises,
    report.proteinShocks.slice(0, 6),
    report.pantryDairyHits.slice(0, 6),
    report.produceSurprises.slice(0, 4),
  ]) {
    for (const it of list) {
      if (seen.has(it.id)) continue;
      seen.add(it.id);
      if (!it.unitInfo) pool.push(it);
      if (pool.length >= 16) break;
    }
    if (pool.length >= 16) break;
  }

  if (pool.length === 0) return report;

  const enriched = await enrichFlyerItemsWithDetails(pool, postalCode, 16);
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
    loyaltyAndFlash: applyEnrichment(report.loyaltyAndFlash),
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

    const cacheKey = `promos:v2:${postalCode}:${halalOnly ? "1" : "0"}:${noTrapsOnly ? "1" : "0"}:${merchants.join(",")}`;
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
      limit: 1000,
    });

    // Guarantee all 7 core Quebec grocery banners are represented (not just whichever flyer was last opened!)
    if (merchants.length === 0) {
      const present = new Set(activeRows.map((r) => r.merchant_name.toLowerCase()));
      const didSeed = await ensureCoreBannersSeeded(postalCode, present);
      if (didSeed) {
        const reloaded = await getWeeklyRecordCandidatesStore({
          postalCode,
          limit: 1000,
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
