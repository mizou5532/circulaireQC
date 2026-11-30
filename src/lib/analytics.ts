import { getRealSnapshotsForKeyStore, recordPriceSnapshotsStore } from "./storage";
import { searchFlyerItems } from "./flipp";
import {
  detectShrinkflation,
  extractSearchQueryFromName,
  formatCAD,
  normalizeProductKey,
  parseNormalizedUnit,
} from "./pricing";
import type {
  ComparableOffer,
  DealVerdict,
  PriceHistoryPoint,
  ProductAnalyticsResponse,
  TimeRangeKey,
} from "./types";

const RANGE_WEEKS: Record<TimeRangeKey, number> = {
  "30d": 5,
  "90d": 13,
  "180d": 26,
  "365d": 52,
};

function seededRandom(seedStr: string): () => number {
  let h = 2166136261;
  for (let i = 0; i < seedStr.length; i++) {
    h ^= seedStr.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return () => {
    h += 0x6d2b79f5;
    let t = Math.imul(h ^ (h >>> 15), 1 | h);
    t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function formatShortFrDate(date: Date): string {
  return date.toLocaleDateString("fr-CA", { month: "short", day: "numeric" });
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
  const searchQuery = extractSearchQueryFromName(name);

  // 1. Live cross-store comparison across Quebec flyers
  const rawMatches = await searchFlyerItems(searchQuery, postalCode).catch(() => []);
  if (rawMatches.length > 0) {
    await recordPriceSnapshotsStore(rawMatches, postalCode);
  }

  // Deduplicate comparables per merchant (keep cheapest per store)
  const byMerchant = new Map<string, ComparableOffer>();
  for (const m of rawMatches) {
    const existing = byMerchant.get(m.merchant);
    if (
      !existing ||
      (m.price !== null && (existing.price === null || m.price < existing.price))
    ) {
      const savingsVsCurrent =
        price !== null && m.price !== null ? Math.round((price - m.price) * 100) / 100 : null;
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
        dietaryTags: m.dietaryTags,
        loyaltyInfo: m.loyaltyInfo,
      });
    }
  }

  const comparables = Array.from(byMerchant.values()).sort((a, b) => {
    if (a.price === null && b.price === null) return 0;
    if (a.price === null) return 1;
    if (b.price === null) return -1;
    return a.price - b.price;
  });

  // 2. Real historical snapshots from Supabase or SQLite
  const realRows = await getRealSnapshotsForKeyStore(normalizedKey, searchQuery);
  const distinctRealWeeks = new Set(realRows.map((r) => r.observed_week)).size;

  const targetWeeks = RANGE_WEEKS[range] ?? 13;
  const isVerified = distinctRealWeeks >= 3;

  // Group real rows by observed_week (lowest weekly special)
  const realByWeek = new Map<string, PriceHistoryPoint>();
  for (const r of realRows) {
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

  // Reference base price for baseline estimation when DB has < 3 real weeks
  const validComparablePrices = comparables
    .map((c) => c.price)
    .filter((p): p is number => p !== null && p > 0);
  const anchorPrice =
    price ??
    (validComparablePrices.length > 0
      ? validComparablePrices[Math.floor(validComparablePrices.length / 2)]
      : 4.99);
  const regularEstimate =
    originalPrice && originalPrice > anchorPrice
      ? originalPrice
      : Math.round(anchorPrice * 1.24 * 100) / 100;

  const rand = seededRandom(`${normalizedKey}:${anchorPrice.toFixed(2)}`);
  const promoCycleWeeks = 3 + Math.floor(rand() * 3); // 3-5 weeks typical QC grocery cycle
  const qcBanners = ["Maxi", "Super C", "IGA", "Metro", "Provigo", "Walmart"];

  const history: PriceHistoryPoint[] = [];
  if (isVerified) {
    const sortedReal = Array.from(realByWeek.values()).sort((a, b) =>
      a.date.localeCompare(b.date)
    );
    history.push(...sortedReal.slice(-targetWeeks));
  } else {
    const now = Date.now();
    for (let w = targetWeeks - 1; w >= 1; w--) {
      const dt = new Date(now - w * 7 * 86400 * 1000);
      const isPromoWeek = w % promoCycleWeeks === 0;
      const noise = (rand() - 0.5) * 0.14;
      const estRaw = isPromoWeek
        ? anchorPrice * (0.94 + Math.abs(noise) * 1.1)
        : regularEstimate * (0.92 + noise);
      const estPrice = Math.max(0.79, Math.round(estRaw * 100) / 100);
      history.push({
        date: dt.toISOString(),
        label: formatShortFrDate(dt),
        price: estPrice,
        merchant: qcBanners[Math.floor(rand() * qcBanners.length)],
        isRealSnapshot: false,
      });
    }
    // Always append real current observation as the latest point
    history.push({
      date: new Date().toISOString(),
      label: "Auj.",
      price: anchorPrice,
      merchant,
      isRealSnapshot: true,
    });
  }

  // 3. Stats & Indice « Vraie Aubaine »
  const allPrices = history.map((h) => h.price).sort((a, b) => a - b);
  const minPrice = allPrices.length ? allPrices[0] : price;
  const maxPrice = allPrices.length ? allPrices[allPrices.length - 1] : price;
  const medianPrice = allPrices.length
    ? allPrices[Math.floor(allPrices.length / 2)]
    : price;

  let percentVsMedian: number | null = null;
  let dealScore = 58;

  if (price !== null && medianPrice && medianPrice > 0) {
    percentVsMedian = Math.round(((price - medianPrice) / medianPrice) * 100);
    // Negative percentVsMedian means cheaper than median (better deal!)
    const positionScore =
      maxPrice && minPrice && maxPrice > minPrice
        ? ((maxPrice - price) / (maxPrice - minPrice)) * 55
        : 30;
    const medianBonus = Math.max(-25, Math.min(35, -percentVsMedian * 1.4));
    const cheaperCompetitors = comparables.filter((c) => c.isCheaper).length;
    const marketPenalty = Math.min(20, cheaperCompetitors * 6);
    dealScore = Math.max(8, Math.min(99, Math.round(35 + positionScore + medianBonus - marketPenalty)));
  }

  let verdict: DealVerdict = "Prix courant en spécial";
  let verdictSummary = "Prix dans la moyenne des circulaires récents au Québec.";

  if (dealScore >= 82) {
    verdict = "Aubaine exceptionnelle";
    verdictSummary =
      percentVsMedian !== null && percentVsMedian < 0
        ? `${Math.abs(percentVsMedian)} % sous le prix médian (${formatCAD(medianPrice)}). C'est le moment idéal pour faire des réserves !`
        : "Parmi les meilleurs prix observés sur la période sélectionnée.";
  } else if (dealScore >= 65) {
    verdict = "Très bon prix";
    verdictSummary =
      percentVsMedian !== null && percentVsMedian < 0
        ? `${Math.abs(percentVsMedian)} % sous la médiane (${formatCAD(medianPrice)}). Bonne promotion hebdomadaire.`
        : "Offre compétitive par rapport aux autres bannières québécoises.";
  } else if (dealScore < 45) {
    verdict = "Peu avantageux";
    verdictSummary =
      comparables.some((c) => c.isCheaper)
        ? `Moins cher ailleurs cette semaine (${comparables[0].merchant} à ${formatCAD(comparables[0].price)}). Envisage un Imbattable ou attends le prochain cycle.`
        : "Prix proche du tarif régulier : ce produit revient souvent moins cher en circulaire.";
  }

  const computedUnitInfo = parseNormalizedUnit(price, name, description);
  const shrinkflation = detectShrinkflation(`${name} ${description ?? ""}`, computedUnitInfo);

  return {
    queryKey: normalizedKey,
    productName: name,
    currentPrice: price,
    merchant,
    unitInfo: computedUnitInfo,
    dealScore,
    verdict,
    verdictSummary,
    percentVsMedian,
    minPrice,
    medianPrice,
    maxPrice,
    estimatedPromoCycleWeeks: promoCycleWeeks,
    dataSourceMode: isVerified ? "verified" : "hybrid",
    realSnapshotCount: realRows.length,
    history,
    comparables: comparables.slice(0, 12),
    shrinkflation,
  };
}
