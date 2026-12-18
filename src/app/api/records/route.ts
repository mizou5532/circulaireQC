import { merchantCanonicalKey } from "@/lib/product-matcher";
import { NextRequest, NextResponse } from "next/server";
import {
  fetchFlyerDetailWithStatus,
  fetchFlyersByPostalCode,
  sanitizePostalCode,
  searchFlyerItemsWithStatus,
} from "@/lib/flipp";
import { containsPorkOrAlcohol } from "@/lib/pricing";
import {
  countSnapshotsForPostalCodeStore,
  getStorageBackend,
  getWeeklyRecordCandidatesStore,
  recordPriceSnapshotsStore,
} from "@/lib/storage";
import type { FlyerItem, WeeklyRecordsResponse } from "@/lib/types";
import { singleFlight } from "@/lib/async-tools";
import { cacheHeadersFor } from "@/lib/http-cache";
import { liveOfferRefresher, recordCandidateFromSnapshot, selectWeeklyRecords } from "@/lib/weekly-strips";

export const dynamic = "force-dynamic";

const inflightSeed = new Map<string, Promise<boolean>>();

/**
 * Ronde 2 (4.B4, reste) : retourne `false` quand l'amorçage s'est appuyé sur une source
 * incomplète — liste des circulaires déclarée incomplète (Costco en panne/périmé) ou détail
 * Costco servi depuis une copie périmée — pour que la réponse soit déclarée incomplète.
 */
async function ensureSeeded(postalCode: string): Promise<boolean> {
  if ((await countSnapshotsForPostalCodeStore(postalCode)) >= 80) return true;

  const existing = inflightSeed.get(postalCode);
  if (existing) {
    return existing;
  }

  const job = (async (): Promise<boolean> => {
    let seedComplete = true;
    try {
      const listPayload = await fetchFlyersByPostalCode(postalCode);
      if (!listPayload.complete) seedComplete = false;
      const { flyers } = listPayload;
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
      inflightSeed.delete(postalCode);
    }
  })();

  inflightSeed.set(postalCode, job);
  return job;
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

    // Audit déc. 2026 (PERF-5) : un même calcul déjà en cours est partagé (pas deux reconstructions
    // pour deux visiteurs), et une réponse complète est gardée par le CDN pour que tout le monde voie
    // les mêmes records. Une recherche Halal qui échoue rend la réponse partielle : jamais mise en cache.
    const flightKey = `records:${postalCode}:${halalOnly ? 1 : 0}:${(merchants ?? []).join(",").toLowerCase()}`;
    const { payload, complete } = await singleFlight(flightKey, () =>
      buildRecords(postalCode, halalOnly, merchants)
    );
    return NextResponse.json(payload, {
      headers: cacheHeadersFor(complete, { sMaxAge: 600, staleWhileRevalidate: 3600 }),
    });
  } catch (error) {
    console.error("[API /records]", error);
    return NextResponse.json(
      { error: "Impossible de charger les records et raretés de la semaine." },
      { status: 500 }
    );
  }
}

async function buildRecords(
  postalCode: string,
  halalOnly: boolean,
  merchants: string[] | undefined
): Promise<{ payload: WeeklyRecordsResponse; complete: boolean }> {
  let complete = true;
  if (!(await ensureSeeded(postalCode))) complete = false;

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

    const baseItem = recordCandidateFromSnapshot(r);
    if (halalOnly && !(baseItem.dietaryTags ?? []).includes("halal")) continue;

    if (!itemPool.has(baseItem.id)) {
      itemPool.set(baseItem.id, baseItem);
    }
  }

  // In Halal mode, enrich with live Halal search items (strictly excluding pork/alcohol)
  if (halalOnly) {
    const [halalLive, zabihaLive] = await Promise.all([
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
    const merchantAllowedSet = merchants?.length
      ? new Set(merchants.map((m) => merchantCanonicalKey(m)))
      : null;

    for (const live of [...halalLive, ...zabihaLive]) {
      if (live.price === null || live.price <= 0) continue;
      if (containsPorkOrAlcohol(`${live.name} ${live.description ?? ""} ${live.saleStory ?? ""}`)) {
        continue;
      }
      if (merchantAllowedSet && !merchantAllowedSet.has(merchantCanonicalKey(live.merchant))) {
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

  // Audit déc. 2026 (§4 partout) : les records sont relus avec le détail Flipp avant d'être montrés
  // (condition membre, « 3 pour 5 $ », prix à la livre) ; le libellé reprend le rabais de la fiche.
  const { historicalLows, rareDiscounts } = await selectWeeklyRecords(
    Array.from(itemPool.values()),
    historyByKey,
    liveOfferRefresher(postalCode)
  );

  const payload: WeeklyRecordsResponse = {
    postalCode,
    halalOnly,
    historicalLows,
    rareDiscounts,
    totalAnalyzed: itemPool.size,
    backend: getStorageBackend(),
  };

  return { payload, complete };
}
