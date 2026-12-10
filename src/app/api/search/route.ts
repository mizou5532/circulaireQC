import { after, NextRequest, NextResponse } from "next/server";
import { computeProductSimilarity } from "@/lib/analytics";
import { singleFlight } from "@/lib/async-tools";
import { resolveFavoriteComparisonPlan } from "@/lib/favorite-filters";
import {
  enrichItemsWithDetails,
  sanitizePostalCode,
  searchFlyerItemsWithStatus,
  type SearchTruncation,
} from "@/lib/flipp";
import { sortFlyerItemsStable } from "@/lib/dedupe";
import { cacheHeadersFor } from "@/lib/http-cache";
import { buildProductHistoryVerdict } from "@/lib/price-history";
import { classifyProductIdentity, evaluateProductMatch } from "@/lib/product-matcher";
import {
  halalAttributeBaseQuery,
  intentExtraSearches,
  isStrictlyRelevantToQuery,
  keepHalalBadged,
  passesFoodGuard,
} from "@/lib/query-relevance";
import { getPriceHistoryForKeysStore, recordPriceSnapshotsStore } from "@/lib/storage";
import type { FlyerItem } from "@/lib/types";
import { getIsoWeekKey, startOfMontrealDayIso } from "@/lib/week-key";

export const dynamic = "force-dynamic";

/** Au-delà, une recherche est trop vague : on lit le détail des 200 premières offres seulement. */
const MAX_DETAILED_RESULTS = 200;

interface SearchPayload {
  query: string;
  intentQuery?: string;
  queriesUsed?: string[];
  familyLabel?: string | null;
  postalCode: string;
  items: FlyerItem[];
  /**
   * Audit déc. 2026 (§3.1) : vrai seulement si TOUTES les sources et TOUS les détails d'offres ont
   * répondu. Sinon l'écran l'affiche (« résultats incomplets ») et rien n'est mis en cache.
   */
  complete: boolean;
  /** Nombre d'offres dont le détail (conditions, format) n'a pas pu être lu. */
  incompleteCount: number;
  /** Flipp a coupé la liste (plafond de 150 articles) : l'écran invite à préciser la recherche. */
  truncated: SearchTruncation | null;
}

/**
 * Option C : enrichit les résultats de recherche avec le verdict historique (« Plus bas sur N sem. »,
 * « Déjà vu moins cher », « Prix régulier en rayon ») à partir des relevés passés (avant minuit Montréal).
 * Ne bloque ni ne fait jamais échouer la recherche si la base est lente ou vide.
 */
async function attachHistoryVerdicts(items: FlyerItem[]): Promise<FlyerItem[]> {
  if (items.length === 0) return items;
  const uniqueKeys = Array.from(
    new Set(
      items
        .filter((it) => !it.isRebateOnly && it.price !== null && it.price > 0 && it.normalizedKey)
        .map((it) => it.normalizedKey)
    )
  ).slice(0, 60);
  if (uniqueKeys.length === 0) return items;

  const historyRes = await getPriceHistoryForKeysStore(uniqueKeys, {
    observedBefore: startOfMontrealDayIso(),
    includeShelfRegular: true,
  }).catch(() => null);
  if (!historyRes || historyRes.historyByKey.size === 0) return items;

  const fallbackWeek = getIsoWeekKey(null);
  return items.map((it) => {
    if (it.isRebateOnly || it.price === null || it.price <= 0) return it;
    const rawSnapshots = historyRes.historyByKey.get(it.normalizedKey);
    if (!rawSnapshots || rawSnapshots.length === 0) return it;

    const targetInput = {
      name: it.name,
      brand: it.brand,
      description: it.description,
      saleStory: it.saleStory,
      postPriceText: it.postPriceText,
      price: it.price,
      unitInfo: it.unitInfo,
      aisle: it.aisle,
      merchant: it.merchant,
      isRebateOnly: it.isRebateOnly,
    };
    const targetIdentity = classifyProductIdentity(targetInput);
    const matched = rawSnapshots.filter((row) => {
      const evalRes = evaluateProductMatch(targetInput, {
        name: row.product_name,
        price: row.price,
        unitInfo: null,
        merchant: row.merchant_name,
      });
      if (evalRes.compatible) return true;
      if (evalRes.reason === "non_food_mismatch" || targetIdentity.family !== "other") {
        return false;
      }
      const { score, exactBrandMatch } = computeProductSimilarity(it.name, row.product_name);
      return exactBrandMatch ? score >= 0.5 : score >= 0.6;
    });
    if (matched.length === 0) return it;

    const verdict = buildProductHistoryVerdict({
      currentPrice: it.price,
      currentUnitInfo: it.unitInfo,
      currentWeekKey: getIsoWeekKey(it.validFrom) || fallbackWeek,
      snapshots: matched,
    });
    if (verdict.status === "building") return it;
    return { ...it, historyVerdict: verdict };
  });
}

async function runSearch(q: string, label: string, broad: boolean, postalCode: string): Promise<SearchPayload> {
  if (broad) {
    const plan = resolveFavoriteComparisonPlan({ query: q || label, label: label || q });
    let sourcesComplete = true;
    const batches = await Promise.all(
      plan.searchQueries.map((sq) =>
        searchFlyerItemsWithStatus(sq, postalCode).catch(() => ({
          items: [] as FlyerItem[],
          complete: false,
          truncated: null,
        }))
      )
    );
    const seenIds = new Set<number>();
    const mergedRaw: FlyerItem[] = [];
    const cut = batches.map((b) => b.truncated).filter((t): t is SearchTruncation => Boolean(t));
    const truncated: SearchTruncation | null = cut.length
      ? { shown: cut.reduce((n, t) => n + t.shown, 0), total: cut.reduce((n, t) => n + t.total, 0) }
      : null;
    for (const batch of batches) {
      if (!batch.complete) sourcesComplete = false;
      for (const it of batch.items) {
        if (seenIds.has(it.id)) continue;
        if (!passesFoodGuard(it, plan.intentQuery)) continue;
        seenIds.add(it.id);
        mergedRaw.push(it);
      }
    }
    // Ordre stable avant la coupure des 200 premières offres (même lot = même résultat).
    const enrichment = await enrichItemsWithDetails(sortFlyerItemsStable(mergedRaw), postalCode, {
      maxItems: MAX_DETAILED_RESULTS,
    });
    const incompleteCount = enrichment.failedCount;
    const itemsWithVerdicts = await attachHistoryVerdicts(enrichment.items);
    return {
      query: q,
      intentQuery: plan.intentQuery,
      queriesUsed: plan.searchQueries,
      familyLabel: plan.familyLabel,
      postalCode,
      items: itemsWithVerdicts,
      complete: sourcesComplete && incompleteCount === 0,
      incompleteCount,
      truncated,
    };
  }

  // Recherche simple (Comparer). Une panne Flipp remonte en erreur (502) : jamais un faux « 0 résultat ».
  // Audit déc. 2026 (§7.1) : « halal » tapé = le filtre 🌙 Halal. On cherche aussi sans le mot (le bœuf
  // haché Adonis est badgé sans « halal » dans son nom) et on ne garde que les offres badgées.
  const halalBase = halalAttributeBaseQuery(q);
  // Audit déc. 2026 (§7.4) : recherches complémentaires des produits courants (« lait » → « milk »…).
  const extras = intentExtraSearches(q);
  const [search, baseSearch, ...extraSearches] = await Promise.all([
    searchFlyerItemsWithStatus(q, postalCode),
    halalBase ? searchFlyerItemsWithStatus(halalBase, postalCode) : Promise.resolve(null),
    ...extras.map((eq) =>
      searchFlyerItemsWithStatus(eq, postalCode).catch(() => ({ items: [] as FlyerItem[], complete: false, truncated: null }))
    ),
  ]);
  const extraItems = extraSearches.flatMap((r) => r.items).filter((it) => isStrictlyRelevantToQuery(it, q));
  const seenKeys = new Set(search.items.map((it) => `${it.flyerId}:${it.id}`));
  const withExtras = [
    ...search.items,
    ...extraItems.filter((it) => {
      const key = `${it.flyerId}:${it.id}`;
      if (seenKeys.has(key)) return false;
      seenKeys.add(key);
      return true;
    }),
  ];
  const extrasComplete = extraSearches.every((r) => r.complete);
  const merged = baseSearch ? keepHalalBadged([withExtras, baseSearch.items]) : withExtras;
  const rawItems = merged.filter((it) => passesFoodGuard(it, q));
  const enrichment = await enrichItemsWithDetails(rawItems, postalCode, { maxItems: MAX_DETAILED_RESULTS });
  const incompleteCount = enrichment.failedCount;
  const filteredItems = halalBase ? keepHalalBadged([enrichment.items]) : enrichment.items;
  const items = await attachHistoryVerdicts(filteredItems);
  return {
    query: q,
    postalCode,
    items,
    complete: search.complete && (baseSearch?.complete ?? true) && extrasComplete && incompleteCount === 0,
    incompleteCount,
    truncated: search.truncated ?? baseSearch?.truncated ?? null,
  };
}

export async function GET(request: NextRequest) {
  try {
    const q = (request.nextUrl.searchParams.get("q") ?? "").trim();
    const label = (request.nextUrl.searchParams.get("label") ?? "").trim();
    const broad = request.nextUrl.searchParams.get("broad") === "1";
    const postalCode = sanitizePostalCode(request.nextUrl.searchParams.get("postalCode"));

    if (!q && !label) {
      return NextResponse.json({
        query: "",
        postalCode,
        items: [],
        complete: true,
        incompleteCount: 0,
        truncated: null,
      });
    }

    // Deux visiteurs qui cherchent la même chose en même temps partagent le même calcul.
    const payload = await singleFlight(
      `search:${postalCode}:${broad ? "broad" : "single"}:${q.toLowerCase()}:${label.toLowerCase()}`,
      () => runSearch(q, label, broad, postalCode)
    );

    if (payload.items.length > 0) {
      // L'historique des prix s'enregistre APRÈS l'envoi de la réponse (n'allonge plus l'attente).
      after(() => recordPriceSnapshotsStore(payload.items, postalCode).catch(() => 0));
    }

    return NextResponse.json(payload, { headers: cacheHeadersFor(payload.complete) });
  } catch (error) {
    console.error("[API /search]", error);
    return NextResponse.json(
      { error: "Erreur lors de la recherche multi-magasins." },
      { status: 502, headers: { "Cache-Control": "no-store" } }
    );
  }
}
