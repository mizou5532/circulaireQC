import { after, NextRequest, NextResponse } from "next/server";
import { singleFlight } from "@/lib/async-tools";
import type { RecordHistoryPoint } from "@/lib/db";
import {
  enrichItemsWithDetails,
  fetchFlyerDetail,
  fetchFlyersByPostalCode,
  sanitizePostalCode,
} from "@/lib/flipp";
import { cacheHeadersFor, NO_STORE } from "@/lib/http-cache";
import { classifyFlyerSchedule } from "@/lib/offer-timing";
import { buildWeeklyPromosReport, type WeeklyPromosResponse } from "@/lib/promos-engine";
import { filterPromosReport, promoTiming } from "@/lib/promos-view";
import {
  getPriceHistoryForKeysStore,
  getStorageBackend,
  recordPriceSnapshotsStore,
} from "@/lib/storage";
import type { FlyerItem, FlyerSummary } from "@/lib/types";
import { startOfMontrealDayIso } from "@/lib/week-key";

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
/** Tours « détail des offres + historique » : le classement final ne contient que des offres vérifiées. */
const MAX_ENRICH_ROUNDS = 4;

/** Circulaires dont les prix ont déjà été enregistrés par cette instance (évite de tout réécrire). */
const recordedFlyers = new Map<number, number>();
const RECORDED_TTL_MS = 6 * 3600 * 1000;

/**
 * Circulaires lus : jusqu'à 2 en cours + 2 de la semaine prochaine par grande enseigne (les cahiers
 * secondaires comme le festif de Super C ne bloquent jamais le circulaire principal), 1 par autre
 * épicerie, 24 au plus. Le choix ne dépend que de la liste Flipp : il est le même à chaque chargement.
 */
function selectTargetFlyers(flyers: FlyerSummary[], allowedMerchants?: string[]): FlyerSummary[] {
  const allowedSet =
    allowedMerchants && allowedMerchants.length > 0
      ? new Set(allowedMerchants.map((m) => m.toLowerCase().trim()))
      : null;

  const rankedFlyers = [...flyers].sort(
    (a, b) => classifyFlyerSchedule(a).sortRank - classifyFlyerSchedule(b).sortRank
  );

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
    // Un circulaire déjà terminé (ex. spécial de fin de semaine d'hier) n'a rien à offrir.
    if (sched.temporalStatus === "expired") continue;
    const slotKey = `${low}::${sched.isUpcoming ? "up" : "act"}`;
    const count = slotCounts.get(slotKey) ?? 0;
    const isTopCore = CORE_QC_BANNERS.some((b) => low.includes(b));
    const maxPerSlot = isTopCore ? 2 : 1;
    if (count >= maxPerSlot) continue;

    slotCounts.set(slotKey, count + 1);
    targetFlyers.push(f);
    if (targetFlyers.length >= 24) break;
  }
  return targetFlyers;
}

interface LiveCollection {
  flyerItems: Array<{ flyerId: number; items: FlyerItem[] }>;
  failedMerchants: string[];
  complete: boolean;
}

/**
 * Audit déc. 2026 (§3.1) : lit les circulaires EN DIRECT. Un circulaire qui ne répond pas est relu une
 * fois ; s'il échoue encore, son enseigne est nommée et le résultat est marqué « incomplet » (au lieu
 * d'être présenté comme final, puis mis en cache).
 */
async function collectLiveCoreGroceryItems(
  postalCode: string,
  allowedMerchants?: string[]
): Promise<LiveCollection> {
  const flyersPayload = await fetchFlyersByPostalCode(postalCode);
  const targets = selectTargetFlyers(flyersPayload.flyers, allowedMerchants);
  const failedMerchants = new Set<string>();
  // La liste de Costco vient d'une autre source : si elle n'a pas répondu, on le dit.
  if (!flyersPayload.complete) failedMerchants.add("Costco");
  if (targets.length === 0) {
    return { flyerItems: [], failedMerchants: Array.from(failedMerchants), complete: flyersPayload.complete };
  }

  const results: Array<FlyerItem[] | null> = (
    await Promise.allSettled(targets.map((f) => fetchFlyerDetail(f.id, postalCode)))
  ).map((r) => (r.status === "fulfilled" ? r.value.items : null));

  const retryIdx = results.flatMap((r, i) => (r === null ? [i] : []));
  if (retryIdx.length > 0) {
    const retried = await Promise.allSettled(
      retryIdx.map((i) => fetchFlyerDetail(targets[i].id, postalCode))
    );
    retried.forEach((r, k) => {
      if (r.status === "fulfilled") results[retryIdx[k]] = r.value.items;
    });
  }

  const flyerItems: LiveCollection["flyerItems"] = [];
  results.forEach((items, i) => {
    if (items === null) failedMerchants.add(targets[i].merchant);
    else flyerItems.push({ flyerId: targets[i].id, items });
  });

  return {
    flyerItems,
    failedMerchants: Array.from(failedMerchants).sort((a, b) => a.localeCompare(b, "fr-CA")),
    complete: failedMerchants.size === 0,
  };
}

/** Toutes les offres que l'écran peut montrer (catalogue, sélections, rayons, Points & éclair). */
function displayedItemIds(report: WeeklyPromosResponse): number[] {
  const ids = new Set<number>();
  const lists = [
    report.allGreatDeals ?? [],
    report.biggestSurprises,
    report.proteinShocks,
    report.produceSurprises,
    report.pantryDairyHits,
    report.beveragesSnacksHits ?? [],
    report.loyaltyAndFlash,
    ...(report.frontPageSpotlights ?? []).map((s) => s.items),
  ];
  for (const list of lists) for (const item of list) ids.add(item.id);
  return Array.from(ids);
}

/**
 * Calcule le rapport complet, sans filtre 🌙 Halal ni « Sans pièges » (l'écran les applique au même
 * ensemble). Seules les offres des circulaires en direct comptent : les anciennes lignes de la base
 * (enregistrées au gré de la navigation des visiteurs) ne sont plus mêlées aux Aubaines, et
 * l'historique s'arrête à minuit. À données Flipp inchangées, le résultat est identique à chaque fois.
 */
async function computePromosReport(
  postalCode: string,
  merchants: string[]
): Promise<WeeklyPromosResponse> {
  const live = await collectLiveCoreGroceryItems(
    postalCode,
    merchants.length > 0 ? merchants : undefined
  );
  const now = new Date();
  const observedBefore = startOfMontrealDayIso(now);

  // Offres encore valides seulement (un « jeudi seulement » est terminé dès vendredi).
  const byId = new Map<number, FlyerItem>();
  for (const { items } of live.flyerItems) {
    for (const it of items) if (!promoTiming(it, now).isExpired) byId.set(it.id, it);
  }
  const allIds = Array.from(byId.keys());
  // Fiches du même produit chez la même enseigne (ex. version française et anglaise d'IGA) : on lit le
  // détail des deux pour garder la plus fiable.
  const siblings = new Map<string, number[]>();
  for (const it of byId.values()) {
    const key = `${it.merchant.toLowerCase().trim()}|${it.normalizedKey}`;
    const arr = siblings.get(key) ?? [];
    arr.push(it.id);
    siblings.set(key, arr);
  }
  const withSiblings = (ids: number[]): number[] => {
    const out = new Set<number>(ids);
    for (const id of ids) {
      const it = byId.get(id);
      if (!it) continue;
      for (const sib of siblings.get(`${it.merchant.toLowerCase().trim()}|${it.normalizedKey}`) ?? []) {
        out.add(sib);
      }
    }
    return Array.from(out);
  };

  const historyByKey = new Map<string, RecordHistoryPoint[]>();
  const historyLoaded = new Set<string>();
  const enrichAttempted = new Set<number>();
  let enrichmentFailed = 0;
  let historyComplete = true;

  const build = () =>
    buildWeeklyPromosReport({
      postalCode,
      halalOnly: false,
      noTrapsOnly: false,
      backend: getStorageBackend(),
      activeRows: [],
      liveItems: allIds.map((id) => byId.get(id)!),
      historyByKey,
      nowDate: now,
    });

  // Les conditions de prix (membre, « 3 pour 5 $ », unité) et l'historique ne sont lus que pour les
  // offres que le classement peut montrer ; on recommence tant que de nouvelles offres y entrent.
  let report = build();
  for (let round = 0; round < MAX_ENRICH_ROUNDS; round += 1) {
    const shownIds = withSiblings(displayedItemIds(report));
    const toEnrich = shownIds
      .filter((id) => !enrichAttempted.has(id))
      .map((id) => byId.get(id))
      .filter((it): it is FlyerItem => Boolean(it));
    const newKeys = Array.from(
      new Set(
        shownIds
          .map((id) => byId.get(id)?.normalizedKey)
          .filter((k): k is string => Boolean(k) && !historyLoaded.has(k!))
      )
    );
    if (toEnrich.length === 0 && newKeys.length === 0) break;

    const [enrichment, history] = await Promise.all([
      toEnrich.length > 0
        ? enrichItemsWithDetails(toEnrich, postalCode, { concurrency: 24 })
        : Promise.resolve(null),
      newKeys.length > 0
        ? getPriceHistoryForKeysStore(newKeys, { observedBefore })
        : Promise.resolve(null),
    ]);

    for (const it of toEnrich) enrichAttempted.add(it.id);
    if (enrichment) {
      enrichmentFailed += enrichment.failedCount;
      for (const it of enrichment.items) byId.set(it.id, it);
    }
    if (history) {
      if (!history.complete) historyComplete = false;
      for (const [key, points] of history.historyByKey) historyByKey.set(key, points);
      for (const key of newKeys) historyLoaded.add(key);
    }
    report = build();
  }

  // Enregistre les prix de la semaine APRÈS la réponse (une fois par circulaire et par instance).
  const toRecord = live.flyerItems.filter(({ flyerId }) => {
    const at = recordedFlyers.get(flyerId);
    return !at || Date.now() - at > RECORDED_TTL_MS;
  });
  if (toRecord.length > 0) {
    for (const { flyerId } of toRecord) recordedFlyers.set(flyerId, Date.now());
    after(async () => {
      for (const { items } of toRecord) {
        const current = items.map((it) => byId.get(it.id) ?? it);
        await recordPriceSnapshotsStore(current, postalCode).catch(() => 0);
      }
    });
  }

  return {
    ...report,
    complete: live.complete && enrichmentFailed === 0 && historyComplete,
    incompleteMerchants: live.failedMerchants,
  };
}

export async function GET(request: NextRequest) {
  try {
    const sp = request.nextUrl.searchParams;
    const postalCode = sanitizePostalCode(sp.get("postalCode"));
    // Compatibilité : l'écran filtre lui-même ; ces deux paramètres filtrent le MÊME rapport.
    const halalOnly = sp.get("halal") === "1";
    const noTrapsOnly = sp.get("noTraps") === "1";
    const forceRefresh = sp.get("refresh") === "1";
    const merchants = (sp.get("merchants") ?? "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean)
      .sort();

    const cacheKey = `promos:v43:${postalCode}:${merchants.join(",")}`;
    const cached = forceRefresh ? undefined : promosReportCache.get(cacheKey);
    const report =
      cached && Date.now() < cached.expiresAt
        ? cached.data
        : await singleFlight(cacheKey, async () => {
            const fresh = await computePromosReport(postalCode, merchants);
            // Un résultat incomplet n'est jamais gardé : le prochain chargement réessaie.
            if (fresh.complete) {
              promosReportCache.set(cacheKey, {
                expiresAt: Date.now() + REPORT_CACHE_TTL_MS,
                data: fresh,
              });
            } else {
              promosReportCache.delete(cacheKey);
            }
            return fresh;
          });

    const body = filterPromosReport(report, { halalOnly, noTrapsOnly });
    return NextResponse.json(body, {
      headers: forceRefresh
        ? { "Cache-Control": NO_STORE }
        : cacheHeadersFor(report.complete !== false, { sMaxAge: 600, staleWhileRevalidate: 3600 }),
    });
  } catch (error) {
    console.error("[API /promos GET]", error);
    return NextResponse.json(
      { error: "Impossible de charger les grandes promotions de la semaine." },
      { status: 500, headers: { "Cache-Control": NO_STORE } }
    );
  }
}
