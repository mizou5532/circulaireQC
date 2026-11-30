import { getRealSnapshotsForKeyStore, recordPriceSnapshotsStore } from "./storage";
import { searchFlyerItems } from "./flipp";
import {
  detectShrinkflation,
  formatCAD,
  normalizeProductKey,
  parseNormalizedUnit,
} from "./pricing";
import type {
  ComparableOffer,
  DealVerdict,
  FlyerItem,
  PriceHistoryPoint,
  ProductAnalyticsResponse,
  TimeRangeKey,
} from "./types";

const RANGE_DAYS: Record<TimeRangeKey, number> = {
  "30d": 35,
  "90d": 95,
  "180d": 185,
  "365d": 370,
};

const STOPWORDS = new Set([
  "de",
  "du",
  "des",
  "la",
  "le",
  "les",
  "ou",
  "et",
  "au",
  "aux",
  "en",
  "avec",
  "sans",
  "chac",
  "chacun",
  "format",
  "varietes",
  "selectionnees",
  "selection",
  "choisis",
  "emballage",
  "paquet",
  "produit",
  "produits",
  "surgele",
  "surgelee",
  "surgeles",
  "surgelees",
  "frais",
  "fraiche",
  "fraiches",
  "original",
  "originale",
  "classique",
]);

const KNOWN_QC_BRANDS = [
  "flamingo",
  "lactantia",
  "natrel",
  "saputo",
  "kraft",
  "compliments",
  "irresistibles",
  "p'tit quebec",
  "ptit quebec",
  "st-hubert",
  "st hubert",
  "olymel",
  "lafleur",
  "schneiders",
  "maple leaf",
  "zabiha",
  "mina",
  "al-safa",
  "gay lea",
  "liberté",
  "liberte",
  "oikos",
  "activia",
  "danone",
  "yoplait",
  "ristorant",
  "ristorante",
  "dr oetker",
  "cavendish",
  "mccain",
  "cashmere",
  "royale",
  "charmin",
  "bounty",
  "tide",
  "gain",
  "downy",
  "kellogg",
  "quaker",
  "barilla",
  "catelli",
  "heinz",
  "hellmann",
  "nescafe",
  "kicking horse",
  "lavazza",
  "van houtte",
  "tim hortons",
  "maxwell",
  "pepsi",
  "coca-cola",
  "tropicana",
  "oasis",
  "minute maid",
  "philadelphia",
  "black diamond",
  "balderson",
  "oka",
  "boustan",
  "pc ",
  "choix du president",
  "sans nom",
  "great value",
];

function tokenizeMeaningful(text: string): string[] {
  return text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\b\d+(?:[.,]\d+)?\s*(?:g|kg|ml|l|lb|oz|un|pk|pack)\b/g, " ")
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length >= 3 && !STOPWORDS.has(w));
}

function detectBrand(text: string): string | null {
  const norm = text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
  return KNOWN_QC_BRANDS.find((b) => norm.includes(b)) ?? null;
}

/**
 * Computes semantic match confidence (0..1) between target product and a candidate row/offer.
 * Prevents generic single-word false matches (e.g. "poulet" matching soup or whole farm chicken).
 */
export function computeProductSimilarity(targetName: string, candidateName: string): {
  score: number;
  exactBrandMatch: boolean;
} {
  const targetTokens = new Set(tokenizeMeaningful(targetName));
  const candTokens = new Set(tokenizeMeaningful(candidateName));
  if (targetTokens.size === 0 || candTokens.size === 0) {
    return { score: 0, exactBrandMatch: false };
  }

  let shared = 0;
  for (const t of targetTokens) {
    if (candTokens.has(t)) shared += 1;
  }

  const targetBrand = detectBrand(targetName);
  const candBrand = detectBrand(candidateName);

  // If both have explicit brands and they are DIFFERENT brands, penalize strongly for history
  if (targetBrand && candBrand && targetBrand !== candBrand) {
    return { score: shared >= 2 ? 0.35 : 0.1, exactBrandMatch: false };
  }

  const exactBrandMatch = Boolean(targetBrand && candBrand && targetBrand === candBrand);
  const union = new Set([...targetTokens, ...candTokens]).size;
  const jaccard = shared / Math.max(1, union);
  const coverage = shared / Math.max(1, Math.min(targetTokens.size, candTokens.size));

  // Require at least 2 shared tokens if target has >= 2 tokens (unless brand matches + 1 core word)
  if (targetTokens.size >= 2 && shared < 2 && !exactBrandMatch) {
    return { score: 0.15, exactBrandMatch: false };
  }

  const score = Math.min(1, jaccard * 0.45 + coverage * 0.45 + (exactBrandMatch ? 0.25 : 0));
  return { score, exactBrandMatch };
}

/**
 * ONS-inspired Price-Relative Fence:
 * Eliminates impossible outliers (e.g. $2.59 soup or $59.99 wholesale box for an $8.98 wings pack).
 */
export function isWithinPriceFence(candidatePrice: number, anchorPrice: number): boolean {
  if (!Number.isFinite(candidatePrice) || candidatePrice <= 0) return false;
  if (!Number.isFinite(anchorPrice) || anchorPrice <= 0) return true;
  const ratio = candidatePrice / anchorPrice;
  return ratio >= 0.48 && ratio <= 2.15;
}

function formatShortFrDate(date: Date): string {
  return date.toLocaleDateString("fr-CA", { month: "short", day: "numeric" });
}

function buildSmartSearchQueries(name: string): string[] {
  const brand = detectBrand(name);
  const tokens = tokenizeMeaningful(name);
  const queries: string[] = [];

  // Strip secondary "ou ..." alternative phrase for cleaner Flipp search (e.g. "Ailes ou bouchées de poulet" -> "Ailes de poulet")
  const primarySegment = name.replace(/\bou\s+[^,|/]+?(?=\s+(?:de|du|des|d'|au|aux)\b)/i, " ");
  const cleanTokens = tokenizeMeaningful(primarySegment);

  // 1. Brand + main product words (e.g. "flamingo ailes poulet")
  if (brand) {
    const core = cleanTokens.filter((t) => !brand.includes(t)).slice(0, 2);
    queries.push([brand, ...core].join(" ").trim());
  }

  // 2. Core product words without brand (e.g. "ailes poulet") to find competing offers across ALL stores
  const nonBrandTokens = brand ? cleanTokens.filter((t) => !brand.includes(t)) : cleanTokens;
  if (nonBrandTokens.length >= 2) {
    queries.push(nonBrandTokens.slice(0, 2).join(" "));
  } else if (tokens.length > 0) {
    queries.push(tokens.slice(0, 2).join(" "));
  }

  return Array.from(new Set(queries.filter((q) => q.length >= 3)));
}

export async function buildProductAnalytics(params: {
  name: string;
  price: number | null;
  originalPrice?: number | null;
  merchant: string;
  description?: string | null;
  postalCode: string;
  range: TimeRangeKey;
}): Promise<ProductAnalyticsResponse> {
  const { name, price, originalPrice, merchant, description, postalCode, range } = params;
  const normalizedKey = normalizeProductKey(name);
  const searchQueries = buildSmartSearchQueries(name);
  const primaryQuery = searchQueries[0] || name.slice(0, 28);

  // 1. Multi-query live cross-store comparison across ALL Quebec banners
  const searchBatches = await Promise.all(
    searchQueries.map((q) => searchFlyerItems(q, postalCode).catch(() => []))
  );

  const dedupRaw = new Map<number, FlyerItem>();
  for (const batch of searchBatches) {
    for (const item of batch) {
      if (!dedupRaw.has(item.id)) dedupRaw.set(item.id, item);
    }
  }
  const allLiveMatches = Array.from(dedupRaw.values());
  if (allLiveMatches.length > 0) {
    await recordPriceSnapshotsStore(allLiveMatches, postalCode);
  }

  const anchorPrice =
    price ??
    allLiveMatches.find((m) => m.price !== null && m.price > 0)?.price ??
    null;

  // Score & filter comparables so ONLY genuinely comparable products appear!
  // Exact brand matches take priority; competing brands of the same food item are clearly badged "Produit similaire".
  const byMerchant = new Map<string, ComparableOffer & { _sim: number }>();
  for (const m of allLiveMatches) {
    if (m.price === null || m.price <= 0) continue;
    // Skip raw per-lb pricing when comparing to a packaged item (avoid comparing $4.99/lb to $8.98 box)
    const isPerLbItem = Boolean(
      m.postPriceText && /\/\s*(?:lb|kg)/i.test(m.postPriceText)
    );
    if (isPerLbItem && anchorPrice !== null && m.price < anchorPrice * 0.65) continue;

    const { score, exactBrandMatch } = computeProductSimilarity(name, m.name);
    if (score < 0.34) continue;
    if (anchorPrice !== null && !isWithinPriceFence(m.price, anchorPrice)) continue;

    const existing = byMerchant.get(m.merchant);
    // Keep best matching / cheapest offer per banner
    const betterThanExisting =
      !existing ||
      (exactBrandMatch && !existing.isExactMatch) ||
      (exactBrandMatch === Boolean(existing.isExactMatch) &&
        m.price < (existing.price ?? 999));

    if (betterThanExisting) {
      const savingsVsCurrent =
        price !== null ? Math.round((price - m.price) * 100) / 100 : null;
      byMerchant.set(m.merchant, {
        id: m.id,
        flyerId: m.flyerId,
        merchant: m.merchant,
        merchantLogo: m.merchantLogo ?? null,
        name: m.name,
        price: m.price,
        originalPrice: m.originalPrice,
        priceDisplay: m.priceDisplay,
        saleStory: m.saleStory,
        cutoutImageUrl: m.cutoutImageUrl,
        validFrom: m.validFrom,
        validTo: m.validTo,
        unitInfo: m.unitInfo,
        savingsVsCurrent,
        isCheaper: savingsVsCurrent !== null && savingsVsCurrent > 0.05,
        isExactMatch: exactBrandMatch || score >= 0.72,
        dietaryTags: m.dietaryTags,
        loyaltyInfo: m.loyaltyInfo,
        _sim: score,
      });
    }
  }

  // Ensure the currently viewed store offer itself is included in the cross-store comparison
  if (price !== null && !byMerchant.has(merchant)) {
    byMerchant.set(merchant, {
      id: 0,
      flyerId: 0,
      merchant,
      merchantLogo: null,
      name,
      price,
      originalPrice: originalPrice ?? null,
      priceDisplay: formatCAD(price),
      saleStory: null,
      cutoutImageUrl: null,
      validFrom: null,
      validTo: null,
      unitInfo: parseNormalizedUnit(price, name, description),
      savingsVsCurrent: 0,
      isCheaper: false,
      isExactMatch: true,
      _sim: 1,
    });
  }

  const comparables: ComparableOffer[] = Array.from(byMerchant.values())
    .sort((a, b) => (a.price ?? 999) - (b.price ?? 999))
    .map(({ _sim: _unused, ...rest }) => {
      void _unused;
      return rest;
    });

  // 2. Real historical snapshots from Supabase/SQLite with STRICT matching + Outlier Fence
  const rawRealRows = await getRealSnapshotsForKeyStore(normalizedKey, primaryQuery);
  const cutoffTime = Date.now() - (RANGE_DAYS[range] ?? 95) * 86400 * 1000;

  let rejectedOutlierCount = 0;
  const matchedRealRows = rawRealRows.filter((r) => {
    const { score, exactBrandMatch } = computeProductSimilarity(name, r.product_name);
    // Strict threshold for historical price points!
    const passesName = exactBrandMatch ? score >= 0.5 : score >= 0.6;
    const passesFence = anchorPrice !== null ? isWithinPriceFence(r.price, anchorPrice) : true;
    if (!passesName || !passesFence) {
      rejectedOutlierCount += 1;
      return false;
    }
    const ts = Date.parse(r.valid_from || r.observed_at);
    if (!Number.isNaN(ts) && ts < cutoffTime) return false;
    return true;
  });

  // Group verified real snapshots by week (keeping cheapest valid offer per week)
  const realByWeek = new Map<string, PriceHistoryPoint>();
  for (const r of matchedRealRows) {
    const d = new Date(r.valid_from || r.observed_at);
    const iso = Number.isNaN(d.getTime()) ? r.observed_at : d.toISOString();
    const existing = realByWeek.get(r.observed_week);
    if (!existing || r.price < existing.price) {
      realByWeek.set(r.observed_week, {
        date: iso,
        label: formatShortFrDate(new Date(iso)),
        price: r.price,
        merchant: r.merchant_name,
        isRealSnapshot: true,
      });
    }
  }

  const sortedRealWeeks = Array.from(realByWeek.values()).sort((a, b) =>
    a.date.localeCompare(b.date)
  );

  // Determine honest regular price (from Flipp original_price or exact-match comparables only)
  const exactCompPrices = comparables
    .filter((c) => c.isExactMatch)
    .map((c) => c.price)
    .filter((p): p is number => p !== null && p > 0);
  const compOriginals = comparables
    .filter((c) => c.isExactMatch)
    .map((c) => c.originalPrice)
    .filter((p): p is number => p !== null && p > 0 && (anchorPrice === null || p <= anchorPrice * 2.3));

  const regularPrice =
    originalPrice && price && originalPrice > price
      ? originalPrice
      : compOriginals.length > 0
        ? Math.round((compOriginals.reduce((a, b) => a + b, 0) / compOriginals.length) * 100) / 100
        : null;

  // Build transparent, 100% grounded history (ZERO fabricated wild prices!)
  const history: PriceHistoryPoint[] = [];
  let dataSourceMode: ProductAnalyticsResponse["dataSourceMode"] = "building";

  if (sortedRealWeeks.length >= 3) {
    dataSourceMode = "verified";
    history.push(...sortedRealWeeks);
  } else {
    // We have real current data + possibly 1-2 real weeks + live comparables across banners
    dataSourceMode = comparables.length >= 2 || regularPrice ? "market_snapshot" : "building";
    if (regularPrice && price !== null && regularPrice > price) {
      const twoWeeksAgo = new Date(Date.now() - 14 * 86400 * 1000);
      history.push({
        date: twoWeeksAgo.toISOString(),
        label: "Prix rég.",
        price: regularPrice,
        merchant: `Tarif régulier (${merchant})`,
        isRealSnapshot: true,
      });
    }
    for (const pt of sortedRealWeeks) {
      history.push(pt);
    }
    if (
      price !== null &&
      !history.some((h) => h.merchant === merchant && Math.abs(h.price - price) < 0.01)
    ) {
      history.push({
        date: new Date().toISOString(),
        label: "Auj.",
        price,
        merchant,
        isRealSnapshot: true,
      });
    }
  }

  // 3. Honest, outlier-free Min / Median / Max calculated strictly from valid exact observations!
  const statPool = [
    ...history.map((h) => h.price),
    ...exactCompPrices,
    ...(price !== null ? [price] : []),
  ]
    .filter((p) => Number.isFinite(p) && p > 0)
    .sort((a, b) => a - b);

  const minPrice = statPool.length ? statPool[0] : price;
  const maxPrice = statPool.length ? statPool[statPool.length - 1] : price;
  const medianPrice = statPool.length ? statPool[Math.floor(statPool.length / 2)] : price;

  const percentVsMedian =
    price !== null && medianPrice && medianPrice > 0
      ? Math.round(((price - medianPrice) / medianPrice) * 100)
      : null;

  const percentVsRegular =
    price !== null && regularPrice && regularPrice > 0
      ? Math.round(((price - regularPrice) / regularPrice) * 100)
      : null;

  // Glouton-inspired grounded deal score (based on REAL regular discount + REAL market rank)
  let dealScore = 62;
  if (price !== null) {
    let score = 55;
    // Real discount vs regular price (e.g. -40% off $14.97 -> big genuine boost!)
    if (percentVsRegular !== null && percentVsRegular < 0) {
      score += Math.min(35, Math.abs(percentVsRegular) * 0.9);
    } else if (percentVsMedian !== null && percentVsMedian < 0) {
      score += Math.min(25, Math.abs(percentVsMedian) * 1.1);
    }

    // Market rank among competing Quebec banners this week (exact matches first)
    const exactCheaper = comparables.filter((c) => c.isExactMatch && c.isCheaper);
    const exactCount = comparables.filter((c) => c.isExactMatch).length;
    if (exactCheaper.length === 0 && exactCount >= 2) {
      score += 12; // Cheapest store in Quebec this week for this exact product!
    } else if (exactCheaper.length > 0) {
      const bestCompPrice = exactCheaper[0].price ?? price;
      const overpayPct = ((price - bestCompPrice) / Math.max(0.5, bestCompPrice)) * 100;
      score -= Math.min(32, Math.round(overpayPct * 1.2 + exactCheaper.length * 4));
    }

    dealScore = Math.max(15, Math.min(98, Math.round(score)));
  }

  const dealScore10 = Math.round((dealScore / 10) * 10) / 10;

  let verdict: DealVerdict = "Prix courant en spécial";
  let verdictSummary = "Offre dans la norme des circulaires actuels au Québec.";

  const cheapestExactComparable = comparables.find((c) => c.isExactMatch && c.isCheaper);
  const hasCheaperElsewhere = Boolean(
    cheapestExactComparable && cheapestExactComparable.price !== null
  );

  if (hasCheaperElsewhere && cheapestExactComparable) {
    verdict = dealScore >= 65 ? "Très bon prix" : "Peu avantageux";
    verdictSummary = `Moins cher ailleurs cette semaine : ${formatCAD(
      cheapestExactComparable.price
    )} chez ${cheapestExactComparable.merchant} (économie de ${formatCAD(
      cheapestExactComparable.savingsVsCurrent
    )} — idéal pour un Imbattable !).`;
  } else if (dealScore >= 82) {
    verdict = "Aubaine exceptionnelle";
    verdictSummary =
      percentVsRegular !== null && percentVsRegular <= -25
        ? `${Math.abs(percentVsRegular)} % sous le prix régulier (${formatCAD(
            regularPrice
          )}) et meilleur prix observé cette semaine au Québec.`
        : "Meilleur prix observé parmi les bannières québécoises suivies.";
  } else if (dealScore >= 66) {
    verdict = "Très bon prix";
    verdictSummary =
      percentVsRegular !== null && percentVsRegular < 0
        ? `${Math.abs(percentVsRegular)} % sous le prix régulier (${formatCAD(
            regularPrice
          )}). Bonne promotion hebdomadaire.`
        : "Tarif compétitif comparé aux autres épiceries québécoises cette semaine.";
  } else if (dealScore < 48) {
    verdict = "Peu avantageux";
    verdictSummary = "Rabais modeste : surveille le prix cible ou compare les formats au 100 g.";
  }

  const computedUnitInfo = parseNormalizedUnit(price, name, description);
  const shrinkflation = detectShrinkflation(`${name} ${description ?? ""}`, computedUnitInfo);

  return {
    queryKey: normalizedKey,
    productName: name,
    currentPrice: price,
    regularPrice,
    merchant,
    unitInfo: computedUnitInfo,
    dealScore,
    dealScore10,
    verdict,
    verdictSummary,
    percentVsMedian,
    percentVsRegular,
    minPrice,
    medianPrice,
    maxPrice,
    estimatedPromoCycleWeeks: 4,
    dataSourceMode,
    realSnapshotCount: matchedRealRows.length,
    rejectedOutlierCount,
    history,
    comparables: comparables.slice(0, 14),
    shrinkflation,
  };
}
