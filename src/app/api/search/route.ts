import { after, NextRequest, NextResponse } from "next/server";
import { singleFlight } from "@/lib/async-tools";
import { resolveFavoriteComparisonPlan } from "@/lib/favorite-filters";
import { enrichItemsWithDetails, sanitizePostalCode, searchFlyerItemsWithStatus } from "@/lib/flipp";
import { cacheHeadersFor } from "@/lib/http-cache";
import { passesFoodGuard } from "@/lib/query-relevance";
import { recordPriceSnapshotsStore } from "@/lib/storage";
import type { FlyerItem } from "@/lib/types";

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
}

async function runSearch(q: string, label: string, broad: boolean, postalCode: string): Promise<SearchPayload> {
  if (broad) {
    const plan = resolveFavoriteComparisonPlan({ query: q || label, label: label || q });
    let sourcesComplete = true;
    const batches = await Promise.all(
      plan.searchQueries.map((sq) =>
        searchFlyerItemsWithStatus(sq, postalCode).catch(() => ({ items: [] as FlyerItem[], complete: false }))
      )
    );
    const seenIds = new Set<number>();
    const mergedRaw: FlyerItem[] = [];
    for (const batch of batches) {
      if (!batch.complete) sourcesComplete = false;
      for (const it of batch.items) {
        if (seenIds.has(it.id)) continue;
        if (!passesFoodGuard(it, plan.intentQuery)) continue;
        seenIds.add(it.id);
        mergedRaw.push(it);
      }
    }
    const enrichment = await enrichItemsWithDetails(mergedRaw, postalCode, { maxItems: MAX_DETAILED_RESULTS });
    const incompleteCount = enrichment.failedCount;
    return {
      query: q,
      intentQuery: plan.intentQuery,
      queriesUsed: plan.searchQueries,
      familyLabel: plan.familyLabel,
      postalCode,
      items: enrichment.items,
      complete: sourcesComplete && incompleteCount === 0,
      incompleteCount,
    };
  }

  // Recherche simple (Comparer). Une panne Flipp remonte en erreur (502) : jamais un faux « 0 résultat ».
  const search = await searchFlyerItemsWithStatus(q, postalCode);
  const rawItems = search.items.filter((it) => passesFoodGuard(it, q));
  const enrichment = await enrichItemsWithDetails(rawItems, postalCode, { maxItems: MAX_DETAILED_RESULTS });
  const incompleteCount = enrichment.failedCount;
  return {
    query: q,
    postalCode,
    items: enrichment.items,
    complete: search.complete && incompleteCount === 0,
    incompleteCount,
  };
}

export async function GET(request: NextRequest) {
  try {
    const q = (request.nextUrl.searchParams.get("q") ?? "").trim();
    const label = (request.nextUrl.searchParams.get("label") ?? "").trim();
    const broad = request.nextUrl.searchParams.get("broad") === "1";
    const postalCode = sanitizePostalCode(request.nextUrl.searchParams.get("postalCode"));

    if (!q && !label) {
      return NextResponse.json({ query: "", postalCode, items: [], complete: true, incompleteCount: 0 });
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
