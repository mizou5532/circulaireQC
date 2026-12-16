import { NextRequest, NextResponse } from "next/server";
import {
  countSnapshotsForPostalCodeStore,
  getDatabaseSummaryStatsStore,
  getTopWeeklyDealsStore,
  recordPriceSnapshotsStore,
} from "@/lib/storage";
import {
  fetchFlyerDetailWithStatus,
  fetchFlyersByPostalCode,
  sanitizePostalCode,
  searchFlyerItemsWithStatus,
} from "@/lib/flipp";
import type { FlyerItem } from "@/lib/types";
import { singleFlight } from "@/lib/async-tools";
import { cacheHeadersFor } from "@/lib/http-cache";
import { liveOfferRefresher, selectTopDeals, topDealFromSnapshot } from "@/lib/weekly-strips";

export const dynamic = "force-dynamic";

const inflightSeedByPostal = new Map<string, Promise<boolean>>();

/**
 * Ronde 2 (4.B4, reste) : retourne `false` quand l'amorçage s'est appuyé sur une source
 * incomplète — liste des circulaires déclarée incomplète (Costco en panne/périmé) ou détail
 * Costco servi depuis une copie périmée — pour que la réponse soit déclarée incomplète.
 */
async function ensurePostalCodeSeeded(postalCode: string): Promise<boolean> {
  if ((await countSnapshotsForPostalCodeStore(postalCode)) >= 120) return true;

  const existing = inflightSeedByPostal.get(postalCode);
  if (existing) {
    return existing;
  }

  const job = (async (): Promise<boolean> => {
    let seedComplete = true;
    try {
      const listPayload = await fetchFlyersByPostalCode(postalCode);
      if (!listPayload.complete) seedComplete = false;
      const { flyers } = listPayload;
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
        targets.map((f) => fetchFlyerDetailWithStatus(f.id, postalCode))
      );
      for (const r of results) {
        if (r.status === "fulfilled") {
          if (r.value.stale) seedComplete = false;
          await recordPriceSnapshotsStore(r.value.items, postalCode);
        }
      }
      return seedComplete;
    } finally {
      inflightSeedByPostal.delete(postalCode);
    }
  })();

  inflightSeedByPostal.set(postalCode, job);
  return job;
}

export async function GET(request: NextRequest) {
  try {
    const sp = request.nextUrl.searchParams;
    const postalCode = sanitizePostalCode(sp.get("postalCode"));
    const aisle = sp.get("aisle") || "Tous";
    const halalOnly = sp.get("halal") === "1";
    const limit = Math.min(Math.max(Number(sp.get("limit") ?? 24), 1), 60);

    // Audit déc. 2026 (PERF-5) : un même calcul en cours est partagé, et une réponse complète est
    // gardée par le CDN (mêmes Vedettes pour tout le monde). Une recherche Halal en échec = partielle.
    const { payload, complete } = await singleFlight(
      `deals:${postalCode}:${aisle}:${halalOnly ? 1 : 0}:${limit}`,
      () => buildDeals(postalCode, aisle, halalOnly, limit)
    );
    return NextResponse.json(payload, {
      headers: cacheHeadersFor(complete, { sMaxAge: 600, staleWhileRevalidate: 3600 }),
    });
  } catch (error) {
    console.error("[API /deals]", error);
    return NextResponse.json(
      { error: "Impossible de charger les meilleures aubaines de la semaine." },
      { status: 500 }
    );
  }
}

async function buildDeals(postalCode: string, aisle: string, halalOnly: boolean, limit: number) {
  let complete = true;
  // Dedicated live Halal specials mode (combines explicit halal search + Adonis/Aurès/Zabiha/Mina)
  if (halalOnly) {
    const [halalItems, zabihaItems] = await Promise.all([
      searchFlyerItemsWithStatus("halal", postalCode)
        .then((r) => {
          if (!r.complete) complete = false;
          return r.items;
        })
        .catch(() => {
          complete = false;
          return [] as FlyerItem[];
        }),
      searchFlyerItemsWithStatus("zabiha", postalCode)
        .then((r) => {
          if (!r.complete) complete = false;
          return r.items;
        })
        .catch(() => {
          complete = false;
          return [] as FlyerItem[];
        }),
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
    const deals = await selectTopDeals(Array.from(merged.values()), limit, liveOfferRefresher(postalCode));
    const dbStats = await getDatabaseSummaryStatsStore();
    return { payload: { postalCode, aisle, halalOnly: true, deals, dbStats }, complete };
  }

  if (!(await ensurePostalCodeSeeded(postalCode))) complete = false;

  // Sur-échantillonnage ×3 puis filtre alimentaire (les lignes non alimentaires sont écartées)
  const rows = await getTopWeeklyDealsStore({ postalCode, aisle, limit: Math.min(180, limit * 3) });
  // Audit déc. 2026 (§4 partout) : la base n'a souvent que la LISTE du circulaire ; le détail Flipp
  // des offres retenues fait foi (condition membre, « 3 pour 5 $ », prix à la livre, vrai rabais).
  const rawDeals: FlyerItem[] = rows.map(topDealFromSnapshot);
  const deals = await selectTopDeals(rawDeals, limit, liveOfferRefresher(postalCode));
  const dbStats = await getDatabaseSummaryStatsStore();
  return { payload: { postalCode, aisle, halalOnly: false, deals, dbStats }, complete };
}
