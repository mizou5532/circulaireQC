import { after, NextRequest, NextResponse } from "next/server";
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
import {
  halalAttributeBaseQuery,
  intentExtraSearches,
  isStrictlyRelevantToQuery,
  keepHalalBadged,
  passesFoodGuard,
} from "@/lib/query-relevance";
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
  /** Flipp a coupé la liste (plafond de 150 articles) : l'écran invite à préciser la recherche. */
  truncated: SearchTruncation | null;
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
    return {
      query: q,
      intentQuery: plan.intentQuery,
      queriesUsed: plan.searchQueries,
      familyLabel: plan.familyLabel,
      postalCode,
      items: enrichment.items,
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
  const items = halalBase ? keepHalalBadged([enrichment.items]) : enrichment.items;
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
