import { NextRequest, NextResponse } from "next/server";
import {
  fetchFlyerDetail,
  fetchFlyersByPostalCode,
  sanitizePostalCode,
} from "@/lib/flipp";
import { buildWeeklyPromosReport } from "@/lib/promos-engine";
import {
  countSnapshotsForPostalCodeStore,
  getStorageBackend,
  getWeeklyRecordCandidatesStore,
  recordPriceSnapshotsStore,
} from "@/lib/storage";

export const dynamic = "force-dynamic";

const inflightSeedByPostal = new Map<string, Promise<void>>();

async function ensureSeeded(postalCode: string): Promise<void> {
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
    const halalOnly = sp.get("halal") === "1";
    const noTrapsOnly = sp.get("noTraps") === "1";
    const merchantsParam = sp.get("merchants") ?? "";
    const merchants = merchantsParam
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);

    await ensureSeeded(postalCode);

    const { activeRows, historyByKey } = await getWeeklyRecordCandidatesStore({
      postalCode,
      merchants: merchants.length > 0 ? merchants : undefined,
      limit: 750,
    });

    const report = buildWeeklyPromosReport({
      postalCode,
      halalOnly,
      noTrapsOnly,
      backend: getStorageBackend(),
      activeRows,
      historyByKey,
    });

    return NextResponse.json(report, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    console.error("[API /promos GET]", error);
    return NextResponse.json(
      { error: "Impossible de charger les grandes promotions de la semaine." },
      { status: 500 }
    );
  }
}
