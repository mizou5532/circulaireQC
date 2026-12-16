import { computeProductSimilarity } from "./analytics";
import { resolveFavoriteComparisonPlan } from "./favorite-filters";
import {
  enrichItemsWithDetails,
  searchFlyerItemsWithStatus,
  type SearchTruncation,
} from "./flipp";
import { sortFlyerItemsStable } from "./dedupe";
import { buildProductHistoryVerdict } from "./price-history";
import { classifyProductIdentity, evaluateProductMatch } from "./product-matcher";
import {
  halalAttributeBaseQuery,
  intentExtraSearches,
  isStrictlyRelevantToQuery,
  keepHalalBadged,
  passesFoodGuard,
} from "./query-relevance";
import { getPriceHistoryForKeysStore } from "./storage";
import type { FlyerItem } from "./types";
import { getIsoWeekKey, startOfMontrealDayIso } from "./week-key";

/** Au-delà, une recherche est trop vague : on lit le détail des 200 premières offres seulement. */
export const MAX_DETAILED_RESULTS = 200;

export interface SearchPayload {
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

export async function runSearch(q: string, label: string, broad: boolean, postalCode: string): Promise<SearchPayload> {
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
      ? {
          shown: cut.reduce((n, t) => n + t.shown, 0),
          total: cut.reduce((n, t) => n + t.total, 0),
          // Audit 16 déc. 2026 (5.B9) : une coupure « possible » d'une source se propage.
          ...(cut.some((t) => t.possible) ? { possible: true } : {}),
        }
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
    // Audit 16 déc. 2026 (3.2, CRITIQUE) : les offres SAUTÉES au-delà du plafond de 200 comptent
    // comme incomplètes au même titre que les échecs — sinon un résultat partiel était déclaré
    // `complete: true` et mis en cache CDN 10 minutes.
    const incompleteCount = enrichment.failedCount + enrichment.skippedCount;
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
  // Audit 16 déc. 2026 (4.C2) : « halal » tapé = le filtre 🌙 Halal, EXACTEMENT. L'ancien chemin
  // fusionnait deux recherches Flipp (« poulet halal » + « poulet ») puis pré-filtrait : un
  // sur-ensemble du filtre client (en ligne le 16 déc. : 15 offres tapées contre 14 badgées dans
  // le corpus « poulet »), parce que Flipp ne renvoie pas le même ensemble pour les deux requêtes.
  // La voie propre : quand la requête contient « halal », on fait la recherche DE BASE (sans le
  // mot — le bœuf haché Adonis est badgé sans « halal » dans son nom) avec tout son pipeline
  // (extras, garde alimentaire, enrichissement), puis on applique le prédicat halal du filtre
  // (`keepHalalBadged`, le même que le client : badge 🌙 dans `dietaryTags`) APRÈS enrichissement
  // — le détail Flipp peut ajouter le badge, exactement comme dans le parcours du filtre.
  const halalBase = halalAttributeBaseQuery(q);
  const effectiveQuery = halalBase ?? q;
  // Audit déc. 2026 (§7.4) : recherches complémentaires des produits courants (« lait » → « milk »…).
  const extras = intentExtraSearches(effectiveQuery);
  const [search, ...extraSearches] = await Promise.all([
    searchFlyerItemsWithStatus(effectiveQuery, postalCode),
    ...extras.map((eq) =>
      searchFlyerItemsWithStatus(eq, postalCode).catch(() => ({ items: [] as FlyerItem[], complete: false, truncated: null }))
    ),
  ]);
  const extraItems = extraSearches.flatMap((r) => r.items).filter((it) => isStrictlyRelevantToQuery(it, effectiveQuery));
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
  const rawItems = withExtras.filter((it) => passesFoodGuard(it, effectiveQuery));
  const enrichment = await enrichItemsWithDetails(rawItems, postalCode, { maxItems: MAX_DETAILED_RESULTS });
  // Audit 16 déc. 2026 (3.2, CRITIQUE) : échecs + offres sautées au-delà du plafond de 200.
  const incompleteCount = enrichment.failedCount + enrichment.skippedCount;
  const filteredItems = halalBase ? keepHalalBadged([enrichment.items]) : enrichment.items;
  const items = await attachHistoryVerdicts(filteredItems);
  return {
    query: q,
    postalCode,
    items,
    complete: search.complete && extrasComplete && incompleteCount === 0,
    incompleteCount,
    truncated: search.truncated ?? null,
  };
}
